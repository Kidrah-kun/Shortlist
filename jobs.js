import { portals } from "./discovery.js";

export const sources = [...portals.map(([name]) => name), "Company site", "Other"];
export const stages = ["Saved", "Applied", "Interviewing", "Offer", "Closed"];
export const stageColors = ["#ff653f", "#ffca57", "#48dcb6", "#aa88ff", "#858691"];

export function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

export function safeURL(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

const split = value => (value || "").split(/[,;\n]/).map(item => item.trim()).filter(Boolean);
const tokens = value => new Set(String(value).toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? []);
function contains(text, phrase) {
  const normalized = value => (value.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? []).join(" ");
  const query = normalized(phrase);
  return Boolean(query && ` ${normalized(text)} `.includes(` ${query} `));
}

export function analyze(job, profile) {
  const skills = [...new Map(split(profile.skills).map(skill => [skill.toLowerCase(), skill])).values()];
  const text = `${job.title} ${job.description || ""}`;
  const matched = skills.filter(skill => contains(text, skill));
  const evidence = (profile.evidence || "").split("\n").map(line => line.trim()).filter(Boolean);
  const best = evidence.map(line => ({
    line,
    score: matched.filter(skill => contains(line, skill)).length,
  })).sort((a, b) => b.score - a.score)[0];
  const roleTokens = tokens(job.title);
  const generic = new Set(["intern", "internship", "junior", "entry", "level", "the", "and"]);
  const roleMatch = split(profile.roles).some(role => [...tokens(role)].some(word => !generic.has(word) && roleTokens.has(word)));
  const locationMatch = split(profile.location).some(location => contains(job.location || "", location));
  const configured = Boolean(skills.length || split(profile.roles).length || split(profile.location).length);
  const score = Math.min(60, matched.length * 20) + (roleMatch ? 25 : 0) + (locationMatch ? 15 : 0);
  return { configured, score, matched, roleMatch, locationMatch, evidence: best?.score ? best.line : "" };
}

export function findEmails(text) {
  return [...new Set((text.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi) || []).map(email => email.toLowerCase()))];
}

export function makeDraft(job, profile, attachment) {
  const match = analyze(job, profile);
  const lines = [`I'm reaching out about the ${job.title} opening at ${job.company}.`];
  if (match.evidence) lines.push(match.evidence);
  else if (match.matched.length) lines.push(`My background includes ${new Intl.ListFormat("en").format(match.matched)}, which stood out to me in the posting.`);
  else lines.push("[Add a project or experience that connects to this role.]");
  lines.push("I'd welcome the chance to discuss how I could contribute to your team.");
  if (attachment) lines.push("I've attached my résumé for context.");
  return {
    subject: `${job.title} at ${job.company}${profile.name ? ` — ${profile.name}` : ""}`,
    body: `Hi ${job.contactName || `${job.company} hiring team`},\n\n${lines.join("\n\n")}\n\nBest,\n${profile.name || "[Your name]"}`,
    email: job.email || "",
  };
}

function encodeUTF8(value) {
  return btoa(Array.from(new TextEncoder().encode(value), byte => String.fromCharCode(byte)).join(""));
}

export function makeMessage(draft, attachment, sending = false) {
  const clean = text => text.replace(/[\r\n]/g, "");
  const wrap = text => text.match(/.{1,76}/g)?.join("\r\n") || "";
  const body = [
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64", "",
    wrap(encodeUTF8(draft.body)),
  ];
  const headers = [`To: ${clean(draft.email)}`, `Subject: =?UTF-8?B?${encodeUTF8(clean(draft.subject))}?=`, "MIME-Version: 1.0"];
  if (!sending) headers.push("X-Unsent: 1");
  if (!attachment) return [...headers, ...body].join("\r\n");
  const boundary = `shortlist-${crypto.randomUUID()}`;
  const filename = attachment.name.replace(/[^a-z0-9 ._-]/gi, "_");
  return [
    ...headers, `Content-Type: multipart/mixed; boundary="${boundary}"`, "",
    `--${boundary}`, ...body,
    `--${boundary}`, "Content-Type: application/octet-stream",
    "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; filename="${filename}"`, "",
    wrap(attachment.data), `--${boundary}--`, "",
  ].join("\r\n");
}

// Portable summary only. Never serialize the whole job or workspace.
export function pipelineFile(jobs) {
  return JSON.stringify({format:"shortlist-pipeline-v1", jobs:jobs.map(({title,company,stage})=>({title,company,stage}))});
}

export function readPipeline(text, existing) {
  const data = JSON.parse(text);
  if (data?.format !== "shortlist-pipeline-v1" || !Array.isArray(data.jobs)) throw Error("Invalid file");
  const key = job => JSON.stringify([job.title.trim(),job.company.trim()]).toLowerCase();
  const known = new Set(existing.map(key));
  const additions = [];
  for (const {title, company, stage} of data.jobs) {
    if (!stages.includes(stage) || ![title,company].every(s=>typeof s==="string" && s.trim() && s.length<=160))
      throw Error("Invalid role");
    const id = key({title,company});
    if (known.has(id)) continue;
    known.add(id);
    additions.push({id:crypto.randomUUID(),title:title.trim(),company:company.trim(),stage,
      location:"",source:"Other",description:"",url:"",email:"",outreach:"Not contacted"});
  }
  return additions;
}
