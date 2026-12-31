/* ArticleTrail.
   Static site, no build step. Reads jobs.json and updates.json, which the GitHub
   checker writes on a schedule, and keeps his own checks, statuses and notes in
   this browser only. */
(function () {
  "use strict";

  var DATA = globalThis.LAADLE_DATA || { companies: [], sources: [], sites: [] };
  var CO_ALL = DATA.companies || [];
  var CO = CO_ALL.slice();   /* companies he has not hidden; see refreshCO() */
  var BY_ID = {};
  /* Companies whose mark is in assets/logos/ (filled in from what was fetched). */
  /* Logos fetched from each company's own site (apple-touch-icon or favicon,
     kept only where the mark still reads at 26px). Everything else falls back
     to the initials monogram. */
  var LOGO = {"citi": 1, "barclays": 1, "microsoft": 1, "hsbc": 1, "blinkit": 1, "airtel": 1, "avery-dennison": 1, "dbs": 1, "mizuho": 1, "aditya-birla-finance": 1, "consilio": 1, "payu": 1, "signify": 1, "reckitt": 1, "cardekho": 1, "cars24": 1, "fti": 1, "ht": 1, "ipv": 1, "indigo": 1, "lenskart": 1, "pepsico": 1, "schneider": 1, "tata-1mg": 1, "dabur": 1, "paytm": 1, "reliance-met": 1, "urban-company": 1, "world-bank": 1, "deloitte": 1, "pwc": 1, "ey": 1, "grant-thornton": 1, "bdo": 1, "kpmg": 1};
  // Wordmarks keep their own aspect ratio: a square tile would shrink them to mush.
  var WIDE = { "kpmg": [68, 48] };
  CO_ALL.forEach(function (c) { BY_ID[c.id] = c; });

  var STORE = "laadle.v1";          /* unchanged, so an existing install keeps its data */
  /* Nothing is written to this device until he has seen the notice and agreed. */
  var CONSENT_KEY = "nerd.consent.v1";
  var CONSENT = (function () {
    try { var c = JSON.parse(localStorage.getItem(CONSENT_KEY) || "null"); return c && c.v === 1 && c.adult ? c : null; } catch (e) { return null; }
  })();
  var NOSAVE = !CONSENT;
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
    backupSig: "",         /* fingerprint of his data at that backup, to spot unsaved work */
    stars: {},             /* companies he pinned to the top */
    bookmarks: {},         /* notices he kept */
    theme: "",             /* "", "light" or "dark"; empty follows the device */
    applied: {},           /* company id -> { date, email } */
    replies: {},           /* company id -> [{ date, text }] */
    interviews: {},        /* company id -> [{ date, text }] */
    elig: {},              /* company id -> { max, req } */
    attempts: { g1: "", g2: "" },  /* his own CA Inter attempts, per group */
    interviewAt: {},       /* company id -> "YYYY-MM-DDTHH:MM", the interview he has booked */
    hidden: {},            /* company id -> 1, firms he removed from the lists (reversible) */
    learn: { done: {}, rep: {}, ipos: [] },  /* study progress, report workspaces, his IPO watchlist */
    gmailConsentAt: 0,     /* when he agreed to the Gmail scan; 0 means not agreed */
    gmailClientId: ""      /* his own Google client ID, for finding replies in Gmail */
  };
  var S = load();
  normState();
  /* One change back, kept apart from the main store so a backup never carries
     it. Survives a reload, so the way back is still there after the toast. */
  var UNDO_KEY = "laadle.undo.v1";
  var UNDO = loadUndo();
  if (!Array.isArray(S.shortlist)) { S.shortlist = []; save(); }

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
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  /* Today on this device's clock, as YYYY-MM-DD (not UTC, so 1 a.m. in India is still today). */
  function todayISO() { var d = new Date(); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function clip(s, n) { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  var BACKUP_KEYS = ["status", "checks", "notes", "followup", "stars", "careers", "applied", "replies", "interviews", "elig", "attempts", "interviewAt", "hidden", "learn"];
  function userSig() {
    var o = {};
    BACKUP_KEYS.forEach(function (k) { o[k] = S[k]; });
    var s = JSON.stringify(o), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return s.length + ":" + h;
  }
  function hasUserData() {
    return BACKUP_KEYS.some(function (k) {
      var v = S[k];
      return k === "attempts" ? (v && (v.g1 !== "" || v.g2 !== "")) : (v && Object.keys(v).length);
    });
  }
  function logOf(map, id) { return map && Array.isArray(map[id]) ? map[id] : []; }
  function latestEntry(list) {
    var best = null;
    list.forEach(function (e) { if (!best || String(e.date || "") >= String(best.date || "")) best = e; });
    return best;
  }
  /* Older saves have none of the newer keys; make sure each is a fresh object. */
  function normState() {
    ["applied", "replies", "interviews", "elig", "interviewAt", "hidden"].forEach(function (k) {
      S[k] = (S[k] && typeof S[k] === "object" && !Array.isArray(S[k])) ? Object.assign({}, S[k]) : {};
    });
    var at = (S.attempts && typeof S.attempts === "object") ? S.attempts : {};
    S.attempts = { g1: at.g1 == null ? "" : String(at.g1), g2: at.g2 == null ? "" : String(at.g2) };
    var ln = (S.learn && typeof S.learn === "object") ? S.learn : {};
    S.learn = { done: Object.assign({}, ln.done), rep: Object.assign({}, ln.rep), ipos: Array.isArray(ln.ipos) ? ln.ipos : [] };
    refreshCO();
  }
  /* Hidden firms drop out of every list, count and reminder, and come back from Settings. */
  function refreshCO() {
    CO = CO_ALL.filter(function (c) { return !(S.hidden && S.hidden[c.id]); });
    FIRM_KEYS = null;
  }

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
    if (NOSAVE) return;
    try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) {}
  }
  function loadUndo() {
    try { return JSON.parse(localStorage.getItem(UNDO_KEY) || "null"); } catch (e) { return null; }
  }
  function saveUndo() {
    if (NOSAVE) return;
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
    normState();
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
  function csvLog(list) { var e = latestEntry(list); return e ? e.date + ": " + e.text : ""; }
  /* One row per company, the columns he asked for, straight from the device store. */
  function exportCsv() {
    var head = ["Company", "City", "Stipend", "Tier", "Status", "Follow-up date", "Last checked", "Careers URL", "Notes", "Applied on", "Sent to", "Latest reply", "Interview note", "Max CA Inter attempts", "Other requirement"];
    var lines = [head.join(",")];
    CO.forEach(function (c) {
      var lc = lastCheck(c);
      lines.push([
        c.name,
        c.city,
        c.salary || "",
        TIER[c.tier] || "",
        S.status[c.id] ? STATUS_LABEL[S.status[c.id]] : "",
        S.followup[c.id] || "",
        lc ? new Date(lc).toISOString().slice(0, 10) : "",
        careersUrl(c) || "",
        S.notes[c.id] || "",
        (S.applied[c.id] || {}).date || "",
        (S.applied[c.id] || {}).email || "",
        csvLog(logOf(S.replies, c.id)),
        csvLog(logOf(S.interviews, c.id)),
        (S.elig[c.id] || {}).max || "",
        (S.elig[c.id] || {}).req || ""
      ].map(csvCell).join(","));
    });
    var blob = new Blob(["\ufeff" + lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "articletrail-companies-" + new Date().toISOString().slice(0, 10) + ".csv";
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


  /* ---------- calendar reminders ----------
     A standard .ics file opens in the phone's own calendar, and a link opens
     Google Calendar with the event filled in. Nothing is sent anywhere by ArticleTrail. */
  function icsStamp() { var d = new Date(); return d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) + "T" + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + "Z"; }
  function icsText(s) { return String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
  function icsFold(line) { var out = []; while (line.length > 73) { out.push(line.slice(0, 73)); line = " " + line.slice(73); } out.push(line); return out.join("\r\n"); }
  function ymd(iso) { return String(iso).replace(/-/g, ""); }
  function dayAfter(iso) { var d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + 1); return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()); }
  function stampLocal(d) { return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "T" + pad2(d.getHours()) + pad2(d.getMinutes()) + "00"; }
  function interviewRange(at) { var s = new Date(at), e = new Date(at); e.setHours(e.getHours() + 1); return [stampLocal(s), stampLocal(e)]; }
  function dTime(at) {
    var d = new Date(at);
    if (isNaN(d)) return at;
    return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  }
  function calEvents(ids, kind) {
    var out = [];
    ids.forEach(function (id) {
      var c = BY_ID[id];
      if (!c) return;
      if (S.followup[id] && kind !== "interview") out.push({ kind: "followup", id: id, name: c.name, date: S.followup[id] });
      if (S.interviewAt[id] && kind !== "followup") out.push({ kind: "interview", id: id, name: c.name, at: S.interviewAt[id] });
    });
    return out;
  }
  function buildICS(events) {
    var L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ArticleTrail//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
    events.forEach(function (e) {
      var url = careersUrl(BY_ID[e.id] || {}) || "";
      L.push("BEGIN:VEVENT", "DTSTAMP:" + icsStamp());
      if (e.kind === "followup") {
        L.push("UID:nerd-fu-" + e.id + "-" + ymd(e.date) + "@nerd", "DTSTART;VALUE=DATE:" + ymd(e.date), "DTEND;VALUE=DATE:" + dayAfter(e.date),
          "SUMMARY:" + icsText("Follow up: " + e.name),
          "DESCRIPTION:" + icsText("Follow up on your application to " + e.name + "." + (url ? " Careers page: " + url : "")),
          "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsText("Follow up: " + e.name), "TRIGGER:PT9H", "END:VALARM");
      } else {
        var r = interviewRange(e.at);
        L.push("UID:nerd-iv-" + e.id + "-" + r[0] + "@nerd", "DTSTART:" + r[0], "DTEND:" + r[1],
          "SUMMARY:" + icsText("Interview: " + e.name),
          "DESCRIPTION:" + icsText("Interview with " + e.name + ". Check your notes in ArticleTrail before you go." + (url ? " Careers page: " + url : "")),
          "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsText("Interview tomorrow: " + e.name), "TRIGGER:-P1D", "END:VALARM",
          "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsText("Interview in one hour: " + e.name), "TRIGGER:-PT1H", "END:VALARM");
      }
      L.push("END:VEVENT");
    });
    L.push("END:VCALENDAR");
    return L.map(icsFold).join("\r\n") + "\r\n";
  }
  function googleCalUrl(e) {
    var dates = e.kind === "followup" ? ymd(e.date) + "/" + dayAfter(e.date) : interviewRange(e.at).join("/");
    var title = (e.kind === "followup" ? "Follow up: " : "Interview: ") + e.name;
    return "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(title) +
      "&dates=" + dates + "&details=" + encodeURIComponent("Added from ArticleTrail.");
  }
  function downloadText(name, text, mime) {
    var blob = new Blob([text], { type: mime });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function upcomingInterviews() {
    var start = new Date(); start.setHours(0, 0, 0, 0);
    var limit = start.getTime() + 30 * 864e5;
    return CO.filter(function (c) { return !!S.interviewAt[c.id]; })
      .map(function (c) { var t = new Date(S.interviewAt[c.id]).getTime(); return { c: c, at: S.interviewAt[c.id], t: t }; })
      .filter(function (x) { return !isNaN(x.t) && x.t >= start.getTime() && x.t <= limit; })
      .sort(function (a, b) { return a.t - b.t; });
  }
  function ivWhen(x) {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var days = Math.floor((x.t - today.getTime()) / 864e5);
    var t = new Date(x.t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    if (days === 0) return "today at " + t;
    if (days === 1) return "tomorrow at " + t;
    return dTime(x.at) + " (in " + days + " days)";
  }

  /* ---------- finding replies in Gmail ----------
     Runs in his browser with his own Google client ID. ArticleTrail asks Google for
     read-only access, lists emails that look like replies from his firms, and
     adds nothing until he has looked at the list and pressed Add. */
  var KEY_STOP = { bank: 1, india: 1, limited: 1, group: 1, capital: 1, the: 1, company: 1, finance: 1, and: 1, ltd: 1, services: 1 };
  var KEY_SHORT_OK = { ey: 1, dbs: 1, pwc: 1, bdo: 1, hsbc: 1, kpmg: 1, hdfc: 1 };
  function firmKeys(c) {
    var keys = {};
    var words = String(c.name || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim().split(/\s+/).filter(function (w) { return w && !KEY_STOP[w]; });
    if (words.length) { keys[words.join(" ")] = 1; keys[words.join("")] = 1; }
    [c.logoDomain, String(careersUrl(c) || "").replace(/^https?:\/\/(www\.|careers\.|jobs\.)?/, "")].forEach(function (h) {
      var root = String(h || "").split("/")[0].split(".")[0].toLowerCase();
      if (root) keys[root] = 1;
    });
    return Object.keys(keys).filter(function (k) { return k.length >= 4 || KEY_SHORT_OK[k]; });
  }
  var FIRM_KEYS = null;
  function matchFirm(from, subject) {
    if (!FIRM_KEYS) FIRM_KEYS = CO.map(function (c) { return { id: c.id, keys: firmKeys(c) }; });
    var hay = " " + (String(from || "") + " " + String(subject || "")).toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
    var best = "", bestLen = 0;
    FIRM_KEYS.forEach(function (f) {
      f.keys.forEach(function (k) {
        if (hay.indexOf(" " + k.replace(/[^a-z0-9]+/g, " ") + " ") !== -1 && k.length > bestLen) { best = f.id; bestLen = k.length; }
      });
    });
    return best;
  }
  function gmailQuery() {
    var ks = {};
    CO.forEach(function (c) { firmKeys(c).forEach(function (k) { ks[k] = 1; }); });
    var parts = Object.keys(ks).map(function (k) { return /\s/.test(k) ? '"' + k + '"' : k; });
    return "newer_than:60d -in:sent -category:promotions from:(" + parts.join(" OR ") + ")";
  }
  function loadGoogleSignIn(cb) {
    if (window.google && google.accounts && google.accounts.oauth2) { cb(); return; }
    var s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = cb;
    s.onerror = function () { toast("Could not load Google sign-in. Check your connection."); };
    document.head.appendChild(s);
  }
  function gmailGet(token, path) {
    return fetch("https://gmail.googleapis.com/gmail/v1/users/me/" + path, { headers: { Authorization: "Bearer " + token } })
      .then(function (r) { if (!r.ok) throw new Error("Gmail said HTTP " + r.status); return r.json(); });
  }
  function gmailFetch(token) {
    toast("Reading your recent email…");
    return gmailGet(token, "messages?maxResults=100&q=" + encodeURIComponent(gmailQuery())).then(function (list) {
      var ids = (list.messages || []).map(function (m) { return m.id; });
      var out = [], i = 0;
      function next() {
        if (i >= ids.length) return Promise.resolve(out);
        var chunk = ids.slice(i, i + 10); i += 10;
        return Promise.all(chunk.map(function (id) {
          return gmailGet(token, "messages/" + id + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject").then(function (m) {
            var h = {};
            ((m.payload && m.payload.headers) || []).forEach(function (x) { h[x.name.toLowerCase()] = x.value; });
            return { id: m.id, from: h.from || "", subject: h.subject || "", date: Number(m.internalDate) || 0, snippet: m.snippet || "" };
          });
        })).then(function (rows) { out = out.concat(rows); return next(); });
      }
      return next();
    });
  }
  function gmailScan() {
    if (!S.gmailConsentAt) { toast("Tick the consent box first"); return; }
    if (!S.gmailClientId) { toast("Add your Google client ID first"); return; }
    loadGoogleSignIn(function () {
      var tc = google.accounts.oauth2.initTokenClient({
        client_id: S.gmailClientId,
        scope: "https://www.googleapis.com/auth/gmail.readonly",
        callback: function (r) {
          if (r.error) { toast("Google said: " + r.error); return; }
          GM_TOKEN = r.access_token;
          gmailFetch(r.access_token).then(gmailReview).catch(function (e) { toast(String(e.message || e)); });
        }
      });
      tc.requestAccessToken({ prompt: "" });
    });
  }
  var GM_MSGS = {};
  function gmailReview(msgs) {
    var logged = {};
    Object.keys(S.replies).forEach(function (id) { logOf(S.replies, id).forEach(function (e) { if (e.mid) logged[e.mid] = 1; }); });
    GM_MSGS = {};
    var rows = (msgs || []).map(function (m) { m.co = matchFirm(m.from, m.subject); return m; })
      .filter(function (m) { return m.co; }).sort(function (a, b) { return b.date - a.date; });
    rows.forEach(function (m) { GM_MSGS[m.id] = m; });
    if (!rows.length) {
      openDrawer("Replies found in Gmail", '<p class="muted">No emails from your firms in the last 60 days. Replies sent from a recruiting platform, with no firm name in the sender or subject, will not be matched. Add those by hand.</p>');
      return;
    }
    var opts = function (sel) { return CO.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === sel ? " selected" : "") + ">" + esc(c.name) + "</option>"; }).join(""); };
    var html = '<p class="muted small">ArticleTrail found ' + rows.length + ' email' + (rows.length === 1 ? "" : "s") + " that look like they come from your firms. Untick any that are not replies, change the firm if it guessed wrong, then add them.</p><div class=\"gm-list\">" +
      rows.map(function (m) {
        var done = !!logged[m.id];
        return '<div class="gm-row"><input type="checkbox" data-gm="' + esc(m.id) + '" aria-label="Add this email"' + (done ? " disabled" : " checked") + ">" +
          '<div><div class="gm-sub">' + esc(new Date(m.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })) + " · " + esc(clip(m.from, 60)) + (done ? " · already logged" : "") + "</div>" +
          '<div class="gm-subject">' + esc(clip(m.subject, 120)) + '</div><div class="gm-sub">' + esc(clip(m.snippet, 140)) + "</div>" +
          '<select class="select sm" data-gm-co="' + esc(m.id) + '" aria-label="Firm"' + (done ? " disabled" : "") + ">" + opts(m.co) + "</select></div></div>";
      }).join("") + '</div><button class="btn wide" type="button" data-act="gmail-add">Add the ticked emails to Replies</button>';
    openDrawer("Replies found in Gmail", html);
  }
  window.NERD_DEV = { gmailReview: gmailReview, matchFirm: matchFirm, buildICS: buildICS };

  /* ---------- applications, replies, interview notes, eligibility ---------- */
  function eligInfo(c) {
    var e = S.elig[c.id] || {};
    var cap = parseInt(e.max, 10);
    var out = { cap: isNaN(cap) ? null : cap, req: String(e.req || "").trim(), bad: false, unknown: false, msg: "" };
    if (out.cap === null) return out;
    var groups = [["Group 1", parseInt(S.attempts.g1, 10)], ["Group 2", parseInt(S.attempts.g2, 10)]];
    var known = groups.filter(function (g) { return !isNaN(g[1]); });
    if (!known.length) { out.unknown = true; return out; }
    var over = known.filter(function (g) { return g[1] > out.cap; });
    if (over.length) {
      out.bad = true;
      out.msg = "This firm allows up to " + out.cap + (out.cap === 1 ? " attempt" : " attempts") + " at CA Inter. You have used " +
        over.map(function (g) { return g[1] + " in " + g[0]; }).join(" and ") + ".";
    }
    return out;
  }
  function eligBanner(c) {
    var el = eligInfo(c);
    if (el.bad) return '<div class="flagbox bad" role="note"><b>Not eligible.</b> ' + esc(el.msg) + " You can still open the firm and read the rule yourself.</div>";
    if (el.cap !== null && el.unknown) return '<div class="flagbox" role="note">This firm allows up to ' + el.cap + (el.cap === 1 ? " attempt" : " attempts") + ' at CA Inter. <a href="#/settings">Add your attempts in Settings</a> to check it.</div>';
    if (el.cap !== null) return '<div class="flagbox ok" role="note">Within this firm\'s limit of ' + el.cap + (el.cap === 1 ? " attempt." : " attempts.") + "</div>";
    return "";
  }
  function trackLines(c) {
    var id = c.id, out = "";
    var el = eligInfo(c);
    if (el.bad) out += '<div class="crow-flag" role="note"><b>Not eligible.</b> ' + esc(el.msg) + "</div>";
    var ap = S.applied[id];
    if (ap && (ap.date || ap.email)) {
      out += '<div class="crow-meta crow-line"><b>Applied</b>' + (ap.date ? " " + esc(dNice(ap.date)) : "") + (ap.email ? " · to " + esc(ap.email) : "") + "</div>";
    }
    var rl = latestEntry(logOf(S.replies, id));
    if (rl) out += '<div class="crow-meta crow-line"><b>Latest reply</b> ' + esc(dNice(rl.date)) + ": " + esc(clip(rl.text, 110)) + "</div>";
    var iv = latestEntry(logOf(S.interviews, id));
    if (iv) out += '<div class="crow-meta crow-line"><b>Interview note</b> ' + esc(dNice(iv.date)) + ": " + esc(clip(iv.text, 110)) + "</div>";
    if (el.req) out += '<div class="crow-meta crow-line"><b>Needs</b> ' + esc(clip(el.req, 90)) + "</div>";
    return out;
  }
  function logBlock(id, p, kind, title, dId, tId, ph, btn) {
    var list = logOf(S[kind], id).map(function (e, i) { return { e: e, i: i }; })
      .sort(function (x, y) { return String(y.e.date).localeCompare(String(x.e.date)) || y.i - x.i; });
    var h = '<div class="co-field"><p class="micro">' + esc(title) + "</p>";
    h += list.length
      ? '<ul class="logs">' + list.map(function (x) {
          return '<li><span class="log-date">' + esc(dNice(x.e.date)) + '</span><span class="log-text">' + esc(x.e.text) + "</span>" +
            '<button class="link" type="button" data-act="log-del" data-kind="' + kind + '" data-id="' + esc(id) + '" data-i="' + x.i + '" aria-label="Remove this entry">Remove</button></li>';
        }).join("") + "</ul>"
      : '<p class="muted small">Nothing yet.</p>';
    h += '<div class="logadd"><input id="' + p + dId + '" type="date" value="' + todayISO() + '" aria-label="Date">' +
      '<textarea id="' + p + tId + '" class="ta" rows="2" placeholder="' + esc(ph) + '"></textarea>' +
      '<button class="btn sm ghost" type="button" data-act="log-add" data-kind="' + kind + '" data-id="' + esc(id) + '">' + esc(btn) + "</button></div></div>";
    return h;
  }
  function trackFields(id, p) {
    var ap = S.applied[id] || {}, el = S.elig[id] || {};
    return '<div class="co-field"><p class="micro">Application</p><div class="field-row">' +
      '<label class="field"><span>Applied on</span><input id="' + p + 'Applied" type="date" value="' + esc(ap.date || "") + '"></label>' +
      '<label class="field"><span>Sent to (email)</span><input id="' + p + 'Email" type="email" inputmode="email" autocomplete="off" placeholder="hr@firm.com" value="' + esc(ap.email || "") + '"></label></div></div>' +
      '<div class="co-field"><p class="micro">Interview and reminders</p><div class="field-row">' +
      '<label class="field"><span>Interview on</span><input id="' + p + 'IntAt" type="datetime-local" value="' + esc(S.interviewAt[id] || "") + '"></label></div>' +
      '<div class="item-actions">' +
      '<button class="btn xs ghost" type="button" data-act="cal-ics" data-id="' + esc(id) + '">Calendar file (.ics)</button>' +
      '<button class="btn xs ghost" type="button" data-act="cal-google" data-kind="followup" data-id="' + esc(id) + '">Google: follow-up</button>' +
      '<button class="btn xs ghost" type="button" data-act="cal-google" data-kind="interview" data-id="' + esc(id) + '">Google: interview</button></div>' +
      '<p class="muted small">Reminders: 9 am on the follow-up day, and a day and an hour before an interview. Save the dates first.</p></div>' +
      logBlock(id, p, "replies", "Replies", "RepDate", "RepText", "What they said", "Add reply") +
      logBlock(id, p, "interviews", "Interview notes", "IntDate", "IntText", "Questions asked, who took the interview, how it went", "Add note") +
      '<div class="co-field"><p class="micro">Remove from my lists</p><div class="item-actions"><button class="btn xs ghost" type="button" data-act="hide-co" data-id="' + esc(id) + '">Hide this firm</button></div><p class="muted small">Hidden firms disappear from every list and count. Restore them in Settings.</p></div>' +
      '<div class="co-field"><p class="micro">Eligibility (optional)</p><div class="field-row">' +
      '<label class="field"><span>Most CA Inter attempts allowed</span><input id="' + p + 'Max" type="number" min="1" max="9" inputmode="numeric" placeholder="No limit set" value="' + esc(el.max == null ? "" : el.max) + '"></label>' +
      '<label class="field"><span>Other hard requirement</span><input id="' + p + 'Req" type="text" placeholder="Degree, prior experience" value="' + esc(el.req || "") + '"></label></div></div>';
  }
  /* Which form is open: the drawer (phones and Today) or the side panel (wide screens). */
  function formPrefix() { var d = $("#drawer"); return d && !d.hidden ? "c" : "co"; }
  function persistAll(id) {
    var drawer = formPrefix() === "c";
    var uEl = $(drawer ? "#cUrl" : "#coUrl"), nEl = $(drawer ? "#cNote" : "#coNote"), fEl = $(drawer ? "#cfollow" : "#coFollow");
    if (uEl) { var u = uEl.value.trim(); if (u) S.careers[id] = u; else delete S.careers[id]; }
    if (nEl) { var n = nEl.value.trim(); if (n) S.notes[id] = n; else delete S.notes[id]; }
    if (fEl) { if (fEl.value) S.followup[id] = fEl.value; else delete S.followup[id]; }
    var p = drawer ? "c" : "co";
    var apD = $("#" + p + "Applied"), apE = $("#" + p + "Email");
    if (apD || apE) {
      var rec = { date: apD ? apD.value : "", email: apE ? apE.value.trim() : "" };
      if (rec.date || rec.email) S.applied[id] = rec; else delete S.applied[id];
    }
    var ia = $("#" + p + "IntAt");
    if (ia) { if (ia.value) S.interviewAt[id] = ia.value; else delete S.interviewAt[id]; }
    var mx = $("#" + p + "Max"), rq = $("#" + p + "Req");
    if (mx || rq) {
      var mv = mx ? parseInt(mx.value, 10) : NaN;
      var er = { max: isNaN(mv) ? "" : Math.max(1, Math.min(9, mv)), req: rq ? rq.value.trim() : "" };
      if (er.max !== "" || er.req) S.elig[id] = er; else delete S.elig[id];
    }
  }
  function reopenAfter(id, fn) {
    var drawer = formPrefix() === "c";
    var panes = drawer ? [$("#drawerBody"), $(".drawer-panel")] : [$("#view")];
    var tops = panes.map(function (n) { return n ? n.scrollTop : 0; });
    fn();
    if (drawer) companySheet(id);
    panes = drawer ? [$("#drawerBody"), $(".drawer-panel")] : [$("#view")];
    panes.forEach(function (n, i) { if (n) n.scrollTop = tops[i] || 0; });
  }
  function nextFollowup() {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var best = null;
    CO.forEach(function (c) {
      var d = S.followup[c.id];
      if (!d) return;
      var days = Math.round((new Date(d + "T00:00:00").getTime() - today.getTime()) / 864e5);
      if (days > 0 && (!best || days < best.days)) best = { c: c, date: d, days: days };
    });
    return best;
  }
  function inWords(days) { return days === 1 ? "tomorrow" : "in " + days + " days"; }
  function fuContext(c) {
    var bits = [], ap = S.applied[c.id], rl = latestEntry(logOf(S.replies, c.id));
    if (ap && ap.date) bits.push("applied " + dNice(ap.date));
    if (rl) bits.push("last reply " + dNice(rl.date));
    return bits.length ? " · " + bits.join(" · ") : "";
  }
  function companyRow(c) {
    var url = careersUrl(c);
    var lc = lastCheck(c);
    var st = S.status[c.id];
    var meta = [TIER[c.tier], c.city, c.salary, st ? STATUS_LABEL[st] : "", lc ? "checked " + rel(lc) : "not checked yet"].filter(Boolean);
    var rs = readerState(c);
    var star = '<button class="star inline" data-act="star" data-id="' + c.id + '" aria-pressed="' + isStarred(c.id) + '" aria-label="' + (isStarred(c.id) ? "Unpin " : "Pin ") + esc(c.name) + '" title="' + (isStarred(c.id) ? "Unpin" : "Pin to the top") + '">' + (isStarred(c.id) ? "★" : "☆") + "</button>";
    return '<div class="crow" data-act="company" data-id="' + c.id + '">' +
      '<div class="crow-main crow-logoed">' + logoTile(c) + '<div class="crow-text"><div class="crow-name"><button class="crow-open" type="button" data-act="company" data-id="' + c.id + '">' + esc(c.name) + "</button>" + star +
      '<span class="pill ' + rs.kind + '">' + rs.text + "</span></div>" +
      '<div class="crow-meta">' + esc(meta.join(" · ")) + "</div>" +
      (rs.note ? '<div class="crow-meta crow-line reader-note">' + esc(rs.note) + "</div>" : "") +
      (c.note ? '<div class="crow-meta">' + esc(c.note) + "</div>" : "") +
      (S.notes[c.id] ? '<div class="crow-meta crow-line">Your note: ' + esc(S.notes[c.id]) + "</div>" : "") +
      (S.followup[c.id] ? '<div class="crow-meta crow-line">Follow up ' + esc(dNice(S.followup[c.id])) + "</div>" : "") +
      trackLines(c) + "</div>" +
      "</div>" +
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
    /* When ArticleTrail first saw it, from the source's own first-seen stamp. */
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
      { name: "GST and CBIC", ok: false, state: "manual", at: U.sources.gst && U.sources.gst.checked, note: "manual",
        title: (U.sources.gst && U.sources.gst.checked ? "tried " + rel(U.sources.gst.checked) + ". " : "") +
          "Opens only in a browser, so a scheduled check cannot read it. The last list it did read is kept." }
    ];
    return '<div class="strip">' + items.map(function (i) {
      return '<div class="strip-item"' + (i.title ? ' title="' + esc(i.title) + '"' : "") + ">" + sourceDot(i.state || (i.ok ? "ok" : "bad")) +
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
    /* Today opens on a photograph with the heading and the counts sitting on
       it. The band runs the full width above the two columns. If the image
       does not load it keeps the wash behind the same scrim, so the white
       text still reads. */
    var hero = '<header class="hero">' +
      '<div class="hero-body"><p class="hero-kicker">' +
      today.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) + "</p>" +
      '<h1>Hello' + (due.length ? ", " + due.length + " to check" : ", you are up to date") + "</h1></div>" +
      '<div class="hero-side">' +
      '<div class="progress hero-ring" style="--p:' + pct(checked, CO.length) + '"><b>' + pct(checked, CO.length) + "%</b></div>" +
      '<dl class="hero-stats">' +
      "<div><dt>" + due.length + "</dt><dd>to check</dd></div>" +
      "<div><dt>" + checked + "</dt><dd>up to date</dd></div>" +
      "<div><dt>" + news.length + "</dt><dd>new</dd></div>" +
      "<div><dt>" + icaiJobs.length + "</dt><dd>ICAI notices</dd></div>" +
      "</dl></div>" +
      "</header>";
    var backupStale = !S.lastBackup || Date.now() - S.lastBackup > 30 * 864e5;
    var unsaved = hasUserData() && S.backupSig !== userSig();
    if (backupStale || (unsaved && Date.now() - (S.lastBackup || 0) > 864e5)) {
      html += '<div class="card nudge"><p><b>' + (unsaved ? "Some of your work is not in a backup." : "Copy your backup.") + "</b> " +
        (S.lastBackup ? "Last one was " + rel(S.lastBackup) + "." : "You have not saved one yet.") +
        " Your checks, notes, replies, interview notes and follow-ups live only in this browser, so a cleared browser or a new phone would lose them.</p>" +
        '<div class="item-actions"><button class="btn sm" data-act="backup-download">Download backup</button>' +
        '<button class="btn sm ghost" data-act="goto-backup">More options</button></div></div>';
    }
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
    var pinned = CO.filter(function (c) { return isStarred(c.id); })
      .sort(function (a, b) { return ((S.status[a.id] === "nothiring") ? 1 : 0) - ((S.status[b.id] === "nothiring") ? 1 : 0); });
    if (pinned.length) {
      html += sectionHead("Pinned", '<button class="link" data-act="goto" data-to="companies">All companies</button>');
      html += '<div class="rows">' + pinned.map(companyRow).join("") + "</div>";
    }
    var fu = followupsDue();
    /* The stats, the source strip and anything closing go in the rail on a
       wide screen; on a phone they follow the lists, which is the order that
       keeps the new vacancies above the fold. */
    var rail = "";
    {
      html += '<div class="today-actions">';
      var ivs = upcomingInterviews();
      if (ivs.length) {
        html += sectionHead("Interviews coming up");
        html += '<div class="rows">' + ivs.slice(0, 5).map(function (x) {
          return '<div class="crow" data-act="company" data-id="' + esc(x.c.id) + '">' +
            '<div class="crow-main"><div class="crow-name"><button class="crow-open" type="button" data-act="company" data-id="' + esc(x.c.id) + '">' + esc(x.c.name) + "</button></div>" +
            '<div class="crow-meta"><b>Interview</b> ' + esc(ivWhen(x)) + esc(fuContext(x.c)) + "</div></div>" +
            '<div class="crow-act"><button class="btn xs" type="button" data-act="cal-ics" data-kind="interview" data-id="' + esc(x.c.id) + '">Add to calendar</button></div></div>';
        }).join("") + "</div>";
      }
      if (fu.length) {
        html += sectionHead("Follow-ups due", '<button class="link" data-act="goto" data-to="companies">All companies</button>');
        html += '<div class="rows">' + fu.slice(0, 5).map(function (x) {
          var careers = careersUrl(x.c);
          return '<div class="crow" data-act="company" data-id="' + esc(x.c.id) + '">' +
            '<div class="crow-main"><div class="crow-name"><button class="crow-open" type="button" data-act="company" data-id="' + esc(x.c.id) + '">' + esc(x.c.name) + "</button></div>" +
            '<div class="crow-meta">' + esc(dueWords(x.days)) + " · " + esc(dNice(x.date)) + esc(fuContext(x.c)) + "</div></div>" +
            '<div class="crow-act">' + (careers
              ? '<a class="btn xs" href="' + esc(careers) + '" target="_blank" rel="noopener noreferrer" data-act="open-careers" data-id="' + esc(x.c.id) + '">Open careers ↗</a>'
              : "") +
              '<button class="btn xs ghost" type="button" data-act="check" data-id="' + esc(x.c.id) + '">' + (lastCheck(x.c) ? "Recheck" : "Mark checked") + "</button></div></div>";
        }).join("") + "</div>";
        if (fu.length > 5) html += '<p class="muted small">and ' + (fu.length - 5) + " more in Companies.</p>";
      } else {
        var nx = nextFollowup();
        html += sectionHead("Follow-ups due");
        html += '<div class="card note"><p class="muted">' + (nx
          ? 'Nothing is due. The next follow-up is <button class="link" type="button" data-act="company" data-id="' + esc(nx.c.id) + '">' + esc(nx.c.name) + "</button> on " + esc(dNice(nx.date)) + " (" + inWords(nx.days) + ")."
          : "Nothing is due and no follow-up is set. Add a date on a company and it will show here.") + "</p></div>";
      }
      if (news.length) {
        html += sectionHead(news.length + (news.length === 1 ? " new vacancy" : " new vacancies"),
          '<button class="link" data-act="goto" data-to="vacancies">See all</button>');
        html += '<div class="rows">' + news.slice(0, 3).map(function (j) {
          return '<div class="crow" data-act="goto" data-to="vacancies">' +
            '<div class="crow-main"><div class="crow-name"><button class="crow-open" type="button" data-act="goto" data-to="vacancies">' + esc(j.company) + "</button></div>" +
            '<div class="crow-meta">' + esc(j.title) + " · " + esc(typeName(j)) + "</div></div>" +
            '<div class="crow-act">' + (j.url
              ? '<a class="btn xs" href="' + esc(j.url) + '" target="_blank" rel="noopener noreferrer" data-act="open-job" data-id="' + esc(j.id) + '">Open ↗</a>'
              : '<button class="btn xs ghost" data-act="goto" data-to="vacancies">See</button>') + "</div></div>";
        }).join("") + "</div>";
      }
      html += "</div>";
    }
    /* The counts sit in the photo band now, so the rail starts at the sources. */
    rail += sectionHead("Where the data comes from", '<a class="link" href="#/sources">All sources</a>');
    rail += sourceStrip();
    if (closing.length) {
      rail += sectionHead("Closing this week");
      rail += '<div class="cards jobs">' + closing.slice(0, 2).map(jobCard).join("") + "</div>";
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
      if (due.length > 5) html += '<p class="muted small">and ' + (due.length - 5) + " more in Companies.</p>";
    }
    return hero + '<div class="today-grid"><div class="today-main">' + html +
      '</div><aside class="today-rail">' + rail + "</aside></div>";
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
      headSub = "Saved on this device only. A saved lead keeps its company, title, date and link even if the source goes quiet later.";
    } else if (VTAB === "it") {
      headTitle = sets.it.length + (sets.it.length === 1 ? " industrial training posting" : " industrial training postings");
      headSub = "Industrial training roles, kept separate from articleship. ICAI board notices are on their own tab." + (J.updated ? " Company pages last read " + rel(J.updated) + "." : "");
    } else if (VTAB === "board") {
      headTitle = boardAll.length + " ICAI board notices";
      headSub = "ICAI's own Northern India Regional Council board. " +
        (ICAI_RECENT ? recentBoardJobs().length + " posted in the last 12 months; " : "") +
        "each carries the date ICAI posted it, and ArticleTrail has not confirmed any of them are still open.";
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
        ". Board notices carry the date ICAI posted them; ArticleTrail has not confirmed any of them are still open.";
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
      html += '<div class="card note"><p><b>ICAI NIRC article vacancy board.</b> ' + esc(boardSummary()) + "</p>" +
        '<p class="muted small">ICAI\'s own Northern India Regional Council board, posted by CA firms in Delhi, Gurgaon, Noida and the rest of the region. The board is open to anyone, so a firm often types its own name differently each time; ArticleTrail shows one spelling per firm, folds repeat notices into one row, and keeps any entry it cannot read as a clean row out of this list.</p>' +
        '<div class="seg sm"><button aria-pressed="' + ICAI_RECENT + '" data-act="icai-range" data-id="recent">Last 12 months <b>' + recentBoardJobs().length + "</b></button>" +
        '<button aria-pressed="' + (!ICAI_RECENT) + '" data-act="icai-range" data-id="all">All notices <b>' + boardAll.length + "</b></button></div>" +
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
        (VFILTER.audit ? "The specialty filter only matches a notice whose own title says statutory audit; ArticleTrail does not guess a firm's specialty from its name. " : "") +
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
        "That does not mean there is nothing. " + (CO.length - companyReaderCount()) + " of the " + CO.length + " careers pages cannot be read automatically, so open them yourself.",
        '<button class="btn" data-act="goto" data-to="companies">Open companies</button>');
    } else {
      /* The firm list lives in the left rail; here is the picked listing. */
      var sel = null;
      for (var si = 0; si < rows.length; si++) { if (rows[si].id === VSEL) { sel = rows[si]; break; } }
      if (!sel) { sel = rows[0]; VSEL = sel ? sel.id : ""; }
      html += '<div class="vac-detail">' + (sel ? jobCard(sel, true) : emptyState("✦", "Nothing to show", "Pick another tab or clear the filters.", "")) + "</div>";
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
  /* "Checked automatically" must mean the last automatic read worked, not only that a reader exists. */
  function readerState(c) {
    var src = J.companies && J.companies[c.id];
    if (!src || !(src.status === "ok" || src.status === "unreadable")) return { kind: "manual", text: "Check by hand", note: "" };
    if (src.status === "unreadable") {
      return { kind: "failed", text: "Reader failed", note: (src.lastOk ? "The last good read was " + rel(src.lastOk) : "ArticleTrail has not read this page successfully yet") + ". Open the careers page yourself." };
    }
    var t = ms(src.checked);
    if (t && Date.now() - t > 36 * 3600 * 1000) return { kind: "failed", text: "Reader out of date", note: "Last read " + rel(t) + ". The scheduled job may have stopped; open the careers page yourself." };
    return { kind: "auto", text: "Checked automatically", note: "" };
  }
  function initials(name) {
    var words = String(name || "").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    if (!words.length) return "?";
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  /* A logo if the repo has one, otherwise the initials in a navy square. The
     marks are 1 to 15 KB local files, loaded straight away (not lazily) so
     they are always ready and work offline. */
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
    /* A logo file for every company is tried. Without one the initials stay; drop
       assets/logos/<id>.webp into the repo and it shows, with no code change. */
    var img = LOGO[c.id]
      ? '<img class="co-tile' + (WIDE[c.id] ? " wide" : "") + '" src="assets/logos/' + esc(c.id) + '.webp" alt="" width="' + w[0] + '" height="' + w[1] + '" ' +
        'decoding="async" onerror="this.style.display=\'none\';this.nextElementSibling.hidden=false">'
      : '<img class="co-tile' + (WIDE[c.id] ? " wide" : "") + '" src="assets/logos/' + esc(c.id) + '.webp" alt="" width="' + w[0] + '" height="' + w[1] + '" style="display:none" ' +
        'decoding="async" onload="this.style.display=\'\';this.nextElementSibling.hidden=true" onerror="this.remove()">';
    return '<span class="co-tile-wrap' + (WIDE[c.id] ? " wide" : "") + '">' + img + mono + "</span>";
  }
  function coLogo(c, size) {
    var wide = WIDE[c.id];
    var cls = "co-logo" + (size === "lg" ? " lg" : "") + (wide ? " wide" : "");
    var mono = '<span class="co-mono' + (size === "lg" ? " lg" : "") + '" aria-hidden="true">' + esc(initials(c.name)) + "</span>";
    var known = !!LOGO[c.id];
    var w = wide ? (size === "lg" ? 104 : 64) : (size === "lg" ? 56 : 26);
    var h = wide ? (size === "lg" ? 73 : 45) : w;
    return '<span class="' + cls + '">' + mono +
      '<img src="assets/logos/' + esc(c.id) + '.webp" alt="" width="' + w + '" height="' + h + '" decoding="async"' + (known ? "" : ' style="display:none" onload="this.style.display=\'\'"') + ' onerror="this.remove()">' +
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
  function companyDetail(c) {
    var id = c.id;
    var url = careersUrl(c);
    var lc = lastCheck(c);
    var st = S.status[id] || "";
    var rs = readerState(c);
    var html = '<div class="co-panel">';
    html += '<div class="co-head">' + logoTile(c) +
      '<div class="co-head-main">' +
      '<p class="kicker">' + esc(TIER[c.tier] || "Firm") + " · " + esc(typeLabel(c)) + "</p>" +
      '<h1 class="co-name">' + esc(c.name) +
      '<button class="star inline" data-act="star" data-id="' + id + '" aria-pressed="' + isStarred(id) + '" aria-label="' + (isStarred(id) ? "Unpin " : "Pin ") + esc(c.name) + '" title="' + (isStarred(id) ? "Unpin" : "Pin to the top") + '">' + (isStarred(id) ? "★" : "☆") + "</button></h1>" +
      '<p class="co-sub">' + esc(c.city) + (c.salary ? " · " + esc(c.salary) : "") + "</p>" +
      "</div></div>";
    html += '<div class="co-badges">' +
      '<span class="pill ' + rs.kind + '">' + rs.text + "</span>" +
      (st ? '<span class="pill soft">' + esc(STATUS_LABEL[st]) + "</span>" : "") +
      '<span class="muted small">' + (lc ? "Last checked " + rel(lc) : "Not checked yet") + "</span></div>" +
      (rs.note ? '<p class="flagbox bad reader-note" role="note">' + esc(rs.note) + "</p>" : "");
    html += eligBanner(c);
    html += '<div class="co-actions">' +
      (url ? '<a class="btn" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" data-act="open-careers" data-id="' + id + '">Open careers ↗</a>' : '<span class="muted small">No careers page found</span>') +
      '<button class="btn ghost" data-act="check" data-id="' + id + '">' + (lc ? "Check again" : "Mark checked") + "</button></div>";
    html += '</div><div class="co-panel co-panel-b"><div class="co-body">' +
      '<div class="co-field"><p class="micro">Where you stand</p><div class="seg sm wrap">' +
      STATUS_LIST.map(function (s2) { return '<button aria-pressed="' + (st === s2) + '" data-act="status" data-id="' + id + '" data-status="' + s2 + '">' + STATUS_LABEL[s2] + "</button>"; }).join("") +
      "</div></div>" +
      '<label class="field"><span>Careers link</span><input id="coUrl" type="url" inputmode="url" value="' + esc(url) + '" placeholder="https://"></label>' +
      '<label class="field"><span>Your note</span><textarea id="coNote" class="ta" rows="4" placeholder="Recruiter, referral, what they said">' + esc(S.notes[id] || "") + "</textarea></label>" +
      '<label class="field"><span>Follow up on (optional)</span><input id="coFollow" type="date" value="' + esc(S.followup[id] || "") + '"></label>' +
      trackFields(id, "co") +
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
    var html = '<div class="page-head"><div><p class="kicker">Companies</p><h1>' + rows.length + " of " + CO.length + "</h1>" +
      '<p class="muted">Every careers link here was opened and checked by hand on 18 Dec 2026.</p></div></div>';
    html += '<div class="toolbar">' +
      '<input class="search" id="cq" type="search" placeholder="Search company or city" value="' + esc(CFILTER.q) + '" autocomplete="off">' +
      '<select id="csort" class="select" aria-label="Sort companies">' +
      ["best:Best", "name:A to Z", "salary:Salary", "due:Due"].map(function (o) {
        var p = o.split(":");
        return '<option value="' + p[0] + '"' + (CFILTER.sort === p[0] ? " selected" : "") + ">" + p[1] + "</option>";
      }).join("") + "</select></div>";
    html += '<div class="chips">' +
      [{ v: 0, l: "All" }, { v: 5, l: "CA firms" }, { v: 1, l: "Best" }, { v: 2, l: "Good" }].map(function (t) {
        return '<button class="chip" aria-pressed="' + (CFILTER.tier === t.v) + '" data-act="ctier" data-id="' + t.v + '">' + t.l + "</button>";
      }).join("") +
      ["All", "Gurgaon", "Delhi", "Noida"].map(function (c) {
        return '<button class="chip" aria-pressed="' + (CFILTER.city === c) + '" data-act="ccity" data-id="' + c + '">' + (c === "All" ? "All cities" : c) + "</button>";
      }).join("") + "</div>";
    var stCounts = {};
    CO.forEach(function (c) { var k = S.status[c.id] || ""; if (k) stCounts[k] = (stCounts[k] || 0) + 1; });
    html += '<div class="chips" aria-label="Where you stand">' + ["watching", "applied", "interview", "offer"].map(function (k) {
      return '<button class="chip" aria-pressed="' + (CFILTER.status === k) + '" data-act="cstatus" data-id="' + k + '">' + STATUS_LABEL[k] + " " + (stCounts[k] || 0) + "</button>";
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
    /* CBIC and MCA build their lists in the browser, so no scheduled job can read
       them. Every tab calls that "Manual", never "failed". */
    if (k === "gst" || k === "mca") return { ok: false, manual: true, text: "manual, open it yourself" };
    if (k === "itd" && LIVE.itd) return { ok: true, text: "read by this app " + rel(LIVE.itdAt) };
    if (src.status === "ok") return { ok: true, text: "read " + when(src.checked) };
    if (src.status === "unreadable") return { ok: false, text: "could not be read " + when(src.checked) };
    if (src.status === "manual") return { ok: false, text: "cannot be read automatically" };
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
    var html = '<div class="page-head"><div><p class="kicker">Notices</p><h1>' + okCount + " of " + SRC_ORDER.length + " official sources readable</h1>" +
      '<p class="muted">' + (U.updated ? "Last scheduled check " + when(U.updated) + "." : "No check has run yet.") + " Only official pages are read: ICAI, the Income Tax e-filing portal, CBIC and MCA.</p></div></div>";
    html += '<div class="vsearch forms-search"><input id="uq" type="search" placeholder="Search a notice or a notification number" aria-label="Search notices" value="' + esc(UQ) + '"></div>';
    html += '<div class="card src-line">' + SRC_ORDER.map(function (k) {
      var src = U.sources[k] || {};
      var st = sourceState(k);
      var kept = items.filter(function (i) { return i.source === k; }).length;
      var detail;
      if (st.ok) detail = kept + (kept === 1 ? " notice" : " notices") + (src.newest ? " · newest " + dNice(src.newest) : "");
      else if (st.manual) detail = "Manual · " + (kept ? kept + " kept from " + when(src.lastOk || src.checked) : "open it yourself");
      else if (src.status === "unreadable") detail = kept ? kept + " kept from " + when(src.lastOk || src.checked) : "no earlier list saved";
      else detail = src.why || "open it yourself";
      return '<div class="src-row">' + sourceDot(st.manual ? "manual" : st.ok ? "ok" : "bad") +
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
      { id: "other", name: "CA Monk, My Student Club", gives: "Community sites he added for context", mode: "manual", detail: "Not checked by ArticleTrail. Links only.", at: null, ok: false, link: "#/settings" }
    ];
  }
  var MODE_LABEL = { scheduled: "Scheduled", "scheduled+live": "Scheduled + in-app", manual: "Manual" };
  function viewSources() {
    var list = sourceCatalog();
    var html = '<div class="page-head"><div><p class="kicker">Sources</p><h1>What ArticleTrail reads, and how</h1>' +
      '<p class="muted">Every source in one place, with how it updates and when it was last read.</p></div></div>';
    html += '<div class="card note"><p><b>How updating works.</b> A GitHub Action runs four times a day (7:30 am, 1:30 pm, 7:30 pm, 1:30 am IST) and writes the two data files. GitHub\'s scheduler can run late, and a run can fail, so treat those times as "about". While this page is open it re-reads the data files every few minutes: that is a refresh of what the checker last wrote, not a new read of the source. Income Tax is the one source this app can read itself, and only when you tap Check now.</p></div>';
    html += '<div class="table-wrap"><table class="table"><thead><tr><th>Source</th><th>How it updates</th><th>Last read</th><th>Status</th><th><span class="sr">Open</span></th></tr></thead><tbody>' +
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

  /* ---------- Learn ---------- */
  var LEARN_TAB = "cfo", LQ = "";
  function LRN() { return window.NERD_LEARN || { cfo: { facts: [], skills: [], roadmap: [] }, groups: [], checklist: [], ipoChecklist: [] }; }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function aiNote() { return '<p class="ai-note">Prepared with AI assistance from public sources, as a study guide. Check anything important against the original: ICAI, the company&rsquo;s own annual report, the SEC or the Department of Public Enterprises.</p>'; }
  function viewLearn() {
    var tabs = [["cfo", "CFO path"], ["reports", "Annual reports"], ["ipo", "IPO desk"]];
    var h = '<div class="page-head"><div><p class="kicker">Learn</p><h1>Grow into a CFO</h1>' +
      '<p class="muted">A study path built from a real CA-to-CFO career, and the annual and audit reports of India&rsquo;s biggest companies, with your own notes and numbers.</p></div></div>';
    h += '<div class="seg" role="tablist">' + tabs.map(function (t) {
      return '<button role="tab" aria-selected="' + (LEARN_TAB === t[0]) + '" data-act="ltab" data-id="' + t[0] + '">' + t[1] + "</button>";
    }).join("") + "</div>";
    h += LEARN_TAB === "reports" ? learnReports() : LEARN_TAB === "ipo" ? learnIpo() : learnCfo();
    return h + aiNote();
  }
  function learnCfo() {
    var c = LRN().cfo, done = S.learn.done;
    var total = 0, got = 0;
    c.roadmap.forEach(function (st, i) { st.tasks.forEach(function (_, j) { total++; if (done[st.id + "-" + j]) got++; }); });
    var h = '<div class="card learn-card"><p class="kicker">The example</p><h2>' + esc(c.name) + "</h2><p class=\"muted small\">" + esc(c.title) + "</p>" +
      '<ul class="facts">' + c.facts.map(function (f) { return "<li>" + esc(f.t) + ' <span class="src">' + esc(f.s) + "</span></li>"; }).join("") + "</ul>" +
      '<p class="muted small">' + esc(c.note) + "</p></div>";
    h += '<div class="section-head"><h2>Skills to build</h2><span class="muted small">Inferred from his roles</span></div><div class="skill-grid">' +
      c.skills.map(function (s) {
        return '<article class="card learn-card"><h3>' + esc(s.n) + '</h3><p class="muted small"><b>Why it matters.</b> ' + esc(s.w) + '</p><p class="small"><b>How to learn it.</b> ' + esc(s.l) + "</p></article>";
      }).join("") + "</div>";
    h += '<div class="section-head"><h2>Your roadmap</h2><span class="muted small">' + got + " of " + total + " done</span></div>";
    h += '<div class="bar" aria-hidden="true"><i style="width:' + pct(got, total) + '%"></i></div>';
    c.roadmap.forEach(function (st) {
      var n = st.tasks.filter(function (_, j) { return done[st.id + "-" + j]; }).length;
      h += '<div class="card learn-card stage"><h3>' + esc(st.title) + ' <span class="muted small">' + n + "/" + st.tasks.length + "</span></h3>" +
        st.tasks.map(function (t, j) {
          var id = st.id + "-" + j;
          return '<label class="task"><input type="checkbox" data-act="learn-task" data-id="' + id + '"' + (done[id] ? " checked" : "") + "> <span>" + esc(t) + "</span></label>";
        }).join("") + "</div>";
    });
    return h;
  }
  function recFor(id) { var r = S.learn.rep[id]; if (!r) { r = S.learn.rep[id] = { rows: [], note: "", checks: {} }; } while (r.rows.length < 5) r.rows.push({ fy: "" }); return r; }
  function reportLinks(g, name) {
    var q = encodeURIComponent(name + " annual report investor relations");
    var h = '<a class="btn xs ghost" href="https://duckduckgo.com/?q=' + q + '" target="_blank" rel="noopener noreferrer">Find the annual report ↗</a>';
    if (g.sec && g.sec.indexOf(name) !== -1) h += '<a class="btn xs ghost" href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&company=' + encodeURIComponent(name) + '&type=10-K&dateb=&owner=include&count=10" target="_blank" rel="noopener noreferrer">SEC filings ↗</a>';
    return h;
  }
  function learnReports() {
    var q = LQ.trim().toLowerCase();
    var h = '<div class="vsearch"><input id="lq" type="search" placeholder="Search a company or group" aria-label="Search companies" value="' + esc(LQ) + '"></div>' +
      '<p class="muted small">ArticleTrail does not copy anyone&rsquo;s data. Each link goes to the company&rsquo;s own annual report, or to the SEC for US filers. Read the report, then enter the numbers yourself and ArticleTrail works out the ratios and charts.</p>';
    LRN().groups.forEach(function (g) {
      var list = g.co.filter(function (n) { return !q || (n + " " + g.name).toLowerCase().indexOf(q) !== -1; });
      if (!list.length) return;
      h += '<div class="section-head"><h2>' + esc(g.name) + '</h2><span class="muted small">' + list.length + "</span></div><p class=\"muted small\">" + esc(g.note) + (g.dpe ? ' <a class="link-inline" href="https://dpe.gov.in/" target="_blank" rel="noopener noreferrer">Official list, dpe.gov.in</a>' : "") + "</p>";
      h += '<div class="rows">' + list.map(function (n) {
        var id = slug(n), r = S.learn.rep[id], k = r ? Object.keys(r.checks || {}).filter(function (x) { return r.checks[x]; }).length : 0;
        return '<div class="crow"><div class="crow-main"><div class="crow-name">' + esc(n) + "</div>" +
          '<div class="crow-meta">' + (r ? k + " of " + LRN().checklist.length + " reading steps done" : "Not started") + "</div></div>" +
          '<div class="crow-act">' + reportLinks(g, n) + '<button class="btn xs" type="button" data-act="rep-open" data-id="' + id + '" data-name="' + esc(n) + '">Analyse</button></div></div>';
      }).join("") + "</div>";
    });
    return h;
  }
  /* ratios from the numbers he types in */
  var REP_FIELDS = [["rev", "Revenue"], ["ebitda", "EBITDA"], ["ebit", "EBIT"], ["pat", "Profit after tax"], ["cfo", "Cash from operations"], ["nw", "Net worth"], ["debt", "Total borrowings"], ["fin", "Finance cost"], ["ca", "Current assets"], ["cl", "Current liabilities"]];
  function numOf(rows, f) { return rows.map(function (r) { var v = parseFloat(r[f]); return isNaN(v) ? null : v; }); }
  function rt(a, b, m) { return a == null || b == null || b === 0 ? null : (a / b) * (m || 1); }
  function fx(v, d, suf) { return v == null ? "—" : v.toFixed(d) + (suf || ""); }
  function repCalc(rows) {
    var g = {}; REP_FIELDS.forEach(function (f) { g[f[0]] = numOf(rows, f[0]); });
    var n = rows.length, o = { labels: rows.map(function (r, i) { return r.fy || "Y" + (i + 1); }) };
    o.growth = g.rev.map(function (v, i) { return i && v != null && g.rev[i - 1] != null && g.rev[i - 1] !== 0 ? rt(v - g.rev[i - 1], g.rev[i - 1], 100) : null; });
    o.ebitdaM = g.rev.map(function (v, i) { return rt(g.ebitda[i], v, 100); });
    o.patM = g.rev.map(function (v, i) { return rt(g.pat[i], v, 100); });
    o.roe = g.nw.map(function (v, i) { return rt(g.pat[i], v, 100); });
    o.roce = g.nw.map(function (v, i) { return g.debt[i] == null || v == null ? null : rt(g.ebit[i], v + g.debt[i], 100); });
    o.de = g.nw.map(function (v, i) { return rt(g.debt[i], v); });
    o.cover = g.fin.map(function (v, i) { return rt(g.ebit[i], v); });
    o.cur = g.cl.map(function (v, i) { return rt(g.ca[i], v); });
    o.cash = g.pat.map(function (v, i) { return rt(g.cfo[i], v); });
    o.rev = g.rev; o.pat = g.pat;
    return o;
  }
  function svgChart(kind, labels, series) {
    var W = 320, H = 156, pl = 34, pr = 8, pt = 12, pb = 26, all = [];
    series.forEach(function (s) { s.values.forEach(function (v) { if (v != null) all.push(v); }); });
    if (all.length < 2) return '<p class="muted small">Enter two or more years to see this chart.</p>';
    var min = Math.min(0, Math.min.apply(null, all)), max = Math.max.apply(null, all);
    if (max === min) max = min + 1;
    var y = function (v) { return pt + (H - pt - pb) * (1 - (v - min) / (max - min)); };
    var n = labels.length, gw = (W - pl - pr) / n;
    var o = '<svg viewBox="0 0 ' + W + " " + H + '" class="chart" role="img" aria-label="Chart of ' + esc(series.map(function (s) { return s.name; }).join(", ")) + '">';
    o += '<line x1="' + pl + '" y1="' + y(0) + '" x2="' + (W - pr) + '" y2="' + y(0) + '" class="ax"/>';
    o += '<text x="' + (pl - 4) + '" y="' + (y(max) + 4) + '" class="lb" text-anchor="end">' + Math.round(max) + "</text>";
    if (min < 0) o += '<text x="' + (pl - 4) + '" y="' + (y(min) + 4) + '" class="lb" text-anchor="end">' + Math.round(min) + "</text>";
    labels.forEach(function (l, i) { o += '<text x="' + (pl + gw * i + gw / 2) + '" y="' + (H - 8) + '" class="lb" text-anchor="middle">' + esc(l) + "</text>"; });
    series.forEach(function (s, k) {
      if (kind === "bars") {
        var bw = gw * 0.7 / series.length;
        s.values.forEach(function (v, i) { if (v == null) return; var yy = y(v), y0 = y(0); o += '<rect class="s' + k + '" x="' + (pl + gw * i + gw * 0.15 + bw * k) + '" y="' + Math.min(yy, y0) + '" width="' + bw + '" height="' + Math.max(1, Math.abs(yy - y0)) + '"/>'; });
      } else {
        var pts = [];
        s.values.forEach(function (v, i) { if (v != null) pts.push((pl + gw * i + gw / 2) + "," + y(v)); });
        if (pts.length > 1) o += '<polyline class="l' + k + '" points="' + pts.join(" ") + '"/>';
        s.values.forEach(function (v, i) { if (v != null) o += '<circle class="d' + k + '" cx="' + (pl + gw * i + gw / 2) + '" cy="' + y(v) + '" r="3"/>'; });
      }
    });
    o += "</svg>";
    o += '<div class="legend">' + series.map(function (s, k) { return '<span><i class="k' + k + '"></i>' + esc(s.name) + "</span>"; }).join("") + "</div>";
    return o;
  }
  function repOut(id) {
    var r = recFor(id), c = repCalc(r.rows);
    var rowsDef = [["Revenue growth", c.growth, 1, "%"], ["EBITDA margin", c.ebitdaM, 1, "%"], ["Profit margin", c.patM, 1, "%"], ["Return on equity", c.roe, 1, "%"], ["Return on capital employed", c.roce, 1, "%"], ["Debt to equity", c.de, 2, "x"], ["Interest cover", c.cover, 1, "x"], ["Current ratio", c.cur, 2, "x"], ["Cash from operations to profit", c.cash, 2, "x"]];
    var t = '<div class="table-wrap"><table class="table"><thead><tr><th>Ratio</th>' + c.labels.map(function (l) { return "<th>" + esc(l) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rowsDef.map(function (d) { return "<tr><td>" + d[0] + "</td>" + d[1].map(function (v) { return "<td>" + fx(v, d[2], d[3]) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
    return t + '<h4 class="micro">Revenue and profit (₹ crore)</h4>' + svgChart("bars", c.labels, [{ name: "Revenue", values: c.rev }, { name: "Profit after tax", values: c.pat }]) +
      '<h4 class="micro">Margins and return on equity (%)</h4>' + svgChart("lines", c.labels, [{ name: "EBITDA margin", values: c.ebitdaM }, { name: "Profit margin", values: c.patM }, { name: "ROE", values: c.roe }]);
  }
  function repWorkspace(id, name) {
    var r = recFor(id), L = LRN();
    var h = '<p class="muted small">Read the report first, then type the numbers in ₹ crore (or the report&rsquo;s own currency). Nothing leaves this device.</p>';
    h += '<h4 class="micro">Reading steps</h4>' + L.checklist.map(function (c) {
      return '<label class="task"><input type="checkbox" data-act="rep-check" data-id="' + id + '|' + c[0] + '"' + (r.checks[c[0]] ? " checked" : "") + "> <span>" + esc(c[1]) + "</span></label>";
    }).join("");
    h += '<h4 class="micro">Numbers by year</h4><div class="rep-grid"><div class="rg-h"></div>' + r.rows.map(function (row, i) { return '<input class="rg-fy" data-rep="' + i + '|fy" placeholder="FY' + (21 + i) + '" value="' + esc(row.fy || "") + '" aria-label="Year ' + (i + 1) + '">'; }).join("");
    REP_FIELDS.forEach(function (f) {
      h += '<div class="rg-l">' + f[1] + "</div>" + r.rows.map(function (row, i) { return '<input type="number" step="any" inputmode="decimal" data-rep="' + i + "|" + f[0] + '" value="' + esc(row[f[0]] == null ? "" : row[f[0]]) + '" aria-label="' + f[1] + " year " + (i + 1) + '">'; }).join("");
    });
    h += '</div><div id="repOut" data-rep-id="' + id + '">' + repOut(id) + "</div>";
    h += '<h4 class="micro">What you learned</h4><textarea class="ta" data-rep-note="' + id + '" rows="4" placeholder="Auditor&rsquo;s opinion, key audit matters, anything odd, what you would ask the CFO">' + esc(r.note || "") + "</textarea>";
    return h;
  }
  function learnIpo() {
    var L = LRN(), list = S.learn.ipos;
    var h = '<div class="card note"><p>ArticleTrail does not copy IPO data from other websites. Track the issues you care about here, in your own words, and read the prospectus yourself. For the live calendar and subscription numbers, use these:</p>' +
      '<div class="item-actions">' + [["Chittorgarh", "https://www.chittorgarh.com/"], ["NSE", "https://www.nseindia.com/"], ["BSE", "https://www.bseindia.com/"], ["SEBI", "https://www.sebi.gov.in/"], ["Screener", "https://www.screener.in/"]].map(function (x) {
        return '<a class="btn xs ghost" href="' + x[1] + '" target="_blank" rel="noopener noreferrer">' + x[0] + " ↗</a>";
      }).join("") + "</div></div>";
    h += '<div class="section-head"><h2>Your watchlist</h2><button class="btn sm" type="button" data-act="ipo-edit" data-id="">Add an IPO</button></div>';
    h += list.length ? '<div class="rows">' + list.map(function (x) {
      return '<div class="crow" data-act="ipo-edit" data-id="' + esc(x.id) + '" role="button" tabindex="0"><div class="crow-main"><div class="crow-name">' + esc(x.name || "Untitled") + ' <span class="pill">' + esc(x.status || "Watching") + "</span></div>" +
        '<div class="crow-meta">' + [x.open && x.close ? dNice(x.open) + " to " + dNice(x.close) : "", x.band ? "Band " + x.band : "", x.size ? "Issue ₹" + x.size + " crore" : ""].filter(Boolean).map(esc).join(" · ") + "</div>" +
        (x.note ? '<div class="crow-meta">' + esc(clip(x.note, 140)) + "</div>" : "") + "</div></div>";
    }).join("") + "</div>" : '<div class="empty"><h3>No IPOs yet</h3><p>Add an issue you are studying. Use the checklist below to read its prospectus.</p></div>';
    h += '<div class="section-head"><h2>How to read an IPO prospectus</h2></div><div class="card learn-card">' + L.ipoChecklist.map(function (c) {
      return '<label class="task"><input type="checkbox" data-act="learn-task" data-id="' + c[0] + '"' + (S.learn.done[c[0]] ? " checked" : "") + "> <span>" + esc(c[1]) + "</span></label>";
    }).join("") + "</div>";
    return h;
  }
  function ipoForm(id) {
    var x = S.learn.ipos.filter(function (i) { return i.id === id; })[0] || { id: "", status: "Watching" };
    var f = function (k, label, type, ph) { return '<label class="field"><span>' + label + '</span><input id="ipo_' + k + '" type="' + (type || "text") + '" placeholder="' + (ph || "") + '" value="' + esc(x[k] || "") + '"></label>'; };
    return f("name", "Company", "text", "Name of the issuer") + '<div class="field-row">' + f("open", "Opens", "date") + f("close", "Closes", "date") + "</div>" +
      '<div class="field-row">' + f("band", "Price band", "text", "For example 100 to 105") + f("size", "Issue size (₹ crore)", "text") + "</div>" +
      '<label class="field"><span>Status</span><select id="ipo_status">' + ["Watching", "Applied", "Skipped", "Listed"].map(function (s) { return "<option" + (x.status === s ? " selected" : "") + ">" + s + "</option>"; }).join("") + "</select></label>" +
      '<label class="field"><span>My view</span><textarea id="ipo_note" class="ta" rows="4" placeholder="Why you like it, or do not">' + esc(x.note || "") + "</textarea></label>" +
      '<div class="item-actions"><button class="btn" type="button" data-act="ipo-save" data-id="' + esc(x.id) + '">Save</button>' + (x.id ? '<button class="btn ghost" type="button" data-act="ipo-del" data-id="' + esc(x.id) + '">Delete</button>' : "") + "</div>";
  }

  /* ---------- privacy, terms and your rights ---------- */
  function officer() { var c = window.NERD_COMPLIANCE || {}; return { name: c.officerName || "", email: c.officerEmail || "" }; }
  function viewPrivacy() {
    var o = officer();
    var held = [["Notes, dates, statuses and follow-ups on firms", "So ArticleTrail can show where you stand with each firm."], ["Applications, replies and interview notes", "So you can see what was sent and said, and when."], ["Your CA Inter attempts", "To flag firms whose limit you have passed."], ["Hidden firms, learning progress, report notes and IPO watchlist", "So the lists and study tools remember your work."], ["A Google client ID, only if you add one", "Only to let you scan Gmail."]];
    var h = '<div class="page-head"><div><p class="kicker">Privacy</p><h1>Notice, terms and your rights</h1><p class="muted">Written in plain language. Updated ' + esc((window.NERD_COMPLIANCE || {}).updated || "") + ". Template text: have a lawyer review it before you share ArticleTrail with other people.</p></div></div>";
    h += '<div class="card learn-card"><h3>What ArticleTrail keeps, and why</h3><div class="table-wrap"><table class="table"><thead><tr><th>Kept on this device</th><th>Why</th></tr></thead><tbody>' + held.map(function (x) { return "<tr><td>" + esc(x[0]) + "</td><td>" + esc(x[1]) + "</td></tr>"; }).join("") + "</tbody></table></div>" +
      '<p class="muted small">Where: only in this browser on this device. There is no account, no server database and no one at ArticleTrail who can read it. How long: until you erase it. No analytics, advertising or profiling. ArticleTrail does not train any AI model on your data and sends your notes to no AI service.</p></div>';
    h += '<div class="card learn-card"><h3>When something leaves this device</h3><ul class="list"><li><b>Gmail scan:</b> only if you add your own Google client ID, tick consent and press Scan. Google signs you in; ArticleTrail reads the sender, subject and a short preview of recent emails matching your firms, in your browser, and keeps only what you approve.</li><li><b>Calendar:</b> the .ics file stays on your device. The Google Calendar button opens Google with the event filled in.</li><li><b>Search and report links:</b> open other websites (DuckDuckGo, the SEC, exchanges). Those sites have their own policies.</li><li><b>Telegram alerts:</b> only if you set them up with your own bot. They contain vacancy details, never your notes.</li><li><b>Hosting:</b> this site is served by GitHub Pages, which may log visitors&rsquo; IP addresses under its own policy. ArticleTrail itself keeps no server logs.</li></ul></div>';
    h += '<div class="card learn-card"><h3>Your rights</h3><p class="small">You can see what ArticleTrail holds, correct it, download it and erase it, at any time, in <a class="link-inline" href="#/settings">Settings</a>. You can withdraw consent as easily as you gave it: the same card erases everything and takes you back to the start. ArticleTrail does not collect anything about under-18s: if you say you are under 18, saving is switched off, because verifiable parent or guardian consent cannot be collected here. If your data were ever breached, it would be because your own device or Google account was, and the notice is yours to act on; ArticleTrail holds no copy.</p></div>';
    h += '<div class="card learn-card"><h3>Terms of service</h3><ul class="list"><li>ArticleTrail is a personal study and organising tool. It is not legal, tax, audit or investment advice.</li><li>Vacancies, notices and ratios are shown from public sources or from numbers you typed. Always confirm on the firm&rsquo;s or regulator&rsquo;s own site.</li><li>ArticleTrail does not apply for you, and does not copy paid courses, textbooks or data vendors&rsquo; content. Do not use it to do so.</li><li>No ads, no subscriptions, no hidden charges.</li><li>Content in Learn was prepared with AI assistance. It is labelled as such. ArticleTrail creates no audio, images or video.</li><li>ArticleTrail has no sharing or public posting, so there is nothing to moderate. To report unlawful content or a concern, contact the Grievance Officer below.</li></ul></div>';
    h += '<div class="card learn-card"><h3>Grievance Officer</h3>' + (o.name && o.email
      ? '<p class="small">' + esc(o.name) + ' · <a class="link-inline" href="mailto:' + esc(o.email) + '?subject=' + encodeURIComponent("ArticleTrail: grievance") + '">' + esc(o.email) + "</a></p><p class=\"muted small\">Do not include passwords or other sensitive details in your message. A reply is promised within 15 days; a complaint is resolved within 30 days.</p>"
      : '<p class="small">Not set yet. The owner of this site must add a name and an email address in <b>compliance.js</b> before ArticleTrail is shared with anyone else.</p>') + "</div>";
    return h;
  }
  function viewDataCard() {
    var on = !NOSAVE;
    return '<div class="card"><h3>Your data and consent</h3>' +
      '<p class="muted small">' + (on ? "Saving is on. ArticleTrail keeps your notes and choices in this browser only." : "Saving is off. Nothing you enter is kept when you close ArticleTrail.") + "</p>" +
      '<div class="item-actions">' + (on
        ? '<button class="btn sm ghost" type="button" data-act="data-view">See what ArticleTrail holds</button><button class="btn sm ghost" type="button" data-act="backup-download">Download my data</button><button class="btn sm ghost" type="button" data-act="erase-ask">Erase and withdraw consent</button>'
        : '<button class="btn sm" type="button" data-act="consent-open">Turn saving on</button>') + "</div>" +
      '<p class="muted small">To correct anything, edit it where you entered it. <a class="link-inline" href="#/privacy">Privacy notice</a></p></div>';
  }
  function dataSummary() {
    var n = function (o) { return Object.keys(o || {}).length; };
    var replies = 0; Object.keys(S.replies).forEach(function (k) { replies += logOf(S.replies, k).length; });
    var iv = 0; Object.keys(S.interviews).forEach(function (k) { iv += logOf(S.interviews, k).length; });
    var rows = [["Notes", n(S.notes)], ["Follow-up dates", n(S.followup)], ["Applications logged", n(S.applied)], ["Replies logged", replies], ["Interview notes", iv], ["Interview dates", n(S.interviewAt)], ["Firms hidden", n(S.hidden)], ["Learning steps ticked", n(S.learn.done)], ["Reports you are analysing", n(S.learn.rep)], ["IPOs on your watchlist", S.learn.ipos.length], ["Google client ID saved", S.gmailClientId ? "yes" : "no"]];
    var size = 0; try { size = (localStorage.getItem(STORE) || "").length; } catch (e) { /* none */ }
    return '<div class="table-wrap"><table class="table"><tbody>' + rows.map(function (r) { return "<tr><td>" + r[0] + "</td><td>" + r[1] + "</td></tr>"; }).join("") + "</tbody></table></div><p class=\"muted small\">About " + Math.max(1, Math.round(size / 1024)) + " KB, stored only in this browser. ArticleTrail holds nothing else about you.</p>";
  }
  var GM_TOKEN = "";
  function eraseAll() {
    try {
      Object.keys(localStorage).slice().forEach(function (k) { if (k === STORE || k === CONSENT_KEY || k.indexOf("laadle") === 0 || k.indexOf("nerd") === 0) localStorage.removeItem(k); });
    } catch (e) { /* nothing to remove */ }
    try { if (GM_TOKEN && window.google && google.accounts && google.accounts.oauth2) google.accounts.oauth2.revoke(GM_TOKEN, function () {}); } catch (e) { /* ignore */ }
    NOSAVE = true;
    location.reload();
  }
  function showConsent() {
    var c = $("#consent");
    if (!c) return;
    c.hidden = false;
    document.body.classList.add("locked");
  }
  function initConsent() {
    var c = $("#consent");
    if (!c) return;
    var box = $("#consentBox"), go = $("#consentGo"), minor = $("#consentMinor");
    function age() { var r = c.querySelector('input[name="age"]:checked'); return r ? r.value : ""; }
    function refresh() {
      minor.hidden = age() !== "minor";
      go.disabled = !(age() === "adult" && box.checked);
    }
    c.addEventListener("change", refresh);
    function close() { c.hidden = true; document.body.classList.remove("locked"); render(); }
    go.addEventListener("click", function () {
      CONSENT = { v: 1, at: new Date().toISOString(), adult: true };
      try { localStorage.setItem(CONSENT_KEY, JSON.stringify(CONSENT)); } catch (e) { /* storage blocked */ }
      NOSAVE = false;
      save();
      close();
      toast("Saving is on");
    });
    $("#consentSkip").addEventListener("click", function () { close(); toast("Saving is off. Settings can turn it on."); });
    /* Someone whose browser skips the opening screen still sees the notice before anything is saved. */
    var l = $("#landing");
    if (!CONSENT && (!l || l.classList.contains("is-gone"))) showConsent();
  }

  function viewMore() {
    var items = [
      ["learn", "Learn", "The CFO path, and annual and audit reports to study."],
      ["tools", "Tools", "Calculators, forms and schedules a CA uses."],
      ["sources", "Sources", "What ArticleTrail reads, how it updates, and when it last read each source."],
      ["settings", "Settings", "Backup, your CA Inter attempts, theme and install."],
      ["privacy", "Privacy", "What ArticleTrail keeps, your rights, terms and who to contact."]
    ];
    return '<div class="page-head"><div><p class="kicker">More</p><h1>More</h1></div></div>' +
      '<div class="rows more-list">' + items.map(function (i) {
        return '<a class="crow more-row" href="#/' + i[0] + '"><div class="crow-name">' + i[1] + '</div><div class="crow-meta">' + i[2] + "</div></a>";
      }).join("") + "</div>";
  }
  function viewTools() {
    var html = '<div class="page-head"><div><p class="kicker">Tools</p><h1>Calculators and forms</h1>' +
      '<p class="muted">Seven calculators a CA uses in a report, and the forms and schedules they point back to. Each calculator names the rule it follows, the year it applies to, and the source; where the law leaves room for judgement it says so instead of picking a number.</p></div></div>';
    html += '<div class="section-head"><h2>Calculators</h2><span class="muted small">Seven</span></div>';
    html += '<div class="cards tools-grid">' + CALCS.map(function (c) {
      return '<article class="card tool" data-act="calc" data-id="' + esc(c.id) + '">' +
        '<h3 class="job-title"><button class="tool-open" type="button" data-act="calc" data-id="' + esc(c.id) + '">' + esc(c.name) + "</button></h3>" +
        '<p class="muted small">' + esc(c.blurb) + "</p>" +
        '<p class="muted small"><b>' + esc(c.fy) + "</b> · " + esc(c.src) + "</p></article>";
    }).join("") + "</div>";
    html += '<div class="section-head"><h2>Forms and schedules</h2><span class="muted small">Companies Act 2013 and Income-tax Act 2025</span></div>';
    html += '<div class="cards tools-grid"><article class="card tool" data-act="forms">' +
      '<h3 class="job-title"><button class="tool-open" type="button" data-act="forms">Forms</button></h3>' +
      '<p class="muted small">Every Companies Act 2013 form, chapter by chapter, and the Income-tax Act 2025 forms with the 1961 number beside them. Each form links to its own page on MCA, or to the official list it sits on. Searchable.</p>' +
      '<p class="muted small"><b>241 Companies Act forms, 199 income-tax forms</b> · MCA and the Income-tax Department, checked 19 December 2026</p></article>' +
      '<a class="card tool tool-a" href="' + SCHED3_URL + '" target="_blank" rel="noopener noreferrer">' +
      '<h3 class="job-title">Schedule III</h3>' +
      '<p class="muted small">The format a company\'s balance sheet, profit and loss and notes have to follow, under section 129 of the Companies Act 2013, with its three divisions. Opens the text on India Code.</p>' +
      '<p class="muted small"><b>Companies Act 2013</b> · Schedule III, India Code</p></a></div>';
    html += '<div class="card note"><p><b>On the rates.</b> The GST structure, the tax audit limits in section 63, the TDS rates and thresholds in section 393, the rounding rule in section 516, the Schedule II useful lives and the Schedule III rounding levels were all checked against official sources on 18 December 2026: the Income Tax Department, CBIC and the India Code text of the Companies Act. Materiality follows SA 320, which sets no percentage. Nothing here is filed for you; every figure is worked out on this device.</p></div>';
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
    return '<div class="card note forms-where"><p><b>Where the forms live.</b> A form with its own page on MCA is linked as <i>Form page on MCA</i>; a form that has none links to the official list it sits on and says so, so a direct link never looks like a list link.</p>' +
      '<p class="muted small">Income-tax forms: <a class="link-inline" href="' + esc(ITD_2025) + '" target="_blank" rel="noopener noreferrer">2025 Act list, with SAHAJ and the new numbers</a> first, then <a class="link-inline" href="' + esc(ITD_1961) + '" target="_blank" rel="noopener noreferrer">1961 Act list, where the familiar ITR numbers live</a>. Companies Act: <a class="link-inline" href="' + esc(MCA_LIST) + '" target="_blank" rel="noopener noreferrer">MCA Company e-Filing list</a>. Every one of these was opened on 19 December 2026.</p></div>';
  }
  function sched3Card() {
    return '<div class="card sched"><p class="sched-kicker">Schedule III \u00b7 section 129</p>' +
      '<h3>Schedule III to the Companies Act 2013: financial statements</h3>' +
      '<p class="muted small">The format a company\'s balance sheet, statement of profit and loss and notes have to follow. It is a schedule to the Companies Act 2013, not to the Income-tax Act.</p>' +
      '<div class="sched-div">' +
      '<div><b>Division I</b><span>Companies whose accounts follow the Accounting Standards (Companies (Accounting Standards) Rules, 2006).</span></div>' +
      '<div><b>Division II</b><span>Companies whose accounts follow Ind AS (Companies (Indian Accounting Standards) Rules, 2015).</span></div>' +
      '<div><b>Division III</b><span>NBFCs whose accounts follow Ind AS.</span></div>' +
      '</div>' +
      '<div class="item-actions"><a class="btn sm ghost" href="' + esc(SCHED3_URL) + '" target="_blank" rel="noopener noreferrer">Schedule III text, India Code \u2197</a>' +
      '<a class="btn sm ghost" href="' + esc(MCA_EBOOK) + '" target="_blank" rel="noopener noreferrer">MCA e-book \u2197</a></div>' +
      '<p class="muted small">Source: the India Code schedule file for the Companies Act 2013, which opens on Schedule III (see section 129). The MCA e-book is the Ministry\'s own copy of the Act and its rules if that file does not open.</p></div>';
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
      '<p class="muted">Every Companies Act 2013 form, chapter by chapter, and the Income-tax Act 2025 forms with the 1961 number beside them. ' +
      "Names, rules and sections are as the MCA and the Income-tax Department publish them. Nothing here carries a due date; check the form itself for that.</p></div></div>";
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
    html += '<div class="card note"><p><b>Where this comes from.</b> The Companies Act forms are from MCA\'s own form lists and the rules text, chapter by chapter. ' +
      "The income-tax forms are from the Income-tax Act 2025 and the Income-tax Rules 2026, with the 1961 number kept for recognition. " +
      "An entry ArticleTrail could not confirm is marked rather than dropped. Nothing here is a due date or a filing service.</p></div>";
    return html;
  }

  /* ---------- Settings ---------- */
  function hiddenCard() {
    var ids = Object.keys(S.hidden || {}).filter(function (k) { return BY_ID[k]; });
    return '<div class="card"><h3>Hidden firms</h3>' + (ids.length
      ? '<p class="muted small">These firms are out of every list and count. Restore any of them.</p><div class="rows">' + ids.map(function (k) {
          return '<div class="crow"><div class="crow-main"><div class="crow-name">' + esc(BY_ID[k].name) + '</div></div><div class="crow-act"><button class="btn xs ghost" type="button" data-act="unhide-co" data-id="' + esc(k) + '">Restore</button></div></div>';
        }).join("") + "</div>"
      : '<p class="muted small">None. Use Hide this firm on a company&rsquo;s page to remove one you do not want to follow.</p>') + "</div>";
  }
  function attemptsNote() {
    var capped = CO.filter(function (c) { return eligInfo(c).cap !== null; });
    if (!capped.length) return "No firm has a limit set yet. Add one on a company's page.";
    if (S.attempts.g1 === "" && S.attempts.g2 === "") return capped.length + (capped.length === 1 ? " firm has" : " firms have") + " a limit, but your attempts are not set, so none can be checked.";
    var bad = capped.filter(function (c) { return eligInfo(c).bad; }).length;
    return bad + " of " + capped.length + (capped.length === 1 ? " firm with a limit is" : " firms with a limit are") + " flagged as not eligible.";
  }
  function viewSettings() {
    var bytes = 0;
    try { bytes = (localStorage.getItem(STORE) || "").length; } catch (e) {}
    return '<div class="page-head"><div><p class="kicker">Settings</p><h1>Your ArticleTrail</h1></div></div>' +
      '<div class="card"><h3>Install</h3><p class="muted small" id="installHint">Install ArticleTrail so it opens like an app and works offline.</p>' +
      '<button class="btn sm" id="installBtn2" hidden>Install ArticleTrail</button></div>' +
      '<div class="card"><h3>Checking</h3>' +
      '<label class="field"><span>Ask me to re-check a company after</span><select id="setInterval">' +
      ["1:1 day", "3:3 days", "7:7 days"].map(function (o) { var p = o.split(":"); return '<option value="' + p[0] + '"' + (S.interval === +p[0] ? " selected" : "") + ">" + p[1] + "</option>"; }).join("") +
      "</select></label>" +
      '<label class="field"><span>Extra vacancy feed (optional)</span><input id="setFeed" type="url" inputmode="url" placeholder="https://raw.githubusercontent.com/…/jobs.json" value="' + esc(S.feedUrl) + '"></label>' +
      '<p class="muted small" id="feedNote">' + (S.feedUrl ? "Feed saved." : "Not set. The app reads jobs.json from this site.") + "</p></div>" +
      viewDataCard() +
      hiddenCard() +
      '<div class="card"><h3>Your CA Inter attempts</h3>' +
      '<div class="field-row">' +
      '<label class="field"><span>Group 1 attempts</span><input id="setAtt1" type="number" min="0" max="9" inputmode="numeric" value="' + esc(S.attempts.g1) + '"></label>' +
      '<label class="field"><span>Group 2 attempts</span><input id="setAtt2" type="number" min="0" max="9" inputmode="numeric" value="' + esc(S.attempts.g2) + '"></label></div>' +
      '<p class="muted small">' + attemptsNote() + "</p>" +
      '<p class="muted small">Some firms cap the attempts they accept. ArticleTrail compares your numbers with each firm\'s limit and flags the firms you have passed. It never hides them. Saved in this browser only.</p></div>' +
      '<div class="card"><h3>Calendar reminders</h3>' +
      '<p class="muted small">Download every upcoming follow-up and interview as one calendar file. Open it on your phone or computer and the reminders appear in your own calendar. Follow-ups remind you at 9 am; interviews a day and an hour before.</p>' +
      '<div class="item-actions"><button class="btn" type="button" data-act="cal-all">Download all reminders (.ics)</button></div></div>' +
      '<div class="card"><h3>Phone alerts for new vacancies</h3>' +
      '<p class="muted small">Your GitHub robot can message you on Telegram the moment a new articleship or industrial training vacancy appears in Delhi NCR. It is off until you add two secrets.</p>' +
      '<details class="adv"><summary>How to switch it on (5 minutes)</summary><ol class="list">' +
      '<li>In Telegram, open <b>@BotFather</b>, send <b>/newbot</b>, follow the questions, and copy the token it gives you.</li>' +
      '<li>Open your new bot and press <b>Start</b>. Then send any message to <b>@userinfobot</b>; it replies with your numeric Id.</li>' +
      '<li>On github.com, open your repository, then <b>Settings</b>, <b>Secrets and variables</b>, <b>Actions</b>, <b>New repository secret</b>. Add <b>TELEGRAM_BOT_TOKEN</b> (the token) and <b>TELEGRAM_CHAT_ID</b> (your Id).</li>' +
      '<li>Open the <b>Actions</b> tab, choose <b>Update vacancies</b>, <b>Run workflow</b>, tick <b>Send a test message to Telegram</b>, and run it. A message should reach your phone.</li></ol></details></div>' +
      '<div class="card"><h3>Find replies in Gmail</h3>' +
      '<p class="muted small">ArticleTrail can look through the last 60 days of your email for replies from your firms and list them for you to approve. It runs in your browser, asks Google for read-only access, and adds nothing until you press Add. This needs your own Google client ID, set up once.</p>' +
      '<label class="check"><input type="checkbox" id="gmailConsent" data-act="gmail-consent"' + (S.gmailConsentAt ? " checked" : "") + '> I agree that ArticleTrail may read the sender, subject and a short preview of my recent emails that match my firms, in this browser, to list possible replies for me to approve. Nothing is stored except the replies I approve, and nothing is sent anywhere except to Google to sign me in.</label>' +
      '<label class="field"><span>Your Google client ID</span><input id="setGmailId" type="text" autocomplete="off" placeholder="1234567890-abc.apps.googleusercontent.com" value="' + esc(S.gmailClientId) + '"></label>' +
      '<div class="item-actions"><button class="btn" type="button" data-act="gmail-scan">Scan my Gmail</button><button class="btn ghost" type="button" data-act="gmail-withdraw">Withdraw consent</button><button class="btn ghost" type="button" data-act="gmail-purge">Remove replies added from Gmail</button></div>' +
      '<details class="adv"><summary>How to get a client ID (about 10 minutes, once)</summary><ol class="list">' +
      '<li>Open <b>console.cloud.google.com</b> and create a project called ArticleTrail.</li>' +
      '<li><b>APIs and Services</b>, <b>Library</b>: search for <b>Gmail API</b> and press Enable.</li>' +
      '<li><b>OAuth consent screen</b>: choose External, fill in the app name and your email, and under <b>Test users</b> add your own Gmail address.</li>' +
      '<li><b>Credentials</b>, <b>Create credentials</b>, <b>OAuth client ID</b>, type <b>Web application</b>. Under <b>Authorised JavaScript origins</b> add <b>https://yashjind85699-coder.github.io</b>. Create it and copy the client ID into the box above.</li>' +
      '<li>Press <b>Scan my Gmail</b>. Google shows a warning that the app is unverified because it is yours: choose <b>Continue</b>. While the app is in testing, Google asks you to sign in again about once a week.</li></ol></details></div>' +
      '<div class="card"><h3>Appearance</h3>' +
      '<p class="muted small">Auto follows your phone.</p>' +
      '<div class="seg sm" role="group" aria-label="Theme">' +
      [["", "Auto"], ["light", "Light"], ["dark", "Dark"]].map(function (o) {
        return '<button aria-pressed="' + ((S.theme || "") === o[0]) + '" data-act="theme" data-id="' + o[0] + '">' + o[1] + "</button>";
      }).join("") + "</div></div>" +
      '<div class="card"><h3>Undo and resets</h3>' +
      '<p class="muted small">' + (UNDO
        ? "Last change: " + esc(UNDO.label) + " · " + rel(UNDO.at) + ". You can put it back."
        : "No change to undo yet. Every change you make here can be undone.") + "</p>" +
      '<div class="item-actions">' +
      '<button class="btn sm' + (checkedCount() ? "" : " ghost") + '" data-act="clear-checks"' + (checkedCount() ? "" : " disabled") + ">" +
      (checkedCount() ? "Clear all " + checkedCount() + (checkedCount() === 1 ? " check mark" : " check marks") : "No check marks to clear") + "</button>" +
      '<button class="btn sm ghost" data-act="undo-last"' + (UNDO ? "" : " disabled") + ">Undo last change</button></div>" +
      (CLEARASK && checkedCount()
        ? '<div class="confirm"><p><b>Clear the check marks on all ' + checkedCount() + (checkedCount() === 1 ? " company?" : " companies?") + "</b> Your statuses, notes, follow-up dates and shortlist stay. This is the way back if you marked everything by mistake, and you can still undo it.</p>" +
          '<div class="item-actions"><button class="btn sm" data-act="clear-checks-yes">Yes, clear them</button>' +
          '<button class="btn sm ghost" data-act="clear-checks-no">Cancel</button></div></div>'
        : "") +
      '<p class="muted small">The check mark is only a tally of what you have looked at. Clearing it changes nothing else.</p></div>' +
      '<div class="card" id="dataCard"><h3>Your data</h3>' +
      '<p class="muted small">Checks, statuses, notes, follow-up dates and your own vacancies are saved in this browser only.' + (bytes ? " " + Math.round(bytes / 1024) + " KB stored." : "") + "</p>" +
      '<div class="item-actions"><button class="btn sm" data-act="backup-download">Download backup (.json)</button>' +
      '<button class="btn sm ghost" data-act="backup-import">Import backup (.json)</button>' +
      '<button class="btn sm ghost" data-act="export-csv">Export a spreadsheet (.csv)</button></div>' +
      '<input id="backupFile" type="file" accept=".json,application/json" hidden>' +
      '<p class="muted small">The file holds your checks, statuses, notes, follow-up dates, shortlist and your own vacancies. Keep it somewhere safe before changing phones.</p>' +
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
      '<div class="card"><h3>What ArticleTrail can and cannot do</h3><ul class="list">' +
      "<li>" + companyReaderCount() + " of the " + CO.length + " careers pages have a reader that has been tested against the live site. The rest open in your browser and you mark them yourself.</li>" +
      "<li>ICAI's board is read on the same schedule. It is open to anyone, so entries that cannot be read as a clean row are marked and kept out of the main list.</li>" +
      "<li>GST and MCA cannot be read by a scheduled job. When a read fails, the last list is kept with its dates and labelled.</li>" +
      "<li>Nothing is sent to any company from here. You apply yourself.</li>" +
      "<li>Data version " + esc(DATA.updated || "") + ". App data lives in this browser, so use a backup before changing phones.</li>" +
      "</ul></div>" +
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
      eligBanner(c) +
      (readerState(c).note ? '<p class="flagbox bad reader-note" role="note"><b>' + readerState(c).text + ".</b> " + esc(readerState(c).note) + "</p>" : "") +
      (c.careersNote ? '<p class="job-meta">' + esc(c.careersNote) + "</p>" : "") +
      (c.note ? '<p class="job-meta">' + esc(c.note) + "</p>" : "") +
      '<p class="muted small">Last checked: ' + (lastCheck(c) ? rel(lastCheck(c)) : "never") + "</p>" +
      '<div class="item-actions">' +
      (url ? '<a class="btn sm" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Open careers ↗</a>' : "") +
      '<button class="btn sm ghost" data-act="check" data-id="' + id + '">Mark checked</button></div>' +
      '<p class="micro">Where you stand</p><div class="seg sm wrap">' +
      STATUS_LIST.map(function (s) { return '<button aria-pressed="' + (st === s) + '" data-act="status" data-id="' + id + '" data-status="' + s + '">' + STATUS_LABEL[s] + "</button>"; }).join("") + "</div>" +
      '<label class="field"><span>Careers link</span><input id="cUrl" type="url" inputmode="url" value="' + esc(url) + '" placeholder="https://"></label>' +
      '<label class="field"><span>Note</span><textarea id="cNote" class="ta" rows="3" placeholder="Recruiter, referral, what they said">' + esc(S.notes[id] || "") + "</textarea></label>" +
      '<label class="field"><span>Follow up on (optional)</span><input id="cfollow" type="date" value="' + esc(S.followup[id] || "") + '"></label>' +
      trackFields(id, "c") +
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
    more: { title: "More", view: viewMore },
    learn: { title: "Learn", view: viewLearn },
    privacy: { title: "Privacy", view: viewPrivacy },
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
    /* Only a source a scheduled job should be able to read counts as a failure. */
    var failed = (U.sources.itd || {}).status === "unreadable" || (U.sources.icai || {}).status === "unreadable";
    el.className = "fresh" + (!online ? " offline" : failed ? " warn" : "");
    if (!online) {
      el.textContent = "Offline · saved data" + (at ? " from " + rel(at) : "");
      el.title = "You are offline. ArticleTrail is showing the last data it saved on this device; nothing is being read from the sources.";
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
  var LAST_ROUTE = "", ENTER_T = 0, SOFT_RAF = 0;
  function render() {
    markFeedsLoaded();
    var name = routeName();
    CURRENT = name;
    $("#topTitle").textContent = ROUTES[name].title;
    document.body.setAttribute("data-route", name);
    $("#view").innerHTML = ROUTES[name].view();
    var v = $("#view");
    /* The entrance animation plays when the page changes. Re-rendering the same page,
       for example while typing in a search box, must not replay it: that was the blink. */
    if (name !== LAST_ROUTE) {
      v.classList.remove("enter");
      void v.offsetWidth;
      v.classList.add("enter");
      clearTimeout(ENTER_T);
      ENTER_T = setTimeout(function () { v.classList.remove("enter"); }, 800);
    } else {
      v.classList.remove("enter");
    }
    LAST_ROUTE = name;
    $$("[data-route]").forEach(function (a) {
      var r = a.getAttribute("data-route");
      var on = r === name || (r === "more" && (name === "tools" || name === "sources" || name === "settings" || name === "forms" || name === "learn" || name === "privacy"));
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

  /* Typing in a search box updates only what follows the box. The box itself, its focus
     and its caret are never replaced, so nothing flickers and typing keeps up. */
  function depthTo(node, stop) { var n = 0; while (node && node !== stop) { node = node.parentNode; n++; } return node === stop ? n : -1; }
  function patchAfter(container, newHtml, id) {
    var live = container.querySelector("#" + id);
    if (!live) return false;
    var tmp = document.createElement("div");
    tmp.innerHTML = newHtml;
    var fresh = tmp.querySelector("#" + id);
    if (!fresh) return false;
    var d1 = depthTo(live, container), d2 = depthTo(fresh, tmp);
    if (d1 < 1 || d1 !== d2) return false;
    var x = live, y = fresh;
    while (x !== container) {
      var px = x.parentNode, py = y.parentNode;
      while (x.nextSibling) px.removeChild(x.nextSibling);
      while (y.nextSibling) px.appendChild(y.nextSibling);
      x = px; y = py;
    }
    return true;
  }
  function softRender(id) {
    if (SOFT_RAF) return;
    SOFT_RAF = requestAnimationFrame(function () {
      SOFT_RAF = 0;
      $("#view").classList.remove("enter");
      var name = routeName();
      var ok = false;
      if (id === "coq") {
        var rail = $("#railCo");
        var list = companiesFiltered();
        ok = !!rail && patchAfter(rail, railCompanies(list, openCompany(list)), "coq");
        if (ok) $("#view").innerHTML = ROUTES[name].view();
      } else {
        ok = patchAfter($("#view"), ROUTES[name].view(), id);
        if (ok) fillRails(name);
      }
      if (ok) { applyBoxes(); if (name === "companies") bindCompanyInputs(); } else render();
    });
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
    var sort = $("#csort");
    var q = null;
    if (q) q.addEventListener("input", function () { CFILTER.q = this.value; render(); var n = $("#cq"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } });
    if (sort) sort.addEventListener("change", function () { CFILTER.sort = this.value; render(); });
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
    var mine = UNDO;
    S.checks[id] = Date.now();
    save();
    render();
    toast(name + " checked", {
      label: "Undo",
      fn: function () {
        if (before) S.checks[id] = before; else delete S.checks[id];
        /* This is the same step Settings offers to put back, so drop it, or the
           banner there keeps saying "Last change: marked ... checked" after it is undone. */
        if (UNDO === mine) { UNDO = null; saveUndo(); }
        save();
        render();
        toast("Undone");
      }
    });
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
        window.scrollTo(0, ky);
        return;
      }
      case "vpick": {
        VSEL = id;
        var keepY = window.scrollY;
        render();
        window.scrollTo(0, keepY);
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
        persistAll(id);
        save();
        render();
        toast("Saved");
        return;
      }
      case "ltab": LEARN_TAB = id; render(); return;
      case "learn-task": S.learn.done[id] = S.learn.done[id] ? 0 : 1; if (!S.learn.done[id]) delete S.learn.done[id]; save(); render(); return;
      case "rep-open": openDrawer(t.getAttribute("data-name") || "Report", repWorkspace(id, t.getAttribute("data-name"))); return;
      case "rep-check": {
        var rp = id.split("|"), rc = recFor(rp[0]);
        rc.checks[rp[1]] = rc.checks[rp[1]] ? 0 : 1; save();
        /* the list row behind the drawer shows the step count, so refresh it here
           instead of waiting for the next full render */
        var openBtn = document.querySelector('.crow-act [data-act="rep-open"][data-id="' + rp[0] + '"]');
        var stepRow = openBtn ? openBtn.closest(".crow") : null;
        var stepMeta = stepRow ? stepRow.querySelector(".crow-meta") : null;
        if (stepMeta) stepMeta.textContent = Object.keys(rc.checks).filter(function (k) { return rc.checks[k]; }).length + " of " + LRN().checklist.length + " reading steps done";
        return;
      }
      case "ipo-edit": openDrawer(id ? "Edit IPO" : "Add an IPO", ipoForm(id)); return;
      case "ipo-save": {
        var rec = { id: id || ("ipo" + Date.now()) };
        ["name", "open", "close", "band", "size", "status", "note"].forEach(function (k) { var el = $("#ipo_" + k); rec[k] = el ? el.value.trim() : ""; });
        if (!rec.name) { toast("Give the IPO a name"); return; }
        var ix = -1; S.learn.ipos.forEach(function (x, i) { if (x.id === rec.id) ix = i; });
        if (ix >= 0) S.learn.ipos[ix] = rec; else S.learn.ipos.unshift(rec);
        save(); closeDrawer(); render(); toast("Saved"); return;
      }
      case "ipo-del": S.learn.ipos = S.learn.ipos.filter(function (x) { return x.id !== id; }); save(); closeDrawer(); render(); toast("Deleted"); return;
      case "hide-co": {
        pushUndo("hid " + ((BY_ID[id] || {}).name || "a firm"));
        S.hidden[id] = 1; refreshCO(); save(); closeDrawer(); render();
        toast("Hidden. Restore it in Settings.", { label: "Undo", fn: undoLast });
        return;
      }
      case "unhide-co": delete S.hidden[id]; refreshCO(); save(); render(); toast("Restored"); return;
      case "data-view": openDrawer("What ArticleTrail holds", dataSummary()); return;
      case "erase-ask": openDrawer("Erase everything?", '<p>This removes every note, date, reply, setting and your consent from this browser, and cannot be undone. Download your data first if you want a copy.</p><div class="item-actions"><button class="btn" type="button" data-act="erase-yes">Erase and withdraw consent</button><button class="btn ghost" type="button" data-act="drawer-close">Cancel</button></div>'); return;
      case "erase-yes": eraseAll(); return;
      case "drawer-close": closeDrawer(); return;
      case "consent-open": showConsent(); return;
      case "gmail-consent": S.gmailConsentAt = S.gmailConsentAt ? 0 : Date.now(); save(); return;
      case "gmail-withdraw": {
        try { if (GM_TOKEN && window.google && google.accounts && google.accounts.oauth2) google.accounts.oauth2.revoke(GM_TOKEN, function () {}); } catch (e) { /* ignore */ }
        GM_TOKEN = ""; S.gmailConsentAt = 0; save(); render(); toast("Consent withdrawn. Google access removed for this session."); return;
      }
      case "gmail-purge": {
        pushUndo("removed the replies added from Gmail");
        var gone = 0;
        Object.keys(S.replies).forEach(function (k) {
          var keep = logOf(S.replies, k).filter(function (e) { if (e.mid) { gone++; return false; } return true; });
          if (keep.length) S.replies[k] = keep; else delete S.replies[k];
        });
        save(); render(); toast(gone + " removed", { label: "Undo", fn: undoLast }); return;
      }
      case "cal-ics": {
        var ck = t.getAttribute("data-kind") || "";
        var inForm = !!($("#" + formPrefix() + "IntAt"));
        if (inForm) { persistAll(id); save(); }
        var evs = calEvents([id], ck);
        if (!evs.length) { toast("Save a follow-up date or an interview first"); return; }
        downloadText("articletrail-" + id + ".ics", buildICS(evs), "text/calendar;charset=utf-8");
        toast("Calendar file downloaded. Open it to add the reminders.");
        return;
      }
      case "cal-google": {
        var gk = t.getAttribute("data-kind");
        persistAll(id); save();
        var gev = calEvents([id], gk)[0];
        if (!gev) { toast(gk === "interview" ? "Set the interview date first" : "Set a follow-up date first"); return; }
        window.open(googleCalUrl(gev), "_blank", "noopener");
        return;
      }
      case "cal-all": {
        var start = new Date(); start.setHours(0, 0, 0, 0);
        var all = calEvents(CO.map(function (c) { return c.id; })).filter(function (e) {
          return e.kind === "followup" ? new Date(e.date + "T00:00:00") >= start : new Date(e.at) >= start;
        });
        if (!all.length) { toast("No upcoming follow-ups or interviews to add"); return; }
        downloadText("articletrail-reminders.ics", buildICS(all), "text/calendar;charset=utf-8");
        toast(all.length + " reminders downloaded");
        return;
      }
      case "gmail-scan": gmailScan(); return;
      case "gmail-add": {
        var boxes = Array.prototype.slice.call(document.querySelectorAll("#drawerBody input[data-gm]:checked"));
        if (!boxes.length) { toast("Nothing ticked"); return; }
        pushUndo("added " + boxes.length + " replies from Gmail");
        var n = 0;
        boxes.forEach(function (b) {
          var m = GM_MSGS[b.getAttribute("data-gm")];
          var sel = document.querySelector('#drawerBody select[data-gm-co="' + m.id + '"]');
          var cid = sel ? sel.value : m.co;
          if (!m || !BY_ID[cid]) return;
          var d = new Date(m.date);
          S.replies[cid] = logOf(S.replies, cid).concat([{ date: d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()), text: clip(m.subject + (m.snippet ? " — " + m.snippet : ""), 400), mid: m.id }]);
          n++;
        });
        save(); closeDrawer(); render();
        toast(n + (n === 1 ? " reply" : " replies") + " added", { label: "Undo", fn: undoLast });
        return;
      }
      case "log-add": {
        var kind = t.getAttribute("data-kind") === "interviews" ? "interviews" : "replies";
        var lp = formPrefix();
        var dEl = $("#" + lp + (kind === "replies" ? "RepDate" : "IntDate")), xEl = $("#" + lp + (kind === "replies" ? "RepText" : "IntText"));
        var txt = xEl ? xEl.value.trim() : "";
        if (!txt) { toast("Write something first"); return; }
        var dt = (dEl && dEl.value) || todayISO();
        pushUndo("added " + (kind === "replies" ? "a reply" : "an interview note") + " for " + ((BY_ID[id] || {}).name || "the company"));
        reopenAfter(id, function () {
          persistAll(id);
          S[kind][id] = logOf(S[kind], id).concat([{ date: dt, text: txt }]);
          save(); render();
        });
        toast(kind === "replies" ? "Reply added" : "Note added");
        return;
      }
      case "log-del": {
        var dk = t.getAttribute("data-kind") === "interviews" ? "interviews" : "replies";
        var di = Number(t.getAttribute("data-i"));
        pushUndo("removed " + (dk === "replies" ? "a reply" : "an interview note") + " from " + ((BY_ID[id] || {}).name || "the company"));
        reopenAfter(id, function () {
          persistAll(id);
          var arr = logOf(S[dk], id).slice();
          arr.splice(di, 1);
          if (arr.length) S[dk][id] = arr; else delete S[dk][id];
          save(); render();
        });
        toast("Removed", { label: "Undo", fn: undoLast });
        return;
      }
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
        persistAll(id);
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
        var text = "ArticleTrail shortlist · " + saved.length + (saved.length === 1 ? " lead" : " leads") + "\n\n" +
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
          a.download = "articletrail-backup-" + new Date().toISOString().slice(0, 10) + ".json";
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
          S.lastBackup = Date.now(); S.backupSig = userSig(); save();
          toast("Backup downloaded");
          render();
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
        S.lastBackup = Date.now(); S.backupSig = userSig(); save();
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
    normState();
    save(); render();
  }
  function saveRestore() {
    try {
      applyBackup(JSON.parse($("#backupBox").value));
      $("#backupBox").hidden = true; $("#saveRestore").hidden = true;
      toast("Backup restored");
    } catch (e) { toast("That text is not an ArticleTrail backup"); }
  }
  function bindSettings() {
    var iv = $("#setInterval");
    if (iv) iv.addEventListener("change", function () { S.interval = Number(this.value); save(); render(); toast("Re-check every " + S.interval + " days"); });
    ["1", "2"].forEach(function (n) {
      var el = $("#setAtt" + n);
      if (el) el.addEventListener("change", function () {
        var v = this.value.trim();
        S.attempts["g" + n] = v === "" ? "" : String(Math.max(0, Math.min(9, parseInt(v, 10) || 0)));
        save(); render();
      });
    });
    var gi = $("#setGmailId");
    if (gi) gi.addEventListener("change", function () { S.gmailClientId = this.value.trim(); save(); toast("Saved"); });
    var fd = $("#setFeed");
    if (fd) fd.addEventListener("change", function () { S.feedUrl = this.value.trim(); save(); loadFeeds(); render(); });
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
          S.lastBackup = Date.now(); S.backupSig = userSig(); save();
          toast("Backup imported");
        } catch (e) { toast("That file is not an ArticleTrail backup"); }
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
    var openedAtRoot = !location.hash;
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
      var id = e.target && e.target.id;
      if (id === "vq") { VSEARCH.q = e.target.value; softRender("vq"); }
      else if (id === "uq") { UQ = e.target.value; softRender("uq"); }
      else if (id === "fq") { FORMSQ = e.target.value.trim().toLowerCase(); softRender("fq"); }
      else if (id === "cq" || id === "coq") { CFILTER.q = e.target.value; softRender(id); }
      else if (id === "lq") { LQ = e.target.value; softRender("lq"); }
      else if (e.target && e.target.getAttribute && e.target.getAttribute("data-rep")) {
        var rp = e.target.getAttribute("data-rep").split("|"), host = $("#repOut"), rid = host && host.getAttribute("data-rep-id");
        if (rid) { recFor(rid).rows[Number(rp[0])][rp[1]] = e.target.value; host.innerHTML = repOut(rid); }
      } else if (e.target && e.target.getAttribute && e.target.getAttribute("data-rep-note")) {
        recFor(e.target.getAttribute("data-rep-note")).note = e.target.value;
      }
    });
    document.addEventListener("change", function (e) {
      if (e.target && e.target.getAttribute && (e.target.getAttribute("data-rep") || e.target.getAttribute("data-rep-note"))) save();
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
    if (hint) hint.textContent = standalone ? "ArticleTrail is installed on this device." : /iphone|ipad|ipod/i.test(navigator.userAgent) ? "On iPhone or iPad: open this page in Safari, Share, then Add to Home Screen." : "Install ArticleTrail so it opens like an app and works offline.";
    render();
    initLanding(openedAtRoot);
    loadFeeds();
    scheduleRefresh();
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
    }
  }
  /* Opening screen. Shows when the app is opened at its root, never on a tab
     switch or a deep link, and never again once entered. */
  function initLanding(show) {
    var el = document.getElementById("landing");
    if (!el) return;
    if (!show) { el.classList.add("is-gone"); return; }
    var enter = document.getElementById("landing-enter");
    function dismiss() {
      el.classList.add("is-gone");
      el.setAttribute("aria-hidden", "true");
      if (!CONSENT) showConsent();
      var v = document.getElementById("view");
      if (v) v.focus({ preventScroll: true });
    }
    Array.prototype.forEach.call(el.querySelectorAll(".js-enter"), function (b) { b.addEventListener("click", dismiss); });
    /* The in-page links scroll the homepage; they must not change the app's route. */
    Array.prototype.forEach.call(el.querySelectorAll("[data-scroll]"), function (l) {
      l.addEventListener("click", function (e) {
        e.preventDefault();
        var t = el.querySelector(l.getAttribute("data-scroll"));
        if (t) t.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    document.addEventListener("keydown", function (e) {
      if (el.classList.contains("is-gone")) return;
      if (e.key === "Escape" || (e.key === "Enter" && (document.activeElement === document.body || document.activeElement === enter))) dismiss();
    });
    if (enter) enter.focus({ preventScroll: true });
  }

  /* ---------- Small boxes with a More link ----------
     Every box except the company rows shows its heading and one key line at rest. The rest of its
     content sits behind a small More link on the right of the heading, which
     expands the box in place. Which boxes are open is kept per box key, so the
     state survives a tab switch and a reload. */
  var BOXES = (S.boxes && typeof S.boxes === "object") ? S.boxes : (S.boxes = {});
  function applyBoxes() {
    var route = routeName();
    var boxes = document.querySelectorAll(".view .card:not(.job-open):not(.nudge):not(.next):not(.note):not(.learn-card):not(.tool), .view .src-card");
    Array.prototype.forEach.call(boxes, function (box, i) {
      if (box.getAttribute("data-boxed")) return;
      var kids = Array.prototype.filter.call(box.children, function (k) {
        return !(k.tagName === "BUTTON" && k.classList.contains("more-link"));
      });
      if (kids.length < 2) return;
      var key = route + ":" + (box.getAttribute("data-key") || i);
      var keep = kids.length >= 3 ? 2 : 1;
      var wrap = document.createElement("div");
      wrap.className = "more-body";
      kids.slice(keep).forEach(function (k) { wrap.appendChild(k); });
      box.appendChild(wrap);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "more-link";
      btn.setAttribute("data-box-key", key);
      /* Settings and Sources open by default: their inputs are the point of the page. */
      var open = BOXES[key] === undefined ? (route === "settings" || route === "sources") : !!BOXES[key];
      btn.textContent = open ? "Less" : "More";
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.setAttribute("aria-label", (open ? "Show less" : "Show more") + " in this box");
      box.appendChild(btn);
      if (!open) box.classList.add("is-collapsed");
      box.setAttribute("data-boxed", "1");
      ["mousedown", "pointerdown", "keydown"].forEach(function (ev) {
        btn.addEventListener(ev, function (e) { e.stopPropagation(); });
      });
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        var nowOpen = box.classList.contains("is-collapsed");
        BOXES[key] = nowOpen;
        save();
        box.classList.toggle("is-collapsed", !nowOpen);
        btn.textContent = nowOpen ? "Less" : "More";
        btn.setAttribute("aria-expanded", nowOpen ? "true" : "false");
        btn.setAttribute("aria-label", (nowOpen ? "Show less" : "Show more") + " in this box");
      });
    });
  }
  var origRender = render;
  render = function () { origRender(); applyBoxes(); if (routeName() === "settings") bindSettings(); };
  boot();
  initConsent();
  /* The header gains a shadow once the page scrolls under it. */
  window.addEventListener("scroll", function () {
    document.documentElement.classList.toggle("scrolled", window.scrollY > 6);
  }, { passive: true });
})();
