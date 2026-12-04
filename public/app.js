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
    compFilter: "pending", compData: null,
    postsData: null, overviewData: null,
    adminNotifs: null, adminNotifsOpen: false,
    analyticsDays: 7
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

  /* ---------- layout: X Analytics style (top header + tabs + wide content) ---------- */
  function layout(title, bodyHtml) {
    document.title = title + " — " + t("appTitle");
    var items = [
      { v: "overview", label: t("overview") },
      { v: "analytics", label: t("analytics"), adminOnly: true },
      { v: "users", label: t("users"), adminOnly: true },
      { v: "reports", label: t("reports") },
      { v: "verifications", label: t("verifications"), adminOnly: true },
      { v: "companies", label: t("companies"), adminOnly: true },
      { v: "announcements", label: t("announcements"), adminOnly: true },
      { v: "posts", label: t("posts") },
      { v: "audit", label: t("auditLog"), adminOnly: true }
    ].filter(function (it) { return !it.adminOnly || isAdmin(); });
    var tabs = items.map(function (it) {
      return '<button class="tab' + (state.view === it.v ? " active" : "") + '" data-nav="' + it.v + '">' + esc(it.label) + "</button>";
    }).join("");
    var avatar = (state.user && state.user.avatar_url) || A.mascot || "";
    $("#app").innerHTML =
      '<header class="x-header">' +
      '<img class="x-logo" src="' + escAttr(A.mascot || "") + '" alt="Koby"><span class="x-title">كودرز<b>&lt;/&gt;</b></span><span class="admin-tag">' + esc(t("appTitle")) + '</span>' +
      '<span class="x-spacer"></span>' +
      '<span class="admin-bell-wrap"><button class="btn-ghost admin-bell" id="tb-bell" title="' + escAttr(t("adminNotifBell")) + '">' + BELL_SVG + '<span class="admin-bell-badge hidden" id="tb-bell-badge"></span></button>' +
      '<div class="admin-bell-drop hidden" id="tb-bell-drop"></div></span>' +
      '<span class="x-account"><img src="' + escAttr(avatar) + '" alt=""><span class="who"><span class="bold">' + esc(state.user ? state.user.name : "") + '</span><br><span class="muted small">@' + esc(state.user ? state.user.handle : "") + "</span></span></span>" +
      '<button class="btn-ghost" id="tb-theme">' + esc(state.theme === "dark" ? t("light") : t("dark")) + '</button>' +
      '<button class="btn-ghost" id="tb-lang">' + esc(state.lang === "ar" ? "English" : "العربية") + '</button>' +
      '<button class="btn-ghost" id="tb-logout">' + esc(t("logout")) + '</button>' +
      "</header>" +
      '<nav class="tabs x-tabs">' + tabs + "</nav>" +
      '<main class="x-main"><div class="page">' + bodyHtml + "</div></main>";
    $$("[data-nav]").forEach(function (b) { b.onclick = function () { location.hash = "#/" + b.getAttribute("data-nav"); }; });
    $("#tb-theme").onclick = function () { state.theme = state.theme === "dark" ? "light" : "dark"; render(); };
    $("#tb-lang").onclick = function () { state.lang = state.lang === "ar" ? "en" : "ar"; render(); };
    $("#tb-logout").onclick = logout;
    var bell = $("#tb-bell");
    if (bell) bell.onclick = function (e) { e.stopPropagation(); toggleAdminBell(); };
    if (!window._adminBellDoc) {
      window._adminBellDoc = true;
      document.addEventListener("click", function (e) {
        var drop = $("#tb-bell-drop");
        if (drop && !drop.classList.contains("hidden") && !(e.target && e.target.closest && e.target.closest(".admin-bell-wrap"))) drop.classList.add("hidden");
      });
    }
    refreshAdminBell();
  }
  var BELL_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" style="width:20px;height:20px;vertical-align:-4px"><path d="M12 22a2.5 2.5 0 002.5-2.5h-5A2.5 2.5 0 0012 22zm7-5v-6a7 7 0 00-5-6.7V4a2 2 0 10-4 0v.3A7 7 0 005 11v6l-2 2v1h18v-1l-2-2z"/></svg>';
  // Admin bell: unread admin notifications (reports for moderators too,
  // verifications/companies for admins only — the server filters by role).
  var ADMIN_NOTIF_TABS = { admin_report: "reports", admin_verification: "verifications", admin_company_verification: "companies" };
  function adminNotifLabel(n) {
    var key = { admin_report: "adminNotifReport", admin_verification: "adminNotifVerification", admin_company_verification: "adminNotifCompanyVerification" }[n.type];
    return key ? t(key) : n.type;
  }
  function refreshAdminBell() {
    api("/api/admin/notifications?limit=20").then(function (d) {
      state.adminNotifs = d.notifications || [];
      var badge = $("#tb-bell-badge");
      if (badge) {
        badge.textContent = d.unreadCount > 99 ? "99+" : String(d.unreadCount || 0);
        badge.classList.toggle("hidden", !(d.unreadCount > 0));
      }
      if (state.adminNotifsOpen) renderAdminBellDrop();
    }).catch(function () {});
  }
  function renderAdminBellDrop() {
    var drop = $("#tb-bell-drop");
    if (!drop) return;
    var rows = state.adminNotifs || [];
    drop.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-bottom:1px solid var(--border)"><b>' + esc(t("adminNotifBell")) + '</b><button class="btn-ghost" id="tb-bell-readall">' + esc(t("adminNotifMarkAll")) + "</button></div>" +
      (rows.length ? rows.map(function (n) {
        return '<div class="admin-notif-row' + (n.is_read ? "" : " unread") + '" data-anotif="' + n.id + '" data-anotif-tab="' + (ADMIN_NOTIF_TABS[n.type] || "overview") + '">' +
          '<div><b>' + esc(n.actor ? n.actor.name : "") + "</b> " + esc(adminNotifLabel(n)) + '</div><div class="muted small">' + esc(fmtTime(n.created_at)) + "</div></div>";
      }).join("") : '<p class="muted" style="padding:12px">' + esc(t("adminNotifEmpty")) + "</p>");
    var ra = $("#tb-bell-readall");
    if (ra) ra.onclick = function () { api("/api/admin/notifications/read", { method: "POST", body: {} }).then(function () { state.adminNotifsOpen = false; refreshAdminBell(); render(); }).catch(function (e) { toast(e.message); }); };
    $$("[data-anotif]", drop).forEach(function (row) {
      row.onclick = function () {
        var id = row.getAttribute("data-anotif"), tab = row.getAttribute("data-anotif-tab");
        state.adminNotifsOpen = false;
        api("/api/admin/notifications/read", { method: "POST", body: { id: Number(id) } }).catch(function () {});
        location.hash = "#/" + tab; render();
      };
    });
  }
  function toggleAdminBell() {
    var drop = $("#tb-bell-drop");
    if (!drop) return;
    state.adminNotifsOpen = !state.adminNotifsOpen;
    drop.classList.toggle("hidden", !state.adminNotifsOpen);
    if (state.adminNotifsOpen) { renderAdminBellDrop(); refreshAdminBell(); }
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
      var daysN = state.analyticsDays || 7;
      var d = await api("/api/admin/analytics?days=" + daysN);
      var days = d.days || [], tot = d.totals || {}, prev = d.previous || {};
      function sum(k) { var s = 0; days.forEach(function (x) { s += x[k] || 0; }); return s; }
      function card(val, lbl, p) {
        return '<div class="stat-card"><div class="num">' + esc(String(val)) + deltaHtml(val, p) + '</div><div class="lbl">' + esc(lbl) + "</div></div>";
      }
      var RANGES = [[7, "7D"], [14, "2W"], [28, "4W"], [90, "3M"], [365, "1Y"]];
      var pills = RANGES.map(function (r) {
        return '<button class="pill' + (daysN === r[0] ? " active" : "") + '" data-range="' + r[0] + '">' + r[1] + "</button>";
      }).join("");
      layout(t("analytics"),
        '<div class="range-pills">' + pills + '<span class="muted small" style="align-self:center">' + esc(t("vsPrev")) + '</span></div>' +
        '<div class="admin-sec"><h2>' + esc(t("chartEngagement")) + '</h2>' +
        '<div class="muted small" style="margin-bottom:8px"><span style="color:#1d9bf0">—</span> ' + esc(t("chartReactions")) + ' &nbsp; <span style="color:#ec4899">—</span> ' + esc(t("chartComments")) + '</div>' +
        lineChart(days, "reactions", "comments", t("chartReactions"), t("chartComments")) + '</div>' +
        '<div class="stat-grid">' +
        card(sum("users"), t("statNewUsers"), prev.users) +
        card(sum("posts"), t("statNewPosts"), prev.posts) +
        card(sum("reactions"), t("statReactionsPeriod"), prev.reactions) +
        card(sum("comments"), t("statCommentsPeriod"), prev.comments) +
        '<div class="stat-card"><div class="num">' + esc(String(tot.users || 0)) + '</div><div class="lbl">' + esc(t("statUsers")) + "</div></div>" +
        '</div>' +
        '<div class="admin-sec"><h2>' + esc(t("chartDaily")) + '</h2>' +
        '<div class="muted small" style="margin-bottom:8px"><span style="color:#1d9bf0">■</span> ' + esc(t("chartUsers")) + ' &nbsp; <span style="color:#7c3aed">■</span> ' + esc(t("chartPosts")) + '</div>' +
        barChart(days, "users", "posts", t("chartUsers"), t("chartPosts")) + '</div>');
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
    company_verify: "auditCompanyVerify", company_verification_reject: "auditCompanyVerifReject",
    post_delete: "auditPostDelete",
    announcement_create: "auditAnnouncementCreate", announcement_delete: "auditAnnouncementDelete"
  };
  /* Gold badge for verified companies (same X-organizations check as the
     main site, gold instead of the blue user badge). */
  function goldBadgeHtml() {
    return '<svg class="g-badge" viewBox="0 0 24 24" style="width:16px;height:16px;vertical-align:-3px"><path fill="currentColor" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.2 2.9.81 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34zm-11.71 4.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-4.8 1.41 1.42-6.14 6.28z"/></svg>';
  }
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
    // The reported account: the reported user, or the author of the
    // reported post. The card used to show only the reporter, so an admin
    // could not tell whose account a report was about.
    var reported = r.reportedUser || r.postAuthor || null;
    var target = r.post ? "#" + esc(String(r.post.id)) + " — " + esc((r.post.content || "").slice(0, 80)) : "#" + esc(String(r.post_id || ""));
    return '<div class="post"><div class="post-body"><div class="bold">' + esc(t("reporter")) + ": " + esc(r.reporter ? r.reporter.name : "") + ' <span class="muted">@' + esc(r.reporter ? r.reporter.handle : "") + "</span></div>" +
      (reported ? '<div class="bold">' + esc(t("reportedUser")) + ': <a href="https://codersapp.site/#/profile/' + escAttr(reported.handle) + '" target="_blank" rel="noopener">' + esc(reported.name) + ' <span class="muted">@' + esc(reported.handle) + "</span></a></div>" : "") +
      (r.post ? '<div class="small">' + esc(t("reportedPost")) + ": " + target + "</div>" : "") +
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
            var card = b.closest(".post");
            api("/api/admin/reports/" + parts[0] + "/resolve", { method: "POST", body: { action: parts[1] } }).then(function () {
              // Take the card out of the list right away: it used to stay
              // visible after dismiss (the list re-rendered under the
              // "all" filter with its new "dismissed" status), so it
              // looked like dismiss did nothing.
              if (card) card.remove();
              if (!list.querySelector(".post")) list.innerHTML = '<p class="muted">' + esc(t("noResults")) + "</p>";
              toast(t(parts[1] === "delete_post" ? "reportPostDeleted" : "reportDismissed"));
              refreshAdminBell();
            }).catch(function (e) { toast(e.message); });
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
  async function renderCompanies() {
    var sel = '<select id="comp-filter" style="max-width:220px">' +
      [["pending", t("statusPending")], ["", t("statusAll")]].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.compFilter === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>";
      }).join("") + "</select>";
    layout(t("companies"), '<div class="admin-sec"><label>' + esc(t("filterStatus")) + "</label>" + sel + '<div id="comp-list" style="margin-top:12px"><div class="muted">' + esc(t("loading")) + "</div></div></div>");
    var list = $("#comp-list");
    async function load() {
      try {
        var d = await api("/api/admin/companies" + (state.compFilter ? "?status=" + state.compFilter : ""));
        list.innerHTML = ((d.companies || []).map(function (c) {
          return '<div class="post"><div class="post-body"><div class="bold">' + esc(c.name) + " " + (c.verified ? goldBadgeHtml() : "") + ' <span class="muted">@' + esc(c.handle) + "</span></div>" +
            '<div class="small">' + esc(c.bio || "") + (c.industry ? " • " + esc(c.industry) : "") + " • " + esc(t("companyOwner")) + ": " + esc(c.owner ? c.owner.name : "") + " • " + esc(c.verification_requested ? t("statusPending") : (c.verified ? t("companyVerified") : t("statusAll"))) + "</div>" +
            (c.verification_requested ? '<div style="margin-top:8px"><button class="btn-accent" data-cver="' + c.id + ':verify">' + esc(t("approve")) + '</button> <button class="btn-ghost" data-cver="' + c.id + ':reject">' + esc(t("reject")) + "</button></div>" : "") +
            "</div></div>";
        }).join("") || '<p class="muted">' + esc(t("noResults")) + "</p>");
        $$("[data-cver]", list).forEach(function (b) {
          b.onclick = function () {
            var parts = b.getAttribute("data-cver").split(":");
            var ep = parts[1] === "verify" ? "/verify" : "/reject-verification";
            api("/api/admin/companies/" + parts[0] + ep, { method: "POST" }).then(render).catch(function (e) { toast(e.message); });
          };
        });
      } catch (e) { list.innerHTML = '<p class="err-msg">' + esc(e.message) + "</p>"; }
    }
    $("#comp-filter").onchange = function (e) { state.compFilter = e.target.value; load(); };
    load();
  }
  async function renderAnnouncements() {
    layout(t("announcements"),
      '<div class="admin-sec"><h2>' + esc(t("announcementNew")) + '</h2>' +
      '<label>' + esc(t("announcementTitle")) + '</label><input id="ann-title" type="text" maxlength="100" placeholder="' + escAttr(t("announcementTitlePh")) + '">' +
      '<label>' + esc(t("announcementBody")) + '</label><textarea id="ann-body" rows="3" maxlength="1000" placeholder="' + escAttr(t("announcementBodyPh")) + '"></textarea>' +
      '<label>' + esc(t("announcementUrl")) + '</label><input id="ann-url" type="url" placeholder="' + escAttr(t("announcementUrlPh")) + '">' +
      '<div style="margin-top:12px"><button class="btn-accent" id="ann-send">' + esc(t("announcementSend")) + '</button></div></div>' +
      '<div class="admin-sec"><h2>' + esc(t("announcementSent")) + '</h2><div id="ann-list"><div class="muted">' + esc(t("loading")) + "</div></div></div>");
    var list = $("#ann-list");
    async function load() {
      try {
        var d = await api("/api/announcements?limit=50");
        list.innerHTML = ((d.announcements || []).map(function (a) {
          return '<div class="post"><div class="post-body"><div class="bold">' + esc(a.title) + '</div>' +
            '<div class="post-text">' + esc(a.body) + "</div>" +
            (a.url ? '<div class="small"><a href="' + escAttr(a.url) + '" target="_blank" rel="noopener">' + esc(a.url) + "</a></div>" : "") +
            '<div class="muted small">' + esc(fmtTime(a.created_at)) + '</div>' +
            '<div style="margin-top:8px"><button class="btn btn-danger" data-anndel="' + a.id + '">' + esc(t("announcementDelete")) + "</button></div></div></div>";
        }).join("") || '<p class="muted">' + esc(t("noAnnouncements")) + "</p>");
        $$("[data-anndel]", list).forEach(function (b) {
          b.onclick = function () {
            if (!window.confirm(t("announcementDeleteConfirm"))) return;
            api("/api/admin/announcements/" + b.getAttribute("data-anndel"), { method: "DELETE" }).then(load).catch(function (e) { toast(e.message); });
          };
        });
      } catch (e) { list.innerHTML = '<p class="err-msg">' + esc(e.message) + "</p>"; }
    }
    $("#ann-send").onclick = async function () {
      var title = $("#ann-title").value.trim(), body = $("#ann-body").value.trim(), url = $("#ann-url").value.trim();
      if (!title || !body) { toast(t("announcementRequired")); return; }
      try {
        await api("/api/admin/announcements", { method: "POST", body: { title: title, body: body, url: url || null } });
        toast(t("announcementSentToast"));
        $("#ann-title").value = ""; $("#ann-body").value = ""; $("#ann-url").value = "";
        load();
      } catch (e) { toast(e.message); }
    };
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
    if (["overview", "analytics", "users", "reports", "verifications", "companies", "announcements", "posts", "audit", "login"].indexOf(view) < 0) view = "overview";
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
    if (!isAdmin() && ["users", "verifications", "companies", "announcements", "analytics", "audit"].indexOf(state.view) >= 0) {
      location.hash = "#/overview"; state.view = "overview";
    }
    if (state.view === "overview") renderOverview();
    else if (state.view === "analytics") renderAnalytics();
    else if (state.view === "users") renderUsers();
    else if (state.view === "reports") renderReports();
    else if (state.view === "verifications") renderVerifications();
    else if (state.view === "companies") renderCompanies();
    else if (state.view === "announcements") renderAnnouncements();
    else if (state.view === "posts") renderPosts();
    else if (state.view === "audit") renderAudit();
    else renderOverview();
  }
  window.addEventListener("hashchange", render);
  document.addEventListener("DOMContentLoaded", render);
  if (document.readyState !== "loading") render();
})();
