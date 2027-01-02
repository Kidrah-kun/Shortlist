import { randomBytes, randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { makeMessage } from "./jobs.js";

const scope = "https://www.googleapis.com/auth/gmail.send";
const folder = join(homedir(), ".shortlist");
const ledgerFile = join(folder, "gmail-sends.json");
const accountFile = join(folder, "gmail-account.json");
const oauthEndpoint = "https://oauth2.googleapis.com/token";
const validEmail = email => typeof email === "string" && email.length <= 254 &&
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email);
let pending;
let active = false;
let changingAccount = false;
const savedAccount = await readAccount();
let savedClient = savedAccount?.client;
let connection = validEmail(savedAccount?.email) && validClient(savedClient) && typeof savedAccount?.refresh === "string" && savedAccount.refresh
  ? { client: savedClient, email: savedAccount.email, refresh: savedAccount.refresh, id: savedAccount.id || randomUUID(), expires: 0 }
  : undefined;

class MailError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function validClient(client) {
  return typeof client?.client_id === "string" && /^[a-z0-9.-]+\.apps\.googleusercontent\.com$/i.test(client.client_id) &&
    typeof client?.client_secret === "string" && Boolean(client.client_secret.trim()) && client.client_secret.length <= 300;
}

function credentials(input = {}) {
  const clientId = process.env.GMAIL_CLIENT_ID || input.clientId || savedClient?.client_id;
  const suppliedSecret = input.clientSecret || (clientId === savedClient?.client_id ? savedClient?.client_secret : "");
  const client = { client_id: clientId, client_secret: process.env.GMAIL_CLIENT_SECRET || suppliedSecret };
  if (!validClient(client)) {
    throw new MailError("Enter a Google OAuth client ID and client secret first.");
  }
  return { ...client, client_secret: client.client_secret.trim() };
}

async function readAccount() {
  try { return JSON.parse(await readFile(accountFile, "utf8")); } catch { return null; }
}

async function saveAccount(client, account) {
  const temp = `${accountFile}.${randomUUID()}.tmp`;
  await mkdir(folder, { recursive: true, mode: 0o700 });
  try {
    await writeFile(temp, JSON.stringify({ client, email: account?.email, refresh: account?.refresh, id: account?.id }), { mode: 0o600, flag: "wx" });
    await rename(temp, accountFile);
  } finally {
    await rm(temp, { force: true });
  }
}

async function tokenRequest(parameters) {
  const result = await fetch(oauthEndpoint, {
    method: "POST", redirect: "error", body: new URLSearchParams(parameters), signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!result?.ok) {
    const detail = await result?.json().catch(() => null);
    if (parameters.grant_type === "refresh_token" && ["invalid_grant", "invalid_client"].includes(detail?.error)) {
      throw Object.assign(new MailError("Your Gmail permission expired or was revoked. Sign in with Google again.", 401), { reconnect: true });
    }
    throw new MailError("Google could not authorize Gmail. Check the OAuth client, consent screen, and redirect URI.", 502);
  }
  const grant = await result.json();
  if (!grant.access_token) throw new MailError("Google did not return a Gmail access token.", 502);
  return grant;
}

export function beginGmail(input, host) {
  if (active || changingAccount) throw new MailError("Wait for the current Gmail operation to finish.", 409);
  const client = credentials(input);
  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(32).toString("base64url");
  const redirect = `http://${host}/oauth/gmail/callback`;
  const returnTo = input.returnTo === "outreach" ? "outreach" : "overview";
  pending = { client, verifier, state, redirect, returnTo, expires: Date.now() + 10 * 60_000 };
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, state, scope: `${scope} openid email`, response_type: "code",
    access_type: "offline", prompt: "consent", code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  return { url: url.href };
}

export async function finishGmail(params, host) {
  const authorization = pending;
  if (!authorization || authorization.expires <= Date.now() || params.get("state") !== authorization.state ||
    authorization.redirect !== `http://${host}/oauth/gmail/callback`) throw new MailError("The Google authorization request expired or did not match.");
  pending = undefined;
  if (active || changingAccount || !params.get("code")) throw new MailError("Gmail connection was not approved.");
  changingAccount = true;
  try {
    const grant = await tokenRequest({
      ...authorization.client, code: params.get("code"), code_verifier: authorization.verifier,
      redirect_uri: authorization.redirect, grant_type: "authorization_code",
    });
    if (!String(grant.scope || "").split(" ").includes(scope)) throw new MailError("Allow the Gmail send permission to connect.");
    const accountResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      redirect: "error", headers: { Authorization: `Bearer ${grant.access_token}` }, signal: AbortSignal.timeout(12000),
    });
    const account = accountResponse.ok ? await accountResponse.json() : {};
    if (!validEmail(account.email) || account.email_verified !== true) throw new MailError("Google could not verify the connected Gmail address.", 502);
    const client = authorization.client;
    const sameAccount = connection?.email === account.email && connection.client.client_id === client.client_id;
    const refresh = grant.refresh_token || (sameAccount ? connection.refresh : "");
    if (!refresh) throw new MailError("Google did not grant offline access. Try signing in and granting Gmail access again.");
    const next = { client, access: grant.access_token, refresh, expires: Date.now() + grant.expires_in * 1000, email: account.email, id: randomUUID() };
    await saveAccount(client, next);
    savedClient = client;
    connection = next;
    return authorization.returnTo;
  } finally {
    changingAccount = false;
  }
}

export async function disconnectGmail() {
  if (active || changingAccount) throw new MailError("Wait for the current Gmail operation to finish.", 409);
  changingAccount = true;
  try {
    await saveAccount(savedClient);
    connection = undefined;
    pending = undefined;
    return statusGmail();
  } finally {
    changingAccount = false;
  }
}

export function statusGmail() {
  const connected = Boolean(connection && (connection.refresh || connection.expires > Date.now()));
  const configured = validClient(savedClient) || validClient({ client_id: process.env.GMAIL_CLIENT_ID, client_secret: process.env.GMAIL_CLIENT_SECRET });
  return { connected, configured, sending: active, email: connected ? connection.email : "", connectionId: connected ? connection.id : "" };
}

async function accessToken() {
  if (!statusGmail().connected) throw new MailError("Connect Gmail before sending.", 409);
  if (connection.expires > Date.now() + 60000 || !connection.refresh) return connection.access;
  let grant;
  try {
    grant = await tokenRequest({ ...connection.client, refresh_token: connection.refresh, grant_type: "refresh_token" });
  } catch (error) {
    if (error.reconnect) {
      await saveAccount(savedClient);
      connection = undefined;
    }
    throw error;
  }
  connection.access = grant.access_token;
  connection.expires = Date.now() + grant.expires_in * 1000;
  if (grant.refresh_token && grant.refresh_token !== connection.refresh) {
    connection.refresh = grant.refresh_token;
    await saveAccount(connection.client, connection);
  }
  return connection.access;
}

async function readLedger() {
  try {
    return JSON.parse(await readFile(ledgerFile, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw new MailError("The Gmail send log could not be read. No messages were sent.", 500);
  }
}

async function writeLedger(ledger) {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const temp = `${ledgerFile}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(ledger), { mode: 0o600 });
  await rename(temp, ledgerFile);
}

export async function resultsGmail(input) {
  const ledger = await readLedger();
  const ids = Array.isArray(input.ids) ? input.ids.slice(0, 500) : [];
  return { results: ids.filter(id => typeof id === "string" && Object.hasOwn(ledger, id))
    .map(id => ({ id, ...ledger[id] })) };
}

export async function sendGmail(input) {
  if (active || changingAccount) throw new MailError("Wait for the current Gmail operation to finish.", 409);
  if (!connection || input.connectionId !== connection.id) throw new MailError("The Gmail connection changed. Review the batch again before sending.", 409);
  const { items, limit } = input;
  const selected=item=>item?.resumeId ? input.resumes?.[item.resumeId] : input.attachment;
  if (!Array.isArray(items) || items.length < 1 || items.length > 25 || !Number.isInteger(limit) || limit < 1 || items.length > limit || limit > 25) {
    throw new MailError("Select 1–25 approved messages within your send limit.");
  }
  const ids = new Set();
  const recipients = new Set();
  for (const item of items) {
    const { id, email, subject, body } = item || {};
    const attachment=selected(item);
    if (item?.holdContact || (item?.resumeId && !attachment)) throw new MailError("Review the recipient and selected résumé.");
    if (attachment && (typeof attachment.name !== "string" || !/\.(pdf|docx)$/i.test(attachment.name) ||
        typeof attachment.data !== "string" || attachment.data.length > 2_666_668 || !/^[a-z0-9+/]+={0,2}$/i.test(attachment.data))) {
      throw new MailError("Re-upload your résumé before sending this batch.");
    }
    if (typeof id !== "string" || !/^[\da-f-]{36}$/i.test(id) || !validEmail(email) ||
        typeof subject !== "string" || !subject.trim() || subject.length > 250 ||
        typeof body !== "string" || !body.trim() || body.length > 12000 ||
        /\[(?:Your name|Add a project)[^\]]*\]/i.test(body) || (!attachment && /\b(?:I(?:'|’)ve attached|please find attached|résumé is attached)\b/i.test(body))) {
      throw new MailError("Every message needs a valid recipient, a finished draft and any résumé promised in the message.");
    }
    const recipient = email.toLowerCase();
    if (ids.has(id) || recipients.has(recipient)) throw new MailError("Select only one message per recipient in each batch.");
    ids.add(id);
    recipients.add(recipient);
  }
  active = true;
  try {
    const ledger = await readLedger();
    const results = [];
    for (const item of items) {
      const previous = ledger[item.id];
      if (previous) {
        results.push({ id: item.id, ...previous });
        continue;
      }
      const token = await accessToken();
      const message = makeMessage(item, selected(item), true);
      ledger[item.id] = { status: "unconfirmed", detail: "Verify this message in Gmail Sent before sending again.", date: new Date().toISOString() };
      await writeLedger(ledger);
      let response;
      try {
        response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
          method: "POST", redirect: "error",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ raw: Buffer.from(message).toString("base64url") }),
          signal: AbortSignal.timeout(22000),
        });
      } catch {
        // Google may have accepted a request even when its response was lost.
      }
      if (response?.ok) {
        const record = await response.json().catch(() => ({}));
        ledger[item.id] = { status: "sent", detail: "Sent via Gmail.", date: new Date().toISOString(), messageId: record.id };
      } else if (response && response.status >= 400 && response.status < 500 && response.status !== 408) {
        delete ledger[item.id];
        await writeLedger(ledger);
        results.push({ id: item.id, status: "failed", detail: `Gmail rejected this message (HTTP ${response.status}). No further messages were attempted.` });
        break;
      }
      await writeLedger(ledger);
      results.push({ id: item.id, ...ledger[item.id] });
      if (ledger[item.id].status !== "sent") break;
    }
    return { results };
  } finally {
    active = false;
  }
}
