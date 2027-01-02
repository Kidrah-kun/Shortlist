export const portals = [
  ["HireDoor","hiredoor.in","/jobs",/^\/jobs\/[a-z0-9-]+-[a-f0-9]{6}$/],
  ["FirstHire","getfirsthire.com","/internships",/^\/jobs\/[a-z0-9-]+-[a-f0-9]{64}$/],
  ["HN · Who is hiring?", "news.ycombinator.com", "/submitted?id=whoishiring", /^\/item$/],
  ["LinkedIn", "linkedin.com", "/jobs", /\/jobs\/view\//],
  ["Internshala", "internshala.com", "/internships/", /\/(?:internship\/detail|job\/detail|fresher-job\/detail)\//],
  ["Unstop", "unstop.com", "/internships", /\/(?:internships|jobs)\/[^/]+-\d+\/?$/],
  ["MyInternships.in", "myinternships.in", "/", /\/(?:internships?|jobs?|opportunity|opening)\/[^/]+/],
  ["Prosple India", "in.prosple.com", "/internships-india", /\/graduate-employers\/[^/]+\/jobs-internships\/[^/]+/],
  ["Naukri", "naukri.com", "/", /\/job-listings-/],
  ["Indeed India", "in.indeed.com", "/", /\/(?:viewjob|rc\/clk|pagead\/clk)$/],
  ["AICTE Internship Portal", "internship.aicte-india.org", "/internships?sort=newest", /\/internships\/[\w-]+\/?$/i],
  ["Skill India Digital", "skillindiadigital.gov.in", "/opportunities", /\/job\/detail\/[\w-]+\/?$/i],
  ["National Career Service", "ncs.gov.in", "/", /\/job-detail|[?&](?:jobid|job_id)=/i],
  ["Apprenticeship India", "apprenticeshipindia.gov.in", "/", /\/(?:apprenticeship|opportunity|job)\/[^/]+/i],
  ["Wellfound", "wellfound.com", "/jobs", /\/jobs\/\d+/],
  ["Foundit", "foundit.in", "/", /\/job\/[^/]+/],
  ["Cutshort", "cutshort.io", "/jobs", /\/job\/[^/]+\/[^/]+/],
  ["Hirist", "hirist.tech", "/", /\/j\/[^/]+/],
  ["Company career sites", "greenhouse.io", "", /\/jobs\/\d+/],
  ["Carrerlift", "carrerlift.in", "/jobs", /^\/jobs\/[a-z0-9-]+-[a-f0-9]{8}\/?$/i],
  ["Remote OK","remoteok.com","/",/^\/remote-jobs\/[^/]+/],
  ["Himalayas","himalayas.app","/jobs",/^\/companies\/[^/]+\/jobs\/[^/]+/],
  ["Jobicy","jobicy.com","/jobs",/^\/jobs\/\d+-/],
  ["Remotive","remotive.com","/remote-jobs",/^\/remote-jobs\/[^/]+\/[^/]+/],
  ["Lever", "jobs.lever.co", "", /\/[^/]+\/[a-f0-9-]{36}/i],
  ["Ashby", "jobs.ashbyhq.com", "", /\/[^/]+\/[a-f0-9-]{36}/i],
];

export const roleTypes = ["Any", "Internship", "Job", "Apprenticeship", "Graduate program", "Part-time", "Contract"];
export const workModes = ["Any", "Remote", "On-site", "Hybrid"];
export const maxSearchRoles = 8;

export function searchRoles(value) {
  const unique = new Map();
  const roles = String(value ?? "").split(/[,;\n]/)
    .map(role => role.replace(/\b(?:site|after|before|inurl):/gi, "").replace(/["()]/g, "").trim().slice(0, 90))
    .filter(Boolean);
  for (const role of roles) {
    const key = role.toLowerCase();
    if (!unique.has(key)) unique.set(key, role);
  }
  return [...unique.values()];
}

export function payFromPosting(salary) {
  const value = salary?.value;
  if (!value || typeof value !== "object") return null;
  const number = amount => {
    if ((typeof amount !== "string" && typeof amount !== "number") || String(amount).trim() === "") return null;
    const parsed = Number(String(amount).replaceAll(",", ""));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  };
  const min = number(value.minValue ?? value.value);
  const max = number(value.maxValue ?? value.value);
  if ((min === null && max === null) || (min !== null && max !== null && min > max)) return null;
  const currency = String(salary.currency || value.currency || "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  const units = { MONTH: "month", YEAR: "year", HOUR: "hour", DAY: "day", WEEK: "week" };
  const period = units[String(value.unitText || "").toUpperCase()] || "";
  return { min, max, currency, period };
}

export function monthlyPay(pay) {
  if (pay?.currency !== "INR" || !Number.isFinite(pay.min)) return null;
  if (pay.period === "month") return pay.min;
  if (pay.period === "year") return pay.min / 12;
  return null;
}

export function payLabel(pay) {
  if (!pay) return "";
  const { min, max, currency, period } = pay;
  if (min === 0 && max === 0 && currency === "INR") return "Unpaid";
  const amount = number => new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(number);
  const range = min === max ? amount(min) : min === null ? `Up to ${amount(max)}` : max === null ? `From ${amount(min)}` : `${amount(min)}–${amount(max)}`;
  return `${range}${period ? ` / ${period}` : ""}`;
}

export function workMode(value) {
  const text = String(value || "").replaceAll("_", " ");
  if (/\bhybrid\b/i.test(text)) return "Hybrid";
  if (/\b(?:remote|telecommute|work from home|wfh|virtual)\b/i.test(text)) return "Remote";
  if (/\b(?:on[ -]?site|in[ -]?office|on[ -]?field|office)\b/i.test(text)) return "On-site";
  return "";
}

export const typePattern = {
  Internship: /\bintern(?:ship|s|ships)?\b/i,
  Apprenticeship: /\bapprentice(?:ship|s|ships)?\b/i,
  "Graduate program": /\b(?:graduate (?:program|programme|trainee|scheme)|management trainee)\b/i,
  "Part-time": /\bpart[ _-]?time\b/i,
  Contract: /\b(?:contract|contractor|freelance)\b/i,
};

export function matchesType(title, type, employmentType = "") {
  const text = `${title} ${employmentType}`;
  if (type === "Any") return true;
  if (type === "Job") return ![typePattern.Internship, typePattern.Apprenticeship, typePattern.Contract, typePattern["Graduate program"]].some(pattern => pattern.test(text));
  return Boolean(typePattern[type]?.test(text));
}

export const india = /\b(?:india|bengaluru|bangalore|mumbai|delhi|hyderabad|pune|chennai|gurugram|gurgaon|noida|kolkata|ahmedabad|kochi|jaipur|indore|chandigarh)\b/i;

// Explicit allowlist for the read-only resource. Never serialize the workspace.
export function publicFilters(input) {
  const fields=["directoryPage","keywords","place","type","mode","days","minPay","payPeriod","includeRemote",
    "includeUndated","includeUnknownPay","contactSearch","resumeSearch","includePortals","companies"];
  const filters={publicOnly:true,sources:portals.map(([name])=>name).filter(name=>input.sources?.includes(name))};
  for (const key of fields) {
    const value=input[key];
    if (typeof value==="string" && !/@|https?:|[\r\n]/i.test(value) || typeof value==="boolean" || typeof value==="number")
      filters[key]=value;
    else if (value!=null) throw Error("Use public role, company and location keywords only.");
  }
  return filters;
}
