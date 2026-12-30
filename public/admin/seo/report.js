// SEO report page (/admin/seo/). Plain JS: same-origin files and api.github.com only,
// matching the /admin/* CSP in public/_headers. All text goes in with textContent.
(function () {
  "use strict";
  var REPO = "lidradmin/lidr-blog";
  var BUILDING_MS = 10 * 60 * 1000;
  // While a change is being published, look again every minute (GitHub allows 60 checks an hour without signing in).
  var RECHECK_MS = 60 * 1000;
  var MAX_RECHECKS = 15;
  var rechecks = 0;
  var timer = null;

  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text) e.textContent = text;
    return e;
  }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
  function ago(iso) {
    var s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (isNaN(s)) return "";
    if (s < 60) return "just now";
    var m = Math.round(s / 60);
    if (m < 60) return plural(m, "minute") + " ago";
    var h = Math.round(m / 60);
    if (h < 24) return plural(h, "hour") + " ago";
    var d = Math.round(h / 24);
    return d === 1 ? "yesterday" : plural(d, "day") + " ago";
  }
  function setCount(id, n) { $(id + "-count").textContent = "(" + n + ")"; }

  var rowId = 0;
  function rows(id, list, empty, action) {
    var ul = $(id);
    setCount(id, list.length);
    if (!list.length) { ul.appendChild(el("li", { class: "empty" }, empty)); return; }
    list.forEach(function (r) {
      var li = el("li");
      var msgId = "row-" + ++rowId;
      li.appendChild(el("span", { class: "msg", id: msgId }, r.message));
      if (r.fix) li.appendChild(el("a", { class: "btn", href: r.fix, "aria-describedby": msgId }, action || "Fix"));
      ul.appendChild(li);
    });
  }
  function setting(label, value) {
    var row = el("div");
    row.appendChild(el("dt", null, label));
    row.appendChild(el("dd", null, value));
    $("site").appendChild(row);
  }
  function getJson(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) { var e = new Error(url + " " + r.status); e.response = r; throw e; }
      return r.json();
    });
  }

  // ---- The report (built with the site, so it describes what's live now).
  // During a Cloudflare rollout /build.json and report.json can come from different builds,
  // so remember which content version the report describes and fetch it again until they agree.
  var SYNC_MS = 15 * 1000;
  var MAX_SYNCS = 4;
  var syncs = 0;
  var syncTimer = null;
  var reportCommit; // undefined until loaded; null when the report doesn't say
  var builtCommit; // from /build.json, set by check()
  var generatedText = "";
  var LIST_IDS = ["must", "should", "hidden", "info", "redirects", "site"];

  function setGenerated(note) {
    var text = generatedText || "How lidr.io looks to Google, and what to fix.";
    $("generated").textContent = note ? text + " " + note : text;
  }
  function renderReport(rep) {
    LIST_IDS.forEach(function (id) { $(id).textContent = ""; });
    reportCommit = rep.contentCommit || null;
    if (rep.generatedAt) generatedText = "How lidr.io looks to Google, and what to fix. This report was made when the site was last published, " + ago(rep.generatedAt) + ".";
    setGenerated("");
    rows("must", rep.mustFix, "Nothing to fix.");
    rows("should", rep.shouldFix, "Nothing to improve.");
    rows("hidden", rep.hidden, "Nothing is hidden from Google.", "Change");
    rows("info", rep.info, "Nothing to add.", "Open");
    var ul = $("redirects");
    setCount("redirects", rep.redirects.length);
    if (!rep.redirects.length) ul.appendChild(el("li", { class: "empty" }, "No redirects."));
    rep.redirects.forEach(function (r) {
      var li = el("li");
      var msg = el("span", { class: "msg redirect" });
      msg.appendChild(el("code", null, r.from));
      msg.appendChild(el("span", { class: "arrow", "aria-hidden": "true" }, " → "));
      msg.appendChild(el("span", { class: "sr-only" }, " goes to "));
      msg.appendChild(el("code", null, r.to));
      li.appendChild(msg);
      li.appendChild(el("a", { class: "btn", href: r.from, target: "_blank", rel: "noopener", "aria-label": "Test " + r.from + " (opens in a new tab)" }, "Test"));
      ul.appendChild(li);
    });
    setting("AI assistants", rep.aiCrawlers === "block" ? "Blocked" : "Allowed");
    setting("Google Search Console code", rep.verification.google ? "Set" : "Not set");
    setting("Bing code", rep.verification.bing ? "Set" : "Not set");
  }
  var reportReady = getJson("/admin/seo/report.json").then(renderReport, function () {
    $("must").appendChild(el("li", { class: "error" }, "The report couldn't be loaded. Try again in a minute."));
  });

  // Called by check() once /build.json is known. If the report is from another build, wait and
  // fetch report.json (and /build.json) again, up to MAX_SYNCS times.
  function syncReport() {
    reportReady.then(function () {
      if (syncTimer) return; // a re-fetch is already on its way
      if (!builtCommit || !reportCommit || builtCommit === reportCommit) { syncs = 0; setGenerated(""); return; }
      if (syncs >= MAX_SYNCS) { setGenerated("This report may be a few minutes behind. Reload the page in a minute."); return; }
      setGenerated("The site has just been updated; refreshing this report…");
      syncTimer = setTimeout(function () {
        syncs++;
        Promise.all([getJson("/admin/seo/report.json"), getJson("/build.json")]).then(function (both) {
          syncTimer = null;
          renderReport(both[0]);
          // If the live build itself moved on, the status needs checking again too (check() calls back here).
          if ((both[1].contentCommit || null) !== builtCommit) check();
          else syncReport();
        }, function () { syncTimer = null; syncReport(); });
      }, SYNC_MS);
    });
  }

  // ---- Is the latest saved change live? Compare the content version the live site was
  // built from (/build.json) with the newest change in the content repo.
  function show(state, text) {
    $("status").textContent = text;
    $("status-card").className = "card status " + state;
    $("recheck").hidden = state === "checking";
  }
  function rateLimitText(err) {
    var r = err && err.response;
    if (!r || (r.status !== 403 && r.status !== 429)) return "";
    if (r.headers.get("x-ratelimit-remaining") !== "0") return "";
    var reset = Number(r.headers.get("x-ratelimit-reset")) * 1000;
    var mins = Math.max(1, Math.ceil((reset - Date.now()) / 60000));
    return isNaN(mins) ? " GitHub has had too many checks from your network." : " GitHub has had too many checks from your network; try again in " + plural(mins, "minute") + ".";
  }
  // Paths in lidr-blog that rebuild the site (keep in step with its .github/workflows/publish.yml).
  var SITE_PATHS = /^(posts\/|images\/|seo\/|tags\.yml$|authors\.yml$)/;
  // true / false: whether commits after `base` on main touch the site's files. null: unknown
  // (compare failed, e.g. history rewritten or rate-limited, or GitHub cut the file list short).
  function siteChanged(base) {
    return getJson("https://api.github.com/repos/" + REPO + "/compare/" + encodeURIComponent(base) + "...main").then(function (cmp) {
      var files = (cmp && cmp.files) || [];
      if (cmp.status !== "ahead" || files.length >= 300) return null;
      return files.some(function (f) { return SITE_PATHS.test(String(f.filename)); });
    }, function () { return null; });
  }
  // Curly quotes round the commit's first line, unless it already has quotes (Decap writes Update Redirect "x").
  function quoted(message) {
    var line = String(message).split("\n")[0];
    return /["\u201c\u201d]/.test(line) ? line : "\u201c" + line + "\u201d";
  }
  // After a save, GitHub's unauthenticated API can return the previous commit for up to a minute,
  // so a just-made change that shows as Live gets exactly one more look (reset by Check again).
  var FRESH_MS = 3 * 60 * 1000;
  var liveRechecked = false;
  function check() {
    clearTimeout(timer);
    show("checking", "Checking…");
    getJson("/build.json").then(function (built) {
      builtCommit = built.contentCommit || null;
      syncReport();
      if (!built.contentCommit) {
        show("unknown", "Live status unknown: the live site doesn't say which version of the content it was built from. If a change isn't showing after 10 minutes, tell a developer.");
        return;
      }
      return getJson("https://api.github.com/repos/" + REPO + "/commits/main").then(function (latest) {
        var date = latest.commit.committer.date;
        var msg = quoted(latest.commit.message);
        if (built.contentCommit === latest.sha) {
          show("live", "Live: the latest change, " + msg + " (saved " + ago(date) + "), is on lidr.io.");
          if (!liveRechecked && Date.now() - new Date(date).getTime() < FRESH_MS && rechecks++ < MAX_RECHECKS) {
            liveRechecked = true;
            timer = setTimeout(check, RECHECK_MS);
          }
          return;
        }
        // Newer commits exist. Only some files rebuild the site (lidr-blog's publish.yml paths);
        // if none of the newer commits touched them, the live site is already up to date.
        // At most one more GitHub call; if it fails, judge by the newest commit's time.
        return siteChanged(built.contentCommit).then(function (changed) {
          if (changed === false) {
            show("live", "Live: The site is up to date. Recent changes didn't affect the site.");
          } else if (Date.now() - new Date(date).getTime() < BUILDING_MS) {
            show("building", "Publishing: " + msg + " (saved " + ago(date) + ") is on its way. This page checks again every minute.");
            if (rechecks++ < MAX_RECHECKS) timer = setTimeout(check, RECHECK_MS);
          } else {
            show("stuck", "Not live yet: " + msg + " was saved " + ago(date) + " but isn't on lidr.io. Tell a developer.");
          }
        });
      });
    }).catch(function (err) {
      show("error", "Live status couldn't be checked right now." + (rateLimitText(err) || " Try again in a few minutes."));
    });
  }
  $("recheck").addEventListener("click", function () { rechecks = 0; liveRechecked = false; check(); });
  check();
})();
