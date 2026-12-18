/* Nerd app logic */
(function () {
  "use strict";

  var DATA = globalThis.LAADLE_DATA || { companies: [], sites: [], updated: "" };
  var CO = DATA.companies;
  var BY_ID = {};
  CO.forEach(function (c) { BY_ID[c.id] = c; });

  var STORE = "laadle.v1";
  var S = {
    interval: 3,
    checks: {},        // companyId -> timestamp
    status: {},        // companyId -> watching|applied|interview|offer|nothiring
    notes: {},         // companyId -> text
    careers: {},       // companyId -> url he added himself
    manual: [],        // vacancies he added
    feedUrl: "",
    seenJobs: 0,
    seenUpdates: 0
  };

  var J = { updated: null, companies: {}, jobs: [] };
  var jobsLoaded = false;

  function load() {
    try {
      var raw = localStorage.getItem(STORE);
      if (raw) {
        var p = JSON.parse(raw);
        Object.keys(S).forEach(function (k) { if (p[k] !== undefined) S[k] = p[k]; });
      }
    } catch (e) {}
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) {}
  }

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function relTime(ts) {
    if (!ts) return "never";
    var d = Date.now() - ts;
    if (d < 0) d = 0;
    var m = Math.floor(d / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    var h = Math.floor(m / 60);
    if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
    var days = Math.floor(h / 24);
    if (days === 1) return "yesterday";
    if (days < 30) return days + " days ago";
    return new Date(ts).toLocaleDateString();
  }
  function isoNice(iso) {
    if (!iso) return "";
    var d = new Date(iso + "T00:00:00");
    if (isNaN(d)) return iso;
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  function dayStr(ts) {
    return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }
  var TIER = { 1: "Best", 2: "Good", 5: "CA firm" };
  function tierClass(t) { return t === 1 ? "best" : t === 2 ? "good" : "cafirm"; }
  function typeLabel(c) { return c.types.indexOf("articleship") >= 0 ? "Articleship + training" : "Industrial training"; }
  function careersUrl(c) { return S.careers[c.id] || c.careers || ""; }
  function lastCheck(c) { return S.checks[c.id] || 0; }
  function dueIn(c) {
    var lc = lastCheck(c);
    if (!lc) return -1;
    return (lc + S.interval * 864e5 - Date.now()) / 864e5;
  }
  function isDue(c) {
    if (S.status[c.id] === "nothiring") return false;
    return !lastCheck(c) || Date.now() - lastCheck(c) >= S.interval * 864e5;
  }

  var toastTimer;
  function toast(msg) {
    var t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2200);
  }

  function markChecked(id) {
    S.checks[id] = Date.now();
    save();
    render();
    toast(BY_ID[id].name + " marked checked");
  }

  /* ---------- jobs ---------- */
  function allJobs() {
    var auto = (J.jobs || []).map(function (j) { return Object.assign({ src: "auto" }, j); });
    var mine = (S.manual || []).map(function (j) { return Object.assign({ src: "mine" }, j); });
    return auto.concat(mine);
  }
  function jobKey(j) { return j.src + ":" + (j.id || j.url || j.title); }

  function loadJobs() {
    var urls = ["jobs.json"];
    if (S.feedUrl) urls.push(S.feedUrl);
    var i = 0;
    function next() {
      if (i >= urls.length) { jobsLoaded = true; render(); return; }
      var u = urls[i++];
      fetch(u, { cache: "no-store" }).then(function (r) {
        if (!r.ok) throw new Error("http " + r.status);
        return r.json();
      }).then(function (j) {
        J = {
          updated: j.updated || null,
          companies: j.companies || {},
          jobs: Array.isArray(j.jobs) ? j.jobs : []
        };
        jobsLoaded = true;
        render();
      }).catch(function () { next(); });
    }
    next();
  }

  /* ---------- regulatory updates ---------- */
  var U = { updated: null, sources: {}, items: [] };
  var updatesLoaded = false;

  function loadUpdates() {
    fetch("updates.json", { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("http " + r.status);
      return r.json();
    }).then(function (j) {
      U = { updated: j.updated || null, sources: j.sources || {}, items: Array.isArray(j.items) ? j.items : [] };
      updatesLoaded = true;
      render();
    }).catch(function () { updatesLoaded = true; render(); });
  }

  var UFILTER = "all";
  var SOURCE_ORDER = ["gst", "itd", "mca"];

  function renderUpdates() {
    var items = U.items || [];
    var okSources = SOURCE_ORDER.filter(function (k) { return U.sources[k] && U.sources[k].status === "ok"; });
    var newest = items.length ? items[0].date : "";

    var head;
    if (!updatesLoaded) head = "Loading the updates feed";
    else if (!U.updated) head = "No updates check has run yet.";
    else head = okSources.length + " of 3 official sources can be read automatically.";
    $("updmeta").innerHTML =
      '<p style="font-weight:650;font-size:.95rem">' + esc(head) + "</p>" +
      '<p class="muted small" style="margin-top:6px">' +
      (U.updated
        ? "Last checked " + relTime(new Date(U.updated).getTime()) + (newest ? " · newest item dated " + esc(isoNice(newest)) : "") + ". Only official pages are read: CBIC, the Income Tax e-filing portal and MCA."
        : "The GitHub job writes this file. Until it runs, this tab stays empty.") +
      "</p>" +
      '<div style="margin-top:12px">' + SOURCE_ORDER.map(function (k) {
        var src = U.sources[k] || {};
        var name = { gst: "GST and CBIC", itd: "Income Tax", mca: "MCA" }[k];
        var ok = src.status === "ok";
        var detail = ok
          ? (src.count || 0) + " items" + (src.newest ? " · newest " + esc(isoNice(src.newest)) : "")
          : (src.status === "unreadable" ? "could not be read on the last check" : "cannot be read automatically");
        return '<div class="strow wrap"><span class="nm"><b>' + name + "</b><br><span class=\"muted small\">" + detail + "</span></span>" +
          '<a class="btn sm ghost" href="' + esc(src.url || "#") + '" target="_blank" rel="noopener noreferrer">Open ↗</a></div>';
      }).join("") + "</div>";

    var chips = [{ value: "all", label: "All" }, { value: "gst", label: "GST" }, { value: "itd", label: "Income Tax" }];
    chipRow($("chips-upd"), chips, UFILTER, function (v) { UFILTER = v; renderUpdates(); });

    var rows = items.filter(function (i) { return UFILTER === "all" || i.source === UFILTER; });
    if (!rows.length) {
      $("ulist").innerHTML = '<div class="empty"><div class="ico">▤</div><b>' +
        (updatesLoaded ? "Nothing from this source yet" : "Loading") + "</b><p>" +
        (updatesLoaded
          ? "The check may not have run, or that portal could not be read. Open it with the button above."
          : "Reading the official pages.") + "</p></div>";
      return;
    }
    $("ulist").innerHTML = rows.map(function (i) {
      var fresh = (i.seen || 0) > S.seenUpdates;
      var srcName = { gst: "GST and CBIC", itd: "Income Tax", mca: "MCA" }[i.source] || i.sourceName || "";
      return '<article class="item plain">' +
        '<div class="vac-co">' + esc(srcName) + " · " + esc(isoNice(i.date)) + "</div>" +
        '<div class="vac-title upd">' + esc(i.title) + "</div>" +
        '<div class="badges">' + (fresh ? '<span class="badge new">NEW</span>' : "") + "</div>" +
        '<div class="item-actions"><a class="btn sm ghost" href="' + esc(i.url) + '" target="_blank" rel="noopener noreferrer">Open ↗</a></div></article>';
    }).join("");
  }

  function icaiUrl() {
    var s = (DATA.sources || []).filter(function (x) { return x.id === "icai"; })[0];
    return s ? s.url : "https://nirc.icai.org/articlevacancy/viewdata.php";
  }

  function companyStatus(c) {
    var a = J.companies[c.id];
    if (a && a.status === "ok") return "ok";
    if (c.auto) return "manual";       // has a reader but no result yet
    return "manual";
  }

  /* ---------- today ---------- */
  function renderToday() {
    var due = CO.filter(isDue);
    var newJobs = allJobs().filter(function (j) { return j.src === "auto" && (j.seen || 0) > S.seenJobs; });
    var closing = allJobs().filter(function (j) {
      if (!j.deadline) return false;
      var d = new Date(j.deadline + "T23:59:59").getTime() - Date.now();
      return d > -864e5 && d < 8 * 864e5;
    }).sort(function (a, b) { return a.deadline.localeCompare(b.deadline); });

    var checkedRecent = CO.filter(function (c) { return !isDue(c); }).length;
    $("todayDate").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

    if (due.length === 0 && newJobs.length === 0) {
      $("todayTitle").textContent = "You are all caught up.";
      $("todaySub").textContent = "All " + CO.length + " companies checked in the last " + S.interval + (S.interval === 1 ? " day." : " days.") + " Come back tomorrow, or open Companies to look again.";
    } else {
      var started = checkedRecent > 0;
      $("todayTitle").textContent = due.length
        ? (started ? due.length + (due.length === 1 ? " company needs a look" : " companies need a look") : "Start with " + Math.min(6, due.length))
        : "New vacancies to see";
      $("todaySub").textContent = due.length
        ? (started
            ? "Open the careers page, glance at the trainee roles, then tap Mark checked. " + checkedRecent + " of " + CO.length + " are up to date."
            : "None of the " + CO.length + " checked yet. Open a careers page, look for trainee roles, then tap Mark checked. Six at a time is enough.")
        : "The checker found something since your last visit.";
    }

    var pct = Math.round((checkedRecent / CO.length) * 100);
    var ring = $("ring");
    if (ring) { ring.style.setProperty("--p", pct); $("ringNum").textContent = pct + "%"; }

    $("stats").innerHTML =
      '<div class="stat' + (due.length ? " hot" : "") + '"><div class="n">' + due.length + '</div><div class="l">to check</div></div>' +
      '<div class="stat"><div class="n">' + checkedRecent + '</div><div class="l">up to date</div></div>' +
      '<div class="stat' + (newJobs.length ? " hot" : "") + '"><div class="n">' + newJobs.length + '</div><div class="l">new</div></div>';

    var d = "";
    if (due.length) {
      d += '<div class="sechead"><h2>Check these</h2><button data-goto="companies">See all</button></div>';
      due.slice(0, 6).forEach(function (c) { d += companyCard(c, true); });
      if (due.length > 6) d += '<p class="muted small" style="margin:2px 2px 0">and ' + (due.length - 6) + " more in Companies.</p>";
    }
    $("todayDue").innerHTML = d;

    var n = "";
    if (newJobs.length) {
      n += '<div class="sechead"><h2>Found since your last visit</h2><button data-goto="vacancies">See all</button></div>';
      newJobs.slice(0, 4).forEach(function (j) { n += jobCard(j); });
    }
    $("todayNew").innerHTML = n;

    var cl = "";
    if (closing.length) {
      cl += '<div class="sechead"><h2>Closing this week</h2></div>';
      closing.slice(0, 4).forEach(function (j) { cl += jobCard(j); });
    }
    $("todayClosing").innerHTML = cl;
  }

  /* ---------- company card ---------- */
  function companyCard(c) {
    var url = careersUrl(c);
    var lc = lastCheck(c);
    var fresh = lc && Date.now() - lc < 3 * 864e5;
    var st = S.status[c.id];
    var stLabel = { watching: "Watching", applied: "Applied", interview: "Interview", offer: "Offer", nothiring: "Not hiring" }[st];
    var b = '<span class="badge ' + tierClass(c.tier) + '">' + TIER[c.tier] + "</span>";
    b += '<span class="badge plain">' + typeLabel(c) + "</span>";
    if (stLabel) b += '<span class="badge soft">' + stLabel + "</span>";
    if (c.verify === "found") b += '<span class="badge plain">link unverified</span>';

    var actions = url
      ? '<a class="btn sm" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" data-open="' + c.id + '">Careers ↗</a>'
      : "";
    actions += '<button class="btn sm ghost" data-check="' + c.id + '">' + (lc ? "Check again" : "Mark checked") + "</button>";

    var line = '<div class="checked-line' + (fresh ? " fresh" : "") + '">' +
      '<span class="tick' + (fresh ? "" : " pending") + '">' + (fresh ? "✓" : "•") + "</span>" +
      (lc ? "Checked " + relTime(lc) : "Not checked yet") + "</div>";

    var note = "";
    if (c.careersNote) note += '<div class="item-note">' + esc(c.careersNote) + "</div>";
    if (c.note) note += '<div class="item-note">' + esc(c.note) + "</div>";
    if (!url) note += '<div class="item-note"><b>No careers page found.</b> Tap the card to add a link.</div>';

    return '<article class="item tap" data-more="' + c.id + '"><span class="chev">›</span>' +
      '<div class="item-main"><div class="item-body">' +
      '<div class="name">' + esc(c.name) + "</div>" +
      '<div class="meta">' + esc(c.city) + "</div></div>" +
      '<div class="sal">' + esc(c.salary || "") + "</div></div>" +
      '<div class="badges">' + b + "</div>" + note + line +
      '<div class="item-actions">' + actions + "</div></article>";
  }

 function jobType(j) {
    var text = ((j.title || "") + " " + (j.type || "")).toLowerCase();
    if (/industrial\s*train(ee|ing)|\bca\s*industrial\b/.test(text)) return "it";
    if (j.type === "it" || j.type === "articleship" || j.type === "trainee") return j.type;
    if (/articleship|article\s*(ship|d\s*assistant|d\s*clerk|s\s*trainee)/.test(text)) return "articleship";
    return "trainee";
  }

  function jobCard(j) {
    var jt = jobType(j);
    var t = jt === "articleship" ? "Articleship" : jt === "it" ? "Industrial training" : "Trainee role";
    var fresh = j.src === "auto" && (j.seen || 0) > S.seenJobs;
    var b = '<span class="badge soft plain">' + esc(t) + "</span>";
    if (fresh) b = '<span class="badge new">NEW</span>' + b;
    if (j.ncr) b += '<span class="badge plain">Delhi NCR</span>';
    else if (j.location) b += '<span class="badge plain">outside NCR</span>';
    if (j.count > 1) b += '<span class="badge plain">' + j.count + " postings</span>";
    if (j.source) b += '<span class="badge plain">ICAI notice</span>';
    var extra = "";
    if (j.deadline) {
      var d = Math.ceil((new Date(j.deadline + "T23:59:59").getTime() - Date.now()) / 864e5);
      extra += '<div class="item-note">Last date ' + dayStr(new Date(j.deadline + "T12:00:00").getTime()) + (d >= 0 ? " · " + d + " days left" : "") + "</div>";
    }
    if (j.posted) extra += '<div class="item-note">Notice dated ' + esc(j.posted) + "</div>";
    if (j.found) extra += '<div class="item-note">Found ' + relTime(j.found) + "</div>";
    if (j.note) extra += '<div class="item-note">' + esc(j.note) + "</div>";
    var act = j.url
      ? '<a class="btn sm" href="' + esc(j.url) + '" target="_blank" rel="noopener noreferrer">' + (j.source ? "Open the board ↗" : "Apply ↗") + "</a>"
      : "";
    if (j.src === "mine") act += '<button class="btn sm ghost" data-deljob="' + esc(j.id) + '">Remove</button>';
    return '<article class="item plain"><div class="vac-co">' + esc(j.company) + "</div>" +
      '<div class="vac-title">' + esc(j.title) + "</div>" +
      '<div class="meta">' + esc(j.location || "") + "</div>" +
      '<div class="badges">' + b + "</div>" + extra +
      (act ? '<div class="item-actions">' + act + "</div>" : "") + "</article>";
  }

  /* ---------- companies view ---------- */
  var FILTER = { tier: 0, city: "All" };
  var CITIES = ["All", "Gurgaon", "Delhi", "Noida"];

  function chipRow(el, items, current, onPick) {
    el.innerHTML = items.map(function (v) {
      var label = v.label;
      return '<button class="chip" aria-pressed="' + (String(v.value) === String(current)) + '" data-v="' + esc(v.value) + '">' + esc(label) + "</button>";
    }).join("");
    el.onclick = function (e) {
      var b = e.target.closest(".chip");
      if (b) onPick(b.dataset.v);
    };
  }

  function inCity(c, city) {
    if (city === "All") return true;
    return c.city.toLowerCase().indexOf(city.toLowerCase()) >= 0;
  }

  function renderCompanies() {
    chipRow($("chips-tier"), [
      { value: 0, label: "All " + CO.length }, { value: 5, label: "CA firms" },
      { value: 1, label: "Best" }, { value: 2, label: "Good" }
    ], FILTER.tier, function (v) { FILTER.tier = Number(v); renderCompanies(); });

    chipRow($("chips-city"), CITIES.map(function (c) { return { value: c, label: c === "All" ? "All cities" : c }; }),
      FILTER.city, function (v) { FILTER.city = v; renderCompanies(); });

    var q = $("q").value.trim().toLowerCase();
    $("qclear").hidden = !q;
    var rows = CO.filter(function (c) {
      if (FILTER.tier && c.tier !== FILTER.tier) return false;
      if (!inCity(c, FILTER.city)) return false;
      if (q && (c.name + " " + c.city).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var sort = $("sort").value;
    rows.sort(function (a, b) {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "salary") return (b.salaryNum || 0) - (a.salaryNum || 0) || a.name.localeCompare(b.name);
      if (sort === "due") return (lastCheck(a) || 0) - (lastCheck(b) || 0);
      return a.tier - b.tier || (b.salaryNum || 0) - (a.salaryNum || 0) || a.name.localeCompare(b.name);
    });
    $("count").textContent = "Showing " + rows.length + " of " + CO.length;
    $("list").innerHTML = rows.length
      ? rows.map(function (c) { return companyCard(c); }).join("")
      : '<div class="empty"><div class="ico">⌕</div><b>Nothing matches</b><p>Try a different name, tier or city.</p><button class="btn ghost sm" id="resetf">Clear filters</button></div>';
    var rf = $("resetf");
    if (rf) rf.onclick = function () { FILTER = { tier: 0, city: "All" }; $("q").value = ""; renderCompanies(); };
  }

  /* ---------- vacancies view ---------- */
  var VFILTER = "all";
  function renderVacancies() {
    var jobs = allJobs();
    var checkedCount = CO.filter(function (c) { return J.companies[c.id] && J.companies[c.id].status === "ok"; }).length;
    var autoCount = CO.filter(function (c) { return c.auto; }).length;
    var last = J.updated ? new Date(J.updated) : null;

    var head;
    if (!jobsLoaded) head = "Loading the vacancy feed…";
    else if (!last) head = "No automatic check has run yet. " + autoCount + " companies have a reader; the other " + (CO.length - autoCount) + " can only be opened by hand.";
    else head = "Last automatic check " + relTime(last.getTime()) + " · " + checkedCount + " of " + CO.length + " companies read automatically.";
    $("vacmeta").innerHTML = '<p style="font-weight:650;font-size:.95rem">' + esc(head) + "</p>" +
      '<p class="muted small" style="margin-top:6px">' +
      (autoCount ? "The checker reads " + autoCount + " careers pages on a schedule, plus ICAI\'s own NIRC vacancy board. For the rest, open Careers from Companies and look yourself. This tab shows nothing for a company it could not read, which is not the same as no vacancy." : "No automatic readers are set up yet.") +
      "</p>" +
      '<div class="item-actions"><button class="btn sm ghost" id="addvac">+ Add a vacancy I found</button>' +
      '<button class="btn sm ghost" id="refreshfeed">Refresh</button></div>';

  var cAll = jobs.filter(function (j) { return !j.source; }).length;
    var cNcr = jobs.filter(function (j) { return !!j.ncr && !j.source; }).length;
    var cArt = jobs.filter(function (j) { return jobType(j) === "articleship" && !j.source; }).length;
    var cIt = jobs.filter(function (j) { return (jobType(j) === "it" || jobType(j) === "trainee") && !j.source; }).length;
    var cIcai = jobs.filter(function (j) { return !!j.source; }).length;
    var cMine = jobs.filter(function (j) { return j.src === "mine"; }).length;

    chipRow($("chips-vac"), [
      { value: "all", label: "All " + cAll },
      { value: "ncr", label: "Delhi NCR " + cNcr },
      { value: "articleship", label: "Articleship " + cArt },
      { value: "it", label: "Training " + cIt },
      { value: "icai", label: "ICAI " + cIcai },
      { value: "mine", label: "My list " + cMine }
    ], VFILTER, function (v) { VFILTER = v; renderVacancies(); });
    var rows = jobs.filter(function (j) {
      if (VFILTER === "mine") return j.src === "mine";
      if (VFILTER === "icai") return !!j.source;
      if (VFILTER === "ncr") return !!j.ncr && !j.source;
     if (VFILTER === "articleship") return jobType(j) === "articleship" && !j.source;
      if (VFILTER === "it") return (jobType(j) === "it" || jobType(j) === "trainee") && !j.source;
      return !j.source;
    });
    rows.sort(function (a, b) {
      if (VFILTER === "icai") return (Date.parse(b.posted) || 0) - (Date.parse(a.posted) || 0);
      if (!!b.deadline !== !!a.deadline) return a.deadline ? -1 : 1;
      if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
      return (b.found || 0) - (a.found || 0);
    });

    var icai = J.companies && J.companies["icai"];
    var icaiCount = jobs.filter(function (j) { return !!j.source; }).length;
    var icaiCard = "";
    if (icai && icaiCount && VFILTER !== "icai") {
      icaiCard = '<div class="panel"><p style="font-weight:650">ICAI NIRC article vacancy board</p>' +
        '<p class="muted small" style="margin-top:6px">' + icaiCount + ' notices, newest ' + esc(icai.newest || "unknown") +
        '. ICAI\'s Northern India Regional Council has not posted a new notice in over a year, so these are an archive, not live openings. Kept separate so they never look like today\'s vacancies.</p>' +
        '<div class="item-actions"><button class="btn sm ghost" data-vacfilter="icai">Show notices</button>' +
        '<a class="btn sm ghost" href="' + esc(icaiUrl()) + '" target="_blank" rel="noopener noreferrer">Open the board ↗</a></div></div>';
    }
    $("vlist").innerHTML = icaiCard + (rows.length
      ? rows.map(jobCard).join("")
      : '<div class="empty"><div class="ico">✦</div><b>' + (VFILTER === "mine" ? "No vacancies added by you yet" : VFILTER === "ncr" ? "Nothing in Delhi NCR right now" : "Nothing found in the last check") + "</b><p>" +
        (VFILTER === "mine"
          ? "When you spot a posting yourself, add it here so the deadline shows up on Today."
          : "That does not mean there are none. " + (CO.length - autoCount) + " of the " + CO.length + " companies cannot be read automatically, so open their careers pages.") +
        '</p><button class="btn sm ghost" data-goto="companies">Open Companies</button></div>');

    var sl = "";
    if (icai) {
      sl += '<div class="strow"><span class="nm">ICAI NIRC board</span><span class="muted small">' +
        (icaiCount || 0) + ' notices</span><span class="tag ok">auto</span></div>';
    }
    sl += CO.map(function (c) {
      var a = J.companies[c.id] || {};
      var ok = a.status === "ok";
      var tag = ok ? '<span class="tag ok">auto</span>' : '<span class="tag manual">by hand</span>';
      var detail = ok ? (a.found || 0) + " found" : (a.status === "unreadable" ? "could not read" : "open careers");
      return '<div class="strow"><span class="nm">' + esc(c.name) + '</span><span class="muted small">' + esc(detail) + "</span>" + tag + "</div>";
    }).join("");
    $("statuslist").innerHTML = sl;
    var sum = document.querySelector("#statusbox summary");
    if (sum) sum.textContent = "Check status of all " + CO.length + " companies";
  }

  /* ---------- sheet ---------- */
  function openSheet(title, html) {
    $("sheetTitle").textContent = title;
    $("sheetBody").innerHTML = html;
    $("sheetwrap").hidden = false;
    document.body.style.overflow = "hidden";
  }
  function closeSheet() {
    $("sheetwrap").hidden = true;
    document.body.style.overflow = "";
  }

  var STATUSES = [
    { v: "watching", l: "Watching" }, { v: "applied", l: "Applied" },
    { v: "interview", l: "Interview" }, { v: "offer", l: "Offer" },
    { v: "nothiring", l: "Not hiring" }
  ];

  function companySheet(id) {
    var c = BY_ID[id];
    var url = careersUrl(c);
    var st = S.status[id] || "";
    var chips = STATUSES.map(function (s) {
      return '<button class="chip" aria-pressed="' + (st === s.v) + '" data-st="' + s.v + '">' + s.l + "</button>";
    }).join("");
    var html =
      '<div class="meta">' + esc(c.city) + (c.salary ? " · " + esc(c.salary) : "") + "</div>" +
      '<div class="badges" style="margin-top:8px"><span class="badge ' + tierClass(c.tier) + '">' + TIER[c.tier] + "</span>" +
      '<span class="badge type">' + typeLabel(c) + "</span></div>" +
      (c.careersNote ? '<p class="item-note">' + esc(c.careersNote) + "</p>" : "") +
      (c.note ? '<p class="item-note">' + esc(c.note) + "</p>" : "") +
      '<p class="muted small" style="margin-top:10px">Last checked: ' + (lastCheck(c) ? relTime(lastCheck(c)) : "never") + "</p>" +
      '<div class="item-actions">' +
      (url ? '<a class="btn sm" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" data-open="' + id + '">Open careers ↗</a>' : "") +
      '<button class="btn sm ghost" data-check="' + id + '">Mark checked</button></div>' +
      '<p class="micro">Where you stand</p><div class="seg" id="stseg">' + chips + "</div>" +
      '<label class="field"><span>Careers link (paste one if it is wrong or missing)</span>' +
      '<input id="curl" type="url" inputmode="url" value="' + esc(url) + '" placeholder="https://"></label>' +
      '<label class="field"><span>Note</span>' +
      '<textarea id="cnote" class="ta" rows="3" placeholder="Recruiter name, referral, what they said…">' + esc(S.notes[id] || "") + "</textarea></label>" +
      '<button class="btn wide" id="csave">Save</button>';
    openSheet(c.name, html);

    $("stseg").onclick = function (e) {
      var b = e.target.closest(".chip");
      if (!b) return;
      S.status[id] = b.dataset.st;
      save();
      Array.prototype.forEach.call($("stseg").children, function (x) {
        x.setAttribute("aria-pressed", String(x.dataset.st === b.dataset.st));
      });
      render();
    };
    $("csave").onclick = function () {
      var u = $("curl").value.trim();
      var n = $("cnote").value.trim();
      if (u) S.careers[id] = u; else delete S.careers[id];
      if (n) S.notes[id] = n; else delete S.notes[id];
      save();
      render();
      closeSheet();
      toast("Saved");
    };
  }

  function vacancySheet() {
    var opts = CO.map(function (c) { return '<option value="' + esc(c.name) + '">' + esc(c.name) + "</option>"; }).join("");
    openSheet("Add a vacancy you found",
      '<p class="muted small">Anything you spot yourself: a LinkedIn post, a college notice, a company page.</p>' +
      '<label class="field"><span>Company</span><select id="vco">' + opts + '<option value="__other">Other (type below)</option></select></label>' +
      '<label class="field" id="vcootherwrap" hidden><span>Company name</span><input id="vcoother" placeholder="Company name"></label>' +
      '<label class="field"><span>Role</span><input id="vtitle" placeholder="e.g. Industrial trainee, Statutory audit"></label>' +
      '<label class="field"><span>Type</span><select id="vtype"><option value="it">Industrial training</option><option value="articleship">Articleship</option></select></label>' +
      '<label class="field"><span>Last date to apply (optional)</span><input id="vdeadline" type="date"></label>' +
      '<label class="field"><span>Link (optional)</span><input id="vurl" type="url" inputmode="url" placeholder="https://"></label>' +
      '<button class="btn wide" id="vsave">Save vacancy</button>');
    $("vco").onchange = function () { $("vcootherwrap").hidden = $("vco").value !== "__other"; };
    $("vsave").onclick = function () {
      var co = $("vco").value === "__other" ? $("vcoother").value.trim() : $("vco").value;
      var title = $("vtitle").value.trim();
      if (!co || !title) { toast("Add a company and a role"); return; }
      S.manual.push({
        id: "m" + Date.now(),
        company: co,
        title: title,
        type: $("vtype").value,
        deadline: $("vdeadline").value || "",
        url: $("vurl").value.trim(),
        location: (BY_ID[(CO.filter(function (c) { return c.name === co; })[0] || {}).id] || {}).city || "",
        found: Date.now()
      });
      save();
      render();
      closeSheet();
      toast("Vacancy saved");
    };
  }

  /* ---------- more view ---------- */
  function renderMore() {
    $("interval").value = String(S.interval);
    $("feed").value = S.feedUrl || "";
    $("sites").innerHTML = (DATA.sites || []).map(function (s) {
      return '<div class="strow"><span class="nm"><b>' + esc(s.name) + "</b><br><span class=\"muted small\">" + esc(s.desc) + "</span></span>" +
        '<a class="btn sm ghost" href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">Open ↗</a></div>';
    }).join("");
    $("ver").textContent = DATA.updated || "";
    if (S.feedUrl) {
      $("feedstatus").textContent = jobsLoaded && J.updated
        ? "Feed read. Last check " + relTime(new Date(J.updated).getTime()) + "."
        : "Feed saved. Nothing read from it yet.";
    }
  }

  /* ---------- render + tabs ---------- */
  function render() {
    renderToday();
    renderCompanies();
    renderVacancies();
    renderUpdates();
    renderMore();
  }

  var currentTab = "today";
  function tab(name) {
    if (["today", "companies", "vacancies", "updates", "more"].indexOf(name) < 0) name = "today";
    currentTab = name;
    ["today", "companies", "vacancies", "updates", "more"].forEach(function (v) {
      $("view-" + v).hidden = v !== name;
    });
    Array.prototype.forEach.call($("tabbar").children, function (b) {
      b.setAttribute("aria-selected", String(b.dataset.tab === name));
    });
    if (name === "vacancies") {
      S.seenJobs = Date.now();
      save();
    }
    if (name === "updates") {
      S.seenUpdates = Date.now();
      save();
    }
    try { history.replaceState(null, "", "#" + name); } catch (e) {}
    window.scrollTo(0, 0);
  }

  /* ---------- events ---------- */
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-tab],[data-goto],[data-check],[data-more],[data-open],[data-deljob],[data-addjob],[data-vacfilter]");
    if (!t) return;
    if (t.dataset.tab) { tab(t.dataset.tab); return; }
    if (t.dataset.goto) { tab(t.dataset.goto); return; }
    if (t.dataset.check) { markChecked(t.dataset.check); return; }
    if (t.dataset.more) { companySheet(t.dataset.more); return; }
    if (t.dataset.open) { S.checks[t.dataset.open] = Date.now(); save(); render(); return; }
    if (t.dataset.vacfilter) { VFILTER = t.dataset.vacfilter; renderVacancies(); return; }
    if (t.dataset.deljob) {
      S.manual = S.manual.filter(function (j) { return j.id !== t.dataset.deljob; });
      save(); render(); toast("Removed"); return;
    }
  });

  document.addEventListener("click", function (e) {
    if (e.target.id === "sheetClose" || e.target.id === "sheetwrap") closeSheet();
    if (e.target.id === "addvac" || e.target.dataset.addjob !== undefined) vacancySheet();
    if (e.target.id === "refreshfeed") loadJobs();
    if (e.target.id === "goCo") tab("companies");
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeSheet(); });

  $("q").addEventListener("input", renderCompanies);
  $("qclear").onclick = function () { $("q").value = ""; renderCompanies(); $("q").focus(); };
  $("sort").onchange = renderCompanies;
  $("interval").onchange = function () { S.interval = Number(this.value); save(); render(); toast("Re-check every " + S.interval + " days"); };
  $("feed").onchange = function () { S.feedUrl = this.value.trim(); save(); loadJobs(); };
  $("feedcheck").onclick = function () { S.feedUrl = $("feed").value.trim(); save(); loadJobs(); toast("Checking feed…"); };
  $("backup").onclick = function () {
    $("backuptext").hidden = false;
    $("backuptext").value = JSON.stringify(S);
    $("backuptext").select();
    toast("Backup text ready. Copy it somewhere safe.");
  };
  $("restore").onclick = function () {
    $("backuptext").hidden = false;
    $("backuptext").value = "";
    $("saverestore").hidden = false;
    $("backuptext").placeholder = "Paste your backup here, then tap Save this backup";
  };
  $("saverestore").onclick = function () {
    try {
      var p = JSON.parse($("backuptext").value);
      Object.keys(S).forEach(function (k) { if (p[k] !== undefined) S[k] = p[k]; });
      save(); render();
      $("saverestore").hidden = true;
      $("backuptext").hidden = true;
      toast("Backup restored");
    } catch (e) { toast("That text is not a Nerd backup"); }
  };

  /* install */
  var deferred = null;
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferred = e;
    $("install2").hidden = false;
    $("installHint").textContent = "Tap Install, then Nerd opens like an app from your home screen.";
  });
  $("install2").onclick = function () {
    if (!deferred) { toast("Use your browser menu: Add to Home screen"); return; }
    deferred.prompt();
    deferred.userChoice.then(function () { deferred = null; $("install2").hidden = true; });
  };
  window.addEventListener("appinstalled", function () { $("install2").hidden = true; });
  var standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (standalone) $("installHint").textContent = "Nerd is installed on this device.";
  else if (/iphone|ipad|ipod/i.test(navigator.userAgent))
    $("installHint").textContent = "On iPhone or iPad: open this page in Safari, tap Share, then Add to Home Screen.";

  function netdot() {
    var d = $("netdot");
    var on = navigator.onLine;
    d.classList.toggle("off", !on);
    d.title = on ? "Online" : "Offline: showing saved data";
  }
  window.addEventListener("online", netdot);
  window.addEventListener("offline", netdot);

  window.addEventListener("scroll", function () {
    var bar = $("appbar");
    if (bar) bar.classList.toggle("scrolled", window.scrollY > 4);
  }, { passive: true });

  /* ---------- start ---------- */
  load();
  netdot();
  render();
  tab((location.hash || "#today").slice(1));
  loadJobs();
  loadUpdates();
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }
})();
