import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
const port = Number(process.env.PORT || 8080);
const staticFiles = {
  "/assets/briefcase.webp": ["assets/briefcase.webp", "image/webp"],
  "/": ["index.html", "text/html"], "/styles.css": ["styles.css", "text/css"],
  "/app.js": ["app.js", "text/javascript"], "/jobs.js": ["jobs.js", "text/javascript"],
  "/discovery.js": ["discovery.js", "text/javascript"],
};

class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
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
    send(response, 404, { error: "Not found." });
  } catch (error) {
    send(response, error.status || 500, { error: error.status ? error.message : "Shortlist could not complete the request." });
  }
}).listen(port, "127.0.0.1", () => console.log(`Shortlist is ready at http://localhost:${port}`));
