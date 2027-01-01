import { analyze, findEmails, safeURL } from "./jobs.js";
import { identifyRoles } from "./resume.js";
import { maxSearchRoles, searchRoles } from "./discovery.js";

export function suggestedRoles(profile) {
  const local = identifyRoles(profile.resumeText || "", profile.skills || "");
  const titles = local.roles.filter(r=>r.title!=="Java Developer" || local.skills.includes("Java")).map(r=>r.title);
  if (local.skills.includes("Machine Learning")) titles.push("Machine Learning", "AI Engineer");
  if (titles.some(t => /developer|software engineer/i.test(t))) titles.push("Software Engineer");
  return searchRoles([profile.roles, ...titles, ...(titles.length ? [] : local.skills)].filter(Boolean).join(",")).slice(0,maxSearchRoles);
}

// A posting can include security contacts, accommodations and fraud warnings.
// Keep the evidence visible and never synthesize an address from a domain.
export function contactFor(job) {
  const content = String(job.description || "").slice(0,30000);
  if (/do not (?:send|email|submit)|no (?:direct )?emails?|applications? (?:only )?(?:via|through) (?:the |our )?(?:portal|website) only/i.test(content)) return null;
  const candidates = [];
  for (const sentence of content.split(/\n+|(?<=[.!?])\s+/)) {
    if (/accommodat|disabilit|accessibility|privacy|fraud|scam|technical support|unsubscribe|complaint/i.test(sentence)) continue;
    for (const email of findEmails(sentence)) {
      const local = email.split("@")[0];
      if (/no[._-]?reply|support|privacy|abuse|security|helpdesk|admin|billing|legal|sales|marketing|press|accessibility/i.test(local)) continue;
      const at = sentence.toLowerCase().indexOf(email);
      const before = sentence.slice(Math.max(0,at-125),at);
      const direct = /\b(?:to )?apply\s*[:,–—-]\s*(?:e-?mail(?: us| me)?\s*(?:at)?\s*:?\s*)?$|application contact\s*:\s*$|(?:send|share|forward|submit|email|mail|drop).{0,65}(?:résumé|resume|cv\b|application|portfolio).{0,35}$|(?:apply|applications?)\s+(?:by|via|to|at)\s*(?:e-?mail)?\s*[:\-]?\s*$/i.test(before);
      if (!direct && !/^(hr|recruit(?:ment|ing|er)?|talent|jobs?|careers?|hiring|internships?|apply)(?:[+.\-_]|$)/i.test(local)) continue;
      candidates.push({email, direct, evidence:sentence.slice(Math.max(0,at-125),at+email.length+60).trim()});
    }
  }
  const direct = candidates.filter(c=>c.direct);
  const best = direct.length ? direct : candidates;
  return new Set(best.map(c=>c.email)).size === 1 ? best[0] : null;
}

export function rankMatches(jobs, profile, saved, junior) {
  const seen = new Set(saved.map(j=>safeURL(j.url)).filter(Boolean));
  const signature = j=>[j.company,j.title,j.location].map(s=>String(s||"").trim().toLowerCase()).join("|");
  const roles = new Set(saved.map(signature));
  const rows = [];
  for (const job of jobs) {
    const url = safeURL(job.url);
    if (!url || !job.title || !job.company || seen.has(url) || roles.has(signature(job))) continue;
    if (junior && /\b(sr\.?|senior|lead|staff|principal|director|head|architect|manager|vp)\b/i.test(job.title)) continue;
    const fit = analyze(job, profile);
    const words = job.title.toLowerCase().split(/[^a-z0-9+#]+/);
    const focused = searchRoles(profile.roles).some(r=>r.toLowerCase().split(/[ -]+/).some(w=>
      w.length>1 && !["developer","engineer","intern","internship","manager","associate","junior","senior"].includes(w) && words.includes(w)));
    if (!fit.matched.length && !(fit.roleMatch && focused)) continue;
    const contact = contactFor(job);
    const entry = /\b(intern(?:ship)?|graduate|fresher|junior|entry.level|trainee)\b/i.test(job.title);
    const priority = fit.score + (entry && junior ? 15 : 0) + (contact?.direct ? 10 : 0);
    rows.push({job:{...job,url}, contact, fit, priority});
    seen.add(url);
    roles.add(signature(job));
  }
  return rows.sort((a,b)=>b.priority-a.priority);
}

export function applicationDraft(job, profile, attachment, contact=contactFor(job)) {
  const fit = analyze(job,profile);
  const skills = fit.matched.slice(0,4);
  const name = profile.name?.trim() || "[Your name]";
  const project = (profile.resumeText || "").split(/\n|(?<=[.!?])\s+/)
    .map(line=>line.trim().replace(/^[•*-]\s*/,""))
    .filter(line=>line.length>=26 && line.length<=240 && !/@|https?:|\d{7,}/i.test(line))
    .find(line=>/^(?:I )?(built|implemented|developed|created|designed|trained|deployed|maintained|improved|led|automated)\b/i.test(line)
      && skills.some(skill=>line.toLowerCase().includes(skill.toLowerCase())));
  const evidence = fit.evidence || (project ? (/^I /i.test(project) ? project : "I "+project.charAt(0).toLowerCase()+project.slice(1)) : "");
  const lines = [
    `Hello ${job.contactName || job.company+" hiring team"},`,
    `I'd like to apply for the ${job.title} position at ${job.company}${job.location && !job.checkRegion ? " ("+job.location+")" : ""}.`,
    skills.length ? `The role's focus on ${new Intl.ListFormat("en").format(skills)} matches my experience.` : "",
    evidence || (!skills.length ? "[Add a project or experience relevant to the role.]" : ""),
    attachment ? "I've attached my résumé for your review." : "",
    `I'd be glad to discuss how I could contribute at ${job.company}.`,
    safeURL(job.url) ? "Posting: "+safeURL(job.url) : "",
    "Best,\n"+name+(profile.sender ? "\n"+profile.sender : "")
  ];
  return {email:job.email || contact?.email || "",subject:`Application for ${job.title} — ${name}`.slice(0,250),body:lines.filter(Boolean).join("\n\n")};
}

export function emailApplication(job, draft) {
  const contact = contactFor(job);
  return Boolean(contact?.direct && draft?.email && contact.email===draft.email.trim().toLowerCase());
}
