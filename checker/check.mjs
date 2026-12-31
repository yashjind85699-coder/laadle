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

/* Hand-written readers win. Readers found and tested by discover.mjs fill the gaps. */
let AUTO_CONFIG = {};
try { AUTO_CONFIG = JSON.parse(readFileSync(join(HERE, "readers.auto.json"), "utf8")); } catch (e) { /* none yet */ }
const READER_CONFIG = Object.assign({}, AUTO_CONFIG, JSON.parse(readFileSync(join(HERE, "readers.json"), "utf8")));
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
  /* Industrial training is decided first: a title that says "Industrial
     Trainee" is training even if it also mentions articles or CA. */
  if (INDUSTRIAL.test(t)) return "it";
  if (ARTICLESHIP.test(t)) return "articleship";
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
      const batch = cfg.mode === "workday" ? await reader(u, cfg.search) : cfg.mode === "oracle" ? await reader(u, cfg) : await reader(u);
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

/* ---- what makes a board entry unreadable ----
   The board is typed in by hundreds of firms, so some entries cannot be read as
   a clean row: a firm name that is only initials, a "position" that is a city,
   no location at all. Those are marked here, once, so the app can keep them out
   of the clean list and show them apart instead of guessing. */
/* ---- reading the board's own typing ----
   The board is typed in by hundreds of firms, so the same firm arrives as
   "KPMG", "Kpmg" and "komg", and "Sahni Natarajan and Bahl" arrives five ways.
   A firm is matched on a plain key (case, "and"/"&", and the words that only
   say what kind of firm it is), and the cleanest spelling seen that day is what
   gets shown. Nothing is merged that the key does not match. */
function tidyFirm(name) {
  /* initials typed with a space between each letter are one word */
  return String(name || "")
    .replace(/\b(?:[A-Za-z] ){2,}[A-Za-z]\b/g, (run) => run.replace(/ /g, ""))
    .replace(/\s+/g, " ")
    .trim();
}
const FIRM_ALIAS = {
  delloit: "Deloitte",
  "grant thronton": "Grant Thornton",
  komg: "KPMG",
  "shani natrajan and bhal": "Sahni Natarajan and Bahl",
  "sahani natarajan and bahl": "Sahni Natarajan and Bahl",
  "ernst and young": "EY",
  "ernst & young": "EY"
};
function firmKey(name) {
  return tidyFirm(name)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(llp|pvt|private|limited|ltd|chartered|accountants?|co|company|and|associates?|associate)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function firmDisplay(name) {
  const tidy = tidyFirm(name);
  const alias = FIRM_ALIAS[tidy.toLowerCase()];
  return alias || tidy;
}
/* Two firms named in one field ("EY, KPMG") cannot be read as one posting. */
const KNOWN_FIRMS = /\b(ey|pwc|kpmg|bdo|deloitte|grant thornton|gt|rsm|fti)\b/gi;
function boardUnclear(m) {
  const firm = m.firm || "";
  const flat = firm.replace(/[^A-Za-z]/g, "");
  if (flat.length < 2) return "firm name is unreadable";
  if (/^(ca|cas|charteredaccountant|charteredaccountants)$/i.test(flat)) return "firm name is not a firm";
  if (/^(any|na|none|nil|unknown)$/i.test(firm.trim())) return "no firm named";
  const named = (firm.match(KNOWN_FIRMS) || []).length;
  if (named > 1 || /,/.test(firm)) return "names more than one firm";
  if (!m.position) return "no role named";
  if (/^(delhi|ncr|gurgaon|gurugram|noida|india|any)$/i.test(m.position)) return "position is a place, not a role";
  if (!m.pin) return "no location given";
  if (firm.toLowerCase() === m.position.toLowerCase()) return "firm and position are the same";
  return "";
}

/* ---- ICAI and other official notice boards (not companies) ---- */
for (const [id, cfg] of Object.entries(SOURCE_CONFIG)) {
  const reader = READERS[cfg.mode];
  try {
    if (!reader) throw new Error("unknown reader " + cfg.mode);
    const notices = await reader(cfg.url);
    let newest = "";
    const usable = [];
    for (const n of notices) {
      const t = new Date(n.date);
      if (!isNaN(t) && (!newest || t > new Date(newest))) newest = n.date;
      const type = classify(n.title);
      if (!type) continue;
      usable.push({ n, type, when: t.getTime() || 0 });
    }
    /* One spelling per firm: the one seen most often, then the one that is not
       all capitals, then the fuller one. */
    const spellings = new Map();
    for (const u of usable) {
      const k = firmKey(u.n.firm);
      if (!spellings.has(k)) spellings.set(k, new Map());
      const m = spellings.get(k);
      const d = firmDisplay(u.n.firm);
      m.set(d, (m.get(d) || 0) + 1);
    }
    const displayName = new Map();
    for (const [k, m] of spellings) {
      const best = [...m.entries()].sort((a, b) =>
        b[1] - a[1] ||
        (/[a-z]/.test(b[0]) ? 1 : 0) - (/[a-z]/.test(a[0]) ? 1 : 0) ||
        b[0].length - a[0].length
      )[0][0];
      displayName.set(k, best);
    }
    /* The same notice posted twice, or the same role re-posted for the same
       place months later, is one row with a count and the newest date. */
    const merged = new Map();
    for (const u of usable) {
      const k = firmKey(u.n.firm);
      const firm = displayName.get(k) || firmDisplay(u.n.firm);
      const rawFirm = String(u.n.firm || "").trim();
      const position = String(u.n.title || "").trim();
      const pin = (String(u.n.location || "").match(/\b(\d{6})\b/) || [])[1] || "";
      const rowKey = (k + "|" + position.toLowerCase() + "|" + pin).toLowerCase();
      const prev = merged.get(rowKey);
      if (prev) {
        prev.notices += 1;
        if (u.when > prev.when) { prev.posted = u.n.date; prev.when = u.when; }
        if (u.when && (!prev.firstWhen || u.when < prev.firstWhen)) { prev.firstPosted = u.n.date; prev.firstWhen = u.when; }
        continue;
      }
      merged.set(rowKey, {
        firm, rawFirm, position, pin, area: u.n.location, type: u.type, url: u.n.url,
        posted: u.n.date, when: u.when, firstPosted: u.n.date, firstWhen: u.when, notices: 1
      });
    }
    let kept = 0;
    let unclear = 0;
    for (const m of merged.values()) {
      const why = boardUnclear(m);
      if (why) unclear += 1;
      const jobId = id + ":" + (m.firm + "|" + m.position + "|" + m.pin).replace(/[^a-z0-9]+/gi, "-").slice(-90);
      const row = {
        id: jobId,
        companyId: id,
        company: m.firm,
        source: cfg.name,
        title: m.position,
        /* Pincode only. The board's own text mixes the firm's street address
           with a description of the role; the notice link carries the full text,
           so none of that is republished here. */
        location: m.pin,
        type: m.type,
        ncr: isNcr(m.area),
        url: m.url,
        posted: m.posted,
        firstPosted: m.firstPosted,
        notices: m.notices,
        seen: seenById.get(jobId) || now
      };
      if (why) row.unclear = why;
      if (m.firm.toLowerCase() !== m.rawFirm.toLowerCase()) row.firmAsPosted = m.rawFirm;
      jobs.push(row);
      kept += 1;
    }
    companiesOut[id] = { status: "ok", checked: now, lastOk: now, found: kept, unclear: unclear, scanned: notices.length, newest: newest, source: cfg.name };
    summary.push(`${cfg.name}: ${kept} notices of ${notices.length}${unclear ? " (" + unclear + " unreadable)" : ""}, newest ${newest || "unknown"}`);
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
  const k = j.companyId + "|" + j.title.toLowerCase() + "|" + j.location.toLowerCase() + "|" + (j.posted || "") + (j.notices ? "|" + j.company.toLowerCase() : "");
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
