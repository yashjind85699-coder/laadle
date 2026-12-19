# Nerd

An installable web app for Yash's CA articleship and industrial training search.
39 Delhi NCR companies, their real careers pages, a to-check list, and a vacancy
tab that fills itself where a page can be read reliably.

## Open it

1. Open the link on your phone.
2. Android/Chrome: tap **Install** in More, or the browser menu → *Add to Home screen*.
   iPhone/Safari: Share → *Add to Home Screen*.
3. It then opens full screen like an app, and works offline.

## What is in the app

- **Today** — the companies you have not checked recently, new vacancies found since
  your last visit, anything closing this week, follow-ups that are due, and a line
  reminding you to copy your backup if the last one is more than 30 days old.
- **Vacancies** — postings the checker found, plus anything you add by hand, plus
  ICAI's own NIRC vacancy board in its own tab. Delhi, Gurgaon, Noida, Faridabad,
  Ghaziabad and Sonipat come first; everything else sits under a folded
  "Other cities" section. Each card shows how long ago Nerd first saw it
  ("Found today", "Found 2 days ago"), a countdown when the posting has a last
  date, a **Mark applied** button, and a Save button for the shortlist.
  Chips narrow the list: Delhi NCR only, location not stated, statutory audit in
  the title, **Big 4 and large firms** (EY, KPMG, Deloitte, PwC, Grant Thornton,
  BDO, and the ways firms misspell themselves), and not marked yet. Each card also
  has a **Copy prep prompt** button: it copies a prompt about that posting to the
  clipboard for whatever assistant you use. Nerd itself makes no AI call.
- **Companies** — all 39, with the careers link, salary from your list, city, tier,
  a status you set yourself (Watching / Applied / Interview / Offer / Not hiring),
  and a label saying whether Nerd reads that page automatically or you check it
  by hand. A star pins a company to the top of Today and Companies; status chips
  filter the list, and a company you mark Not hiring drops to the bottom. Tapping
  the status that is already set clears it, so a wrong tap is one tap back.
- **Notices** — Income Tax, GST and MCA updates, with the source and its state.
  Search a keyword or a notification number, and save the ones you want to come
  back to; the Saved chip shows only those.
- **Tools** — seven calculators a CA student actually uses in a report:
  depreciation (SLM and WDV, Schedule II), materiality, tax audit (44AB, now
  section 63), GST split and inclusive amounts, TDS with interest, rounding, and
  the usual ratios. Each one names the rule, the year and the source it applies.
  Beside them, **Forms**: every Companies Act 2013 form chapter by chapter
  (241 forms across 21 of the 30 chapters, plus the four LLP forms kept apart),
  and the Income-tax Act 2025 forms with the 1961 number beside them (191 forms
  and the 8 returns), searchable by number, name or purpose. An entry the source
  could not confirm is marked rather than dropped.
- **Sources** — what was read, when, and what failed.
- **Settings** — install, re-check interval, an optional extra vacancy feed, and
  **Undo and resets**: undo the last change, or clear all check marks in one go
  (with a confirm and an undo), an Auto / Light / Dark theme, and an export of
  every company to a spreadsheet (CSV: name, city, stipend, tier, status,
  follow-up date, last checked, careers URL, notes). Your data lives here too:
  download or paste a backup, and import one on a new phone.

Your own data (checks, statuses, notes, follow-ups, shortlist, what you applied to)
is stored in this browser only. Use Settings → Your data before changing phones.

## Put it online with your own GitHub account (about 5 minutes)

This one repo does two jobs: GitHub Pages hosts the app, and GitHub Actions runs the
vacancy checker.

1. Create a free account at github.com, then a new **public** repository called `laadle`.
2. Upload everything in this folder (Add file → Upload files, drag the whole set in,
   including the `.github` folder), then Commit.
3. Settings → Pages → Source: *Deploy from a branch*, Branch: `main`, folder `/ (root)`, Save.
4. Wait a minute. Your app is at `https://<your-username>.github.io/laadle/`.
   Open it on your phone and install it.
5. Settings → Actions → General → Workflow permissions → *Read and write permissions*, Save.
   This lets the checker save its results.
6. Actions tab → **Update vacancies** → *Run workflow*. After a minute, open the app:
   the Vacancies tab should show the check time.

After that it runs by itself four times a day.

## How the checking works, honestly

- 10 of the 39 companies have a reader that has been tested against the live site:
  Citi, Barclays, EY, Deloitte, FTI Consulting, Paytm, Lenskart, BDO, KPMG and
  Corning. A reader that finds nothing today still reports "read, 0 found", which
  is different from "not checked".
- ICAI's Northern India Regional Council article vacancy board is read too. The
  board is typed in by the firms themselves, so the app shows one spelling per
  firm, folds a notice that was posted several times into one row with a count,
  and puts an entry it cannot read as a clean row into a small **Needs checking**
  section instead of deleting it or passing it off as a real firm.
- The other 29 cannot be read automatically (their job lists load with a script, or
  the site blocks automated requests). For those the app opens the careers page and
  marks them **Check by hand** rather than pretending there is nothing there.
- A company with no reader still gets a careers button and a place in the Today list.
- Only trainee-level roles are kept: articleship, industrial trainee, or a finance /
  audit / accounts internship. Senior roles and HR or design internships are dropped.

## Adding a reader later

`checker/readers.json` maps a company id to a reader and the page it should read.
`checker/sources.mjs` holds the readers: `lever`, `recruitee`, `workable`, `talentbrew`,
`successfactors`, `workday`, `bdoapi`, `oracle` and `nirc`. Add an entry, run
`node checker/check.mjs` locally, and check what it writes to `jobs.json`.

## Files

```
index.html  styles.css  app.js  data.js  manifest.json  sw.js  jobs.json
icons/            app icons
checker/check.mjs the vacancy checker (plain Node, no dependencies)
checker/sources.mjs  the readers
checker/readers.json which company uses which reader
checker/sources.json ICAI and other official notice boards
data/all-companies.json  the full Delhi NCR list (206 rows, cleaned), kept for reference only -
                         the app shows the 39 priority companies
.github/workflows/vacancies.yml  runs the checker four times a day
```
