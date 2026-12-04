// Coders admin panel — end-to-end tests.
//
// Boots a FRESH local main site (local JSON driver) + the admin panel,
// then drives every admin action through the panel's own /api proxy:
// admin login (and its rejections), overview stats, user management
// (suspend/verify/make-admin), reports queue, verification decisions,
// post moderation, and the main site serving zero admin UI.
//
// Run: npm test   (from ~/workspace/coders-admin)
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_ROOT = path.join(__dirname, '..');
const MAIN_ROOT = '/home/hatch/workspace/coders-deploy';
const MAIN_PORT = 3459;
const ADMIN_PORT = 3460;
const MAIN_BASE = `http://127.0.0.1:${MAIN_PORT}`;
const ADMIN_BASE = `http://127.0.0.1:${ADMIN_PORT}`;
const DATA_DIR = '/tmp/coders-admin-test-data';

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed += 1; console.log(`  ok  ${name}`); }
  else { failed += 1; console.log(`  FAIL ${name} ${extra}`); }
}

async function api(base, method, p, token, body) {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: res.status, json, text };
}
async function waitUp(url) {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(url); if (r.ok) return true; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function main() {
  await fs.rm(DATA_DIR, { recursive: true, force: true });
  const mainServer = spawn('node', ['server.js'], {
    cwd: MAIN_ROOT,
    env: { ...process.env, PORT: String(MAIN_PORT), DATA_DIR, SESSION_SECRET: 'test-admin-secret', ADMIN_EMAIL: 'admin-test@gmail.com' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const adminServer = spawn('node', ['server.js'], {
    cwd: ADMIN_ROOT,
    env: { ...process.env, PORT: String(ADMIN_PORT), MAIN_API_BASE: MAIN_BASE },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let mainLog = '';
  let adminLog = '';
  mainServer.stdout.on('data', (d) => { mainLog += d; });
  mainServer.stderr.on('data', (d) => { mainLog += d; });
  adminServer.stdout.on('data', (d) => { adminLog += d; });
  adminServer.stderr.on('data', (d) => { adminLog += d; });
  try {
    check('main site boots', await waitUp(`${MAIN_BASE}/api/health`));
    check('admin panel boots', await waitUp(`${ADMIN_BASE}/api-health`));

    // --- create admin + regular user directly on the main site ---
    const sAdmin = await api(MAIN_BASE, 'POST', '/api/auth/signin', null, { name: 'Admin Test', email: 'admin-test@gmail.com' });
    check('admin-test account signs in', sAdmin.status === 200 && sAdmin.json?.user?.is_admin === true, JSON.stringify(sAdmin.json));
    const adminToken = sAdmin.json.token;
    const onbAdmin = await api(MAIN_BASE, 'POST', '/api/onboarding/complete', adminToken, {
      birthDate: '1990-01-01', gender: 'male', name: 'Admin Test', handle: 'admin_test', password: 'adminpass1',
    });
    check('admin completes onboarding', onbAdmin.status === 200 && onbAdmin.json?.user?.onboarded === true);
    const sUser = await api(MAIN_BASE, 'POST', '/api/auth/signin', null, { name: 'Layla Test', email: 'layla-test@gmail.com' });
    const userToken = sUser.json.token;
    const onbUser = await api(MAIN_BASE, 'POST', '/api/onboarding/complete', userToken, {
      birthDate: '1998-05-05', gender: 'female', name: 'Layla Test', handle: 'layla_test', password: 'laylapass1',
    });
    check('regular user completes onboarding', onbUser.status === 200 && onbUser.json?.user?.onboarded === true);
    const laylaId = sUser.json.user.id;

    // --- admin login through the panel proxy ---
    const loginAdmin = await api(ADMIN_BASE, 'POST', '/api/auth/signin', null, { name: 'Admin Test', email: 'admin-test@gmail.com', password: 'adminpass1' });
    check('panel: admin sign-in works via proxy', loginAdmin.status === 200 && loginAdmin.json?.user?.is_admin === true && loginAdmin.json?.onboarded === true);
    const loginUser = await api(ADMIN_BASE, 'POST', '/api/auth/signin', null, { name: 'Layla Test', email: 'layla-test@gmail.com', password: 'laylapass1' });
    check('panel: non-admin sign-in returns a non-admin user (panel must reject)', loginUser.status === 200 && loginUser.json?.user?.is_admin === false);
    const loginTypo = await api(ADMIN_BASE, 'POST', '/api/auth/signin', null, { name: 'Nobody', email: 'typo-test@gmail.com', password: 'whatever1' });
    check('panel: typo email creates only an un-onboarded account (panel must reject)', loginTypo.status === 200 && loginTypo.json?.onboarded === false && loginTypo.json?.user?.is_admin === false);
    const loginBadPw = await api(ADMIN_BASE, 'POST', '/api/auth/signin', null, { name: 'Admin Test', email: 'admin-test@gmail.com', password: 'wrongpass' });
    check('panel: wrong password rejected', loginBadPw.status === 401);

    // --- overview + users through the proxy ---
    const ovUser = await api(ADMIN_BASE, 'GET', '/api/admin/overview', userToken);
    check('panel: non-admin gets 403 on overview', ovUser.status === 403);
    const ov = await api(ADMIN_BASE, 'GET', '/api/admin/overview', adminToken);
    check('panel: overview stats (users/posts/reactions)', ov.status === 200 && ov.json?.stats?.users >= 2 && typeof ov.json?.stats?.reactions === 'number', JSON.stringify(ov.json?.stats));
    const users = await api(ADMIN_BASE, 'GET', '/api/admin/users?limit=50', adminToken);
    check('panel: users list', users.status === 200 && users.json?.users?.some((u) => u.handle === 'layla_test'));
    const usersQ = await api(ADMIN_BASE, 'GET', '/api/admin/users?q=layla_test', adminToken);
    check('panel: user search by handle', usersQ.status === 200 && usersQ.json?.users?.length === 1 && usersQ.json.users[0].handle === 'layla_test');

    // --- suspend / unsuspend ---
    const susp = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/suspend`, adminToken, { suspended: true });
    check('panel: suspend user', susp.status === 200 && susp.json?.user?.suspended === true);
    const sessSusp = await api(MAIN_BASE, 'GET', '/api/session', userToken);
    check('suspended user cannot use session', sessSusp.status === 403);
    const unsusp = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/suspend`, adminToken, { suspended: false });
    check('panel: unsuspend user', unsusp.status === 200 && unsusp.json?.user?.suspended === false);
    const sessBack = await api(MAIN_BASE, 'GET', '/api/session', userToken);
    check('unsuspended user session works again', sessBack.status === 200);

    // --- verify / unverify + make/remove admin ---
    const ver = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/verify`, adminToken, { verified: true });
    check('panel: verify user', ver.status === 200 && ver.json?.user?.verified === true);
    const unver = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/verify`, adminToken, { verified: false });
    check('panel: unverify user', unver.status === 200 && unver.json?.user?.verified === false);
    const mk = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/admin`, adminToken, { is_admin: true });
    check('panel: make user admin', mk.status === 200 && mk.json?.user?.is_admin === true);
    const laylaOv = await api(ADMIN_BASE, 'GET', '/api/admin/overview', userToken);
    check('panel: newly-made admin can open overview', laylaOv.status === 200);
    const selfAdmin = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/admin`, userToken, { is_admin: false });
    check('panel: admin cannot change own role (400)', selfAdmin.status === 400);
    const rm = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/admin`, adminToken, { is_admin: false });
    check('panel: remove admin role', rm.status === 200 && rm.json?.user?.is_admin === false);

    // --- reset password through the proxy ---
    const resetUser = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/reset-password`, userToken, { password: 'resetpass1' });
    check('panel: non-admin cannot reset passwords (403)', resetUser.status === 403);
    const resetShort = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/reset-password`, adminToken, { password: 'short' });
    check('panel: reset password under 8 chars rejected (400)', resetShort.status === 400);
    const resetOk = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/reset-password`, adminToken, { password: 'layla-reset-1' });
    check('panel: admin resets a user password', resetOk.status === 200 && resetOk.json?.user?.id === laylaId);
    const loginReset = await api(MAIN_BASE, 'POST', '/api/auth/signin', null, { name: 'Layla Test', email: 'layla-test@gmail.com', password: 'layla-reset-1' });
    check('user signs in with the reset password', loginReset.status === 200 && !!loginReset.json?.token);
    const loginOld = await api(MAIN_BASE, 'POST', '/api/auth/signin', null, { name: 'Layla Test', email: 'layla-test@gmail.com', password: 'laylapass1' });
    check('old password stops working after reset', loginOld.status === 401);
    const resetBack = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/reset-password`, adminToken, { password: 'laylapass1' });
    check('panel: password restored for later tests', resetBack.status === 200);

    // --- content for moderation: posts, reports, verifications ---
    const p1 = await api(MAIN_BASE, 'POST', '/api/posts', userToken, { type: 'text', content: 'test post for moderation #test' });
    check('test post created', p1.status === 201);
    const postId = p1.json.post.id;
    const rep1 = await api(MAIN_BASE, 'POST', `/api/posts/${postId}/report`, adminToken, { reason: 'test report one' });
    check('report created', rep1.status === 201);
    const reps = await api(ADMIN_BASE, 'GET', '/api/admin/reports?status=open', adminToken);
    check('panel: open reports listed', reps.status === 200 && reps.json?.reports?.some((r) => r.id === rep1.json.report.id));
    const dis = await api(ADMIN_BASE, 'POST', `/api/admin/reports/${rep1.json.report.id}/resolve`, adminToken, { action: 'dismiss' });
    check('panel: dismiss report', dis.status === 200 && dis.json?.report?.status === 'dismissed');
    const rep2 = await api(MAIN_BASE, 'POST', `/api/posts/${postId}/report`, adminToken, { reason: 'test report two' });
    const del = await api(ADMIN_BASE, 'POST', `/api/admin/reports/${rep2.json.report.id}/resolve`, adminToken, { action: 'delete_post' });
    check('panel: delete-post report resolution', del.status === 200 && del.json?.report?.status === 'resolved');
    const gone = await api(MAIN_BASE, 'GET', `/api/posts/${postId}`, adminToken);
    check('reported post is deleted', gone.status === 404);

    const vreq = await api(MAIN_BASE, 'POST', '/api/verification/request', userToken, { category: 'developer', reason: 'I build open source tools and want the badge' });
    check('verification request filed (unmet thresholds)', vreq.status === 200 && vreq.json?.approved === false);
    const vlist = await api(ADMIN_BASE, 'GET', '/api/admin/verifications?status=rejected', adminToken);
    const mine = (vlist.json?.requests || []).find((r) => r.user_id === laylaId);
    check('panel: verification request visible to admin', !!mine, JSON.stringify(vlist.json));
    const dec = await api(ADMIN_BASE, 'POST', `/api/admin/verifications/${mine.id}/decide`, adminToken, { decision: 'approve' });
    check('panel: approve verification', dec.status === 200 && dec.json?.request?.status === 'approved');
    const prof = await api(MAIN_BASE, 'GET', '/api/profile/layla_test', adminToken);
    check('approved user is verified', prof.json?.profile?.verified === true);

    // --- companies: gold-badge verification through the proxy ---
    const seedCo = await api(MAIN_BASE, 'GET', '/api/companies/coders', adminToken);
    check('seed company Coders exists and is verified (gold)', seedCo.status === 200 && seedCo.json?.company?.verified === true && seedCo.json?.company?.owner_id === 1, JSON.stringify(seedCo.json?.company));
    const c1 = await api(MAIN_BASE, 'POST', '/api/companies', userToken, { name: 'Acme Test', handle: 'acme_test', bio: 'Test company', industry: 'Software', size: '11-50' });
    check('test company created on main site', c1.status === 201 && c1.json?.company?.handle === 'acme_test', JSON.stringify(c1.json));
    const compId = c1.json.company.id;
    const cReq = await api(MAIN_BASE, 'POST', '/api/companies/acme_test/request-verification', userToken);
    check('owner requests company verification', cReq.status === 200 && cReq.json?.company?.verification_requested === true);
    const cListUser = await api(ADMIN_BASE, 'GET', '/api/admin/companies?status=pending', userToken);
    check('panel: non-admin cannot list admin companies (403)', cListUser.status === 403);
    const cList = await api(ADMIN_BASE, 'GET', '/api/admin/companies?status=pending', adminToken);
    check('panel: pending company verifications listed', cList.status === 200 && cList.json?.companies?.some((c) => c.handle === 'acme_test' && c.verification_requested === true), JSON.stringify(cList.json));
    const cApprove = await api(ADMIN_BASE, 'POST', `/api/admin/companies/${compId}/verify`, adminToken, {});
    check('panel: approve company verification (gold)', cApprove.status === 200 && cApprove.json?.company?.verified === true);
    const cGet = await api(MAIN_BASE, 'GET', '/api/companies/acme_test', adminToken);
    check('approved company is verified', cGet.json?.company?.verified === true);
    const c2 = await api(MAIN_BASE, 'POST', '/api/companies', userToken, { name: 'Beta Test', handle: 'beta_test' });
    await api(MAIN_BASE, 'POST', '/api/companies/beta_test/request-verification', userToken);
    const cReject = await api(ADMIN_BASE, 'POST', `/api/admin/companies/${c2.json.company.id}/reject-verification`, adminToken, {});
    check('panel: reject company verification', cReject.status === 200 && cReject.json?.company?.verified === false);
    const c2Get = await api(MAIN_BASE, 'GET', '/api/companies/beta_test', adminToken);
    check('rejected company is not pending anymore', c2Get.json?.company?.verification_requested === false);

    // --- admin announcements (broadcasts) through the proxy ---
    const annBad = await api(ADMIN_BASE, 'POST', '/api/admin/announcements', userToken, { title: 'x', body: 'y' });
    check('panel: non-admin cannot create announcements (403)', annBad.status === 403);
    const annEmpty = await api(ADMIN_BASE, 'POST', '/api/admin/announcements', adminToken, { title: ' ', body: 'y' });
    check('panel: announcement rejects empty title (400)', annEmpty.status === 400);
    const annBadUrl = await api(ADMIN_BASE, 'POST', '/api/admin/announcements', adminToken, { title: 'x', body: 'y', url: 'not-a-url' });
    check('panel: announcement rejects a non-http url (400)', annBadUrl.status === 400);
    const ann1 = await api(ADMIN_BASE, 'POST', '/api/admin/announcements', adminToken, { title: 'صيانة الليلة', body: 'الموقع هيتوقف ساعة', url: 'https://codersapp.site' });
    check('panel: admin creates an announcement', ann1.status === 201 && ann1.json?.announcement?.id, JSON.stringify(ann1.json));
    const annId = ann1.json.announcement.id;
    const annList = await api(ADMIN_BASE, 'GET', '/api/announcements', userToken);
    check('panel: users see the announcement as unread', annList.status === 200 && annList.json?.announcements?.some((a) => a.id === annId && a.unread === true) && annList.json?.unreadCount === 1, JSON.stringify(annList.json));
    const annRead = await api(ADMIN_BASE, 'POST', '/api/announcements/read', userToken, { id: annId });
    check('panel: marking the announcement read clears it', annRead.status === 200 && annRead.json?.unreadCount === 0);
    const annDelBad = await api(ADMIN_BASE, 'DELETE', `/api/admin/announcements/${annId}`, userToken);
    check('panel: non-admin cannot delete announcements (403)', annDelBad.status === 403);
    const annDel = await api(ADMIN_BASE, 'DELETE', `/api/admin/announcements/${annId}`, adminToken);
    check('panel: admin deletes an announcement', annDel.status === 200);
    const annList2 = await api(ADMIN_BASE, 'GET', '/api/announcements', userToken);
    check('panel: deleted announcement is gone', !annList2.json?.announcements?.some((a) => a.id === annId));
    const annAudit = await api(ADMIN_BASE, 'GET', '/api/admin/audit-log', adminToken);
    check('panel: audit log records announcement create + delete', annAudit.status === 200 && annAudit.json?.entries?.some((e) => e.action === 'announcement_create') && annAudit.json?.entries?.some((e) => e.action === 'announcement_delete'));

    const p2 = await api(MAIN_BASE, 'POST', '/api/posts', userToken, { type: 'text', content: 'second test post for admin delete' });
    const posts = await api(ADMIN_BASE, 'GET', '/api/admin/posts?limit=50', adminToken);
    check('panel: admin posts list', posts.status === 200 && posts.json?.posts?.some((p) => p.id === p2.json.post.id));
    const delPost = await api(ADMIN_BASE, 'DELETE', `/api/posts/${p2.json.post.id}`, adminToken);
    check('panel: admin deletes a post', delPost.status === 200);
    const gone2 = await api(MAIN_BASE, 'GET', `/api/posts/${p2.json.post.id}`, adminToken);
    check('admin-deleted post is gone', gone2.status === 404);

    // --- roles / analytics / audit log through the proxy ---
    const badRole = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/role`, adminToken, { role: 'owner' });
    check('panel: invalid role rejected (400)', badRole.status === 400);
    const mkMod = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/role`, adminToken, { role: 'moderator' });
    check('panel: make user moderator', mkMod.status === 200 && mkMod.json?.user?.role === 'moderator' && mkMod.json?.user?.is_admin === false, JSON.stringify(mkMod.json));
    const modOv = await api(ADMIN_BASE, 'GET', '/api/admin/overview', userToken);
    check('panel: moderator can open overview', modOv.status === 200);
    const modRep = await api(ADMIN_BASE, 'GET', '/api/admin/reports', userToken);
    check('panel: moderator can list reports', modRep.status === 200);
    const modUsers = await api(ADMIN_BASE, 'GET', '/api/admin/users', userToken);
    check('panel: moderator cannot list users (403)', modUsers.status === 403);
    const modAn = await api(ADMIN_BASE, 'GET', '/api/admin/analytics', userToken);
    check('panel: moderator cannot open analytics (403)', modAn.status === 403);
    const modAudit = await api(ADMIN_BASE, 'GET', '/api/admin/audit-log', userToken);
    check('panel: moderator cannot open audit log (403)', modAudit.status === 403);

    // --- admin bell: notifications fired on report / verification / company verification ---
    // A third user files the report: the admin must not be notified about
    // their own report (self-notifications are skipped), and a moderator
    // must not be notified about their own either.
    const sBell = await api(MAIN_BASE, 'POST', '/api/auth/signin', null, { name: 'Bell Verify', email: 'bellv@gmail.com', provider: 'google' });
    const bellToken = sBell.json.token;
    const onbBell = await api(MAIN_BASE, 'POST', '/api/onboarding/complete', bellToken, { birthDate: '1999-03-03', gender: 'female', name: 'Bell Verify', handle: 'bell_verify' });
    check('bell test user onboarded', onbBell.status === 200);
    const bellAdmin0 = await api(ADMIN_BASE, 'GET', '/api/admin/notifications', adminToken);
    const bellAdminUnread0 = bellAdmin0.json?.unreadCount || 0;
    const bellNoAuth = await api(ADMIN_BASE, 'GET', '/api/admin/notifications', null);
    check('panel: admin notifications require auth (401)', bellNoAuth.status === 401);
    const bellPost = await api(MAIN_BASE, 'POST', '/api/posts', userToken, { type: 'text', content: 'bell test post' });
    const bellRep = await api(MAIN_BASE, 'POST', `/api/posts/${bellPost.json.post.id}/report`, bellToken, { reason: 'bell test report' });
    check('bell test report created', bellRep.status === 201);
    const bellAdmin1 = await api(ADMIN_BASE, 'GET', '/api/admin/notifications', adminToken);
    check('panel: report fires an admin notification to the admin', bellAdmin1.status === 200 && bellAdmin1.json?.unreadCount === bellAdminUnread0 + 1 && bellAdmin1.json?.notifications?.some((n) => n.type === 'admin_report' && n.actor?.handle === 'bell_verify' && n.post_id === bellPost.json.post.id), JSON.stringify(bellAdmin1.json?.notifications?.slice(0, 3)));
    const bellMod = await api(ADMIN_BASE, 'GET', '/api/admin/notifications', userToken);
    check('panel: moderator also receives report notifications', bellMod.status === 200 && bellMod.json?.notifications?.some((n) => n.type === 'admin_report' && n.actor?.handle === 'bell_verify' && n.post_id === bellPost.json.post.id), JSON.stringify(bellMod.json?.notifications?.slice(0, 3)));
    // Layla is already verified by now, so the verification request comes
    // from the fresh unverified bell user instead.
    const bellVreq = await api(MAIN_BASE, 'POST', '/api/verification/request', bellToken, { category: 'developer', reason: 'I build open source tools and want the badge' });
    check('bell test verification request filed', bellVreq.status === 200 && bellVreq.json?.approved === false);
    const bellAdmin2 = await api(ADMIN_BASE, 'GET', '/api/admin/notifications', adminToken);
    check('panel: verification request notifies the admin only', bellAdmin2.json?.notifications?.some((n) => n.type === 'admin_verification' && n.actor?.handle === 'bell_verify'));
    const bellMod2 = await api(ADMIN_BASE, 'GET', '/api/admin/notifications', userToken);
    check('panel: moderator does NOT get verification notifications', !bellMod2.json?.notifications?.some((n) => n.type === 'admin_verification' || n.type === 'admin_company_verification'));
    const bellCo = await api(MAIN_BASE, 'POST', '/api/companies', userToken, { name: 'Gamma Test', handle: 'gamma_test' });
    await api(MAIN_BASE, 'POST', '/api/companies/gamma_test/request-verification', userToken);
    const bellAdmin3 = await api(ADMIN_BASE, 'GET', '/api/admin/notifications', adminToken);
    check('panel: company verification request notifies the admin', bellAdmin3.json?.notifications?.some((n) => n.type === 'admin_company_verification' && n.actor?.handle === 'layla_test' && n.target_id === bellCo.json.company.id));
    const bellReadOne = await api(ADMIN_BASE, 'POST', '/api/admin/notifications/read', adminToken, { id: bellAdmin3.json.notifications[0].id });
    check('panel: marking one admin notification read works', bellReadOne.status === 200 && bellReadOne.json?.unreadCount < bellAdmin3.json?.unreadCount, JSON.stringify(bellReadOne.json));
    const bellReadAll = await api(ADMIN_BASE, 'POST', '/api/admin/notifications/read', adminToken, {});
    check('panel: marking all admin notifications read works', bellReadAll.status === 200 && bellReadAll.json?.unreadCount === 0);
    const bellReadMod = await api(ADMIN_BASE, 'POST', '/api/admin/notifications/read', userToken, {});
    check('panel: moderator can mark admin notifications read', bellReadMod.status === 200 && bellReadMod.json?.unreadCount === 0);

    const analytics = await api(ADMIN_BASE, 'GET', '/api/admin/analytics?days=30', adminToken);
    check('panel: analytics returns 30 days + totals', analytics.status === 200 && analytics.json?.days?.length === 30 && typeof analytics.json?.totals?.users === 'number', JSON.stringify(analytics.json?.totals));
    check('panel: analytics includes the previous period', analytics.json?.previous && typeof analytics.json.previous.users === 'number', JSON.stringify(analytics.json?.previous));
    const analytics7 = await api(ADMIN_BASE, 'GET', '/api/admin/analytics?days=7', adminToken);
    check('panel: analytics days=7 returns 7 days', analytics7.status === 200 && analytics7.json?.days?.length === 7);
    const auditLog = await api(ADMIN_BASE, 'GET', '/api/admin/audit-log', adminToken);
    check('panel: audit log records moderator promotion', auditLog.status === 200 && auditLog.json?.entries?.some((e) => e.action === 'role_change' && e.target_id === laylaId), JSON.stringify(auditLog.json?.entries?.slice(0, 3)));
    const rmMod = await api(ADMIN_BASE, 'POST', `/api/admin/users/${laylaId}/role`, adminToken, { role: 'user' });
    check('panel: demote moderator to user', rmMod.status === 200 && rmMod.json?.user?.role === 'user');
    const laylaNoMod = await api(ADMIN_BASE, 'GET', '/api/admin/overview', userToken);
    check('panel: demoted moderator loses overview access (403)', laylaNoMod.status === 403);

    // --- main site serves zero admin UI ---
    const mainJs = await api(MAIN_BASE, 'GET', '/app.js', null);
    check('main site JS has no admin API calls', mainJs.status === 200 && !mainJs.text.includes('/api/admin'));
    check('main site JS has no admin view', mainJs.status === 200 && !mainJs.text.includes('renderAdmin') && !mainJs.text.includes('is_admin'));
    // --- admin panel serves its own UI ---
    const adminHome = await api(ADMIN_BASE, 'GET', '/', null);
    check('admin panel homepage loads', adminHome.status === 200 && adminHome.text.includes('لوحة تحكم كودرز'));
    const adminJs = await api(ADMIN_BASE, 'GET', '/app.js', null);
    check('admin panel JS calls the admin API', adminJs.status === 200 && adminJs.text.includes('/api/admin/overview'));
    check('admin panel JS has the reset-password action', adminJs.text.includes('/reset-password') && adminJs.text.includes('data-resetpw'));
    check('admin panel JS has analytics + audit views', adminJs.text.includes('/api/admin/analytics') && adminJs.text.includes('/api/admin/audit-log') && adminJs.text.includes('barChart'));
    check('admin panel JS has range pills + deltas', adminJs.text.includes('data-range') && adminJs.text.includes('deltaHtml') && adminJs.text.includes('delta up'));
    check('admin overview has X-style chart + card deltas', adminJs.text.includes('t("overviewChart")') && adminJs.text.includes('lineChart(an.days') && adminJs.text.includes('statCards(s, deltas)'));
    const adminCss = await api(ADMIN_BASE, 'GET', '/style.css', null);
    check('admin CSS: stat cards + sections have visible borders', adminCss.status === 200 && adminCss.text.includes('.stat-card{background:var(--surface2);border:1px solid var(--border)') && adminCss.text.includes('.admin-sec{background:var(--surface2);border:1px solid var(--border)'));
    check('admin CSS: X-style black/white primary button', adminCss.text.includes('.btn-accent{background:#e7e9ea;color:#000') && adminCss.text.includes('body.light .btn-accent{background:#0f1419'));
    check('admin index cache-busts its assets', adminHome.text.includes('/app.js?v=9') && adminHome.text.includes('/style.css?v=8') && adminHome.text.includes('/i18n.js?v=9') && adminHome.text.includes('/assets.js?v=7'));
    check('admin panel JS has the companies tab + verify/reject actions', adminJs.text.includes('renderCompanies') && adminJs.text.includes('/api/admin/companies') && adminJs.text.includes('data-cver') && adminJs.text.includes('/reject-verification') && adminJs.text.includes('goldBadgeHtml') && adminJs.text.includes('t("companies")'));
    check('admin panel JS has the announcements tab + compose + delete', adminJs.text.includes('renderAnnouncements') && adminJs.text.includes('t("announcements")') && adminJs.text.includes('/api/admin/announcements') && adminJs.text.includes('data-anndel') && adminJs.text.includes('method: "DELETE"') && adminJs.text.includes('ann-send'));
    check('admin panel JS has the admin bell + dropdown + tab navigation', adminJs.text.includes('tb-bell') && adminJs.text.includes('/api/admin/notifications') && adminJs.text.includes('refreshAdminBell') && adminJs.text.includes('ADMIN_NOTIF_TABS') && adminJs.text.includes('data-anotif') && adminJs.text.includes('/api/admin/notifications/read'));
    check('report card shows the reported account + profile link', adminJs.text.includes('r.postAuthor') && adminJs.text.includes('t("reportedUser")') && adminJs.text.includes('codersapp.site/#/profile/') && adminJs.text.includes('t("reportedPost")'));
    check('resolving a report removes its card right away + toasts', adminJs.text.includes('card.remove()') && adminJs.text.includes('closest(".post")') && adminJs.text.includes('reportDismissed') && adminJs.text.includes('reportPostDeleted'));
    check('admin CSS: bell badge + dropdown styles', adminCss.text.includes('.admin-bell-badge') && adminCss.text.includes('.admin-bell-drop') && adminCss.text.includes('.admin-notif-row'));
    check('admin CSS: gold badge for verified companies', adminCss.text.includes('.g-badge') && adminCss.text.includes('color:#d4a017'));
    check('admin panel opens dark like X (theme key reset)', adminJs.text.includes('coders_admin_theme_v2'));
    check('admin overview chart is 7 days with legend + theme-aware grid', adminJs.text.includes('analytics?days=7') && adminJs.text.includes('style="stroke:var(--border)"') && adminJs.text.includes('chartReactions'));
    check('admin panel has X Analytics shell: top header + tabs + wide content', adminJs.text.includes('x-header') && adminJs.text.includes('x-tabs') && adminJs.text.includes('x-main') && adminJs.text.includes('class="tab'));
    check('admin analytics uses X ranges 7D/2W/4W/3M/1Y with big chart first', adminJs.text.includes('"2W"') && adminJs.text.includes('"1Y"') && adminJs.text.includes('lineChart(days, "reactions"'));
    check('admin panel JS has the role select', adminJs.text.includes('data-role') && adminJs.text.includes('/role'));
    const adminI18n = await api(ADMIN_BASE, 'GET', '/i18n.js', null);
    check('admin panel i18n has analytics + audit strings', adminI18n.status === 200 && adminI18n.text.includes('auditLog') && adminI18n.text.includes('roleModerator') && adminI18n.text.includes('overviewChart'));
    check('admin panel i18n has company strings', adminI18n.status === 200 && adminI18n.text.includes('companies') && adminI18n.text.includes('auditCompanyVerify') && adminI18n.text.includes('companyOwner'));
    check('admin panel i18n has announcement + admin-bell strings', adminI18n.status === 200 && adminI18n.text.includes('announcements') && adminI18n.text.includes('announcementSend') && adminI18n.text.includes('adminNotifBell') && adminI18n.text.includes('adminNotifReport') && adminI18n.text.includes('auditAnnouncementCreate'));
    check('admin panel i18n has report-resolve toast strings', adminI18n.status === 200 && adminI18n.text.includes('reportDismissed') && adminI18n.text.includes('reportPostDeleted'));
    check('admin CSS: X Analytics shell + 5-column metric cards', adminCss.status === 200 && adminCss.text.includes('.x-header') && adminCss.text.includes('.x-tabs') && adminCss.text.includes('grid-template-columns:repeat(5,1fr)'));
  } finally {
    mainServer.kill();
    adminServer.kill();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
