import { createServer } from "node:http";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile);
const port = Number(process.env.PORT || 8080);
const text = (value, max = 16000) => typeof value === "string" ? value.trim().slice(0, max) : "";
const staticFiles = {
  "/assets/briefcase.webp": ["assets/briefcase.webp", "image/webp"],
  "/": ["index.html", "text/html"], "/styles.css": ["styles.css", "text/css"],
  "/app.js": ["app.js", "text/javascript"], "/jobs.js": ["jobs.js", "text/javascript"],
  "/discovery.js": ["discovery.js", "text/javascript"],
  "/resume.js": ["resume.js", "text/javascript"],
};

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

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

function plainHTML(value) {
  const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  const unescape = str => str.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] !== "#") return entities[code] || whole;
    const num = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return num > 0 && num <= 0x10ffff ? String.fromCodePoint(num) : whole;
  });
  const source = text(value, 80000);
  const html = !/<[a-z]/i.test(source) && source.includes("&lt;") ? unescape(source) : source;
  return unescape(html.replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, "")
    .replace(/<br\s*\/?>|<\/(?:p|li|div|h\d)>/gi, "\n").replace(/<[^>]*>/g, ""))
    .replace(/\n{3,}/g, "\n\n").trim();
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
    if (request.method === "GET" && Object.hasOwn(staticFiles, path)) {
      const [filename, type] = staticFiles[path];
      response.writeHead(200, { "Content-Type": type.startsWith("image/") ? type : `${type}; charset=utf-8`, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
      response.end(await readFile(new URL(filename, import.meta.url)));
      return;
    }
    if (path !== "/api/resume" || request.method !== "POST") return send(response, 404, { error: "Not found." });
    if (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) throw new RequestError("Use the local Shortlist page.", 403);
    if (path === "/api/resume") {
      const file = await body(request, 2_000_000);
      try {
        return send(response, 200, await extractResume(file, request.headers["x-resume-type"]));
      } catch {
        throw new RequestError("Résumé text could not be extracted. You can paste it manually.", 422);
      }
    }
  } catch (error) {
    send(response, error.status || 500, { error: error.status ? error.message : "Shortlist could not complete the request." });
  }
}).listen(port, "127.0.0.1", () => console.log(`Shortlist is ready at http://localhost:${port}`));
