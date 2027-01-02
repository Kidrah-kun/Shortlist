import {publicFilters} from "./discovery.js";
// Session-only connections. No shared account, token database or browser-persisted keys.
import { makeMessage } from "./jobs.js";
const providers = ["groq", "gemini", "brave"];
const keys = new Map();
let account;
// Public web identifier. Only the registered production origin uses this client.
const productionClient = globalThis.location?.origin === "https://shortlist-three-pi.vercel.app"
  ? "536495197353-d0obannmrguojsue9t93vr5hs7f3ku3l.apps.googleusercontent.com" : "";
let clientId = productionClient;
const sendScope = "https://www.googleapis.com/auth/gmail.send";
const pendingKey = "shortlist-google-request";

async function signingKeys() {
  try {
    const response=await fetch("/api/google-keys",{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(8000)});
    if (response.ok) return await response.json();
  } catch { /* Try the JavaScript module on clients with restricted fetch. */ }
  try { return (await import("/google-signing-keys.js")).default; }
  catch { throw Error("Google signing keys are unreachable. Check the network and reconnect."); }
}

export async function finishRedirect() {
  if (!productionClient || !/^#(?:.*&)?(?:access_token|id_token|error)=/.test(location.hash)) return;
  const reply = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, "", "/");
  const pending = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
  sessionStorage.removeItem(pendingKey);
  if (!pending?.state || reply.get("state") !== pending.state || Date.now()-pending.time>600000)
    throw Error("This Google request expired. Please sign in again.");
  if (pending.channel) {
    const channel=new BroadcastChannel(pending.channel);
    channel.postMessage(Object.fromEntries(reply));
    channel.close();
    window.close();
    return;
  }
  if (reply.has("error") || !reply.get("scope")?.split(" ").includes(sendScope))
    throw Error("Gmail sending permission was not granted.");
  await verifyAccount(Object.fromEntries(reply), pending.nonce);
  history.replaceState(null, "", pending.outreach ? "/#outreach" : "/#profile");
  return status();
}
let sending = false;

export async function extract(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  let text = "";
  if (/\.pdf$/i.test(file.name)) {
    const pdf = await import("./pdf.min.mjs");
    pdf.GlobalWorkerOptions.workerSrc = new URL("./pdf.worker.min.mjs", import.meta.url).href;
    const task = pdf.getDocument({ data, isEvalSupported:false, stopAtErrors:false });
    try {
      const doc = await task.promise;
      for (let i = 1; i <= Math.min(doc.numPages, 30) && text.length < 16000; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        text += content.items.map(item => (item.str || "") + (item.hasEOL ? "\n" : "")).join(" ") + "\n";
        page.cleanup();
      }
    } finally { await task.destroy(); }
  } else {
    const { unzipSync } = await import("./fflate.js");
    const xml = unzipSync(data, { filter: part =>
      part.name === "word/document.xml" && part.originalSize <= 4000000
    })["word/document.xml"];
    if (!xml) throw Error("Invalid DOCX");
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(xml), "application/xml");
    text = Array.from(doc.getElementsByTagNameNS("*", "p"), p => p.textContent).join("\n");
  }
  return { text: text.trim().slice(0, 16000) };
}

function status() {
  if (account && Date.now() >= account.expires) account = null;
  return { connected: !!account, configured: !!clientId, sending,
    email: account?.email || "", connectionId: account?.id || "" };
}

export function loadGoogle() {
  if (window.google?.accounts || document.getElementById("google-oauth")) return;
  const script = document.createElement("script");
  script.id = "google-oauth";
  script.src = "https://accounts.google.com/gsi/client";
  script.onerror = () => script.remove();
  document.head.append(script);
}

export async function connect(id) {
  clientId = id?.trim() || clientId;
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId || "")) {
    clientId = productionClient;
    throw Error("Enter a Google web client ID.");
  }
  if (productionClient && clientId === productionClient) {
    const state = crypto.randomUUID();
    const nonce = crypto.randomUUID();
    const pending={state,nonce,time:Date.now(),outreach:location.hash==="#outreach"};
    const params = new URLSearchParams({client_id:clientId, redirect_uri:location.origin+"/",
      response_type:"token id_token", nonce, scope:"openid email "+sendScope, prompt:"select_account", state});
    const url="https://accounts.google.com/o/oauth2/v2/auth?"+params;
    const popup=typeof BroadcastChannel==="function" && window.open("about:blank","_blank","popup,width=520,height=720");
    if (!popup) {
      await signingKeys();
      sessionStorage.setItem(pendingKey, JSON.stringify(pending));
      location.assign(url);
      return null;
    }
    // Only the two tabs know this random channel. It never travels to Google.
    pending.channel=crypto.randomUUID();
    const channel=new BroadcastChannel(pending.channel);
    try {
      popup.sessionStorage.setItem(pendingKey,JSON.stringify(pending));
      popup.opener=null;
      await signingKeys();
      const reply=await new Promise((resolve,reject)=>{
        let closedAt;
        const timer=setInterval(()=>{
          if (popup.closed) closedAt ??= Date.now();
          if (Date.now()-closedAt>1500 || Date.now()-pending.time>600000) {
            clearInterval(timer);
            reject(Error("Google sign-in closed or expired. Please reconnect."));
          }
        },1000);
        channel.onmessage=({data})=>{
          if (data?.state!==state) return;
          clearInterval(timer);
          resolve(data);
        };
        try { popup.location.replace(url); } catch (error) { clearInterval(timer); reject(error); }
      });
      if (reply.error || !reply.scope?.split(" ").includes(sendScope))
        throw Error("Gmail sending permission was not granted.");
      return await verifyAccount(reply,nonce);
    } finally {
      channel.close();
      if (!popup.closed) popup.close();
    }
  }
  const oauth = window.google?.accounts?.oauth2;
  if (!oauth) {
    loadGoogle();
    throw Error("Google sign-in is loading. Try again or check your content blocker.");
  }
  const reply = await new Promise((resolve, reject) => {
    const fail = () => reject(Error("Google sign-in did not complete. Check the authorized origin and consent settings."));
    oauth.initTokenClient({
      client_id: clientId, scope: "openid email https://www.googleapis.com/auth/gmail.send",
      include_granted_scopes: false,
      callback: value => value.access_token ? resolve(value) : fail(),
      error_callback: fail,
    }).requestAccessToken({prompt:"select_account"});
  });
  if (!oauth.hasGrantedAllScopes(reply,"https://www.googleapis.com/auth/gmail.send")) throw Error("Sending permission was not granted.");
  return verifyAccount(reply);
}

async function verifyAccount(reply,nonce) {
  if (!reply.access_token || !Number.isFinite(Number(reply.expires_in)) || Number(reply.expires_in)<=30)
    throw Error("Google session expired. Sign in again.");
  const token = reply.access_token;
  let user;
  if (nonce && reply.id_token) {
    const [{jwtVerify},{createLocalJWKSet}] = await Promise.all([
      import("./jose/jwt/verify.js"), import("./jose/jwks/local.js")
    ]).catch(()=>{throw Error("Sign-in verification could not load. Refresh Shortlist.");});
    const keys = await signingKeys();
    try {
      ({payload:user}=await jwtVerify(reply.id_token,createLocalJWKSet(keys),{
        audience:productionClient,issuer:["https://accounts.google.com","accounts.google.com"],
        algorithms:["RS256"],requiredClaims:["exp","iat","sub","nonce","at_hash"],maxTokenAge:600,clockTolerance:30
      }));
    } catch { throw Error("Google signature or expiry check failed. Check your device clock and reconnect."); }
    const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
    const hash = btoa(String.fromCharCode(...new Uint8Array(digest,0,16))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/, "");
    if (user.nonce!==nonce || user.at_hash!==hash) throw Error("Mismatched Google authorization. Sign in again.");
  } else {
    if (nonce) throw Error("Google did not return a signed identity. Please reconnect.");
    const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers:{Authorization:"Bearer "+token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
    if (!res.ok) throw Error("Unable to confirm the Gmail address.");
    user = await res.json();
  }
  if (user.email_verified !== true || !user.email) throw Error("Unable to confirm the Gmail address.");
  account = { token, email:user.email, id:crypto.randomUUID(), expires:Date.now() + reply.expires_in * 1000 - 30000 };
  return status();
}

const ledgerKey = id => "shortlist-mail-v2:" + account.email.toLowerCase() + ":" + id;
function delivery(id) {
  if (!account) return null;
  return localStorage.getItem(ledgerKey(id)) || localStorage.getItem("shortlist-mail-v1:" + id);
}
const gmailHost = "https://gmail.googleapis.com";
const probeURL = gmailHost + "/$discovery/rest?version=v1&fields=name";
const sendURL = gmailHost + "/gmail/v1/users/me/messages/send";

function googleRequest(url,token,body) {
  return new Promise((resolve,reject)=>{
    const req=new XMLHttpRequest();
    req.open(token ? "POST" : "GET",url);
    req.timeout=token ? 30000 : 10000;
    req.responseType="json";
    if (token) {
      req.setRequestHeader("Authorization","Bearer "+token);
      req.setRequestHeader("Content-Type","application/json");
    }
    req.onerror=req.ontimeout=req.onabort=()=>reject(Error("Gmail connection unavailable."));
    req.onload=()=>req.status ? resolve({status:req.status,ok:req.status>=200 && req.status<300,data:req.response}) : reject(Error("No Gmail response."));
    req.send(body);
  });
}

export async function checkGmailNetwork() {
  const response=await googleRequest(probeURL);
  if (!response.ok || response.data?.name!=="gmail") throw Error("Gmail connection unavailable.");
}

function submitMail(token,raw) {
  const body=JSON.stringify({raw});
  if (typeof XMLHttpRequest!=="undefined") return googleRequest(sendURL,token,body);
  return fetch(sendURL,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body,redirect:"error",signal:AbortSignal.timeout(30000)});
}

async function send({items, attachment, resumes, connectionId, limit}) {
  if (sending || !status().connected || account.id !== connectionId) throw Error("Reconnect Gmail and review this batch again.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 25 || !items.length || items.length > limit ||
      new Set(items.map(m=>m.email.trim().toLowerCase())).size !== items.length ||
      items.some(m => !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(m.email))) throw Error("Check the recipient addresses and batch size.");
  if (items.some(item=>item.holdContact)) throw Error("Verify held recipients before sending.");
  if (items.some(item=>item.resumeId && (!resumes?.[item.resumeId]?.data ||
    !/\.(pdf|docx)$/i.test(resumes[item.resumeId].name)))) throw Error("Missing résumé. Review your drafts again.");
  const session = account;
  const results = [];
  sending = true;
  try {
    if (typeof XMLHttpRequest!=="undefined") {
      try { await checkGmailNetwork(); }
      catch { throw Error("Could not reach Gmail. No messages submitted. Check your connection."); }
    }
    for (const item of items) {
      if (!status().connected || account !== session) break;
      const key = ledgerKey(item.id);
      const previous = delivery(item.id);
      if (previous) { results.push(JSON.parse(previous)); continue; }
      const encoded = new TextEncoder().encode(makeMessage(item, item.resumeId ? resumes[item.resumeId] : attachment, true));
      let binary = "";
      for (let i=0; i<encoded.length; i+=8192) binary += String.fromCharCode(...encoded.subarray(i,i+8192));
      const raw = btoa(binary).replaceAll("+","-").replaceAll("/","_").replace(/=+$/, "");
      const record = {id:item.id, status:"unconfirmed", detail:"Check Sent before retrying."};
      localStorage.setItem(key, JSON.stringify(record));
      try {
        const response = await submitMail(session.token,raw);
        if (response.ok) {
          record.status = "sent";
          record.detail = "Confirmed by Gmail.";
          localStorage.setItem(key, JSON.stringify(record));
        } else if (response.status < 500) {
          record.status = "failed";
          record.detail = "Gmail declined the request. Check your authorization and quota.";
          localStorage.removeItem(key);
          if (response.status === 401 && account === session) account = null;
        }
      } catch { /* Keep the uncertainty marker after transport errors. */ }
      results.push(record);
      if (record.status !== "sent") break;
    }
    return {results};
  } finally { sending = false; }
}

// Only anonymous searches are safe to replay. Never retry mail or provider calls.
function publicSearchXHR(body,signal,timeout) {
  return new Promise((resolve,reject)=>{
    const req=new XMLHttpRequest();
    req.open("POST","/api/discover");
    req.responseType="json";
    req.timeout=timeout;
    req.setRequestHeader("Content-Type","application/json");
    const abort=()=>req.abort();
    signal?.throwIfAborted();
    signal?.addEventListener("abort",abort,{once:true});
    req.onloadend=()=>signal?.removeEventListener("abort",abort);
    req.onload=()=>resolve({status:req.status,result:req.response});
    req.onerror=req.ontimeout=req.onabort=()=>reject(Error("Job search connection interrupted."));
    req.send(body);
  });
}

async function publicSearch(data,signal) {
  const body=JSON.stringify({...data,keys:{}});
  const timeout=data.contactSearch ? 36000 : 65000;
  const unavailable="Couldn’t reach the job service. Check your connection and try again. Your saved applications are unchanged.";
  const attempts=[
    async()=>{
      const timer=AbortSignal.timeout(timeout);
      const response=await fetch("/api/discover",{method:"POST",headers:{"Content-Type":"application/json"},
        body,cache:"no-store",redirect:"error",signal:signal ? AbortSignal.any([signal,timer]) : timer});
      return {status:response.status,result:await response.json().catch(()=>null)};
    },
    ()=>publicSearchXHR(body,signal,timeout)
  ];
  for (const attempt of attempts) {
    if (signal?.aborted) throw signal.reason;
    let reply;
    try { reply=await attempt(); }
    catch {
      if (signal?.aborted) throw signal.reason;
      continue;
    }
    const {status,result}=reply;
    if (status===429) throw Error("Too many searches. Try again in a minute.");
    if (status>=400 && status<500) throw Error(result?.error || "Check the search filters and try again.");
    if (status>=500 || !result || !status) continue;
    if (result.error) throw Error(result.error);
    if (Array.isArray(result.jobs)) return result;
  }
  // Some clients cannot complete POST requests. A data module loads through
  // the browser resource loader, with no executable content from job feeds.
  const filters=JSON.stringify(publicFilters(data));
  const url="/public-listings.js?"+new URLSearchParams({filters,v:String(Date.now())});
  const limit=AbortSignal.timeout(timeout);
  const stop=signal ? AbortSignal.any([signal,limit]) : limit;
  stop.throwIfAborted();
  let cancel;
  try {
    const {default:result}=await Promise.race([
      import(url),
      new Promise((_,reject)=>{
        cancel=()=>reject(stop.reason);
        stop.addEventListener("abort",cancel,{once:true});
      })
    ]);
    if (Array.isArray(result?.jobs)) return result;
  } catch {
    if (signal?.aborted) throw signal.reason;
  } finally { stop.removeEventListener("abort",cancel); }
  throw Error(unavailable+" (Public feed unavailable.)");
}

export async function request(endpoint, options) {
  if (endpoint === "resume") return extract(options.body);
  const data = JSON.parse(options.body);
  if (endpoint === "keys/save" || endpoint === "keys/status") {
    if (data.clear) keys.clear();
    for (const name of providers) {
      const value = data[name + "Key"]?.trim();
      if (!value) continue;
      if (!/^[!-~]{1,300}$/.test(value)) throw Error("Check your API key.");
      keys.set(name,value);
    }
    return Object.fromEntries(providers.map(p => [p,{saved:keys.has(p),configured:keys.has(p)}]));
  }
  if (endpoint === "gmail/status") return status();
  if (endpoint === "gmail/disconnect") { account = null; clientId = productionClient; return status(); }
  if (endpoint === "gmail/results") return {results:data.ids.map(id=>JSON.parse(delivery(id))).filter(Boolean)};
  if (endpoint === "gmail/send") return navigator.locks.request("shortlist-send",()=>send(data));
  if (!["discover","draft","resume-roles"].includes(endpoint)) throw Error("Unknown operation.");
  const needed = endpoint !== "discover" ? [data.provider] :
    data.publicOnly ? [] : ["brave","gemini",...(data.includeRelated ? ["groq"] : [])];
  if (endpoint==="discover" && (data.publicOnly===true || !needed.some(k=>keys.has(k))))
    return publicSearch({...data,publicOnly:true},options.signal);
  const response = await fetch("/api/"+endpoint, {method:"POST", ...options, redirect:"error", cache:"no-store",
    body:JSON.stringify({...data,keys:Object.fromEntries(needed.map(k=>[k,keys.get(k)]))})});
  const result = await response.json().catch(()=>({error:"The search service is busy. Retry with fewer sources."}));
  if (!response.ok || result.error) throw Error(result.error || "Request failed.");
  return result;
}
