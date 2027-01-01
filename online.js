// Session-only connections. No shared account, token database or browser-persisted keys.
import { makeMessage } from "./jobs.js";
const providers = ["groq", "gemini", "brave"];
const keys = new Map();
let account;
// Public web identifier. Only the registered production origin uses this client.
const productionClient = globalThis.location?.origin === "https://shortlist-three-pi.vercel.app"
  ? "536495197353-d0obannmrguojsue9t93vr5hs7f3ku3l.apps.googleusercontent.com" : "";
let clientId = productionClient;
if (productionClient) loadGoogle();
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
        text += content.items.map(item => item.str || "").join(" ") + "\n";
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
  const token = reply.access_token;
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {headers:{ Authorization:"Bearer " + token }});
  const user = await res.json();
  if (!res.ok || !user.email_verified || !user.email) throw Error("Unable to confirm the Gmail address.");
  account = { token, email:user.email, id:crypto.randomUUID(), expires:Date.now() + reply.expires_in * 1000 - 30000 };
  return status();
}

const ledgerKey = id => "shortlist-mail-v2:" + account.email.toLowerCase() + ":" + id;
function delivery(id) {
  if (!account) return null;
  return localStorage.getItem(ledgerKey(id)) || localStorage.getItem("shortlist-mail-v1:" + id);
}
async function send({items, attachment, connectionId, limit}) {
  if (sending || !status().connected || account.id !== connectionId) throw Error("Reconnect Gmail and review this batch again.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 25 || !items.length || items.length > limit ||
      new Set(items.map(m=>m.email.trim().toLowerCase())).size !== items.length ||
      items.some(m => !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(m.email))) throw Error("Check the recipient addresses and batch size.");
  const session = account;
  const results = [];
  sending = true;
  try {
    for (const item of items) {
      if (!status().connected || account !== session) break;
      const key = ledgerKey(item.id);
      const previous = delivery(item.id);
      if (previous) { results.push(JSON.parse(previous)); continue; }
      const encoded = new TextEncoder().encode(makeMessage(item, attachment, true));
      let binary = "";
      for (let i=0; i<encoded.length; i+=8192) binary += String.fromCharCode(...encoded.subarray(i,i+8192));
      const raw = btoa(binary).replaceAll("+","-").replaceAll("/","_").replace(/=+$/, "");
      const record = {id:item.id, status:"unconfirmed", detail:"Check Sent before retrying."};
      localStorage.setItem(key, JSON.stringify(record));
      try {
        const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
          method:"POST", headers:{Authorization:"Bearer "+session.token,"Content-Type":"application/json"},
          body:JSON.stringify({raw}), signal:AbortSignal.timeout(30000),
        });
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
  const response = await fetch("/api/"+endpoint, {method:"POST", ...options, redirect:"error", cache:"no-store",
    body:JSON.stringify({...data,keys:Object.fromEntries(needed.map(k=>[k,keys.get(k)]))})});
  const result = await response.json().catch(()=>({error:"The search service is busy. Retry with fewer sources."}));
  if (!response.ok || result.error) throw Error(result.error || "Request failed.");
  return result;
}
