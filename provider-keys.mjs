import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

const providers = ["groq", "gemini", "brave"];
const directory = join(homedir(), ".shortlist");
const filename = join(directory, "provider-keys.json");
let pending = Promise.resolve();

export async function storedKeys() {
  try {
    const stored = JSON.parse(await readFile(filename, "utf8"));
    return Object.fromEntries(providers.filter(provider => typeof stored?.[provider] === "string")
      .map(provider => [provider, stored[provider]]));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw Object.assign(new Error("Shortlist could not read the local API key store."), { status: 500 });
  }
}

export function environmentKey(provider) {
  return process.env[`${provider.toUpperCase()}_API_KEY`] || "";
}

function status(stored) {
  return Object.fromEntries(providers.map(provider => [provider, {
    saved: Boolean(stored[provider]), configured: Boolean(stored[provider] || environmentKey(provider)),
  }]));
}

export async function keysStatus() {
  return status(await storedKeys());
}

export function changeKeys(input) {
  const task = pending.then(async () => {
    const keys = input.clear === true ? {} : await storedKeys();
    if (input.clear !== true) {
      for (const provider of providers) {
        const key = input[`${provider}Key`];
        if (typeof key !== "string" || !key.trim()) continue;
        if (key.length > 300 || /[\s\u0000-\u001f]/u.test(key.trim())) {
          throw Object.assign(new Error(`Enter a valid ${provider} API key.`), { status: 400 });
        }
        keys[provider] = key.trim();
      }
    }
    const temp = join(directory, `.provider-keys-${randomUUID()}.tmp`);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(temp, JSON.stringify(keys), { mode: 0o600, flag: "wx" });
    await rename(temp, filename);
    return status(keys);
  });
  pending = task.catch(() => {});
  return task;
}
