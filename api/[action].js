import { draft, search, resumeRoles, RequestError } from "../services.mjs";

const routes = { discover: search, draft, "resume-roles": resumeRoles };

export default async function handle(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  const reply = (status, data) => res.status(status).json(data);
  const action = new URL(req.url, "https://shortlist.invalid").pathname.split("/").pop();
  if (!Object.hasOwn(routes, action)) return reply(404, {error:"Unknown operation."});
  if (req.method !== "POST") return reply(405, {error:"POST required."});
  if (req.headers.origin !== "https://" + req.headers.host || req.headers["sec-fetch-site"] !== "same-origin")
    return reply(403, {error:"Use the Shortlist website."});
  if (req.headers["content-type"] !== "application/json") return reply(415,{error:"Expected JSON."});
  if (+req.headers["content-length"] > 180000) return reply(413,{error:"Request too large."});
  try {
    const input = req.body;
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
