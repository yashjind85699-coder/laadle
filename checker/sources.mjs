/* Readers for careers pages the GitHub checker can read reliably.
   Each reader returns [{ title, location, url }] or throws.
   Tested against the live sites on 18 Dec 2026. */

import { getText } from "./http.mjs";

const UA = "Laadle-vacancy-checker/1.0 (+personal job tracker; contact: owner)";

async function get(url, asJson) {
  const body = await getText(url, {
    headers: { "user-agent": UA, accept: asJson ? "application/json" : "text/html,*/*" }
  });
  if (!asJson) return body;
  try { return JSON.parse(body); } catch (e) { throw new Error("not JSON"); }
}

function strip(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function abs(base, href) {
  try { return new URL(href, base).toString(); } catch (e) { return href; }
}

/* ---- JSON job APIs ---- */

export async function lever(url) {
  const data = await get(url, true);
  if (!Array.isArray(data)) throw new Error("not a Lever list");
  return data.map((j) => ({
    title: j.text || "",
    location: (j.categories && (j.categories.location || (j.categories.allLocations || []).join(", "))) || "",
    url: j.hostedUrl || j.applyUrl || ""
  }));
}

export async function recruitee(url) {
  const data = await get(url, true);
  const offers = Array.isArray(data) ? data : data.offers || [];
  if (!Array.isArray(offers)) throw new Error("not a Recruitee list");
  return offers.map((o) => ({
    title: o.title || "",
    location: [o.city, o.state_name, o.country_code].filter(Boolean).join(", "),
    url: o.careers_url || o.url || ""
  }));
}

export async function workable(url) {
  const data = await get(url, true);
  const jobs = data.jobs || (Array.isArray(data) ? data : []);
  if (!Array.isArray(jobs)) throw new Error("not a Workable list");
  return jobs.map((j) => ({
    title: j.title || "",
    location: [j.city, j.state, j.country].filter(Boolean).join(", "),
    url: j.url || j.shortlink || (j.shortcode ? "https://apply.workable.com/j/" + j.shortcode : "")
  }));
}

/* ---- HTML job lists ---- */

/* TalentBrew / Radancy sites (jobs.citi.com, search.jobs.barclays):
   each posting is <a href="/job/..." data-job-id="..."><h2>Title</h2><span class="job-location">…</span></a> */
export async function talentbrew(url) {
  const html = await get(url, false);
  if (!/data-job-id|class="job"/i.test(html)) throw new Error("no job cards in page");
  const out = [];
  const re = /<a\b[^>]*href="([^"]*\/job\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const href = m[1];
    const inner = m[2];
    const h2 = inner.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    const loc = inner.match(/class="[^"]*job-location[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const title = strip(h2 ? h2[1] : inner);
    if (!title) continue;
    out.push({
      title,
      location: loc ? strip(loc[1]) : "",
      url: abs(url, href)
    });
  }
  return out;
}

/* SAP SuccessFactors career sites (careers.ey.com, southasiacareers.deloitte.com):
   rows are <tr class="data-row"> with <a class="jobTitle-link" href="/job/...">Title</a>
   and a <td class="colLocation">. */
export async function successfactors(url) {
  const html = await get(url, false);
  if (!/jobTitle-link|data-row/i.test(html)) throw new Error("no job rows in page");
  const out = [];
  const re = /<a\b[^>]*class="[^"]*jobTitle-link[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const title = strip(m[2]);
    if (!title) continue;
    const after = html.slice(m.index, m.index + 1200);
    const loc = after.match(/class="[^"]*colLocation[^"]*"[^>]*>([\s\S]*?)<\/td>/i);
    out.push({
      title,
      location: loc ? strip(loc[1]) : "",
      url: abs(url, m[1])
    });
  }
  return out;
}


/* Workday CXS API (POST). cfg carries the cxs url; searchText narrows the list. */
export async function workday(url, search) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": UA, accept: "application/json" },
    body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: search || "" }),
    signal: AbortSignal.timeout(25000)
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = await res.json();
  const posts = data.jobPostings || [];
  if (!Array.isArray(posts)) throw new Error("not a Workday list");
  const base = new URL(url);
  return posts.map((j) => ({
    title: j.title || "",
    location: j.locationsText || "",
    url: j.externalPath ? base.origin + j.externalPath : ""
  }));
}


/* BDO India. The careers page fills its list from this JSON endpoint; the
   reference in the URL is the page's own job-list widget. A title like
   "Assistant Manager - AA/Chennai/3881" carries the city as a code, so the
   location comes from that code and never from a guess. */
const BDO_CITY = {
  DEL: "Delhi", GGN: "Gurugram", GUR: "Gurugram", NOI: "Noida", MUM: "Mumbai",
  BLR: "Bengaluru", CHN: "Chennai", HYD: "Hyderabad", KOL: "Kolkata",
  PUN: "Pune", AMD: "Ahmedabad", KOC: "Kochi", CHD: "Chandigarh"
};
export async function bdoapi(url) {
  const data = await get(url, true);
  const rows = Array.isArray(data) ? data : data && data.data;
  if (!Array.isArray(rows)) throw new Error("not a BDO list");
  return rows.map((j) => {
    const code = (String(j.title || "").match(/\/([A-Za-z]{2,8})\//) || [])[1];
    const city = code ? BDO_CITY[code.toUpperCase()] || "" : "";
    return {
      title: j.title || "",
      location: city,
      url: j.applyURL ? abs("https://www.bdo.in", j.applyURL) : ""
    };
  });
}

/* Oracle Cloud recruiting (KPMG India). The candidate-experience site has a
   public read of its own requisitions; cfg.jobBase is where a requisition id
   turns into the page a person can open. */
export async function oracle(url, cfg) {
  const data = await get(url, true);
  const block = (data.items && data.items[0]) || {};
  const rows = block.requisitionList || [];
  if (!Array.isArray(rows)) throw new Error("not an Oracle requisition list");
  const base = (cfg && cfg.jobBase) || "";
  return rows.map((r) => ({
    title: r.Title || "",
    location: r.PrimaryLocation || "",
    url: base && r.Id ? base + r.Id : "",
    posted: r.PostedDate || ""
  }));
}

/* ICAI NIRC article vacancy board (nirc.icai.org).
   The page is a plain PHP listing: one block per notice, each ending with
   "-- View More --". We strip the markup to text and read the fields from it,
   which survives the site's table layout changes better than selectors would. */
export function parseNirc(text) {
  /* The board has shown the marker as "-- View More --" and, since Dec 2026, as
     "--> View More -->". Splitting on the words alone survives both. */
  const chunks = text.split(/View More/i);
  const out = [];
  for (const raw of chunks) {
    const chunk = raw.replace(/[\s\S]*?Showing Results:/, " ").replace(/\s+/g, " ").trim();
    if (!chunk) continue;
    const m = chunk.match(/^(.*?)\s*Details\s+(\d{1,2}\s+[A-Za-z]{3}\s+\d{4})\s+Position:\s*(.*?)\s+Area:\s*(.*?)\s+Pincode:\s*(\d{0,6})\s+Address:\s*(.*)$/);
    if (!m) continue;
    const firm = m[1].replace(/^[\s\-–—|#>]+/, "").trim();
    if (!firm || firm.length > 90) continue;
    out.push({
      firm,
      date: m[2],
      position: m[3].trim(),
      area: m[4].trim(),
      pincode: m[5].trim(),
      address: m[6].trim()
    });
  }
  return out;
}

export async function nirc(url) {
  const html = await get(url, false);
  const notices = parseNirc(strip(html));
  if (!notices.length) throw new Error("no notices in page");
  return notices.map((n) => ({
    title: n.position,
    location: [n.area, n.pincode].filter(Boolean).join(", "),
    url,
    date: n.date,
    firm: n.firm,
    position: n.position
  }));
}


/* ---- more platforms, found by checker/discover.mjs ---- */

/* SmartRecruiters. The company id is in the API path. */
export function parseSmartRecruiters(data, url) {
  const list = data && data.content;
  if (!Array.isArray(list)) throw new Error("not a SmartRecruiters list");
  const company = (String(url).match(/\/companies\/([^/]+)\//) || [])[1] || "";
  return list.map((j) => ({
    title: j.name || "",
    location: [j.location && j.location.city, j.location && j.location.region, j.location && j.location.country && String(j.location.country).toUpperCase()].filter(Boolean).join(", "),
    url: company && j.id ? "https://jobs.smartrecruiters.com/" + company + "/" + j.id : ""
  }));
}
export async function smartrecruiters(url) { return parseSmartRecruiters(await get(url, true), url); }

/* Greenhouse job boards. */
export function parseGreenhouse(data) {
  const list = data && data.jobs;
  if (!Array.isArray(list)) throw new Error("not a Greenhouse list");
  return list.map((j) => ({ title: j.title || "", location: (j.location && j.location.name) || "", url: j.absolute_url || "" }));
}
export async function greenhouse(url) { return parseGreenhouse(await get(url, true)); }

/* Pages that describe each job with schema.org JobPosting data, which search
   engines require, so many careers pages carry it. */
export function parseJsonLd(html, base) {
  const out = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    const t = node["@type"];
    if (t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"))) {
      const loc = Array.isArray(node.jobLocation) ? node.jobLocation[0] : node.jobLocation;
      const a = (loc && loc.address) || {};
      out.push({
        title: String(node.title || ""),
        location: [a.addressLocality, a.addressRegion, a.addressCountry && (a.addressCountry.name || a.addressCountry)].filter(Boolean).join(", "),
        url: abs(base, node.url || (node.hiringOrganization && node.hiringOrganization.sameAs) || "")
      });
    }
    if (node["@graph"]) visit(node["@graph"]);
    if (node.itemListElement) visit(node.itemListElement);
    if (node.item) visit(node.item);
  };
  while ((m = re.exec(html))) { try { visit(JSON.parse(m[1])); } catch (e) { /* not JSON, skip */ } }
  return out;
}
export async function jsonld(url) { return parseJsonLd(await get(url, false), url); }

export const READERS = { lever, recruitee, workable, talentbrew, successfactors, workday, bdoapi, oracle, nirc, smartrecruiters, greenhouse, jsonld };
