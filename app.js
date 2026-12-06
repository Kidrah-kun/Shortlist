import {
  analyze, escapeHTML as h, findEmails, safeURL,
  sources, stageColors, stages,
} from "./jobs.js";
import { payLabel, workMode } from "./discovery.js";
import { identifyRoles } from "./resume.js";

const app = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const notice = document.querySelector("#notice");
const key = "shortlist-v1";
let timer;
const emptyProfile = { name: "", roles: "", location: "", skills: "", evidence: "", resumeText: "" };
const outreachStages = ["Not contacted", "Sent", "Replied"];
const initial = { jobs: [], profile: emptyProfile, drafts: {} };
let state = initial;
try {
  state = JSON.parse(localStorage.getItem(key)) || initial;
  const sampleIds = state.jobs.filter(job => job.sample || job.id.startsWith("sample-")).map(job => job.id);
  if (sampleIds.length) {
    state = {
      ...state, jobs: state.jobs.filter(job => !sampleIds.includes(job.id)),
      drafts: Object.fromEntries(Object.entries(state.drafts).filter(([id]) => !sampleIds.includes(id))),
    };
    localStorage.setItem(key, JSON.stringify(state));
  }
} catch {
  notify("Saved data could not be read in this browser.");
}

const icons = {
  logo: '<path d="M12 2.5 14.5 9 21 12l-6.5 3L12 21.5 9.5 15 3 12l6.5-3Z"/><path d="M18 3v5m-2.5-2.5h5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 12a21 21 0 0 0 18 0m-9 1v3"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
  user: '<circle cx="12" cy="8" r="3"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  chart: '<path d="M4 4v16h16M8 15v-3m4 3V8m4 7v-5"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  external: '<path d="M13 4h7v7m0-7-9 9m7 0v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const pageArt = { discover: "search", tracker: "briefcase", outreach: "envelope", profile: "briefcase" };
const artwork = (name, className) => `<img class="${className}" src="./assets/${name}.webp" alt="" decoding="async">`;

const pages = {
  overview: ["Overview", "grid"],
  tracker: ["Applications", "briefcase"],
  profile: ["My profile", "user"],
};
let page = pageFromHash();
let tab = "saved";
let search = "";
let stageFilter = "";
let roleStatus = "";

function pageFromHash() {
  const hash = location.hash.slice(1);
  return Object.hasOwn(pages, hash) ? hash : "landing";
}

function notify(message) {
  notice.textContent = message;
  clearTimeout(timer);
  timer = setTimeout(() => { notice.textContent = ""; }, 4200);
}

function save(patch) {
  const next = { ...state, ...patch };
  try {
    localStorage.setItem(key, JSON.stringify(next));
    state = next;
    return true;
  } catch {
    notify("This browser could not save your changes. Free some site storage or try a regular browser window.");
    return false;
  }
}

async function api(endpoint, options) {
  let response;
  try {
    response = await fetch(`/api/${endpoint}`, { method: "POST", ...options });
  } catch {
    throw new Error("Couldn’t reach the local Shortlist server.");
  }
  let data;
  try { data = await response.json(); } catch {
    throw new Error("Start Shortlist with node server.mjs to use this feature.");
  }
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

const postJSON = (endpoint, data) => api(endpoint, {
  headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
});

function roleSuggestions() {
  const p = state.profile;
  return p.roleAnalysis || identifyRoles(p.resumeText || "", p.skills);
}

function activeProfile() {
  const p = state.profile;
  const suggestions = roleSuggestions();
  return {
    ...p, skills: p.skills || suggestions.skills.join(", "),
    roles: p.roles || suggestions.roles.filter(role => role.kind === "Strong match").map(role => role.title).join(", "),
  };
}

const matchFor = job => analyze(job, activeProfile());
const scoreBadge = job => {
  const fit = matchFor(job);
  return fit.configured
    ? `<span class="chip ${fit.score >= 60 ? "fit" : "neutral"}">${fit.score}/100 fit</span>`
    : '<span class="chip neutral">Fit not set</span>';
};
const external = (label, url) => `<a class="button" href="${h(url)}" target="_blank" rel="noopener noreferrer">${h(label)} ${icon("external")}</a>`;
const action = (label, name, symbol, theme = "", id = "") =>
  `<button type="button" class="button ${theme}" data-action="${name}" data-id="${h(id)}">${symbol ? icon(symbol) : ""}${h(label)}</button>`;
const textAction = (label, name, id = "") =>
  `<button type="button" class="text-button" data-action="${name}" data-id="${h(id)}">${h(label)} ${icon("arrow")}</button>`;
const title = (kicker, heading, description) => `
  <header class="page-title art-${pageArt[page]}">
    <div><div class="eyebrow">${kicker}</div><h1>${heading}</h1><p>${description}</p></div>
    ${artwork(pageArt[page], "page-art")}
  </header>`;
const options = (values, selected) => values.map(value => `<option${value === selected ? " selected" : ""}>${h(value)}</option>`).join("");

function landingAccount() {
  return action("Open workspace", "open-workspace", "arrow", "primary");
}

function landing() {
  return `<div class="shell landing-shell">
    <header class="landing-header">
      <a class="brand" href="/" aria-label="Shortlist home"><span class="brand-icon">${icon("logo")}</span><span class="wordmark">shortlist<span>.</span></span></a>
      <a class="button landing-workspace-link" href="#overview">Open workspace ${icon("arrow")}</a>
    </header>
    <main class="landing-content" id="main">
      <section class="card landing-hero art-briefcase">
        <div class="landing-copy">
          <div class="eyebrow">${icon("logo")} THE CAREER WORKSPACE</div>
          <h1>Make your <span>next move.</span></h1>
          <p>Track your job applications from shortlist through interviews and offers.</p>
          <div class="landing-account" id="landing-account">${landingAccount()}</div>
        </div>
        ${artwork("briefcase", "landing-art")}
      </section>
      <section class="landing-features" aria-label="What you can do with Shortlist">
        <article class="card art-briefcase">${artwork("briefcase", "landing-feature-art")}<div class="eyebrow">02 / TRACK</div><h2>Keep tabs on every role.</h2><p>Save promising jobs and follow them from shortlist through interviews and offers.</p></article>
      </section>
    </main>
    <footer class="workspace-footer">${icon("lock")} Local workspace <span>Your job applications stay in this browser.</span></footer>
  </div>`;
}

function render() {
  if (page === "landing") {
    app.innerHTML = landing();
    return;
  }
  const name = state.profile.name;
  app.innerHTML = `<div class="shell">
    <header class="topbar">
      <button type="button" class="brand" data-page="landing" aria-label="Shortlist home"><span class="brand-icon">${icon("logo")}</span><span class="wordmark">shortlist<span>.</span></span></button>
      <nav class="nav" aria-label="Workspace">${Object.entries(pages).filter(([id]) => id !== "profile").map(([id, [label, glyph]]) =>
        `<button type="button" data-page="${id}" aria-label="${label}" title="${label}"${page === id ? ' aria-current="page"' : ""}>${icon(glyph)}<span>${id === "discover" ? "Discover" : label}</span></button>`).join("")}</nav>
      <div class="top-actions">
        ${action("Add job", "add", "plus", "top-add")}
        <button type="button" class="profile-button" data-page="profile" aria-label="My profile" title="My profile"${page === "profile" ? ' aria-current="page"' : ""}>${name ? h([...name][0].toUpperCase()) : icon("user")}</button>
      </div>
    </header>
    <main class="content ${page === "overview" ? "overview-content" : ""}" id="main">${{ overview, tracker, profile }[page]()}</main>
    <footer class="workspace-footer">${icon("lock")} Local workspace <span>Saved jobs and résumé stay in this browser.</span></footer>
  </div>`;
}

function stat(label, value, note, glyph, theme) {
  return `<div class="stat"><div class="stat-label">${label}</div><div class="stat-value">${value}</div><span class="tile ${theme}">${icon(glyph)}</span><div class="stat-note">${note}</div></div>`;
}

function jobRow(job, index = 0, { status = false, listing = false, compact = false } = {}) {
  const initials = (job.company || job.source || "").trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join("").toUpperCase();
  const mode = job.mode && workMode(job.location) !== job.mode ? job.mode : "";
  const locationAndPay = [job.location, mode, payLabel(job.pay)].filter(Boolean);
  const secondary = [job.company, ...locationAndPay, job.postedAt ? dateLabel(job.postedAt) : ""].filter(Boolean).join(" · ");
  const metadata = compact
    ? `<small class="shortlist-meta">${job.source ? `<span class="shortlist-source">${h(job.source)}</span>` : ""}${job.company ? `<span>${h(job.company)}</span>` : ""}</small>${locationAndPay.length ? `<small class="shortlist-detail">${h(locationAndPay.join(" · "))}</small>` : ""}`
    : `<small>${h(secondary)}</small>`;
  return `<button type="button" class="job-row${compact ? " job-row-compact" : ""}" data-action="${listing ? "review-overview" : "job"}" data-id="${h(listing ? job.url : job.id)}">
    <span class="company-icon ${["", "blue", "peach", "mint"][index % 4]}" aria-hidden="true">${h(initials)}</span>
    <span class="job-name"><strong${compact ? ` title="${h(job.title)}"` : ""}>${h(job.title)}</strong>${metadata}</span>
    <span class="job-end">${compact ? "" : `<span class="chip source">${h(job.source)}</span>`}${status ? `<span class="chip neutral">${h(job.stage)}</span>` : scoreBadge(job)}${icon("chevron")}</span>
  </button>`;
}

function overviewRows() {
  const jobs = state.jobs.filter(job => tab === "saved" || job.source === tab);
  if (tab === "saved") jobs.sort((a, b) => matchFor(b).score - matchFor(a).score);
  return jobs.slice(0, 5).map((job, index) => jobRow(job, index, { compact: true })).join("")
    || `<div class="shortlist-empty"><span class="tile">${icon("briefcase")}</span><h3>No saved opportunities yet</h3><p>Add a role to start building your shortlist.</p>${textAction("Add a role", "add")}</div>`;
}

function overviewPanel() {
  const choices = [
    ["saved", "Saved roles"],
    ...[...new Set(state.jobs.map(job => job.source))].map(source => [source, source]),
  ];
  return `<div class="section-top"><div><div class="eyebrow">SAVED</div><h2>Opportunities</h2></div>${textAction("View all", "tracker")}</div>
    <div class="tabs" aria-label="Opportunity list">${choices.map(([id, label]) =>
      `<button type="button" data-action="tab" data-id="${h(id)}" aria-pressed="${tab === id}">${h(label)}</button>`).join("")}</div>
    <div id="overview-rows" role="region" aria-label="Opportunity results" tabindex="0">${overviewRows()}</div>`;
}

function overviewStats() {
  const high = state.jobs.filter(job => job.stage === "Saved" && matchFor(job).score >= 75).length;
  const inProgress = state.jobs.filter(job => ["Applied", "Interviewing", "Offer"].includes(job.stage)).length;
  return `${stat("Saved roles", state.jobs.length, "In your application tracker", "briefcase", "peach")}
    ${stat("Strong matches", high, "Fit score of 75 or higher", "target", "mint")}
    ${stat("In progress", inProgress, "Applied through offer", "chart", "gold")}`;
}

function overview() {
  const counts = stages.map(stage => state.jobs.filter(job => job.stage === stage).length);
  const total = state.jobs.length;
  return `<div class="dashboard">
    <div class="dashboard-main">
      <section class="hero card art-briefcase">
        <div class="hero-copy">
          <div class="eyebrow">${icon("logo")} YOUR CAREER WORKSPACE</div>
          <h1>${state.profile.name ? `Welcome back, ${h(state.profile.name)}.` : "Make your next move."}</h1>
          <p>Track job applications and compare listings with your preferences.</p>
          <div class="actions">${action("Add job", "add", "plus", "primary")}${action("Edit profile", "profile", "")}</div>
        </div>
        ${artwork("briefcase", "hero-art")}
      </section>
      <section class="stats" id="overview-stats" aria-label="Job search summary">${overviewStats()}</section>
    </div>
    <section class="card shortlist-card" id="overview-opportunities">${overviewPanel()}</section>
    <section class="card pipeline-card">
      <div class="section-top"><div><div class="eyebrow">APPLICATION TRACKER</div><h2>Application pipeline</h2></div>${textAction("Open tracker", "tracker")}</div>
      <div class="pipeline-grid">${stages.map((stage, index) => `<div class="pipeline-line" style="--stage:${stageColors[index]};--portion:${total ? 100 * counts[index] / total : 0}%"><div class="pipeline-label"><strong>${counts[index]}</strong><span>${stage === "Interviewing" ? "Interview" : stage}</span></div><div class="track" aria-hidden="true"></div></div>`).join("")}</div>
      <p class="subtle">${total ? "Share of saved opportunities at each stage." : "Save a role to start tracking its progress."}</p>
    </section>
  </div>`;
}

function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(date);
}

function trackerRows() {
  const term = search.trim().toLowerCase();
  return state.jobs.filter(job => (!stageFilter || job.stage === stageFilter) &&
    `${job.title} ${job.company} ${job.location} ${job.source}`.toLowerCase().includes(term))
    .map((job, index) => jobRow(job, index, { status: true })).join("")
    || '<p class="empty">No jobs match these filters.</p>';
}

function tracker() {
  return `${title("PIPELINE", "Applications", "Track opportunities from your first look through interviews and offers.")}
    <section class="card"><div class="section-top"><div><h2>Your opportunities</h2><p>Select a role to view its fit or update its status.</p></div></div>
      <div class="filter-row">
        <input id="search-jobs" type="search" aria-label="Search opportunities" placeholder="Search roles, companies, or sources" value="${h(search)}">
        <select id="filter-stage" aria-label="Filter by stage"><option value="">All stages</option>${options(stages, stageFilter)}</select>
      </div><div id="tracker-rows">${trackerRows()}</div>
    </section>`;
}


function resumeSuggestions() {
  const { skills, roles } = roleSuggestions();
  return `<section class="card form-stack">
    <div><h2>Roles from your résumé</h2><p class="subtle">Suggestions are based on skills in your profile and extracted résumé text.</p></div>
    ${skills.length ? `<p class="subtle"><strong>Detected skills:</strong> ${h(skills.join(", "))}</p>` : ""}
    ${roles.map(role => `<div class="role-suggestion">
      <div class="section-top"><div><strong>${h(role.title)}</strong><p>${h(role.matched.join(", "))}</p></div><span class="chip ${role.kind === "Stretch" ? "neutral" : "fit"}">${h(role.kind)}</span></div>
      ${role.gaps.length ? `<p class="subtle"><strong>Build next:</strong> ${h(role.gaps.join(", "))}</p>` : ""}
    </div>`).join("") || `<p class="subtle">${state.profile.resumeText ? "No strong role suggestions from the local skill matcher." : "Upload and save your résumé to get suggestions here."}</p>`}
  </section>`;
}

function profile() {
  const p = state.profile;
  return `${title("PREFERENCES", "My profile", "Set the signals Shortlist uses to rank roles.")}
    <div class="two-cols">
      <section class="card"><div class="section-top"><div><h2>Your résumé</h2><p>Upload it to automatically extract text and suggest roles.</p></div></div>
        <form id="profile-form" class="form-stack">
          <div class="form-grid">
            <label class="field">Upload résumé<input type="file" name="resume" accept=".pdf,.docx"><span class="subtle">PDF or DOCX, up to 2 MB. Choosing a file saves it automatically.</span></label>
          </div>
          <p class="subtle">${state.attachment ? `Saved file: ${h(state.attachment.name)}` : "No résumé attached yet."}</p>
          <label class="field">Extracted résumé text<textarea name="resumeText" rows="5" maxlength="16000" placeholder="Text appears here after upload. You can edit or paste it.">${h(p.resumeText)}</textarea></label>
          ${state.attachment ? '<label><input type="checkbox" name="removeResume"> Remove saved résumé and extracted text</label>' : ""}
          <details class="source-picker"><summary>Optional career preferences</summary>
          <div class="form-grid">
            <label class="field">Your name<input name="name" maxlength="100" autocomplete="name" value="${h(p.name)}"></label>
            <label class="field">Target roles<input name="roles" maxlength="240" placeholder="Design Intern, Frontend Intern" value="${h(p.roles)}"></label>
            <label class="field">Preferred locations<input name="location" maxlength="240" placeholder="Remote, Bengaluru" value="${h(p.location)}"></label>
            <label class="field">Skills<input name="skills" maxlength="500" placeholder="React, Figma, SQL" value="${h(p.skills)}"></label>
            <label class="field wide">Résumé highlights <span class="subtle">Add one accurate project or achievement per line to compare with job descriptions.</span><textarea name="evidence" rows="5" maxlength="5000" placeholder="I built a React dashboard for a student club.">${h(p.evidence)}</textarea></label>
          </div>
          </details>
          <div class="actions"><button class="button primary">Save profile</button></div>
          <p class="form-error" role="alert"></p>
          <p class="subtle" id="upload-status" role="status"></p>
        </form>
      </section>
      <div class="stack">${resumeSuggestions()}</div>
    </div>`;
}


function showDialog(heading, body) {
  dialog.innerHTML = `<header class="dialog-head"><h2 id="dialog-title">${h(heading)}</h2>${action("Close", "close", "close", "close")}</header>${body}`;
  if (!dialog.open) dialog.showModal();
  else dialog.querySelector("input, textarea, button")?.focus();
  dialog.scrollTop = 0;
}

function jobForm(job = {}) {
  showDialog(job.id ? "Edit opportunity" : "Add an opportunity", `<form class="form-stack" id="job-form" data-id="${h(job.id)}" data-posted="${h(job.postedAt)}" data-pay="${h(JSON.stringify(job.pay || null))}" data-mode="${h(job.mode)}">
    <div class="form-grid">
      <label class="field">Role title<input name="title" required maxlength="160" placeholder="Product Design Intern" value="${h(job.title)}"></label>
      <label class="field">Company<input name="company" required maxlength="120" value="${h(job.company)}"></label>
      <label class="field">Location<input name="location" maxlength="120" placeholder="Remote" value="${h(job.location)}"></label>
      <label class="field">Source<select name="source">${options(sources, job.source || "Other")}</select></label>
      <label class="field wide">Listing or application URL<input name="url" type="url" maxlength="1000" placeholder="https://…" value="${h(job.url)}"></label>
      <label class="field wide">Job description or recruiting contact text<textarea name="description" rows="5" maxlength="30000" placeholder="Paste responsibilities, requirements, and any published recruiting contact.">${h(job.description)}</textarea></label>
      <label class="field">Recruiter name<input name="contactName" maxlength="100" value="${h(job.contactName)}"></label>
      <label class="field">Recruiter email<input name="email" type="email" maxlength="254" value="${h(job.email)}"></label>
    </div>
    <div id="contact-matches" class="form-stack">${contactOptions(job.description || "", false)}</div>
    <div class="actions"><button class="button primary">Save opportunity</button>${action("Find emails in text", "extract", "search")}</div>
    <p class="form-error" role="alert"></p>
  </form>`);
}

function contactOptions(text, showEmpty = true) {
  const emails = findEmails(text);
  return emails.length
    ? `<p class="subtle">Addresses in the listing. Select one only if it’s the right recruiting contact.</p><div class="actions">${emails.slice(0, 10).map(email => action(email, "use-email", "", "", email)).join("")}</div>`
    : showEmpty ? '<p class="subtle">No email addresses found in the listing text.</p>' : "";
}

function showJob(job) {
  const fit = matchFor(job);
  const p = activeProfile();
  const locationNote = p.location ? `<p>Preferred location: ${fit.locationMatch ? "Overlap found" : job.location ? "No exact phrase match" : "Listing has no location"}</p>` : "";
  showDialog(job.title, `<div class="form-stack">
    <p class="subtle">${h([job.company, job.location, job.mode && !job.location?.includes(job.mode) ? job.mode : "", job.source, payLabel(job.pay), job.postedAt ? `Posted ${dateLabel(job.postedAt)}` : ""].filter(Boolean).join(" · "))}</p>
    <div class="match-notes">
      ${scoreBadge(job)}
      ${fit.configured ? `<p>Skill overlap: ${h(fit.matched.join(", ") || "None found in the listing")}</p>
        ${p.roles ? `<p>Target role: ${fit.roleMatch ? "Title overlap found" : "No title overlap"}</p>` : ""}${locationNote}
        ${fit.evidence ? `<p><strong>Relevant experience:</strong> ${h(fit.evidence)}</p>` : ""}
        <p class="subtle">Based on keyword overlap. Check eligibility requirements on the listing.</p>`
      : `<p class="subtle">Add skills and preferences in My profile to see fit estimates.</p>`}
    </div>
    ${job.description ? `<p class="detail-text">${h(job.description)}</p>` : ""}
    <p class="subtle">Recruiting contact: ${h([job.contactName, job.email].filter(Boolean).join(" · ") || "None confirmed. Use the official application link if available.")}</p>
    <div class="form-grid">
      <label class="field">Application stage<select data-stage="${h(job.id)}">${options(stages, job.stage)}</select></label>
    </div>
    <div class="actions">
      ${safeURL(job.url) ? external("Open listing", safeURL(job.url)) : ""}
      ${action("Edit details", "edit", "", "", job.id)}
      ${action("Remove", "remove", "", "", job.id)}
    </div>
  </div>`);
}


function route(next) {
  if (next !== page) location.hash = next === "landing" ? "" : next;
}

function formValues(form) {
  return Object.fromEntries([...new FormData(form)].filter(([, value]) => typeof value === "string")
    .map(([name, value]) => [name, value.trim()]));
}

function updateJob(updated) {
  const jobs = state.jobs.map(job => job.id === updated.id ? updated : job);
  return save({ jobs });
}

function removeJobs(ids) {
  const jobs = state.jobs.filter(job => !ids.includes(job.id));
  const drafts = Object.fromEntries(Object.entries(state.drafts).filter(([id]) => !ids.includes(id)));
  if (save({ jobs, drafts })) {
    dialog.close();
    render();
    notify("Opportunity removed.");
  }
}

function confirmRemove(ids, message) {
  showDialog("Remove from Shortlist?", `<div class="form-stack"><p>${h(message)}</p>
    <div class="actions">${action("Remove", "confirm-remove", "close", "primary", ids.join(","))}${action("Cancel", "close")}</div></div>`);
}

function readResume(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve({ name: file.name, data: reader.result.split(",")[1] }));
    reader.addEventListener("error", reject);
    reader.readAsDataURL(file);
  });
}

async function saveProfile(form) {
  const error = form.querySelector(".form-error");
  error.textContent = "";
  const resume = form.elements.resume.files[0];
  const { removeResume, ...profile } = formValues(form);
  let attachment = state.attachment;
  let extractionMissed = false;
  if (resume) {
    if (resume.size === 0 || resume.size > 2_000_000 || !/\.(pdf|docx)$/i.test(resume.name)) {
      error.textContent = "Choose a nonempty PDF or DOCX under 2 MB.";
      return;
    }
    form.querySelector("#upload-status").textContent = "Extracting résumé text…";
    try {
      attachment = await readResume(resume);
    } catch {
      error.textContent = "The résumé could not be read. Try choosing it again.";
      return;
    }
    try {
      const { text } = await api("resume", {
        headers: { "Content-Type": "application/octet-stream", "X-Resume-Type": /\.pdf$/i.test(resume.name) ? "pdf" : "docx" },
        body: resume, signal: AbortSignal.timeout(15000),
      });
      if (text) profile.resumeText = text;
      else extractionMissed = true;
    } catch {
      extractionMissed = true;
    }
  } else if (removeResume) attachment = null;
  if ((extractionMissed || (removeResume && !resume)) && profile.resumeText === state.profile.resumeText) profile.resumeText = "";
  if (profile.resumeText === state.profile.resumeText) profile.roleAnalysis = state.profile.roleAnalysis;
  if (save({ profile, attachment })) {
    roleStatus = "";
    render();
    notify(extractionMissed ? "Résumé attached. Text extraction was unavailable; you can paste the text manually." : "Profile saved. Your fit estimates are up to date.");
  }
}

function saveJob(form) {
  const values = formValues(form);
  const existing = state.jobs.find(job => job.id === form.dataset.id);
  const url = safeURL(values.url);
  const error = form.querySelector(".form-error");
  if (!values.title || !values.company || (values.url && !url)) {
    error.textContent = "Enter a role title, company, and a valid HTTP or HTTPS link if provided.";
    return;
  }
  if (url && state.jobs.some(job => job.url === url && job.id !== existing?.id)) {
    error.textContent = "That listing is already saved.";
    return;
  }
  const job = { id: crypto.randomUUID(), stage: "Saved", postedAt: form.dataset.posted, pay: JSON.parse(form.dataset.pay), mode: form.dataset.mode, ...existing, ...values, url };
  const saved = existing ? updateJob(job) : save({ jobs: [job, ...state.jobs] });
  if (saved) {
    render();
    showJob(job);
    notify(existing ? "Opportunity updated." : "Opportunity saved.");
  }
}


window.addEventListener("hashchange", () => {
  page = pageFromHash();
  if (dialog.open) dialog.close();
  render();
  window.scrollTo(0, 0);
});

document.addEventListener("click", event => {
  const button = event.target.closest("button[data-page],button[data-action]");
  if (!button) return;
  if (button.dataset.page) {
    route(button.dataset.page);
    return;
  }
  const { action: name, id } = button.dataset;
  const job = state.jobs.find(item => item.id === id);
  if (["tracker", "profile"].includes(name)) route(name);
  if (name === "close") dialog.close();
  if (name === "add") jobForm();
  if (name === "tab") {
    tab = id;
    const panel = document.querySelector("#overview-opportunities");
    panel.innerHTML = overviewPanel();
    [...panel.querySelectorAll("[data-action=tab]")].find(item => item.dataset.id === id)?.focus();
  }
  if (name === "job" && job) showJob(job);
  if (name === "edit" && job) jobForm(job);
  if (name === "remove" && job) confirmRemove([id], "This removes the saved listing.");
  if (name === "confirm-remove") removeJobs(id.split(","));
  if (name === "extract") {
    document.querySelector("#contact-matches").innerHTML = contactOptions(button.form.elements.description.value);
  }
  if (name === "use-email") button.form.elements.email.value = id;
  if (name === "open-workspace") route("overview");
});

document.addEventListener("input", event => {
  if (event.target.id === "search-jobs") {
    search = event.target.value;
    document.querySelector("#tracker-rows").innerHTML = trackerRows();
  }
});

document.addEventListener("change", event => {
  const input = event.target;
  if (input.name === "resume" && input.form?.id === "profile-form" && input.files.length) input.form.requestSubmit();
  if (input.id === "filter-stage") {
    stageFilter = input.value;
    document.querySelector("#tracker-rows").innerHTML = trackerRows();
  }
  const jobId = input.dataset.stage || input.dataset.outreach;
  if (jobId) {
    const field = input.dataset.stage ? "stage" : "outreach";
    const job = state.jobs.find(item => item.id === jobId);
    if (job && updateJob({ ...job, [field]: input.value })) {
      render();
      notify(field === "stage" ? `Moved to ${input.value.toLowerCase()}.` : "Outreach status updated.");
    } else if (job) input.value = job[field] || "Not contacted";
  }
});

document.addEventListener("submit", async event => {
  const form = event.target;
  event.preventDefault();
  if (form.id === "profile-form") {
    const submit = form.querySelector("button[type=submit],button:not([type])");
    submit.disabled = true;
    try {
      await saveProfile(form);
    } finally {
      submit.disabled = false;
    }
  }
  if (form.id === "job-form") saveJob(form);
});

render();
