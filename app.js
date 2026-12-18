/* Nerd: articleship and industrial training tracker.
   Static site, no build step. Reads jobs.json and updates.json, which the GitHub
   checker writes on a schedule, and keeps his own checks, statuses and notes in
   this browser only. */
(function () {
  "use strict";

  var DATA = globalThis.LAADLE_DATA || { companies: [], sources: [], sites: [] };
  var CO = DATA.companies || [];
  var BY_ID = {};
  CO.forEach(function (c) { BY_ID[c.id] = c; });

  var STORE = "laadle.v1";          /* unchanged, so an existing install keeps its data */
  var DEFAULTS = {
    interval: 3,
    checks: {},
    status: {},
    notes: {},
    careers: {},
    manual: [],
    feedUrl: "",
    seenJobs: 0,
    seenUpdates: 0,
    shortlist: [],         /* saved leads, each a small snapshot */
    leadStatus: {}         /* where each lead stands, by job id */
  };
  var S = load();
  if (!Array.isArray(S.shortlist)) { S.shortlist = []; save(); }

  var J = { updated: null, companies: {}, jobs: [], loaded: false };
  var U = { updated: null, sources: {}, items: [], loaded: false };
  var LIVE = { itd: null, itdAt: 0, itdError: "", fetchedAt: 0, busy: false };

  var STATUS_LABEL = { watching: "Watching", applied: "Applied", interview: "Interview", offer: "Offer", nothiring: "Not hiring" };
  var STATUS_LIST = ["watching", "applied", "interview", "offer", "nothiring"];
  var TIER = { 1: "Best", 2: "Good", 5: "CA firm" };
  var SRC_NAME = { gst: "GST and CBIC", itd: "Income Tax", mca: "MCA" };
  var SRC_ORDER = ["gst", "itd", "mca"];

  /* ---------- small helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function ms(v) {
    if (!v) return 0;
    var t = typeof v === "number" ? v : new Date(v).getTime();
    return isNaN(t) ? 0 : t;
  }
  function rel(v) {
    var t = ms(v);
    if (!t) return "never";
    var d = Date.now() - t;
    if (d < 0) d = 0;
    var m = Math.floor(d / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    var h = Math.floor(m / 60);
    if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
    var days = Math.floor(h / 24);
    if (days === 1) return "yesterday";
    if (days < 30) return days + " days ago";
    return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }
  function when(v) {
    var t = ms(v);
    if (!t) return "";
    var d = new Date(t);
    var time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    var sameDay = d.toDateString() === new Date().toDateString();
    return sameDay ? "today, " + time : d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) + ", " + time;
  }
  function dNice(iso) {
    if (!iso) return "";
    var d = new Date(iso + "T00:00:00");
    if (isNaN(d)) return iso;
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  function pct(n, d) { return d ? Math.round((n / d) * 100) : 0; }

  /* ---------- storage ---------- */
  function load() {
    var out = Object.assign({}, DEFAULTS);
    try {
      var raw = localStorage.getItem(STORE);
      if (raw) {
        var p = JSON.parse(raw);
        Object.keys(DEFAULTS).forEach(function (k) { if (p[k] !== undefined) out[k] = p[k]; });
      }
    } catch (e) {}
    return out;
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) {}
  }
  var toastTimer;
  function toast(msg) {
    var t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2400);
  }

  /* ---------- feed data ---------- */
  function loadFeeds(silent) {
    if (LIVE.busy) return;
    LIVE.busy = true;
    var urls = ["jobs.json"];
    if (S.feedUrl) urls.push(S.feedUrl);
    var pending = 2;
    function done() { if (--pending === 0) { LIVE.busy = false; LIVE.fetchedAt = Date.now(); render(); } }
    function tryJobs(i) {
      if (i >= urls.length) return done();
      fetch(urls[i] + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error("http " + r.status);
        return r.json();
      }).then(function (j) {
        J = { updated: j.updated || null, companies: j.companies || {}, jobs: Array.isArray(j.jobs) ? j.jobs : [], loaded: true };
        done();
      }).catch(function () { tryJobs(i + 1); });
    }
    tryJobs(0);
    fetch("updates.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("http " + r.status);
      return r.json();
    }).then(function (j) {
      U = { updated: j.updated || null, sources: j.sources || {}, items: Array.isArray(j.items) ? j.items : [], loaded: true };
      done();
    }).catch(function () { done(); });
  }
  function markFeedsLoaded() {
    if (!J.loaded) J.loaded = true;
    if (!U.loaded) U.loaded = true;
  }

  /* ---------- job helpers ---------- */
  function allJobs() {
    var auto = (J.jobs || []).map(function (j) { return Object.assign({ src: "auto" }, j); });
    var mine = (S.manual || []).map(function (j) { return Object.assign({ src: "mine" }, j); });
    return auto.concat(mine);
  }
  function jobType(j) {
    if (j.src === "mine" && j.type) return j.type === "articleship" ? "articleship" : "it";
    var t = String(j.title || "");
    if (/industrial\s+(trainee|training)|\bit\s+trainee\b/i.test(t)) return "it";
    if (/\barticle/i.test(t)) return "articleship";
    return j.type === "articleship" ? "articleship" : "it";
  }
  function typeName(j) { return jobType(j) === "articleship" ? "Articleship" : "Industrial training"; }
  function isBoard(j) { return !!j.source; }
  function seenMs(j) { return ms(j.seen); }
  function isFresh(j) { return j.src === "auto" && !isBoard(j) && seenMs(j) > S.seenJobs; }
  function postedMs(j) { return ms(j.posted) || ms(j.deadline) || 0; }
  var NCR_PIN = /^(11[0-9]|12[1-4]|13[12]|20[13]|250)\d{3}$/;
  function isNcr(j) {
    if (j.ncr) return true;
    var pin = (String(j.location || "").match(/\b(\d{6})\b/) || [])[1];
    if (pin) return NCR_PIN.test(pin);
    return /delhi|gurugram|gurgaon|noida|faridabad|ghaziabad|sonipat|rohtak|panipat|karnal|bahadurgarh|ncr/i.test(j.location || "");
  }
  function byNewest(a, b) {
    var ta = jobType(a) === "articleship" ? 0 : 1;
    var tb = jobType(b) === "articleship" ? 0 : 1;
    if (ta !== tb) return ta - tb;
    return (postedMs(b) || seenMs(b)) - (postedMs(a) || seenMs(a));
  }

  function byLead(a, b) {
    /* Delhi NCR articleship leads first, then other articleships, then NCR
       anything, then the rest. Date only breaks ties inside a rank. */
    function rank(j) { return (isNcr(j) ? 0 : 2) + (jobType(j) === "articleship" ? 0 : 1); }
    return rank(a) - rank(b) || byNewest(a, b);
  }
  function auditEvidence(j) {
    /* Only the notice's own words count. No guessing a firm's specialty. */
    return /\bstatutory\s+audit\b/i.test(String(j.title || "")) ? "Statutory audit" : "";
  }

  /* ---------- shortlist ---------- */
  function isSaved(id) { return (S.shortlist || []).some(function (x) { return x.id === id; }); }
  function toggleSave(id) {
    if (isSaved(id)) {
      S.shortlist = (S.shortlist || []).filter(function (x) { return x.id !== id; });
      save(); return;
    }
    var j = allJobs().filter(function (x) { return x.id === id; })[0];
    if (!j) return;
    S.shortlist = (S.shortlist || []).concat([{
      id: j.id, company: j.company, title: j.title, url: j.url || "",
      posted: j.posted || "", location: j.location || "", type: jobType(j),
      source: j.source || "", savedAt: Date.now()
    }]);
    save();
  }

  var LEAD_STATUS = [["", "Not marked"], ["applied", "Applied"], ["replied", "Replied"], ["interview", "Interview"]];
  function leadStatusOf(id) { return (S.leadStatus || {})[id] || null; }
  function setLeadStatus(id, status) {
    S.leadStatus = S.leadStatus || {};
    if (!status) delete S.leadStatus[id];
    else S.leadStatus[id] = { status: status, at: Date.now() };
    save();
  }
  function statusLabel(st) {
    var hit = LEAD_STATUS.filter(function (x) { return x[0] === st; })[0];
    return hit ? hit[1] : "";
  }

  /* ---------- company helpers ---------- */
  function careersUrl(c) { return S.careers[c.id] || c.careers || ""; }
  function lastCheck(c) { return S.checks[c.id] || 0; }
  function isDue(c) {
    if (S.status[c.id] === "nothiring") return false;
    var lc = lastCheck(c);
    return !lc || Date.now() - lc >= S.interval * 864e5;
  }
  function dueCompanies() {
    return CO.filter(isDue).sort(function (a, b) {
      var aa = a.types && a.types.indexOf("articleship") >= 0 ? 0 : 1;
      var bb = b.types && b.types.indexOf("articleship") >= 0 ? 0 : 1;
      return aa - bb || a.tier - b.tier || (b.salaryNum || 0) - (a.salaryNum || 0);
    });
  }
  function typeLabel(c) { return c.types && c.types.indexOf("articleship") >= 0 ? "Articleship + training" : "Industrial training"; }

  /* ---------- shared pieces ---------- */
  function badge(text, kind) { return '<span class="badge' + (kind ? " " + kind : "") + '">' + esc(text) + "</span>"; }
  function stat(n, label, hot) {
    return '<div class="stat' + (hot ? " hot" : "") + '"><b>' + n + "</b><span>" + esc(label) + "</span></div>";
  }
  function emptyState(icon, title, body, action) {
    return '<div class="empty"><div class="empty-ico">' + icon + "</div><h3>" + esc(title) + "</h3><p>" + esc(body) + "</p>" + (action || "") + "</div>";
  }
  function sectionHead(title, right) {
    return '<div class="section-head"><h2>' + esc(title) + "</h2>" + (right || "") + "</div>";
  }
  function companyRow(c) {
    var url = careersUrl(c);
    var lc = lastCheck(c);
    var st = S.status[c.id];
    var meta = [TIER[c.tier], c.city, c.salary, st ? STATUS_LABEL[st] : "", lc ? "checked " + rel(lc) : "not checked yet"].filter(Boolean);
    return '<div class="crow" data-act="company" data-id="' + c.id + '" role="button" tabindex="0">' +
      '<div class="crow-main"><div class="crow-name">' + esc(c.name) + "</div>" +
      '<div class="crow-meta">' + esc(meta.join(" · ")) + "</div>" +
      (c.note ? '<div class="crow-meta">' + esc(c.note) + "</div>" : "") +
      (S.notes[c.id] ? '<div class="crow-meta">Your note: ' + esc(S.notes[c.id]) + "</div>" : "") +
      "</div>" +
      '<div class="crow-act">' +
      (url ? '<a class="btn xs" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" data-act="open-careers" data-id="' + c.id + '">Careers ↗</a>' : "") +
      '<button class="btn xs ghost" data-act="check" data-id="' + c.id + '">' + (lc ? "Recheck" : "Mark checked") + "</button>" +
      "</div></div>";
  }
  function jobCard(j) {
    var fresh = isFresh(j);
    var badges = badge(typeName(j), "soft");
    var tag = auditEvidence(j);
    if (tag) badges += badge(tag, "soft");
    if (fresh) badges = badge("New", "new") + badges;
    if (isBoard(j)) badges = badge("ICAI board", "warn") + badges;
    if (isBoard(j)) badges += badge("Not verified open", "stale");
    if (j.stale) badges += badge("Kept from last read", "stale");
    if (isNcr(j)) badges += badge("Delhi NCR", "plain");
    else if (j.location) badges += badge("Outside NCR", "plain");
    if (j.count > 1 && !isBoard(j)) badges += badge(j.count + " postings", "plain");
    var lst = leadStatusOf(j.id);
    if (lst) badges += badge(statusLabel(lst.status), "best");
    var meta = [];
    if (j.deadline) {
      var d = Math.ceil((new Date(j.deadline + "T23:59:59").getTime() - Date.now()) / 864e5);
      meta.push("Last date " + dNice(j.deadline) + (d >= 0 ? " · " + d + " days left" : ""));
    }
    /* Posted is the source's own date; read is when Nerd last saw it. */
    if (isBoard(j) && seenMs(j)) meta.push("Nerd read " + dNice(new Date(seenMs(j)).toISOString().slice(0, 10)));
    if (!isBoard(j) && seenMs(j)) meta.push("Found " + rel(seenMs(j)));
    if (!isBoard(j) && J.updated) meta.push("page read " + rel(J.updated));
    return '<article class="card job">' +
      '<div class="job-top"><div class="job-co">' + esc(j.company) + "</div>" +
      '<div class="job-when">' + (j.posted ? (isBoard(j) ? "ICAI posted " : "") + esc(j.posted) : "") + "</div></div>" +
      '<h3 class="job-title">' + esc(j.title) + "</h3>" +
      (j.location ? '<div class="job-loc' + (isBoard(j) ? " clamp3" : "") + '">' + esc(/^\d{6}$/.test(j.location) ? "Pincode " + j.location : j.location) + "</div>" : "") +
      '<div class="badges">' + badges + "</div>" +
      (meta.length ? '<div class="job-meta">' + esc(meta.join(" · ")) + "</div>" : "") +
      '<div class="job-actions">' +
      (j.url ? '<a class="btn sm ink" href="' + esc(j.url) + '" target="_blank" rel="noopener noreferrer">' + (isBoard(j) ? "Open the board ↗" : "Apply ↗") + "</a>" : "") +
      '<button class="btn sm ghost save" data-act="save-job" data-id="' + esc(j.id) + '" aria-pressed="' + (isSaved(j.id) ? "true" : "false") + '">' + (isSaved(j.id) ? "Saved" : "Save") + "</button>" +
      (j.src === "mine" ? '<button class="btn sm ghost" data-act="del-job" data-id="' + esc(j.id) + '">Remove</button>' : "") +
      "</div>" +
      '<div class="job-status"><span class="micro">Where it stands</span>' +
      '<select class="statusset" data-act="lead-status" data-id="' + esc(j.id) + '" aria-label="Where this lead stands">' +
      LEAD_STATUS.map(function (o) {
        return '<option value="' + o[0] + '"' + (lst && lst.status === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
      }).join("") + "</select>" +
      (lst && lst.at ? '<span class="muted small">since ' + esc(dNice(new Date(lst.at).toISOString().slice(0, 10))) + "</span>" : "") +
      "</div></article>";
  }

  /* ---------- Today ---------- */
  function newJobs() {
    /* Relevance first: an articleship in Delhi NCR outranks industrial training
       anywhere else, so an out-of-town IT role never leads the day. */
    function score(j) { return (isNcr(j) ? 0 : 2) + (jobType(j) === "articleship" ? 0 : 1); }
    return allJobs()
      .filter(function (j) { return j.src === "auto" && !isBoard(j) && seenMs(j) > S.seenJobs; })
      .sort(function (a, b) { return score(a) - score(b) || byNewest(a, b); });
  }
  function closingJobs() {
    return allJobs().filter(function (j) {
      if (!j.deadline || isBoard(j)) return false;
      var d = new Date(j.deadline + "T23:59:59").getTime() - Date.now();
      return d > -864e5 && d < 8 * 864e5;
    }).sort(function (a, b) { return a.deadline.localeCompare(b.deadline); });
  }
  function nextStep() {
    /* Only a listing worth his time leads the day: an articleship anywhere, or
       anything in Delhi NCR. An out-of-town industrial training role waits in
       the list and never becomes the headline. */
    var news = newJobs().filter(function (j) { return isNcr(j) || jobType(j) === "articleship"; });
    var due = dueCompanies();
    if (news.length) {
      var first = news[0];
      return {
        kicker: "Next step",
        title: news.length + (news.length === 1 ? " new listing to look at" : " new listings to look at"),
        sub: first.company + (first.location ? " · " + first.location : "") + (news.length > 1 ? " and " + (news.length - 1) + " more" : ""),
        primary: { label: "See the openings", act: "goto", to: "vacancies" },
        secondary: due.length ? { label: due.length + " companies to check", act: "goto", to: "companies" } : null
      };
    }
    if (due.length) {
      var c = due[0];
      return {
        kicker: "Next company",
        title: "Check " + c.name,
        sub: c.city + " · " + typeLabel(c) + (lastCheck(c) ? " · last checked " + rel(lastCheck(c)) : " · not checked yet"),
        primary: { label: "Open careers ↗", href: careersUrl(c) },
        secondary: { label: "Mark checked", act: "check", id: c.id }
      };
    }
    return {
      kicker: "All caught up",
      title: "Nothing needs checking today",
      sub: "Every company is up to date for the last " + S.interval + (S.interval === 1 ? " day." : " days."),
      primary: { label: "Browse companies", act: "goto", to: "companies" }
    };
  }
  function sourceDot(state) {
    return '<span class="dot ' + state + '"></span>';
  }
  function sourceStrip() {
    var items = [
      { name: "Careers", ok: !!J.updated, at: J.updated, note: J.updated ? rel(J.updated) : "not read yet" },
      { name: "ICAI", ok: J.companies && J.companies.icai && J.companies.icai.status === "ok", at: J.companies && J.companies.icai && J.companies.icai.checked, note: J.companies && J.companies.icai ? (J.companies.icai.status === "ok" ? "read " + rel(J.companies.icai.checked) : "failed " + rel(J.companies.icai.checked)) : "no check yet" },
      { name: "Income Tax", ok: U.sources.itd && U.sources.itd.status === "ok", at: U.sources.itd && U.sources.itd.checked, note: U.sources.itd ? (U.sources.itd.status === "ok" ? rel(U.sources.itd.checked) : "failed " + rel(U.sources.itd.checked)) : "no check yet" },
      { name: "GST", ok: U.sources.gst && U.sources.gst.status === "ok", at: U.sources.gst && U.sources.gst.checked, note: U.sources.gst ? (U.sources.gst.status === "ok" ? rel(U.sources.gst.checked) : "failed " + rel(U.sources.gst.checked)) : "no check yet" }
    ];
    return '<div class="strip">' + items.map(function (i) {
      return '<div class="strip-item">' + sourceDot(i.ok ? "ok" : "bad") +
        '<div><b>' + esc(i.name) + "</b><span>" + esc(i.note) + "</span></div></div>";
    }).join("") + "</div>";
  }
  function viewToday() {
    var due = dueCompanies();
    var checked = CO.length - due.length;
    var news = newJobs();
    var closing = closingJobs();
    var icai = J.companies && J.companies.icai;
    var icaiJobs = (J.jobs || []).filter(function (j) { return j.source; });
    var step = nextStep();
    var today = new Date();
    var html = "";
    html += '<div class="page-head">' +
      '<div><p class="kicker">' + today.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) + "</p>" +
      '<h1>Hello' + (due.length ? ", " + due.length + " to check" : ", you are up to date") + "</h1></div>" +
      '<div class="progress" style="--p:' + pct(checked, CO.length) + '"><b>' + pct(checked, CO.length) + "%</b></div>" +
      "</div>";
    html += '<div class="card next">' +
      '<div class="next-body"><p class="kicker">' + esc(step.kicker) + "</p>" +
      '<h2>' + esc(step.title) + "</h2><p class=\"muted\">" + esc(step.sub) + "</p></div>" +
      '<div class="next-actions">' +
      (step.primary.href
        ? '<a class="btn" href="' + esc(step.primary.href) + '" target="_blank" rel="noopener noreferrer">' + esc(step.primary.label) + "</a>"
        : '<button class="btn" data-act="' + step.primary.act + '"' + (step.primary.to ? ' data-to="' + step.primary.to + '"' : "") + ' data-id="' + (step.primary.id || "") + '">' + esc(step.primary.label) + "</button>") +
      (step.secondary
        ? (step.secondary.href
            ? '<a class="btn ghost" href="' + esc(step.secondary.href) + '" target="_blank" rel="noopener noreferrer">' + esc(step.secondary.label) + "</a>"
            : '<button class="btn ghost" data-act="' + step.secondary.act + '"' + (step.secondary.to ? ' data-to="' + step.secondary.to + '"' : "") + ' data-id="' + (step.secondary.id || "") + '">' + esc(step.secondary.label) + "</button>")
        : "") +
      "</div></div>";
    html += '<div class="stats">' +
      stat(due.length, "to check", due.length > 0) +
      stat(checked, "up to date", false) +
      stat(news.length, "new", news.length > 0) +
      stat(icaiJobs.length, "ICAI notices", false) +
      "</div>";
    html += sectionHead("Where the data comes from", '<a class="link" href="#/sources">All sources</a>');
    html += sourceStrip();
    if (news.length) {
      html += sectionHead("New since your last visit", '<button class="link" data-act="goto" data-to="vacancies">See all</button>');
      html += '<div class="cards">' + news.slice(0, 3).map(jobCard).join("") + "</div>";
    }
    if (closing.length) {
      html += sectionHead("Closing this week");
      html += '<div class="cards">' + closing.slice(0, 2).map(jobCard).join("") + "</div>";
    }
    if (due.length) {
      html += sectionHead("To check", '<button class="link" data-act="goto" data-to="companies">All ' + due.length + "</button>");
      html += '<div class="rows">' + due.slice(0, 6).map(companyRow).join("") + "</div>";
      if (due.length > 6) html += '<p class="muted small">and ' + (due.length - 6) + " more in Companies.</p>";
    }
    return html;
  }

  /* ---------- Vacancies ---------- */
  var VTAB = "articleship";
  var VFILTER = { ncr: false, noloc: false, audit: false, fresh: false };
  var VSEARCH = { q: "", sort: "lead" };
  var VSORTS = [["lead", "NCR articleship first"], ["posted", "Newest post first"], ["read", "Recently read"], ["firm", "Firm A to Z"]];
  var ICAI_RECENT = true;
  var ICAI_SHOWN = 40;
  function boardJobs() {
    return allJobs().filter(isBoard).sort(function (a, b) { return (ms(b.posted) || 0) - (ms(a.posted) || 0); });
  }
  function recentBoardJobs() {
    var cut = Date.now() - 365 * 864e5;
    return boardJobs().filter(function (j) { return (ms(j.posted) || 0) >= cut; });
  }
  function vacancySets() {
    var jobs = allJobs();
    var companyJobs = jobs.filter(function (j) { return !isBoard(j); });
    return {
      /* The board is where most articleships are actually posted, so the
         articleship list carries the last 12 months of it. */
      articleship: companyJobs.filter(function (j) { return jobType(j) === "articleship"; })
        .concat(ICAI_RECENT ? recentBoardJobs() : boardJobs())
        .filter(function (j) { return jobType(j) === "articleship"; }).sort(byLead),
      it: companyJobs.filter(function (j) { return jobType(j) === "it"; }).sort(byNewest),
      ncr: companyJobs.filter(function (j) { return isNcr(j); }).sort(byLead),
      all: companyJobs.sort(byLead),
      board: (ICAI_RECENT ? recentBoardJobs() : boardJobs()).slice().sort(byLead),
      mine: jobs.filter(function (j) { return j.src === "mine"; }),
      saved: (S.shortlist || []).map(function (x) {
        var live = jobs.filter(function (j) { return j.id === x.id; })[0];
        return live ? Object.assign({}, live, { src: "auto", savedAt: x.savedAt })
                    : Object.assign({ src: "saved" }, x);
      }).sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); })
    };
  }
  function boardSummary() {
    var icai = J.companies && J.companies.icai;
    var all = boardJobs();
    var newest = all.length ? all[0].posted : "";
    var state;
    if (!icai) state = "The board has not been read yet.";
    else if (icai.status === "ok") state = "Read " + when(icai.checked) + " · " + all.length + " notices" + (newest ? ", newest " + newest : "") + ".";
    else state = "Could not be read " + when(icai.checked) + "." + (all.length ? " The notices below are kept from the last good read" + (icai.lastOk ? " at " + when(icai.lastOk) : "") + "." : " No earlier list is saved yet.");
    return state;
  }
  function viewVacancies() {
    var sets = vacancySets();
    var icai = J.companies && J.companies.icai;
    var boardAll = boardJobs();
    var q = VSEARCH.q.trim().toLowerCase();
    var rows = (sets[VTAB] || []).filter(function (j) {
      if (VFILTER.ncr && !isNcr(j)) return false;
      if (VFILTER.noloc && j.location) return false;
      if (VFILTER.audit && !auditEvidence(j)) return false;
      if (VFILTER.fresh && leadStatusOf(j.id)) return false;
      if (q && (String(j.company) + " " + String(j.title)).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    if (VSEARCH.sort === "firm") rows = rows.slice().sort(function (a, b) { return String(a.company).localeCompare(String(b.company)); });
    else if (VSEARCH.sort === "read") rows = rows.slice().sort(function (a, b) { return seenMs(b) - seenMs(a); });
    else if (VSEARCH.sort === "posted") rows = rows.slice().sort(function (a, b) { return (postedMs(b) - postedMs(a)) || (seenMs(b) - seenMs(a)); });
    var anyFilter = VFILTER.ncr || VFILTER.noloc || VFILTER.audit;
    var tabs = [
      { id: "articleship", label: "Articleship", n: sets.articleship.length },
      { id: "saved", label: "Shortlist", n: sets.saved.length },
      { id: "it", label: "Training", n: sets.it.length },
      { id: "board", label: "ICAI board", n: boardAll.length },
      { id: "all", label: "Firms", n: sets.all.length },
      { id: "mine", label: "Mine", n: sets.mine.length }
    ];
    var icaiSrc = J.companies && J.companies.icai;
    var boardInArts = sets.articleship.filter(isBoard).length;
    var ownInArts = sets.articleship.length - boardInArts;
    /* Each tab gets its own heading; a heading about articleship on the training
       or board tab reads as if the list were something it is not. */
    var headTitle, headSub;
    if (VTAB === "saved") {
      headTitle = sets.saved.length + (sets.saved.length === 1 ? " saved lead" : " saved leads");
      headSub = "Saved on this device only. A saved lead keeps its company, title, date and link even if the source goes quiet later.";
    } else if (VTAB === "it") {
      headTitle = sets.it.length + (sets.it.length === 1 ? " industrial training posting" : " industrial training postings");
      headSub = "Industrial training roles, kept separate from articleship. ICAI board notices are on their own tab." + (J.updated ? " Company pages last read " + rel(J.updated) + "." : "");
    } else if (VTAB === "board") {
      headTitle = boardAll.length + " ICAI board notices";
      headSub = "ICAI's own Northern India Regional Council board. " +
        (ICAI_RECENT ? recentBoardJobs().length + " posted in the last 12 months; " : "") +
        "each carries the date ICAI posted it, and Nerd has not confirmed any of them are still open.";
    } else if (VTAB === "all") {
      headTitle = sets.all.length + (sets.all.length === 1 ? " company posting" : " company postings");
      headSub = "Found on company careers pages" + (J.updated ? ", last read " + rel(J.updated) : ", not read yet") + ". ICAI board notices are on their own tab.";
    } else if (VTAB === "mine") {
      headTitle = sets.mine.length + (sets.mine.length === 1 ? " vacancy you added" : " vacancies you added");
      headSub = "Anything you spotted yourself, kept with the rest so the deadline shows up on Today.";
    } else {
      headTitle = sets.articleship.length + " articleship listings";
      headSub = (ownInArts
        ? ownInArts + " from company pages" + (J.updated ? ", checked " + rel(J.updated) : ", not checked yet") + "; " + boardInArts + " from ICAI's board"
        : "All " + boardInArts + " are ICAI board notices") +
        (icaiSrc && icaiSrc.checked ? ", read " + rel(icaiSrc.checked) : "") +
        ". Board notices carry the date ICAI posted them; Nerd has not confirmed any of them are still open.";
    }
    var html = '<div class="page-head"><div><p class="kicker">Vacancies</p><h1>' + headTitle + "</h1>" +
      '<p class="muted">' + headSub + "</p></div>" +
      '<button class="btn ghost sm" data-act="add-job">+ Add</button></div>';
    html += '<div class="seg" role="tablist">' + tabs.map(function (t) {
      return '<button role="tab" class="' + (t.id === "saved" ? "tab-saved" : "") + '" aria-selected="' + (VTAB === t.id) + '" data-act="vtab" data-id="' + t.id + '">' + esc(t.label) + " <b>" + t.n + "</b></button>";
    }).join("") + "</div>";
    html += '<div class="vsearch">' +
      '<input id="vq" type="search" placeholder="Search firm or role" aria-label="Search firm or role" value="' + esc(VSEARCH.q) + '">' +
      '<select id="vsort" aria-label="Sort the list">' + VSORTS.map(function (o) {
        return '<option value="' + o[0] + '"' + (VSEARCH.sort === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
      }).join("") + "</select></div>";
    var tabRows = sets[VTAB] || [];
    var chipCount = {
      ncr: tabRows.filter(isNcr).length,
      noloc: tabRows.filter(function (j) { return !j.location; }).length,
      audit: tabRows.filter(auditEvidence).length,
      fresh: tabRows.filter(function (j) { return !leadStatusOf(j.id); }).length
    };
    html += '<div class="chips" role="group" aria-label="Narrow the list">' + [
      ["ncr", "Delhi NCR only"],
      ["noloc", "Location not stated"],
      ["audit", "Statutory audit in title"],
      ["fresh", "Not marked yet"]
    ].map(function (c) {
      return '<button class="chip" aria-pressed="' + VFILTER[c[0]] + '" data-act="vfilter" data-id="' + c[0] + '">' + c[1] + ' <b class="n">' + chipCount[c[0]] + "</b></button>";
    }).join("") + "</div>";

    if (VTAB === "board") {
      html += '<div class="card note"><p><b>ICAI NIRC article vacancy board.</b> ' + esc(boardSummary()) + "</p>" +
        '<p class="muted small">ICAI\'s own Northern India Regional Council board, posted by CA firms in Delhi, Gurgaon, Noida and the rest of the region. The board is open to anyone, so a few entries are junk; check the firm before you apply.</p>' +
        '<div class="seg sm"><button aria-selected="' + ICAI_RECENT + '" data-act="icai-range" data-id="recent">Last 12 months <b>' + recentBoardJobs().length + "</b></button>" +
        '<button aria-selected="' + (!ICAI_RECENT) + '" data-act="icai-range" data-id="all">All notices <b>' + boardAll.length + "</b></button></div>" +
        '<div class="item-actions"><a class="btn sm ghost" href="' + esc(boardUrl()) + '" target="_blank" rel="noopener noreferrer">Open the board ↗</a></div></div>';
      if (!rows.length) {
        html += emptyState("▤", "No ICAI notices saved", "The board has not been read yet, or the last read failed and no earlier list is saved. Open the board with the button above.", "");
      } else {
        html += '<div class="cards">' + rows.slice(0, ICAI_SHOWN).map(jobCard).join("") + "</div>";
        if (rows.length > ICAI_SHOWN) {
          html += '<div class="more"><button class="btn ghost" data-act="icai-more">Show ' + Math.min(40, rows.length - ICAI_SHOWN) + " more of " + rows.length + "</button></div>";
        }
      }
      return html;
    }

    if (anyFilter && !rows.length) {
      html += '<div class="card note"><p><b>Nothing matches those filters.</b> ' +
        "No listing in this tab fits all the filters you picked. " +
        (VFILTER.audit ? "The specialty filter only matches a notice whose own title says statutory audit; Nerd does not guess a firm's specialty from its name. " : "") +
        '</p><div class="item-actions"><button class="btn sm" data-act="vclear">Clear the filters</button></div></div>';
      return html;
    }

    if (VTAB === "articleship" && !rows.length) {
      html += emptyState("✦", "No articleship opening from the company checks",
        "Only EY and Deloitte among the 6 CA firms can be read automatically, so open PwC, KPMG, Grant Thornton and BDO yourself. ICAI's board has " + recentBoardJobs().length + " notices from the last 12 months, which is where most articleships are posted.",
        '<button class="btn" data-act="vtab" data-id="board">See the ICAI board</button>');
    } else if (!rows.length) {
      html += emptyState("✦", "Nothing here from the last check",
        "That does not mean there is nothing. 32 of the 39 careers pages cannot be read automatically, so open them yourself.",
        '<button class="btn" data-act="goto" data-to="companies">Open companies</button>');
    } else {
      html += '<div class="cards">' + rows.map(jobCard).join("") + "</div>";
    }
    return html;
  }
  function boardUrl() {
    var s = (DATA.sources || []).filter(function (x) { return x.id === "icai"; })[0];
    return s ? s.url : "https://nirc.icai.org/articlevacancy/viewdata.php";
  }

  /* ---------- Companies ---------- */
  var CFILTER = { tier: 0, city: "All", type: "all", q: "", sort: "best" };
  function viewCompanies() {
    var cities = ["All", "Gurgaon", "Delhi", "Noida"];
    var rows = CO.filter(function (c) {
      if (CFILTER.tier && c.tier !== CFILTER.tier) return false;
      if (CFILTER.city !== "All" && c.city.toLowerCase().indexOf(CFILTER.city.toLowerCase()) < 0) return false;
      if (CFILTER.q && (c.name + " " + c.city).toLowerCase().indexOf(CFILTER.q.toLowerCase()) < 0) return false;
      return true;
    });
    rows.sort(function (a, b) {
      if (CFILTER.sort === "name") return a.name.localeCompare(b.name);
      if (CFILTER.sort === "salary") return (b.salaryNum || 0) - (a.salaryNum || 0) || a.name.localeCompare(b.name);
      if (CFILTER.sort === "due") return (lastCheck(a) || 0) - (lastCheck(b) || 0);
      return a.tier - b.tier || (b.salaryNum || 0) - (a.salaryNum || 0) || a.name.localeCompare(b.name);
    });
    var html = '<div class="page-head"><div><p class="kicker">Companies</p><h1>' + rows.length + " of " + CO.length + "</h1>" +
      '<p class="muted">Every careers link here was opened and checked by hand on 18 Dec 2026.</p></div></div>';
    html += '<div class="toolbar">' +
      '<input class="search" id="cq" type="search" placeholder="Search company or city" value="' + esc(CFILTER.q) + '" autocomplete="off">' +
      '<select id="csort" class="select">' +
      ["best:Best", "name:A to Z", "salary:Salary", "due:Due"].map(function (o) {
        var p = o.split(":");
        return '<option value="' + p[0] + '"' + (CFILTER.sort === p[0] ? " selected" : "") + ">" + p[1] + "</option>";
      }).join("") + "</select></div>";
    html += '<div class="chips">' +
      [{ v: 0, l: "All" }, { v: 5, l: "CA firms" }, { v: 1, l: "Best" }, { v: 2, l: "Good" }].map(function (t) {
        return '<button class="chip" aria-pressed="' + (CFILTER.tier === t.v) + '" data-act="ctier" data-id="' + t.v + '">' + t.l + "</button>";
      }).join("") +
      cities.map(function (c) {
        return '<button class="chip" aria-pressed="' + (CFILTER.city === c) + '" data-act="ccity" data-id="' + c + '">' + (c === "All" ? "All cities" : c) + "</button>";
      }).join("") + "</div>";
    html += rows.length ? '<div class="rows">' + rows.map(companyRow).join("") + "</div>"
      : emptyState("⌕", "Nothing matches", "Try a different name, tier or city.", '<button class="btn ghost" data-act="cclear">Clear filters</button>');
    return html;
  }

  /* ---------- Notices (official updates) ---------- */
  var UFILTER = "all";
  function updateItems() {
    var items = (U.items || []).slice();
    if (LIVE.itd && LIVE.itd.length) {
      var have = {};
      items.forEach(function (i) { have[i.id] = true; });
      LIVE.itd.forEach(function (i) { if (!have[i.id]) items.push(Object.assign({ live: true }, i)); });
    }
    return items.sort(function (a, b) {
      var d = String(b.date || "").localeCompare(String(a.date || ""));
      return d || (a.stale ? 1 : 0) - (b.stale ? 1 : 0);
    });
  }
  function sourceState(k) {
    var src = U.sources[k] || {};
    if (k === "itd" && LIVE.itd) return { ok: true, text: "read by this app " + rel(LIVE.itdAt) };
    if (src.status === "ok") return { ok: true, text: "read " + when(src.checked) };
    if (src.status === "unreadable") return { ok: false, text: "could not be read " + when(src.checked) };
    if (src.status === "manual") return { ok: false, text: "cannot be read automatically" };
    return { ok: false, text: "not checked yet" };
  }
  function viewUpdates() {
    var items = updateItems();
    var rows = items.filter(function (i) { return UFILTER === "all" || i.source === UFILTER; });
    var okCount = SRC_ORDER.filter(function (k) { return (U.sources[k] || {}).status === "ok"; }).length;
    var html = '<div class="page-head"><div><p class="kicker">Notices</p><h1>' + okCount + " of 3 official sources readable</h1>" +
      '<p class="muted">' + (U.updated ? "Last scheduled check " + when(U.updated) + "." : "No check has run yet.") + " Only official pages are read: CBIC, the Income Tax e-filing portal and MCA.</p></div></div>";
    html += '<div class="cards src-cards">' + SRC_ORDER.map(function (k) {
      var src = U.sources[k] || {};
      var st = sourceState(k);
      var kept = items.filter(function (i) { return i.source === k; }).length;
      var detail;
      if (st.ok) detail = kept + " notices" + (src.newest ? " · newest " + dNice(src.newest) : "");
      else if (src.status === "unreadable") detail = kept ? kept + " kept from " + when(src.lastOk || src.checked) : "no earlier list saved";
      else detail = src.why || "open the page yourself";
      return '<div class="card src-card">' +
        '<div class="src-head">' + sourceDot(st.ok ? "ok" : "bad") + "<b>" + esc(SRC_NAME[k]) + "</b></div>" +
        '<p class="muted small">' + esc(st.text) + " · " + esc(detail) + "</p>" +
        '<div class="src-actions">' +
        (k === "itd" ? '<button class="btn xs ghost" data-act="live-itd">Check now</button>' : "") +
        '<a class="btn xs ghost" href="' + esc(src.url || "#") + '" target="_blank" rel="noopener noreferrer">Open ↗</a>' +
        "</div></div>";
    }).join("") + "</div>";
    html += '<div class="chips">' + [{ v: "all", l: "All" }, { v: "gst", l: "GST" }, { v: "itd", l: "Income Tax" }].map(function (f) {
      return '<button class="chip" aria-pressed="' + (UFILTER === f.v) + '" data-act="ufilter" data-id="' + f.v + '">' + f.l + "</button>";
    }).join("") + "</div>";
    if (!rows.length) {
      var failed = UFILTER !== "all" && (U.sources[UFILTER] || {}).status === "unreadable";
      html += emptyState("▤", failed ? "This portal could not be read" : "Nothing here yet",
        failed ? "The last check could not open it, and no earlier list is saved. Open it with the button above." : "The check may not have run, or that portal could not be read.",
        "");
    } else {
      html += '<div class="cards">' + rows.map(function (i) {
        var src = U.sources[i.source] || {};
        var stale = !!(i.stale || src.status === "unreadable");
        var fresh = ms(i.seen) > S.seenUpdates && !stale;
        var badges = "";
        if (i.live) badges += badge("Live read", "new");
        if (fresh) badges += badge("New", "new");
        if (stale) badges += badge("Kept, not re-read", "warn");
        var note = "";
        if (i.live) note = "Read by this app from the Income Tax page " + rel(LIVE.itdAt) + ".";
        else if (stale) note = "Kept from the last good read" + (src.lastOk ? " on " + when(src.lastOk) : "") + ". " + SRC_NAME[i.source] + " could not be read" + (src.checked ? " at " + when(src.checked) : "") + ".";
        return '<article class="card notice">' +
          '<div class="job-top"><div class="job-co">' + esc(SRC_NAME[i.source] || i.sourceName) + "</div>" +
          '<div class="job-when">' + esc(dNice(i.date)) + "</div></div>" +
          '<h3 class="job-title">' + esc(i.title) + "</h3>" +
          (badges ? '<div class="badges">' + badges + "</div>" : "") +
          (note ? '<p class="job-meta">' + esc(note) + "</p>" : "") +
          '<div class="job-actions"><a class="btn sm ghost" href="' + esc(i.url) + '" target="_blank" rel="noopener noreferrer">Open ↗</a></div></article>';
      }).join("") + "</div>";
    }
    return html;
  }

  /* ---------- Sources ---------- */
  function companyReaderCount() { return CO.filter(function (c) { return c.auto; }).length; }
  function sourceCatalog() {
    var icai = J.companies && J.companies.icai;
    var st = J.companies || {};
    var configured = [], okNow = [], failedNow = [], hand = [];
    CO.forEach(function (c) {
      var state = (st[c.id] || {}).status;
      if (c.auto) configured.push(c.name);
      if (state === "ok") okNow.push(c.name);
      else if (state === "unreadable") failedNow.push(c.name);
      else if (!c.auto) hand.push(c.name);
    });
    /* What is configured and what worked on the last run are separate facts,
       so the page states both instead of implying a reader never existed. */
    var careersDetail = !J.updated
      ? configured.length + " have a reader, but no scheduled check has run yet."
      : configured.length + " have a reader. " +
        (okNow.length ? "Read on the last run: " + okNow.join(", ") + ". " : "None read on the last run. ") +
        (failedNow.length ? "Reader failed on the last run: " + failedNow.join(", ") + ", postings kept from the last good read. " : "") +
        (hand.length ? "No reader, opened by hand: " + hand.length + " firms." : "");
    var careersStatus = !J.updated ? "Not run yet" : okNow.length + " of " + configured.length + " readers ok";
    return [
      { id: "careers", name: "Company careers pages", gives: "Articleship and industrial training postings at " + CO.length + " Delhi NCR companies", mode: "scheduled", detail: careersDetail, statusText: careersStatus, at: J.updated, ok: !!J.updated, link: "#/companies" },
      { id: "icai", name: "ICAI NIRC vacancy board", gives: "Article assistant and articleship notices from CA firms across the region", mode: "scheduled", detail: icai && icai.status === "ok" ? "Read " + when(icai.checked) + ", " + (boardJobs().length) + " notices kept, newest " + (boardJobs()[0] || {}).posted + "." : "Last read failed" + (icai && icai.lastOk ? "; showing the list from " + when(icai.lastOk) : "") + ".", at: icai && icai.checked, ok: !!(icai && icai.status === "ok"), link: boardUrl() },
      { id: "itd", name: "Income Tax e-filing portal", gives: "CBDT notifications and circulars", mode: "scheduled+live", detail: "The only official source this app may read directly in the browser, so it can also refresh while you have the Notices tab open.", at: (U.sources.itd || {}).checked, ok: (U.sources.itd || {}).status === "ok", link: (U.sources.itd || {}).url },
      { id: "gst", name: "CBIC Tax Information portal", gives: "GST notifications and circulars", mode: "manual", detail: "The portal builds its list in the browser and its data service answers only with a login, so a scheduled job cannot read it. The last list that was read is kept and labelled.", at: (U.sources.gst || {}).checked, ok: false, link: (U.sources.gst || {}).url },
      { id: "mca", name: "MCA circulars", gives: "Ministry of Corporate Affairs circulars", mode: "manual", detail: "Refuses automated requests and builds its list in the browser. Open it yourself.", at: (U.sources.mca || {}).checked, ok: false, link: (U.sources.mca || {}).url },
      { id: "other", name: "CA Monk, My Student Club", gives: "Community sites he added for context", mode: "manual", detail: "Not checked by Nerd. Links only.", at: null, ok: false, link: "#/settings" }
    ];
  }
  var MODE_LABEL = { scheduled: "Scheduled", "scheduled+live": "Scheduled + in-app", manual: "Manual" };
  function viewSources() {
    var list = sourceCatalog();
    var html = '<div class="page-head"><div><p class="kicker">Sources</p><h1>What Nerd reads, and how</h1>' +
      '<p class="muted">Every source in one place, with how it updates and when it was last read.</p></div></div>';
    html += '<div class="card note"><p><b>How updating works.</b> A GitHub Action runs four times a day (7:30 am, 1:30 pm, 7:30 pm, 1:30 am IST) and writes the two data files. GitHub\'s scheduler can run late, and a run can fail, so treat those times as "about". While this page is open it re-reads the data files every few minutes: that is a refresh of what the checker last wrote, not a new read of the source. Income Tax is the one source this app can read itself, and only when you tap Check now.</p></div>';
    html += '<div class="table-wrap"><table class="table"><thead><tr><th>Source</th><th>How it updates</th><th>Last read</th><th>Status</th><th></th></tr></thead><tbody>' +
      list.map(function (s) {
        return "<tr><td><b>" + esc(s.name) + "</b><br><span class=\"muted small\">" + esc(s.gives) + "</span></td>" +
          '<td><span class="pill ' + (s.mode === "manual" ? "manual" : "auto") + '">' + MODE_LABEL[s.mode] + "</span><br><span class=\"muted small\">" + esc(s.detail) + "</span></td>" +
          "<td>" + (s.at ? esc((s.ok ? "read " : "tried ") + rel(s.at)) : "—") + "</td>" +
          '<td><span class="status ' + (s.ok ? "ok" : "bad") + '">' + esc(s.statusText || (s.ok ? "Working" : "Manual")) + "</span></td>" +
          '<td><a class="link" href="' + esc(s.link || "#") + '"' + (String(s.link).indexOf("http") === 0 ? ' target="_blank" rel="noopener noreferrer"' : "") + ">Open</a></td></tr>";
      }).join("") + "</tbody></table></div>";
    html += '<div class="card note"><p><b>What would make it faster.</b> There is no push or webhook from any of these sources, so nothing can arrive the second it is published. A faster schedule is possible, but it is your call and it does not guarantee a maximum delay. True phone notifications need a small server that watches the sources and holds your device subscription.</p></div>';
    return html;
  }

  /* ---------- Settings ---------- */
  function viewSettings() {
    var bytes = 0;
    try { bytes = (localStorage.getItem(STORE) || "").length; } catch (e) {}
    return '<div class="page-head"><div><p class="kicker">Settings</p><h1>Your Nerd</h1></div></div>' +
      '<div class="card"><h3>Install</h3><p class="muted small" id="installHint">Install Nerd so it opens like an app and works offline.</p>' +
      '<button class="btn sm" id="installBtn2" hidden>Install Nerd</button></div>' +
      '<div class="card"><h3>Checking</h3>' +
      '<label class="field"><span>Ask me to re-check a company after</span><select id="setInterval">' +
      ["1:1 day", "3:3 days", "7:7 days"].map(function (o) { var p = o.split(":"); return '<option value="' + p[0] + '"' + (S.interval === +p[0] ? " selected" : "") + ">" + p[1] + "</option>"; }).join("") +
      "</select></label>" +
      '<label class="field"><span>Extra vacancy feed (optional)</span><input id="setFeed" type="url" inputmode="url" placeholder="https://raw.githubusercontent.com/…/jobs.json" value="' + esc(S.feedUrl) + '"></label>' +
      '<p class="muted small" id="feedNote">' + (S.feedUrl ? "Feed saved." : "Not set. The app reads jobs.json from this site.") + "</p></div>" +
      '<div class="card"><h3>Your data</h3>' +
      '<p class="muted small">Checks, statuses, notes and your own vacancies are saved in this browser only. ' + (bytes ? Math.round(bytes / 1024) + " KB stored." : "") + "</p>" +
      '<div class="item-actions"><button class="btn sm ghost" data-act="backup">Show backup</button>' +
      '<button class="btn sm ghost" data-act="restore">Restore from text</button></div>' +
      '<textarea id="backupBox" class="ta" rows="6" hidden placeholder="Paste a backup here, then tap Save"></textarea>' +
      '<button class="btn sm" id="saveRestore" hidden>Save this backup</button></div>' +
      (Array.isArray(DATA.sites) && DATA.sites.length
        ? '<div class="card"><h3>Other websites</h3><ul class="list">' + DATA.sites.map(function (w) {
            return '<li><a href="' + esc(w.url) + '" target="_blank" rel="noopener noreferrer">' + esc(w.name) + " ↗</a> " + esc(w.desc || "") + "</li>";
          }).join("") + "</ul></div>"
        : "") +
      '<div class="card"><h3>What Nerd can and cannot do</h3><ul class="list">' +
      "<li>" + companyReaderCount() + " of the " + CO.length + " careers pages have a reader that has been tested against the live site. The rest open in your browser and you mark them yourself.</li>" +
      "<li>ICAI's board is read on the same schedule. It is open to anyone, so a few entries are junk.</li>" +
      "<li>GST and MCA cannot be read by a scheduled job. When a read fails, the last list is kept with its dates and labelled.</li>" +
      "<li>Nothing is sent to any company from here. You apply yourself.</li>" +
      "<li>Data version " + esc(DATA.updated || "") + ". App data lives in this browser, so use a backup before changing phones.</li>" +
      "</ul></div>" +
      '<p class="muted small center">Built for Yash. Sources: company careers pages, ICAI, Income Tax, CBIC, MCA.</p>';
  }

  /* ---------- drawer ---------- */
  function openDrawer(title, html) {
    $("#drawerTitle").textContent = title;
    $("#drawerBody").innerHTML = html;
    $("#drawer").hidden = false;
    document.body.classList.add("locked");
  }
  function closeDrawer() {
    $("#drawer").hidden = true;
    document.body.classList.remove("locked");
  }
  function companySheet(id) {
    var c = BY_ID[id];
    if (!c) return;
    var url = careersUrl(c);
    var st = S.status[id] || "";
    var html = '<p class="muted small">' + esc(c.city) + (c.salary ? " · " + esc(c.salary) : "") + " · " + esc(typeLabel(c)) + "</p>" +
      (c.careersNote ? '<p class="job-meta">' + esc(c.careersNote) + "</p>" : "") +
      (c.note ? '<p class="job-meta">' + esc(c.note) + "</p>" : "") +
      '<p class="muted small">Last checked: ' + (lastCheck(c) ? rel(lastCheck(c)) : "never") + "</p>" +
      '<div class="item-actions">' +
      (url ? '<a class="btn sm" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Open careers ↗</a>' : "") +
      '<button class="btn sm ghost" data-act="check" data-id="' + id + '">Mark checked</button></div>' +
      '<p class="micro">Where you stand</p><div class="seg sm wrap">' +
      STATUS_LIST.map(function (s) { return '<button aria-selected="' + (st === s) + '" data-act="status" data-id="' + id + '" data-status="' + s + '">' + STATUS_LABEL[s] + "</button>"; }).join("") + "</div>" +
      '<label class="field"><span>Careers link</span><input id="cUrl" type="url" inputmode="url" value="' + esc(url) + '" placeholder="https://"></label>' +
      '<label class="field"><span>Note</span><textarea id="cNote" class="ta" rows="3" placeholder="Recruiter, referral, what they said">' + esc(S.notes[id] || "") + "</textarea></label>" +
      '<button class="btn wide" data-act="save-company" data-id="' + id + '">Save</button>';
    openDrawer(c.name, html);
  }
  function addJobSheet() {
    var opts = CO.map(function (c) { return '<option value="' + esc(c.name) + '">' + esc(c.name) + "</option>"; }).join("");
    openDrawer("Add a vacancy", '<p class="muted small">Anything you spot yourself: a LinkedIn post, a college notice, a firm\'s own page.</p>' +
      '<label class="field"><span>Company</span><select id="vCo">' + opts + '<option value="__other">Other</option></select></label>' +
      '<label class="field" id="vOtherWrap" hidden><span>Company name</span><input id="vOther" placeholder="Firm name"></label>' +
      '<label class="field"><span>Role</span><input id="vTitle" placeholder="e.g. Article Assistant, Statutory Audit"></label>' +
      '<label class="field"><span>Type</span><select id="vType"><option value="articleship">Articleship</option><option value="it">Industrial training</option></select></label>' +
      '<label class="field"><span>Last date to apply</span><input id="vDeadline" type="date"></label>' +
      '<label class="field"><span>Link</span><input id="vUrl" type="url" inputmode="url" placeholder="https://"></label>' +
      '<button class="btn wide" data-act="save-job">Save vacancy</button>');
    $("#vCo").addEventListener("change", function () { $("#vOtherWrap").hidden = this.value !== "__other"; });
  }

  /* ---------- router ---------- */
  var ROUTES = {
    today: { title: "Today", view: viewToday },
    vacancies: { title: "Vacancies", view: viewVacancies },
    companies: { title: "Companies", view: viewCompanies },
    updates: { title: "Notices", view: viewUpdates },
    sources: { title: "Sources", view: viewSources },
    settings: { title: "Settings", view: viewSettings }
  };
  function routeName() {
    var h = String(location.hash || "").replace(/^#\/?/, "").split("?")[0];
    return ROUTES[h] ? h : "today";
  }
  var CURRENT = "today";
  function go(name) {
    if (location.hash === "#/" + name) { render(); return; }
    location.hash = "#/" + name;
  }
  function freshness() {
    var el = $("#fresh");
    if (!el) return;
    if (!J.loaded && !U.loaded) { el.textContent = "Loading"; el.className = "fresh"; return; }
    /* The time the checker last read the sources. A page load only re-reads the
       two data files, so it must not be shown as fresh data. */
    var at = ms(J.updated);
    var failed = (U.sources.gst || {}).status === "unreadable";
    el.className = "fresh" + (failed ? " warn" : "");
    el.textContent = at ? "Sources read " + rel(at) : "No data yet";
    el.title = at ? "The scheduled checker last read the sources " + rel(at) + ". Opening or refreshing this page does not re-read them." : "No data file read yet";
  }
  function navCounts() {
    var newCount = newJobs().length;
    var updCount = updateItems().filter(function (i) { return ms(i.seen) > S.seenUpdates; }).length;
    $$("[data-count]").forEach(function (b) {
      var k = b.getAttribute("data-count");
      var n = k === "vacancies" ? newCount : k === "updates" ? updCount : 0;
      b.textContent = n ? String(n) : "";
      b.hidden = !n;
    });
  }
  function keepTabVisible() {
    var sel = $('[role="tab"][aria-selected="true"]');
    if (sel && sel.scrollIntoView) { try { sel.scrollIntoView({ block: "nearest", inline: "center" }); } catch (e) {} }
  }
  function render() {
    markFeedsLoaded();
    var name = routeName();
    CURRENT = name;
    $("#topTitle").textContent = ROUTES[name].title;
    $("#view").innerHTML = ROUTES[name].view();
    $$("[data-route]").forEach(function (a) {
      var on = a.getAttribute("data-route") === name;
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    freshness();
    navCounts();
    var note = $("#railNote");
    if (note) note.textContent = J.updated ? "Data " + rel(J.updated) : "";
    if (name === "companies") bindCompanyInputs();
    if (name === "vacancies") keepTabVisible();
  }
  function bindCompanyInputs() {
    var q = $("#cq"), sort = $("#csort");
    if (q) q.addEventListener("input", function () { CFILTER.q = this.value; render(); var n = $("#cq"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } });
    if (sort) sort.addEventListener("change", function () { CFILTER.sort = this.value; render(); });
  }

  /* ---------- Income Tax, read by this app ---------- */
  function isoFromDate(s) {
    var m = String(s || "").match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
    if (!m) return "";
    var months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    var mo = months[m[2].slice(0, 3).toLowerCase()];
    if (!mo) return "";
    return m[3] + "-" + String(mo).padStart(2, "0") + "-" + m[1].padStart(2, "0");
  }
  function parseITD(html) {
    var doc = new DOMParser().parseFromString(html, "text/html");
    var rows = Array.prototype.slice.call(doc.querySelectorAll(".views-row"));
    var out = [];
    rows.forEach(function (row) {
      var d = row.querySelector(".up-date");
      var p = row.querySelector("p");
      var a = row.querySelector("a");
      var date = isoFromDate(d && d.textContent);
      var title = (p && p.textContent || "").replace(/\s+/g, " ").trim();
      if (!date || title.length < 15) return;
      var url = (a && a.getAttribute("href")) || "https://www.incometax.gov.in/iec/foportal/latest-news";
      url = url.replace(/###$/, "");
      var id = "itd:" + (date + "|" + title).replace(/[^a-z0-9]+/gi, "-").slice(-80);
      out.push({ id: id, source: "itd", sourceName: "Income Tax", title: title.slice(0, 240), date: date, url: url, seen: new Date().toISOString() });
    });
    return out;
  }
  function checkITD() {
    if (LIVE.itdBusy) return;
    LIVE.itdBusy = true;
    toast("Reading the Income Tax page…");
    fetch("https://www.incometax.gov.in/iec/foportal/latest-news", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
      .then(function (html) {
        var items = parseITD(html);
        if (!items.length) throw new Error("no notices found in the page");
        LIVE.itd = items;
        LIVE.itdAt = Date.now();
        LIVE.itdError = "";
        toast(items.length + " notices read from the Income Tax page");
      })
      .catch(function (e) {
        LIVE.itdError = String((e && e.message) || e);
        toast("Could not read the Income Tax page. Open it yourself.");
      })
      .then(function () { LIVE.itdBusy = false; render(); });
  }

  /* ---------- actions ---------- */
  function markChecked(id) {
    S.checks[id] = Date.now();
    save();
    render();
    toast((BY_ID[id] || {}).name + " marked checked");
  }
  function onClick(e) {
    var t = e.target.closest("[data-act]");
    if (!t) {
      if (e.target.id === "drawer") closeDrawer();
      return;
    }
    var act = t.getAttribute("data-act");
    var id = t.getAttribute("data-id");
    var to = t.getAttribute("data-to");
    switch (act) {
      case "goto": go(to); return;
      case "vtab": VTAB = id; ICAI_SHOWN = 40; render(); return;
      case "vfilter": VFILTER[id] = !VFILTER[id]; render(); return;
      case "vclear": VFILTER = { ncr: false, noloc: false, audit: false, fresh: false }; VSEARCH = { q: "", sort: "lead" }; render(); return;
      case "save-job": toggleSave(id); render(); toast(isSaved(id) ? "Saved to your shortlist" : "Removed from your shortlist"); return;
      case "icai-range": ICAI_RECENT = id === "recent"; ICAI_SHOWN = 40; render(); return;
      case "icai-more": ICAI_SHOWN += 40; render(); return;
      case "ufilter": UFILTER = id; render(); return;
      case "live-itd": checkITD(); return;
      case "ctier": CFILTER.tier = Number(id); render(); return;
      case "ccity": CFILTER.city = id; render(); return;
      case "cclear": CFILTER = { tier: 0, city: "All", type: "all", q: "", sort: "best" }; render(); return;
      case "company": companySheet(id); return;
      case "open-careers": S.checks[id] = Date.now(); save(); return;
      case "check": markChecked(id); if (!$("#drawer").hidden) companySheet(id); return;
      case "status":
        S.status[id] = t.getAttribute("data-status");
        save(); render(); companySheet(id); return;
      case "save-company": {
        var u = ($("#cUrl") || {}).value || "";
        var n = ($("#cNote") || {}).value || "";
        if (u.trim()) S.careers[id] = u.trim(); else delete S.careers[id];
        if (n.trim()) S.notes[id] = n.trim(); else delete S.notes[id];
        save(); closeDrawer(); render(); toast("Saved"); return;
      }
      case "add-job": addJobSheet(); return;
      case "save-job": {
        var co = $("#vCo").value === "__other" ? ($("#vOther").value || "").trim() : $("#vCo").value;
        var title = ($("#vTitle").value || "").trim();
        if (!co || !title) { toast("Add a company and a role"); return; }
        var match = CO.filter(function (c) { return c.name === co; })[0];
        S.manual.push({
          id: "m" + Date.now(), company: co, title: title, type: $("#vType").value,
          deadline: $("#vDeadline").value || "", url: ($("#vUrl").value || "").trim(),
          location: match ? match.city : "", found: Date.now()
        });
        save(); closeDrawer(); render(); toast("Vacancy saved"); return;
      }
      case "del-job":
        S.manual = (S.manual || []).filter(function (j) { return j.id !== id; });
        save(); render(); toast("Removed"); return;
      case "close-drawer": closeDrawer(); return;
      case "backup": {
        var box = $("#backupBox");
        box.hidden = false; box.value = JSON.stringify(S); box.select();
        toast("Backup text ready. Copy it somewhere safe."); return;
      }
      case "restore": {
        var b = $("#backupBox");
        b.hidden = false; b.value = ""; b.placeholder = "Paste your backup here, then tap Save this backup";
        $("#saveRestore").hidden = false; b.focus(); return;
      }
    }
  }
  function saveRestore() {
    try {
      var p = JSON.parse($("#backupBox").value);
      Object.keys(DEFAULTS).forEach(function (k) { if (p[k] !== undefined) S[k] = p[k]; });
      save(); render();
      $("#backupBox").hidden = true; $("#saveRestore").hidden = true;
      toast("Backup restored");
    } catch (e) { toast("That text is not a Nerd backup"); }
  }
  function bindSettings() {
    var iv = $("#setInterval");
    if (iv) iv.addEventListener("change", function () { S.interval = Number(this.value); save(); render(); toast("Re-check every " + S.interval + " days"); });
    var fd = $("#setFeed");
    if (fd) fd.addEventListener("change", function () { S.feedUrl = this.value.trim(); save(); loadFeeds(); render(); });
    var sr = $("#saveRestore");
    if (sr) sr.addEventListener("click", saveRestore);
  }

  /* ---------- boot ---------- */
  function scheduleRefresh() {
    setInterval(function () {
      if (document.visibilityState === "visible" && Date.now() - LIVE.fetchedAt > 4 * 60000) loadFeeds();
    }, 5 * 60000);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && Date.now() - LIVE.fetchedAt > 60000) loadFeeds();
    });
  }
  var deferredInstall = null;
  function boot() {
    if (!location.hash) location.hash = "#/today";
    document.addEventListener("click", onClick);
    document.addEventListener("change", function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      if (t.getAttribute("data-act") === "lead-status") {
        setLeadStatus(t.getAttribute("data-id"), t.value);
        render();
        toast(t.value ? "Marked " + statusLabel(t.value).toLowerCase() : "Status cleared");
      }
      if (t.id === "vsort") { VSEARCH.sort = t.value; render(); }
    });
    document.addEventListener("input", function (e) {
      if (e.target && e.target.id === "vq") {
        VSEARCH.q = e.target.value;
        render();
        var n = $("#vq");
        if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
      }
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeDrawer(); });
    /* Keyboard: Enter or Space on a row or card behaves like a click. */
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var tag = (e.target.tagName || "").toLowerCase();
      if (tag === "button" || tag === "a" || tag === "input" || tag === "textarea" || tag === "select") return;
      var t = e.target.closest && e.target.closest('[role="button"]');
      if (!t) return;
      e.preventDefault();
      t.click();
    });
    window.addEventListener("hashchange", function () {
      var leaving = CURRENT;
      if (leaving === "vacancies" && routeName() !== "vacancies") { S.seenJobs = Date.now(); save(); }
      if (leaving === "updates" && routeName() !== "updates") { S.seenUpdates = Date.now(); save(); }
      render();
      window.scrollTo(0, 0);
    });
    $("#refreshBtn").addEventListener("click", function () { loadFeeds(); toast("Checking the data files…"); });
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault(); deferredInstall = e;
      ["#installBtn", "#installBtn2"].forEach(function (s) { var b = $(s); if (b) b.hidden = false; });
    });
    document.addEventListener("click", function (e) {
      if (e.target.id === "installBtn" || e.target.id === "installBtn2") {
        if (!deferredInstall) { toast("Use your browser menu: Add to Home screen"); return; }
        deferredInstall.prompt(); deferredInstall = null;
      }
    });
    window.addEventListener("appinstalled", function () { ["#installBtn", "#installBtn2"].forEach(function (s) { var b = $(s); if (b) b.hidden = true; }); });
    var standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    var hint = $("#installHint");
    if (hint) hint.textContent = standalone ? "Nerd is installed on this device." : /iphone|ipad|ipod/i.test(navigator.userAgent) ? "On iPhone or iPad: open this page in Safari, Share, then Add to Home Screen." : "Install Nerd so it opens like an app and works offline.";
    render();
    loadFeeds();
    scheduleRefresh();
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
    }
  }
  var origRender = render;
  render = function () { origRender(); if (routeName() === "settings") bindSettings(); };
  boot();
})();
