// /api/auth?action=config|signup|login|refresh|me
// Sign-up is invite-only during the beta (unless the admin opens it). Emails in ADMIN_EMAILS can
// always sign up and become admins.
import { handle, json, authApi, db, rpc, readJSON, currentUser, getSettings, quotaFor, usedToday, adminEmails, checkConfig, HttpError, q, toLogin } from './_lib.js';

const session = s => ({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600), email: s.user?.email });

export const GET = handle(async request => {
  const action = new URL(request.url).searchParams.get('action');
  if (action === 'config') {
    checkConfig();
    const s = await getSettings();
    return json({ hosted: true, signupOpen: !!s.signup_open });
  }
  if (action === 'me') {
    const { profile } = await currentUser(request);
    const [quota, used] = await Promise.all([quotaFor(profile), usedToday(profile.id)]);
    return json({ id: profile.id, email: profile.email, role: profile.role, quota, used });
  }
  throw new HttpError(404, 'Unknown action.');
});

export const POST = handle(async request => {
  checkConfig();
  const action = new URL(request.url).searchParams.get('action');
  const body = await readJSON(request);

  if (action === 'login') {
    const email = toLogin(body.email), password = String(body.password || '');
    if (!email || !password) throw new HttpError(400, 'Enter your email (or username) and password.');
    let s;
    try { s = await authApi('token?grant_type=password', { body: { email, password } }); }
    catch { throw new HttpError(401, 'Wrong email or password.'); }
    const [profile] = await db(`profiles?id=eq.${q(s.user.id)}&select=status`);
    if (!profile) throw new HttpError(403, 'This account is not set up for Inkwell.');
    if (profile.status === 'blocked') throw new HttpError(403, 'This account has been paused. Please contact the Inkwell team.');
    return json(session(s));
  }

  if (action === 'refresh') {
    let s;
    try { s = await authApi('token?grant_type=refresh_token', { body: { refresh_token: String(body.refresh_token || '') } }); }
    catch { throw new HttpError(401, 'Please sign in again.'); }
    return json(session(s));
  }

  if (action === 'signup') {
    const email = String(body.email || '').trim().toLowerCase(), password = String(body.password || ''), code = String(body.code || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
    if (password.length < 8) throw new HttpError(400, 'Use a password of at least 8 characters.');
    const isAdmin = adminEmails().includes(email);
    let inviteCode = null;
    if (!isAdmin) {
      const s = await getSettings();
      if (!s.signup_open) {
        if (!code) throw new HttpError(400, 'Inkwell is in a private beta. Enter your invite code.');
        // Check the code first (any letter case); it is only used up once the account really exists.
        const [inv] = await db(`invites?code=ilike.${q(code.replace(/[%_*]/g, ''))}&select=code,uses,max_uses,expires_at`);
        if (!inv || inv.uses >= inv.max_uses || (inv.expires_at && new Date(inv.expires_at) < new Date())) throw new HttpError(400, 'That invite code is not valid or has been used up.');
        inviteCode = inv.code;
      }
    }
    let user;
    try { user = await authApi('admin/users', { admin: true, body: { email, password, email_confirm: true } }); }
    catch (e) { throw new HttpError(400, /already|registered|exists/i.test(e.message) ? 'An account with this email already exists. Please sign in.' : e.message); }
    if (inviteCode && !(await rpc('use_invite', { p_code: inviteCode }))) {
      await authApi(`admin/users/${user.id}`, { method: 'DELETE', admin: true }).catch(() => {}); // the last use went to someone else a moment ago
      throw new HttpError(400, 'That invite code has just been used up. Please ask for a new one.');
    }
    await db('profiles', { method: 'POST', body: { id: user.id, email, role: isAdmin ? 'admin' : 'user', invite_code: inviteCode || null } });
    const s = await authApi('token?grant_type=password', { body: { email, password } });
    return json(session(s));
  }

  throw new HttpError(404, 'Unknown action.');
});
