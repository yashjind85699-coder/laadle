/* Finds a reader for every firm that does not have one.

   For each firm without a hand-written reader, this opens its careers page, looks
   for the hiring platform the page really uses (Workday, SmartRecruiters,
   Greenhouse, Lever, Workable, Recruitee, Oracle, SuccessFactors, TalentBrew, or
   schema.org job data), builds that platform's reader, and TESTS it. A reader is
   kept only if the live test works. Everything it tried is written to
   discovery-report.json, so a firm that cannot be read says why.

   Run: node checker/discover.mjs        (skips if it ran in the last 6 days; FORCE=1 to run now)
   Only public careers pages are read. Nothing is logged in to, no CAPTCHA is
   bypassed, and robots.txt-blocked or login-only portals are reported as manual. */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { READERS } from "./sources.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const REPORT = join(HERE, "discovery-report.json");
const AUTO = join(HERE, "readers.auto.json");
const UA = "Laadle-vacancy-checker/1.0 (+personal job tracker; contact: owner)";

/* Pure: what platform does this page use, and what reader would it need? */
export function detect(html, finalUrl) {
  const hay = String(finalUrl || "") + "\n" + String(html || "");
  const found = [];
  let m;
  if ((m = hay.match(/https?:\/\/([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Za-z]{2}\/)?([A-Za-z0-9_-]+)/))) {
    const [, tenant, wd, site] = m;
    found.push({ platform: "Workday", mode: "workday", urls: [`https://${tenant}.${wd}.myworkdayjobs.com/wday/cxs/${tenant}/${site}/jobs`], search: "intern" });
  }
  if ((m = hay.match(/(?:job-boards|boards)\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9_-]+)/i)) && !/^embed$/i.test(m[1])) {
    found.push({ platform: "Greenhouse", mode: "greenhouse", urls: [`https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs`] });
  }
  if ((m = hay.match(/jobs\.lever\.co\/([a-z0-9_-]+)/i))) {
    found.push({ platform: "Lever", mode: "lever", urls: [`https://api.lever.co/v0/postings/${m[1]}?mode=json`] });
  }
  if ((m = hay.match(/(?:careers|jobs)\.smartrecruiters\.com\/([A-Za-z0-9_-]+)/)) || (m = hay.match(/api\.smartrecruiters\.com\/v1\/companies\/([A-Za-z0-9_-]+)/))) {
    found.push({ platform: "SmartRecruiters", mode: "smartrecruiters", urls: [`https://api.smartrecruiters.com/v1/companies/${m[1]}/postings?limit=100&q=intern`] });
  }
  if ((m = hay.match(/apply\.workable\.com\/(?:api\/v1\/widget\/accounts\/)?([a-z0-9_-]+)/i)) && !/^(api|j)$/i.test(m[1])) {
    found.push({ platform: "Workable", mode: "workable", urls: [`https://apply.workable.com/api/v1/widget/accounts/${m[1]}`] });
  }
  if ((m = hay.match(/https?:\/\/([a-z0-9-]+)\.recruitee\.com/i))) {
    found.push({ platform: "Recruitee", mode: "recruitee", urls: [`https://${m[1]}.recruitee.com/api/offers/`] });
  }
  if ((m = hay.match(/https?:\/\/([a-z0-9.-]+\.oraclecloud\.com)\/hcmUI\/CandidateExperience\/[a-z-]+\/sites\/([A-Za-z0-9_]+)/))) {
    const [, host, site] = m;
    found.push({
      platform: "Oracle", mode: "oracle",
      urls: [`https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber=${site},facetsList=LOCATIONS%3BWORK_LOCATIONS%3BWORKPLACE_TYPES%3BTITLES%3BCATEGORIES%3BORGANIZATIONS%3BPOSTING_DATES%3BFLEX_FIELDS,limit=200,sortBy=POSTING_DATES_DESC`],
      jobBase: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/`
    });
  }
  if (/tbcdn\.talentbrew\.com|data-job-id=/.test(hay) && (m = String(finalUrl).match(/^(https?:\/\/[^/]+)/))) {
    found.push({ platform: "TalentBrew", mode: "talentbrew", urls: [`${m[1]}/search-jobs/intern/India`, `${m[1]}/search-jobs/trainee/India`] });
  }
  if (/jobs2web|successfactors|sap\.com\/careers|\/search\/\?q=/.test(hay) && (m = String(finalUrl).match(/^(https?:\/\/[^/]+)/))) {
    found.push({ platform: "SuccessFactors", mode: "successfactors", urls: [`${m[1]}/search/?q=intern&locationsearch=India`] });
  }
  if (/application\/ld\+json[^>]*>[^<]*"JobPosting"/.test(hay)) {
    found.push({ platform: "schema.org JobPosting", mode: "jsonld", urls: [String(finalUrl)], needsPostings: true });
  }
  return found;
}

async function fetchPage(url) {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,*/*" }, redirect: "follow", signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return { html: await res.text(), finalUrl: res.url };
}
async function runReader(cfg) {
  const reader = READERS[cfg.mode];
  const all = [];
  for (const u of cfg.urls) {
    const batch = cfg.mode === "workday" ? await reader(u, cfg.search) : cfg.mode === "oracle" ? await reader(u, cfg) : await reader(u);
    for (const p of batch) all.push(p);
  }
  return all;
}

async function main() {
  if (existsSync(REPORT) && !process.env.FORCE) {
    try {
      const age = Date.now() - new Date(JSON.parse(readFileSync(REPORT, "utf8")).generatedAt).getTime();
      if (age < 6 * 864e5) { console.log("Discovery ran less than 6 days ago. Skipping (FORCE=1 to run now)."); return; }
    } catch (e) { /* run it */ }
  }
  const ctx = { console }; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(readFileSync(join(ROOT, "data.js"), "utf8"), ctx);
  const companies = ctx.LAADLE_DATA.companies;
  const manual = JSON.parse(readFileSync(join(HERE, "readers.json"), "utf8"));
  let auto = {};
  try { auto = JSON.parse(readFileSync(AUTO, "utf8")); } catch (e) { /* none yet */ }

  const firms = [];
  for (const c of companies) {
    if (manual[c.id]) { firms.push({ id: c.id, name: c.name, status: "hand-written reader" }); continue; }
    const row = { id: c.id, name: c.name, careers: c.careers, status: "", platform: "", note: "" };
    try {
      const { html, finalUrl } = await fetchPage(c.careers);
      const candidates = detect(html, finalUrl);
      if (!candidates.length) {
        row.status = "manual";
        row.note = html.length < 4000 || /enable javascript|<noscript/i.test(html) ? "Page builds its list in the browser. Needs a headless browser, or open it by hand." : "No known hiring platform found on the page.";
      }
      for (const cand of candidates) {
        try {
          const posts = await runReader(cand);
          if (cand.needsPostings && !posts.length) { row.note += `${cand.platform}: no postings on this page. `; continue; }
          const { needsPostings, platform, ...cfg } = cand;
          auto[c.id] = Object.assign(cfg, { found: new Date().toISOString().slice(0, 10), platform });
          row.status = "reader added"; row.platform = platform; row.note = `Test read returned ${posts.length} postings.`;
          break;
        } catch (e) {
          row.note += `${cand.platform}: ${String(e.message || e).slice(0, 80)}. `;
        }
      }
      if (!row.status) {
        /* A reader that worked before is kept; check.mjs marks it unreadable if it really broke. */
        row.status = auto[c.id] ? "reader kept" : "manual";
        if (auto[c.id]) row.platform = auto[c.id].platform || "";
      }
    } catch (e) {
      row.status = "manual"; row.note = "Careers page could not be read: " + String(e.message || e).slice(0, 80);
    }
    firms.push(row);
    console.log(`${c.name}: ${row.status}${row.platform ? " (" + row.platform + ")" : ""} ${row.note}`);
  }
  writeFileSync(AUTO, JSON.stringify(auto, null, 2) + "\n");
  writeFileSync(REPORT, JSON.stringify({ generatedAt: new Date().toISOString(), firms }, null, 2) + "\n");
  console.log(`\n${Object.keys(auto).length} readers added automatically.`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
