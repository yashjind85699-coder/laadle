/* Laadle vacancy checker.
   Reads the careers pages that have a tested reader, keeps only trainee-level postings
   (articleship / industrial training / finance internships), and writes jobs.json.
   Companies without a reader are recorded as "manual" so the app never mistakes
   "could not check" for "no vacancies".

   Run: node checker/check.mjs        (writes jobs.json next to the app)
*/
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { READERS } from "./sources.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const JOBS_PATH = join(ROOT, "jobs.json");

/* ---- app data (single source of truth) ---- */
const ctx = { globalThis: {}, console };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(join(ROOT, "data.js"), "utf8"), ctx);
const DATA = ctx.LAADLE_DATA;
if (!DATA || !Array.isArray(DATA.companies)) throw new Error("data.js did not load");

const READER_CONFIG = JSON.parse(readFileSync(join(HERE, "readers.json"), "utf8"));
const SOURCE_CONFIG = JSON.parse(readFileSync(join(HERE, "sources.json"), "utf8"));

/* ---- what counts as a trainee posting ----
   Articleship and industrial training are kept apart on purpose: an
   "Industrial Trainee" post is training, never an articleship, so it can never
   crowd the articleship list. */
const ARTICLESHIP = /\barticle\s*(?:ship|assistant|trainee)?\b|\bca\s+intern\b|\baudit\s+trainee\b/i;
const INDUSTRIAL = /\bindustrial\s+(?:trainee|training)\b|\bit\s+trainee\b/i;
const TRAINEE = /\bintern(?:ship)?\b|\btrainee\b|\bapprentice\b|\bgraduate\s+(?:program|scheme|trainee)\b/i;
const FINANCE = /\baudit|account|financ|tax|assurance|advisory|risk|compliance|treasury|controll|transaction|valuation/i;
const NCR = /delhi|gurugram|gurgaon|noida|faridabad|ghaziabad|sonipat|rohtak|panipat|karnal|bahadurgarh|ncr/i;
/* The ICAI board gives an area and a pincode, often without naming the city, so
   decide NCR by pincode first: Delhi 110, Faridabad 121, Gurgaon 122, Rewari 123,
   Rohtak and Jhajjar 124, Sonipat 131, Panipat and Karnal 132, Noida and
   Ghaziabad 201, Bulandshahr 203, Meerut 250. */
const NCR_PIN = /^(11[0-9]|12[1-4]|13[12]|20[13]|250)\d{3}$/;
function isNcr(location) {
  const loc = location || "";
  const pin = (loc.match(/\b(\d{6})\b/) || [])[1];
  if (pin) return NCR_PIN.test(pin);
  return NCR.test(loc);
}
const INDIA = /india|delhi|gurugram|gurgaon|noida|faridabad|ghaziabad|sonipat|haryana|mumbai|pune|bengaluru|bangalore|chennai|hyderabad|kolkata|ahmedabad|jaipur|chandigarh|lucknow|indore|kochi|coimbatore/i;

export function classify(title) {
  const t = title || "";
  if (ARTICLESHIP.test(t)) return "articleship";
  if (INDUSTRIAL.test(t)) return "it";
  // A plain "intern" only counts when the role is finance, audit or accounts work.
  if (TRAINEE.test(t) && FINANCE.test(t)) return "it";
  return null;
}

function keepLocation(loc) {
  if (!loc) return true;               // unknown: keep, the app shows the location
  if (NCR.test(loc)) return true;
  return INDIA.test(loc);
}

/* ---- previous run, so first-seen dates survive ---- */
let previous = { jobs: [] };
if (existsSync(JOBS_PATH)) {
  try { previous = JSON.parse(readFileSync(JOBS_PATH, "utf8")); } catch (e) {}
}
const seenById = new Map();
(previous.jobs || []).forEach((j) => { if (j.id) seenById.set(j.id, j.seen); });

/* ---- run ---- */
const now = new Date().toISOString();
const companiesOut = {};
const jobs = [];
const summary = [];

for (const company of DATA.companies) {
  const cfg = READER_CONFIG[company.id];
  if (!cfg) {
    companiesOut[company.id] = { status: "manual", checked: now, note: "No automatic reader. Open the careers page." };
    continue;
  }
  const reader = READERS[cfg.mode];
  try {
    if (!reader) throw new Error("unknown reader " + cfg.mode);
    const urls = cfg.urls || [cfg.url];
    const all = [];
    for (const u of urls) {
      const batch = cfg.mode === "workday" ? await reader(u, cfg.search) : await reader(u);
      for (const p of batch) all.push(p);
    }
    const seenKey = new Set();
    const postings = all.filter((p) => {
      let path = p.url || "";
      try { path = new URL(p.url).pathname; } catch (e) {}
      const k = (p.title || "").toLowerCase() + "|" + (p.location || "").toLowerCase() + "|" + path;
      if (seenKey.has(k)) return false;
      seenKey.add(k);
      return true;
    });
    let kept = 0;
    for (const p of postings) {
      const type = classify(p.title);
      if (!type) continue;
      if (!keepLocation(p.location)) continue;
      const id = company.id + ":" + (p.url || p.title).replace(/[^a-z0-9]+/gi, "-").slice(-80);
      jobs.push({
        id,
        companyId: company.id,
        company: company.name,
        title: p.title.trim().slice(0, 160),
        location: (p.location || "").slice(0, 80),
        type,
        ncr: isNcr(p.location),
        url: p.url,
        seen: seenById.get(id) || now
      });
      kept++;
    }
    companiesOut[company.id] = { status: "ok", checked: now, lastOk: now, found: kept, scanned: postings.length };
    summary.push(`${company.name}: ${kept} trainee postings of ${postings.length}`);
  } catch (err) {
    /* A failed read keeps that company's last known postings, marked stale, so a
       broken reader never makes an open role look closed. */
    const keptJobs = (previous.jobs || []).filter((j) => j && j.companyId === company.id);
    const prevCo = (previous.companies || {})[company.id] || {};
    const lastOk = prevCo.lastOk || (prevCo.status === "ok" ? prevCo.checked : "");
    for (const j of keptJobs) jobs.push(Object.assign({}, j, { stale: true }));
    companiesOut[company.id] = {
      status: "unreadable",
      checked: now,
      lastOk: lastOk || null,
      retained: keptJobs.length,
      error: String(err && err.message ? err.message : err).slice(0, 160)
    };
    summary.push(`${company.name}: COULD NOT READ (${err && err.message}), kept ${keptJobs.length} from ${lastOk || "no earlier read"}`);
  }
}

/* ---- ICAI and other official notice boards (not companies) ---- */
for (const [id, cfg] of Object.entries(SOURCE_CONFIG)) {
  const reader = READERS[cfg.mode];
  try {
    if (!reader) throw new Error("unknown reader " + cfg.mode);
    const notices = await reader(cfg.url);
    let kept = 0;
    let newest = "";
    for (const n of notices) {
      const t = new Date(n.date);
      if (!isNaN(t) && (!newest || t > new Date(newest))) newest = n.date;
      const type = classify(n.title);
      if (!type) continue;
      const jobId = id + ":" + (n.firm + "|" + n.title + "|" + n.date).replace(/[^a-z0-9]+/gi, "-").slice(-90);
      jobs.push({
        id: jobId,
        companyId: id,
        company: n.firm,
        source: cfg.name,
        title: n.title,
        /* Pincode only. The board's own text mixes the firm's street address
           with a description of the role; the notice link carries the full text,
           so none of that is republished here. */
        location: (String(n.location || "").match(/\b(\d{6})\b/) || [])[1] || "",
        type,
        ncr: isNcr(n.location),
        url: n.url,
        posted: n.date,
        seen: seenById.get(jobId) || now
      });
      kept++;
    }
    companiesOut[id] = { status: "ok", checked: now, lastOk: now, found: kept, scanned: notices.length, newest: newest, source: cfg.name };
    summary.push(`${cfg.name}: ${kept} trainee notices of ${notices.length}, newest ${newest || "unknown"}`);
  } catch (err) {
    /* The board is an archive that has not posted since Nov 2024. If the fetch
       fails, keep the notices already saved, with their own dates, rather than
       letting them vanish. The source still says plainly that it failed. */
    const keptNotices = (previous.jobs || []).filter((j) => j && j.companyId === id);
    const prevSrc = (previous.companies || {})[id] || {};
    const lastOk = prevSrc.lastOk || (prevSrc.status === "ok" ? prevSrc.checked : "");
    for (const j of keptNotices) jobs.push(Object.assign({}, j, { stale: true }));
    companiesOut[id] = {
      status: "unreadable",
      checked: now,
      lastOk: lastOk || null,
      retained: keptNotices.length,
      error: String(err && err.message ? err.message : err).slice(0, 160),
      source: cfg.name
    };
    summary.push(`${cfg.name}: COULD NOT READ (${err && err.message}), kept ${keptNotices.length} notices from ${lastOk || "no earlier read"}`);
  }
}

/* collapse the same role posted under several requisition numbers */
const grouped = new Map();
for (const j of jobs) {
  /* A dated ICAI notice and the same firm's later notice are two notices, not one. */
  const k = j.companyId + "|" + j.title.toLowerCase() + "|" + j.location.toLowerCase() + "|" + (j.posted || "");
  const g = grouped.get(k);
  if (g) { g.count++; continue; }
  j.count = 1;
  grouped.set(k, j);
}
const uniq = [...grouped.values()];

/* newest first, capped */
uniq.sort((a, b) => String(b.seen).localeCompare(String(a.seen)));
const out = {
  updated: now,
  checker: "1.1",
  companies: companiesOut,
  jobs: uniq.slice(0, 400)
};

writeFileSync(JOBS_PATH, JSON.stringify(out, null, 2) + "\n");
console.log(summary.join("\n"));
console.log(`\nWrote ${out.jobs.length} postings to ${JOBS_PATH}`);
