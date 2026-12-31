import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

// Only browser assets belong in the public deployment.
await mkdir("dist/assets", { recursive: true });
for (const file of [
  "app.js", "jobs.js", "styles.css", "discovery.js", "resume.js", "search-cache.js",
  "assets/briefcase.webp", "assets/envelope.webp", "assets/search.webp",
]) await copyFile(file, "dist/" + file);
const html = await readFile("index.html", "utf8");
await writeFile("dist/index.html", html.replace('<html lang="en">', '<html lang="en" data-public>'));
