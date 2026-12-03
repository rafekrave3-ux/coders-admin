/* Coders admin panel — vanilla JS SPA (no build step).
 *
 * Talks to the main Coders site ONLY through this site's own /api proxy
 * (server.js forwards to MAIN_API_BASE). Login is admin-only: after the
 * main site signs the user in, we require user.is_admin AND onboarded —
 * a non-admin (or a typo'd email that just created a fresh account) is
 * rejected here and never enters the panel. No public signup exists.
 */
(function () {
  "use strict";
  var A = window.CODERS_ASSETS || {};
  var state = {
    token: localStorage.getItem("coders_admin_token") || null,
    user: null,
    lang: localStorage.getItem("coders_admin_lang") || "ar",
    theme: localStorage.getItem("coders_admin_theme_v2") || "dark",
    view: "overview",
    usersQ: "", usersData: null,
    reportsFilter: "open", reportsData: null,
    verifFilter: "pending", verifData: null,
    postsData: null, overviewData: null,
    analyticsDays: 30, railAudit: null, railQ: ""
  };
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  // Roles: 'admin' (everything) or 'moderator' (content moderation only).
  // is_admin stays the source of truth for admins; role is the display
  // value and the moderator flag.
  function userRole(u) { return !u ? "user" : (u.is_admin ? "admin" : (u.role || "user")); }
  function isAdmin() { return userRole(state.user) === "admin"; }
  function canModerate() { return userRole(state.user) !== "user"; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function escAttr(s) { return esc(s); }
  // X-style sidebar icons (feather-style stroke icons, 24x24).
  var ICONS = {
    home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
    check: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>'
  };
  function icon(name) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || "") + '</svg>'; }
  function t(k) { var d = I18N[state.lang] || I18N.ar; return d[k] !== undefined ? d[k] : (I18N.ar[k] !== undefined ? I18N.ar[k] : k); }
  function applyPrefs() {
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
    document.body.classList.toggle("light", state.theme === "light");
    localStorage.setItem("coders_admin_lang", state.lang);
    localStorage.setItem("coders_admin_theme_v2", state.theme);
  }
  function toast(msg) {
    var old = $(".toast"); if (old) old.remove();
    var el = document.createElement("div"); el.className = "toast"; el.textContent = msg;
    document.body.appendChild(el); setTimeout(function () { el.remove(); }, 3200);
  }
  async function api(path, opts) {
    opts = opts || {};
    var headers = { "Content-Type": "application/json" };
    if (state.token) headers.Authorization = "Bearer " + state.token;
    var res = await fetch(path, { method: opts.method || "GET", headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    var data = null; try { data = await res.json(); } catch (e) {}
    if (!res.ok) { var err = new Error((data && data.error) || t("errorGeneric")); err.status = res.status; err.data = data; throw err; }
    return data;
  }
  function fmtTime(iso) {
    if (!iso) return "";
    try { return new Date(iso).toLocaleString(state.lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return String(iso); }
  }

  /* ---------- auth ---------- */
  function logout() {
    state.token = null; state.user = null;
    localStorage.removeItem("coders_admin_token");
    location.hash = "#/login"; render();
  }
  async function doLogin(name, email, password) {
    var d = await api("/api/auth/signin", { method: "POST", body: { name: name, email: email, password: password, provider: "email" } });
    var u = d.user;
    if (!u) throw new Error(t("errorGeneric"));
    if (!u.onboarded) {
      // A fresh account was just created by this sign-in (typo'd email) —
      // no admin account exists with that email.
      throw new Error(t("loginNoAccount"));
    }
    if (userRole(u) === "user") throw new Error(t("loginNoAdmin"));
    state.token = d.token; state.user = u;
    localStorage.setItem("coders_admin_token", d.token);
    location.hash = "#/overview";
  }
  async function bootSession() {
    if (!state.token) return false;
    try {
      var d = await api("/api/session");
      if (!d.user || userRole(d.user) === "user") { logout(); return false; }
      state.user = d.user;
      return true;
    } catch (e) { state.token = null; localStorage.removeItem("coders_admin_token"); return false; }
  }

  /* ---------- layout ---------- */
  function topbar(title) {
    return '<div class="topbar"><div class="tb-left"><img class="tb-logo" src="' + escAttr(A.mascot || "") + '" alt="Koby">' +
      '<div><h1>' + esc(title) + '</h1><div class="muted small">' + esc(t("appSub")) + '</div></div></div>' +
      '<div class="tb-actions">' +
      '<button class="btn-ghost" id="tb-theme">' + esc(state.theme === "dark" ? t("light") : t("dark")) + '</button>' +
      '<button class="btn-ghost" id="tb-lang">' + esc(state.lang === "ar" ? "English" : "العربية") + '</button>' +
      '<button class="btn-ghost" id="tb-logout">' + esc(t("logout")) + '</button>' +
      '</div></div>';
  }
  function layout(title, bodyHtml) {
    var items = [
      { v: "overview", label: t("overview"), ico: "home" },
      { v: "analytics", label: t("analytics"), adminOnly: true, ico: "chart" },
      { v: "users", label: t("users"), adminOnly: true, ico: "users" },
      { v: "reports", label: t("reports"), ico: "flag" },
      { v: "verifications", label: t("verifications"), adminOnly: true, ico: "check" },
      { v: "posts", label: t("posts"), ico: "file" },
      { v: "audit", label: t("auditLog"), adminOnly: true, ico: "clock" }
    ].filter(function (it) { return !it.adminOnly || isAdmin(); });
    var nav = items.map(function (it) {
      return '<button class="nav-item' + (state.view === it.v ? " active" : "") + '" data-nav="' + it.v + '"><span class="nav-ico">' + icon(it.ico) + '</span><span class="nav-label">' + esc(it.label) + "</span></button>";
    }).join("");
    $("#app").innerHTML =
      '<div class="app">' +
      '<aside class="sidebar">' +
      '<div class="logo-row"><img src="' + escAttr(A.mascot || "") + '" alt="Koby"><span class="mark">كودرز<b>&lt;/&gt;</b></span><span class="admin-tag">' + esc(t("appTitle")) + '</span></div>' +
      nav +
      '<div class="side-foot"><div class="bold">' + esc(state.user ? state.user.name : "") + '</div><div class="muted small">@' + esc(state.user ? state.user.handle : "") + '</div>' +
      '<a class="muted small" href="' + escAttr(t("mainSite")) + '" target="_blank" rel="noopener">' + esc(t("backToSite")) + " ↗</a></div>" +
      "</aside>" +
      '<main class="main">' + topbar(title) + '<div class="page">' + bodyHtml + "</div></main>" +
      '<aside class="rail" id="rail"></aside>' +
      "</div>";
    renderRail();
    $$("[data-nav]").forEach(function (b) { b.onclick = function () { location.hash = "#/" + b.getAttribute("data-nav"); }; });
    $("#tb-theme").onclick = function () { state.theme = state.theme === "dark" ? "light" : "dark"; render(); };
    $("#tb-lang").onclick = function () { state.lang = state.lang === "ar" ? "en" : "ar"; render(); };
    $("#tb-logout").onclick = logout;
  }
  /* ---------- right rail (X-style third column) ---------- */
  function renderRail() {
    var rail = $("#rail"); if (!rail) return;
    var auditHtml = "";
    if (isAdmin()) {
      auditHtml = '<div class="rail-card"><h2>' + esc(t("railAuditTitle")) + '</h2><div id="rail-audit"><div class="muted small">' + esc(t("loading")) + "</div></div></div>";
    }
    rail.innerHTML =
      '<div class="rail-search"><span class="rail-search-ico">' + icon("search") + '</span><input id="rail-q" type="text" placeholder="' + escAttr(t("railSearchPh")) + '" value="' + escAttr(state.railQ) + '"></div>' +
      auditHtml +
      '<div class="rail-card"><h2>' + esc(t("railLinksTitle")) + '</h2>' +
      '<div class="trend"><a href="' + escAttr(t("mainSite")) + '" target="_blank" rel="noopener">' + esc(t("backToSite")) + '</a></div>' +
      '<div class="trend"><a href="#/analytics">' + esc(t("analytics")) + '</a></div>' +
      (isAdmin() ? '<div class="trend"><a href="#/audit">' + esc(t("auditLog")) + "</a></div>" : "") +
      "</div>";
    var q = $("#rail-q");
    q.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { state.usersQ = q.value.trim(); state.railQ = q.value; location.hash = "#/users"; }
    });
    q.addEventListener("input", function () { state.railQ = q.value; });
    if (isAdmin()) {
      var box = $("#rail-audit");
      var paint = function () {
        if (state.railAudit === false) { var card = box.closest(".rail-card"); if (card) card.remove(); return; }
        if (!state.railAudit) return;
        box.innerHTML = (state.railAudit.map(function (e) {
          var lbl = AUDIT_LABELS[e.action] ? t(AUDIT_LABELS[e.action]) : e.action;
          return '<div class="trend"><div class="bold">' + esc(lbl) + '</div><div class="muted small">' + esc(e.admin ? e.admin.name : "—") + " • " + esc(fmtTime(e.created_at)) + "</div></div>";
        }).join("") || '<p class="muted small">' + esc(t("none")) + "</p>");
      };
      if (state.railAudit === null) {
        api("/api/admin/audit-log?limit=5").then(function (d) { state.railAudit = d.entries || []; paint(); }).catch(function () { state.railAudit = false; paint(); });
      } else { paint(); }
    }
  }
  function statCards(s, deltas) {
    function card(num, lbl, dl) { return '<div class="stat-card"><div class="num">' + esc(String(num == null ? 0 : num)) + (dl ? deltaHtml(dl[0], dl[1]) : "") + '</div><div class="lbl">' + esc(lbl) + "</div></div>"; }
    return '<div class="stat-grid">' +
      card(s.users, t("statUsers"), deltas && deltas.users) + card(s.posts, t("statPosts"), deltas && deltas.posts) + card(s.reactions, t("statReactions"), deltas && deltas.reactions) +
      card(s.pendingVerifications, t("statPendingVerif")) + card(s.openReports, t("statReports")) + "</div>";
  }
  function userRow(u) {
    var role = userRole(u);
    var badges = (role === "admin" ? ' <span class="badge badge-paid">' + esc(t("adminBadge")) + "</span>" : "") +
      (role === "moderator" ? ' <span class="badge badge-ai">' + esc(t("moderatorBadge")) + "</span>" : "") +
      (u.verified ? ' <span class="badge badge-ai">' + esc(t("verifiedBadge")) + "</span>" : "") +
      (u.suspended ? ' <span class="badge badge-danger">' + esc(t("suspendedBadge")) + "</span>" : "");
    var isSelf = state.user && u.id === state.user.id;
    var roleSel = isSelf ? "" :
      '<select data-role="' + u.id + '" data-cur="' + esc(role) + '" style="max-width:130px">' +
      [["user", t("roleUser")], ["moderator", t("roleModerator")], ["admin", t("roleAdmin")]].map(function (o) {
        return '<option value="' + o[0] + '"' + (role === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>";
      }).join("") + "</select> ";
    return "<tr><td><div class=\"bold\">" + esc(u.name) + "</div><div class=\"mini\">@" + esc(u.handle) + " • " + esc(u.email || "") + badges + "</div></td>" +
      "<td>" + (u.followers || 0) + " / " + (u.posts || 0) + "</td>" +
      '<td style="white-space:nowrap">' +
      roleSel +
      '<button class="btn-ghost" data-susp="' + u.id + '" data-cur="' + (u.suspended ? "1" : "0") + '">' + esc(u.suspended ? t("unsuspend") : t("suspend")) + "</button> " +
      '<button class="btn-ghost" data-ver="' + u.id + '" data-cur="' + (u.verified ? "1" : "0") + '">' + esc(u.verified ? t("unverify") : t("verify")) + "</button> " +
      (isSelf ? "" : '<button class="btn-ghost" data-resetpw="' + u.id + '">' + esc(t("resetPassword")) + "</button>") +
      "</td></tr>";
  }
  function bindUserRows(root) {
    $$("[data-susp]", root).forEach(function (b) {
      b.onclick = function () {
        var to = b.getAttribute("data-cur") !== "1";
        if (to && !window.confirm(t("confirmSuspend"))) return;
        if (!to && !window.confirm(t("confirmUnsuspend"))) return;
        api("/api/admin/users/" + b.getAttribute("data-susp") + "/suspend", { method: "POST", body: { suspended: to } }).then(render).catch(function (e) { toast(e.message); });
      };
    });
    $$("[data-ver]", root).forEach(function (b) {
      b.onclick = function () {
        api("/api/admin/users/" + b.getAttribute("data-ver") + "/verify", { method: "POST", body: { verified: b.getAttribute("data-cur") !== "1" } }).then(render).catch(function (e) { toast(e.message); });
      };
    });
    $$("[data-role]", root).forEach(function (sel) {
      sel.onchange = function () {
        var role = sel.value;
        var cur = sel.getAttribute("data-cur");
        if (role === cur) return;
        if (!window.confirm(t("confirmRoleChange"))) { sel.value = cur; return; }
        api("/api/admin/users/" + sel.getAttribute("data-role") + "/role", { method: "POST", body: { role: role } })
          .then(render).catch(function (e) { toast(e.message); sel.value = cur; });
      };
    });
    // Reset password: no email sender exists, so the admin sets a new
    // password here and tells the user out of band.
    $$("[data-resetpw]", root).forEach(function (b) {
      b.onclick = function () {
        var pw = window.prompt(t("resetPasswordPrompt"));
        if (pw === null) return; // cancelled
        if (pw.length < 8) { toast(t("resetPasswordShort")); return; }
        api("/api/admin/users/" + b.getAttribute("data-resetpw") + "/reset-password", { method: "POST", body: { password: pw } })
          .then(function () { toast(t("resetPasswordDone")); render(); })
          .catch(function (e) { toast(e.message); });
      };
    });
  }

  /* ---------- views ---------- */
  function renderLogin() {
    applyPrefs();
    $("#app").innerHTML =
      '<div class="login-wrap"><div class="login-card">' +
      '<img class="login-mascot" src="' + escAttr(A.mascot || "") + '" alt="Koby">' +
      "<h1>" + esc(t("appTitle")) + "</h1>" +
      '<p class="muted">' + esc(t("loginSub")) + "</p>" +
      '<form id="login-form">' +
      '<label>' + esc(t("name")) + '</label><input id="li-name" type="text" placeholder="' + escAttr(t("namePh")) + '" autocomplete="name">' +
      '<label>' + esc(t("email")) + '</label><input id="li-email" type="email" placeholder="' + escAttr(t("emailPh")) + '" autocomplete="email">' +
      '<label>' + esc(t("password")) + '</label><input id="li-pass" type="password" placeholder="' + escAttr(t("passwordPh")) + '" autocomplete="current-password">' +
      '<p class="err-msg" id="login-err" style="display:none"></p>' +
      '<button class="btn btn-accent" type="submit" style="width:100%;margin-top:16px">' + esc(t("loginBtn")) + "</button>" +
      "</form>" +
      '<div class="login-tools"><button class="btn-ghost" id="lg-lang">' + esc(state.lang === "ar" ? "English" : "العربية") + '</button>' +
      '<button class="btn-ghost" id="lg-theme">' + esc(state.theme === "dark" ? t("light") : t("dark")) + "</button></div>" +
      "</div></div>";
    $("#lg-lang").onclick = function () { state.lang = state.lang === "ar" ? "en" : "ar"; render(); };
    $("#lg-theme").onclick = function () { state.theme = state.theme === "dark" ? "light" : "dark"; render(); };
    $("#login-form").onsubmit = async function (e) {
      e.preventDefault();
      var err = $("#login-err"); err.style.display = "none";
      try {
        await doLogin($("#li-name").value.trim(), $("#li-email").value.trim(), $("#li-pass").value);
        render();
      } catch (ex) {
        err.textContent = ex.status === 401 ? t("loginWrongPw") : ex.message;
        err.style.display = "block";
      }
    };
    $("#li-email").focus();
  }
  async function renderOverview() {
    layout(t("overview"), '<div class="muted">' + esc(t("loading")) + "</div>");
    try {
      var ov = await api("/api/admin/overview");
      var reports = await api("/api/admin/reports?status=open");
      var verifs = isAdmin() ? await api("/api/admin/verifications?status=pending") : { requests: [] };
      var an = isAdmin() ? await api("/api/admin/analytics?days=7") : null;
      var s = ov.stats || {};
      var deltas = null, chart = "";
      if (an) {
        var sum = function (key) { return (an.days || []).reduce(function (a, d) { return a + (d[key] || 0); }, 0); };
        deltas = {
          users: [s.users || 0, (s.users || 0) - sum("users")],
          posts: [s.posts || 0, (s.posts || 0) - sum("posts")],
          reactions: [s.reactions || 0, (s.reactions || 0) - sum("reactions")]
        };
        chart = '<div class="admin-sec"><h2>' + esc(t("overviewChart")) + '</h2>' +
          '<div class="muted small" style="margin-bottom:8px"><span style="color:#1d9bf0">—</span> ' + esc(t("chartReactions")) + ' &nbsp; <span style="color:#ec4899">—</span> ' + esc(t("chartComments")) + '</div>' +
          lineChart(an.days, "reactions", "comments", t("chartReactions"), t("chartComments")) + "</div>";
      }
      layout(t("overview"),
        chart + statCards(s, deltas) +
        '<div class="admin-sec"><h2>' + esc(t("openReportsTitle")) + '</h2>' +
        ((reports.reports || []).slice(0, 5).map(function (r) {
          return '<div class="post"><div class="post-body"><div class="bold">' + esc(r.reporter ? r.reporter.name : "") + " → " + esc(r.reportedUser ? r.reportedUser.name : ("#" + (r.post_id || ""))) + '</div><div class="small">' + esc(r.reason || "") + "</div></div></div>";
        }).join("") || '<p class="muted">' + esc(t("none")) + "</p>") +
        ' <a href="#/reports">' + esc(t("viewAll")) + " →</a></div>" +
        (isAdmin() ?
          '<div class="admin-sec"><h2>' + esc(t("pendingVerifTitle")) + '</h2>' +
          ((verifs.requests || []).slice(0, 5).map(function (r) {
            return '<div class="post"><div class="post-body"><div class="bold">' + esc(r.user ? r.user.name : "") + ' <span class="muted">@' + esc(r.user ? r.user.handle : "") + "</span></div><div class=\"small\">" + esc(r.category || "") + " — " + esc(r.reason || "") + "</div></div></div>";
          }).join("") || '<p class="muted">' + esc(t("none")) + "</p>") +
          ' <a href="#/verifications">' + esc(t("viewAll")) + " →</a></div>" : ""));
    } catch (e) { layout(t("overview"), '<p class="err-msg">' + esc(e.message) + "</p>"); }
  }
  /* ---------- analytics: SVG charts, no external libs ---------- */
  function barChart(days, keyA, keyB, labelA, labelB) {
    var W = 640, H = 220, padL = 36, padB = 22, padT = 12;
    var max = 1;
    days.forEach(function (d) { max = Math.max(max, d[keyA] || 0, d[keyB] || 0); });
    var iw = W - padL - 8, ih = H - padT - padB;
    var bw = Math.min(14, iw / days.length / 2 - 2);
    var step = iw / days.length;
    var out = ['<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block" role="img">'];
    for (var g = 0; g <= 4; g++) {
      var gy = padT + ih - (ih * g / 4);
      var gv = Math.round(max * g / 4);
      out.push('<line x1="' + padL + '" y1="' + gy + '" x2="' + (W - 8) + '" y2="' + gy + '" style="stroke:var(--border)" stroke-width="1"/>');
      out.push('<text x="' + (padL - 6) + '" y="' + (gy + 4) + '" font-size="11" style="fill:var(--muted)" text-anchor="end">' + gv + '</text>');
    }
    days.forEach(function (d, i) {
      var x = padL + i * step + (step - bw * 2 - 3) / 2;
      var ha = (d[keyA] || 0) / max * ih, hb = (d[keyB] || 0) / max * ih;
      out.push('<rect x="' + x.toFixed(1) + '" y="' + (padT + ih - ha).toFixed(1) + '" width="' + bw + '" height="' + ha.toFixed(1) + '" rx="2" fill="#1d9bf0"><title>' + esc(d.date + ": " + labelA + " " + (d[keyA] || 0)) + '</title></rect>');
      out.push('<rect x="' + (x + bw + 3).toFixed(1) + '" y="' + (padT + ih - hb).toFixed(1) + '" width="' + bw + '" height="' + hb.toFixed(1) + '" rx="2" fill="#7c3aed"><title>' + esc(d.date + ": " + labelB + " " + (d[keyB] || 0)) + '</title></rect>');
      var labEvery = days.length > 60 ? 15 : days.length > 30 ? 10 : 5;
      if (i % labEvery === 0 || i === days.length - 1) {
        out.push('<text x="' + (padL + i * step + step / 2).toFixed(1) + '" y="' + (H - 6) + '" font-size="10" style="fill:var(--muted)" text-anchor="middle">' + esc(d.date.slice(5)) + '</text>');
      }
    });
    out.push('</svg>');
    return out.join("");
  }
  function lineChart(days, keyA, keyB, labelA, labelB) {
    var W = 640, H = 160, padL = 36, padB = 22, padT = 12;
    var max = 1;
    days.forEach(function (d) { max = Math.max(max, d[keyA] || 0, d[keyB] || 0); });
    var iw = W - padL - 8, ih = H - padT - padB;
    function pts(key) {
      return days.map(function (d, i) {
        var x = padL + iw * i / Math.max(1, days.length - 1);
        var y = padT + ih - (d[key] || 0) / max * ih;
        return x.toFixed(1) + "," + y.toFixed(1);
      }).join(" ");
    }
    var out = ['<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block" role="img">'];
    for (var g = 0; g <= 3; g++) {
      var gy = padT + ih - (ih * g / 3);
      out.push('<line x1="' + padL + '" y1="' + gy + '" x2="' + (W - 8) + '" y2="' + gy + '" style="stroke:var(--border)" stroke-width="1"/>');
      out.push('<text x="' + (padL - 6) + '" y="' + (gy + 4) + '" font-size="11" style="fill:var(--muted)" text-anchor="end">' + Math.round(max * g / 3) + '</text>');
    }
    out.push('<polyline points="' + pts(keyA) + '" fill="none" stroke="#1d9bf0" stroke-width="2"/>');
    out.push('<polyline points="' + pts(keyB) + '" fill="none" stroke="#ec4899" stroke-width="2"/>');
    out.push('</svg>');
    return out.join("");
  }
  // X-style % change vs the previous period (green up / red down).
  function deltaHtml(cur, prev) {
    if (prev === 0 || prev == null) {
      return cur > 0
        ? ' <span class="delta up">↑ ' + esc(t("isNew")) + '</span>'
        : ' <span class="delta flat">—</span>';
    }
    var pct = Math.round((cur - prev) / prev * 100);
    if (pct === 0) return ' <span class="delta flat">0%</span>';
    var cls = pct > 0 ? "up" : "down";
    return ' <span class="delta ' + cls + '">' + (pct > 0 ? "↑ " : "↓ ") + Math.abs(pct) + '%</span>';
  }
  async function renderAnalytics() {
    layout(t("analytics"), '<div class="muted">' + esc(t("loading")) + "</div>");
    try {
      var daysN = state.analyticsDays || 30;
      var d = await api("/api/admin/analytics?days=" + daysN);
      var days = d.days || [], tot = d.totals || {}, prev = d.previous || {};
      function sum(k) { var s = 0; days.forEach(function (x) { s += x[k] || 0; }); return s; }
      function card(val, lbl, p) {
        return '<div class="stat-card"><div class="num">' + esc(String(val)) + deltaHtml(val, p) + '</div><div class="lbl">' + esc(lbl) + "</div></div>";
      }
      var pills = [7, 30, 90].map(function (n) {
        return '<button class="pill' + (daysN === n ? " active" : "") + '" data-range="' + n + '">' + n + "D</button>";
      }).join("");
      layout(t("analytics"),
        '<div class="range-pills">' + pills + '<span class="muted small" style="align-self:center">' + esc(t("vsPrev")) + '</span></div>' +
        '<div class="stat-grid">' +
        card(sum("users"), t("statNewUsers"), prev.users) +
        card(sum("posts"), t("statNewPosts"), prev.posts) +
        card(sum("reactions"), t("statReactionsPeriod"), prev.reactions) +
        card(sum("comments"), t("statCommentsPeriod"), prev.comments) +
        '<div class="stat-card"><div class="num">' + esc(String(tot.users || 0)) + '</div><div class="lbl">' + esc(t("statUsers")) + "</div></div>" +
        '</div>' +
        '<div class="admin-sec"><h2>' + esc(t("chartDaily")) + '</h2>' +
        '<div class="muted small" style="margin-bottom:8px"><span style="color:#1d9bf0">■</span> ' + esc(t("chartUsers")) + ' &nbsp; <span style="color:#7c3aed">■</span> ' + esc(t("chartPosts")) + '</div>' +
        barChart(days, "users", "posts", t("chartUsers"), t("chartPosts")) + '</div>' +
        '<div class="admin-sec"><h2>' + esc(t("chartEngagement")) + '</h2>' +
        '<div class="muted small" style="margin-bottom:8px"><span style="color:#1d9bf0">—</span> ' + esc(t("chartReactions")) + ' &nbsp; <span style="color:#ec4899">—</span> ' + esc(t("chartComments")) + '</div>' +
        lineChart(days, "reactions", "comments", t("chartReactions"), t("chartComments")) + '</div>');
      $$("[data-range]").forEach(function (b) {
        b.onclick = function () { state.analyticsDays = Number(b.getAttribute("data-range")); renderAnalytics(); };
      });
    } catch (e) { layout(t("analytics"), '<p class="err-msg">' + esc(e.message) + "</p>"); }
  }
  /* ---------- audit log ---------- */
  var AUDIT_LABELS = {
    role_change: "auditRoleChange", suspend: "auditSuspend", unsuspend: "auditUnsuspend",
    verify: "auditVerify", unverify: "auditUnverify", password_reset: "auditPasswordReset",
    report_dismiss: "auditReportDismiss", report_delete_post: "auditReportDeletePost",
    verification_approve: "auditVerifApprove", verification_reject: "auditVerifReject",
    post_delete: "auditPostDelete"
  };
  async function renderAudit() {
    layout(t("auditLog"), '<div id="audit-list"><div class="muted">' + esc(t("loading")) + "</div></div>");
    var list = $("#audit-list");
    try {
      var d = await api("/api/admin/audit-log?limit=50");
      list.innerHTML = '<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>' + esc(t("auditTime")) + "</th><th>" + esc(t("auditAdmin")) + "</th><th>" + esc(t("auditAction")) + "</th><th>" + esc(t("auditTarget")) + "</th></tr></thead><tbody>" +
        ((d.entries || []).map(function (e) {
          var lbl = AUDIT_LABELS[e.action] ? t(AUDIT_LABELS[e.action]) : e.action;
          var target = (e.target_type || "") + (e.target_id != null ? " #" + e.target_id : "");
          return "<tr><td>" + esc(fmtTime(e.created_at)) + "</td><td>" + esc(e.admin ? e.admin.name : "—") + (e.admin ? ' <span class="muted small">@' + esc(e.admin.handle) + "</span>" : "") + "</td><td>" + esc(lbl) + "</td><td>" + esc(target) + "</td></tr>";
        }).join("") || "") + "</tbody></table></div>" +
        ((d.entries || []).length ? "" : '<p class="muted">' + esc(t("noResults")) + "</p>");
    } catch (e) { list.innerHTML = '<p class="err-msg">' + esc(e.message) + "</p>"; }
  }
  async function renderUsers() {
    layout(t("users"), '<div class="admin-sec"><input id="users-q" type="text" placeholder="' + escAttr(t("searchUsersPh")) + '" value="' + escAttr(state.usersQ) + '"><div id="users-list" style="margin-top:12px"><div class="muted">' + esc(t("loading")) + "</div></div></div>");
    var box = $("#users-q"), list = $("#users-list");
    var deb = null;
    async function load(q) {
      try {
        var d = await api("/api/admin/users?limit=50" + (q ? "&q=" + encodeURIComponent(q) : ""));
        list.innerHTML = '<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>' + esc(t("name")) + "</th><th>" + esc(t("followers")) + " / " + esc(t("posts")) + "</th><th></th></tr></thead><tbody>" +
          ((d.users || []).map(userRow).join("") || "") + "</tbody></table></div>" +
          ((d.users || []).length ? "" : '<p class="muted">' + esc(t("noResults")) + "</p>");
        bindUserRows(list);
      } catch (e) { list.innerHTML = '<p class="err-msg">' + esc(e.message) + "</p>"; }
    }
    box.addEventListener("input", function () { state.usersQ = box.value; clearTimeout(deb); deb = setTimeout(function () { load(box.value.trim()); }, 350); });
    load(state.usersQ.trim());
  }
  function reportCard(r) {
    var target = r.reportedUser ? esc(r.reportedUser.name) + ' <span class="muted">@' + esc(r.reportedUser.handle) + "</span>"
      : (r.post ? "#" + esc(String(r.post.id)) + " — " + esc((r.post.content || "").slice(0, 80)) : "#" + esc(String(r.post_id || "")));
    return '<div class="post"><div class="post-body"><div class="bold">' + esc(t("reporter")) + ": " + esc(r.reporter ? r.reporter.name : "") + " → " + target + '</div>' +
      '<div class="small">' + esc(t("reason")) + ": " + esc(r.reason || "") + " • " + esc(r.status || "") + " • " + esc(fmtTime(r.created_at)) + "</div>" +
      '<div style="margin-top:8px"><button class="btn-ghost" data-rres="' + r.id + ':dismiss">' + esc(t("dismiss")) + "</button> " +
      (r.post_id ? '<button class="btn btn-danger" data-rres="' + r.id + ':delete_post">' + esc(t("deletePostAction")) + "</button>" : "") + "</div></div></div>";
  }
  async function renderReports() {
    var sel = '<select id="rep-filter" style="max-width:220px">' +
      [["", t("statusAll")], ["open", t("statusOpen")], ["dismissed", t("statusDismissed")], ["resolved", t("statusResolved")]].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.reportsFilter === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>";
      }).join("") + "</select>";
    layout(t("reports"), '<div class="admin-sec"><label>' + esc(t("filterStatus")) + "</label>" + sel + '<div id="rep-list" style="margin-top:12px"><div class="muted">' + esc(t("loading")) + "</div></div></div>");
    var list = $("#rep-list");
    async function load() {
      try {
        var d = await api("/api/admin/reports" + (state.reportsFilter ? "?status=" + state.reportsFilter : ""));
        list.innerHTML = ((d.reports || []).map(reportCard).join("") || '<p class="muted">' + esc(t("noResults")) + "</p>");
        $$("[data-rres]", list).forEach(function (b) {
          b.onclick = function () {
            var parts = b.getAttribute("data-rres").split(":");
            api("/api/admin/reports/" + parts[0] + "/resolve", { method: "POST", body: { action: parts[1] } }).then(render).catch(function (e) { toast(e.message); });
          };
        });
      } catch (e) { list.innerHTML = '<p class="err-msg">' + esc(e.message) + "</p>"; }
    }
    $("#rep-filter").onchange = function (e) { state.reportsFilter = e.target.value; load(); };
    load();
  }
  async function renderVerifications() {
    var sel = '<select id="ver-filter" style="max-width:220px">' +
      [["pending", t("statusPending")], ["approved", t("statusApproved")], ["rejected", t("statusRejected")], ["", t("statusAll")]].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.verifFilter === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>";
      }).join("") + "</select>";
    layout(t("verifications"), '<div class="admin-sec"><label>' + esc(t("filterStatus")) + "</label>" + sel + '<div id="ver-list" style="margin-top:12px"><div class="muted">' + esc(t("loading")) + "</div></div></div>");
    var list = $("#ver-list");
    async function load() {
      try {
        var d = await api("/api/admin/verifications" + (state.verifFilter ? "?status=" + state.verifFilter : ""));
        list.innerHTML = ((d.requests || []).map(function (r) {
          return '<div class="post"><div class="post-body"><div class="bold">' + esc(r.user ? r.user.name : "") + ' <span class="muted">@' + esc(r.user ? r.user.handle : "") + "</span></div>" +
            '<div class="small">' + esc(r.category || "") + " — " + esc(r.reason || "") + " • " + esc(r.status || "") + "</div>" +
            (r.status === "pending" ? '<div style="margin-top:8px"><button class="btn-accent" data-vdec="' + r.id + ':approve">' + esc(t("approve")) + '</button> <button class="btn-ghost" data-vdec="' + r.id + ':reject">' + esc(t("reject")) + "</button></div>" : "") +
            "</div></div>";
        }).join("") || '<p class="muted">' + esc(t("noResults")) + "</p>");
        $$("[data-vdec]", list).forEach(function (b) {
          b.onclick = function () {
            var parts = b.getAttribute("data-vdec").split(":");
            api("/api/admin/verifications/" + parts[0] + "/decide", { method: "POST", body: { decision: parts[1] } }).then(render).catch(function (e) { toast(e.message); });
          };
        });
      } catch (e) { list.innerHTML = '<p class="err-msg">' + esc(e.message) + "</p>"; }
    }
    $("#ver-filter").onchange = function (e) { state.verifFilter = e.target.value; load(); };
    load();
  }
  async function renderPosts() {
    layout(t("posts"), '<div id="posts-list"><div class="muted">' + esc(t("loading")) + "</div></div>");
    var list = $("#posts-list");
    try {
      var d = await api("/api/admin/posts?limit=50");
      list.innerHTML = ((d.posts || []).map(function (p) {
        var a = p.author || {};
        return '<div class="post"><div class="post-body"><div class="bold">' + esc(a.name || "") + ' <span class="muted">@' + esc(a.handle || "") + " • " + esc(p.type || "") + " • " + esc(fmtTime(p.created_at)) + "</span></div>" +
          '<div class="post-text">' + esc((p.content || p.code || "").slice(0, 200)) + "</div>" +
          '<div style="margin-top:8px"><button class="btn btn-danger" data-delpost="' + p.id + '">' + esc(t("deletePost")) + "</button></div></div></div>";
      }).join("") || '<p class="muted">' + esc(t("noResults")) + "</p>");
      $$("[data-delpost]", list).forEach(function (b) {
        b.onclick = function () {
          if (!window.confirm(t("confirmDeletePost"))) return;
          api("/api/posts/" + b.getAttribute("data-delpost"), { method: "DELETE" }).then(render).catch(function (e) { toast(e.message); });
        };
      });
    } catch (e) { list.innerHTML = '<p class="err-msg">' + esc(e.message) + "</p>"; }
  }

  /* ---------- router ---------- */
  function route() {
    var h = (location.hash || "#/overview").replace(/^#\/?/, "");
    var view = h.split("/")[0] || "overview";
    if (["overview", "analytics", "users", "reports", "verifications", "posts", "audit", "login"].indexOf(view) < 0) view = "overview";
    state.view = view;
  }
  async function render() {
    applyPrefs();
    route();
    if (state.view === "login" || !state.token) { renderLogin(); return; }
    var ok = await bootSession();
    if (!ok) { renderLogin(); return; }
    // Moderators only get overview / reports / posts — anything else
    // bounces back to the overview (the server 403s those calls too).
    if (!isAdmin() && ["users", "verifications", "analytics", "audit"].indexOf(state.view) >= 0) {
      location.hash = "#/overview"; state.view = "overview";
    }
    if (state.view === "overview") renderOverview();
    else if (state.view === "analytics") renderAnalytics();
    else if (state.view === "users") renderUsers();
    else if (state.view === "reports") renderReports();
    else if (state.view === "verifications") renderVerifications();
    else if (state.view === "posts") renderPosts();
    else if (state.view === "audit") renderAudit();
    else renderOverview();
  }
  window.addEventListener("hashchange", render);
  document.addEventListener("DOMContentLoaded", render);
  if (document.readyState !== "loading") render();
})();
