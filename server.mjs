import { createServer } from "node:http";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { draft, search, resumeRoles, text, plainHTML, RequestError } from "./services.mjs";
import { beginGmail, disconnectGmail, finishGmail, resultsGmail, sendGmail, statusGmail } from "./gmail.mjs";
import { changeKeys, environmentKey, keysStatus, storedKeys } from "./provider-keys.mjs";

const exec = promisify(execFile);
const port = Number(process.env.PORT || 8080);
const staticFiles = {
  "/applications.js": ["applications.js", "text/javascript"],
  "/search-cache.js": ["search-cache.js", "text/javascript"],
  "/assets/briefcase.webp": ["assets/briefcase.webp", "image/webp"],
  "/assets/search.webp": ["assets/search.webp", "image/webp"],
  "/assets/envelope.webp": ["assets/envelope.webp", "image/webp"],
  "/": ["index.html", "text/html"], "/styles.css": ["styles.css", "text/css"],
  "/app.js": ["app.js", "text/javascript"], "/jobs.js": ["jobs.js", "text/javascript"],
  "/discovery.js": ["discovery.js", "text/javascript"],
  "/resume.js": ["resume.js", "text/javascript"],
};
async function body(req, max) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > max) throw new RequestError("Request is too large.", 413);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

function extractPDF(file) {
  return new Promise((resolve, reject) => {
    const process = spawn("pdftotext", ["-layout", "-", "-"], { timeout: 8000, stdio: ["pipe", "pipe", "ignore"] });
    const output = [];
    let size = 0;
    process.stdin.on("error", () => {});
    process.on("error", reject);
    process.stdout.on("data", chunk => {
      size += chunk.length;
      if (size <= 1_000_000) output.push(chunk);
      else process.kill();
    });
    process.on("close", code => code === 0 ? resolve(Buffer.concat(output).toString("utf8")) : reject(new Error("PDF extraction failed")));
    process.stdin.end(file);
  });
}

async function extractResume(file, type) {
  let value;
  if (type === "pdf" && file.subarray(0, 5).toString() === "%PDF-") value = await extractPDF(file);
  else if (type === "docx" && file[0] === 0x50 && file[1] === 0x4b) {
    const folder = await mkdtemp(join(tmpdir(), "shortlist-resume-"));
    try {
      const path = join(folder, "resume.docx");
      await writeFile(path, file, { mode: 0o600 });
      const { stdout } = await exec("unzip", ["-p", path, "word/document.xml"], { timeout: 8000, maxBuffer: 1000000 });
      value = plainHTML(stdout.replace(/<\/w:p>/gi, "\n"));
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
  return { text: text(value, 16000) };
}

function send(response, status, payload) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(payload));
}

createServer(async (request, response) => {
  try {
    if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(request.headers.host)) throw new RequestError("Use the local Shortlist address.", 403);
    const url = new URL(request.url || "/", `http://${request.headers.host}`);
    const path = url.pathname;
    if (request.method === "GET" && path === "/oauth/gmail/callback") {
      let result = "connected";
      let returnTo = "";
      try { returnTo = await finishGmail(url.searchParams, request.headers.host); } catch { result = "failed"; }
      response.writeHead(303, { Location: `/?gmail=${result}${returnTo ? `#${returnTo}` : ""}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
      return response.end();
    }
    if (request.method === "GET" && Object.hasOwn(staticFiles, path)) {
      const [filename, type] = staticFiles[path];
      response.writeHead(200, { "Content-Type": type.startsWith("image/") ? type : `${type}; charset=utf-8`, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
      response.end(await readFile(new URL(filename, import.meta.url)));
      return;
    }
    const handlers = {
      "/api/draft": draft, "/api/discover": search, "/api/resume-roles": resumeRoles,
      "/api/keys/status": keysStatus, "/api/keys/save": changeKeys,
      "/api/gmail/start": (input, host) => beginGmail(input, host), "/api/gmail/status": statusGmail,
      "/api/gmail/disconnect": disconnectGmail, "/api/gmail/results": resultsGmail, "/api/gmail/send": sendGmail,
    };
    if ((!Object.hasOwn(handlers, path) && path !== "/api/resume") || request.method !== "POST") return send(response, 404, { error: "Not found." });
    if (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) throw new RequestError("Use the local Shortlist page.", 403);
    if (path === "/api/resume") {
      const file = await body(request, 2_000_000);
      try {
        return send(response, 200, await extractResume(file, request.headers["x-resume-type"]));
      } catch {
        throw new RequestError("Résumé text could not be extracted. You can paste it manually.", 422);
      }
    }
    if (request.headers["content-type"] !== "application/json") throw new RequestError("Expected a JSON request.", 415);
    const raw = await body(request, path === "/api/gmail/send" ? 3_500_000 : 180_000);
    let input;
    try { input = JSON.parse(raw); } catch { throw new RequestError("Invalid JSON."); }
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new RequestError("Invalid request.");
    if ([draft, search, resumeRoles].includes(handlers[path])) {
      const saved = await storedKeys();
      input.keys = Object.fromEntries(["groq", "gemini", "brave"].map(k => [k, saved[k] || environmentKey(k)]));
    }
    send(response, 200, await handlers[path](input, request.headers.host));
  } catch (error) {
    send(response, error.status || 500, { error: error.status ? error.message : "Shortlist could not complete the request." });
  }
}).listen(port, process.env.SHORTLIST_CONTAINER === "1" ? "0.0.0.0" : "127.0.0.1", () => console.log(`Shortlist is ready at http://localhost:${port}`));
