import { cp, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

// Only browser assets belong in the public deployment.
await mkdir("dist/assets", { recursive: true });
for (const file of [
  "applications.js", "app.js", "jobs.js", "styles.css", "discovery.js", "resume.js", "search-cache.js",
  "assets/briefcase.webp", "assets/envelope.webp", "assets/search.webp",
]) await copyFile(file, "dist/" + file);
const html = await readFile("index.html", "utf8");
const sync = process.env.GOOGLE_CLIENT_ID && process.env.DATABASE_URL ? " data-sync" : "";
await writeFile("dist/index.html", html.replace('<html lang="en">', `<html lang="en" data-public${sync}>`));

for (const [source, filename] of [
  ["online.js","online.js"],
  ["node_modules/pdfjs-dist/build/pdf.min.mjs","pdf.min.mjs"],
  ["node_modules/pdfjs-dist/build/pdf.worker.min.mjs","pdf.worker.min.mjs"],
  ["node_modules/fflate/esm/browser.js","fflate.js"],
  ["node_modules/fflate/LICENSE","fflate-license.txt"],
  ["node_modules/pdfjs-dist/LICENSE","pdfjs-license.txt"],
]) await copyFile(source, "dist/" + filename);

await cp("node_modules/jose/dist/webapi", "dist/jose", {recursive:true});
await copyFile("node_modules/jose/LICENSE.md", "dist/jose/LICENSE.md");

// Invalidate the full browser module graph on production releases.
const revision=process.env.VERCEL_GIT_COMMIT_SHA;
if (/^[a-f0-9]{40}$/.test(revision)) {
  for (const name of ["index.html","app.js","online.js","applications.js","jobs.js","resume.js"]) {
    const file="dist/"+name;
    const source=await readFile(file,"utf8");
    await writeFile(file,source.replace(/"(\.\/[a-z-]+\.js)"/g,'"$1?v='+revision+'"'));
  }
}
