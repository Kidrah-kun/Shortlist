import { analyze, findEmails, safeURL, resumeTrack } from "./jobs.js";
import { identifyRoles } from "./resume.js";
import { monthlyPay, matchesType, maxSearchRoles, searchRoles } from "./discovery.js";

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
  const content = String(job.description || "").slice(0,30000)
    .replace(/((?:send|submit|share|forward|email|drop)[^\n@]{0,50}(?:cv|résumé|resume|application)[^\n@]{0,20}[:\-]?)\s*\n\s*(?=[\w.+-]+@)/gi,"$1 ");
  if (/do not (?:send|email|submit|contact)|no unsolicited|only (?:accept|consider) applications (?:through|via)|apply (?:only (?:via|through)|(?:via|through) .{1,40} only)|no recruiters|no (?:direct )?emails?|applications? (?:only )?(?:via|through) (?:the |our )?(?:portal|website) only/i.test(content)) return null;
  const candidates = [];
  for (const sentence of content.split(/\n+|(?<=[.!?])\s+/)) {
    if (/accommodat|disabilit|accessibility|privacy|fraud|scam|technical support|equal opportunity|report (?:a |any )?|unsubscribe|complaint/i.test(sentence)) continue;
    for (const email of findEmails(sentence)) {
      const local = email.split("@")[0];
      if (/no[._-]?reply|support|privacy|abuse|security|helpdesk|admin|billing|legal|sales|marketing|press|accessibility/i.test(local)) continue;
      const at = sentence.toLowerCase().indexOf(email);
      const before = sentence.slice(Math.max(0,at-125),at);
      const direct = /\b(?:to )?apply\s*[:,–—-]\s*(?:e-?mail(?: us| me)?\s*(?:at)?\s*:?\s*)?$|application contact\s*:\s*$|(?:send|share|forward|submit|email|mail|drop)[^@]{0,65}(?:résumé|resume|cv\b|application|portfolio)[^@]{0,35}$|(?:apply|applications?)\s+(?:by|via|to|at)\s*(?:e-?mail)?\s*[:\-]?\s*$/i.test(before);
      const recruiter = /\b(?:recruiter|hiring manager|hr (?:manager|partner|lead)|talent acquisition|head of people|recruiting (?:lead|manager|partner))\b/i.test(before.slice(-85))
        && !before.includes("@") && !/third.party|agency|agencies|do not|don’t|don't/i.test(sentence);
      const team = /^(?:hr|recruit(?:ment|ing|er)?|talent|hiring)(?:[+.\-_]|$)/i.test(local);
      if (!direct && !recruiter && !/^(hr|recruit(?:ment|ing|er)?|talent|jobs?|careers?|hiring|internships?|apply)(?:[+.\-_]|$)/i.test(local)) continue;
      const name=recruiter && (before.match(/(?:[Rr]ecruiter|[Hh]iring [Mm]anager|[Tt]alent [Aa]cquisition|HR [Mm]anager)[:–, -]+([A-Z][a-z]{1,24} [A-Z][a-z]{1,24})[,:() –-]*(?:at |<)?$/)?.[1] ||
        before.match(/([A-Z][a-z]{1,24} [A-Z][a-z]{1,24})[ (,–-]+(?:[Tt]echnical )?(?:[Rr]ecruiter|[Hh]iring [Mm]anager|[Tt]alent [Aa]cquisition|HR [Mm]anager)[),: –-]*(?:at |<)?$/)?.[1]);
      candidates.push({email, name:name||"", direct, kind:team ? "HR team" : recruiter ? "Recruiter" : direct ? "Application" : "Careers inbox", evidence:sentence.slice(Math.max(0,at-125),at+email.length+60).trim()});
    }
  }
  const direct = candidates.filter(c=>c.direct);
  const people = candidates.filter(c=>c.kind==="Recruiter");
  const best = direct.length ? direct : people.length ? people : candidates;
  return new Set(best.map(c=>c.email)).size === 1 ? best[0] : null;
}

export function rankMatches(jobs, profile, saved, junior) {
  const seen = new Set(saved.map(j=>safeURL(j.url)).filter(Boolean));
  const signature = j=>[j.company,j.title,j.location].map(s=>String(s||"").trim().toLowerCase().replace(/[\s–—-]+/g," ")).join("|");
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
  const projects = (profile.resumeText || "").replace(/\n\s*(?=[a-z])/g," ").split(/\n|(?<=[.!?])\s+|[•]/)
    .map(line=>line.trim().replace(/^[•*-]\s*/,""))
    .filter(line=>line.length>=26 && line.length<=240 && !/@|https?:|\d{7,}/i.test(line))
    .filter(line=>/^(?:I )?(built|implemented|developed|created|designed|trained|deployed|maintained|improved|led|automated)\b/i.test(line)
      && /[.!?]$/.test(line));
  const relevance=line=>skills.filter(skill=>line.toLowerCase().includes(skill.toLowerCase())).length;
  const project=projects.filter(line=>relevance(line)).sort((a,b)=>relevance(b)-relevance(a))[0] ||
    (/\b(?:AI|ML|machine learning|NLP)\b/i.test(job.title) && projects.find(line=>/\b(?:NLP|classification|models|machine learning|pipeline)\b/i.test(line)));
  const evidence = fit.evidence || (project ? (/^I /i.test(project) ? project : "I "+project.charAt(0).toLowerCase()+project.slice(1)) : "");
  const inquiry = contact && !contact.direct;
  const lines = [
    `Hello ${job.contactName || job.company+" hiring team"},`,
    inquiry ? `I’m interested in the ${job.title} opening at ${job.company}. Could you point me to the right person or forward my details to the hiring team?` : `I'd like to apply for the ${job.title} position at ${job.company}${job.location && !job.checkRegion ? " ("+job.location+")" : ""}.`,
    skills.length ? `The role's focus on ${new Intl.ListFormat("en").format(skills)} matches my experience.` : "",
    evidence || (!skills.length ? "[Add a project or experience relevant to the role.]" : ""),
    attachment ? "I've attached my résumé for your review." : "",
    `I'd be glad to discuss how I could contribute at ${job.company}.`,
    safeURL(job.url) ? "Posting: "+safeURL(job.url) : "",
    "Best,\n"+name+(profile.sender ? "\n"+profile.sender : "")
  ];
  return {email:job.email || contact?.email || "",subject:`${inquiry ? "Inquiry about" : "Application for"} ${job.title} — ${name}`.slice(0,250),body:lines.filter(Boolean).join("\n\n")};
}

export function emailApplication(job, draft) {
  if (job.review) return job.review.channel==="Email application" &&
    !!job.review.recipient && job.review.recipient===draft?.email?.trim().toLowerCase();
  const contact = contactFor(job);
  return Boolean(contact?.direct && draft?.email && contact.email===draft.email.trim().toLowerCase());
}

export function resumeName(text) {
  const first = String(text || "").trim().split(/\n|[|•·]|https?:|[\w.+-]+@|\+?\d/)[0].trim();
  return first.length <= 65 && /^[\p{Lu}][\p{L}.'’-]*(?: +[\p{Lu}][\p{L}.'’-]*){1,3}$/u.test(first)
    && !/\b(resume|curriculum|vitae|engineer|developer|skills|summary|student|profile|education|experience|designer|analyst|fullstack|intern|projects)\b/i.test(first) ? first : "";
}

const terms = s => String(s || "").toLowerCase().split(",").map(x=>x.trim()).filter(Boolean);
const talent = row => ["Recruiter","HR team"].includes(row.contact?.kind);
export function refine(rows, f={}, now=Date.now()) {
  const required=terms(f.required), excluded=terms(f.excluded), companies=terms(f.companies);
  const blocked=terms(f.blocked), places=terms(f.places);
  const date = row=>Date.parse(row.job.postedAt)||0;
  const salary = row=>monthlyPay(row.job.pay)??-1;
  const filtered=rows.filter(row=>{
    const {job:j,fit,contact}=row;
    const text=[j.title,j.description].join(" ").toLowerCase();
    const company=String(j.company||"").toLowerCase();
    const place=String(j.location||"").toLowerCase();
    if (fit.score<Number(f.fit||0) || !required.every(t=>text.includes(t)) || excluded.some(t=>text.includes(t)) ||
      blocked.some(t=>company.includes(t)) || (companies.length && !companies.some(t=>company.includes(t))) ||
      (places.length && !places.some(t=>place.includes(t)))) return false;
    if (f.source && f.source!=="Any" && j.source!==f.source) return false;
    if (f.mode && f.mode!=="Any" && j.mode!==f.mode) return false;
    if (f.type && !matchesType(j.title,f.type,j.employmentType)) return false;
    if (f.regional && j.checkRegion) return false;
    if (f.dated && !date(row) || f.days && date(row) && date(row)<now-Number(f.days)*86400000) return false;
    if (salary(row)<0 ? f.knownPay : salary(row)<Number(f.pay||0)) return false;
    const level=/\b(senior|sr|lead|staff|principal|director|head|architect|manager|vp)\b/i.test(j.title) ? "Senior" :
      /\b(interns?|internships?|graduate|junior|fresher|entry.level|trainee|apprentice)\b/i.test(j.title) ? "Early career" : "Other";
    if (f.level && f.level!=="Any" && f.level!==level) return false;
    if (f.channel==="Direct applications" && !contact?.direct || f.channel==="Any email" && !contact ||
        f.channel==="Recruiter or HR" && !talent(row) || f.channel==="No published email" && contact) return false;
    return true;
  });
  const compare = {
    "Highest fit":(a,b)=>b.fit.score-a.fit.score,
    "Newest":(a,b)=>date(b)-date(a),
    "Highest INR pay":(a,b)=>salary(b)-salary(a),
    "Recruiters first":(a,b)=>Number(talent(b))-Number(talent(a)),
    "Direct applications first":(a,b)=>Number(!!b.contact?.direct)-Number(!!a.contact?.direct)
  };
  return Object.hasOwn(compare,f.sort) ? filtered.sort(compare[f.sort]) : filtered;
}

// Pick only contacts cited by the posting. Keep the destination and the
// supporting text together so changing a filter cannot swap a recipient.
export function outreachMatches(jobs, profiles, saved, drafts, prefs) {
  const companies=terms(prefs.companies), people=terms(prefs.people);
  const priorURLs=new Set(saved.filter(j=>j.review || drafts[j.id] || j.stage!=="Saved" || ["Sent","Replied"].includes(j.outreach)).map(j=>j.url));
  const excluded=new Set(saved.filter(j=>priorURLs.has(j.url)).flatMap(j=>[j.email,j.review?.recipient,drafts[j.id]?.email]).filter(Boolean).map(s=>s.toLowerCase()));
  for (const p of profiles) if (p.sender) excluded.add(p.sender.toLowerCase());
  const matches=[];
  const visited=new Set();
  // Prefer the posting with a published contact when the same opening is syndicated.
  const candidates=jobs.map(job=>({job,addressed:!!contactFor(job)}))
    .sort((a,b)=>Number(b.addressed)-Number(a.addressed)).map(row=>row.job);
  for (const profile of profiles) {
    const grad=Number(prefs.graduation || profile.resumeText?.match(/\b(20\d{2})\s*\(expected\)/i)?.[1]);
    const rows=rankMatches(candidates,profile,saved.filter(j=>priorURLs.has(j.url)),prefs.junior);
    for (const row of rows) {
      const {job,contact,fit}=row;
      if (!contact && (!prefs.includePortals || people.length || job.checkRegion || job.description?.includes("@") ||
          (prefs.contact && prefs.contact!=="Any hiring contact") || saved.some(j=>j.url===job.url))) continue;
      if (excluded.has(contact?.email) || !fit.matched.length) continue;
      const batch=job.description?.match(/\b(?:eligible )?batch(?:es)?[: ]+((?:20\d{2})(?:(?:\s*[,/–-]\s*| and | to | or )20\d{2})*)/i)?.[1];
      if (grad>new Date().getFullYear()+1 && /\bfinal.year students? only\b/i.test(job.description)) continue;
      if (grad && batch) {
        const years=batch.match(/20\d{2}/g).map(Number);
        if (!years.includes(grad) && !(/[–-]| to /.test(batch) && grad>=years[0] && grad<=years.at(-1))) continue;
      }
      if (priorURLs.has(job.url) || /^(?:remote|hiring|we.re hiring)\b/i.test(job.title)) continue;
      const roleWords=s=>s.toLowerCase().replace(/machine learning/g,"ml").replace(/artificial intelligence/g,"ai").replace(/(front|back)[ -]end/g,"$1end").replace(/full[ -]?stack/g,"fullstack").match(/[a-z0-9+#]+/g)||[];
      const title=roleWords(job.title);
      const matchesRole=searchRoles(prefs.roles||profile.roles).some(role=>{
        const parts=roleWords(role).filter(w=>!["developer","engineer","internship","intern","junior"].includes(w));
        return (parts.length ? parts : roleWords(role)).every(w=>title.includes(w));
      });
      if (!matchesRole || /\b(?:sales|accounting|marketing|recruiter)\b/i.test(job.title) && !prefs.roles) continue;
      if (prefs.type && !matchesType(job.title,prefs.type,job.employmentType)) continue;
      if (companies.length && !companies.some(s=>job.company.toLowerCase().includes(s))) continue;
      if (people.length && !people.some(s=>contact.name.toLowerCase()===s || contact.name.toLowerCase().split(" ")[0]===s)) continue;
      if (prefs.contact==="HR or recruiter" && !talent(row)) continue;
      if (prefs.contact==="Direct application" && !contact.direct) continue;
      if (job.checkRegion && !prefs.remote) continue;
      if (job.checkRegion && /india/i.test(prefs.place||"India") &&
          /remote\s*\((?:US|USA|EU|UK|canada)\b|only US|US (?:only|remote|work authori[zs]ation)|requires? (?:US|EU) citizenship/i.test(job.description.slice(0,500))) continue;
      if (prefs.junior && /\b(?:[3-9]|[1-9]\d)\+?\s+years\b/i.test(job.description)) continue;
      if (prefs.junior && /\b(?:sde|engineer|developer)\s+(?:iii|iv|v|[3-9])\b/i.test(job.title)) continue;
      if (/\b(?:certification program|training and certification|paid training course)\b/i.test(job.title)) continue;
      const deadline=job.description?.match(/\b(?:apply by|deadline)\s*:?\s*(20\d\d-\d\d-\d\d)\b/i)?.[1];
      if (deadline && Date.parse(deadline+"T23:59:59Z")<Date.now()) continue;
      if (/\b(?:seeking work|looking for work|for hire)\b/i.test(job.company) ||
          /\b(?:training|registration|application|processing) fees? (?:of|payable)|(?:pay|deposit)\s*(?:₹|rs\.?\s*)\d|no longer hiring|applications closed/i.test(job.description)) continue;
      if (prefs.junior && /\b(?:[3-9]|[1-9]\d)\+?\s*(?:years?|yrs?) (?:of )?(?:professional )?experience/i.test(job.description)) continue;
      const key=job.url;
      const track=resumeTrack(job.title);
      const trackFit=track && track===resumeTrack(profile.track);
      matches.push({...row,profile,priority:row.priority+(trackFit?35:0)+(talent(row)?4:0)-(job.checkRegion?30:0),key});
    }
  }
  return matches.sort((a,b)=>Number(!!b.contact)-Number(!!a.contact) || b.priority-a.priority).filter(row=>{
    if (excluded.has(row.contact?.email) || visited.has(row.key)) return false;
    if (row.contact) excluded.add(row.contact.email);
    visited.add(row.key);
    return true;
  }).slice(0,Math.max(1,Math.min(25,Number(prefs.limit)||5)));
}

export function outreachDraft(row,prefs) {
  const {job,profile,contact}=row;
  const inquiry=prefs.purpose==="Ask for a referral" || !contact.direct;
  const draft=applicationDraft({...job,email:contact.email},profile,true,{...contact,direct:!inquiry});
  if (contact.name) draft.body=draft.body.replace(/^Hello [^\n]+/, "Hello "+contact.name.split(" ")[0]+",");
  const subject=job.description.match(/(?:email )?subject(?: line| format| title)?\s*(?:is|:|[-–])?\s*["“']([^"”'\n]{3,150})["”']/i)?.[1];
  if (subject && !inquiry && /application|intern|engineer|developer|role/i.test(subject))
    draft.subject=subject.replace(/\[(?:your )?(?:full )?name\]/ig,profile.name);
  if (!inquiry) {
    const code=job.description.match(/\b(?:quoting|quote|reference code|job code)\s*[:#]?\s*([A-Z0-9]{2,12}-[A-Z0-9-]{2,16})\b/);
    if (code && !draft.subject.includes(code[1])) draft.subject=code[1]+" | "+draft.subject;
  }
  const channel=inquiry ? "Inquiry" : /(?:apply|register|submit).{0,60}portal.{0,30}(?:and|also)|also apply (?:on|via)/i.test(job.description)
    ? "Portal + email" : "Email application";
  if (["HireDoor","FirstHire"].includes(job.source)) {
    draft.contactSource=job.url;
    if (!inquiry && !subject && /(?:specified|required) subject|subject (?:line|title|format)|with (?:the )?subject\b/i.test(job.description))
      draft.subject="[Check required subject] "+draft.subject;
  }
  return {draft:{...draft,resumeId:profile.resumeId},channel};
}
