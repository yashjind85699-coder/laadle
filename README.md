# Nerd

> **Privacy update (cache nerd-v73):** the public site no longer shows a portrait or a full name, and the photo files were removed from the repository. Older notes below that describe the portrait no longer apply.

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
- **Notices** — ICAI announcements, Income Tax, GST and MCA notices. The
  departments run down the left in the same column as the Companies firm list,
  each under its own heading with its count and its newest notice; **Show all**
  opens that department's full list in the rail, and the notice you pick opens
  full size on the right. Search a keyword or a notification number, filter to
  one department with the chips, and save the ones you want to come back to; the
  Saved chip shows only those.
- **Tools** — seven calculators a CA student actually uses in a report:
  depreciation (SLM and WDV, Schedule II), materiality, tax audit (44AB, now
  section 63), GST split and inclusive amounts, TDS with interest, rounding, and
  the usual ratios. Each one names the rule, the year and the source it applies.
  Beside them, **Forms**: every Companies Act 2013 form chapter by chapter
  (241 forms across 21 of the 30 chapters, plus the four LLP forms kept apart),
  and the Income-tax Act 2025 forms with the 1961 number beside them (191 forms
  and the 8 returns), searchable by number, name or purpose. An entry the source
  could not confirm is marked rather than dropped.
  Every form carries a link: 77 of them have their own page on MCA and say
  **Form page on MCA**; the rest link to MCA's Company e-Filing list and say
  **MCA e-filing list**, so a direct link never looks like a list link. The
  income-tax forms link to the Department's own lists, the **2025 Act** list
  first and the **1961 Act** list (where the familiar ITR numbers live) second.
  The same tab carries **Schedule III** to the Companies Act 2013: what it is,
  its three divisions, and a link to the text on India Code.
- **Sources** — what was read, when, and what failed.
- **Settings** — install, re-check interval, an optional extra vacancy feed, and
  **Undo and resets**: undo the last change, or clear all check marks in one go
  (with a confirm and an undo), an Auto / Light / Dark theme, and an export of
  every company to a spreadsheet (CSV: name, city, stipend, tier, status,
  follow-up date, last checked, careers URL, notes). Your data lives here too:
  download or paste a backup, and import one on a new phone.

Your own data (checks, statuses, notes, follow-ups, shortlist, what you applied to)
is stored in this browser only. Use Settings → Your data before changing phones.

### The photo on Today

The photograph is the page background for the whole app, not a band at the top.

- **Photo:** supplied by the user on 19 Dec 2026 as a 400x400 JPEG (a man in a
  suit and glasses at a desk, bright window behind). Provenance beyond that is
  not known: he chose it and said "take this image only". It is decorative - one
  full-bleed layer behind the content area, at full brightness and sharpness. It
  is not a client, a testimonial or an endorsement, no words are placed over his
  face, and nothing in the app says anything in his name.
- **Where it lives:** `assets/portrait.webp` with `assets/portrait.jpg` as the
  fallback for browsers without WebP. Stored in the repo, so the app never calls
  a third-party server and it works offline.
- **Weight:** 123 KB as WebP, 338 KB as JPEG; a browser downloads one of the two.
  The source is the 1600x1600 file the user supplied, so the photo stays sharp at
  full-screen size instead of being stretched from the original 400x400.
- **Where it reads through:** everywhere. No box has a fill, so the photo is the
  background of every panel, and the only white left is the sidebar, the top
  strip and the typing fields. The photo itself is softened (a 12px blur and a
  light lift) so small type stays readable, and every line of text carries a
  white halo instead of sitting on a plate.
- **If it fails to load:** the page is simply the wash and the boxes; nothing
  else depends on it.

## Few boxes, small boxes, more photo

A page shows a handful of boxes, not a stack of twenty.

- **Vacancies, Companies and Notices all work the same way: a list down the
  very left, one open item on the right.** The list sits inside the sidebar
  column under its own section header (VACANCIES, COMPANIES, CIRCULARS), and the
  item you pick opens full size in the content area. On Vacancies that is the
  firm's listing (badges, date, apply, save, prep prompt, status); on Notices it
  is the circular (department, date, full headline, official link, save).
  Picking another row swaps the panel without leaving the page, and the list
  keeps its own scroll position.
- **Notices groups its list by department.** ICAI, Income Tax and GST and CBIC
  each get a heading with a count and its newest notice, and **Show all** opens
  that department's list in the rail (then **Less** folds it back). With the
  counts in the headings, all three departments are visible at once instead of
  one long mixed list.
- **Other lists are one panel.** Today's "new vacancies" and "to check", and the
  company rows, are each a single panel with hairline dividers and one compact
  line per row (firm, role, date, More).
- **Each box opens small.** A box shows its heading and one key line; the rest
  sits behind a small **More** link at the right. Clicking it expands that box
  in place, the link turns to **Less**, and clicking again folds it. The link is
  a real `<button>`, so Tab reaches it, Enter and Space work, and it carries
  `aria-expanded`. Which boxes are open is stored per box (`S.boxes`, keyed
  `route:index`) in the same `laadle.v1` record, so a box stays open across a
  tab switch and across a reload.
- **Long lists stop at a short first page.** Vacancies shows 12 firms with a
  "Show 12 more" button, each notices department shows its newest notice with
  "Show all", and Today's lists show 3 and 5.
- **The sidebar reads as two short lists**, "Your hunt" (Today, Vacancies,
  Companies, Notices) and "Reference" (Tools, Sources), with Settings at the
  bottom, so seven equal rows do not compete.
- **No fill at all.** Every box, panel, row, table and page header is fully
  transparent: no tint, no frosted sheet, no blur layer of its own. The photo is
  the background of every box, edge to edge. Only the typing fields (search box,
  dropdowns, text inputs) stay opaque white, and the sidebar and top strip stay
  white because they are chrome rather than boxes.
- **Readability without a panel.** Three things carry the text instead of a
  fill: a white halo behind every line of type (two tight shadows plus one soft
  one), a darker ink for second-line and muted text, and a 9px blur with a 12%
  lift on the photo itself, since a busy backdrop is what makes small type hard
  to read. Selection and hover are a blue rule and a bolder line, not a fill.

## How it looks

The app is built to read like a firm's site rather than a phone toy: a navy ink
for headings, hairline rules instead of shadows, small radii, and one type scale
(11px letterspaced eyebrows, 20 to 22px section titles, 30 to 34px page titles,
15px body at 1.55, tabular figures for every count and amount). Records sit in
one bordered block with row dividers instead of a stack of floating cards. On a
wide screen the sidebar marks the current tab with a thin blue rule, the content
holds to 1120px, and Today runs in two columns: the work on the left, the counts
and sources on the right. A tab change fades in over 150ms, and nothing moves
when reduced motion is on. The blurred blue-and-grey backdrop is generated for
this app and lives in assets/. The only photo on the page is the user's own
portrait at the right edge.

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

## Company logos

Every firm's icon is a copy kept in `assets/logos/`, not a call to a third-party
favicon service, so the rail and the detail panel work offline and no request
leaves the page. 35 of the 39 have a real icon. Four keep their initials on
purpose: DE Shaw, HDFC Bank, Corning and Mobikwik publish only a 16px favicon or
a generic placeholder, and an upscaled 16px blob reads worse than two letters.
Adding one is dropping a webp into `assets/logos/<company id>.webp` and adding
the id to the `LOGO` map in `app.js`.

Most tiles are 36x36 squares. A wordmark cannot be squared off without turning
to mush, so KPMG keeps its own aspect ratio in a 68x48 tile (white plate, no
crop, whole mark visible) and is listed in the `WIDE` map in `app.js`. 68x48 is
the smallest size tested where the letters still read; below that the wordmark
is a smudge.

## The official notice pages

Four pages are read, and each one says plainly whether the last check worked:

- **ICAI** — icai.org's own Announcements list. Each notice links to ICAI's PDF,
  and the date is the one ICAI prints beside the title.
- **Income Tax** — the e-filing portal's News and e-Campaigns page.
- **GST and CBIC** — CBIC's Tax Information Portal, whose list is built in the
  browser and whose API refuses a signed-out request, so the scheduled job
  usually cannot read it. The app keeps the last list it did read, marks those
  notices "Kept, not re-read", and says so on the source row.
- **MCA** — the circulars page builds its list with a script, so it is marked as
  one to open yourself.

`checker/updates.mjs` holds these readers (`parseIcai`, `parseItd`, `parseCbic`)
and writes `updates.json`. It runs in the same scheduled job as the vacancy
checker, so a new notice appears on the next run without anyone opening the app.

## Adding a reader later

`checker/readers.json` maps a company id to a reader and the page it should read.
`checker/sources.mjs` holds the readers: `lever`, `recruitee`, `workable`, `talentbrew`,
`successfactors`, `workday`, `bdoapi`, `oracle` and `nirc`. Add an entry, run
`node checker/check.mjs` locally, and check what it writes to `jobs.json`.

## Files

```
index.html  styles.css  app.js  data.js  manifest.json  sw.js  jobs.json
icons/            app icons
assets/           the blurred backdrop, the user's portrait, and the company logos
checker/check.mjs the vacancy checker (plain Node, no dependencies)
checker/sources.mjs  the readers
checker/readers.json which company uses which reader
checker/sources.json ICAI and other official notice boards
data/all-companies.json  the full Delhi NCR list (206 rows, cleaned), kept for reference only -
                         the app shows the 39 priority companies
data/companies-forms.json  the Companies Act 2013 forms, chapter by chapter, with LLP forms apart
data/income-tax-forms.json the Income-tax Act 2025 forms, with the 1961 number beside each
.github/workflows/vacancies.yml  runs the checker four times a day
```


## The opening screen

The app opens on a full-screen landing: the user's own photo, edge to edge, no
blur, no veil, no dimming. His name sits bottom-left in a light serif with the
wordmark top-left and one button, "Enter Nerd", in `#2E6FD6`. It shows only when
Nerd is opened at its root; a deep link or a tab switch never brings it back, and
once entered the app goes straight to Today. Nothing else in the app changed for
it: the tabs keep their own photo background and the frosted, see-through boxes.

## The photo and the company logos

- **The portrait** is the user's own image, supplied by him at 1600x1600, and it
  is the page background: one full-bleed layer behind the whole content area,
  edge to edge, at full brightness and sharpness from the 1600x1600 file. It
  shows in the gutters, the margins, the strip beside the sidebar and between
  blocks, across the full width. There is no veil, no fade and no opacity change
  on it. No box has a fill any more: the photo is the background of every panel,
  and the text carries its own white halo. It is decorative: no text is placed on his face, it
  carries no caption, and it is not presented as a client, a partner or a
  testimonial.
- **Company logos beside names** are 36x36 tiles next to every company name on
  Today, Companies and the company detail panel: white plate, 1px hairline
  border, 4px padding, 10px radius, `object-fit: contain`, lazy loaded. The image
  is a local copy in `assets/logos/<company id>.webp`, never a call to a remote
  favicon service, so the rail works offline and no third-party request leaves
  the page. `logoDomain` in `data.js` is only the domain the copy came from. If a
  firm has no copy, or its image fails, a monogram of the initials shows instead,
  so a row never breaks.
- **Local logo files** in `assets/logos/` are 64x64 WebP, about 0.9 KB each,
  fetched from the companies' own sites (apple-touch-icon or favicon) and kept
  only where the mark still reads at display size, plus one 210x148 KPMG
  wordmark shown in a 68x48 tile. They are precached by the service worker and
  are used where the network is not available.
- **Weight after the optimisation pass:** the background photo went from a
  138 KB JPEG to a 123 KB WebP plus a 338 KB JPEG fallback at 1600px, the logos from 40 KB of
  PNG to 13 KB of WebP, and the old hero photo files (104 KB) are gone. First
  load on Today at 1280 is about 273 KB against about 388 KB before, with the
  background preloaded and no layout shift (it is a fixed layer, not an element
  in the flow).


## Automation (v73)

**Reading more firms.** `checker/discover.mjs` runs about once a week inside the GitHub job. For each firm with no hand-written reader it opens the careers page, finds the hiring platform it really uses (Workday, SmartRecruiters, Greenhouse, Lever, Workable, Recruitee, Oracle, SuccessFactors, TalentBrew or schema.org job data), builds a reader, and keeps it only if a live test read works. Results go to `checker/readers.auto.json`; why a firm could not be read goes to `checker/discovery-report.json`. Run it now: Actions, Update vacancies, Run workflow, tick "Look for readers for more firms now". Firms that build their list in the browser, or block automated reading, stay manual. Hand-written readers in `checker/readers.json` always win.

**Phone alerts.** `checker/notify.mjs` compares the list before and after each run and sends new, fresh, Delhi NCR, trainee-level postings to Telegram. Add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` as repository secrets (steps are in Settings, "Phone alerts"). The first run after setup sends nothing, so you are never flooded.

**Calendar.** Follow-ups and interviews export as a standard `.ics` file, per firm or all at once, and open in Google Calendar with a link. Nothing is sent anywhere by Nerd.

**Gmail replies.** Settings, "Find replies in Gmail". Runs in the browser with your own Google client ID and read-only access, and adds nothing until you approve the list. The service worker never caches responses from other sites.
