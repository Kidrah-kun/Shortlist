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

// Private review files contain only JSON data. Never execute HTML from a file.
export function readReview(raw, state) {
  const input = JSON.parse(raw);
  const fail = () => { throw Error("Invalid review file. Check the roles, addresses and PDF attachments."); };
  const string = (value,max) => {
    if (typeof value!=="string" || !value.trim() || value.length>max) fail();
    return value.trim();
  };
  const email = value => {
    if (!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(string(value,254))) fail();
    return value.toLowerCase();
  };
  if (input?.format!=="shortlist-review-v1" || !Array.isArray(input.roles) ||
      !input.roles.length || input.roles.length>250 || !input.resumes) fail();
  const sender=email(input.sender);
  const resumes={...state.resumes}, tracks=new Map();
  for (const [track,file] of Object.entries(input.resumes)) {
    string(track,60);
    const {name,data}=file;
    if (!/^[\w .()-]+\.pdf$/i.test(string(name,160)) || !/^JVBERi0[A-Za-z0-9+/]*={0,2}$/.test(string(data,2666668)) ||
        !atob(data).slice(-1024).includes("%%EOF")) fail();
    const id=Object.keys(resumes).find(k=>resumes[k].data===data) || crypto.randomUUID();
    resumes[id]={name,data};
    tracks.set(track,id);
  }
  const urls=new Set(state.jobs.map(j=>safeURL(j.url)).filter(Boolean));
  const drafts={...state.drafts}, jobs=[];
  for (const item of input.roles) {
    const url=safeURL(string(item.link,2048));
    const resumeId=tracks.get(item.track);
    if (!url.startsWith("https://") || !resumeId ||
        !["Email application","Inquiry","Portal + email","Portal"].includes(item.channel)) fail();
    if (urls.has(url)) continue;
    urls.add(url);
    const id=crypto.randomUUID();
    const terms=item.terms ? string(item.terms,500) : "";
    const [place,,origin,posted]=terms.split(" · ");
    const recipient=item.channel==="Portal" ? "" : email(item.to);
    jobs.push({id,url,company:string(item.company,120),title:string(item.title,160),
      location:place,postedAt:/^\d{4}-\d\d-\d\d$/.test(posted)?posted:"",
      source:sources.includes(origin)?origin:url.includes("internship.aicte-india.org/")?"AICTE Internship Portal":
        url.startsWith("https://news.ycombinator.com/")?"HN · Who is hiring?":"Company site",
      description:[terms,string(item.note,3000)].filter(Boolean).join("\n"),
      stage:"Saved",added:Date.now(),outreach:"Not contacted",email:recipient,
      review:{track:item.track,priority:string(item.priority,60),channel:item.channel,sender,recipient,resumeId}});
    if (recipient) {
      const subject=string(item.subject,250);
      if (/[\r\n]/.test(subject)) fail();
      drafts[id]={email:recipient,subject,body:string(item.body,12000),resumeId};
    }
  }
  return {jobs,drafts,resumes,sender,skipped:input.roles.length-jobs.length};
}

export function attachmentFor(state,job,draft) {
  const id=draft?.resumeId || job?.review?.resumeId;
  return id ? state.resumes?.[id] : state.attachment;
}

export function draftIssue(job,draft) {
  if (!draft?.email) return "Missing recipient";
  if (draft.holdContact) return "Verify recipient before sending";
  if (/\[[^\]\n]+\]/.test(draft.subject+"\n"+draft.body)) return "Complete bracketed fields";
  if (job.review && !draft.resumeId) return "Choose a résumé";
  return "";
}

// Prefer the role title. A company building AI products can still need a web developer.
export function resumeTrack(value="") {
  const text=value.replace(/_/g," ");
  if (/\b(?:full[ -]?stack|MERN|front[ -]?end|back[ -]?end|web develop\w*|react|node\.?js)\b/i.test(text)) return "Full stack";
  if (/\b(?:AI|ML|LLMs?|NLP|GenAI|MLOps|machine learning|deep learning|computer vision|data scien\w*|artificial intelligence)\b/i.test(text)) return "AI/ML";
  if (/\b(?:software (?:engineering|engineer|developer)|SDE|SWE)\b/i.test(text)) return "Full stack";
  return "";
}

export function resumeOptions(state,job) {
  const owner=(job.review?.sender || state.profile?.sender || "").toLowerCase();
  return Object.entries(state.resumes || {}).flatMap(([id,file])=>{
    if (!file?.data || file.profileCopy && file.data!==state.attachment?.data && id!==job.review?.resumeId) return [];
    const reviews=state.jobs.filter(j=>j.review?.resumeId===id).map(j=>j.review);
    const senders=[...new Set(reviews.map(r=>r.sender?.toLowerCase()).filter(Boolean))];
    if (owner && senders.length && !senders.includes(owner)) return [];
    return [{id,file,senders,track:resumeTrack(reviews[0]?.track) || resumeTrack(file.name)}];
  });
}

export function recommendedResume(state,job) {
  if (job.review?.resumeId) return job.review.resumeId;
  const choices=resumeOptions(state,job);
  const owners=new Set(choices.flatMap(c=>c.senders));
  if (owners.size>1) return "";
  if (choices.length===1) return choices[0].id;
  const track=resumeTrack(job.title) || resumeTrack(job.description);
  const matching=choices.filter(c=>track && c.track===track);
  return matching.length===1 ? matching[0].id : "";
}

// Persist the exact ID used in preview, export and Gmail, including pre-existing drafts.
export function assignResumes(state) {
  if (!state.resumes) return state;
  const drafts={...state.drafts};
  let changed=false;
  for (const job of state.jobs) {
    const draft=drafts[job.id];
    if (!draft || draft.resumeId || ["Sent","Replied"].includes(job.outreach) ||
        ["sent","unconfirmed"].includes(job.mailStatus)) continue;
    const resumeId=recommendedResume(state,job);
    if (!resumeId) continue;
    drafts[job.id]={...draft,resumeId};
    changed=true;
  }
  return changed ? {...state,drafts} : state;
}
