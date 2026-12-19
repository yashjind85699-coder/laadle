/* Nerd: articleship and industrial training tracker.
   Static site, no build step. Reads jobs.json and updates.json, which the GitHub
   checker writes on a schedule, and keeps his own checks, statuses and notes in
   this browser only. */
(function () {
  "use strict";

  var DATA = globalThis.LAADLE_DATA || { companies: [], sources: [], sites: [] };
  var CO = DATA.companies || [];
  var BY_ID = {};
  /* Companies whose mark is in assets/logos/ (filled in from what was fetched). */
  /* Logos fetched from each company's own site (apple-touch-icon or favicon,
     kept only where the mark still reads at 26px). Everything else falls back
     to the initials monogram. */
  var LOGO = {"citi": 1, "barclays": 1, "microsoft": 1, "hsbc": 1, "blinkit": 1, "airtel": 1, "avery-dennison": 1, "dbs": 1, "mizuho": 1, "aditya-birla-finance": 1, "consilio": 1, "payu": 1, "signify": 1, "reckitt": 1, "cardekho": 1, "cars24": 1, "fti": 1, "ht": 1, "ipv": 1, "indigo": 1, "lenskart": 1, "pepsico": 1, "schneider": 1, "tata-1mg": 1, "dabur": 1, "paytm": 1, "reliance-met": 1, "urban-company": 1, "world-bank": 1, "deloitte": 1, "pwc": 1, "ey": 1, "grant-thornton": 1, "bdo": 1, "kpmg": 1};
  // Wordmarks keep their own aspect ratio: a square tile would shrink them to mush.
  /* Same height as every other tile, wider box: KPMG is a wordmark. */
  var WIDE = { "kpmg": [51, 36] };
  CO.forEach(function (c) { BY_ID[c.id] = c; });

  var STORE = "laadle.v1";          /* unchanged, so an existing install keeps its data */
  var DEFAULTS = {
    interval: 3,
    checks: {},
    status: {},
    notes: {},
    followup: {},
    careers: {},
    manual: [],
    feedUrl: "",
    seenJobs: 0,
    seenUpdates: 0,
    selCompany: "",       /* the company open in the Companies panel */
    shortlist: [],         /* saved leads, each a small snapshot */
    leadStatus: {},        /* where each lead stands, by job id */
    lastBackup: 0,         /* when he last saved a backup, for the reminder */
    stars: {},             /* companies he pinned to the top */
    bookmarks: {},         /* notices he kept */
    theme: "",             /* "", "light" or "dark"; empty follows the device */
    applied: {},           /* company id -> { date: "2026-12-12", to: "hr@firm.com" } */
    replies: {},           /* company id -> [{ date, note }] */
    interviews: {},        /* company id -> [{ date, note }] */
    caps: {},              /* company id -> { max: attempts allowed, req: other requirement } */
    attempts: { g1: 0, g2: 0 }   /* his own CA Inter attempts, per group */
  };
  var S = load();
  /* One change back, kept apart from the main store so a backup never carries
     it. Survives a reload, so the way back is still there after the toast. */
  var UNDO_KEY = "laadle.undo.v1";
  var UNDO = loadUndo();
  if (!Array.isArray(S.shortlist)) { S.shortlist = []; save(); }
  ["applied", "replies", "interviews", "caps"].forEach(function (k) {
    if (!S[k] || typeof S[k] !== "object" || Array.isArray(S[k])) S[k] = {};
  });
  if (!S.attempts || typeof S.attempts !== "object") S.attempts = { g1: 0, g2: 0 };

  var J = { updated: null, companies: {}, jobs: [], loaded: false };
  var U = { updated: null, sources: {}, items: [], loaded: false };
  var LIVE = { itd: null, itdAt: 0, itdError: "", fetchedAt: 0, busy: false };

  var STATUS_LABEL = { watching: "Watching", applied: "Applied", interview: "Interview", offer: "Offer", nothiring: "Not hiring" };
  var STATUS_LIST = ["watching", "applied", "interview", "offer", "nothiring"];
  var TIER = { 1: "Best", 2: "Good", 5: "CA firm" };
  var SRC_NAME = { icai: "ICAI", gst: "GST and CBIC", itd: "Income Tax", mca: "MCA" };
  var SRC_ORDER = ["icai", "itd", "gst", "mca"];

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
  function loadUndo() {
    try { return JSON.parse(localStorage.getItem(UNDO_KEY) || "null"); } catch (e) { return null; }
  }
  function saveUndo() {
    try {
      if (UNDO) localStorage.setItem(UNDO_KEY, JSON.stringify(UNDO));
      else localStorage.removeItem(UNDO_KEY);
    } catch (e) {}
  }
  /* Call before a change: keeps what the app looked like just before it. */
  function pushUndo(label) {
    UNDO = { label: label, at: Date.now(), snapshot: JSON.stringify(S) };
    saveUndo();
  }
  function undoLast() {
    if (!UNDO) { toast("Nothing to undo yet"); return; }
    var label = UNDO.label, snap;
    try { snap = JSON.parse(UNDO.snapshot); } catch (e) { toast("Could not undo that"); return; }
    S = Object.assign({}, DEFAULTS, snap);
    UNDO = null;
    saveUndo();
    save();
    render();
    toast("Undid: " + label);
  }
  function checkedCount() { return Object.keys(S.checks || {}).length; }
  /* The phone's own setting unless he picks one in Settings. */
  function applyTheme() {
    var t = S.theme || "";
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
    else document.documentElement.removeAttribute("data-theme");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      var dark = t === "dark" || (!t && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
      meta.setAttribute("content", dark ? "#0d1b2e" : "#2e6fd6");
    }
  }
  function csvCell(v) {
    var s = String(v === undefined || v === null ? "" : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  /* One row per company, the columns he asked for, straight from the device store. */
  function exportCsv() {
    var head = ["Company", "City", "Stipend", "Tier", "Status", "Applied on", "Applied to", "Replies", "Last reply", "Interviews", "Eligibility", "Follow-up date", "Last checked", "Careers URL", "Notes"];
    var lines = [head.join(",")];
    CO.forEach(function (c) {
      var lc = lastCheck(c);
      lines.push([
        c.name,
        c.city,
        c.salary || "",
        TIER[c.tier] || "",
        S.status[c.id] ? STATUS_LABEL[S.status[c.id]] : "",
        (appliedOf(c.id) || {}).date || "",
        (appliedOf(c.id) || {}).to || "",
        repliesOf(c.id).length,
        (latestReply(c.id) || {}).note || "",
        interviewsOf(c.id).length,
        eligibility(c.id).state === "over" ? "Not eligible" : (capOf(c.id) ? "Within cap" : ""),
        S.followup[c.id] || "",
        lc ? new Date(lc).toISOString().slice(0, 10) : "",
        careersUrl(c) || "",
        S.notes[c.id] || ""
      ].map(csvCell).join(","));
    });
    var blob = new Blob(["\ufeff" + lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "nerd-companies-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
    toast("Spreadsheet downloaded");
  }
  var toastTimer;
  function toast(msg, action) {
    var t = $("#toast");
    if (!t) return;
    t.className = action ? "toast strong" : "toast";
    t.innerHTML = '<span class="toast-msg">' + esc(msg) + "</span>" +
      (action ? '<button class="toast-act" id="toastAct">' + esc(action.label) + "</button>" : "");
    t.hidden = false;
    clearTimeout(toastTimer);
    if (action) {
      var b = $("#toastAct");
      if (b) b.addEventListener("click", function () {
        clearTimeout(toastTimer);
        t.hidden = true;
        action.fn();
      });
    }
    /* Ten seconds when there is an Undo to act on: long enough to read it. */
    toastTimer = setTimeout(function () { t.hidden = true; }, action ? 10000 : 2400);
  }

  /* Copy plain text out: the clipboard API first, a hidden textarea second,
     and a selectable box when a browser refuses both. */
  function copyText(text, okMsg) {
    function legacy() {
      try {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-1000px";
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch (e) { return false; }
    }
    function manual() {
      openDrawer("Copy this text", '<p class="muted small">Select the text and copy it.</p>' +
        '<textarea class="ta" rows="10" id="copyBox">' + esc(text) + "</textarea>");
      var box = $("#copyBox");
      if (box) { box.focus(); box.select(); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg); }, function () {
        if (legacy()) toast(okMsg); else manual();
      });
    } else if (legacy()) toast(okMsg);
    else manual();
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
  function seenMs(j) { return ms(j.seen) || ms(j.found) || 0; }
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
  /* ---------- where a vacancy is, and how it reads ---------- */
  var NCR_CITIES = ["Delhi", "Gurgaon", "Noida", "Faridabad", "Ghaziabad", "Sonipat"];
  var CITY_TEXT = [
    ["Gurgaon", /gurgaon|gurugram/i],
    ["Noida", /noida/i],
    ["Faridabad", /faridabad/i],
    ["Ghaziabad", /ghaziabad/i],
    ["Sonipat", /sonipat|sonepat/i],
    ["Delhi", /delhi/i]
  ];
  /* Pincode decides when the text does not name a city: Delhi 110, Faridabad 121,
     Gurgaon 122, Sonipat 131, Ghaziabad 2010xx, Noida 2013xx. */
  var CITY_PIN = [[/^110/, "Delhi"], [/^121/, "Faridabad"], [/^122/, "Gurgaon"], [/^131/, "Sonipat"], [/^2010/, "Ghaziabad"], [/^2013/, "Noida"]];
  function cityOf(j) {
    var loc = String(j.location || "");
    for (var i = 0; i < CITY_TEXT.length; i++) if (CITY_TEXT[i][1].test(loc)) return CITY_TEXT[i][0];
    var pin = (loc.match(/\b(\d{6})\b/) || [])[1];
    if (pin) for (var k = 0; k < CITY_PIN.length; k++) if (CITY_PIN[k][0].test(pin)) return CITY_PIN[k][1];
    return "";
  }
  /* The big firms, spelled any way the board spells them. */
  function isBig4(j) {
    return /\b(ey|e\s*&\s*y|ernst(?:\s*&\s*|\s+and\s+)young|kpmg|komg|dello?i?tte|delloite|pwc|price\s*waterhouse\w*|grant\s*tho?r?nton|bdo)\b/i.test(String(j.company || ""));
  }
  var KNOWN_FIRMS = ["EY", "BDO", "KPMG", "PwC", "Deloitte", "Grant Thornton"];
  function knownFirm(name) {
    var n = String(name || "").trim().toLowerCase();
    return KNOWN_FIRMS.some(function (x) { return x.toLowerCase() === n; });
  }
  /* An entry that cannot be read as a firm: three letters or fewer, a bare
     first name, or a field that says nothing ("any"). Kept, not deleted, and
     shown in its own small section. */
  function needsChecking(j) {
    if (!isBoard(j)) return false;
    if (j.unclear) return true;
    var f = String(j.company || "").trim();
    if (/^(any|na|none|nil|unknown)$/i.test(f)) return true;
    if (knownFirm(f)) return false;
    if (f.length < 4) return true;
    if (!/[\s&]/.test(f) && !/co\b|associates|llp|company|associate/i.test(f)) return true;
    return false;
  }
  function checkingReason(j) {
    if (j.unclear) return j.unclear;
    var f = String(j.company || "").trim();
    if (/^(any|na|none|nil|unknown)$/i.test(f)) return "no firm named";
    if (f.length < 4) return "firm name is only " + f.length + " characters";
    return "firm name is a single word";
  }
  function foundWords(t) {
    if (!t) return "";
    var d = Math.floor((Date.now() - t) / 864e5);
    if (d <= 0) return "Found today";
    if (d === 1) return "Found yesterday";
    return "Found " + d + " days ago";
  }
  function daysToDeadline(dateStr) {
    if (!dateStr) return null;
    var due = new Date(dateStr + "T00:00:00");
    if (isNaN(due)) return null;
    var today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((due.getTime() - today.getTime()) / 864e5);
  }
  function closesWords(dateStr) {
    var d = daysToDeadline(dateStr);
    if (d === null) return "";
    if (d > 1) return "Closes in " + d + " days";
    if (d === 1) return "Closes tomorrow";
    if (d === 0) return "Closes today";
    return "Closed " + (-d) + (d === -1 ? " day ago" : " days ago");
  }
  /* Phones have no rail, so the list that picks the open item sits on the page
     itself. The wide screen hides it and uses the rail. */
  function pickList(rows, sel, act, label, mode) {
    if (!rows.length) return "";
    return '<details class="fold pick-fold"><summary>' + esc(label) + " <b>" + rows.length + "</b></summary>" + '<div class="pick-list">' +
      rows.map(function (r) {
        var name = mode === "notice" ? (SRC_NAME[r.source] || r.sourceName || r.source) : r.company;
        var meta = mode === "notice" ? r.title : r.title;
        return '<button class="pick" data-act="' + act + '" data-id="' + esc(r.id) + '"' + (sel === r.id ? ' aria-current="true"' : "") + ">" +
          '<span class="pick-name">' + esc(clip(name, 40)) + "</span>" +
          '<span class="pick-meta">' + esc(clip(meta, 88)) + "</span></button>";
      }).join("") + "</div></details>";
  }
  function cardList(list) { return '<div class="cards jobs">' + list.map(jobCard).join("") + "</div>"; }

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

  /* ---------- application record ----------
     What went out, when, and what came back. Kept per company in this browser,
     like every other note, and shown on the card and in the detail panel. */
  function byDate(a, b) { return String(a.date).localeCompare(String(b.date)); }
  function appliedOf(id) { return (S.applied || {})[id] || null; }
  function repliesOf(id) { return ((S.replies || {})[id] || []).slice().sort(byDate); }
  function latestReply(id) { var r = repliesOf(id); return r.length ? r[r.length - 1] : null; }
  function interviewsOf(id) { return ((S.interviews || {})[id] || []).slice().sort(byDate); }
  function latestInterview(id) { var r = interviewsOf(id); return r.length ? r[r.length - 1] : null; }
  function capOf(id) { return (S.caps || {})[id] || null; }
  function myAttempts() {
    var a = S.attempts || {};
    return { g1: Number(a.g1) || 0, g2: Number(a.g2) || 0 };
  }
  /* A firm is flagged only when he has entered that firm's own cap and his
     attempts in a group are over it. No cap entered, no claim made. */
  function eligibility(id) {
    var cap = capOf(id);
    if (!cap || !cap.max) return { state: "", text: "" };
    var mine = myAttempts(), over = [];
    if (mine.g1 > cap.max) over.push("Group 1: " + mine.g1);
    if (mine.g2 > cap.max) over.push("Group 2: " + mine.g2);
    var capWords = cap.max === 1 ? "1 attempt" : cap.max + " attempts";
    if (over.length) {
      return { state: "over", text: "Firm allows " + capWords + "; you have " + over.join(", ") + " in that group." };
    }
    return { state: "ok", text: "Within the firm's " + capWords + "." };
  }
  function clip(s, n) {
    var t = String(s || "").replace(/\s+/g, " ").trim();
    return t.length > n ? t.slice(0, n - 1).trim() + "\u2026" : t;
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
  /* The one-line facts about an application, in the order they happen. */
  function recordLines(c) {
    var ap = appliedOf(c.id), lr = latestReply(c.id), li = latestInterview(c.id);
    var el = eligibility(c.id), out = "";
    if (el.state === "over") out += '<div class="crow-meta"><span class="flag-noteligible">Not eligible</span></div>';
    if (ap && ap.date) out += '<div class="crow-meta"><b>Applied</b> ' + esc(dNice(ap.date)) + (ap.to ? " · " + esc(ap.to) : "") + "</div>";
    if (lr) out += '<div class="crow-meta"><b>Reply</b> ' + esc(dNice(lr.date)) + " · " + esc(clip(lr.note, 80)) + "</div>";
    if (li) out += '<div class="crow-meta"><b>Interview</b> ' + esc(dNice(li.date)) + " · " + esc(clip(li.note, 80)) + "</div>";
    if (S.followup[c.id]) out += '<div class="crow-meta"><b>Follow up</b> ' + esc(dNice(S.followup[c.id])) + "</div>";
    if (S.notes[c.id]) out += '<div class="crow-meta"><b>Note</b> ' + esc(clip(S.notes[c.id], 80)) + "</div>";
    return out ? '<div class="crow-lines">' + out + "</div>" : "";
  }
  function companyRow(c) {
    var url = careersUrl(c);
    var lc = lastCheck(c);
    var st = S.status[c.id];
    var meta = [TIER[c.tier], c.city, c.salary, st ? STATUS_LABEL[st] : "", lc ? "checked " + rel(lc) : "not checked yet"].filter(Boolean);
    var src = J.companies && J.companies[c.id];
    var auto = !!(src && (src.status === "ok" || src.status === "unreadable"));
    var star = '<button class="star inline" data-act="star" data-id="' + c.id + '" aria-pressed="' + isStarred(c.id) + '" aria-label="' + (isStarred(c.id) ? "Unpin " : "Pin ") + esc(c.name) + '" title="' + (isStarred(c.id) ? "Unpin" : "Pin to the top") + '">' + (isStarred(c.id) ? "★" : "☆") + "</button>";
    return '<div class="crow" data-act="company" data-id="' + c.id + '" role="button" tabindex="0">' +
      '<div class="crow-main crow-logoed">' + logoTile(c) + '<div class="crow-text"><div class="crow-name">' + esc(c.name) + star + "</div>" +
      '<div class="crow-meta">' + esc(meta.join(" · ")) + "</div>" +
      recordLines(c) + "</div></div>" +
      '<div class="crow-act">' +
      (url ? '<a class="btn xs" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" data-act="open-careers" data-id="' + c.id + '">Careers ↗</a>' : "") +
      '<button class="btn xs ghost" data-act="check" data-id="' + c.id + '">' + (lc ? "Recheck" : "Mark checked") + "</button>" +
      "</div></div>";
  }
  function jobCard(j, open) {
    var fresh = isFresh(j);
    var badges = badge(typeName(j), "soft");
    var tag = auditEvidence(j);
    if (tag) badges += badge(tag, "soft");
    if (fresh) badges = badge("New", "new") + badges;
    if (isBoard(j)) badges = badge("ICAI board", "warn") + badges;
    if (isBoard(j)) badges += badge("Not verified open", "stale");
    if (needsChecking(j)) badges += badge("Needs checking", "stale");
    if (j.notices > 1) badges += badge(j.notices + " notices", "plain");
    if (j.deadline) {
      var daysLeft = daysToDeadline(j.deadline);
      if (daysLeft !== null && daysLeft >= 0 && daysLeft <= 3) badges += badge(closesWords(j.deadline), "warn");
    }
    if (j.stale) badges += badge("Kept from last read", "stale");
    if (isNcr(j)) badges += badge("Delhi NCR", "plain");
    else if (j.location) badges += badge("Outside NCR", "plain");
    if (j.count > 1 && !isBoard(j)) badges += badge(j.count + " postings", "plain");
    var lst = leadStatusOf(j.id);
    if (lst) badges += badge(statusLabel(lst.status), "best");
    var meta = [];
    if (j.deadline) meta.push("Last date " + dNice(j.deadline) + " · " + closesWords(j.deadline));
    /* When Nerd first saw it, from the source's own first-seen stamp. */
    if (seenMs(j)) meta.push(foundWords(seenMs(j)));
    if (j.notices > 1 && j.firstPosted && j.firstPosted !== j.posted) meta.push("first posted " + dNice(j.firstPosted));
    if (needsChecking(j)) meta.push("Why: " + checkingReason(j));
    if (!isBoard(j) && J.updated) meta.push("page read " + rel(J.updated));
    return '<article class="card job' + (open ? " job-open" : "") + '">' +
      '<div class="job-top"><div class="job-co">' + esc(j.company) + "</div>" +
      '<div class="job-when">' + (j.posted ? (isBoard(j) ? "ICAI posted " : "") + esc(j.posted) : "") + "</div></div>" +
      '<h3 class="job-title">' + esc(j.title) + "</h3>" +
      (j.location ? '<div class="job-loc' + (isBoard(j) ? " clamp3" : "") + '">' + esc(/^\d{6}$/.test(j.location) ? "Pincode " + j.location : j.location) + "</div>" : "") +
      '<div class="badges">' + badges + "</div>" +
      (meta.length ? '<div class="job-meta">' + esc(meta.join(" · ")) + "</div>" : "") +
      '<div class="job-actions">' +
      (j.url ? '<a class="btn sm ink" href="' + esc(j.url) + '" target="_blank" rel="noopener noreferrer">' + (isBoard(j) ? "Open the board ↗" : "Apply ↗") + "</a>" : "") +
      '<button class="btn sm ' + (lst && lst.status === "applied" ? "ghost applied" : "") + '" data-act="mark-applied" data-id="' + esc(j.id) + '"' +
        (lst && lst.status === "applied" ? ' aria-pressed="true"' : "") + ">" + (lst && lst.status === "applied" ? "Applied ✓" : "Mark applied") + "</button>" +
      '<button class="btn sm ghost save" data-act="save-job" data-id="' + esc(j.id) + '" aria-pressed="' + (isSaved(j.id) ? "true" : "false") + '">' + (isSaved(j.id) ? "Saved" : "Save") + "</button>" +
      (j.src === "mine" ? '<button class="btn sm ghost" data-act="del-job" data-id="' + esc(j.id) + '">Remove</button>' : "") +
      "</div>" +
      '<div class="job-actions"><button class="btn xs ghost" data-act="prep" data-id="' + esc(j.id) + '">Copy prep prompt</button></div>' +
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
  function followupsDue() {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    return CO.filter(function (c) { return !!S.followup[c.id]; })
      .map(function (c) {
        var date = S.followup[c.id];
        var days = Math.round((new Date(date + "T00:00:00").getTime() - today.getTime()) / 864e5);
        return { c: c, date: date, days: days };
      })
      .filter(function (x) { return x.days <= 0; })
      .sort(function (a, b) { return a.date.localeCompare(b.date); });
  }
  function dueWords(days) {
    if (days === 0) return "due today";
    if (days === -1) return "1 day overdue";
    return Math.abs(days) + " days overdue";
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
      /* CBIC's portal needs a browser and a login, so the Sources tab calls it
         Manual. This strip says the same word instead of "failed", which made
         the two tabs disagree. */
      { name: "GST and CBIC", ok: false, manual: true, at: U.sources.gst && U.sources.gst.checked, note: "manual",
        title: (U.sources.gst && U.sources.gst.checked ? "tried " + rel(U.sources.gst.checked) + ". " : "") +
          "Opens only in a browser, so a scheduled check cannot read it. The last list it did read is kept." }
    ];
    return '<div class="strip">' + items.map(function (i) {
      return '<div class="strip-item"' + (i.title ? ' title="' + esc(i.title) + '"' : "") + ">" + sourceDot(i.ok ? "ok" : (i.manual ? "man" : "bad")) +
        '<div><b>' + esc(i.name) + "</b><span>" + esc(i.note) + "</span></div></div>";
    }).join("") + "</div>";
  }
  /* The next follow-up still ahead, so a quiet Today still says when. */
  function nextFollowup() {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var out = null;
    CO.forEach(function (c) {
      if (!S.followup[c.id]) return;
      var days = Math.round((new Date(S.followup[c.id] + "T00:00:00").getTime() - today.getTime()) / 864e5);
      if (days <= 0) return;
      if (!out || days < out.days) out = { c: c, date: S.followup[c.id], days: days };
    });
    return out;
  }
  function viewToday() {
    var due = dueCompanies();
    var checked = CO.length - due.length;
    var news = newJobs();
    var icaiJobs = (J.jobs || []).filter(function (j) { return j.source; });
    var step = nextStep();
    var today = new Date();
    var fu = followupsDue();
    var nf = nextFollowup();
    var html = "";

    html += '<header class="hero">' +
      '<div class="hero-body"><p class="hero-kicker">' +
      esc(today.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })) + "</p>" +
      "<h1>" + (due.length ? due.length + (due.length === 1 ? " company to check" : " companies to check") : "Everything checked") + "</h1></div>" +
      '<div class="hero-side">' +
      '<div class="progress" style="--p:' + pct(checked, CO.length) + '"><b>' + pct(checked, CO.length) + "%</b></div>" +
      '<dl class="hero-stats">' +
      "<div><dt>" + due.length + "</dt><dd>to check</dd></div>" +
      "<div><dt>" + news.length + "</dt><dd>new</dd></div>" +
      "<div><dt>" + icaiJobs.length + "</dt><dd>ICAI</dd></div>" +
      "</dl></div></header>";

    html += '<div class="card next">' +
      '<div class="next-body"><p class="kicker">' + esc(step.kicker) + "</p>" +
      "<h2>" + esc(step.title) + '</h2><p class="muted">' + esc(step.sub) + "</p></div>" +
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

    /* Follow-ups: what is due now, or the next one if nothing is. */
    html += sectionHead("Follow-ups", '<button class="link" data-act="goto" data-to="companies">Companies</button>');
    if (fu.length) {
      html += '<div class="rows">' + fu.slice(0, 4).map(function (x) {
        var careers = careersUrl(x.c);
        return '<div class="crow" data-act="company" data-id="' + esc(x.c.id) + '" role="button" tabindex="0">' +
          '<div class="crow-main"><div class="crow-name">' + esc(x.c.name) + "</div>" +
          '<div class="crow-meta">' + esc(dueWords(x.days)) + " · " + esc(dNice(x.date)) + "</div></div>" +
          '<div class="crow-act">' + (careers
            ? '<a class="btn xs" href="' + esc(careers) + '" target="_blank" rel="noopener noreferrer" data-act="open-careers" data-id="' + esc(x.c.id) + '">Careers ↗</a>'
            : "") + "</div></div>";
      }).join("") + "</div>";
      if (fu.length > 4) html += '<p class="muted small">' + (fu.length - 4) + " more in Companies.</p>";
    } else if (nf) {
      html += '<div class="rows"><div class="crow" data-act="company" data-id="' + esc(nf.c.id) + '" role="button" tabindex="0">' +
        '<div class="crow-main"><div class="crow-name">Nothing due</div>' +
        '<div class="crow-meta">Next: ' + esc(nf.c.name) + " on " + esc(dNice(nf.date)) + " (in " + nf.days + (nf.days === 1 ? " day" : " days") + ")</div></div>" +
        '<div class="crow-act"><button class="btn xs ghost" data-act="company" data-id="' + esc(nf.c.id) + '">Open</button></div></div></div>';
    } else {
      html += '<div class="rows"><div class="crow"><div class="crow-main"><div class="crow-meta">None set. Add a date in a company to see it here.</div></div></div></div>';
    }

    if (due.length) {
      html += sectionHead("To check", '<button class="link" data-act="goto" data-to="companies">All ' + due.length + "</button>");
      var dueFirst = due.slice().sort(function (a, b) {
        var na = (S.status[a.id] === "nothiring") ? 1 : 0;
        var nb = (S.status[b.id] === "nothiring") ? 1 : 0;
        if (na !== nb) return na - nb;
        return (isStarred(b.id) ? 1 : 0) - (isStarred(a.id) ? 1 : 0);
      });
      html += '<div class="rows">' + dueFirst.slice(0, 5).map(companyRow).join("") + "</div>";
      if (due.length > 5) html += '<p class="muted small">' + (due.length - 5) + " more in Companies.</p>";
    }

    if (news.length) {
      html += sectionHead(news.length + (news.length === 1 ? " new vacancy" : " new vacancies"),
        '<button class="link" data-act="goto" data-to="vacancies">All vacancies</button>');
      html += '<div class="rows">' + news.slice(0, 4).map(function (j) {
        return '<div class="crow" data-act="goto" data-to="vacancies" role="button" tabindex="0">' +
          '<div class="crow-main"><div class="crow-name">' + esc(j.company) + "</div>" +
          '<div class="crow-meta">' + esc(j.title) + " · " + esc(typeName(j)) + "</div></div>" +
          '<div class="crow-act">' + (j.url
            ? '<a class="btn xs" href="' + esc(j.url) + '" target="_blank" rel="noopener noreferrer" data-act="open-job" data-id="' + esc(j.id) + '">Open ↗</a>'
            : "") + "</div></div>";
      }).join("") + "</div>";
    }

    if (!S.lastBackup || Date.now() - S.lastBackup > 30 * 864e5) {
      html += '<div class="nudge" style="margin-top:14px"><p><b>Backup.</b> ' +
        (S.lastBackup ? "Last one " + rel(S.lastBackup) + "." : "Never saved.") + "</p>" +
        '<div class="item-actions"><button class="btn sm ghost" data-act="goto-backup">Open</button></div></div>';
    }
    return '<div class="today-main">' + html + "</div>";
  }

  /* ---------- Vacancies ---------- */
  var VTAB = "articleship";
  var VFILTER = { ncr: false, noloc: false, audit: false, fresh: false, big4: false };
  var VSEARCH = { q: "", sort: "lead" };
  var VSORTS = [["lead", "NCR articleship first"], ["posted", "Newest post first"], ["read", "Recently read"], ["firm", "Firm A to Z"]];
  var ICAI_RECENT = true;
  var ICAI_SHOWN = 12;
  var USHOWN = 8;
  var NTC_SHOWN = 1;
  /* Vacancies is master-detail: a firm list on the left, the picked listing
     open on the right, the way Companies already works. */
  var VSEL = "";
  var VACROWS = null;
  var USEL = "";
  var NTCROWS = null;
  var NEXP = {};
  function vacRows() { return VACROWS || []; }
  function updateRows() { return NTCROWS || []; }
  var CLEARASK = false;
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
      if (VFILTER.big4 && !isBig4(j)) return false;
      if (q && (String(j.company) + " " + String(j.title)).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    if (VSEARCH.sort === "firm") rows = rows.slice().sort(function (a, b) { return String(a.company).localeCompare(String(b.company)); });
    else if (VSEARCH.sort === "read") rows = rows.slice().sort(function (a, b) { return seenMs(b) - seenMs(a); });
    else if (VSEARCH.sort === "posted") rows = rows.slice().sort(function (a, b) { return (postedMs(b) - postedMs(a)) || (seenMs(b) - seenMs(a)); });
    var anyFilter = VFILTER.ncr || VFILTER.noloc || VFILTER.audit || VFILTER.big4;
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
      headSub = "Saved on this device.";
    } else if (VTAB === "it") {
      headTitle = sets.it.length + (sets.it.length === 1 ? " industrial training posting" : " industrial training postings");
      headSub = "Industrial training only." + (J.updated ? " Company pages read " + rel(J.updated) + "." : "");
    } else if (VTAB === "board") {
      headTitle = boardAll.length + " ICAI board notices";
      headSub = (ICAI_RECENT ? "Last 12 months." : "All notices.") + " None confirmed still open.";
    } else if (VTAB === "all") {
      headTitle = sets.all.length + (sets.all.length === 1 ? " company posting" : " company postings");
      headSub = "Company careers pages" + (J.updated ? ", read " + rel(J.updated) : ", not read yet") + ".";
    } else if (VTAB === "mine") {
      headTitle = sets.mine.length + (sets.mine.length === 1 ? " vacancy you added" : " vacancies you added");
      headSub = "Vacancies you added yourself.";
    } else {
      headTitle = sets.articleship.length + " articleship listings";
      headSub = ownInArts + " from company pages" + (J.updated ? " · read " + rel(J.updated) : "") + " · " + boardInArts + " from the ICAI board.";
    }
    var html = '<div class="page-head"><div><p class="kicker">Vacancies</p><h1>' + headTitle + "</h1>" +
      '<p class="muted">' + headSub + "</p></div>" +
      '<div class="head-actions">' +
      (VTAB === "saved" && sets.saved.length ? '<button class="btn ghost sm" data-act="copy-shortlist">Copy as text</button>' : "") +
      '<button class="btn ghost sm" data-act="add-job">+ Add</button></div></div>';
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
      fresh: tabRows.filter(function (j) { return !leadStatusOf(j.id); }).length,
      big4: tabRows.filter(isBig4).length
    };
    html += '<div class="chips" role="group" aria-label="Narrow the list">' + [
      ["ncr", "Delhi NCR only"],
      ["noloc", "Location not stated"],
      ["audit", "Statutory audit in title"],
      ["big4", "Big 4 and large firms"],
      ["fresh", "Not marked yet"]
    ].map(function (c) {
      return '<button class="chip" aria-pressed="' + VFILTER[c[0]] + '" data-act="vfilter" data-id="' + c[0] + '">' + c[1] + ' <b class="n">' + chipCount[c[0]] + "</b></button>";
    }).join("") + "</div>";
    VACROWS = rows;

    if (VTAB === "board") {
      var unclearRows = rows.filter(needsChecking);
      var cleanRows = rows.filter(function (j) { return !needsChecking(j); });
      var boardRows = cleanRows;
      html += '<div class="card note"><p><b>ICAI NIRC board.</b> ' + esc(boardSummary()) + "</p>" +
        '<div class="seg sm"><button aria-selected="' + ICAI_RECENT + '" data-act="icai-range" data-id="recent">Last 12 months <b>' + recentBoardJobs().length + "</b></button>" +
        '<button aria-selected="' + (!ICAI_RECENT) + '" data-act="icai-range" data-id="all">All notices <b>' + boardAll.length + "</b></button></div>" +
        '<div class="item-actions"><a class="btn sm ghost" href="' + esc(boardUrl()) + '" target="_blank" rel="noopener noreferrer">Open the board ↗</a></div></div>';
      VACROWS = boardRows;
      if (!boardRows.length) {
        html += emptyState("▤", "No ICAI notices saved", "The board has not been read yet, or the last read failed and no earlier list is saved. Open the board with the button above.", "");
      } else {
        var bsel = boardRows.filter(function (j) { return j.id === VSEL; })[0] || boardRows[0];
        VSEL = bsel.id;
        html += '<div class="vac-detail">' + jobCard(bsel, true) + "</div>";
      }
      if (unclearRows.length) {
        html += '<details class="fold">' +
          '<summary>Needs checking <b>' + unclearRows.length + "</b></summary>" +
          '<p class="muted small fold-note">These notices are kept, not deleted. The firm name on the board is too short or too vague to be sure which firm posted it, so open the board and read the notice yourself before you apply.</p>' +
          cardList(unclearRows) + "</details>";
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
        (function () {
          var auto = CO.filter(function (c) { return c.auto; }).map(function (c) { return c.name; });
          var manual = CO.filter(function (c) { return !c.auto && c.tier === 5; }).map(function (c) { return c.name; });
          return (auto.length ? auto.join(", ") + (auto.length === 1 ? " can" : " can") + " be read automatically" : "No careers page can be read automatically yet") +
            (manual.length ? "; open " + manual.join(", ") + " yourself." : ".") +
            " ICAI's board has " + recentBoardJobs().length + " notices from the last 12 months, which is where most articleships are posted.";
        })(),
        '<button class="btn" data-act="vtab" data-id="board">See the ICAI board</button>');
    } else if (!rows.length) {
      html += emptyState("✦", "Nothing here from the last check",
        "That does not mean there is nothing. 32 of the 39 careers pages cannot be read automatically, so open them yourself.",
        '<button class="btn" data-act="goto" data-to="companies">Open companies</button>');
    } else {
      /* The firm list lives in the left rail; here is the picked listing. */
      var sel = null;
      for (var si = 0; si < rows.length; si++) { if (rows[si].id === VSEL) { sel = rows[si]; break; } }
      if (!sel) { sel = rows[0]; VSEL = sel ? sel.id : ""; }
      html += '<div class="vac-detail">' + (sel ? jobCard(sel, true) : emptyState("✦", "Nothing to show", "Pick another tab or clear the filters.", "")) + "</div>";
      html += pickList(rows, sel ? sel.id : "", "vpick", "All listings", "job");
    }
    return html;
  }
  function boardUrl() {
    var s = (DATA.sources || []).filter(function (x) { return x.id === "icai"; })[0];
    return s ? s.url : "https://nirc.icai.org/articlevacancy/viewdata.php";
  }

  /* ---------- Companies ---------- */
  var CFILTER = { tier: 0, city: "All", type: "all", q: "", sort: "best", status: "" };
  /* ---------- Companies ----------
     Wide screen: the names live in the rail under the Companies tab and one
     company opens large on the right. A phone keeps the plain list it had. */
  function companiesFiltered() {
    var rows = CO.filter(function (c) {
      if (CFILTER.tier && c.tier !== CFILTER.tier) return false;
      if (CFILTER.city !== "All" && c.city.toLowerCase().indexOf(CFILTER.city.toLowerCase()) < 0) return false;
      if (CFILTER.q && (c.name + " " + c.city).toLowerCase().indexOf(CFILTER.q.toLowerCase()) < 0) return false;
      if (CFILTER.status && (S.status[c.id] || "") !== CFILTER.status) return false;
      return true;
    });
    /* A company he has ruled out sinks to the bottom of every order, and a
       starred one rises to the top. */
    function rank(c) {
      if ((S.status[c.id] || "") === "nothiring") return 2;
      return isStarred(c.id) ? 0 : 1;
    }
    rows.sort(function (a, b) {
      var r = rank(a) - rank(b);
      if (r) return r;
      if (CFILTER.sort === "name") return a.name.localeCompare(b.name);
      if (CFILTER.sort === "salary") return (b.salaryNum || 0) - (a.salaryNum || 0) || a.name.localeCompare(b.name);
      if (CFILTER.sort === "due") return (lastCheck(a) || 0) - (lastCheck(b) || 0);
      return a.tier - b.tier || (b.salaryNum || 0) - (a.salaryNum || 0) || a.name.localeCompare(b.name);
    });
    return rows;
  }
  function openCompany(rows) {
    var want = S.selCompany;
    var hit = rows.filter(function (c) { return c.id === want; })[0];
    return hit || rows[0] || BY_ID[want] || CO[0] || null;
  }
  function companyAuto(c) {
    var src = J.companies && J.companies[c.id];
    return !!(src && (src.status === "ok" || src.status === "unreadable"));
  }
  function initials(name) {
    var words = String(name || "").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    if (!words.length) return "?";
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  /* A logo if the repo has one, otherwise the initials in a navy square. The
     image is lazy, so 39 of them never hold up the first paint. */
  function coDomain(c) {
    if (c && c.logoDomain) return String(c.logoDomain).replace(/^www\./, "");
    var u = careersUrl(c) || "";
    try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; }
  }
  /* A 36px rounded tile from the company's own domain: white plate, hairline
     border, 4px padding, contain. It lazy loads, and if the image cannot be
     fetched - offline, or the service has nothing - the img is hidden and the
     initials monogram behind it shows, so a row never breaks. */
  /* A 36px rounded tile from a copy of the firm's own icon kept in
     assets/logos, so the rail works offline and never calls a third-party
     service. Firms with no local copy fall back to their initials, and an
     image that fails to load hides itself and shows the initials behind it. */
  function logoTile(c) {
    var w = WIDE[c.id] || [36, 36];
    var mono = '<span class="co-mono tile" aria-hidden="true"' + (LOGO[c.id] ? " hidden" : "") + ">" + esc(initials(c.name)) + "</span>";
    var img = LOGO[c.id]
      ? '<img class="co-tile' + (WIDE[c.id] ? " wide" : "") + '" src="assets/logos/' + esc(c.id) + '.webp" alt="" width="' + w[0] + '" height="' + w[1] + '" ' +
        'decoding="async" onerror="this.style.display=\'none\';this.nextElementSibling.hidden=false">'
      : "";
    return '<span class="co-tile-wrap' + (WIDE[c.id] ? " wide" : "") + '">' + img + mono + "</span>";
  }
  function coLogo(c, size) {
    var wide = WIDE[c.id];
    var cls = "co-logo" + (size === "lg" ? " lg" : "") + (wide ? " wide" : "");
    var mono = '<span class="co-mono' + (size === "lg" ? " lg" : "") + '" aria-hidden="true">' + esc(initials(c.name)) + "</span>";
    if (!LOGO[c.id]) return mono;
    var w = wide ? (size === "lg" ? 104 : 64) : (size === "lg" ? 56 : 26);
    var h = wide ? (size === "lg" ? 73 : 45) : w;
    return '<span class="' + cls + '">' + mono +
      '<img src="assets/logos/' + esc(c.id) + '.webp" alt="" width="' + w + '" height="' + h + '" decoding="async" onerror="this.remove()">' +
      "</span>";
  }
  function railCompanies(rows, sel) {
    var html = '<p class="co-rail-title">Companies</p><div class="co-rail-head"><input class="search sm" id="coq" type="search" placeholder="Search company or city" value="' + esc(CFILTER.q) + '" autocomplete="off" aria-label="Search companies"></div>';
    html += '<div class="co-rail-filters">' +
      [{ v: 0, l: "All" }, { v: 5, l: "CA firms" }, { v: 1, l: "Best" }, { v: 2, l: "Good" }].map(function (t) {
        return '<button class="chip xs" aria-pressed="' + (CFILTER.tier === t.v) + '" data-act="ctier" data-id="' + t.v + '">' + t.l + "</button>";
      }).join("") +
      ["All", "Gurgaon", "Delhi", "Noida"].map(function (c) {
        return '<button class="chip xs" aria-pressed="' + (CFILTER.city === c) + '" data-act="ccity" data-id="' + c + '">' + (c === "All" ? "All cities" : c) + "</button>";
      }).join("") +
      /* His own status, as chips: the four states a company can be in while it
         is still in play. Not hiring is left out on purpose; those rows sink to
         the bottom of every list already. */
      ["watching", "applied", "interview", "offer"].map(function (k) {
        var n = CO.filter(function (c) { return (S.status[c.id] || "") === k; }).length;
        return '<button class="chip xs" aria-pressed="' + (CFILTER.status === k) + '" data-act="cstatus" data-id="' + k + '">' +
          STATUS_LABEL[k] + (n ? ' <b class="n">' + n + "</b>" : "") + "</button>";
      }).join("") + "</div>";
    html += '<p class="co-rail-count">' + rows.length + " of " + CO.length + " companies</p>";
    html += '<div class="co-rail-list">' + (rows.length ? rows.map(function (c) {
      var st = S.status[c.id];
      return '<button class="co-item" data-act="co-pick" data-id="' + esc(c.id) + '"' + (sel && sel.id === c.id ? ' aria-current="true"' : "") + ">" +
        logoTile(c) +
        '<span class="co-item-name">' + esc(c.name) + "</span>" +
        (isStarred(c.id) ? '<span class="co-item-star" aria-hidden="true">★</span>' : "") +
        (st === "nothiring" ? '<span class="co-item-out" aria-hidden="true">–</span>' : "") +
        "</button>";
    }).join("") : '<p class="co-rail-empty">Nothing matches.</p>') + "</div>";
    return html;
  }
  function railVacancies() {
    var rows = vacRows();
    var shown = rows.slice(0, ICAI_SHOWN);
    var sel = null;
    for (var i = 0; i < shown.length; i++) { if (shown[i].id === VSEL) { sel = shown[i]; break; } }
    if (!sel) sel = shown[0] || null;
    var html = '<p class="co-rail-title">Vacancies</p>';
    html += '<p class="co-rail-count">' + rows.length + (rows.length === 1 ? " listing" : " listings") + "</p>";
    html += '<div class="co-rail-list">' + (shown.length ? shown.map(function (j) {
      return '<button class="co-item vac-co-item" data-act="vpick" data-id="' + esc(j.id) + '"' +
        (sel && sel.id === j.id ? ' aria-current="true"' : "") + ">" +
        '<span class="co-item-name">' + esc(j.company) + "</span></button>";
    }).join("") : '<p class="co-rail-empty">Nothing matches.</p>') + "</div>";
    if (rows.length > ICAI_SHOWN) {
      html += '<button class="btn ghost sm vac-more" data-act="icai-more">Show ' + Math.min(12, rows.length - ICAI_SHOWN) + " more</button>";
    }
    return html;
  }
  function railNotices() {
    var rows = updateRows();
    var groups = [
      { key: "icai", name: "ICAI" },
      { key: "itd", name: "Income Tax" },
      { key: "gst", name: "GST and CBIC" }
    ];
    var seenKeys = {};
    groups.forEach(function (g) { seenKeys[g.key] = true; });
    rows.forEach(function (r) {
      if (seenKeys[r.source]) return;
      seenKeys[r.source] = true;
      groups.push({ key: r.source, name: SRC_NAME[r.source] || r.sourceName || r.source });
    });
    var sel = null;
    for (var i = 0; i < rows.length; i++) { if (rows[i].id === USEL) { sel = rows[i]; break; } }
    if (!sel) sel = rows[0] || null;
    var html = '<p class="co-rail-title">Circulars</p>';
    html += '<p class="co-rail-count">' + rows.length + (rows.length === 1 ? " notice" : " notices") + "</p>";
    html += '<div class="co-rail-list">';
    groups.forEach(function (g) {
      var gr = rows.filter(function (r) { return r.source === g.key; });
      if (!gr.length && UFILTER !== "all") return;
      var open = !!NEXP[g.key];
      var show = open ? gr : gr.slice(0, NTC_SHOWN);
      html += '<button class="ntc-grp" data-act="ngmore" data-id="' + esc(g.key) + '" aria-expanded="' + open + '">' +
        "<span>" + esc(g.name) + '</span><span class="ntc-grp-n">' + gr.length + "</span>" +
        '<span class="ntc-grp-t">' + (gr.length > NTC_SHOWN ? (open ? "Less" : "Show all") : "") + "</span></button>";
      if (!gr.length) { html += '<p class="co-rail-empty">No notices today.</p>'; return; }
      html += show.map(function (i2) {
        return '<button class="co-item ntc-co-item" data-act="upick" data-id="' + esc(i2.id) + '"' +
          (sel && sel.id === i2.id ? ' aria-current="true"' : "") + ">" +
          '<span class="co-item-name ntc-co-title">' + esc(clipTitle(i2.title, 96)) + "</span>" +
          '<span class="ntc-co-date">' + esc(dNice(i2.date)) + "</span></button>";
      }).join("");
    });
    html += "</div>";
    return html;
  }
  /* The application, reply log, interview log and eligibility blocks, shared
     by the wide panel and the phone drawer. prefix keeps their ids apart. */
  function appliedBlock(id, pre) {
    var ap = appliedOf(id) || {};
    return '<div class="co-field"><p class="micro">Application</p>' +
      '<div class="co-add two">' +
      '<input id="' + pre + 'Applied" type="date" value="' + esc(ap.date || "") + '" aria-label="Date you applied">' +
      '<input id="' + pre + 'AppliedTo" type="email" inputmode="email" placeholder="Email it went to" value="' + esc(ap.to || "") + '" aria-label="Email address it went to">' +
      "</div></div>";
  }
  function replyBlock(id, pre) {
    var rows = repliesOf(id).slice().reverse();
    var html = '<div class="co-field co-field-wide"><p class="micro">Replies</p>';
    html += rows.length
      ? '<div class="co-log">' + rows.map(function (r) {
          return '<div class="co-log-row"><span class="co-log-date">' + esc(dNice(r.date)) + "</span>" +
            '<span class="co-log-note">' + esc(r.note) + "</span>" +
            '<button class="btn xs ghost" data-act="del-reply" data-id="' + esc(id) + '" data-date="' + esc(r.date) + '" data-note="' + esc(r.note) + '" aria-label="Remove this reply">Remove</button></div>';
        }).join("") + "</div>"
      : '<p class="co-log-empty">No reply yet.</p>';
    html += '<div class="co-add"><input id="' + pre + 'ReplyDate" type="date" aria-label="Date of the reply">' +
      '<input id="' + pre + 'ReplyNote" type="text" placeholder="What they said" aria-label="What they said">' +
      '<button class="btn sm" data-act="add-reply" data-id="' + esc(id) + '">Log</button></div></div>';
    return html;
  }
  function interviewBlock(id, pre) {
    var rows = interviewsOf(id).slice().reverse();
    var html = '<div class="co-field"><p class="micro">Interviews</p>';
    html += rows.length
      ? '<div class="co-log">' + rows.map(function (r) {
          return '<div class="co-log-row"><span class="co-log-date">' + esc(dNice(r.date)) + "</span>" +
            '<span class="co-log-note">' + esc(r.note) + "</span>" +
            '<button class="btn xs ghost" data-act="del-interview" data-id="' + esc(id) + '" data-date="' + esc(r.date) + '" data-note="' + esc(r.note) + '" aria-label="Remove this note">Remove</button></div>';
        }).join("") + "</div>"
      : '<p class="co-log-empty">No interview note yet.</p>';
    html += '<div class="co-add"><input id="' + pre + 'IntDate" type="date" aria-label="Interview date">' +
      '<input id="' + pre + 'IntNote" type="text" placeholder="Who took it, what they asked" aria-label="Interview note">' +
      '<button class="btn sm" data-act="add-interview" data-id="' + esc(id) + '">Log</button></div></div>';
    return html;
  }
  function capBlock(id, pre) {
    var cap = capOf(id) || {}, el = eligibility(id);
    return '<div class="co-field"><p class="micro">Eligibility</p>' +
      '<div class="co-add two">' +
      '<input id="' + pre + 'Cap" type="number" min="0" step="1" inputmode="numeric" placeholder="Max attempts" value="' + esc(cap.max || "") + '" aria-label="Most CA Inter attempts this firm allows">' +
      '<input id="' + pre + 'Req" type="text" placeholder="Other requirement" value="' + esc(cap.req || "") + '" aria-label="Any other hard requirement">' +
      "</div>" +
      (el.state
        ? '<p class="small">' + (el.state === "over" ? '<span class="flag-noteligible">Not eligible</span> ' : "") + esc(el.text) + "</p>"
        : '<p class="small muted">Blank unless the firm states a cap. Your attempts are in Settings.</p>') +
      "</div>";
  }
  function companyDetail(c) {
    var id = c.id;
    var url = careersUrl(c);
    var lc = lastCheck(c);
    var st = S.status[id] || "";
    var auto = companyAuto(c);
    var html = '<div class="co-panel">';
    html += '<div class="co-head">' + logoTile(c) +
      '<div class="co-head-main">' +
      '<p class="kicker">' + esc(TIER[c.tier] || "Firm") + " · " + esc(typeLabel(c)) + "</p>" +
      '<h1 class="co-name">' + esc(c.name) +
      '<button class="star inline" data-act="star" data-id="' + id + '" aria-pressed="' + isStarred(id) + '" aria-label="' + (isStarred(id) ? "Unpin " : "Pin ") + esc(c.name) + '" title="' + (isStarred(id) ? "Unpin" : "Pin to the top") + '">' + (isStarred(id) ? "★" : "☆") + "</button></h1>" +
      '<p class="co-sub">' + esc(c.city) + (c.salary ? " · " + esc(c.salary) : "") + "</p>" +
      "</div></div>";
    html += '<div class="co-badges">' +
      '<span class="pill ' + (auto ? "auto" : "manual") + '">' + (auto ? "Checked automatically" : "Checked by hand") + "</span>" +
      (st ? '<span class="pill soft">' + esc(STATUS_LABEL[st]) + "</span>" : "") +
      '<span class="muted small">' + (lc ? "Last checked " + rel(lc) : "Not checked yet") + "</span></div>";
    html += '<div class="co-actions">' +
      (url ? '<a class="btn" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" data-act="open-careers" data-id="' + id + '">Open careers ↗</a>' : '<span class="muted small">No careers page found</span>') +
      '<button class="btn ghost" data-act="check" data-id="' + id + '">' + (lc ? "Check again" : "Mark checked") + "</button></div>";
    html += '</div><div class="co-panel co-panel-b"><div class="co-body">' +
      '<div class="co-field"><p class="micro">Where you stand</p><div class="seg sm wrap">' +
      STATUS_LIST.map(function (s2) { return '<button aria-selected="' + (st === s2) + '" data-act="status" data-id="' + id + '" data-status="' + s2 + '">' + STATUS_LABEL[s2] + "</button>"; }).join("") +
      "</div></div>" +
      appliedBlock(id, "co") +
      '<label class="field"><span>Follow up on</span><input id="coFollow" type="date" value="' + esc(S.followup[id] || "") + '"></label>' +
      interviewBlock(id, "co") +
      capBlock(id, "co") +
      '<label class="field"><span>Your note</span><textarea id="coNote" class="ta" rows="3" placeholder="Referral, what they said">' + esc(S.notes[id] || "") + "</textarea></label>" +
      '<label class="field"><span>Careers link</span><input id="coUrl" type="url" inputmode="url" value="' + esc(url) + '" placeholder="https://"></label>' +
      replyBlock(id, "co") +
      '<div class="co-save"><button class="btn" data-act="save-company-panel" data-id="' + id + '">Save</button></div>' +
      "</div>";
    if (c.careersNote) html += '<p class="co-note">' + esc(c.careersNote) + "</p>";
    if (c.note) html += '<p class="co-note">' + esc(c.note) + "</p>";
    html += "</div>";
    return html;
  }
  function viewCompanies() {
    var rows = companiesFiltered();
    var sel = openCompany(rows);
    var wide = '<div class="co-wide">' + (sel ? companyDetail(sel) : emptyState("⌕", "Nothing matches", "Try a different name, tier or city.", '<button class="btn ghost" data-act="cclear">Clear filters</button>')) + "</div>";
    var html = '<div class="page-head"><div><p class="kicker">Companies</p><h1>' + rows.length + " of " + CO.length + "</h1></div></div>";
    html += '<div class="toolbar">' +
      '<input class="search" id="cq" type="search" placeholder="Search company or city" value="' + esc(CFILTER.q) + '" autocomplete="off">' +
      '<select id="csort" class="select">' +
      ["best:Best", "name:A to Z", "salary:Salary", "due:Due"].map(function (o) {
        var p = o.split(":");
        return '<option value="' + p[0] + '"' + (CFILTER.sort === p[0] ? " selected" : "") + ">" + p[1] + "</option>";
      }).join("") + "</select></div>";
    var stCounts = {};
    CO.forEach(function (c) { var k = S.status[c.id] || ""; if (k) stCounts[k] = (stCounts[k] || 0) + 1; });
    html += '<div class="chips">' +
      [{ v: 0, l: "All" }, { v: 5, l: "CA firms" }, { v: 1, l: "Best" }, { v: 2, l: "Good" }].map(function (t) {
        return '<button class="chip" aria-pressed="' + (CFILTER.tier === t.v) + '" data-act="ctier" data-id="' + t.v + '">' + t.l + "</button>";
      }).join("") +
      ["All", "Gurgaon", "Delhi", "Noida"].map(function (c) {
        return '<button class="chip" aria-pressed="' + (CFILTER.city === c) + '" data-act="ccity" data-id="' + c + '">' + (c === "All" ? "All cities" : c) + "</button>";
      }).join("") +
      ["watching", "applied", "interview", "offer"].map(function (k) {
        return '<button class="chip" aria-pressed="' + (CFILTER.status === k) + '" data-act="cstatus" data-id="' + k + '">' + STATUS_LABEL[k] + ' <b class="n">' + (stCounts[k] || 0) + "</b></button>";
      }).join("") + "</div>";
    html += rows.length ? '<div class="rows">' + rows.map(companyRow).join("") + "</div>"
      : emptyState("⌕", "Nothing matches", "Try a different name, tier or city.", '<button class="btn ghost" data-act="cclear">Clear filters</button>');
    return wide + '<div class="co-narrow">' + html + "</div>";
  }

  /* ---------- Notices (official updates) ---------- */
  var UFILTER = "all";
  var UQ = "";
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
    /* CBIC needs a browser and a login, so it is manual by design, never a failure. */
    if (k === "gst" || src.status === "manual") return { ok: false, manual: true, text: "manual" };
    if (src.status === "ok") return { ok: true, text: "read " + when(src.checked) };
    if (src.status === "unreadable") return { ok: false, text: "could not be read " + when(src.checked) };
    return { ok: false, text: "not checked yet" };
  }
  function viewUpdates() {
    var items = updateItems();
    var q = UQ.trim().toLowerCase();
    var rows = items.filter(function (i) {
      if (UFILTER === "saved" && !(S.bookmarks || {})[i.id]) return false;
      if (UFILTER !== "all" && UFILTER !== "saved" && i.source !== UFILTER) return false;
      if (q && (String(i.title) + " " + String(i.date) + " " + String(i.id)).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var okCount = SRC_ORDER.filter(function (k) { return (U.sources[k] || {}).status === "ok"; }).length;
    var html = '<div class="page-head"><div><p class="kicker">Notices</p><h1>' + okCount + " of " + SRC_ORDER.length + " sources readable</h1>" +
      '<p class="muted">' + (U.updated ? "Last check " + when(U.updated) + "." : "No check has run yet.") + "</p></div></div>";
    html += '<div class="vsearch forms-search"><input id="uq" type="search" placeholder="Search a notice or a notification number" aria-label="Search notices" value="' + esc(UQ) + '"></div>';
    html += '<div class="card src-line">' + SRC_ORDER.map(function (k) {
      var src = U.sources[k] || {};
      var st = sourceState(k);
      var kept = items.filter(function (i) { return i.source === k; }).length;
      var detail;
      if (st.ok) detail = kept + (kept === 1 ? " notice" : " notices") + (src.newest ? " · newest " + dNice(src.newest) : "");
      else if (src.status === "unreadable") detail = kept ? kept + " kept from " + when(src.lastOk || src.checked) : "no earlier list saved";
      else detail = src.why || "open it yourself";
      return '<div class="src-row">' + sourceDot(st.ok ? "ok" : (st.manual ? "man" : "bad")) +
        "<b>" + esc(SRC_NAME[k]) + "</b>" +
        '<span class="src-row-st" title="' + esc(detail) + '">' + esc(detail) + "</span>" +
        (k === "itd" ? '<button class="btn xs ghost" data-act="live-itd">Check now</button>' : "") +
        '<a class="btn xs ghost" href="' + esc(src.url || "#") + '" target="_blank" rel="noopener noreferrer">Open ↗</a>' +
        "</div>";
    }).join("") + "</div>";
    var savedCount = Object.keys(S.bookmarks || {}).length;
    html += '<div class="chips">' + [{ v: "all", l: "All" }, { v: "icai", l: "ICAI" }, { v: "itd", l: "Income Tax" }, { v: "gst", l: "GST" }, { v: "saved", l: "Saved" + (savedCount ? " " + savedCount : "") }].map(function (f) {
      return '<button class="chip" aria-pressed="' + (UFILTER === f.v) + '" data-act="ufilter" data-id="' + f.v + '">' + f.l + "</button>";
    }).join("") + "</div>";
    if (!rows.length) {
      var failed = UFILTER !== "all" && (U.sources[UFILTER] || {}).status === "unreadable";
      var failWhy = failed ? ((U.sources[UFILTER] || {}).why || (U.sources[UFILTER] || {}).error || "") : "";
      html += emptyState("▤", failed ? "This portal could not be read" : "Nothing here yet",
        failed
          ? "The last check could not read it" + (failWhy ? ": " + failWhy : "") + " Open it with the button above."
          : "The check may not have run, or that portal could not be read.",
        "");
    } else {
      NTCROWS = rows;
      var nsel = rows.filter(function (x) { return x.id === USEL; })[0] || rows[0];
      USEL = nsel.id;
      html += '<div class="vac-detail">' + noticeDetail(nsel) + "</div>";
      html += pickList(rows, nsel.id, "upick", "All circulars", "notice");
    }
    return html;
  }

  /* One circular, opened large: its source, date, full headline, state, the
     official link and a save. The list of circulars lives in the left rail. */
  function noticeDetail(i) {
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
    var saved = !!(S.bookmarks || {})[i.id];
    return '<article class="card notice job-open">' +
      '<div class="job-top"><div class="job-co">' + esc(SRC_NAME[i.source] || i.sourceName) + "</div>" +
      '<div class="job-when">' + esc(dNice(i.date)) + "</div></div>" +
      '<h3 class="job-title">' + esc(clipTitle(i.title, 400)) + "</h3>" +
      (badges ? '<div class="badges">' + badges + "</div>" : "") +
      (note ? '<p class="job-meta">' + esc(note) + "</p>" : "") +
      '<div class="job-actions">' +
      '<a class="btn sm ghost" href="' + esc(cleanLink(i.url)) + '" target="_blank" rel="noopener noreferrer">Open the notice ↗</a>' +
      '<button class="btn sm ghost" data-act="bookmark" data-id="' + esc(i.id) + '" aria-pressed="' + saved + '">' + (saved ? "Saved" : "Save") + "</button>" +
      "</div></article>";
  }
  /* ---------- Sources ---------- */
  function companyReaderCount() { return CO.filter(function (c) { return c.auto; }).length; }
  function isStarred(id) { return !!(S.stars || {})[id]; }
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
    var html = '<div class="page-head"><div><p class="kicker">Sources</p><h1>What Nerd reads</h1></div></div>';
    html += '<details class="fold"><summary>How updating works</summary>' +
      '<p class="muted small" style="padding:0 12px 10px">A GitHub Action runs four times a day (7:30 am, 1:30 pm, 7:30 pm, 1:30 am IST) and writes the two data files. Scheduler runs can be late or fail, so treat those times as about. Re-reading this page refreshes the data files, not the source. Income Tax is the only source the app reads itself, when you tap Check now.</p></details>';
    html += '<div class="table-wrap"><table class="table"><thead><tr><th>Source</th><th>How it updates</th><th>Last read</th><th>Status</th><th></th></tr></thead><tbody>' +
      list.map(function (s) {
        return "<tr><td><b>" + esc(s.name) + "</b><br><span class=\"muted small\">" + esc(clip(s.gives, 54)) + "</span></td>" +
          '<td><span class="pill ' + (s.mode === "manual" ? "manual" : "auto") + '" title="' + esc(s.detail || "") + '">' + MODE_LABEL[s.mode] + "</span></td>" +
          "<td>" + (s.at ? esc((s.ok ? "read " : "tried ") + rel(s.at)) : "—") + "</td>" +
          '<td><span class="status ' + (s.ok ? "ok" : "bad") + '">' + esc(s.statusText || (s.ok ? "Working" : "Manual")) + "</span></td>" +
          '<td><a class="link" href="' + esc(s.link || "#") + '"' + (String(s.link).indexOf("http") === 0 ? ' target="_blank" rel="noopener noreferrer"' : "") + ">Open</a></td></tr>";
      }).join("") + "</tbody></table></div>";
    html += '<details class="fold"><summary>What would make it faster</summary>' +
      '<p class="muted small" style="padding:0 12px 10px">None of these sources pushes an update, so nothing can arrive the second it is published. A faster schedule is possible and it is your call. Phone notifications need a small server.</p></details>';
    return html;
  }

  /* ---------- calculators ----------
     Every calculator states the rule it follows, the year that rule applies to,
     the source, and where the law leaves room for judgement. Rates that change
     by year carry the year they were written for. */
  var MCA_ACT = "https://www.mca.gov.in/content/mca/global/en/acts-rules/companies-act/companies-act-2013.html";
  var ITD = "https://www.incometaxindia.gov.in/Pages/acts/income-tax-act.aspx";
  var PIB_GST = "https://www.pib.gov.in/PressReleseDetailm.aspx?PRID=2321603";
  var CBIC_FAQ = "https://cbic-gst.gov.in/gst-rates-faq.html";

  function num(id, fallback) {
    var el = $("#" + id);
    if (!el) return fallback || 0;
    var v = Number(String(el.value).replace(/[,\s]/g, ""));
    return isFinite(v) ? v : (fallback || 0);
  }
  function money(n) {
    if (!isFinite(n)) return "—";
    return "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  }
  function monthsBetween(a, b) {
    if (!a || !b) return 0;
    var d1 = new Date(a + "T00:00:00"), d2 = new Date(b + "T00:00:00");
    if (isNaN(d1) || isNaN(d2) || d2 <= d1) return 0;
    var months = (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth());
    if (d2.getDate() > d1.getDate()) months += 1;
    return Math.max(months, 1);
  }

  var CALCS = [
    {
      id: "dep",
      name: "Depreciation, SLM and WDV",
      blurb: "Straight line and written down value, with the 5% residual value Schedule II allows.",
      rule: "Schedule II to the Companies Act, 2013, Part C: the useful life for each asset class, and a residual value of not more than 5% of cost.",
      fy: "Applies to accounts for FY 2026-27",
      src: "Schedule II, Companies Act 2013 (India Code text, checked 18 December 2026)",
      url: MCA_ACT,
      caveat: "The lives in the picker are the Part C entries. A company that adopts a different life, or a residual value other than 5%, must disclose the difference and justify it with technical advice.",
      fields: [
        { id: "dCost", label: "Cost of the asset", type: "number", value: 100000 },
        { id: "dRes", label: "Residual value (%)", type: "number", value: 5 },
        { id: "dLife", label: "Useful life (years)", type: "number", value: 10 },
        { id: "dClass", label: "Or pick a Schedule II class", type: "select", value: "", options: [["", "Choose an asset class"], ["60", "Building, RCC frame (60 years)"], ["30", "Building, non-RCC or factory (30)"], ["15", "Plant and machinery (15)"], ["10", "Furniture and fittings (10)"], ["5", "Office equipment (5)"], ["3", "Computer, end user device (3)"], ["6", "Computer, server or network (6)"], ["8", "Motor vehicle, not on hire (8)"], ["10", "Two-wheeler or electrical installation (10)"]] }
      ],
      run: function () {
        var cost = num("dCost"), resPct = num("dRes"), life = Math.max(num("dLife"), 1);
        var salvage = cost * resPct / 100;
        var slm = (cost - salvage) / life;
        var wdvRate = cost > 0 && salvage > 0 ? 100 * (1 - Math.pow(salvage / cost, 1 / life)) : 0;
        var wdvFirst = cost * wdvRate / 100;
        return { rows: [
          ["Straight line, per year", money(slm)],
          ["Straight line rate", (slm / cost * 100 || 0).toFixed(2) + "% of cost"],
          ["WDV rate, per year", wdvRate.toFixed(2) + "% of the opening balance"],
          ["WDV, first year", money(wdvFirst)],
          ["Residual value kept", money(salvage)]
        ] };
      }
    },
    {
      id: "mat",
      name: "Materiality for an audit",
      blurb: "A benchmark range from revenue, total assets or profit, to start the judgement.",
      rule: "SA 320, Materiality in Planning and Performing an Audit. It sets no percentage; it asks the auditor to choose a benchmark and a percentage and apply judgement.",
      fy: "Applies to audits for FY 2026-27",
      src: "ICAI, Standards on Auditing (SA 320)",
      url: "",
      caveat: "These ranges are common practice, not law. The auditor sets materiality and documents the reasoning.",
      fields: [
        { id: "mRev", label: "Revenue", type: "number", value: 10000000 },
        { id: "mAssets", label: "Total assets", type: "number", value: 20000000 },
        { id: "mPbt", label: "Profit before tax", type: "number", value: 2000000 }
      ],
      run: function () {
        var rev = num("mRev"), assets = num("mAssets"), pbt = num("mPbt");
        function range(base, lo, hi) { return money(base * lo / 100) + " to " + money(base * hi / 100); }
        return { rows: [
          ["From revenue (0.5% to 1%)", range(rev, 0.5, 1)],
          ["From total assets (1% to 2%)", range(assets, 1, 2)],
          ["From profit before tax (5% to 10%)", range(pbt, 5, 10)]
        ], note: "Performance materiality is usually set below the overall figure, often at 50% to 75% of it." };
      }
    },
    {
      id: "audit",
      name: "Tax audit (44AB, now section 63)",
      blurb: "Whether a business, a profession or a presumptive assessee needs an audit, with the cash test and the presumptive cases.",
      rule: "Section 63 of the Income-tax Act, 2025 (the successor to section 44AB): audit above ₹1 crore of business turnover, or ₹10 crore where cash receipts and payments are each within 5%; above ₹50 lakh for a profession; and for a presumptive assessee who declares less than the deemed profit, or who opted out of the scheme in any of the five years and has income above the basic exemption limit.",
      fy: "Tax year 2026-27",
      src: "Section 63, Income-tax Act 2025, and the Department's Form 26 FAQs (both checked 19 December 2026)",
      url: ITD,
      caveat: "This checks the four conditions in the Department's own list. It does not look at other laws, at a company that must be audited anyway, or at the five-year lock-in beyond the single question below. From tax year 2026-27 the report is Form 26; audits for FY 2025-26 stay under section 44AB with Forms 3CA/3CB and 3CD.",
      fields: [
        { id: "aCase", label: "Which case is this?", type: "select", value: "business", options: [["business", "Business, normal books"], ["profession", "Profession, normal books"], ["presumptive-biz", "Presumptive business, section 58 (the old 44AD)"], ["presumptive-prof", "Presumptive profession, section 61 (the old 44ADA)"]] },
        { id: "aTurn", label: "Turnover or gross receipts", type: "number", value: 12000000 },
        { id: "aCashR", label: "Cash receipts (% of total)", type: "number", value: 2 },
        { id: "aCashP", label: "Cash payments (% of total)", type: "number", value: 2 },
        { id: "aProfit", label: "Profit declared (% of turnover or receipts) — presumptive cases only", type: "number", value: 8 },
        { id: "aLock", label: "Opted out of the presumptive scheme in any of the last five years?", type: "select", value: "no", options: [["no", "No"], ["yes", "Yes"]] }
      ],
      run: function () {
        var kind = ($("#aCase") || {}).value || "business";
        var turn = num("aTurn"), cr = num("aCashR"), cp = num("aCashP");
        var profit = num("aProfit");
        var lock = ($("#aLock") || {}).value === "yes";
        var rows = [], note = "", verdict;

        if (kind === "presumptive-biz" || kind === "presumptive-prof") {
          var deemed = kind === "presumptive-biz" ? 8 : 50;
          var deemedText = kind === "presumptive-biz"
            ? "8% of turnover (6% on receipts through the prescribed digital modes)"
            : "50% of gross receipts";
          var cap = kind === "presumptive-biz" ? (cr <= 5 && cp <= 5 ? 30000000 : 20000000) : (cr <= 5 && cp <= 5 ? 7500000 : 5000000);
          rows.push(["Deemed profit", deemedText]);
          rows.push(["Scheme limit", money(cap) + (cap === 30000000 || cap === 7500000 ? " (cash within 5%)" : "")]);
          rows.push(["Profit declared", profit + "%"]);
          if (profit >= deemed) {
            verdict = "Not required on these facts";
            note = "Profits declared at or above the deemed rate take the case out of section 63 under section 63(2).";
          } else {
            verdict = "Required";
            note = "Profits declared below the deemed rate are audited under section 63(1), Table Sl. No. 2, which the Department's Form 26 FAQs list as its own condition." +
              (lock ? " Having opted out of the scheme in an earlier year is a second trigger the FAQs list, where income is above the basic exemption limit." : "");
          }
          rows.push(["Tax audit", verdict]);
          rows.push(["Why", note]);
          if (turn > cap) {
            /* Outside the scheme limit the presumptive case does not stand, so
               the ordinary business or profession threshold decides. */
            var normalLimit = kind === "presumptive-prof" ? 5000000 : (cr <= 5 && cp <= 5 ? 100000000 : 10000000);
            rows.push(["Above the scheme limit", money(turn) + " is over " + money(cap) + ", so the presumptive scheme does not apply."]);
            rows.push(["On the ordinary test", turn > normalLimit ? "Required: turnover is above " + money(normalLimit) : "Not required: turnover is within " + money(normalLimit)]);
          }
          return { rows: rows, note: "The basic exemption limit and the scheme limits move with the Finance Act; check the figures for your year." };
        }

        var limit, why;
        if (kind === "profession") { limit = 5000000; why = "A profession has one limit, ₹50 lakh of gross receipts, with no cash test."; }
        else if (cr <= 5 && cp <= 5) { limit = 100000000; why = "Both cash receipts and cash payments are within 5%, so the ₹10 crore limit applies."; }
        else { limit = 10000000; why = "Cash is above 5% on one side, so the limit falls back to ₹1 crore."; }
        var need = turn > limit;
        rows.push(["Threshold that applies", money(limit)]);
        rows.push(["Your turnover or receipts", money(turn)]);
        rows.push(["Tax audit", need ? "Required" : "Not required on this test"]);
        rows.push(["Why", why]);
        return { rows: rows, note: need ? "The report is due by 30 September of the assessment year where the return is due 31 October." : "A presumptive assessee declaring below the deemed profit, or one who opted out, can still be pulled into audit; run the presumptive case above." };
      }
    },
    {
      id: "gst",
      name: "GST split and inclusive amounts",
      blurb: "CGST and SGST or IGST, and the value behind a price that already includes GST.",
      rule: "CGST Act rate structure as notified: the main rates are 5% and 18%, with a special 40% rate for select goods and services. 3%, 12% and 28% still apply to some entries.",
      fy: "Rates as notified, checked December 2026",
      src: "CBIC and GST Council (PIB release, 9 October 2026; CBIC GST rates FAQ)",
      url: PIB_GST,
      caveat: "The rate depends on the HSN or SAC entry, not on the calculator. Confirm the entry for the goods or service before you bill.",
      fields: [
        { id: "gAmt", label: "Amount", type: "number", value: 10000 },
        { id: "gRate", label: "GST rate", type: "select", value: "18", options: [["0", "0% (nil)"], ["3", "3%"], ["5", "5%"], ["12", "12%"], ["18", "18%"], ["28", "28%"], ["40", "40% (special rate)"]] },
        { id: "gMode", label: "The amount is", type: "select", value: "exclusive", options: [["exclusive", "before GST"], ["inclusive", "including GST"]] },
        { id: "gType", label: "Supply", type: "select", value: "intra", options: [["intra", "Within a state (CGST + SGST)"], ["inter", "Across states (IGST)"]] }
      ],
      run: function () {
        var amt = num("gAmt"), rate = num("gRate"), mode = ($("#gMode") || {}).value || "exclusive", type = ($("#gType") || {}).value || "intra";
        var taxable, gst, total;
        if (mode === "inclusive") { taxable = amt / (1 + rate / 100); gst = amt - taxable; total = amt; }
        else { taxable = amt; gst = amt * rate / 100; total = amt + gst; }
        var rows = [["Taxable value", money(taxable)]];
        if (type === "intra") { rows.push(["CGST at " + rate / 2 + "%", money(gst / 2)]); rows.push(["SGST at " + rate / 2 + "%", money(gst / 2)]); }
        else rows.push(["IGST at " + rate + "%", money(gst)]);
        rows.push(["Total GST", money(gst)]);
        rows.push(["Invoice value", money(total)]);
        return { rows: rows };
      }
    },
    {
      id: "tds",
      name: "TDS, and interest for late deposit",
      blurb: "Tax to deduct on the common sections, and interest at 1% or 1.5% a month.",
      rule: "Section 393 of the Income-tax Act, 2025 for the rates and thresholds (it replaces sections 194C, 194H, 194I, 194J, 194A and 194Q of the 1961 Act), and interest at 1% a month for failing to deduct and 1.5% a month for failing to pay after deducting. A part month counts as a whole month.",
      fy: "FY 2026-27",
      src: "Section 393, Income-tax Act 2025, and the Income Tax Department's interest page (both checked 18 December 2026)",
      url: ITD,
      caveat: "Interest on a late deduction runs from the date tax was deductible to the date it was deducted; on a late payment, from the deduction to the deposit, and it is charged on the tax, not on the payment. Two things the Act leaves to other instruments: interest TDS is at the rate in force (10% in the Finance Act), not a figure in section 393 itself, and the Department's interest guidance still cites section 201 for the 1% and 1.5% rates.",
      fields: [
        { id: "tKind", label: "Nature of payment", type: "select", value: "contract-ind", options: [["contract-ind", "Contract work, contractor is individual or HUF: 1%"], ["contract-oth", "Contract work, other contractor: 2%"], ["prof", "Professional fees: 10%"], ["tech", "Technical services: 2%"], ["rent-pm", "Rent of plant or machinery: 2%"], ["rent-lb", "Rent of land, building or furniture: 10%"], ["comm", "Commission or brokerage: 2%"], ["int", "Interest other than on securities: 10% (rate in force)"], ["goods", "Purchase of goods: 0.1%"]] },
        { id: "tAmt", label: "Amount paid or credited", type: "number", value: 100000 },
        { id: "tDue", label: "Date it was deductible", type: "date", value: "" },
        { id: "tDed", label: "Date actually deducted", type: "date", value: "" },
        { id: "tPaid", label: "Date deposited to the government", type: "date", value: "" }
      ],
      run: function () {
        var kind = ($("#tKind") || {}).value || "contract-ind";
        var RATES = {
          "contract-ind": { rate: 1, limit: 30000, limitText: "₹30,000 for a single payment, ₹1,00,000 in a year" },
          "contract-oth": { rate: 2, limit: 30000, limitText: "₹30,000 for a single payment, ₹1,00,000 in a year" },
          "prof": { rate: 10, limit: 50000, limitText: "₹50,000 in a year" },
          "tech": { rate: 2, limit: 50000, limitText: "₹50,000 in a year" },
          "rent-pm": { rate: 2, limit: 50000, limitText: "₹50,000 a month" },
          "rent-lb": { rate: 10, limit: 50000, limitText: "₹50,000 a month" },
          "comm": { rate: 2, limit: 20000, limitText: "₹20,000 in a year" },
          "int": { rate: 10, limit: 50000, limitText: "₹50,000 with a bank, ₹10,000 with anyone else, ₹1,00,000 for a senior citizen" },
          "goods": { rate: 0.1, limit: 5000000, limitText: "₹50 lakh in a year" }
        };
        var conf = RATES[kind] || RATES["contract-ind"];
        var rate = conf.rate;
        var amt = num("tAmt");
        var tds = amt * rate / 100;
        var due = ($("#tDue") || {}).value, ded = ($("#tDed") || {}).value, paid = ($("#tPaid") || {}).value;
        var lateDed = monthsBetween(due, ded);
        var latePay = monthsBetween(ded || due, paid);
        var intDed = tds * 0.01 * lateDed;
        var intPay = tds * 0.015 * latePay;
        return { rows: [
          ["Rate applied", rate + "%"],
          ["Threshold", conf.limitText],
          ["TDS", amt > conf.limit ? money(tds) : money(0) + " (below the threshold)"],
          ["Late deduction interest, 1% a month", lateDed ? money(intDed) + " (" + lateDed + (lateDed === 1 ? " month" : " months") + ")" : money(0)],
          ["Late payment interest, 1.5% a month", latePay ? money(intPay) + " (" + latePay + (latePay === 1 ? " month" : " months") + ")" : money(0)],
          ["Total interest", money(intDed + intPay)]
        ], note: "Interest is computed on the tax, not on the payment. Fill the three dates to see it." };
      }
    },
    {
      id: "round",
      name: "Rounding off",
      blurb: "Income and tax to the nearest ₹10, and the Schedule III levels for financials.",
      rule: "Section 516 of the Income-tax Act, 2025 (which replaces sections 288A and 288B of the 1961 Act) rounds total income, and any amount payable or refundable, to the nearest ₹10. Schedule III to the Companies Act lets the financial statements be rounded to the nearest hundred, thousand, lakh, million or crore, depending on turnover.",
      fy: "FY 2026-27",
      src: "Section 516, Income-tax Act 2025, and Schedule III to the Companies Act 2013 (both checked 18 December 2026)",
      url: MCA_ACT,
      caveat: "Schedule III: under ₹100 crore turnover, round to the nearest hundred, thousand, lakh or million; at ₹100 crore or more, to the nearest lakh, million or crore. Once a unit is chosen it must be used for every figure in the statements.",
      fields: [
        { id: "rAmt", label: "Amount", type: "number", value: 1234567 },
        { id: "rUnit", label: "Round to the nearest", type: "select", value: "10", options: [["10", "₹10 (section 516)"], ["100", "₹100 (Schedule III, turnover under ₹100 crore)"], ["1000", "₹1,000 (Schedule III, turnover under ₹100 crore)"], ["100000", "₹1 lakh (Schedule III, any turnover)"], ["10000000", "₹1 crore (Schedule III, turnover ₹100 crore or more)"]] }
      ],
      run: function () {
        var amt = num("rAmt"), unit = num("rUnit", 10) || 10;
        var rounded = Math.round(amt / unit) * unit;
        return { rows: [
          ["Rounded figure", money(rounded)],
          ["Difference", money(rounded - amt)]
        ] };
      }
    },
    {
      id: "ratios",
      name: "Ratios for the report",
      blurb: "Current ratio, debt to equity and net worth from the balance sheet figures.",
      rule: "Presentation ratios computed from the Schedule III balance sheet; net worth as defined in section 2(57) of the Companies Act, 2013: paid-up capital plus reserves, less accumulated losses and intangible assets.",
      fy: "FY 2026-27",
      src: "MCA, Companies Act 2013 (Schedule III and section 2(57))",
      url: MCA_ACT,
      caveat: "These ratios have no statutory pass mark; they are presentation aids and the notes should say how each was computed.",
      fields: [
        { id: "cCA", label: "Current assets", type: "number", value: 5000000 },
        { id: "cCL", label: "Current liabilities", type: "number", value: 2500000 },
        { id: "cDebt", label: "Total debt (borrowings)", type: "number", value: 3000000 },
        { id: "cCap", label: "Paid-up share capital", type: "number", value: 1000000 },
        { id: "cRes", label: "Reserves and surplus", type: "number", value: 4000000 },
        { id: "cLoss", label: "Accumulated losses", type: "number", value: 0 },
        { id: "cIntang", label: "Intangible assets", type: "number", value: 0 }
      ],
      run: function () {
        var ca = num("cCA"), cl = num("cCL"), debt = num("cDebt");
        var nw = num("cCap") + num("cRes") - num("cLoss") - num("cIntang");
        return { rows: [
          ["Current ratio", cl > 0 ? (ca / cl).toFixed(2) + " : 1" : "—"],
          ["Debt to equity", nw > 0 ? (debt / nw).toFixed(2) + " : 1" : "—"],
          ["Net worth", money(nw)]
        ], note: "Debt to equity uses net worth as the equity figure, which is the usual presentation." };
      }
    }
  ];

  function calcForm(c) {
    return c.fields.map(function (f) {
      if (f.type === "select") {
        return '<label class="field"><span>' + esc(f.label) + "</span><select id=\"" + f.id + '" data-calc="' + c.id + '">' +
          f.options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(f.value) ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") +
          "</select></label>";
      }
      return '<label class="field"><span>' + esc(f.label) + "</span><input id=\"" + f.id + '" type="' + f.type + '"' +
        (f.type === "number" ? ' inputmode="decimal"' : "") +
        ' value="' + esc(String(f.value || "")) + '" data-calc="' + c.id + '"></label>';
    }).join("");
  }
  function calcOut(c) {
    var r = c.run();
    var html = '<div class="calc-out">' + r.rows.map(function (row) {
      return '<div class="calc-row"><span>' + esc(row[0]) + "</span><b>" + esc(row[1]) + "</b></div>";
    }).join("") + "</div>";
    if (r.note) html += '<p class="muted small">' + esc(r.note) + "</p>";
    return html;
  }
  function openCalc(id) {
    var c = CALCS.filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    openDrawer(c.name, '<p class="muted small">' + esc(c.blurb) + "</p>" +
      '<div id="calcForm">' + calcForm(c) + "</div>" +
      '<div id="calcOut"></div>' +
      '<div class="card note calc-src"><p><b>' + esc(c.rule) + "</b></p>" +
      '<p class="muted small">' + esc(c.fy) + " · Source: " + esc(c.src) + "</p>" +
      (c.url ? '<p class="small"><a class="link" href="' + esc(c.url) + '" target="_blank" rel="noopener noreferrer">Open the source ↗</a></p>' : "") +
      '<p class="muted small">' + esc(c.caveat) + "</p></div>");
    /* The drawer has to be in the page before the inputs can be read. */
    var firstOut = $("#calcOut");
    if (firstOut) firstOut.innerHTML = calcOut(c);
    var form = $("#calcForm");
    if (form) form.addEventListener("input", function () { var o = $("#calcOut"); if (o) o.innerHTML = calcOut(c); });
    if (form) form.addEventListener("change", function () {
      if (c.id === "dep") {
        var sel = $("#dClass");
        if (sel && sel.value) { var life = $("#dLife"); if (life) life.value = sel.value; }
      }
      var o = $("#calcOut"); if (o) o.innerHTML = calcOut(c);
    });
  }
  function viewTools() {
    var html = '<div class="page-head"><div><p class="kicker">Tools</p><h1>Calculators and forms</h1></div></div>';
    html += '<div class="section-head"><h2>Calculators</h2><span class="muted small">Seven</span></div>';
    html += '<div class="cards tools-grid">' + CALCS.map(function (c) {
      return '<article class="card tool" data-act="calc" data-id="' + esc(c.id) + '" role="button" tabindex="0">' +
        '<h3 class="job-title">' + esc(c.name) + "</h3>" +
        '<p class="muted small">' + esc(clip(c.blurb, 84)) + "</p>" +
        '<p class="muted small"><b>' + esc(c.fy) + "</b></p></article>";
    }).join("") + "</div>";
    html += '<div class="section-head"><h2>Forms and schedules</h2><span class="muted small">Companies Act 2013 and Income-tax Act 2025</span></div>';
    html += '<div class="cards tools-grid"><article class="card tool" data-act="forms" role="button" tabindex="0">' +
      '<h3 class="job-title">Forms</h3>' +
      '<p class="muted small">241 Companies Act forms, 199 income-tax forms. Searchable.</p>' +
      '<p class="muted small"><b>MCA and Income Tax</b></p></article>' +
      '<a class="card tool tool-a" href="' + SCHED3_URL + '" target="_blank" rel="noopener noreferrer">' +
      '<h3 class="job-title">Schedule III</h3>' +
      '<p class="muted small">Balance sheet, profit and loss and notes format, section 129. Three divisions.</p>' +
      '<p class="muted small"><b>Companies Act 2013</b></p></a></div>';
    html += '<details class="fold"><summary>Where the rates come from</summary>' +
      '<p class="muted small" style="padding:0 12px 10px">Checked against official sources on 18 December 2026: the Income Tax Department, CBIC and the India Code text of the Companies Act. Materiality follows SA 320, which sets no percentage. Nothing is filed for you; every figure is worked out on this device.</p></details>';
    return html;
  }

  /* ---------- Forms (Companies Act 2013 and Income-tax Act 2025) ---------- */
  /* Official links. MCA publishes a page for many forms; these came from the
     site's own sitemap and each one was opened and checked on 19 December 2026.
     A form without a page of its own links to MCA's Company e-Filing list, and
     the link says it is a list. */
  var MCA_BASE = "https://www.mca.gov.in";
  var MCA_LIST = MCA_BASE + "/content/mca/global/en/mca/e-filing.html";
  var ITD_2025 = "https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms?field_income_tax_act_forms_target_id=2";
  var ITD_1961 = "https://www.incometax.gov.in/iec/foportal/downloads/income-tax-forms";
  var SCHED3_URL = "https://upload.indiacode.nic.in/schedulefile?aid=AC_CEN_22_29_00008_201318_1517807327856&rid=10";
  var MCA_EBOOK = MCA_BASE + "/content/mca/global/en/acts-rules/ebooks.html";
  var FORM_PAGES = {
    "ADJ": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/form-adj.html",
    "ADT1": "/content/mca/global/en/mca/e-filing/complianceServices/ADT-1.html",
    "ADT2": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/ADT-2.html",
    "ADT3": "/content/mca/global/en/mca/e-filing/complianceServices/ADT-3.html",
    "ADT4": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/form-adt4.html",
    "AOC4": "/content/mca/global/en/mca/e-filing/annual-filings/form-aoc4.html",
    "AOC4CFS": "/content/mca/global/en/mca/e-filing/annual-filings/form-aoc4cfs.html",
    "AOC4XBRL": "/content/mca/global/en/mca/e-filing/annual-filings/aoc-4-xbrl.html",
    "AOC5": "/content/mca/global/en/mca/e-filing/annual-filings/AOC-5.html",
    "BEN2": "/content/mca/global/en/mca/e-filing/complianceServices/ben2.html",
    "CHG1": "/content/mca/global/en/mca/e-filing/charge-management/form-chg1.html",
    "CHG4": "/content/mca/global/en/mca/e-filing/charge-management/form-chg4.html",
    "CHG6": "/content/mca/global/en/mca/e-filing/charge-management/form-chg6.html",
    "CHG8": "/content/mca/global/en/mca/e-filing/charge-management/form-chg8.html",
    "CRA2": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/form-cra2.html",
    "CRA4": "/content/mca/global/en/mca/e-filing/annual-filings/form-cra-4.html",
    "CRL1": "/content/mca/global/en/mca/e-filing/Informational-and-Investor-services/CRL-1.html",
    "CSR1": "/content/mca/global/en/mca/e-filing/complianceServices/CSR-1.html",
    "CSR2": "/content/mca/global/en/mca/e-filing/annual-filings/CSR-2.html",
    "DIR10": "/content/mca/global/en/mca/e-filing/din-related-forms/DIR-10.html",
    "DIR11": "/content/mca/global/en/mca/e-filing/din-related-forms/form-dir11.html",
    "DIR12": "/content/mca/global/en/mca/e-filing/din-related-forms/form-dir12.html",
    "DIR3": "/content/mca/global/en/mca/e-filing/din-related-forms/form-dir3.html",
    "DIR3C": "/content/mca/global/en/mca/e-filing/din-related-forms/form-dir3c.html",
    "DIR3KYCWEB": "/content/mca/global/en/mca/e-filing/din-related-forms/form-dir3kycweb.html",
    "DIR5": "/content/mca/global/en/mca/e-filing/din-related-forms/form-dir5.html",
    "DIR6": "/content/mca/global/en/mca/e-filing/din-related-forms/form-dir6.html",
    "DIR9": "/content/mca/global/en/mca/e-filing/din-related-forms/DIR-9.html",
    "DPT3": "/content/mca/global/en/mca/e-filing/foreigncompany-deposits-and-Nidhi-services/DPT-3.html",
    "DPT4": "/content/mca/global/en/mca/e-filing/foreigncompany-deposits-and-Nidhi-services/DPT-4.html",
    "FC1": "/content/mca/global/en/mca/e-filing/foreigncompany-deposits-and-Nidhi-services/FormFC1.html",
    "FC2": "/content/mca/global/en/mca/e-filing/foreigncompany-deposits-and-Nidhi-services/FC-2-Alteration-in-the-documents-of-foreign-company.html",
    "FC3": "/content/mca/global/en/mca/e-filing/foreigncompany-deposits-and-Nidhi-services/FC-3.html",
    "FC4": "/content/mca/global/en/mca/e-filing/foreigncompany-deposits-and-Nidhi-services/FC-4.html",
    "GNL1": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/GNL-1.html",
    "GNL2": "/content/mca/global/en/mca/e-filing/complianceServices/GNL-2.html",
    "GNL3": "/content/mca/global/en/mca/e-filing/complianceServices/GNL-3.html",
    "GNL4": "/content/mca/global/en/mca/e-filing/Informational-and-Investor-services/GNL-4.html",
    "INC12": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/form-inc12.html",
    "INC18": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/form-inc18.html",
    "INC20": "/content/mca/global/en/mca/e-filing/Informational-and-Investor-services/INC-20.html",
    "INC20A": "/content/mca/global/en/mca/e-filing/Informational-and-Investor-services/INC-20A.html",
    "INC22": "/content/mca/global/en/mca/e-filing/incorporation-change-services/INC-22.html",
    "INC22A": "/content/mca/global/en/mca/e-filing/complianceServices/INC-22A.html",
    "INC23": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/INC-23.html",
    "INC24": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/INC24.html",
    "INC27": "/content/mca/global/en/mca/e-filing/incorporation-change-services/INC-27.html",
    "INC28": "/content/mca/global/en/mca/e-filing/Informational-and-Investor-services/INC-28.html",
    "INC4": "/content/mca/global/en/mca/e-filing/incorporation-change-services/INC-4.html",
    "INC6": "/content/mca/global/en/mca/e-filing/incorporation-change-services/INC-6.html",
    "LEAP1": "/content/mca/global/en/mca/e-filing/complianceServices/leap-1.html",
    "MGT14": "/content/mca/global/en/mca/e-filing/complianceServices/form-mgt-14.html",
    "MGT15": "/content/mca/global/en/mca/e-filing/annual-filings/form-mgt15.html",
    "MGT3": "/content/mca/global/en/mca/e-filing/Informational-and-Investor-services/MGT-3.html",
    "MGT6": "/content/mca/global/en/mca/e-filing/complianceServices/Form-MGT-6.html",
    "MGT7": "/content/mca/global/en/mca/e-filing/annual-filings/form-mgt7.html",
    "MGT7A": "/content/mca/global/en/mca/e-filing/annual-filings/form-mgt7a.html",
    "MR1": "/content/mca/global/en/mca/e-filing/incorporation-change-services/MR-1.html",
    "MR2": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/MR-2.html",
    "MSC1": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/msc-1.html",
    "MSC3": "/content/mca/global/en/mca/e-filing/complianceServices/MSC-3.html",
    "MSC4": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/msc-4.html",
    "NDH1": "/content/mca/global/en/mca/e-filing/foreigncompany-deposits-and-Nidhi-services/form-ndh1.html",
    "NDH2": "/content/mca/global/en/mca/e-filing/foreigncompany-deposits-and-Nidhi-services/form-ndh2.html",
    "NDH3": "/content/mca/global/en/mca/e-filing/foreigncompany-deposits-and-Nidhi-services/form-ndh3.html",
    "NDH4": "/content/mca/global/en/mca/e-filing/foreigncompany-deposits-and-Nidhi-services/ndh-4-.html",
    "PAS2": "/content/mca/global/en/mca/e-filing/Informational-and-Investor-services/form-pas-2.html",
    "PAS3": "/content/mca/global/en/mca/e-filing/complianceServices/pas-3.html",
    "PAS6": "/content/mca/global/en/mca/e-filing/complianceServices/PAS-6.html",
    "PAS7": "/content/mca/global/en/mca/e-filing/complianceServices/PAS-7.html",
    "RD1": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/form-rd-1.html",
    "RUN": "/content/mca/global/en/mca/e-filing/incorporation-change-services/run.html",
    "SH11": "/content/mca/global/en/mca/e-filing/complianceServices/SH-11.html",
    "SH7": "/content/mca/global/en/mca/e-filing/incorporation-change-services/SH-7.html",
    "SH8": "/content/mca/global/en/mca/e-filing/complianceServices/SH-8.html",
    "SH9": "/content/mca/global/en/mca/e-filing/complianceServices/SH-9.html",
    "STK2": "/content/mca/global/en/mca/e-filing/approval-services-roc-rd-hq/STK-2.html",
  };
  function normForm(s) { return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  function mcaLink(f) {
    var href = FORM_PAGES[normForm(f.form_number)];
    if (href) return '<a class="form-link" href="' + esc(MCA_BASE + href) + '" target="_blank" rel="noopener noreferrer">Form page on MCA \u2197</a>';
    return '<a class="form-link list" href="' + esc(MCA_LIST) + '" target="_blank" rel="noopener noreferrer">MCA e-filing list \u2197</a>';
  }
  function itdLink(url, label) {
    return '<a class="form-link list" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(label) + " \u2197</a>";
  }
  function formsWhere() {
    return '<details class="fold forms-where"><summary>Where the forms live</summary>' +
      '<p class="muted small" style="padding:0 12px 4px">A form with its own page on MCA is linked as the form page. A form with none links to the official list it sits on, and says so.</p>' +
      '<p class="muted small" style="padding:0 12px 10px"><a class="link-inline" href="' + esc(ITD_2025) + '" target="_blank" rel="noopener noreferrer">2025 Act list</a> · <a class="link-inline" href="' + esc(ITD_1961) + '" target="_blank" rel="noopener noreferrer">1961 Act list</a> · <a class="link-inline" href="' + esc(MCA_LIST) + '" target="_blank" rel="noopener noreferrer">MCA e-Filing list</a>. All opened 19 December 2026.</p></details>';
  }
  function sched3Card() {
    return '<div class="card sched"><p class="sched-kicker">Schedule III \u00b7 section 129</p>' +
      '<h3>Schedule III: financial statements</h3>' +
      '<p class="muted small">The format for the balance sheet, profit and loss and notes.</p>' +
      '<div class="sched-div">' +
      '<div><b>Division I</b><span>Companies whose accounts follow the Accounting Standards (Companies (Accounting Standards) Rules, 2006).</span></div>' +
      '<div><b>Division II</b><span>Companies whose accounts follow Ind AS (Companies (Indian Accounting Standards) Rules, 2015).</span></div>' +
      '<div><b>Division III</b><span>NBFCs whose accounts follow Ind AS.</span></div>' +
      '</div>' +
      '<div class="item-actions"><a class="btn sm ghost" href="' + esc(SCHED3_URL) + '" target="_blank" rel="noopener noreferrer">Schedule III text, India Code \u2197</a>' +
      '<a class="btn sm ghost" href="' + esc(MCA_EBOOK) + '" target="_blank" rel="noopener noreferrer">MCA e-book \u2197</a></div></div>';
  }

  var FORMS = { loaded: false, busy: false, error: "", companies: null, income: null };
  var FORMSQ = "";
  function loadForms() {
    if (FORMS.loaded || FORMS.busy) return;
    /* The preview build bakes both files in, so it never fetches. */
    if (globalThis.__PREVIEW_FORMS__) {
      FORMS.companies = globalThis.__PREVIEW_FORMS__.companies;
      FORMS.income = globalThis.__PREVIEW_FORMS__.income;
      FORMS.loaded = true;
      return;
    }
    FORMS.busy = true;
    var grab = function (path) {
      return fetch(path, { cache: "no-cache" }).then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status + " for " + path);
        return r.json();
      });
    };
    Promise.all([grab("data/companies-forms.json"), grab("data/income-tax-forms.json")])
      .then(function (out) {
        FORMS.companies = out[0];
        FORMS.income = out[1];
        FORMS.loaded = true;
        FORMS.busy = false;
        render();
      })
      .catch(function (e) {
        FORMS.error = String((e && e.message) || e);
        FORMS.busy = false;
        render();
      });
  }
  function formsMatch(text) {
    if (!FORMSQ) return true;
    return String(text || "").toLowerCase().indexOf(FORMSQ) >= 0;
  }
  function formHit(f) {
    if (!FORMSQ) return true;
    return formsMatch(f.form_number) || formsMatch(f.form_number_1961) || formsMatch(f.form_number_2025) ||
      formsMatch(f.name) || formsMatch(f.purpose) || formsMatch(f.section) || formsMatch(f.section_2025);
  }
  function formBits(parts) {
    var bits = parts.filter(Boolean);
    return bits.length ? '<div class="form-meta">' + esc(bits.join(" · ")) + "</div>" : "";
  }
  function formRow(no, alt, name, meta, purpose, flag, link) {
    return '<div class="form-row">' +
      '<div class="form-no">' + esc(no) + (alt ? '<span class="form-alt">' + esc(alt) + "</span>" : "") + "</div>" +
      '<div class="form-body">' +
      (name ? '<div class="form-name">' + esc(name) + "</div>" : "") +
      (purpose ? '<div class="form-purpose">' + esc(purpose) + "</div>" : "") +
      meta + (link ? '<div class="form-links">' + link + "</div>" : "") + flag +
      "</div></div>";
  }
  function viewForms() {
    loadForms();
    var html = '<div class="page-head"><div><p class="kicker">Tools</p><h1>Forms</h1>' +
      '<p class="muted">As MCA and Income Tax publish them.</p></div></div>';
    if (!FORMS.loaded) {
      if (FORMS.error) {
        html += '<div class="card note"><p><b>The forms list did not load.</b> ' + esc(FORMS.error) +
          "</p><p class=\"muted small\">It is read from this site, so it needs one online visit before it works offline.</p>" +
          '<div class="item-actions"><button class="btn sm" data-act="forms-retry">Try again</button></div></div>';
      } else {
        html += '<div class="card note"><p>Reading the forms list…</p></div>';
      }
      return html;
    }
    html += '<div class="vsearch forms-search"><input id="fq" type="search" placeholder="Search a form number, a name or what it does" aria-label="Search forms" value="' + esc(FORMSQ) + '"></div>';
    /* While a search is running the results come first, so the explainer and
       the Schedule III card step out of the way. */
    if (!FORMSQ) html += formsWhere();
    var C = FORMS.companies, I = FORMS.income;
    var cForms = (C.forms || []).filter(formHit);
    var llp = (C.llp_forms || []).filter(formHit);
    var iRet = (I.returns || []).filter(formHit);
    var iForms = (I.forms || []).filter(formHit);
    var iOld = (I.forms_not_in_2025_mapping || []).filter(formHit);
    if (FORMSQ) {
      var total = cForms.length + llp.length + iRet.length + iForms.length + iOld.length;
      html += '<p class="muted small">' + total + (total === 1 ? " form matches" : " forms match") + ' "' + esc(FORMSQ) + '".</p>';
    }
    /* ---- Companies Act 2013 ---- */
    html += '<div class="section-head"><h2>Companies Act 2013</h2><span class="muted small">' +
      (C.meta && C.meta.counts ? C.meta.counts.forms + " forms · " + C.meta.counts.chapters_with_forms + " of " + C.meta.counts.chapters_in_act + " chapters" : "") + "</span></div>";
    if (!FORMSQ) html += sched3Card();
    var chapters = (C.chapters || []);
    var shown = 0;
    chapters.forEach(function (ch) {
      var rows = (ch.forms || []).filter(formHit);
      if (FORMSQ && !rows.length) return;
      if (!rows.length && !ch.note) return;
      shown++;
      html += '<details class="fold chapter"' + (FORMSQ && rows.length ? " open" : "") + '>' +
        '<summary>Chapter ' + esc(ch.chapter_number) + " · " + esc(ch.chapter_title) + "<b>" + (ch.form_count || 0) + "</b></summary>";
      if (ch.note) html += '<p class="muted small fold-note">' + esc(ch.note) + "</p>";
      if (rows.length) {
        html += '<div class="form-list">' + rows.map(function (f) {
          var flag = "";
          if (f.status && f.status !== "current") flag = '<div class="form-flag">' + esc(f.status) + "</div>";
          if (f.note) flag += '<div class="form-note">' + esc(f.note) + "</div>";
          return formRow(f.form_number, "", f.name,
            formBits([f.rule, f.rule_number ? "rule " + f.rule_number : "", f.section ? "section " + f.section : "", f.filed_by ? "Filed by " + f.filed_by : ""]),
            f.purpose, flag, mcaLink(f));
        }).join("") + "</div>";
      }
      html += "</details>";
    });
    if (!shown) html += '<p class="muted small">No Companies Act form matches that.</p>';
    /* LLP forms, kept apart as the data does */
    if (llp.length) {
      html += '<details class="fold chapter"' + (FORMSQ ? " open" : "") + '><summary>LLP forms<b>' + llp.length + "</b></summary>" +
        '<p class="muted small fold-note">Filed under the Limited Liability Partnership Act, 2008, not the Companies Act 2013. Kept here because they sit on the same MCA e-filing page.</p>' +
        '<div class="form-list">' + llp.map(function (f) {
          return formRow(f.form_number, "", f.name, formBits([f.act, f.rule, f.filed_by ? "Filed by " + f.filed_by : ""]), f.purpose,
            f.note ? '<div class="form-note">' + esc(f.note) + "</div>" : "", mcaLink(f));
        }).join("") + "</div></details>";
    }
    /* ---- Income-tax Act 2025 ---- */
    html += '<div class="section-head"><h2>Income-tax Act 2025</h2><span class="muted small">' +
      (I.meta && I.meta.counts ? I.meta.counts.forms + " forms · " + I.meta.counts.returns + " returns" : "") + "</span></div>";
    html += '<p class="muted small">The 2025 form number comes first; the number it replaces under the 1961 Act sits beside it, so a familiar ITR-1 or 24Q can still be found.</p>';
    if (iRet.length) {
      html += '<details class="fold chapter"' + (FORMSQ ? " open" : "") + '><summary>Returns<b>' + iRet.length + "</b></summary><div class=\"form-list\">" +
        iRet.map(function (r) {
          return formRow(r.form_number_2025, r.form_number_1961 ? "was " + r.form_number_1961 : "", r.name,
            formBits([r.section_2025 ? "section " + r.section_2025 : "", r.rule_2025 ? "rule " + r.rule_2025 : "", r.filed_by]), r.purpose, "",
            itdLink(ITD_2025, "2025 Act forms list"));
        }).join("") + "</div></details>";
    }
    if (iForms.length) {
      var namedCount = iForms.filter(function (f) { return !!f.name; }).length;
      html += '<details class="fold chapter"' + (FORMSQ ? " open" : "") + '><summary>Forms<b>' + iForms.length + "</b></summary>" +
        '<p class="muted small fold-note">' + namedCount + " of these " + iForms.length + " carry a confirmed name in the source. Where it is missing, the purpose the form itself states stands in; nothing is filled in from guesswork.</p>" +
        '<div class="form-list">' +
        iForms.map(function (f) {
          var no = f.form_number_2025;
          var unconfirmed = !no || no === "---" || !f.form_number_1961;
          var flag = "";
          if (unconfirmed) flag = '<div class="form-flag">Not confirmed in the 2025 mapping</div>';
          var purpose = f.purpose && f.purpose !== "---" ? f.purpose : "";
          return formRow(no && no !== "---" ? "Form " + no : "Number not confirmed",
            f.form_number_1961 && f.form_number_1961 !== "---" ? "was " + f.form_number_1961 : "",
            f.name, formBits([f.section_2025 ? "section " + f.section_2025 : "", f.filed_by]), purpose, flag,
            itdLink(ITD_2025, "2025 Act forms list"));
        }).join("") + "</div></details>";
    }
    if (iOld.length) {
      html += '<details class="fold chapter"' + (FORMSQ ? " open" : "") + '><summary>Only under the 1961 Act<b>' + iOld.length + "</b></summary>" +
        '<p class="muted small fold-note">These forms have no 2025 equivalent in the mapping. They are listed so a form you know does not simply disappear.</p>' +
        '<div class="form-list">' + iOld.map(function (f) {
          return formRow("Form " + f.form_number_1961, "", f.name, formBits([f.section_2025 ? "section " + f.section_2025 : "", f.filed_by]), f.purpose,
            f.status ? '<div class="form-flag">' + esc(f.status) + "</div>" : "", itdLink(ITD_1961, "1961 Act forms list"));
        }).join("") + "</div></details>";
    }
    html += '<details class="fold"><summary>Where this comes from</summary>' +
      '<p class="muted small" style="padding:0 12px 10px">Companies Act forms from MCA\'s own lists and the rules text. Income-tax forms from the Income-tax Act 2025 and the Income-tax Rules 2026, with the 1961 number kept for recognition. An entry Nerd could not confirm is marked, not dropped.</p></details>';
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
      '<div class="card"><h3>Your CA Inter attempts</h3>' +
      '<div class="co-add two" style="margin-top:6px">' +
      '<label class="field" style="margin:0"><span>Group 1</span><input id="setG1" type="number" min="0" step="1" inputmode="numeric" value="' + (myAttempts().g1 || "") + '"></label>' +
      '<label class="field" style="margin:0"><span>Group 2</span><input id="setG2" type="number" min="0" step="1" inputmode="numeric" value="' + (myAttempts().g2 || "") + '"></label>' +
      "</div>" +
      '<p class="muted small" id="attemptNote">Used to flag a firm whose cap you are over. Set each firm\'s cap in its own panel.</p></div>' +
      '<div class="card"><h3>Appearance</h3>' +
      '<p class="muted small">Auto follows your phone.</p>' +
      '<div class="seg sm" role="group" aria-label="Theme">' +
      [["", "Auto"], ["light", "Light"], ["dark", "Dark"]].map(function (o) {
        return '<button aria-selected="' + ((S.theme || "") === o[0]) + '" data-act="theme" data-id="' + o[0] + '">' + o[1] + "</button>";
      }).join("") + "</div></div>" +
      '<div class="card"><h3>Undo and resets</h3>' +
      '<p class="muted small">' + (UNDO
        ? "Last change: " + esc(UNDO.label) + " · " + rel(UNDO.at) + "."
        : "No change to undo yet.") + "</p>" +
      '<div class="item-actions">' +
      '<button class="btn sm ghost" data-act="clear-checks"' + (checkedCount() ? "" : " disabled") + ">" +
      (checkedCount() ? "Clear all " + checkedCount() + (checkedCount() === 1 ? " check mark" : " check marks") : "No check marks to clear") + "</button>" +
      '<button class="btn sm ghost" data-act="undo-last"' + (UNDO ? "" : " disabled") + ">Undo last change</button></div>" +
      (CLEARASK && checkedCount()
        ? '<div class="confirm"><p><b>Clear the check marks on all ' + checkedCount() + (checkedCount() === 1 ? " company?" : " companies?") + "</b> Your statuses, notes, follow-up dates and shortlist stay. This is the way back if you marked everything by mistake, and you can still undo it.</p>" +
          '<div class="item-actions"><button class="btn sm" data-act="clear-checks-yes">Yes, clear them</button>' +
          '<button class="btn sm ghost" data-act="clear-checks-no">Cancel</button></div></div>'
        : "") +
      '<p class="muted small">The check mark is only a tally of what you have looked at. Clearing it changes nothing else.</p></div>' +
      '<div class="card" id="dataCard"><h3>Your data</h3>' +
      '<p class="muted small">Saved in this browser only.' + (bytes ? " " + Math.round(bytes / 1024) + " KB." : "") + "</p>" +
      '<div class="item-actions"><button class="btn sm" data-act="backup-download">Download backup (.json)</button>' +
      '<button class="btn sm ghost" data-act="backup-import">Import backup (.json)</button>' +
      '<button class="btn sm ghost" data-act="export-csv">Export a spreadsheet (.csv)</button></div>' +
      '<input id="backupFile" type="file" accept=".json,application/json" hidden>' +
      '<p class="muted small">Keep it before changing phones.</p>' +
      '<details class="adv"><summary>Paste a backup instead</summary>' +
      '<div class="item-actions"><button class="btn sm ghost" data-act="backup">Show backup text</button>' +
      '<button class="btn sm ghost" data-act="restore">Restore from text</button></div>' +
      '<textarea id="backupBox" class="ta" rows="6" hidden placeholder="Paste a backup here, then tap Save"></textarea>' +
      '<button class="btn sm" id="saveRestore" hidden>Save this backup</button></details></div>' +
      (Array.isArray(DATA.sites) && DATA.sites.length
        ? '<div class="card"><h3>Other websites</h3><ul class="list">' + DATA.sites.map(function (w) {
            return '<li><a href="' + esc(w.url) + '" target="_blank" rel="noopener noreferrer">' + esc(w.name) + " ↗</a> " + esc(w.desc || "") + "</li>";
          }).join("") + "</ul></div>"
        : "") +
      '<details class="fold"><summary>What Nerd can and cannot do</summary><ul class="list" style="padding:0 12px 10px">' +
      "<li>" + companyReaderCount() + " of the " + CO.length + " careers pages have a reader that has been tested against the live site. The rest open in your browser and you mark them yourself.</li>" +
      "<li>ICAI's board is read on the same schedule. It is open to anyone, so entries that cannot be read as a clean row are marked and kept out of the main list.</li>" +
      "<li>GST and MCA cannot be read by a scheduled job. When a read fails, the last list is kept with its dates and labelled.</li>" +
      "<li>Nothing is sent to any company from here. You apply yourself.</li>" +
      "<li>Data version " + esc(DATA.updated || "") + ". App data lives in this browser, so use a backup before changing phones.</li>" +
      "</ul></details>" +
      '<p class="muted small center">Sources: company careers pages, ICAI, Income Tax, CBIC, MCA.</p>';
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
      appliedBlock(id, "c") +
      replyBlock(id, "c") +
      '<label class="field"><span>Follow up on</span><input id="cfollow" type="date" value="' + esc(S.followup[id] || "") + '"></label>' +
      interviewBlock(id, "c") +
      capBlock(id, "c") +
      '<label class="field"><span>Note</span><textarea id="cNote" class="ta" rows="3" placeholder="Referral, what they said">' + esc(S.notes[id] || "") + "</textarea></label>" +
      '<label class="field"><span>Careers link</span><input id="cUrl" type="url" inputmode="url" value="' + esc(url) + '" placeholder="https://"></label>' +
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
    notices: { title: "Notices", view: viewUpdates },
    sources: { title: "Sources", view: viewSources },
    tools: { title: "Tools", view: viewTools },
    forms: { title: "Forms", view: viewForms },
    settings: { title: "Settings", view: viewSettings }
  };
  function routeName() {
    var h = String(location.hash || "").replace(/^#\/?/, "").split("?")[0];
    /* The notices page used to live at #/updates. Old links and bookmarks still
       work: they resolve to the same page under its proper name. */
    if (h === "updates") h = "notices";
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
    var online = navigator.onLine !== false;
    if (!J.loaded && !U.loaded) { el.textContent = "Loading"; el.className = "fresh"; el.removeAttribute("title"); return; }
    /* The time the checker last read the sources. A page load only re-reads the
       two data files, so it must not be shown as fresh data. */
    var at = ms(J.updated);
    var failed = (U.sources.gst || {}).status === "unreadable";
    el.className = "fresh" + (!online ? " offline" : failed ? " warn" : "");
    if (!online) {
      el.textContent = "Offline · saved data" + (at ? " from " + rel(at) : "");
      el.title = "You are offline. Nerd is showing the last data it saved on this device; nothing is being read from the sources.";
    } else {
      el.textContent = at ? "Sources read " + rel(at) : "No data yet";
      el.title = at
        ? "Online. The scheduled checker last read the sources " + rel(at) + ". Opening or refreshing this page does not re-read them."
        : "Online. No data file has been read yet.";
    }
    el.setAttribute("aria-label", el.textContent + ". " + el.title);
  }
  function navCounts() {
    var newCount = newJobs().length;
    var updCount = updateItems().filter(function (i) { return ms(i.seen) > S.seenUpdates; }).length;
    $$("[data-count]").forEach(function (b) {
      var k = b.getAttribute("data-count");
      var n = k === "vacancies" ? newCount : k === "notices" ? updCount : 0;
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
    document.body.setAttribute("data-route", name);
    $("#view").innerHTML = ROUTES[name].view();
    var v = $("#view");
    v.classList.remove("enter");
    void v.offsetWidth;
    v.classList.add("enter");
    $$("[data-route]").forEach(function (a) {
      var on = a.getAttribute("data-route") === name;
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    freshness();
    navCounts();
    var note = $("#railNote");
    if (note) note.textContent = J.updated ? "Data " + rel(J.updated) : "";
    fillRails(name);
    if (name === "companies") bindCompanyInputs();
    if (name === "vacancies") keepTabVisible();
  }
  /* The rail keeps the company list, so it is rebuilt with the view but its
     own scroll position is kept. */
  function fillRails(name) {
    var boxes = [
      { el: $("#railCo"), route: "companies", build: function () { return railCompanies(companiesFiltered(), openCompany(companiesFiltered())); } },
      { el: $("#railVac"), route: "vacancies", build: railVacancies },
      { el: $("#railNtc"), route: "notices", build: railNotices }
    ];
    boxes.forEach(function (b) {
      var box = b.el;
      if (!box) return;
      if (name !== b.route) { box.hidden = true; box.innerHTML = ""; return; }
      var keep = 0;
      var list = box.querySelector(".co-rail-list");
      if (list) keep = list.scrollTop;
      box.hidden = false;
      box.innerHTML = b.build();
      var fresh = box.querySelector(".co-rail-list");
      if (fresh) fresh.scrollTop = keep;
    });
  }
  function bindCompanyInputs() {
    var q = $("#cq"), sort = $("#csort");
    if (q) q.addEventListener("input", function () { CFILTER.q = this.value; render(); var n = $("#cq"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } });
    if (sort) sort.addEventListener("change", function () { CFILTER.sort = this.value; render(); });
    var rq = $("#coq");
    if (rq) rq.addEventListener("input", function () {
      CFILTER.q = this.value;
      render();
      var n = $("#coq");
      if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
    });
  }

  /* A long headline is cut at a word boundary with an ellipsis, never mid-word,
     and an official link loses the stray hashes and the old host name. */
  function clipTitle(text, max) {
    var t = String(text || "").replace(/\s+/g, " ").trim();
    var limit = max || 240;
    if (t.length > limit) {
      var cut = t.slice(0, limit);
      var space = cut.lastIndexOf(" ");
      return (space > limit * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.\-]+$/, "") + "…";
    }
    /* An older copy of the data was cut at exactly 240 characters mid-word and
       saved that way; it cannot be rebuilt, so it is at least marked as cut. */
    if (t.length >= 238 && !/[.…!?]$/.test(t)) return t.replace(/[\s,;:\-]+$/, "") + "…";
    return t;
  }
  function cleanLink(href) {
    var u = String(href || "").trim();
    if (!u) return "";
    u = u.replace(/#+$/, "").replace(/\?$/, "");
    u = u.replace(/^https?:\/\/wwwnew\.incometax\.gov\.in/i, "https://www.incometax.gov.in");
    u = u.replace(/^https?:\/\/www\.incometax\.gov\.in/i, "https://www.incometax.gov.in");
    u = u.replace(/^https?:\/\/incometax\.gov\.in/i, "https://www.incometax.gov.in");
    return u;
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
      url = cleanLink(url);
      var id = "itd:" + (date + "|" + title).replace(/[^a-z0-9]+/gi, "-").slice(-80);
      out.push({ id: id, source: "itd", sourceName: "Income Tax", title: clipTitle(title), date: date, url: url, seen: new Date().toISOString() });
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
    var before = S.checks[id];
    var name = (BY_ID[id] || {}).name || "Company";
    pushUndo("marked " + name + " checked");
    S.checks[id] = Date.now();
    save();
    render();
    toast(name + " checked", {
      label: "Undo",
      fn: function () {
        if (before) S.checks[id] = before; else delete S.checks[id];
        /* The check is back the way it was, so there is nothing left to undo:
           otherwise Settings keeps offering to undo a change that never stuck. */
        UNDO = null;
        saveUndo();
        save();
        render();
        toast("Undone");
      }
    });
  }
  /* Reads the applied date and email out of whichever panel is open. */
  function saveApplied(id, pre) {
    var d = ($("#" + pre + "Applied") || {}).value || "";
    var to = (($("#" + pre + "AppliedTo") || {}).value || "").trim();
    S.applied = S.applied || {};
    if (d || to) S.applied[id] = { date: d, to: to };
    else delete S.applied[id];
  }
  function saveCap(id, pre) {
    var max = Number((($("#" + pre + "Cap") || {}).value || "").replace(/[^0-9]/g, ""));
    var req = (($("#" + pre + "Req") || {}).value || "").trim();
    S.caps = S.caps || {};
    if (max || req) S.caps[id] = { max: max || 0, req: req };
    else delete S.caps[id];
  }
  function logEntry(kind, id, pre) {
    var isReply = kind === "reply";
    var dateEl = $("#" + pre + (isReply ? "ReplyDate" : "IntDate"));
    var noteEl = $("#" + pre + (isReply ? "ReplyNote" : "IntNote"));
    var note = noteEl ? String(noteEl.value || "").trim() : "";
    if (!note) { toast(isReply ? "Write what they said first" : "Write the note first"); return; }
    var date = (dateEl && dateEl.value) || new Date().toISOString().slice(0, 10);
    var name = (BY_ID[id] || {}).name || "the company";
    pushUndo((isReply ? "logged a reply for " : "logged an interview at ") + name);
    var box = isReply ? "replies" : "interviews";
    S[box] = S[box] || {};
    S[box][id] = (S[box][id] || []).concat([{ date: date, note: note, at: Date.now() }]);
    save();
    var inDrawer = !$("#drawer").hidden;
    render();
    if (inDrawer) companySheet(id);
    toast(isReply ? "Reply logged" : "Interview logged");
  }
  function dropEntry(kind, id, t) {
    var box = kind === "reply" ? "replies" : "interviews";
    var date = t.getAttribute("data-date");
    var note = t.getAttribute("data-note");
    var list = (S[box] || {})[id] || [];
    var hit = -1;
    list.forEach(function (r, i) { if (hit < 0 && r.date === date && r.note === note) hit = i; });
    if (hit < 0) return;
    pushUndo((kind === "reply" ? "removed a reply for " : "removed an interview note for ") + ((BY_ID[id] || {}).name || "the company"));
    list.splice(hit, 1);
    S[box][id] = list;
    save();
    var inDrawer = !$("#drawer").hidden;
    render();
    if (inDrawer) companySheet(id);
    toast(kind === "reply" ? "Reply removed" : "Note removed");
  }
  /* A phone has no rail: after picking from the list, the open item is above,
     so bring it into view instead of leaving the reader in the list. */
  function jumpToDetail(keepY) {
    var d = $(".vac-detail");
    if (d && window.innerWidth < 900) { d.scrollIntoView({ block: "start" }); return; }
    window.scrollTo(0, keepY);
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
      case "vtab": VTAB = id; ICAI_SHOWN = 12; VSEL = ""; render(); return;
      case "vfilter": VFILTER[id] = !VFILTER[id]; render(); return;
      case "vclear": VFILTER = { ncr: false, noloc: false, audit: false, fresh: false, big4: false }; VSEARCH = { q: "", sort: "lead" }; render(); return;
      case "mark-applied": {
        var mj = allJobs().filter(function (x) { return x.id === id; })[0];
        pushUndo("marked " + ((mj && mj.company) || "a lead") + " applied");
        setLeadStatus(id, "applied");
        render();
        toast("Marked applied");
        return;
      }
      case "goto-backup": {
        go("settings");
        setTimeout(function () {
          var el = document.getElementById("dataCard");
          if (el) el.scrollIntoView({ block: "center" });
        }, 80);
        return;
      }
      case "save-job": toggleSave(id); render(); toast(isSaved(id) ? "Saved to your shortlist" : "Removed from your shortlist"); return;
      case "icai-range": ICAI_RECENT = id === "recent"; ICAI_SHOWN = 12; render(); return;
      case "icai-more": ICAI_SHOWN += 12; render(); return;
      case "notices-more": USHOWN += 8; render(); return;
      case "ngmore": NEXP[id] = !NEXP[id]; render(); return;
      case "upick": {
        USEL = id;
        var ky = window.scrollY;
        render();
        jumpToDetail(ky);
        return;
      }
      case "vpick": {
        VSEL = id;
        var keepY = window.scrollY;
        render();
        jumpToDetail(keepY);
        return;
      }
      case "undo-last": undoLast(); return;
      case "clear-checks": CLEARASK = true; render(); return;
      case "clear-checks-no": CLEARASK = false; render(); return;
      case "clear-checks-yes": {
        CLEARASK = false;
        var nChecks = checkedCount();
        if (!nChecks) { toast("No check marks to clear"); render(); return; }
        pushUndo("cleared " + nChecks + (nChecks === 1 ? " check mark" : " check marks"));
        S.checks = {};
        save();
        render();
        toast("Cleared " + nChecks + (nChecks === 1 ? " check mark" : " check marks"), { label: "Undo", fn: undoLast });
        return;
      }
      case "ufilter": UFILTER = id; render(); return;
      case "live-itd": checkITD(); return;
      case "ctier": CFILTER.tier = Number(id); render(); return;
      case "ccity": CFILTER.city = id; render(); return;
      case "cclear": CFILTER = { tier: 0, city: "All", type: "all", q: "", sort: "best", status: "" }; render(); return;
      case "cstatus": CFILTER.status = CFILTER.status === id ? "" : id; render(); return;
      case "star": {
        S.stars = S.stars || {};
        if (S.stars[id]) delete S.stars[id]; else S.stars[id] = Date.now();
        save(); render();
        toast(S.stars[id] ? ((BY_ID[id] || {}).name || "Company") + " pinned" : "Unpinned");
        return;
      }
      case "bookmark": {
        S.bookmarks = S.bookmarks || {};
        if (S.bookmarks[id]) delete S.bookmarks[id]; else S.bookmarks[id] = Date.now();
        save(); render();
        toast(S.bookmarks[id] ? "Notice saved" : "Notice removed");
        return;
      }
      case "company": companySheet(id); return;
      case "co-pick": {
        S.selCompany = id;
        save();
        render();
        var panel = $("#view");
        if (panel && panel.scrollTo) panel.scrollTo(0, 0);
        return;
      }
      case "save-company-panel": {
        pushUndo("saved the notes on " + ((BY_ID[id] || {}).name || "the company"));
        var pu = ($("#coUrl") || {}).value || "";
        var pn = ($("#coNote") || {}).value || "";
        var pf = ($("#coFollow") || {}).value || "";
        if (pu.trim()) S.careers[id] = pu.trim(); else delete S.careers[id];
        if (pn.trim()) S.notes[id] = pn.trim(); else delete S.notes[id];
        if (pf) S.followup[id] = pf; else delete S.followup[id];
        saveApplied(id, "co");
        saveCap(id, "co");
        save();
        render();
        toast("Saved");
        return;
      }
      case "add-reply": logEntry("reply", id, $("#drawer").hidden ? "co" : "c"); return;
      case "add-interview": logEntry("interview", id, $("#drawer").hidden ? "co" : "c"); return;
      case "del-reply": dropEntry("reply", id, t); return;
      case "del-interview": dropEntry("interview", id, t); return;
      case "open-careers": S.checks[id] = Date.now(); save(); return;
      case "check": markChecked(id); if (!$("#drawer").hidden) companySheet(id); return;
      case "status": {
        var want = t.getAttribute("data-status");
        var coName = (BY_ID[id] || {}).name || "the company";
        var wasDrawer = !$("#drawer").hidden;
        if ((S.status[id] || "") === want) {
          /* A second tap on the status that is already set clears it. */
          pushUndo("cleared " + coName + "'s status");
          delete S.status[id];
          save(); render(); if (wasDrawer) companySheet(id);
          toast("Status cleared");
          return;
        }
        pushUndo("set " + coName + " to " + statusLabel(want));
        S.status[id] = want;
        save(); render(); if (wasDrawer) companySheet(id);
        return;
      }
      case "save-company": {
        pushUndo("saved the notes on " + ((BY_ID[id] || {}).name || "the company"));
        var u = ($("#cUrl") || {}).value || "";
        var n = ($("#cNote") || {}).value || "";
        var fu = ($("#cfollow") || {}).value || "";
        if (u.trim()) S.careers[id] = u.trim(); else delete S.careers[id];
        if (n.trim()) S.notes[id] = n.trim(); else delete S.notes[id];
        if (fu) S.followup[id] = fu; else delete S.followup[id];
        saveApplied(id, "c");
        saveCap(id, "c");
        save(); closeDrawer(); render(); toast("Saved"); return;
      }
      case "open-job": {
        var jj = allJobs().filter(function (x) { return x.id === id; })[0];
        if (jj) { S.seenJobs = Math.max(S.seenJobs, seenMs(jj) || 0); save(); }
        return;
      }
      case "prep": {
        var pj = allJobs().filter(function (x) { return x.id === id; })[0];
        if (!pj) { toast("That vacancy is gone"); return; }
        var bits = ["I am preparing for a " + (jobType(pj) === "articleship" ? "CA articleship" : "industrial training") + " application."];
        bits.push("Company: " + pj.company + ".");
        bits.push("Role: " + pj.title + ".");
        if (pj.location) bits.push("Location: " + (/^\d{6}$/.test(pj.location) ? "pincode " + pj.location : pj.location) + ".");
        if (pj.deadline) bits.push("Last date: " + pj.deadline + ".");
        if (pj.url) bits.push("Posting: " + pj.url);
        bits.push("Brief me on what this firm does in India, what an article assistant there actually does day to day, and six questions they are likely to ask, with short model answers. Then a 150-word covering note I can adapt. Keep it specific to this posting.");
        copyText(bits.join(" "), "Prep prompt copied");
        return;
      }
      case "copy-shortlist": {
        var saved = vacancySets().saved;
        if (!saved.length) { toast("Nothing on the shortlist yet"); return; }
        var text = "Nerd shortlist · " + saved.length + (saved.length === 1 ? " lead" : " leads") + "\n\n" +
          saved.map(function (j) {
            var city = j.location ? (/^\d{6}$/.test(j.location) ? "Pincode " + j.location : j.location) : "";
            return [j.company, j.title, city, j.url || ""].filter(Boolean).join(" · ");
          }).join("\n");
        copyText(text, "Shortlist copied as text");
        return;
      }
      case "calc": openCalc(id); return;
      case "forms": go("forms"); return;
      case "forms-retry": FORMS.error = ""; FORMS.loaded = false; FORMS.busy = false; render(); return;
      case "add-job": addJobSheet(); return;
      case "save-job": {
        var co = $("#vCo").value === "__other" ? ($("#vOther").value || "").trim() : $("#vCo").value;
        var coLabel = co;
        var title = ($("#vTitle").value || "").trim();
        if (!co || !title) { toast("Add a company and a role"); return; }
        var match = CO.filter(function (c) { return c.name === co; })[0];
        pushUndo("added a vacancy at " + coLabel);
        S.manual.push({
          id: "m" + Date.now(), company: co, title: title, type: $("#vType").value,
          deadline: $("#vDeadline").value || "", url: ($("#vUrl").value || "").trim(),
          location: match ? match.city : "", found: Date.now()
        });
        save(); closeDrawer(); render(); toast("Vacancy saved"); return;
      }
      case "del-job":
        pushUndo("removed a vacancy you added");
        S.manual = (S.manual || []).filter(function (j) { return j.id !== id; });
        save(); render(); toast("Removed"); return;
      case "close-drawer": closeDrawer(); return;
      case "backup-download": {
        try {
          var payload = JSON.stringify(S, null, 2);
          var blob = new Blob([payload], { type: "application/json" });
          var url = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = url;
          a.download = "nerd-backup-" + new Date().toISOString().slice(0, 10) + ".json";
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
          S.lastBackup = Date.now(); save();
          toast("Backup downloaded");
        } catch (e) { toast("Could not make the file. Use the text backup instead."); }
        return;
      }
      case "theme": {
        S.theme = id || "";
        save();
        applyTheme();
        render();
        toast(S.theme ? "Theme: " + (S.theme === "dark" ? "dark" : "light") : "Theme: follow the phone");
        return;
      }
      case "export-csv": {
        exportCsv();
        return;
      }
      case "backup-import": {
        var f = $("#backupFile");
        if (f) f.click(); else toast("This browser cannot pick a file here. Use the text backup.");
        return;
      }
      case "backup": {
        var box = $("#backupBox");
        box.hidden = false; box.value = JSON.stringify(S); box.select();
        S.lastBackup = Date.now(); save();
        toast("Backup text ready. Copy it somewhere safe."); return;
      }
      case "restore": {
        var b = $("#backupBox");
        b.hidden = false; b.value = ""; b.placeholder = "Paste your backup here, then tap Save this backup";
        $("#saveRestore").hidden = false; b.focus(); return;
      }
    }
  }
  function applyBackup(p) {
    if (!p || typeof p !== "object") throw new Error("not an object");
    pushUndo("restored a backup");
    Object.keys(DEFAULTS).forEach(function (k) { if (p[k] !== undefined) S[k] = p[k]; });
    save(); render();
  }
  function saveRestore() {
    try {
      applyBackup(JSON.parse($("#backupBox").value));
      $("#backupBox").hidden = true; $("#saveRestore").hidden = true;
      toast("Backup restored");
    } catch (e) { toast("That text is not a Nerd backup"); }
  }
  function bindSettings() {
    var iv = $("#setInterval");
    if (iv) iv.addEventListener("change", function () { S.interval = Number(this.value); save(); render(); toast("Re-check every " + S.interval + " days"); });
    var fd = $("#setFeed");
    if (fd) fd.addEventListener("change", function () { S.feedUrl = this.value.trim(); save(); loadFeeds(); render(); });
    var g1 = $("#setG1"), g2 = $("#setG2");
    function saveAttempts() {
      S.attempts = { g1: Number((g1 && g1.value) || 0) || 0, g2: Number((g2 && g2.value) || 0) || 0 };
      save();
      var n = $("#attemptNote");
      if (n) n.textContent = "Saved. Firms with a lower cap are flagged in Companies.";
    }
    if (g1) g1.addEventListener("change", saveAttempts);
    if (g2) g2.addEventListener("change", saveAttempts);
    var sr = $("#saveRestore");
    if (sr) sr.addEventListener("click", saveRestore);
    var bf = $("#backupFile");
    if (bf) bf.addEventListener("change", function () {
      var file = this.files && this.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          applyBackup(JSON.parse(String(reader.result)));
          S.lastBackup = Date.now(); save();
          toast("Backup imported");
        } catch (e) { toast("That file is not a Nerd backup"); }
      };
      reader.onerror = function () { toast("Could not read that file"); };
      reader.readAsText(file);
      this.value = "";
    });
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
    applyTheme();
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
      if (e.target && e.target.id === "uq") {
        UQ = e.target.value;
        render();
        var uq = $("#uq");
        if (uq) { uq.focus(); uq.setSelectionRange(uq.value.length, uq.value.length); }
      }
      if (e.target && e.target.id === "fq") {
        FORMSQ = e.target.value.trim().toLowerCase();
        render();
        var fq = $("#fq");
        if (fq) { fq.focus(); fq.setSelectionRange(fq.value.length, fq.value.length); }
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
    window.addEventListener("online", function () { freshness(); });
    window.addEventListener("offline", function () { freshness(); });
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
