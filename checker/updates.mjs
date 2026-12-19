/* Laadle regulatory updates checker.
   Reads the official GST (CBIC), Income Tax (CBDT) and MCA pages, and writes updates.json.
   Only sources a scheduled job can actually read are marked "ok"; the rest say so plainly.

   Run: node checker/updates.mjs
*/
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const OUT = join(ROOT, "updates.json");
import { getText } from "./http.mjs";

const UA = "Laadle-updates-checker/1.0 (+personal CA study tracker)";

const SOURCES = [
  {
    id: "gst",
    name: "GST and CBIC",
    url: "https://taxinformation.cbic.gov.in/",
    note: "CBIC's own Tax Information portal, Latest Updates block (notifications and circulars).",
    /* Checked 19 Dec 2026: the page is an Angular app whose list arrives from
       CBIC's own API, and that API answers a signed-out request with 401 (the
       search endpoints) or 500 (the plain ones). Nothing is fetched behind a
       login here, so a scheduled job cannot read this portal. */
    why: "CBIC's Tax Information Portal builds its list in the browser and the API behind it refuses a signed-out request, so a scheduled job cannot read it. Open the portal yourself."
  },
  {
    id: "itd",
    name: "Income Tax",
    url: "https://www.incometax.gov.in/iec/foportal/latest-news?year=" + new Date().getFullYear(),
    note: "The Income Tax Department's own e-filing portal, News and e-Campaigns page."
  },
  {
    id: "icai",
    name: "ICAI",
    url: "https://www.icai.org/category/announcements",
    note: "ICAI's own Announcements list on icai.org, with each notice's own date and PDF."
  },
  {
    id: "mca",
    name: "MCA",
    url: "https://www.mca.gov.in/content/mca/global/en/notifications-tender/circulars.html",
    note: "Ministry of Corporate Affairs circulars page."
  }
];

async function get(url) {
  const body = await getText(url, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" } });
  if (/Enable JavaScript to view|support ID is:/i.test(body)) throw new Error("JavaScript-only page");
  return body;
}

/* HTML to text, keeping line breaks at block boundaries. */
function textLines(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|li|tr|h1|h2|h3|h4|section|article)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/* "25-Nov-2026" or "16 December 2026" to an ISO date. */
function isoDate(s) {
  let m = s.match(/(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
  if (m) {
    const mo = MONTHS[m[2].toLowerCase()];
    if (mo === undefined) return "";
    return `${m[3]}-${String(mo + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  m = s.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (m) {
    const mo = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mo === undefined) return "";
    return `${m[3]}-${String(mo + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return "";
}

/* A long headline is cut at a word boundary, never mid-word. */
export function clip(text, max) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  const limit = max || 240;
  if (s.length <= limit) return s;
  const cut = s.slice(0, limit);
  const space = cut.lastIndexOf(" ");
  return (space > limit * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.\-]+$/, "") + "…";
}

/* Official links arrive with stray trailing hashes and the old host name; fix
   them so the link a reader taps actually opens the document. */
export function cleanUrl(href, base) {
  let u = String(href || "").trim();
  if (!u) return "";
  u = u.replace(/#+$/, "").replace(/\?$/, "");
  u = u.replace(/^https?:\/\/wwwnew\.incometax\.gov\.in/i, "https://www.incometax.gov.in");
  u = u.replace(/^https?:\/\/www\.incometax\.gov\.in/i, "https://www.incometax.gov.in");
  u = u.replace(/^https?:\/\/incometax\.gov\.in/i, "https://www.incometax.gov.in");
  if (/^\//.test(u) && base) u = base.replace(/\/$/, "") + u;
  else if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(u)) u = "https://" + u;
  return u;
}

/* ---- GST / CBIC: a dated list where the title sits on the line after the date ---- */
export function parseCbic(html) {
  const lines = textLines(html);
  const out = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/^\d{1,2}-[A-Za-z]{3}-\d{4}$/.test(lines[i])) continue;
    let j = i + 1;
    while (j < lines.length && /^(English|Hindi|GST|Customs|Central Excise|Service Tax)$/i.test(lines[j])) j++;
    const title = lines[j];
    if (!title || title.length < 12) continue;
    if (/^\d{1,2}-[A-Za-z]{3}-\d{4}$/.test(title)) continue;
    out.push({ date: isoDate(lines[i]), title: clip(title), url: "https://taxinformation.cbic.gov.in/" });
  }
  return out;
}

/* ---- Income Tax e-filing: Drupal views rows with a date and a link ---- */
export function parseItd(html) {
  const rows = html.split(/<div class="views-row">/i).slice(1);
  const out = [];
  for (const row of rows) {
    const d = row.match(/class="up-date"[^>]*>\s*([^<]+)</i);
    const p = row.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    const href = row.match(/href="([^"]+)"/i);
    if (!d || !p) continue;
    const title = p[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (title.length < 15) continue;
    out.push({
      date: isoDate(d[1]),
      title: clip(title),
      url: (href && cleanUrl(href[1], "https://www.incometax.gov.in")) || "https://www.incometax.gov.in/iec/foportal/latest-news"
    });
  }
  return out;
}

/* ---- ICAI: list items whose title ends in the notice's own date, linking to the PDF ---- */
export function parseIcai(html) {
  const out = [];
  const re = /<li[^>]*class=['"]list-group-item['"][^>]*>\s*<a[^>]*href\s*=\s*['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    let title = m[2]
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&#39;|&rsquo;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ")
      .trim();
    let date = "";
    const dm = title.match(/\((\d{1,2})-(\d{1,2})-(\d{4})\)\s*$/);
    if (dm) {
      date = `${dm[3]}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}`;
      title = title.replace(/\s*[-\u2013]?\s*\(\d{1,2}-\d{1,2}-\d{4}\)\s*$/, "").trim();
    }
    if (title.length < 12) continue;
    out.push({ date, title: clip(title), url: cleanUrl(m[1], "https://www.icai.org") });
  }
  return out;
}

const READERS = { gst: parseCbic, itd: parseItd, icai: parseIcai };

/* ---- previous run, so first-seen dates survive ---- */
let previous = { items: [] };
if (existsSync(OUT)) {
  try { previous = JSON.parse(readFileSync(OUT, "utf8")); } catch (e) {}
}
const seenById = new Map();
(previous.items || []).forEach((i) => { if (i.id) seenById.set(i.id, i.seen); });
const previousItems = Array.isArray(previous.items) ? previous.items : [];
const previousSources = (previous && previous.sources) || {};

const RUN = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
const now = new Date().toISOString();
const sourcesOut = {};
const items = [];

if (RUN) {
for (const src of SOURCES) {
  const reader = READERS[src.id];
  if (!reader) {
    sourcesOut[src.id] = {
      status: "manual", checked: now, url: src.url, note: src.note,
      why: "The MCA listing pages build their list in the browser, so a scheduled fetch sees an empty page. Open MCA yourself."
    };
    continue;
  }
  try {
    const html = await get(src.url);
    const found = reader(html);
    if (!found.length) throw new Error("no updates found in page");
    const seenIds = new Set();
    for (const f of found) {
      const id = src.id + ":" + (f.date + "|" + f.title).replace(/[^a-z0-9]+/gi, "-").slice(-80);
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      items.push({
        id,
        source: src.id,
        sourceName: src.name,
        title: f.title,
        date: f.date,
        url: f.url,
        seen: seenById.get(id) || now
      });
    }
    const uniq = [...seenIds];
    const newest = found.map((f) => f.date).sort().pop() || "";
    sourcesOut[src.id] = { status: "ok", checked: now, lastOk: now, count: uniq.length, newest, url: src.url, note: src.note };
    console.log(`${src.name}: ${uniq.length} updates, newest ${newest}`);
  } catch (err) {
    /* A failed fetch keeps the last list that was actually read, with each
       notice's own date, and records when that list was read. The source still
       says plainly that this check failed, so nothing looks fresher than it is. */
    const prevSrc = previousSources[src.id] || {};
    const lastOk = prevSrc.lastOk || (prevSrc.status === "ok" ? prevSrc.checked : "");
    const kept = previousItems.filter((i) => i && i.source === src.id);
    for (const i of kept) items.push(Object.assign({}, i, { stale: true }));
    sourcesOut[src.id] = {
      status: "unreadable", checked: now, lastOk: lastOk || null, retained: kept.length,
      url: src.url, note: src.note,
      error: String(err && err.message ? err.message : err).slice(0, 160)
    };
    if (src.why) sourcesOut[src.id].why = src.why;
    console.log(`${src.name}: COULD NOT READ (${err && err.message}); kept ${kept.length} notices from ${lastOk || "no earlier read"}`);
  }
}

items.sort((a, b) => String(b.date).localeCompare(String(a.date)) || (a.stale ? 1 : 0) - (b.stale ? 1 : 0));
writeFileSync(OUT, JSON.stringify({ updated: now, sources: sourcesOut, items: items.slice(0, 120) }, null, 2) + "\n");
console.log(`\nWrote ${Math.min(items.length, 120)} updates to ${OUT}`);
}
