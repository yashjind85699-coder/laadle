# ArticleTrail

An installable web app for a CA articleship and industrial training search.
39 Delhi NCR companies, their real careers pages, a to-check list, and a vacancy
tab that fills itself where a page can be read reliably.

Everything you enter (checks, statuses, notes, follow-ups, shortlist, what you
applied to) is stored in your own browser only. Nothing is sent to a server.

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
  "Other cities" section. Each card shows how long ago ArticleTrail first saw it
  ("Found today", "Found 2 days ago"), a countdown when the posting has a last
  date, a **Mark applied** button, and a Save button for the shortlist.
  Chips narrow the list: Delhi NCR only, location not stated, statutory audit in
  the title, **Big 4 and large firms** (EY, KPMG, Deloitte, PwC, Grant Thornton,
  BDO, and the ways firms misspell themselves), and not marked yet. Each card also
  has a **Copy prep prompt** button: it copies a prompt about that posting to the
  clipboard for whatever assistant you use. ArticleTrail itself makes no AI call.
- **Companies** — all 39, with the careers link, salary from the source list, city,
  tier, a status you set yourself (Watching / Applied / Interview / Offer / Not
  hiring), and a label saying whether ArticleTrail reads that page automatically or
  you check it by hand. A star pins a company to the top of Today and Companies;
  status chips filter the list, and a company you mark Not hiring drops to the
  bottom. Tapping the status that is already set clears it.
- **Notices** — ICAI announcements, Income Tax, GST and MCA notices, grouped by
  department with a count and the newest notice per heading. Search a keyword or a
  notification number, filter to one department, and save the ones you want.
- **Tools** — seven calculators: depreciation (SLM and WDV, Schedule II),
  materiality, tax audit (44AB, now section 63), GST split and inclusive amounts,
  TDS with interest, rounding, and the usual ratios. Each one names the rule, the
  year and the source it applies. Beside them, **Forms**: every Companies Act 2013
  form chapter by chapter (241 forms across 21 of the 30 chapters, plus the four LLP
  forms kept apart), and the Income-tax Act 2025 forms with the 1961 number beside
  them (191 forms and the 8 returns), searchable by number, name or purpose.
  The same tab carries **Schedule III** to the Companies Act 2013.
- **Sources** — what was read, when, and what failed.
- **Settings** — install, re-check interval, an optional extra vacancy feed, undo
  and resets, an Auto / Light / Dark theme, a CSV export of every company, and
  backup download / paste / import for moving to a new phone.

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
  Corning. A reader that finds nothing today still reports "read, 0 found", which is
  different from "not checked".
- ICAI's Northern India Regional Council article vacancy board is read too. The
  board is typed in by the firms themselves, so the app shows one spelling per
  firm, folds a notice posted several times into one row with a count, and puts an
  entry it cannot read as a clean row into a small **Needs checking** section
  instead of deleting it or passing it off as a real firm.
- The other 29 cannot be read automatically (their job lists load with a script, or
  the site blocks automated requests). For those the app opens the careers page and
  marks them **Check by hand** rather than pretending there is nothing there.
- Only trainee-level roles are kept: articleship, industrial trainee, or a finance /
  audit / accounts internship. Senior roles and HR or design internships are dropped.

## Company logos

Every firm's icon is a copy kept in `assets/logos/`, not a call to a third-party
favicon service, so the rail and the detail panel work offline and no request
leaves the page. 35 of the 39 have a real icon; four keep their initials on purpose.
Adding one is dropping a webp into `assets/logos/<company id>.webp` and adding the
id to the `LOGO` map in `app.js`.

## The official notice pages

Four pages are read, and each one says plainly whether the last check worked:

- **ICAI** — icai.org's own Announcements list. Each notice links to ICAI's PDF,
  and the date is the one ICAI prints beside the title.
- **Income Tax** — the e-filing portal's News and e-Campaigns page.
- **GST and CBIC** — CBIC's Tax Information Portal, whose list is built in the
  browser and whose API refuses a signed-out request, so the scheduled job usually
  cannot read it. The app keeps the last list it did read, marks those notices
  "Kept, not re-read", and says so on the source row.
- **MCA** — the circulars page builds its list with a script, so it is marked as one
  to open yourself.

`checker/updates.mjs` holds these readers (`parseIcai`, `parseItd`, `parseCbic`)
and writes `updates.json`. It runs in the same scheduled job as the vacancy
checker, so a new notice appears on the next run without anyone opening the app.

## Automation

One job, `.github/workflows/vacancies.yml`, runs four times a day (02:00, 08:00,
14:00 and 20:00 UTC). In order:

1. Copy `jobs.json` to a temporary file. This is the "before" list, and it is what
   makes "new since last time" possible, because `check.mjs` overwrites `jobs.json`.
2. `checker/discover.mjs` — looks for readers for firms that have none (skips itself
   unless its report is more than 6 days old).
3. `checker/check.mjs` — reads the careers pages into `jobs.json`.
4. `checker/updates.mjs` — reads the official notice pages into `updates.json`.
5. Saves `jobs.json`, `updates.json`, `checker/readers.auto.json` and
   `checker/discovery-report.json` if anything changed.
6. `checker/notify.mjs <before> jobs.json` — sends new Delhi NCR postings to Telegram,
   if the two secrets below are set.

The save step runs before the alert step, so a Telegram problem can never cost a
run's vacancies. With neither secret set the alert step prints the message it would
have sent into the run log instead of failing.

| Actions → Update vacancies → Run workflow | What it does |
| --- | --- |
| **Send a test message to Telegram** | Sends one short test message, then runs the normal check. |
| **Look for readers for more firms now** | Forces the discovery step instead of waiting for its weekly turn. |

**Phone alerts.** `checker/notify.mjs` takes the before list and the after list,
keeps only postings that are new, not stale, trainee-level and in Delhi NCR, and
sends them to Telegram. Add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` as
repository secrets (Settings → Secrets and variables → Actions). It never reports a
vacancy that was already in the saved list.

## Files

```
index.html  styles.css  app.js  data.js  manifest.json  sw.js  jobs.json  updates.json
icons/            app icons
fonts/            self-hosted Inter and Source Serif
assets/           the blurred backdrop and the company logos
checker/check.mjs the vacancy checker (plain Node, no dependencies)
checker/sources.mjs  the readers
checker/readers.json which company uses which reader (hand-written, always wins)
checker/readers.auto.json  readers discover.mjs found and tested (starts as {})
checker/discovery-report.json  what discover.mjs tried, and why a firm could not be read
checker/discover.mjs  looks for readers for firms that have none (about weekly)
checker/notify.mjs   sends new Delhi NCR vacancies to Telegram
checker/updates.mjs  reads the official notice pages into updates.json
checker/sources.json ICAI and other official notice boards
data/all-companies.json  the full Delhi NCR list (206 rows, cleaned), kept for reference
                         only; the app shows the 39 priority companies
data/companies-forms.json  the Companies Act 2013 forms, chapter by chapter, with LLP forms apart
data/income-tax-forms.json the Income-tax Act 2025 forms, with the 1961 number beside each
.github/workflows/vacancies.yml  runs the checker four times a day
```
