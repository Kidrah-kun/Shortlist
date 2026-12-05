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
