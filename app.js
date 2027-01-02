import { outreachMatches, outreachDraft, refine, resumeName, suggestedRoles, rankMatches, contactFor, applicationDraft, emailApplication } from "./applications.js";
import {
  analyze, escapeHTML as h, findEmails, makeMessage, safeURL,
  sources, stageColors, stages, pipelineFile, readPipeline, readReview, attachmentFor, draftIssue as baseIssue, assignResumes, resumeOptions, recommendedResume, resumeTrack,
} from "./jobs.js";
import { maxSearchRoles, payLabel, portals, roleTypes, searchRoles, workMode, workModes } from "./discovery.js";
import { affinity, identifyRoles } from "./resume.js";
import { readSearchCache, writeSearchCache } from "./search-cache.js";

const hosted = document.documentElement.hasAttribute("data-public");
const online = hosted ? await import("./online.js") : null;
let connectedOnReturn, authError;
if (hosted) {
  try { connectedOnReturn = await online.finishRedirect(); }
  catch (error) { authError=error.message; }
}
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
  const migrated=assignResumes(state);
  if (sampleIds.length || migrated!==state) {
    state=migrated;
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
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  external: '<path d="M13 4h7v7m0-7-9 9m7 0v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const pageArt = { discover: "search", tracker: "briefcase", outreach: "envelope", profile: "briefcase" };
const artwork = (name, className) => `<img class="${className}" src="./assets/${name}.webp" alt="" decoding="async">`;

const pages = {
  overview: ["Overview", "grid"], discover: ["Find opportunities", "search"],
  tracker: ["Applications", "briefcase"], outreach: ["Outreach", "mail"],
  profile: ["My profile", "user"],
};
let page = pageFromHash();
let tab = "recent";
let search = "";
let stageFilter = "";
let liveJobs = [];
let boardStatus = "";
let boardQuery = { board: "", keywords: "" };
let pendingBoardRequest;
let credentials = {};
const preferenceKey = "shortlist-search-preferences-v1";
const defaultSearch = { keywords: "", customRoles: [], includeRelated: true, place: "India", type: "Any", mode: "Any", days: 7, sources: portals.map(([name]) => name), includeUndated: false, minPay: "", payPeriod: "month", includeUnknownPay: false };
let discovery = { ...defaultSearch };
try {
  const saved = JSON.parse(localStorage.getItem(preferenceKey));
  if (saved) discovery = {
    ...defaultSearch, ...saved, sources: Array.isArray(saved.sources) ? saved.sources : defaultSearch.sources,
    customRoles: Array.isArray(saved.customRoles) ? searchRoles(saved.customRoles.join(",")) : [],
  };
} catch {
  // The default search is usable when browser storage is unavailable.
}
let filters={};
try { filters=JSON.parse(localStorage.getItem("shortlist-results-v1")) || {}; } catch {}
let discoveryStatus = "";
let discoveryRequest;
let searchSnapshot;
let previewSnapshot;
let previewRequest;
let previewStatus = "";
let discoveryFeedTab = "search";
const resultsChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel("shortlist-results") : null;
const previewCriteria = { publicOnly: true, place: "India", type: "Any", days: 7, sources: ["Company career sites", "AICTE Internship Portal", "Unstop"] };
const previewLifetime = 30 * 60 * 1000;
const prepareJobs = new Set();
const sendJobs = new Set();
const selectedResumeRoles = new Set();
let sendLimit = 5;
let batchProvider = "groq";
let gmail = { connected: false, configured: false, sending: false };
let batchStatus = "";
let batchWorking = false;
let roleStatus = "";
const mailChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel("shortlist-gmail") : null;

function pageFromHash() {
  const hash = location.hash.slice(1);
  return Object.hasOwn(pages, hash) ? hash : "landing";
}

function notify(message) {
  notice.textContent = message;
  clearTimeout(timer);
  timer = setTimeout(() => { notice.textContent = ""; }, 4200);
}

let staleWorkspace=false;
window.addEventListener("storage",event=>{
  if (event.key!==key && event.key!==null) return;
  staleWorkspace=true;
  notify("This workspace changed in another tab. Reload before editing or sending.");
});
function save(patch) {
  if (staleWorkspace) {
    notify("Reload to see changes from the other tab before saving.");
    return false;
  }
  const next = assignResumes({ ...state, ...patch });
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
  if (hosted) return online.request(endpoint, options);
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

const matchCache = new WeakMap();
const matchFor = job => {
  const cached = matchCache.get(job);
  if (cached?.profile === state.profile && cached?.value) return cached.value;
  const profile = activeProfile();
  const fit = analyze(job, profile);
  const related = affinity(profile.skills+" "+(profile.resumeText||""),job.title+" "+(job.description||""));
  const value = {...fit,...related,score:Math.min(100, fit.score+Math.round(10*related.similarity))};
  matchCache.set(job,{profile:state.profile,value});
  return value;
};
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

const googleMark = `<svg viewBox="0 0 48 48" width="17" height="17" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1a12.4 12.4 0 0 1-18.5-6.5H5.6v5.3A20 20 0 0 0 24 44z"/><path fill="#FBBC05" d="M12.4 27.5a12 12 0 0 1 0-7v-5.3H5.6a20 20 0 0 0 0 17.6z"/><path fill="#EA4335" d="M24 11.9c3 0 5.6 1 7.7 3l5.8-5.8A19.3 19.3 0 0 0 24 4 20 20 0 0 0 5.6 15.2l6.8 5.3A12.1 12.1 0 0 1 24 11.9z"/></svg>`;

function googleButton() {
  return `<button type="button" class="button google-button" data-action="sign-in-google">${googleMark} Continue with Google</button>`;
}

function landingAccount() {
  if (hosted && !gmail.configured) return `${action("Open workspace", "open-workspace", "arrow", "primary")}
    <p class="subtle">No account required. Applications and drafts stay in this browser. Connect Gmail in Outreach only if you want to send.</p>`;
  return gmail.connected
    ? `${action("Open workspace", "open-workspace", "arrow", "primary")}<p class="subtle signed-in">Signed in as ${h(gmail.email)} ${textAction("Sign out", "disconnect-gmail")}</p>`
    : `<div class="actions">${googleButton()}${action("Explore without signing in", "open-workspace", "arrow")}</div>
      <p class="subtle">Connect Gmail to start with your résumé. Sending requires your approval. Your workspace stays in this browser.</p>`;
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
          <p>Find roles that fit, keep your applications in one place, and send thoughtful outreach from your own Gmail account.</p>
          <div class="landing-account" id="landing-account">${landingAccount()}</div>
        </div>
        ${artwork("briefcase", "landing-art")}
      </section>
      <section class="landing-features" aria-label="What you can do with Shortlist">
        <article class="card art-search">${artwork("search", "landing-feature-art")}<div class="eyebrow">01 / DISCOVER</div><h2>Find work that fits.</h2><p>Search live job boards using your roles, pay, location, and work preferences.</p></article>
        <article class="card art-briefcase">${artwork("briefcase", "landing-feature-art")}<div class="eyebrow">02 / TRACK</div><h2>Keep tabs on every role.</h2><p>Save promising jobs and follow them from shortlist through interviews and offers.</p></article>
        <article class="card art-envelope">${artwork("envelope", "landing-feature-art")}<div class="eyebrow">03 / REACH OUT</div><h2>Send from your Gmail.</h2><p>Prepare tailored drafts with your résumé attached and approve them before sending.</p></article>
      </section>
    </main>
    <footer class="workspace-footer">${icon("lock")} Browser workspace <span>Your jobs and drafts stay in this browser.</span></footer>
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
        <button type="button" class="profile-button" data-page="profile" aria-label="My profile" title="${h(gmail.email || "My profile")}"${page === "profile" ? ' aria-current="page"' : ""}>${name ? h([...name][0].toUpperCase()) : icon("user")}</button>
      </div>
    </header>
    <main class="content ${page === "overview" ? "overview-content" : ""}" id="main">${{ overview, discover, tracker, outreach, profile }[page]()}</main>
    <footer class="workspace-footer">${icon("lock")} Browser workspace <span>Saved jobs, résumé and drafts stay in this browser.</span></footer>
  </div>`;
}

function stat(label, value, note, glyph, theme) {
  return `<div class="stat"><div class="stat-label">${label}</div><div class="stat-value">${value}</div><span class="tile ${theme}">${icon(glyph)}</span><div class="stat-note">${note}</div></div>`;
}

function jobRow(job, index = 0, { status = false, listing = false, compact = false } = {}) {
  const initials = (job.company || job.source || "").trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join("").toUpperCase();
  const mode = job.mode && workMode(job.location) !== job.mode ? job.mode : "";
  const locationAndPay = [job.location, mode, payLabel(job.pay)].filter(Boolean);
  const secondary = [job.company, reviewLabel(job), ...locationAndPay, job.postedAt ? dateLabel(job.postedAt) : ""].filter(Boolean).join(" · ");
  const metadata = compact
    ? `<small class="shortlist-meta">${job.source ? `<span class="shortlist-source">${h(job.source)}</span>` : ""}${job.company ? `<span>${h(job.company)}</span>` : ""}</small>${locationAndPay.length ? `<small class="shortlist-detail">${h(locationAndPay.join(" · "))}</small>` : ""}`
    : `<small>${h(secondary)}</small>`;
  return `<button type="button" class="job-row${compact ? " job-row-compact" : ""}" data-action="${listing ? "review-overview" : "job"}" data-id="${h(listing ? job.url : job.id)}">
    <span class="company-icon ${["", "blue", "peach", "mint"][index % 4]}" aria-hidden="true">${h(initials)}</span>
    <span class="job-name"><strong${compact ? ` title="${h(job.title)}"` : ""}>${h(job.title)}</strong>${metadata}</span>
    <span class="job-end">${compact ? "" : `<span class="chip source">${h(job.source)}</span>`}${status ? `<span class="chip neutral">${h(job.stage)}</span>` : scoreBadge(job)}${icon("chevron")}</span>
  </button>`;
}

function overviewFeed() {
  if (searchSnapshot?.result.jobs.length) return searchSnapshot;
  return previewSnapshot;
}

function overviewRows() {
  if (tab === "recent") {
    const jobs = overviewFeed()?.result.jobs || [];
    return jobs.slice(0, 5).map((job, index) => jobRow(job, index, { listing: true, compact: true })).join("")
      || `<div class="shortlist-empty" role="status"><span class="tile">${icon("search")}</span><h3>${previewRequest ? "Finding recent listings…" : "See what’s hiring"}</h3><p>${h(previewStatus || "Search live job boards to start exploring opportunities.")}</p>${textAction("Browse listings", "discover")}</div>`;
  }
  const jobs = state.jobs.filter(job => tab === "saved" || job.source === tab);
  if (tab === "saved") jobs.sort((a, b) => matchFor(b).score - matchFor(a).score);
  return jobs.slice(0, 5).map((job, index) => jobRow(job, index, { compact: true })).join("")
    || `<div class="shortlist-empty"><span class="tile">${icon("briefcase")}</span><h3>No saved opportunities yet</h3><p>Review and save a role to add it to your shortlist.</p>${textAction("Browse listings", "discover")}</div>`;
}

function overviewPanel() {
  const choices = [
    ["recent", overviewFeed() === searchSnapshot && searchSnapshot ? "Latest search" : "Recent listings"],
    ["saved", "Saved roles"],
    ...[...new Set(state.jobs.map(job => job.source))].map(source => [source, source]),
  ];
  return `<div class="section-top"><div><div class="eyebrow">RECENT AND SAVED</div><h2>Opportunities</h2></div>${textAction("View all", tab === "recent" ? "go-to-feed" : "tracker")}</div>
    <div class="tabs" aria-label="Opportunity list">${choices.map(([id, label]) =>
      `<button type="button" data-action="tab" data-id="${h(id)}" aria-pressed="${tab === id}">${h(label)}</button>`).join("")}</div>
    <div id="overview-rows" role="region" aria-label="Opportunity results" tabindex="0">${overviewRows()}</div>`;
}

function overviewStats() {
  const feed = overviewFeed();
  const discovered = feed?.result.jobs || [];
  const matches = new Map([...discovered, ...state.jobs.filter(job => job.stage === "Saved")].map(job => [job.url || job.id, job]));
  const high = [...matches.values()].filter(job => matchFor(job).score >= 75).length;
  const inProgress = state.jobs.filter(job => ["Applied", "Interviewing", "Offer"].includes(job.stage)).length;
  return `${stat("Discovered", feed ? discovered.length : "—", feed === searchSnapshot && feed ? "In your latest search" : "From recent public listings", "briefcase", "peach")}
    ${stat("Strong matches", high, "Fit score of 75 or higher", "target", "mint")}
    ${stat("In progress", inProgress, "Applied through offer", "chart", "gold")}
    ${stat("Email drafts", Object.keys(state.drafts).length, "Ready for your review", "mail", "")}`;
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
          <p>Find roles that fit, track your applications, and make your first message count.</p>
          <div class="actions">${action("Find opportunities", "discover", "arrow", "primary")}${state.profile.resumeText ? action("Match my résumé","match-resume","target") : ""}${!state.attachment ? action("Add résumé", "profile", "") : ""}</div>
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
    <section class="card feature-card art-search">
      ${artwork("search", "feature-art")}
      <div class="eyebrow">DISCOVER</div><h2>Find your fit</h2><p>Search recent roles using your preferences.</p>${textAction("Search roles", "discover")}
    </section>
    <section class="card feature-card art-envelope">
      ${artwork("envelope", "feature-art")}
      <div class="eyebrow">OUTREACH</div><h2>Make contact</h2><p>Review tailored emails before you send.</p>${textAction("Open outreach", "outreach")}
    </section>
  </div>`;
}

function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(date);
}

function discoveryRoleFilters() {
  const roleOptions = searchRoles([...discovery.customRoles, state.profile.roles, ...roleSuggestions().roles.map(role => role.title)].join(","));
  const custom = new Set(discovery.customRoles.map(role => role.toLowerCase()));
  const roleSelection = new Set(searchRoles(discovery.keywords).map(role => role.toLowerCase()));
  return roleOptions.map(role => `<span class="role-filter-item">
    <button type="button" class="pill" data-action="toggle-search-role" data-id="${h(role)}" aria-pressed="${roleSelection.has(role.toLowerCase())}">${h(role)}</button>
    ${custom.has(role.toLowerCase()) ? `<button type="button" class="pill role-remove" data-action="remove-custom-role" data-id="${h(role)}" aria-label="Remove ${h(role)} from saved roles">${icon("close")}</button>` : ""}
  </span>`).join("");
}

function discover() {
  return `${title("DISCOVERY", "Find opportunities", "Search recent listings across Indian job boards, public portals, and company career sites.")}
    <section class="card match-panel"><div><h2>Apply with your résumé</h2><p class="subtle">Find relevant openings, check published hiring contacts and prepare individual drafts. Review before sending.</p></div>
      <div class="actions">${action("Match my résumé","match-resume","target","primary")}</div></section>
    <button data-action="alerts">${watching ? "Stop alerts" : "Check saved search hourly while open"}</button>
    <div class="discovery-workspace">
    <section class="card discovery-card" aria-labelledby="discovery-filters-title">
      <div class="section-top"><div><div class="eyebrow">YOUR PREFERENCES</div><h2 id="discovery-filters-title">Search filters</h2></div></div>
      <form class="form-stack" id="discovery-form">
        <div class="role-entry">
          <label class="field">Roles to search <span class="subtle">Type up to ${maxSearchRoles} roles, separated by commas. Save them to reuse later or search right away.</span><input name="keywords" maxlength="800" placeholder="e.g. Frontend Developer, Data Analyst" value="${h(discovery.keywords)}"></label>
          ${action("Save roles", "save-custom-roles", "plus")}
        </div>
        <div class="role-filters" id="discovery-roles" aria-label="Saved and suggested roles">${discoveryRoleFilters()}</div>
        <label class="checkbox-label related-toggle"><input type="checkbox" name="includeRelated"${discovery.includeRelated ? " checked" : ""}> <span><strong>Find similar roles with AI</strong><small class="muted">Uses a saved Groq or Gemini key to find related job titles. Your original roles and filters still apply.</small></span></label>
        <div class="discovery-fields">
          <label class="field">Location<input name="place" maxlength="80" placeholder="India, Bengaluru or Remote" value="${h(discovery.place)}"></label>
          <label class="field">Opportunity type<select name="type">${options(roleTypes, discovery.type)}</select></label>
          <label class="field">Work arrangement<select name="mode">${options(workModes, discovery.mode)}</select></label>
          <label class="field">Posted within<select name="days">${[[1, "24 hours"], [7, "7 days"], [31, "31 days"]].map(([days, label]) => `<option value="${days}"${discovery.days === days ? " selected" : ""}>${label}</option>`).join("")}</select></label>
        </div>
        <div class="pay-filters">
          <label class="field">Minimum pay (₹)<input name="minPay" type="number" min="0" max="100000000" step="1" placeholder="Any pay" value="${h(discovery.minPay)}"></label>
          <label class="field">Pay period<select name="payPeriod"><option value="month">Per month</option><option value="year"${discovery.payPeriod === "year" ? " selected" : ""}>Per year</option></select></label>
          <label class="checkbox-label"><input type="checkbox" name="includeUnknownPay"${discovery.includeUnknownPay ? " checked" : ""}> Include listings with no comparable pay</label>
        </div>
        <p class="subtle">For a pay range, the advertised minimum must meet your target.</p>
        <details class="source-picker"><summary>Job boards and sources</summary>
          <div class="source-options">${portals.map(([label]) =>
            `<label><input name="sources" value="${h(label)}" type="checkbox"${discovery.sources.includes(label) ? " checked" : ""}> ${h(label)}</label>`).join("")}</div>
        </details>
        <label class="checkbox-label"><input type="checkbox" name="includeUndated"${discovery.includeUndated ? " checked" : ""}> Include listings without a verified posting date</label>
        <div class="actions"><button class="button primary" type="submit"${discoveryRequest ? " disabled" : ""}>${icon("search")} Search live listings</button>${textAction("Manage API keys", "profile")}</div>
        <p class="subtle">Search preferences are saved on this browser. Free search includes remote boards, public internship listings and employer feeds from Greenhouse, Lever and Ashby. Some boards limit searches.</p>
      </form>
    </section>
    <section class="card discovery-results-card" aria-labelledby="discovery-results-title">
      <div class="section-top"><div><div class="eyebrow">LIVE JOB BOARDS</div><h2 id="discovery-results-title">Search results</h2></div></div>
      <div id="discovery-results">${discoveryResults()}</div>
    </section>
    </div>
    <div class="two-cols">
      <section class="card">
        <div class="section-top"><div><h2>Search a specific company</h2><p>Read a public Greenhouse board directly, without an API key.</p></div></div>
        <form class="form-stack" id="board-form">
          <div class="form-grid">
            <label class="field">Board name or URL<input name="board" required maxlength="160" placeholder="e.g. stripe" value="${h(boardQuery.board)}"></label>
            <label class="field">Title keywords<input name="keywords" maxlength="100" placeholder="e.g. intern" value="${h(boardQuery.keywords)}"></label>
          </div>
          <div><button class="button primary" type="submit">${icon("search")} Search board</button></div>
        </form>
        <div id="board-results">${boardResults()}</div>
      </section>
      <section class="card form-stack"><div><h2>Open official job boards</h2><p class="subtle">Some listings require login or aren’t indexed. You can open the board directly and save a listing here.</p></div>
        <div class="source-options">${portals.filter(([, , path]) => path).map(([label, host, path]) =>
          `<a href="https://${host}${path}" target="_blank" rel="noopener noreferrer">${h(label)} ${icon("external")}</a>`).join("")}</div>
        ${action("Paste a listing", "add", "plus")}
      </section>
    </div>`;
}

function discoverFeed() {
  return discoveryFeedTab === "preview" && previewSnapshot ? previewSnapshot : searchSnapshot || previewSnapshot;
}

function refinementPanel() {
  const select=(name,label,values)=>`<label class="field">${label}<select name="${name}">${options(values,filters[name])}</select></label>`;
  const field=(name,label,max)=>`<label class="field">${label}<input name="${name}" value="${h(filters[name]||"")}" ${max ? `type="number" min="0" max="${max}"` : 'maxlength="180"'}></label>`;
  const flag=(name,label)=>`<label class="checkbox-label"><input type="checkbox" name="${name}" ${filters[name]?"checked":""}> ${label}</label>`;
  const active=Object.values(filters).filter(v=>v && v!=="Any" && v!=="Recommended").length;
  return `<details class="source-picker"><summary>Refine results${active ? " · "+active+" active" : ""}</summary>
    <form class="refine-results form-stack">
      <p class="subtle">Filters apply to retrieved listings and résumé matches. Separate terms with commas. Changes reset the current selection and stay in this browser.</p>
      <div class="form-grid">
      ${select("sort","Sort by",["Recommended","Highest fit","Newest","Highest INR pay","Recruiters first","Direct applications first"])}
      ${select("channel","Contact",["Any","Direct applications","Recruiter or HR","Any email","No published email"])}
      ${select("level","Title level",["Any","Early career","Other","Senior"])}
      ${select("type","Opportunity",roleTypes)}
      ${select("mode","Work arrangement",workModes)}
      ${select("source","Source",["Any",...portals.map(([name])=>name)])}
      ${field("fit","Minimum fit / 100",100)}
      ${field("pay","Minimum monthly ₹",10000000)}
      ${field("days","Maximum age in days",365)}
      ${field("places","Locations · any")}
      ${field("required","Require all keywords")}
      ${field("excluded","Exclude keywords")}
      ${field("companies","Target companies")}
      ${field("blocked","Exclude companies")}
      </div>
      ${flag("dated","Hide undated listings")}
      ${flag("knownPay","Require comparable INR pay")}
      ${flag("regional","Hide remote roles flagged for region checks")}
      <div class="actions"><button type="submit" class="button primary">Apply filters</button>
      <button class="button" type="submit" value="reset" formnovalidate>Reset filters</button></div>
    </form></details>`;
}

let outreachFallback="", moreDirectories=null;
function boardFallback(coverage=[],criteria={}) {
  const roles=searchRoles(criteria.keywords);
  const role=roles[0] || "";
  const destinations={
    HireDoor:"https://hiredoor.in/jobs", FirstHire:"https://getfirsthire.com/internships",
    LinkedIn:"https://www.linkedin.com/jobs/search/?"+new URLSearchParams({keywords:role,location:criteria.place||"India"}),
    Carrerlift:"https://www.carrerlift.in/jobs?"+new URLSearchParams({q:role}),
    "MyInternships.in":"https://myinternships.in/internships"
  };
  const links=coverage.filter(c=>Object.hasOwn(destinations,c.name) &&
    /unavailable|some roles|timed out|cached under/i.test(c.status)).flatMap(c=>{
      if (!["LinkedIn","Carrerlift"].includes(c.name) || roles.length<2) return [external(c.name,destinations[c.name])];
      return roles.map(term=>{
        const url=new URL(destinations[c.name]);
        url.searchParams.set(c.name==="LinkedIn"?"keywords":"q",term);
        return external(c.name+" · "+term,url.href);
      });
    });
  return links.length ? `<div class="form-stack"><small>Limited coverage. Check the board directly or paste a listing.</small>
    <div class="actions">${links.join("")}${action("Paste a listing","add","plus")}</div></div>` : "";
}

function discoveryResults() {
  const snapshot = discoverFeed();
  const status = discoveryStatus || (!searchSnapshot ? previewStatus : "");
  const progress = status ? `<p class="subtle search-status" role="status">${h(status)}</p>` : "";
  if (!snapshot) return progress || `
    <div class="discovery-empty">
      ${artwork("search", "discovery-empty-art")}
      <h3>Find roles worth a closer look</h3>
      <p>Enter the roles you want, choose your filters, then search current listings.</p>
    </div>`;
  const { jobs:rawJobs, warnings, undated, belowPay, unknownPay, relatedRoles, suggestions, coverage } = snapshot.result;
  const isPreview = snapshot === previewSnapshot;
  const profile=activeProfile();
  const jobs=refine(rawJobs.map(job=>({job,fit:analyze(job,profile),contact:contactFor(job)})),filters).map(row=>row.job);
  const { criteria, storedAt } = snapshot;
  const subtitle = isPreview ? `Public listings checked ${dateLabel(storedAt)} · Run a search to apply your preferences.`
    : `Latest search · ${dateLabel(storedAt)}${criteria.keywords ? ` · ${criteria.keywords}` : ""}`;
  return `<div class="form-stack result-block">
    ${progress}
    ${searchSnapshot && previewSnapshot?.result.jobs.length ? `<div class="tabs" aria-label="Search result set">
      <button type="button" data-action="discovery-feed" data-id="search" aria-pressed="${!isPreview}">Latest search</button>
      <button type="button" data-action="discovery-feed" data-id="preview" aria-pressed="${isPreview}">Recent listings</button>
    </div>` : ""}
    ${rawJobs.length ? refinementPanel() : ""}
    ${jobs.length && !isPreview ? `<div class="actions">${action("Review matches & prepare drafts","review-matches","mail","primary")}</div>` : ""}
    <h3>${jobs.length} ${jobs.length === 1 ? "listing" : "listings"} found</h3>
    <p class="subtle">${h(subtitle)}</p>
    ${relatedRoles?.length ? `<div class="related-roles"><strong class="subtle">Also searched</strong>${relatedRoles.map(role => `<span class="chip fit">${h(role.title)}</span>`).join("")}</div>` : ""}
    ${boardFallback(coverage,criteria)}
    ${warnings.map(message => `<p class="subtle">${h(message)}</p>`).join("")}
    ${coverage?.length ? `<details class="source-picker"><summary>Search coverage by portal</summary><div class="source-options coverage-list">${coverage.map(source =>
      `<div><strong>${h(source.name)}</strong><small class="muted">${h(source.status)} · ${source.found} matched</small></div>`).join("")}</div></details>` : ""}
    ${undated && !criteria.includeUndated ? `<p class="subtle">${undated} without a verified posting date ${undated === 1 ? "was" : "were"} hidden.</p>` : ""}
    ${belowPay || unknownPay ? `<p class="subtle">${[belowPay && `${belowPay} below your minimum pay`, unknownPay && `${unknownPay} without comparable pay`].filter(Boolean).join(" · ")} hidden.</p>` : ""}
    ${jobs.length ? `<div>${jobs.map(job => {
      const saved = state.jobs.some(item => item.url === job.url);
      return `<div class="search-result">
        <div class="job-name"><strong>${h(job.title)}</strong><small>${h([job.company, job.location, job.source].filter(Boolean).join(" · "))}</small>
        <small class="result-pay">${h([job.mode, payLabel(job.pay) || "Pay not listed"].filter(Boolean).join(" · "))}</small>
        ${job.relatedRole ? `<small class="related-match">Similar to ${h(job.relatedRole.forRole)}</small>` : ""}
        <small>${job.postedAt ? `Posted ${h(dateLabel(job.postedAt))}` : `Posting date unverified${job.indexedAt ? ` · Page date ${h(dateLabel(job.indexedAt))}` : ""}`}</small></div>
        ${external("Open", job.url)} ${saved ? '<span class="chip fit">Saved</span>' : action("Review", "review-discovery", "plus", "", job.url)}
      </div>`;
    }).join("")}</div>` : '<p class="subtle">Try broader roles, a longer posting window, or a lower pay minimum.</p>'}
    ${suggestions ? `<iframe class="search-suggestions" title="Google Search suggestions" referrerpolicy="no-referrer" sandbox="allow-popups allow-popups-to-escape-sandbox" srcdoc="${h(suggestions)}"></iframe>` : ""}
  </div>`;
}

function boardResults() {
  if (!boardStatus && !liveJobs.length) return "";
  return `<p class="subtle empty" role="status">${h(boardStatus)}</p>${liveJobs.map((job, index) => {
    const saved = state.jobs.some(item => item.url === job.url);
    return `<div class="search-result"><div class="job-name"><strong>${h(job.title)}</strong><small>${h(job.company)} · ${h(job.location || "Location not listed")} · ${h(payLabel(job.pay)||"Pay unlisted")} · ${job.postedAt ? h(dateLabel(job.postedAt)) : "Posting date unavailable"}</small></div>
       ${saved ? '<span class="chip fit">Saved</span>' : action("Review", "import", "plus", "", index)}</div>`;
  }).join("")}`;
}

function reviewLabel(job) {
  if (!job.review) return "";
  const draft=state.drafts[job.id];
  const issue=draft && draftIssue(job,draft);
  return [job.review.track, job.review.channel,
    issue || (job.review.priority==="Hold" ? "Check details" : job.review.priority),
    job.outreach!=="Not contacted" ? job.outreach : ""].filter(Boolean).join(" · ");
}

function trackerRows() {
  const term = search.trim().toLowerCase();
  return state.jobs.filter(job => (!stageFilter || job.stage === stageFilter) &&
    `${job.title} ${job.company} ${job.location} ${job.source} ${reviewLabel(job)}`.toLowerCase().includes(term))
    .map((job, index) => jobRow(job, index, { status: true })).join("")
    || '<p class="empty">No jobs match these filters.</p>';
}

function tracker() {
  return `${title("PIPELINE", "Applications", "Track opportunities from your first look through interviews and offers.")}
    <section class="card"><h2>Pipeline snapshot</h2>
    <p>${stages.map(stage=>stage+" · "+state.jobs.filter(j=>j.stage===stage).length).join(" &nbsp; / &nbsp; ")}</p>
    <p>Stages reached · ${["Applied","Interviewing","Offer"].map(stage=>stage+" "+state.jobs.filter(j=>j.stage===stage || j.reached?.includes(stage)).length).join(" → ")}</p>
    <p class="subtle">Counts include recorded transitions only. Skipped stages are not inferred.</p>
    <p class="subtle">Added in the last 7 days · ${weekly(0)} &nbsp; Previous 7 days · ${weekly(1)} (dated listings only)</p>
    ${hosted ? `<div class="review-tools">
      ${action("Import review file","review-import","plus")}
      ${action("Review drafts ("+Object.keys(state.drafts).length+")","outreach","mail","primary")}
      <input type="file" id="review-input" accept=".json,application/json" hidden>
      </div><p class="subtle">Choose a private review file or paste the copied JSON file here to import roles, drafts and PDFs. These stay in this browser.</p>` : ""}
    <details><summary>Move applications between browsers</summary>
      <p class="subtle">Transfer job titles, companies and current stages in a local file. Import skips matching titles at the same company and keeps existing records. Résumés, contacts and drafts stay here.</p>
      <div class="actions">${action("Export summary","pipeline-export","download")}
      ${action("Import summary","pipeline-import","plus")}</div>
      <input type="file" id="pipeline-input" accept=".json,application/json" hidden>
    </details>
    ${syncClient ? '<button data-action="cloud">Google backup</button>' : ""}</section>
    <section class="card"><div class="section-top"><div><h2>Your opportunities</h2><p>Select a role to view its fit, update its status, or draft outreach.</p></div></div>
      <div class="filter-row">
        <input id="search-jobs" type="search" aria-label="Search opportunities" placeholder="Search roles, companies, or sources" value="${h(search)}">
        <select id="filter-stage" aria-label="Filter by stage"><option value="">All stages</option>${options(stages, stageFilter)}</select>
      </div><div id="tracker-rows">${trackerRows()}</div>
    </section>`;
}

function outreach() {
  const jobs = state.jobs.filter(job => (hosted && !job.review) || Object.hasOwn(state.drafts, job.id) || (job.outreach && job.outreach !== "Not contacted"));
  const pending = state.jobs.filter(job => job.email && job.description && !Object.hasOwn(state.drafts, job.id) && !["Sent", "Replied"].includes(job.outreach));
  return `${title("MESSAGES", "Outreach", "Prepare tailored emails, review them together, and send the approved batch through Gmail.")}
    <div class="two-cols">
    <div class="stack">
    ${hosted ? outreachBuilder() : ""}
    <section class="card form-stack"><div><h2>Prepare a batch</h2><p class="subtle">Choose saved listings with a confirmed recruiting address and job description.</p></div>
      <div>${action("Draft for saved roles","draft-saved","mail","primary")}</div>
      <p class="subtle">Free local drafts use your profile and the published listing. Existing drafts stay unchanged.</p>
      ${pending.length ? `<form id="prepare-form" class="form-stack">
        <div class="form-grid">
          <label class="field">Draft provider<select name="provider">${options(["groq", "gemini"], batchProvider)}</select></label>
          <label class="field">Maximum drafts<input name="limit" type="number" min="1" max="25" step="1" value="${sendLimit}" required></label>
        </div>
        <div class="batch-list">${pending.map(job => `<label class="batch-item"><input type="checkbox" name="jobs" value="${h(job.id)}"${prepareJobs.has(job.id) ? " checked" : ""}>
          <span><strong>${h(job.title)} · ${h(job.company)}</strong><small class="muted">${h(job.email)}</small></span></label>`).join("")}</div>
        <div><button class="button primary"${batchWorking ? " disabled" : ""}>${icon("logo")} Generate drafts</button></div>
      </form>` : `<p class="subtle">No listings are waiting for drafts. Save a job and confirm its recruiter address to include it here.</p>${textAction("View applications", "tracker")}`}
      <p class="subtle" id="batch-status" role="status">${h(batchStatus)}</p>
    </section>
    <section class="card"><div class="section-top"><div><h2>Review and send</h2><p>Choose finished drafts to review. Sending a batch requires your confirmation.</p></div></div>
      ${jobs.some(j=>j.review) ? `<p class="subtle">${jobs.filter(j=>state.drafts[j.id]).length} drafts · ${jobs.filter(j=>state.drafts[j.id] && draftIssue(j,state.drafts[j.id])).length} need details. Track portal applications in Applications.</p>
      <div class="filter-row"><input type="search" id="draft-search" placeholder="Company, role or contact" aria-label="Search drafts">
      <select id="draft-filter" aria-label="Filter drafts">${options(["All drafts","AI/ML","Full stack","Needs details","Inquiry","Email application","Sent"],"All drafts")}</select></div>` : ""}
      ${jobs.map(job => {
        const draft = state.drafts[job.id];
        const sendable = draft?.email && !draftIssue(job,draft) && !["Sent", "Replied"].includes(job.outreach) && !["sent", "unconfirmed"].includes(job.mailStatus);
        return `<div class="search-result" data-draft-row="${h(job.id)}">${sendable ? `<input type="checkbox" data-send="${h(job.id)}" aria-label="Select ${h(job.title)} at ${h(job.company)}"${sendJobs.has(job.id) ? " checked" : ""}>` : ""}
          <div class="job-name">${job.review ? `<small class="review-company">${h(job.company)} · ${h(job.review.track)}</small>` : ""}<strong>${h(draft?.subject || `${job.title} at ${job.company}`)}</strong><small>${h(draft?.email || job.email || "No recipient")} · ${h(job.mailStatus === "unconfirmed" ? "Check Gmail Sent" : job.outreach || "Not contacted")}</small>${draft ? contactNote(job,draft) : ""}${job.mailDetail && job.mailStatus !== "sent" ? `<small>${h(job.mailDetail)}</small>` : ""}</div>${safeURL(job.url) ? external("Posting",safeURL(job.url)) : ""}${action(draft ? "Edit draft" : "Draft outreach", "draft", "mail", "", job.id)}</div>`;
      }).join("")
        || `<p class="empty">No drafts yet.</p>`}
      <div class="actions">${action("Select email applications","select-direct","mail")}</div>
      <form id="review-batch-form" class="actions batch-footer">
        <label class="field">Send at most<input type="number" name="limit" min="1" max="25" step="1" value="${sendLimit}" required></label>
        <button class="button primary" type="submit"${batchWorking || gmail.sending ? " disabled" : ""}>${icon("mail")} Review selected emails</button>
      </form>
    </section>
    </div>
    <section class="card form-stack" id="gmail-account-panel">${gmailAccountPanel()}</section>
    </div>`;
}

function gmailAccountPanel() {
  return `<div><h2>Gmail account</h2><p class="subtle">${gmail.connected ? `Signed in as ${h(gmail.email)}.` : "Connect your Google account to send reviewed drafts, or export a draft without signing in."}</p></div>
    <div class="actions">${gmail.connected ? action("Sign out", "disconnect-gmail", "") + (hosted ? action("Test delivery","test-mail","mail") : "") : googleButton() + (hosted && gmail.configured ? textAction("Use another OAuth client","custom-client") : "")}</div>
    ${hosted ? textAction("Check Gmail connection","probe-gmail") : ""}
    <p class="subtle">${gmail.connected ? "Sending requires your approval." : "Sign-in grants sending permission. Shortlist doesn’t request access to read your inbox."}</p>`;
}

function gmailSetup() {
  if (hosted) online.loadGoogle();
  showDialog("Set up Google sign-in", `<form id="gmail-form" class="form-stack" autocomplete="off">
    ${hosted ? `<p class="subtle">Use your own Web OAuth client from <a href="https://console.cloud.google.com/" target="_blank" rel="noreferrer">Google Cloud</a>. Enable Gmail API, add your account as a test user and add this authorized JavaScript origin. Never enter a client secret here.</p>
    <code class="callback-uri">${h(location.origin)}</code>
    <label class="field">OAuth client ID<input name="clientId" required autocomplete="off" spellcheck="false" maxlength="250"></label>` : `    <p class="subtle">For this local app, enable the Gmail API in <a href="https://console.cloud.google.com/" target="_blank" rel="noopener noreferrer">Google Cloud</a>, add yourself as a test user if needed, and create a Web application OAuth client. Add this authorized redirect URI:</p>
    <code class="callback-uri">${h(`${location.origin}/oauth/gmail/callback`)}</code>
    <label class="field">OAuth client ID<input name="clientId" required autocomplete="off" spellcheck="false" maxlength="250"></label>
    <label class="field">OAuth client secret<input name="clientSecret" required type="password" autocomplete="off" maxlength="300"></label>
`}
    <div><button class="button google-button" type="submit">${googleMark} Continue with Google</button></div>
    <p class="form-error" role="alert"></p>
  </form>`);
}

function resumeSuggestions() {
  const { skills, roles } = roleSuggestions();
  return `<section class="card form-stack">
    <div>${action("Match my résumé","match-resume","target","primary")}</div>
    <div><h2>Roles from your résumé</h2><p class="subtle">Select one or more roles to search together. Skill gaps are suggestions; check each posting’s eligibility requirements.</p></div>
    ${skills.length ? `<p class="subtle"><strong>Detected skills:</strong> ${h(skills.join(", "))}</p>` : ""}
    ${roles.map(role => `<div class="role-suggestion">
      <div class="section-top"><div><label class="resume-role"><input type="checkbox" data-resume-role="${h(role.title)}"${selectedResumeRoles.has(role.title) ? " checked" : ""}><strong>${h(role.title)}</strong></label><p>${h(role.matched.join(", "))}</p></div><span class="chip ${role.kind === "Stretch" ? "neutral" : "fit"}">${h(role.kind)}</span></div>
      ${role.gaps.length ? `<p class="subtle"><strong>Build next:</strong> ${h(role.gaps.join(", "))}</p>` : ""}
    </div>`).join("") || `<p class="subtle">${state.profile.resumeText ? "No strong role suggestions from the local skill matcher. Try AI analysis for broader coverage." : "Upload and save your résumé to get suggestions here."}</p>`}
    ${roles.length ? `<div>${action("Search selected roles", "roles-search", "search", "primary")}</div>` : ""}
    ${state.profile.resumeText ? `<form id="resume-analysis-form" class="actions">
      <label class="field">AI provider<select name="provider">${options(["groq", "gemini"], credentials.gemini?.configured && !credentials.groq?.configured ? "gemini" : "groq")}</select></label>
      <button class="button" type="submit">${icon("logo")} Refine with AI</button></form><p class="subtle">AI analysis sends the extracted résumé text to the selected provider.</p>` : ""}
    <p class="subtle" id="role-status" role="status">${h(roleStatus)}</p>
  </section>`;
}

function profile() {
  const p = state.profile;
  return `${title("PREFERENCES", "My profile", "Set the signals Shortlist uses to rank roles and personalize your emails.")}
    <div class="two-cols">
      <section class="card"><div class="section-top"><div><h2>Your résumé</h2><p>Upload it to extract text and suggest roles. Local skill matching keeps your file on this device. You can add preferences below if you want to narrow the search.</p></div></div>
        <form id="profile-form" class="form-stack">
          <div class="form-grid">
            <label class="field">Automatic role analysis<select name="analysisMode">
              <option value="local">Local skill matching</option>
              <option value="groq"${p.analysisMode === "groq" ? " selected" : ""}>Groq</option>
              <option value="gemini"${p.analysisMode === "gemini" ? " selected" : ""}>Gemini</option>
            </select></label>
            <label class="field">Upload résumé<input type="file" name="resume" accept=".pdf,.docx"><span class="subtle">PDF or DOCX, up to 2 MB. Choosing a file saves it automatically.</span></label>
          </div>
          <p class="subtle">${state.attachment ? `Saved file: ${h(state.attachment.name)}` : "No résumé attached yet."} Choosing Groq or Gemini sends the extracted text to that provider.</p>
          <label class="field">Extracted résumé text<textarea name="resumeText" rows="5" maxlength="16000" placeholder="Text appears here after upload. You can edit or paste it.">${h(p.resumeText)}</textarea></label>
          ${state.attachment ? '<label><input type="checkbox" name="removeResume"> Remove saved résumé and extracted text</label>' : ""}
          <div class="form-grid">
            <label class="field">Your name<input name="name" maxlength="100" autocomplete="name" value="${h(p.name)}"></label>
            <label class="field">Application email<input type="email" name="sender" maxlength="254" autocomplete="email" placeholder="you@example.com" value="${h(p.sender)}"></label>
          </div>
          <p class="subtle">Used for your signature and Gmail drafts. To send here, connect the same verified Gmail account in Outreach.</p>
          <label class="checkbox-label"><input type="checkbox" name="autoMatch"${p.autoMatch!==false ? " checked" : ""}> Find jobs and prepare matches automatically after a résumé upload</label>
          <p class="subtle">Uses public feeds and your saved location. Only role terms and search filters are sent. You choose which applications to keep.</p>
          <details class="source-picker"><summary>Optional career preferences</summary>
          <div class="form-grid">
            <label class="field">Target roles<input name="roles" maxlength="240" placeholder="Design Intern, Frontend Intern" value="${h(p.roles)}"></label>
            <label class="field">Preferred locations<input name="location" maxlength="240" placeholder="Remote, Bengaluru" value="${h(p.location)}"></label>
            <label class="field">Skills<input name="skills" maxlength="500" placeholder="React, Figma, SQL" value="${h(p.skills)}"></label>
            <label class="field wide">Résumé highlights <span class="subtle">Add one accurate project or achievement per line for your drafts.</span><textarea name="evidence" rows="5" maxlength="5000" placeholder="I built a React dashboard for a student club.">${h(p.evidence)}</textarea></label>
          </div>
          </details>
          <div class="actions"><button class="button primary">Save profile</button></div>
          <p class="form-error" role="alert"></p>
          <p class="subtle" id="upload-status" role="status"></p>
        </form>
      </section>
      <div class="stack">${resumeSuggestions()}<section class="card form-stack"><div><h2>API connections</h2><p class="subtle">${hosted ? "Keys stay in memory until this tab reloads. Shortlist forwards them through its API when you use a provider. Your provider’s quotas and charges may apply." : "Keys are saved on this Mac."} When you generate an email, the selected provider receives the listing and your profile text.</p></div>
        <div id="key-settings">${keySettings()}</div>
      </section></div>
    </div>`;
}

function keySettings() {
  return `<form id="keys-form" class="form-stack" autocomplete="off">
    ${[["groq", "Groq", "Email drafts and résumé analysis"], ["gemini", "Gemini", "Drafts, résumé analysis, and indexed job search"], ["brave", "Brave Search (optional)", "Dedicated web index for job boards"]].map(([id, label, hint]) => {
      const key = credentials[id] || {};
      return `<label class="field">${label} <span class="subtle" data-key-status="${id}">${hint} · ${key.saved ? (hosted ? "Active for this session" : "Saved on this Mac") : key.configured ? "Configured by the server" : "No key saved"}</span><input type="password" name="${id}Key" maxlength="300" placeholder="${key.configured ? "Enter a replacement key" : "Paste an API key"}" autocomplete="off" spellcheck="false"></label>`;
    }).join("")}
    <div class="actions"><button class="button primary">Save API keys</button>${action("Clear saved keys", "clear-keys", "")}</div>
  </form>`;
}

function displayKeyStatus() {
  const container = document.querySelector("#key-settings");
  if (container && ![...container.querySelectorAll("input")].some(input => input.value)) container.innerHTML = keySettings();
}

async function updateKeys(values) {
  try {
    credentials = await postJSON("keys/save", values);
    const container = document.querySelector("#key-settings");
    if (container) container.innerHTML = keySettings();
    notify(values.clear ? "Saved API keys cleared." : hosted ? "Keys active until reload." : "API keys saved on this Mac.");
  } catch (error) {
    notify(error.message);
  }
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
    ${job.review ? `<p class="subtle">${h(reviewLabel(job))}</p><div>${action("Download "+attachmentFor(state,job,state.drafts[job.id]).name,"review-pdf","download","",job.id)}</div>` : ""}
    <label>Follow up on <input type="date" id="follow-date"></label><button data-action="calendar" data-id="${h(job.id)}">Download calendar reminder</button>
    <div class="match-notes">
      ${scoreBadge(job)}
      ${fit.configured ? `<p>Skill overlap: ${h(fit.matched.join(", ") || "None found in the listing")}</p>
        ${p.roles ? `<p>Target role: ${fit.roleMatch ? "Title overlap found" : "No title overlap"}</p>` : ""}${locationNote}
        ${fit.evidence ? `<p><strong>Relevant experience:</strong> ${h(fit.evidence)}</p>` : ""}
        <p class="subtle">Skills to check: ${h(fit.gaps.join(", ") || "No additional skills detected")}</p>
        <p class="subtle">Skill, role and location overlap plus up to 10 points for related skills (${Math.round(100*fit.similarity)}% role similarity). Check eligibility requirements on the listing.</p>`
      : `<p class="subtle">Add skills and preferences in My profile to see fit estimates.</p>`}
    </div>
    ${job.description ? `<p class="detail-text">${h(job.description)}</p>` : ""}
    <p class="subtle">Recruiting contact: ${h([job.contactName, job.email].filter(Boolean).join(" · ") || "None confirmed. Use the official application link if available.")}</p>
    <div class="form-grid">
      <label class="field">Application stage<select data-stage="${h(job.id)}">${options(stages, job.stage)}</select></label>
      <label class="field">Recruiter outreach<select data-outreach="${h(job.id)}">${options(outreachStages, job.outreach || "Not contacted")}</select></label>
    </div>
    <div class="actions">
      ${action(state.drafts[job.id] ? "Edit draft" : "Draft outreach", "draft", "mail", "primary", job.id)}
      ${safeURL(job.url) ? external("Open listing", safeURL(job.url)) : ""}
      ${action("Edit details", "edit", "", "", job.id)}
      ${action("Remove", "remove", "", "", job.id)}
    </div>
  </div>`);
}

function draftIssue(job,draft) {
  const issue=baseIssue(job,draft);
  if (issue) return issue;
  if (draft.resumeId && !state.resumes?.[draft.resumeId]?.data) return "Missing résumé";
  if (!draft.resumeId && !state.attachment && Object.keys(state.resumes||{}).length) return "Choose a résumé";
  return "";
}

function showDraft(job) {
  const options=resumeOptions(state,job);
  const chosen=state.drafts[job.id]?.resumeId || recommendedResume(state,job);
  const attachment = attachmentFor(state,job,{resumeId:chosen});
  const draft = state.drafts[job.id] || {...applicationDraft(job, activeProfile(), attachment),resumeId:chosen};
  showDialog("Outreach draft", `<form id="draft-form" data-id="${h(job.id)}" class="form-stack">
    <p class="subtle">${h(job.company)} · ${h(job.title)}</p>
    ${contactNote(job,draft)}
    ${job.review ? `<p class="subtle">${h(job.description)}</p>` : ""}
    ${options.length ? `<label class="field">Résumé for this application<select name="resumeId" required>
      ${options.some(o=>o.id===chosen) ? "" : '<option value="" selected disabled>Choose a résumé</option>'}
      ${options.map(({id,file})=>`<option value="${h(id)}"${id===chosen?" selected":""}>${h(file.name)}</option>`).join("")}</select></label>
      <div>${action("Download selected résumé","review-pdf","download","",job.id)}</div>` : ""}
    ${safeURL(job.url) ? external("Open application",safeURL(job.url)) : ""}
    <div class="actions">
      <label class="field">Draft provider<select name="provider"><option value="groq">Groq</option><option value="gemini"${!credentials.groq?.configured && credentials.gemini?.configured ? " selected" : ""}>Gemini</option></select></label>
      ${action("Generate with AI", "generate", "logo", "primary")}
    </div>
    <p class="subtle" id="draft-status" role="status"></p>
    <label class="field">To<input name="email" type="email" maxlength="254" value="${h(draft.email)}" placeholder="Confirmed recruiter email"></label>
    <label class="field">Contact source URL (optional)<input type="url" name="contactSource" maxlength="2048" placeholder="Link to hiring post or company directory" value="${h(draft.contactSource || "")}"></label>
    <label><input type="checkbox" name="holdContact"${draft.holdContact ? " checked" : ""}> Hold for recipient verification before sending</label>
    <label class="field">Subject<input name="subject" required maxlength="250" value="${h(draft.subject)}"></label>
    <label class="field">Message<textarea name="body" required rows="10" maxlength="12000">${h(draft.body)}</textarea></label>
    <p class="subtle">${options.length ? "Shortlist attaches the selected résumé to Gmail sends and .eml exports." : attachment ? `Résumé on email export: ${h(attachment.name)}. Add it manually if you open Gmail.` : "No résumé will be attached."}</p>
    <div class="actions"><button class="button primary">Save draft</button>
      ${action("Download .eml", "download", "mail")}${(job.review || options.length) ? (!["sent","unconfirmed"].includes(job.mailStatus) && !["Sent","Replied"].includes(job.outreach) ? '<button class="button" type="submit" value="review">Save and review email</button>' : "") : action("Open Gmail", "gmail", "external")}
    </div>
  </form>`);
}

function route(next) {
  if (next !== page) location.hash = next === "landing" ? "" : next;
}

function formValues(form) {
  return Object.fromEntries([...new FormData(form)].filter(([, value]) => typeof value === "string")
    .map(([name, value]) => [name, value.trim()]));
}

function updateJob(updated) {
  const jobs = state.jobs.map(job => job.id === updated.id ?
    {...updated, reached:[...new Set([...(job.reached||[]),job.stage,updated.stage])]} : job);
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
  profile.autoMatch=form.elements.autoMatch.checked;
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
      if (text) {
        profile.resumeText = text;
        profile.name ||= resumeName(text);
        profile.sender ||= gmail.email || findEmails(text)[0] || "";
      }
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
    if (resume && !extractionMissed && ["groq", "gemini"].includes(profile.analysisMode)) {
      await analyzeWithAI(profile.analysisMode, profile.resumeText);
    }
    if (resume && !extractionMissed && profile.autoMatch && page==="profile" && state.profile.resumeText===profile.resumeText && !dialog.open) {
      matchSetup();
      const setup=document.getElementById("match-setup");
      if (setup?.elements.keywords.value) setup.requestSubmit();
    }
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
  const job = { id: crypto.randomUUID(), added: Date.now(), stage: "Saved", postedAt: form.dataset.posted, pay: JSON.parse(form.dataset.pay), mode: form.dataset.mode, ...existing, ...values, url };
  const saved = existing ? updateJob(job) : save({ jobs: [job, ...state.jobs] });
  if (saved) {
    render();
    showJob(job);
    notify(existing ? "Opportunity updated." : "Opportunity saved.");
  }
}

function greenhouseDescription(html) {
  const template = document.createElement("template");
  if (!/<[a-z]/i.test(html) && /&lt;/i.test(html)) {
    template.innerHTML = html;
    html = template.content.textContent;
  }
  template.innerHTML = html.replace(/<br\s*\/?>|<\/(?:p|li|h[1-6]|div)>/gi, "\n");
  template.content.querySelectorAll("script,style").forEach(node => node.remove());
  return template.content.textContent.trim();
}

function refreshBoard() {
  const container = document.querySelector("#board-results");
  if (container) container.innerHTML = boardResults();
}

async function loadBoard(form) {
  boardQuery = formValues(form);
  pendingBoardRequest?.abort();
  const controller = new AbortController();
  pendingBoardRequest = controller;
  liveJobs = [];
  let token = boardQuery.board;
  if (safeURL(token)) {
    const url = new URL(token);
    const host = url.hostname;
    const segments = url.pathname.split("/").filter(Boolean);
    token = ["job-boards.greenhouse.io", "boards.greenhouse.io", "job-boards.eu.greenhouse.io"].includes(host) ? segments[0] : "";
  }
  if (!/^[a-z0-9_-]+$/i.test(token || "")) {
    boardStatus = "Enter a Greenhouse board name or its public board URL.";
    refreshBoard();
    return;
  }
  boardStatus = "Loading public listings…";
  refreshBoard();
  try {
    const response = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
    });
    if (response.status === 404) throw new Error("Board not found");
    if (!response.ok) throw new Error("Board unavailable");
    const data = await response.json();
    if (controller.signal.aborted) return;
    const terms = boardQuery.keywords.toLowerCase().split(/\s+/).filter(Boolean);
    const results = data.jobs.filter(job => terms.every(term => job.title.toLowerCase().includes(term)));
    liveJobs = results.slice(0, 20).map(job => ({
      title: job.title, company: job.company_name || token, location: job.location?.name,
      source: "Company career sites", url: safeURL(job.absolute_url), description: greenhouseDescription(job.content || ""), postedAt: job.first_published || "",
    }));
    boardStatus = results.length
      ? `${results.length} matching ${results.length === 1 ? "listing" : "listings"}${results.length > 20 ? " · showing the first 20" : ""}`
      : "No matching listings. Try a shorter keyword or leave the field blank.";
  } catch (error) {
    if (controller.signal.aborted) return;
    boardStatus = error.message === "Board not found" ? "Board not found. Check the public board name." : "Couldn’t load this board. Try again or paste the listing instead.";
  }
  refreshBoard();
}

function searchPreferences(form) {
  const fields = new FormData(form);
  return {
    ...formValues(form), keywords: fields.get("keywords"), days: Number(fields.get("days")), customRoles: discovery.customRoles,
    includeRelated: fields.has("includeRelated"),
    sources: fields.getAll("sources"), includeUndated: fields.has("includeUndated"), includeUnknownPay: fields.has("includeUnknownPay"),
  };
}

function saveSearchPreferences(preferences) {
  discovery = preferences;
  try {
    localStorage.setItem(preferenceKey, JSON.stringify(preferences));
  } catch {
    // Preferences remain available for the current tab.
  }
}

function refreshSearchViews() {
  const searchButton = document.querySelector("#discovery-form button[type=submit]");
  if (searchButton) searchButton.disabled = Boolean(discoveryRequest);
  const results = document.querySelector("#discovery-results");
  if (results) results.innerHTML = discoveryResults();
  const panel = document.querySelector("#overview-opportunities");
  if (panel) panel.innerHTML = overviewPanel();
  const stats = document.querySelector("#overview-stats");
  if (stats) stats.innerHTML = overviewStats();
}

async function restoreSearches() {
  try {
    const { search, preview } = await readSearchCache();
    let changed = false;
    if (!discoveryRequest && search && (!searchSnapshot || search.startedAt > searchSnapshot.startedAt)) {
      searchSnapshot = search;
      changed = true;
    }
    if (preview && (!previewSnapshot || preview.startedAt > previewSnapshot.startedAt)) {
      previewSnapshot = preview;
      previewStatus = "";
      changed = true;
    }
    if (changed) refreshSearchViews();
  } catch {
    // Live results are still available for the current tab.
  }
}

async function rememberSearch(kind, snapshot) {
  try {
    if (await writeSearchCache(kind, snapshot)) resultsChannel?.postMessage(kind);
  } catch {
    if (kind === "search") notify("This browser could not keep your latest results after a reload.");
  }
}

async function loadRecentListings(force = false) {
  await initialSearchRestore;
  if (previewRequest || searchSnapshot?.result.jobs.length ||
      (!force && previewSnapshot && Date.now() - previewSnapshot.storedAt < previewLifetime)) return;
  const startedAt = Date.now();
  previewStatus = "Loading recent listings from public boards…";
  previewRequest = postJSON("discover", previewCriteria);
  refreshSearchViews();
  try {
    const result = await previewRequest;
    const firstBySource = previewCriteria.sources.map(source => result.jobs.find(job => job.source === source)).filter(Boolean);
    const jobs = [...firstBySource, ...result.jobs.filter(job => !firstBySource.includes(job))].slice(0, 16);
    previewSnapshot = { criteria: previewCriteria, startedAt, storedAt: Date.now(), result: { ...result, jobs } };
    previewStatus = result.jobs.length ? "" : "No fresh public listings in this feed. Try a search with your own filters.";
    if (result.jobs.length) await rememberSearch("preview", previewSnapshot);
  } catch (error) {
    previewStatus = error.message;
  } finally {
    previewRequest = null;
    refreshSearchViews();
  }
}

async function runDiscovery(form) {
  if (discoveryRequest) return;
  if (form) {
    const criteria = searchPreferences(form);
    const roles = searchRoles(criteria.keywords);
    if (roles.length > maxSearchRoles) {
      notify(`Choose up to ${maxSearchRoles} roles per search.`);
      return;
    }
    saveSearchPreferences({ ...criteria, keywords: roles.join(", ") });
  }
  discoveryStatus = discovery.includeRelated && searchRoles(discovery.keywords).length
    ? "Looking for similar roles and checking live listings. This can take a minute."
    : "Searching live sources and checking posting dates. This can take a minute.";
  if (searchSnapshot) discoveryStatus += " Your previous results stay visible.";
  const startedAt = Date.now();
  const criteria = { ...discovery };
  discoveryFeedTab = "search";
  discoveryRequest = new AbortController();
  refreshSearchViews();
  try {
    const result = await api("discover", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(criteria),
      signal: AbortSignal.any([discoveryRequest.signal, AbortSignal.timeout(150000)]),
    });
    if (watching && searchSnapshot && JSON.stringify(searchSnapshot.criteria)===JSON.stringify(criteria)) {
      const seen = new Set(searchSnapshot.result.jobs.map(j=>j.url));
      const count = result.jobs.filter(j=>j.url && !seen.has(j.url)).length;
      if (count && Notification.permission==="granted") new Notification("Shortlist",{body:count+(count === 1 ? " new listing" : " new listings")});
    }
    searchSnapshot = { criteria, result, startedAt, storedAt: Date.now() };
    discoveryStatus = "";
    tab = "recent";
    refreshSearchViews();
    await rememberSearch("search", searchSnapshot);
    if (!result.jobs.length && page === "overview") loadRecentListings();
    return searchSnapshot;
  } catch (error) {
    discoveryStatus = error.message;
  } finally {
    discoveryRequest = null;
    refreshSearchViews();
  }
}

function requestDraft(provider, job) {
  return postJSON("draft", {
    provider, job:job.review ? {title:job.title,company:job.company,description:job.description,url:job.url} : job, profile: activeProfile(),
    attachment: Boolean(attachmentFor(state,job,state.drafts[job.id])),
  });
}

async function generateDraft(button) {
  const form = button.form;
  const job = state.jobs.find(item => item.id === form.dataset.id);
  const status = form.querySelector("#draft-status");
  const provider = form.elements.provider.value;
  const subject = form.elements.subject.value;
  const message = form.elements.body.value;
  status.textContent = `Generating with ${provider === "groq" ? "Groq" : "Gemini"}…`;
  button.disabled = true;
  try {
    const result = await requestDraft(provider, job);
    if (!dialog.open || !form.isConnected) return;
    if (form.elements.subject.value !== subject || form.elements.body.value !== message) {
      status.textContent = "Your edits were kept. Generate again to replace the draft.";
      return;
    }
    form.elements.subject.value = result.subject;
    form.elements.body.value = result.body;
    status.textContent = "Draft generated. Review the details before saving or sending.";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function refineRoles(form) {
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    await analyzeWithAI(form.elements.provider.value, state.profile.resumeText);
  } finally {
    button.disabled = false;
  }
}

async function analyzeWithAI(provider, resumeText) {
  roleStatus = "Reading your résumé and checking adjacent roles…";
  const status = document.querySelector("#role-status");
  if (status) status.textContent = roleStatus;
  try {
    const result = await postJSON("resume-roles", { provider, resumeText });
    if (state.profile.resumeText !== resumeText) return;
    if (!result.roles.length) {
      roleStatus = "No usable AI suggestions returned. Your local suggestions are still available.";
    } else if (save({ profile: { ...state.profile, roleAnalysis: result } })) {
      roleStatus = "AI suggestions are ready to review.";
      if (page === "profile") render();
    }
  } catch (error) {
    roleStatus = error.message;
  } finally {
    const current = document.querySelector("#role-status");
    if (current) current.textContent = roleStatus;
  }
}

function applyMailResults(results) {
  if (!results?.length) return;
  const byId = new Map(results.map(item => [item.id, item]));
  const jobs = state.jobs.map(job => {
    const record = byId.get(job.id);
    if (!record) return job;
    if (["sent", "unconfirmed"].includes(record.status)) sendJobs.delete(job.id);
    return {
      ...job, mailStatus: record.status, mailDetail: record.detail,
      ...(record.status==="sent" && job.stage==="Saved" && job.mailStatus!=="sent" &&
        emailApplication(job,state.drafts[job.id]) ? {stage:"Applied", reached:[...new Set([...(job.reached||[]),"Saved","Applied"])], appliedAt:Date.now()} : {}),
      outreach: record.status === "sent" && job.outreach !== "Replied" ? "Sent" : job.outreach,
    };
  });
  if (jobs.some((job, index) => job.mailStatus !== state.jobs[index].mailStatus || job.mailDetail !== state.jobs[index].mailDetail || job.outreach !== state.jobs[index].outreach)) save({ jobs });
}

async function refreshGmail() {
  try {
    gmail = await postJSON("gmail/status", {});
    updateGmailUI();
    if (page === "outreach") {
      const ids = state.jobs.filter(job => state.drafts[job.id]).map(job => job.id);
      if (ids.length) {
        applyMailResults((await postJSON("gmail/results", { ids })).results);
        if (page === "outreach" && !dialog.open) render();
      }
    }
  } catch (error) {
    if (page === "outreach") notify(error.message);
  }
}

function updateGmailUI() {
  const landingControls = document.querySelector("#landing-account");
  if (landingControls) landingControls.innerHTML = landingAccount();
  const accountPanel = document.querySelector("#gmail-account-panel");
  if (accountPanel) accountPanel.innerHTML = gmailAccountPanel();
  const profile = document.querySelector(".profile-button");
  if (profile) profile.title = gmail.email || "My profile";
}

async function connectGmail(button, form) {
  if (hosted) {
    button.disabled = true;
    try {
      const result = await online.connect(form?.elements.clientId.value);
      if (!result) return;
      gmail = result;
      if (dialog.open) dialog.close();
      if (!state.profile.sender) save({profile:{...state.profile,sender:gmail.email}});
      updateGmailUI();
      if (page==="landing") route("profile");
      notify(senderMatches(gmail.email) ? "Gmail connected for this session." : "Connected account differs from your application email. Sending is blocked until they match.");
    } catch (error) {
      if (form) form.querySelector(".form-error").textContent = error.message;
      else notify(error.message);
    } finally { button.disabled = false; }
    return;
  }
  const popup = window.open("about:blank", "_blank", "popup,width=520,height=720");
  if (popup) {
    popup.sessionStorage.setItem("shortlist-gmail-popup", "1");
    popup.opener = null;
  }
  const error = form?.querySelector(".form-error");
  button.disabled = true;
  if (error) error.textContent = "";
  try {
    const returnTo = page === "outreach" ? "outreach" : "overview";
    const { url } = await postJSON("gmail/start", { ...(form ? formValues(form) : {}), returnTo });
    if (popup && !popup.closed) popup.location.replace(url);
    else location.assign(url);
  } catch (failure) {
    popup?.close();
    if (error) error.textContent = failure.message;
    else notify(failure.message);
  } finally {
    button.disabled = false;
  }
}

async function prepareBatch(form) {
  if (batchWorking) return;
  const data = new FormData(form);
  const limit = Number(data.get("limit"));
  batchProvider = data.get("provider");
  const queue = data.getAll("jobs").map(id => state.jobs.find(job => job.id === id))
    .filter(job => job?.email && job.description && !state.drafts[job.id]);
  if (!queue.length || queue.length > limit) {
    notify("Select at least one opportunity and stay within the draft limit.");
    return;
  }
  batchWorking = true;
  let completed = 0;
  batchStatus = `Preparing ${queue.length} drafts…`;
  render();
  try {
    for (const job of queue) {
      const draft = await requestDraft(batchProvider, job);
      if (!state.jobs.some(item => item.id === job.id) || state.drafts[job.id]) continue;
      if (!save({ drafts: { ...state.drafts, [job.id]: { ...draft, email: job.email } } })) throw new Error("Couldn’t save the draft.");
      prepareJobs.delete(job.id);
      sendJobs.delete(job.id);
      completed++;
      const status = document.querySelector("#batch-status");
      if (status) status.textContent = `Prepared ${completed} of ${queue.length} drafts…`;
    }
    batchStatus = `${completed} ${completed === 1 ? "draft" : "drafts"} ready to review.`;
  } catch (error) {
    batchStatus = `${completed} saved. ${error.message}`;
  } finally {
    batchWorking = false;
    if (page === "outreach") render();
  }
}

function reviewBatch(form) {
  const limit = form ? Number(new FormData(form).get("limit")) : sendLimit;
  const jobs = state.jobs.filter(job => sendJobs.has(job.id) && state.drafts[job.id]?.email &&
    !["Sent", "Replied"].includes(job.outreach) && !["sent", "unconfirmed"].includes(job.mailStatus));
  if (!jobs.length || jobs.length > limit) {
    notify("Select at least one email and stay within the send limit.");
    return;
  }
  if (new Set(jobs.map(job => state.drafts[job.id].email.toLowerCase())).size !== jobs.length) {
    notify("Select only one message per recruiter email in this batch.");
    return;
  }
  if (jobs.some(job=>draftIssue(job,state.drafts[job.id]))) {
    notify("Check recipients, placeholders and résumé choices before sending.");
    return;
  }
  if (gmail.connected && !senderMatches(gmail.email)) return notify("Connect the application email saved in My profile or update it first.");
  if (jobs.some(job=>{
    const id=state.drafts[job.id].resumeId;
    if (!id) return false;
    const option=resumeOptions(state,job).find(o=>o.id===id);
    return !option || gmail.connected && (job.review?.sender
      ? job.review.sender.toLowerCase()!==gmail.email.toLowerCase()
      : option.senders.length && !option.senders.includes(gmail.email.toLowerCase()));
  }))
    return notify("Check the selected résumé and connect the original sender account.");
  sendLimit = limit;
  reviewSnapshot = {items: jobs.map(j=>({...state.drafts[j.id],id:j.id})), attachment:state.attachment, resumes:state.resumes, connectionId:gmail.connectionId};
  showDialog(`Review ${jobs.length} ${jobs.length === 1 ? "email" : "emails"}`, `<form class="form-stack" id="send-batch-form" data-connection="${h(gmail.connectionId)}">
    <p class="subtle">${gmail.connected ? `From: ${h(gmail.email)}. ` : ""}Send limit: ${sendLimit}. Review each attachment below.</p>
    ${jobs.map(job => {
      const draft = state.drafts[job.id];
      return `<div class="role-suggestion"><input type="hidden" name="jobs" value="${h(job.id)}">
        <h3>${h(draft.subject)}</h3><p class="subtle">To: ${h(draft.email)}</p>
        <p><strong>${h(job.company)}</strong> · ${h(attachmentFor(state,job,draft)?.name || "No résumé attached")}</p>
        ${job.review ? `<p class="subtle">${h(job.description)}</p>` : ""}
        ${contactNote(job,draft)}
        ${safeURL(job.url) ? external("Check posting",safeURL(job.url)) : ""}
        <p class="detail-text">${h(draft.body)}</p></div>`;
    }).join("")}
    <p class="subtle">${gmail.connected ? "Check the recipients and messages before approving the batch." : "Connect Gmail from the Outreach page to send this batch."}</p>
    <button class="button primary" type="submit"${gmail.connected ? "" : " disabled"}>${icon("mail")} Send ${jobs.length} via Gmail</button>
    <p class="form-error" role="alert"></p>
  </form>`);
}

async function sendBatch(form) {
  if (batchWorking || !gmail.connected) return;
  if (staleWorkspace) return notify("Reload to review changes from the other tab.");
  const ids = new FormData(form).getAll("jobs");
  const queue = ids.map(id => ({ ...state.drafts[id], id }));
  if (!reviewSnapshot || reviewSnapshot.connectionId!==gmail.connectionId || !senderMatches(gmail.email) ||
      reviewSnapshot.resumes!==state.resumes || reviewSnapshot.attachment!==state.attachment || JSON.stringify(queue)!==JSON.stringify(reviewSnapshot.items)) {
    form.querySelector(".form-error").textContent = "Account, attachment or drafts changed. Review your selection again.";
    return;
  }
  const error = form.querySelector(".form-error");
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  batchWorking = true;
  batchStatus = "Sending the approved batch…";
  try {
    const resumes=Object.fromEntries(queue.filter(item=>item.resumeId).map(item=>[item.resumeId,state.resumes[item.resumeId]]));
    const attachment=queue.some(item=>!item.resumeId) ? state.attachment : null;
    const { results } = await postJSON("gmail/send", { items: queue, limit: sendLimit, attachment, resumes, connectionId: form.dataset.connection });
    applyMailResults(results);
    const sent = results.filter(item => item.status === "sent").length;
    const problem = results.find(item => item.status !== "sent");
    batchStatus = `Gmail confirmed ${sent} of ${queue.length} sent.${problem ? ` ${problem.detail}` : ""}`;
    if (dialog.open && form.isConnected) dialog.close();
    notify(batchStatus);
  } catch (failure) {
    error.textContent = failure.message;
    batchStatus = failure.message;
  } finally {
    batchWorking = false;
    button.disabled = false;
    await refreshGmail();
    const status = document.querySelector("#batch-status");
    if (status) status.textContent = batchStatus;
  }
}

function exportDraft(channel) {
  const form = document.querySelector("#draft-form");
  const to = form.elements.email;
  to.required = true;
  const valid = form.reportValidity();
  to.required = false;
  if (!valid) return;
  const draft = formValues(form);
  if (draft.holdContact) return notify("Verify the recipient and clear the hold first.");
  if (channel === "gmail") {
    window.open(`https://mail.google.com/mail/?${new URLSearchParams({
      ...(state.profile.sender ? {authuser:state.profile.sender} : {}), view: "cm", fs: "1", to: draft.email, su: draft.subject, body: draft.body,
    })}`, "_blank", "noopener,noreferrer");
    return;
  }
  const job=state.jobs.find(item=>item.id===form.dataset.id);
  if (draftIssue(job,draft)) return notify(draftIssue(job,draft));
  const message = makeMessage(draft, attachmentFor(state,job,draft));
  const url = URL.createObjectURL(new Blob([message], { type: "message/rfc822" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "shortlist-outreach.eml";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

window.addEventListener("hashchange", () => {
  page = pageFromHash();
  if (dialog.open) dialog.close();
  render();
  if (page === "overview" || (page === "discover" && !searchSnapshot)) loadRecentListings();
  window.scrollTo(0, 0);
  if (page === "outreach") refreshGmail();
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
  if (["discover", "tracker", "outreach", "profile"].includes(name)) {
    if (page===name && dialog.open) dialog.close();
    route(name);
  }
  if (name === "close") dialog.close();
  if (name === "calendar" && job) reminder(job);
  if (name === "pipeline-export") {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([pipelineFile(state.jobs)],{type:"application/json"}));
    link.download = "shortlist-applications.json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),5000);
  }
  if (name==="review-import") document.getElementById("review-input").click();
  if (name==="review-pdf" && job) {
    if (button.form?.elements.resumeId && !button.form.elements.resumeId.reportValidity()) return;
    const file=attachmentFor(state,job,button.form ? formValues(button.form) : state.drafts[job.id]);
    if (!file) return notify("Choose a résumé first.");
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([Uint8Array.from(atob(file.data),c=>c.charCodeAt(0))],{type:/\.pdf$/i.test(file.name)?"application/pdf":"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}));
    link.download=file.name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),5000);
  }
  if (name === "pipeline-import") document.getElementById("pipeline-input").click();
  if (name === "alerts") toggleWatch();
  if (name === "cloud") cloud();
  if (["queue-direct","queue-top","queue-clear"].includes(name)) {
    let selected=0;
    for (const field of dialog.querySelectorAll('input[name="roles"]')) {
      const row=queueRows[Number(field.value)];
      field.checked=!row.job.checkRegion && (name==="queue-direct" ? selected<25 && emailApplication(row.job,row.draft) : name==="queue-top" && selected<5);
      if (field.checked) selected++;
    }
    dialog.querySelector(".form-error").textContent=selected ? "" : name==="queue-direct" ? "No explicit email applications found. Check the employer links." : "";
  }
  if (name === "match-resume") matchSetup();
  if (name === "review-matches") openMatches();
  if (name === "draft-saved") openMatches(true);
  if (name==="more-directories" && moreDirectories) {
    const form=document.getElementById("outreach-builder");
    if (form.reportValidity()) void buildOutreach(form,moreDirectories);
  }
  if (name === "select-direct") {
    const seen=new Set();
    sendJobs.clear();
    const limit=Number(document.querySelector("#review-batch-form [name=limit]").value);
    for (const checkbox of document.querySelectorAll("[data-send]")) {
      const id=checkbox.dataset.send, row=state.jobs.find(j=>j.id===id), draft=state.drafts[id];
      const address=draft.email.trim().toLowerCase();
      checkbox.checked=!checkbox.closest("[hidden]") && !row.checkRegion && sendJobs.size<Math.min(limit,25) && emailApplication(row,draft) && !seen.has(address);
      if (checkbox.checked) {sendJobs.add(id);seen.add(address);}
    }
    notify(sendJobs.size ? "Selected "+sendJobs.size+" email applications. Review them before sending." : "No unsent email applications found.");
  }
  if (name === "add") jobForm();
  if (name === "tab") {
    tab = id;
    const panel = document.querySelector("#overview-opportunities");
    panel.innerHTML = overviewPanel();
    [...panel.querySelectorAll("[data-action=tab]")].find(item => item.dataset.id === id)?.focus();
  }
  if (name === "go-to-feed") {
    discoveryFeedTab = overviewFeed() === previewSnapshot ? "preview" : "search";
    route("discover");
  }
  if (name === "discovery-feed") {
    discoveryFeedTab = id;
    refreshSearchViews();
    document.querySelector(`#discovery-results [aria-pressed="true"]`)?.focus();
  }
  if (name === "job" && job) showJob(job);
  if (name === "edit" && job) jobForm(job);
  if (name === "draft" && job) showDraft(job);
  if (name === "remove" && job) confirmRemove([id], "This removes the listing and its saved draft.");
  if (name === "confirm-remove") removeJobs(id.split(","));
  if (name === "import" && liveJobs[id]) jobForm(liveJobs[id]);
  if (name === "review-discovery" || name === "review-overview") {
    const feed = name === "review-overview" ? overviewFeed() : discoverFeed();
    const listing = feed?.result.jobs.find(item => item.url === id);
    const saved = state.jobs.find(item => item.url === id);
    if (saved) showJob(saved);
    else if (listing) jobForm(listing);
  }
  if (name === "extract") {
    document.querySelector("#contact-matches").innerHTML = contactOptions(button.form.elements.description.value);
  }
  if (name === "use-email") button.form.elements.email.value = id;
  if (name === "generate") generateDraft(button);
  if (name === "toggle-search-role") {
    const input = button.form.elements.keywords;
    const roles = searchRoles(input.value);
    const remaining = roles.filter(role => role.toLowerCase() !== id.toLowerCase());
    if (remaining.length === roles.length) {
      if (roles.length >= maxSearchRoles) {
        notify(`Choose up to ${maxSearchRoles} roles per search.`);
        return;
      }
      remaining.push(id);
    }
    input.value = remaining.join(", ");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  if (name === "save-custom-roles") {
    const criteria = searchPreferences(button.form);
    const roles = searchRoles(criteria.keywords);
    if (!roles.length || roles.length > maxSearchRoles) {
      notify(`Enter 1–${maxSearchRoles} roles to save.`);
      return;
    }
    const customRoles = searchRoles([...criteria.customRoles, ...roles].join(","));
    if (customRoles.length > 24) {
      notify("You can save up to 24 custom roles. Remove one to add more.");
      return;
    }
    saveSearchPreferences({ ...criteria, customRoles });
    document.querySelector("#discovery-roles").innerHTML = discoveryRoleFilters();
    notify("Roles saved for future searches.");
  }
  if (name === "remove-custom-role") {
    const form = button.form;
    const criteria = searchPreferences(form);
    saveSearchPreferences({ ...criteria, customRoles: criteria.customRoles.filter(role => role.toLowerCase() !== id.toLowerCase()) });
    document.querySelector("#discovery-roles").innerHTML = discoveryRoleFilters();
    form.elements.keywords.focus();
  }
  if (name === "roles-search" && !discoveryRequest) {
    const roles = roleSuggestions().roles.map(role => role.title).filter(role => selectedResumeRoles.has(role));
    if (!roles.length) {
      notify("Select at least one role to search.");
      return;
    }
    saveSearchPreferences({ ...discovery, keywords: roles.join(", "), place: state.profile.location.split(",")[0].trim() || discovery.place });
    route("discover");
    runDiscovery();
  }
  if (name === "open-workspace") route("overview");
  if (name === "probe-gmail" && hosted) {
    button.disabled=true;
    button.textContent="Checking Gmail…";
    online.checkGmailNetwork().then(()=>{button.textContent="Gmail API reachable · no email sent";})
      .catch(()=>{button.textContent="Gmail API unreachable · retry check";})
      .finally(()=>{button.disabled=false;});
  }
  if (name === "custom-client") gmailSetup();
  if (name === "test-mail" && hosted && gmail.connected) {
    showDialog("Test Gmail delivery", `<p>From and to <strong>${h(gmail.email)}</strong> · No attachments</p>
      <h3>Shortlist delivery test</h3><p>This is a delivery test from Shortlist. No action is needed.</p>
      <button class="button primary" data-action="confirm-test" data-id="${h(gmail.connectionId)}">Send one test to myself</button>`);
  }
  if (name === "confirm-test" && hosted && !batchWorking && !button.disabled && id===gmail.connectionId) {
    button.disabled=true;
    const item={id:"delivery-test-"+id, email:gmail.email, subject:"Shortlist delivery test",
      body:"This is a delivery test from Shortlist. No action is needed."};
    postJSON("gmail/send",{items:[item],limit:1,connectionId:id}).then(({results})=>{
      button.textContent=results[0]?.status==="sent" ? "Gmail accepted the test. Check your inbox." :
        results[0]?.status==="failed" ? "Gmail declined the test. Reconnect and check permissions." : "Delivery uncertain. Check Sent.";
    }).catch(error=>{button.textContent=error.message;}).finally(refreshGmail);
  }
  if (name === "sign-in-google") {
    if (gmail.configured) connectGmail(button);
    else gmailSetup();
  }
  if (name === "disconnect-gmail") {
    postJSON("gmail/disconnect", {}).then(status => {
      gmail = status;
      updateGmailUI();
      mailChannel?.postMessage({ status: "signed-out" });
      notify("Signed out of Google on this workspace.");
    }).catch(error => notify(error.message));
  }
  if (name === "clear-keys") {
    updateKeys({ clear: true });
  }
  if (name === "download" || name === "gmail") exportDraft(name);
});

document.addEventListener("input", event => {
  if (["draft-filter","draft-search"].includes(event.target.id)) {
    const filter=document.getElementById("draft-filter").value;
    const query=document.getElementById("draft-search").value.trim().toLowerCase();
    for (const row of document.querySelectorAll("[data-draft-row]")) {
      const job=state.jobs.find(j=>j.id===row.dataset.draftRow);
      const draft=state.drafts[job.id];
      row.hidden=![job.company,job.title,draft?.subject,draft?.email].join(" ").toLowerCase().includes(query) ||
        !(filter==="All drafts" || filter===(job.review?.track || resumeTrack(job.title)) || filter===job.review?.channel ||
          filter==="Sent" && job.outreach==="Sent" || filter==="Needs details" && draft && draftIssue(job,draft));
      if (row.hidden && sendJobs.delete(job.id) && row.querySelector("[data-send]")) row.querySelector("[data-send]").checked=false;
    }
  }
  if (event.target.form?.id === "discovery-form") saveSearchPreferences(searchPreferences(event.target.form));
  if (event.target.name === "keywords" && event.target.form?.id === "discovery-form") {
    const roles = new Set(searchRoles(event.target.value).map(role => role.toLowerCase()));
    event.target.form.querySelectorAll("[data-action=toggle-search-role]").forEach(button => {
      button.setAttribute("aria-pressed", String(roles.has(button.dataset.id.toLowerCase())));
    });
  }
  if (event.target.id === "search-jobs") {
    search = event.target.value;
    document.querySelector("#tracker-rows").innerHTML = trackerRows();
  }
});

document.addEventListener("change", event => {
  const input = event.target;
  if (input.dataset.resumeRole) {
    if (input.checked) selectedResumeRoles.add(input.dataset.resumeRole);
    else selectedResumeRoles.delete(input.dataset.resumeRole);
  }
  if (input.name === "resume" && input.form?.id === "profile-form" && input.files.length) input.form.requestSubmit();
  if (input.name === "jobs" && input.form?.id === "prepare-form") {
    if (input.checked) prepareJobs.add(input.value);
    else prepareJobs.delete(input.value);
  }
  if (input.dataset.send) {
    if (input.checked) sendJobs.add(input.dataset.send);
    else sendJobs.delete(input.dataset.send);
  }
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
  if (form.classList.contains("refine-results")) {
    filters=event.submitter?.value==="reset" ? {} : formValues(form);
    try { localStorage.setItem("shortlist-results-v1",JSON.stringify(filters)); }
    catch { notify("Preferences apply to this tab only."); }
    const inQueue=dialog.contains(form);
    refreshSearchViews();
    if (inQueue) openMatches();
    return;
  }
  if (form.id==="outreach-builder") await buildOutreach(form);
  if (form.id === "match-setup") await searchFromResume(form);
  if (form.id === "match-queue") saveApplications(form);
  if (form.id === "discovery-form") await runDiscovery(form);
  if (form.id === "board-form") await loadBoard(form);
  if (form.id === "resume-analysis-form") await refineRoles(form);
  if (form.id === "gmail-form") await connectGmail(form.querySelector("button[type=submit]"), form);
  if (form.id === "prepare-form") await prepareBatch(form);
  if (form.id === "review-batch-form") reviewBatch(form);
  if (form.id === "send-batch-form") await sendBatch(form);
  if (form.id === "keys-form") {
    await updateKeys(formValues(form));
  }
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
  if (form.id === "draft-form") {
    if (save({ drafts: { ...state.drafts, [form.dataset.id]: formValues(form) } })) {
      dialog.close();
      const review=event.submitter?.value==="review";
      if (review) sendJobs.clear();
      sendJobs.delete(form.dataset.id);
      const savedDraft=state.drafts[form.dataset.id];
      const issue=draftIssue(state.jobs.find(j=>j.id===form.dataset.id),savedDraft);
      if (review && !issue) sendJobs.add(form.dataset.id);
      render();
      notify(issue || "Outreach draft saved.");
      if (review && !issue) reviewBatch(null);
    }
  }
});

let watching = null, syncClient = null, queueRows = [], reviewSnapshot = null;
if (connectedOnReturn) {
  gmail=connectedOnReturn;
  if (!state.profile.sender) save({profile:{...state.profile,sender:gmail.email}});
  notify(senderMatches(gmail.email) ? "Gmail connected for this tab." : "Sender mismatch. Check My profile before sending.");
}
if (authError) notice.textContent=authError;
render();
const initialSearchRestore = restoreSearches();
if (page === "overview" || page === "discover") loadRecentListings();
resultsChannel?.addEventListener("message", restoreSearches);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) restoreSearches();
});
postJSON("keys/status", {}).then(status => {
  credentials = status;
  if (status.gemini.configured && !status.groq.configured) batchProvider = "gemini";
  displayKeyStatus();
}).catch(error => {
  if (page === "profile") notify(error.message);
});
const gmailCallback = new URLSearchParams(location.search).get("gmail");
if (gmailCallback) {
  history.replaceState(null, "", `${location.pathname}${location.hash}`);
  mailChannel?.postMessage({ status: gmailCallback, page });
  if (sessionStorage.getItem("shortlist-gmail-popup")) {
    sessionStorage.removeItem("shortlist-gmail-popup");
    window.close();
  } else notify(gmailCallback === "connected" ? "Gmail connected." : "Gmail was not connected. Check your OAuth settings.");
}
mailChannel?.addEventListener("message", ({ data }) => {
  if (data?.status === "connected") {
    if (dialog.querySelector("#gmail-form")) dialog.close();
    if (page === "landing" && data.page === "overview") route("overview");
    notify("Signed in with Google. Gmail is connected.");
  }
  if (data?.status === "failed") notify("Gmail was not connected. Check your OAuth settings.");
  refreshGmail();
});
refreshGmail();

function weekly(offset) {
  const end = Date.now() - offset*604800000;
  return state.jobs.filter(j=>j.added<=end && j.added>end-604800000).length;
}
function reminder(job) {
  const date = document.getElementById("follow-date").value.replaceAll("-","");
  if (!/^\d{8}$/.test(date)) return notify("Choose a follow-up date.");
  const summary = (job.title+" at "+job.company).replace(/[\r\n]/g," ").replace(/[\\,;]/g,"\\$&");
  const stamp = new Date().toISOString().replace(/[-:]/g,"").split(".")[0]+"Z";
  const lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Shortlist//EN","BEGIN:VEVENT","UID:"+crypto.randomUUID()+"@shortlist","DTSTAMP:"+stamp,"DTSTART;VALUE=DATE:"+date,"SUMMARY:Follow up on "+summary,"END:VEVENT","END:VCALENDAR",""];
  const link = document.createElement("a");
  link.href=URL.createObjectURL(new Blob([lines.join("\r\n")],{type:"text/calendar"}));
  link.download="follow-up.ics";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),5000);
}
async function toggleWatch() {
  if (watching) {
    clearInterval(watching);
    watching=null;
  } else {
    if (!searchSnapshot) return notify("Run a search first.");
    if (!("Notification" in window) || await Notification.requestPermission()!=="granted") return notify("Browser notifications are unavailable.");
    watching=setInterval(()=>{if (!discoveryRequest) runDiscovery();},3600000);
    notify("Hourly checks use your latest saved filters until you close or reload this tab.");
  }
  render();
}
async function backup(data) {
  const res=await fetch("/api/sync",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  const body=await res.json();
  if (!res.ok) throw Error(body.error);
  return body;
}
if (hosted && document.documentElement.hasAttribute("data-sync")) backup({}).then(({clientId})=>{
  syncClient=clientId;
  if (clientId && page==="tracker" && !dialog.open) render();
}).catch(()=>{});
function cloud() {
  showDialog("Google backup",'<p>Sync role titles, companies and stages only. Restoring adds missing roles without replacing local records.</p><div id="identity">Loading Google…</div>');
  online.loadGoogle();
  const mount = document.getElementById("identity");
  const init=()=>{
    if (!mount.isConnected) return;
    mount.replaceChildren();
    window.google.accounts.id.initialize({client_id:syncClient,callback:async({credential})=>{
      try {
        const {jobs,version}=await backup({credential});
        if (!mount.isConnected || !dialog.open) return;
        mount.textContent=jobs.length+" roles in backup. ";
        const push=document.createElement("button"), pull=document.createElement("button");
        push.textContent="Replace cloud copy";
        pull.textContent="Import missing roles";
        push.onclick=async()=>{
          if (!confirm("Replace the cloud copy with "+state.jobs.length+" local roles?")) return;
          try {
            await backup({credential,version,jobs:state.jobs.map(({title,company,stage})=>({title,company,stage}))});
            dialog.close();notify("Backup saved.");
          } catch(e){notify(e.message);}
        };
        pull.onclick=()=>{
          const additions=jobs.filter(j=>!state.jobs.some(k=>k.title===j.title&&k.company===j.company)).map(j=>({...j,id:crypto.randomUUID(),source:"Other",description:"",url:"",location:""}));
          if (save({jobs:[...state.jobs,...additions]})){dialog.close();render();notify(additions.length+" roles imported.");}
        };
        mount.append(push,pull);
      } catch(e){notify(e.message);}
    }});
    window.google.accounts.id.renderButton(mount,{theme:"outline"});
  };
  if (window.google?.accounts?.id) init();
  else document.getElementById("google-oauth").addEventListener("load",init,{once:true});
}
if (location.hash.startsWith("#clip?")) {
  const params=new URLSearchParams(location.hash.slice(6));
  history.replaceState(null,"","#tracker");
  page="tracker";render();
  jobForm({description:(params.get("description")||"").slice(0,4000),title:(params.get("title")||"").slice(0,160),url:safeURL(params.get("url")||"")});
}

document.addEventListener("change",async event=>{
  const input = event.target;
  if (input.id !== "pipeline-input" || !input.files.length) return;
  const file = input.files[0];
  input.value = "";
  if (file.size > 5*1024*1024) return notify("Choose a summary under 5 MB.");
  try {
    const additions = readPipeline(await file.text(),state.jobs);
    if (!additions.length) return notify("No new roles to import.");
    if (save({jobs:[...state.jobs,...additions]})) {
      render();
      notify(`Imported ${additions.length} ${additions.length===1?"role":"roles"}.`);
    }
  } catch { notify("Choose a valid Shortlist summary. No roles were imported."); }
});

function senderMatches(email) {
  return !state.profile.sender || state.profile.sender.toLowerCase() === email?.trim().toLowerCase();
}

function contactNote(job,draft) {
  const sourceURL=safeURL(draft.contactSource || "");
  const evidence=sourceURL ? external("Contact source",sourceURL) : "";
  if (job.review) {
    const {channel,recipient,priority}=job.review;
    const issue=draftIssue(job,draft);
    const status=channel==="Portal + email" ? "Portal submission also required" :
      emailApplication(job,draft) ? "Email application · Applied after Gmail confirms" :
      recipient && recipient!==draft.email?.toLowerCase() ? "Recipient changed · outreach only" : "Outreach only";
    return `${evidence}<small class="match-note">${job.review.evidence ? h(job.review.evidence)+"<br>" : ""}${h([issue || (priority==="Hold" ? "Check details" : priority),status,attachmentFor(state,job,draft)?.name].filter(Boolean).join(" · "))}</small>`;
  }
  const source=contactFor(job);
  const matched=source && source.email===draft.email?.toLowerCase();
  const label=matched ? (source.direct ? "Email application · tracked as Applied after Gmail confirms sending" : source.kind+" · outreach only")
    : draft.email ? "Manually entered address · verify before sending" : "Apply on the employer site or add a published address";
  return `${evidence}<small class="match-note">${job.checkRegion?"Verify regional eligibility first. ":""}${h([draftIssue(job,draft),label,attachmentFor(state,job,draft)?.name].filter(Boolean).join(" · "))}${matched ? `<br>Posting excerpt · ${h(source.evidence)}` : ""}</small>`;
}

const resumeSources=["HireDoor","FirstHire","Himalayas","Remote OK","Jobicy","Remotive","Ashby","Lever","Carrerlift","HN · Who is hiring?","LinkedIn","Internshala","Unstop","MyInternships.in","AICTE Internship Portal","Company career sites"];
function matchSetup() {
  if (discoveryRequest) return notify("A search is already in progress.");
  const roles=suggestedRoles(state.profile);
  showDialog("Match my résumé",`<form class="form-stack" id="match-setup">
    <p class="subtle">Review the search terms suggested from your saved résumé. Only these terms and search filters go to public job sources. No AI key needed.</p>
    <label class="field">Roles or skills (up to ${maxSearchRoles})<textarea name="keywords" rows="3" required maxlength="800" placeholder="Full Stack Developer, Machine Learning">${h(roles.join(", "))}</textarea></label>
    ${!roles.length ? action("Add résumé or skills","profile","user") : ""}
    <div class="form-grid">
      <label class="field">Location<input name="place" maxlength="80" value="${h(state.profile.location?.split(",")[0] || discovery.place || "India")}"></label>
      <label class="field">Opportunity type<select name="type">${options(roleTypes, discovery.type)}</select></label>
      <label class="field">Work mode<select name="mode">${options(workModes,discovery.mode)}</select></label>
      <label class="field">Posted within<select name="days">${[31,7,1].map(n=>`<option value="${n}"${discovery.resumeSearch && discovery.days===n?" selected":""}>${n} days</option>`).join("")}</select></label>
    </div>
    <label class="checkbox-label"><input type="checkbox" name="includeRemote"${discovery.includeRemote===false?"":" checked"}> Include remote HN posts outside my region for manual eligibility checks</label>
    <label class="checkbox-label"><input type="checkbox" name="junior"${discovery.junior===false?"":" checked"}> Prioritize early careers and hide senior titles</label>
    <p class="subtle">Search up to 100 live results across available public feeds. Includes undated listings. Check eligibility and deadlines before applying.</p>
    <button class="button primary" type="submit">Find matches & prepare drafts</button>
    <p role="alert" class="form-error"></p>
  </form>`);
}

async function searchFromResume(form) {
  if (discoveryRequest) return notify("Wait for your current search to finish.");
  const values=formValues(form);
  const roles=searchRoles(values.keywords);
  if (!roles.length || roles.length>maxSearchRoles) {
    form.querySelector(".form-error").textContent=`Choose 1 to ${maxSearchRoles} roles.`;
    return;
  }
  const criteria={...discovery, keywords:roles.join(", "), type:values.type, place:values.place || "India",
    mode:values.mode, days:Number(values.days), junior:!!values.junior, publicOnly:true,
    resumeSearch:true, includeRemote:!!values.includeRemote, includeRelated:false, includeUndated:true,
    sources:resumeSources.filter(source=>discovery.sources.includes(source))};
  if (!criteria.sources.length) criteria.sources=resumeSources;
  saveSearchPreferences(criteria);
  dialog.close();
  route("discover");
  if (page==="discover") render();
  const snapshot=await runDiscovery();
  if (snapshot?.result.jobs.length && page==="discover" && !dialog.open) openMatches();
}

function openMatches(savedOnly=false) {
  if (!savedOnly && !searchSnapshot) return notify("Run a search first.");
  const profile=activeProfile();
  profile.skills=[...new Set([...(profile.skills||"").split(","),...identifyRoles(profile.resumeText||"").skills])].join(", ");
  const criteria=searchSnapshot?.criteria || {};
  const candidates=savedOnly ? state.jobs.filter(job=>job.stage==="Saved" && !state.drafts[job.id] &&
    !["Sent","Replied"].includes(job.outreach) && !["sent","unconfirmed"].includes(job.mailStatus))
    .map(job=>({job,contact:contactFor(job),fit:analyze(job,profile)}))
    : rankMatches(searchSnapshot.result.jobs,{...profile,roles:criteria.keywords||profile.roles},state.jobs,criteria.junior);
  const rows=savedOnly ? candidates : refine(candidates,filters);
  queueRows=rows.map(row=>{
    const resumeId=recommendedResume(state,row.job);
    return {...row, draft:{
      ...applicationDraft(row.job,profile,attachmentFor(state,row.job,{resumeId}),row.contact),
      ...(resumeId ? {resumeId} : {})
    }};
  });
  const ready=queueRows.filter(r=>r.draft.email).length;
  showDialog(savedOnly ? "Prepare saved roles" : "Your résumé matches",`${savedOnly?"":refinementPanel()}<form id="match-queue" class="form-stack">
    <p><strong>${rows.length} new roles</strong> · ${ready} with an email · ${rows.length-ready} requiring a contact or form</p>
    <p class="subtle">Check eligibility, deadlines, special subject lines and requested attachments against the original posting. Published addresses are unverified.</p>
    <p class="subtle">For company forms, use the <a href="https://github.com/Kidrah-kun/Shortlist/releases/latest" target="_blank" rel="noopener noreferrer">Chrome extension</a> to fill your contact details.</p>
    <p class="subtle">Choose up to 25. This step only saves drafts.</p>
    ${!rows.length ? '<p>No new matching openings. Try broader terms, include senior titles or check Applications for saved roles.</p>' : `
    <div class="actions">
      ${action("Email applications only","queue-direct","mail")}
      ${action("Top five","queue-top","target")}
      ${action("Clear","queue-clear","")}
    </div>
    <div class="queue-list">${queueRows.map(({job,contact,fit,draft},index)=>`
      <article class="queue-item">
        <label class="batch-item"><input name="roles" type="checkbox" value="${index}" ${(savedOnly ? prepareJobs.has(job.id) : index<5 && !job.checkRegion) ? "checked" : ""}>
          <span><strong>${h(job.title)}</strong><small class="muted">${h([job.company,job.location,job.source].filter(Boolean).join(" · "))}</small></span>
        </label>
        <p class="subtle">${h(fit.matched.length ? "Fit "+fit.score+"/100 · "+fit.matched.slice(0,6).join(", ") : "Title match · check requirements")} · ${h(payLabel(job.pay)||"Pay unlisted")} · ${job.postedAt ? h(dateLabel(job.postedAt)) : "Date unverified"}</p>
        <p class="queue-address">${h(draft.email || "Employer form or manual contact")}</p>
        ${contactNote(job,draft)}
        <details><summary>Preview draft</summary><h3>${h(draft.subject)}</h3><p class="detail-text">${h(draft.body)}</p></details>
        ${safeURL(job.url) ? external("View posting",safeURL(job.url)) : ""}
      </article>`).join("")}</div>
    <button type="submit" class="button primary">Save selected & review in Outreach</button>`}
    <p class="form-error" role="alert"></p>
  </form>`);
}

function saveApplications(form) {
  const selection=new FormData(form).getAll("roles").map(index=>queueRows[Number(index)]);
  if (!selection.length || selection.length>25 || selection.some(row=>!row))
    return form.querySelector(".form-error").textContent="Select between 1 and 25 roles.";
  const additions=[], drafts={...state.drafts};
  const existing=new Set(state.jobs.map(j=>j.url).filter(Boolean));
  for (const {job,draft} of selection) {
    const saved=state.jobs.find(item=>item===job);
    if (saved && drafts[saved.id]) continue;
    if (!saved && existing.has(job.url)) continue;
    const id=saved?.id || crypto.randomUUID();
    if (!saved) {
      additions.push({id,title:job.title,company:job.company,url:job.url,source:job.source,checkRegion:!!job.checkRegion,location:job.location||"",
        description:job.description||"",email:draft.email,contactName:"",postedAt:job.postedAt||"",mode:job.mode||"",
        pay:job.pay||null,stage:"Saved",added:Date.now(),outreach:"Not contacted"});
      existing.add(job.url);
    }
    drafts[id]=draft;
  }
  if (!save({jobs:[...additions,...state.jobs],drafts}))
    return form.querySelector(".form-error").textContent="Browser storage is full. Try fewer roles.";
  sendJobs.clear();
  for (const {job} of selection) prepareJobs.delete(job.id);
  queueRows=[];
  dialog.close();
  if (page==="outreach") render();
  else route("outreach");
  notify("Drafts saved. Check contacts and select emails for review.");
}

if (hosted) document.addEventListener("change",async event=>{
  const input=event.target;
  if (input.id!=="review-input" || !input.files?.length) return;
  const file=input.files[0];
  input.value="";
  await importPrivateReview(file);
});
async function importPrivateReview(file) {
  if (file.size>5000000) return notify("Choose a private review file under 5 MB.");
  try {
    const base=state;
    const imported=readReview(await file.text(),base);
    if (!imported.jobs.length) return notify("All these listings are already saved.");
    const drafts=imported.jobs.filter(j=>imported.drafts[j.id]);
    const holds=drafts.filter(j=>baseIssue(j,imported.drafts[j.id]));
    const tracks=[...new Set(imported.jobs.map(j=>j.review.track))];
    showDialog("Import private review",`<div class="form-stack">
      <p><strong>${imported.jobs.length} opportunities · ${drafts.length} drafts · ${holds.length} need details</strong></p>
      <p>Sender · ${h(imported.sender)}</p>
      ${tracks.map(track=>{
        const group=imported.jobs.filter(j=>j.review.track===track);
        const file=imported.resumes[group[0].review.resumeId];
        return `<div class="role-suggestion"><strong>${h(track)} · ${group.length} roles</strong>
          <p class="subtle">${group.filter(j=>imported.drafts[j.id]).length} drafts · ${h(file.name)}</p></div>`;
      }).join("")}
      <p class="subtle">Stored in this browser only. ${imported.skipped} duplicates skipped. Existing drafts, stages and profile are preserved. Nothing will be sent.</p>
      <button type="button" class="button primary" id="confirm-review-import">Import ${imported.jobs.length} opportunities</button>
    </div>`);
    dialog.querySelector("#confirm-review-import").onclick=()=>{
      if (base!==state) return notify("The workspace changed. Reopen the review file.");
      if (!save({jobs:[...imported.jobs,...base.jobs],drafts:imported.drafts,resumes:imported.resumes})) return;
      sendJobs.clear();
      dialog.close();
      search="";stageFilter="";
      render();
      notify("Imported "+imported.jobs.length+" opportunities and "+drafts.length+" drafts.");
    };
  } catch { notify("Review file could not be read. No changes made."); }
}
document.addEventListener("paste",event=>{
  if (!hosted || page!=="tracker" || dialog.open || event.target.closest("input,textarea,select")) return;
  const file=event.clipboardData?.files[0];
  if (file && file.name.endsWith(".json")) {
    event.preventDefault();
    importPrivateReview(file);
  }
});

function outreachBuilder() {
  const previous=state.outreachPrefs || {};
  const files=Object.values(state.resumes || {}).filter(file=>!file.profileCopy);
  return `<section class="card form-stack">
    <div><div class="eyebrow">FROM RÉSUMÉ TO INBOX</div><h2>Find hiring contacts</h2>
    <p class="subtle">Shortlist checks HireDoor, FirstHire and other public boards for recruiting addresses, matches a résumé and drafts emails for review.</p></div>
    ${!files.length && !state.attachment ? action("Upload a résumé","profile","user","primary") : `
    <form id="outreach-builder" class="form-stack">
      <p class="subtle">${files.length ? files.length+" saved résumés" : h(state.attachment.name)} · Previously drafted addresses are skipped.</p>
      <div class="form-grid">
        <label class="field">Target companies<input name="companies" maxlength="200" placeholder="Any company, or up to 5" value="${h(previous.companies)}"></label>
        <label class="field">Hiring contact<input name="people" maxlength="140" placeholder="First or full names, comma-separated" value="${h(previous.people)}"></label>
      </div>
      <details><summary>Roles, location and message preferences</summary>
        <div class="form-grid">
          <label class="field">Roles<input name="roles" maxlength="400" placeholder="Infer from résumé" value="${h(previous.roles)}"></label>
          <label class="field">Location<input name="place" maxlength="80" value="${h(previous.place||discovery.place||"India")}"></label>
          <label class="field">Opportunity<select name="type">${options(roleTypes,previous.type)}</select></label>
          <label class="field">Recipient<select name="contact">${options(["Any hiring contact","HR or recruiter","Direct application"],previous.contact)}</select></label>
          <label class="field">Goal<select name="purpose">${options(["Apply when invited","Ask for a referral"],previous.purpose)}</select></label>
          <label class="field">Graduation year<input name="graduation" inputmode="numeric" pattern="20[0-9]{2}" placeholder="Infer if marked expected" value="${h(previous.graduation)}"></label>
          <label class="field">Maximum matches<input type="number" name="limit" min="1" max="25" required value="${h(previous.limit||5)}"></label>
        </div>
        <label class="checkbox-label"><input type="checkbox" name="junior"${previous.junior===false?"":" checked"}> Prioritize early careers</label>
        <label class="checkbox-label"><input type="checkbox" name="remote"${previous.remote===false?"":" checked"}> Include remote postings that need a region check</label>
        <label class="checkbox-label"><input type="checkbox" name="includePortals"${previous.includePortals?" checked":""}> Also save matching roles without email to Applications</label>
      </details>
      <button class="button primary" type="submit">Find contacts & prepare emails</button>
      <small class="subtle">Last 31 days plus undated listings. Company and role searches go to public sources. Names and résumés are matched locally. No addresses are guessed.</small>
      <p class="form-error" role="status"></p>
    </form>`}
    <div id="outreach-fallback">${outreachFallback}</div>
  </section>`;
}

async function outreachProfiles() {
  const files={...state.resumes};
  const current=state.attachment;
  if (current && !Object.values(files).some(file=>file.data===current.data)) files[crypto.randomUUID()]={...current,profileCopy:true};
  const profiles=[];
  for (const [resumeId,file] of Object.entries(files)) {
    if (file.profileCopy && file.data!==current?.data) continue;
    const resumeText=file.data===current?.data && state.profile.resumeText || (await online.extract(
      new File([Uint8Array.from(atob(file.data),ch=>ch.charCodeAt(0))],file.name))).text;
    const skills=identifyRoles(resumeText).skills.join(", ");
    const name=state.profile.name || resumeName(resumeText);
    const sender=state.jobs.find(j=>j.review?.resumeId===resumeId)?.review.sender || state.profile.sender || gmail.email || findEmails(resumeText)[0];
    const track=state.jobs.find(j=>j.review?.resumeId===resumeId)?.review.track ||
      (/machine learning|applied ai/i.test(resumeText.slice(0,150)) ? "AI/ML" : file.name);
    if (name && sender && skills && (!gmail.connected || sender.toLowerCase()===gmail.email.toLowerCase())) profiles.push({resumeText,skills,name,sender,track,resumeId,location:state.profile.location});
  }
  if (!profiles.length) throw Error("Check your name and résumé in My profile and make sure the sender matches your connected Gmail account.");
  return {files,profiles};
}

async function buildOutreach(form,continuation=null) {
  const button=form.querySelector("button[type=submit]");
  const status=form.querySelector('[role="status"]');
  if (button.disabled || batchWorking) return;
  batchStatus="";
  outreachFallback="";
  document.querySelector("#batch-status").textContent="";
  document.querySelector("#outreach-fallback").replaceChildren();
  const prefs={...formValues(form),includePortals:form.elements.includePortals.checked,junior:form.elements.junior.checked,remote:form.elements.remote.checked};
  const base=state;
  button.disabled=true;
  status.textContent="Matching your résumé and looking for public hiring contacts…";
  try {
    const {files,profiles}=await outreachProfiles();
    const inferred=profiles.flatMap(p=>resumeTrack(p.track)==="AI/ML" || /machine learning/i.test(p.resumeText.slice(0,140))
      ? ["Machine Learning","AI Engineer","Artificial Intelligence","Data Science"]
      : resumeTrack(p.track)==="Full stack" || /full.stack/i.test(p.resumeText.slice(0,140)) ? ["Full Stack","Frontend","Backend","Software Engineer"] : suggestedRoles(p).slice(0,4));
    const roles=searchRoles(prefs.roles || inferred.join(",")).slice(0,maxSearchRoles);
    if (!roles.length || prefs.companies.split(",").length>5) throw Error("Enter role keywords and up to five companies.");
    for (const p of profiles) p.roles=roles.join(", ");
    status.textContent="Searching public job boards. Slow sources may return partial results…";
    const query={contactSearch:true,includePortals:prefs.includePortals,resumeSearch:true,publicOnly:true,keywords:roles.join(", "),
      companies:prefs.companies,place:prefs.place,type:prefs.type,days:31,includeRemote:prefs.remote,includeUndated:true};
    const signature=JSON.stringify([query,prefs]);
    const next=continuation?.signature===signature ? continuation : null;
    let sources=next?.sources || resumeSources, directoryPage=next?.page || 0;
    const result={jobs:[],coverage:[],scanned:0};
    const unavailable=new Set();
    let rows=[];
    // Search deeper only while there is room for more addressed matches.
    for (let pass=0; pass<3 && sources.length; pass++) {
      if (directoryPage) status.textContent="Checking more postings from "+sources.join(" and ")+" (page "+(directoryPage+1)+")…";
      let part;
      try { part=await postJSON("discover",{...query,sources,directoryPage}); }
      catch (error) {
        if (!pass) throw error;
        sources.forEach(name=>unavailable.add(name));
        result.partial=true;
        break;
      }
      if (!form.isConnected || base!==state || staleWorkspace) return notify("Workspace changed. Run outreach again.");
      result.jobs.push(...part.jobs);
      result.scanned+=part.scanned;
      result.partial ||= part.partial;
      result.coverage.push(...part.coverage);
      for (const name of part.unavailable || []) unavailable.add(name);
      rows=outreachMatches(result.jobs,profiles,base.jobs,base.drafts,prefs);
      sources=part.coverage.filter(c=>c.more && !/unavailable|429|403/i.test(c.status)).map(c=>c.name);
      directoryPage++;
      if (rows.filter(r=>r.contact).length>=Number(prefs.limit)) break;
    }
    moreDirectories=sources.length ? {sources,page:directoryPage,signature} : null;
    outreachFallback=boardFallback(result.coverage,{keywords:roles.join(","),place:prefs.place})+
      (moreDirectories ? action("Search more from "+sources.join(" and "),"more-directories","search") : "");
    document.querySelector("#outreach-fallback").innerHTML=outreachFallback;
    const coverage=result.partial ? "Partial results. "+(unavailable.size ? "Limited coverage from "+[...unavailable].join(", ")+". " : "Some sources timed out. ") : "";
    if (!rows.length) {
      status.textContent=coverage+"Checked "+result.scanned+" postings. No new matches on these pages.";
      return;
    }
    let portalsSaved=0;
    const drafts={...base.drafts}, updated=new Map(), additions=[], ready=[];
    for (const row of rows) {
      const {job,profile,contact}=row;
      const existing=base.jobs.find(j=>j.url===job.url);
      if (existing && (base.drafts[existing.id] || existing.review || existing.stage!=="Saved" ||
          ["Sent","Replied"].includes(existing.outreach) || ["unconfirmed","sent"].includes(existing.mailStatus))) continue;
      const id=existing?.id || crypto.randomUUID();
      if (!contact) {
        additions.push({...job,id,added:Date.now(),email:"",stage:"Saved",outreach:"Not contacted",
          review:{channel:"Portal",track:profile.track,resumeId:profile.resumeId,sender:profile.sender.toLowerCase(),recipient:"",priority:"Apply via posting"}});
        portalsSaved++;
        continue;
      }
      const {draft,channel}=outreachDraft(row,prefs);
      const unpaid=/\bunpaid\b/i.test(job.description);
      const manual=unpaid || job.checkRegion || job.source==="Carrerlift" || channel==="Portal + email";
      drafts[id]=draft;
      const item={...existing, ...job,id,added:existing?.added || Date.now(),email:contact.email,stage:"Saved",outreach:"Not contacted",
        review:{channel,track:profile.track,resumeId:profile.resumeId,sender:profile.sender.toLowerCase(),recipient:contact.email,
          priority:unpaid?"Unpaid":job.checkRegion?"Check region":manual?"Verify posting":"Review",evidence:contact.kind+" · "+contact.evidence}};
      if (existing) updated.set(id,item);
      else additions.push(item);
      if (!manual && !baseIssue(item,draft)) ready.push(id);
    }
    const count=updated.size+additions.length;
    if (!count) throw Error("These contacts are already in your workspace.");
    if (!save({jobs:[...additions,...base.jobs.map(j=>updated.get(j.id)||j)],drafts,resumes:files,outreachPrefs:prefs})) return;
    sendJobs.clear();
    sendLimit=Number(prefs.limit);
    batchStatus=coverage+"Checked "+result.scanned+" postings. Created "+(count-portalsSaved)+(count-portalsSaved===1?" draft. ":" drafts. ")+(portalsSaved?portalsSaved+" more saved in Applications. ":"")+ready.length+" ready for review. Nothing selected or sent.";
    render();
    document.querySelector("#draft-filter")?.scrollIntoView({block:"center"});
    notify(batchStatus);
  } catch (error) { status.textContent=error.message; }
  finally { button.disabled=false; }
}
