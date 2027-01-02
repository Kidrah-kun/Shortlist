import {publicFilters} from "../discovery.js";
import {cachedSearch} from "../preview.mjs";
import {sync} from "../sync.mjs";
const windows = new Map();
import { draft, search, resumeRoles, RequestError } from "../services.mjs";

const routes = { sync, discover: cachedSearch(search), draft, "resume-roles": resumeRoles };

export default async function handle(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  const start = performance.now();
  const reply = (status, data) => {
    const duration = Math.round(performance.now()-start);
    res.setHeader("Server-Timing","app;dur="+duration);
    if (process.env.VERCEL) console.info({route:Object.hasOwn(routes,action)?action:"unknown",status,duration});
    if (status===200 && path==="public-listings.js" && req.method==="GET") {
      res.setHeader("Content-Type","text/javascript; charset=utf-8");
      res.setHeader("Cross-Origin-Resource-Policy","same-origin");
      // The entire feed is a single escaped string literal, never executable listing text.
      return res.status(200).send("export default JSON.parse("+JSON.stringify(JSON.stringify(data)).replaceAll("<","\\u003c")+");");
    }
    return res.status(status).json(data);
  };
  const path = new URL(req.url, "https://shortlist.invalid").pathname.split("/").pop();
  const action=["public-listings.js","public-listings.json"].includes(path) && req.method==="GET" ? "discover" : path;
  if (!Object.hasOwn(routes, action)) return reply(404, {error:"Unknown operation."});
  const resource=action==="discover" && req.method==="GET";
  if (!resource && req.method !== "POST") return reply(405, {error:"POST required."});
  if (req.headers["sec-fetch-site"] !== "same-origin" ||
      ((!resource || req.headers.origin) && req.headers.origin !== "https://" + req.headers.host))
    return reply(403, {error:"Use the Shortlist website."});
  if (!resource && req.headers["content-type"] !== "application/json") return reply(415,{error:"Expected JSON."});
  if (+req.headers["content-length"] > 180000) return reply(413,{error:"Request too large."});
  try {
    const ip = req.headers["x-real-ip"];
    if (ip) {
      const minute = Math.floor(Date.now()/60000);
      const entry = windows.get(ip);
      if (!entry || entry.minute !== minute) {
        if (windows.size >= 10000) windows.delete(windows.keys().next().value);
        windows.set(ip,{minute,count:1});
      } else if (++entry.count>40) return reply(429,{error:"Try again next minute."});
    }
    let input;
    if (resource) {
      const raw=new URL(req.url,"https://shortlist.invalid").searchParams.get("filters");
      if (!raw || raw.length>3500) return reply(400,{error:"Missing or invalid filters."});
      try { input=publicFilters(JSON.parse(raw)); }
      catch { return reply(400,{error:"Invalid public search filters."}); }
    } else input=req.body;
    if (!input || typeof input !== "object" || Array.isArray(input)) return reply(400,{error:"Invalid request."});
    if (Buffer.byteLength(JSON.stringify(input)) > 180000) return reply(413,{error:"Request too large."});
    const keys = Object.create(null);
    for (const name of ["groq", "gemini", "brave"]) {
      const key = input.keys?.[name];
      if (typeof key === "string" && /^[!-~]{1,300}$/.test(key)) keys[name] = key;
    }
    const result = await routes[action]({...input, keys});
    return reply(200,result);
  } catch (error) {
    if (error instanceof RequestError) return reply(error.status,{error:error.message});
    return reply(500,{error:"Shortlist could not complete this request."});
  }
}
