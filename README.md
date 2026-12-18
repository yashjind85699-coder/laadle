# Laadle (लाडले)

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
  your last visit, and anything closing this week.
- **Companies** — all 39, with the careers link, salary from your list, city, tier,
  and a status you set yourself (Watching / Applied / Interview / Offer / Not hiring).
- **Vacancies** — postings the checker found, plus anything you add by hand with a
  deadline, plus ICAI's own NIRC vacancy board kept in its own tab.
- **More** — install, re-check interval, backup, and an honest list of limits.

Your own data (checks, statuses, notes, your vacancies) is stored in this browser only.
Use More → Backup before changing phones.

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

- 7 of the 39 companies have a reader that has been tested against the live site:
  Citi, Barclays, EY, Deloitte, FTI Consulting, Paytm and Lenskart.
- ICAI's Northern India Regional Council article vacancy board is read too. Be aware:
  its newest notice is from November 2024, so NIRC has stopped updating it. The app
  keeps those notices in their own tab and says plainly that they are an archive.
- The other 32 cannot be read automatically (their job lists load with a script, or the
  site blocks automated requests). For those the app only opens the careers page, and
  the Vacancies tab marks them **by hand** rather than pretending there is nothing there.
- A company with no reader still gets a careers button and a place in the Today list.
- Only trainee-level roles are kept: articleship, industrial trainee, or a finance /
  audit / accounts internship. Senior roles and HR or design internships are dropped.

## Adding a reader later

`checker/readers.json` maps a company id to a reader and the page it should read.
`checker/sources.mjs` holds the readers: `lever`, `recruitee`, `workable`, `talentbrew`,
`successfactors` and `workday`. Add an entry, run `node checker/check.mjs` locally, and
check what it writes to `jobs.json`.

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
