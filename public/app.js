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
    theme: localStorage.getItem("coders_admin_theme") || "dark",
    view: "overview",
    usersQ: "", usersData: null,
    reportsFilter: "open", reportsData: null,
    verifFilter: "pending", verifData: null,
    postsData: null, overviewData: null
  };
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function escAttr(s) { return esc(s); }
  function t(k) { var d = I18N[state.lang] || I18N.ar; return d[k] !== undefined ? d[k] : (I18N.ar[k] !== undefined ? I18N.ar[k] : k); }
  function applyPrefs() {
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
    document.body.classList.toggle("light", state.theme === "light");
    localStorage.setItem("coders_admin_lang", state.lang);
    localStorage.setItem("coders_admin_theme", state.theme);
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
    if (!u.is_admin) throw new Error(t("loginNoAdmin"));
    state.token = d.token; state.user = u;
    localStorage.setItem("coders_admin_token", d.token);
    location.hash = "#/overview";
  }
  async function bootSession() {
    if (!state.token) return false;
    try {
      var d = await api("/api/session");
      if (!d.user || !d.user.is_admin) { logout(); return false; }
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
      { v: "overview", label: t("overview") },
      { v: "users", label: t("users") },
      { v: "reports", label: t("reports") },
      { v: "verifications", label: t("verifications") },
      { v: "posts", label: t("posts") }
    ];
    var nav = items.map(function (it) {
      return '<button class="nav-item' + (state.view === it.v ? " active" : "") + '" data-nav="' + it.v + '"><span class="nav-label">' + esc(it.label) + "</span></button>";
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
      "</div>";
    $$("[data-nav]").forEach(function (b) { b.onclick = function () { location.hash = "#/" + b.getAttribute("data-nav"); }; });
    $("#tb-theme").onclick = function () { state.theme = state.theme === "dark" ? "light" : "dark"; render(); };
    $("#tb-lang").onclick = function () { state.lang = state.lang === "ar" ? "en" : "ar"; render(); };
    $("#tb-logout").onclick = logout;
  }
  function statCards(s) {
    function card(num, lbl) { return '<div class="stat-card"><div class="num">' + esc(String(num == null ? 0 : num)) + '</div><div class="lbl">' + esc(lbl) + "</div></div>"; }
    return '<div class="stat-grid">' +
      card(s.users, t("statUsers")) + card(s.posts, t("statPosts")) + card(s.reactions, t("statReactions")) +
      card(s.pendingVerifications, t("statPendingVerif")) + card(s.openReports, t("statReports")) + "</div>";
  }
  function userRow(u) {
    var badges = (u.is_admin ? ' <span class="badge badge-paid">' + esc(t("adminBadge")) + "</span>" : "") +
      (u.verified ? ' <span class="badge badge-ai">' + esc(t("verifiedBadge")) + "</span>" : "") +
      (u.suspended ? ' <span class="badge badge-danger">' + esc(t("suspendedBadge")) + "</span>" : "");
    var isSelf = state.user && u.id === state.user.id;
    return "<tr><td><div class=\"bold\">" + esc(u.name) + "</div><div class=\"mini\">@" + esc(u.handle) + " • " + esc(u.email || "") + badges + "</div></td>" +
      "<td>" + (u.followers || 0) + " / " + (u.posts || 0) + "</td>" +
      '<td style="white-space:nowrap">' +
      '<button class="btn-ghost" data-susp="' + u.id + '" data-cur="' + (u.suspended ? "1" : "0") + '">' + esc(u.suspended ? t("unsuspend") : t("suspend")) + "</button> " +
      '<button class="btn-ghost" data-ver="' + u.id + '" data-cur="' + (u.verified ? "1" : "0") + '">' + esc(u.verified ? t("unverify") : t("verify")) + "</button> " +
      (isSelf ? "" : '<button class="btn-ghost" data-adm="' + u.id + '" data-cur="' + (u.is_admin ? "1" : "0") + '">' + esc(u.is_admin ? t("removeAdmin") : t("makeAdmin")) + "</button> ") +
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
    $$("[data-adm]", root).forEach(function (b) {
      b.onclick = function () {
        var to = b.getAttribute("data-cur") !== "1";
        if (!window.confirm(to ? t("confirmMakeAdmin") : t("confirmRemoveAdmin"))) return;
        api("/api/admin/users/" + b.getAttribute("data-adm") + "/admin", { method: "POST", body: { is_admin: to } }).then(render).catch(function (e) { toast(e.message); });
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
      var verifs = await api("/api/admin/verifications?status=pending");
      var s = ov.stats || {};
      layout(t("overview"),
        statCards(s) +
        '<div class="admin-sec"><h2>' + esc(t("openReportsTitle")) + '</h2>' +
        ((reports.reports || []).slice(0, 5).map(function (r) {
          return '<div class="post"><div class="post-body"><div class="bold">' + esc(r.reporter ? r.reporter.name : "") + " → " + esc(r.reportedUser ? r.reportedUser.name : ("#" + (r.post_id || ""))) + '</div><div class="small">' + esc(r.reason || "") + "</div></div></div>";
        }).join("") || '<p class="muted">' + esc(t("none")) + "</p>") +
        ' <a href="#/reports">' + esc(t("viewAll")) + " →</a></div>" +
        '<div class="admin-sec"><h2>' + esc(t("pendingVerifTitle")) + '</h2>' +
        ((verifs.requests || []).slice(0, 5).map(function (r) {
          return '<div class="post"><div class="post-body"><div class="bold">' + esc(r.user ? r.user.name : "") + ' <span class="muted">@' + esc(r.user ? r.user.handle : "") + "</span></div><div class=\"small\">" + esc(r.category || "") + " — " + esc(r.reason || "") + "</div></div></div>";
        }).join("") || '<p class="muted">' + esc(t("none")) + "</p>") +
        ' <a href="#/verifications">' + esc(t("viewAll")) + " →</a></div>");
    } catch (e) { layout(t("overview"), '<p class="err-msg">' + esc(e.message) + "</p>"); }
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
    if (["overview", "users", "reports", "verifications", "posts", "login"].indexOf(view) < 0) view = "overview";
    state.view = view;
  }
  async function render() {
    applyPrefs();
    route();
    if (state.view === "login" || !state.token) { renderLogin(); return; }
    var ok = await bootSession();
    if (!ok) { renderLogin(); return; }
    if (state.view === "overview") renderOverview();
    else if (state.view === "users") renderUsers();
    else if (state.view === "reports") renderReports();
    else if (state.view === "verifications") renderVerifications();
    else if (state.view === "posts") renderPosts();
    else renderOverview();
  }
  window.addEventListener("hashchange", render);
  document.addEventListener("DOMContentLoaded", render);
  if (document.readyState !== "loading") render();
})();
