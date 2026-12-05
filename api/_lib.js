// Shared helpers for the Inkwell API (Vercel functions). No dependencies: Supabase is used through its
// REST APIs with the service role key, which only ever lives on the server.
// Files starting with "_" are not turned into endpoints by Vercel.
import crypto from 'node:crypto';

const env = k => process.env[k] || '';
const supa = () => env('SUPABASE_URL').replace(/\/+$/, '');
const service = () => env('SUPABASE_SERVICE_ROLE_KEY');
const anon = () => env('SUPABASE_ANON_KEY');

// Supabase has two key styles: legacy JWT keys (anon / service_role) and newer sb_publishable_ / sb_secret_
// keys. The newer ones go only in the apikey header; JWTs also go in Authorization.
const keyHeaders = key => (key.startsWith('eyJ') ? { apikey: key, authorization: `Bearer ${key}` } : { apikey: key });

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
}

// Wraps a handler so thrown HttpErrors become JSON responses.
export function handle(fn) {
  return async request => {
    try { return await fn(request); }
    catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      return json({ error: { message: e instanceof HttpError ? e.message : 'Something went wrong on the server.' } }, e.status || 500);
    }
  };
}

export function checkConfig() {
  const missing = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'ENCRYPTION_KEY'].filter(k => !env(k));
  if (missing.length) throw new HttpError(500, `Server is missing settings: ${missing.join(', ')}`);
}

// ---------------------------------------------------------------- database (PostgREST)

export async function db(path, { method = 'GET', body, prefer, headers = {} } = {}) {
  const res = await fetch(`${supa()}/rest/v1/${path}`, {
    method,
    headers: { ...keyHeaders(service()), 'content-type': 'application/json', ...(prefer ? { prefer } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new HttpError(500, `Database error (${res.status}): ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
export const rpc = (fn, args = {}) => db(`rpc/${fn}`, { method: 'POST', body: args });

export async function dbCount(path) {
  const res = await fetch(`${supa()}/rest/v1/${path}`, {
    method: 'HEAD', headers: { ...keyHeaders(service()), prefer: 'count=exact' },
  });
  return +(res.headers.get('content-range') || '*/0').split('/')[1] || 0;
}

export const q = v => encodeURIComponent(String(v));

// ---------------------------------------------------------------- auth (GoTrue)

export async function authApi(path, { method = 'POST', body, token, admin = false } = {}) {
  const key = admin ? service() : anon();
  const res = await fetch(`${supa()}/auth/v1/${path}`, {
    method,
    headers: { ...keyHeaders(key), ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.msg || data.error_description || data.message || data.error || `Auth error ${res.status}`;
    throw new HttpError(res.status === 400 || res.status === 422 ? 400 : res.status, msg);
  }
  return data;
}

// Who is calling? Checks the Supabase access token and loads the profile.
export async function currentUser(request, { admin = false } = {}) {
  checkConfig();
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'Please sign in.');
  let user;
  try { user = await authApi('user', { method: 'GET', token }); }
  catch { throw new HttpError(401, 'Your session has expired. Please sign in again.'); }
  const [profile] = await db(`profiles?id=eq.${q(user.id)}&select=*`);
  if (!profile) throw new HttpError(403, 'This account is not set up for Inkwell.');
  if (profile.status === 'blocked') throw new HttpError(403, 'This account has been paused. Please contact the Inkwell team.');
  if (admin && profile.role !== 'admin') throw new HttpError(403, 'Admins only.');
  return { user, profile };
}

// Children often have no email: a plain username like "riya.s" is stored as a placeholder address.
export const USERNAME_DOMAIN = 'users.inkwell-notebook.app';
export function toLogin(id) {
  const v = String(id || '').trim().toLowerCase();
  if (v.includes('@')) return v;
  const name = v.replace(/[^a-z0-9._-]/g, '');
  return name ? `${name}@${USERNAME_DOMAIN}` : '';
}

export const adminEmails = () => env('ADMIN_EMAILS').toLowerCase().split(/[,\s]+/).filter(Boolean);

// ---------------------------------------------------------------- settings & quotas

export async function getSettings() {
  const rows = await db('settings?select=key,value');
  return Object.fromEntries(rows.map(r => [r.key, r.value]));
}

export const startOfTodayUTC = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d.toISOString(); };

export async function quotaFor(profile) {
  if (profile.daily_quota != null) return profile.daily_quota;
  const s = await getSettings();
  return s.default_daily_quota === 0 || s.default_daily_quota === '0' ? 0 : (+s.default_daily_quota || 15);
}
export const usedToday = (userId, kind = 'answer') => dbCount(`usage?user_id=eq.${q(userId)}&ok=eq.true&kind=eq.${kind}&at=gte.${q(startOfTodayUTC())}&select=id`);

// ---------------------------------------------------------------- key encryption (AES-256-GCM)

const keyBytes = () => crypto.createHash('sha256').update(env('ENCRYPTION_KEY')).digest();

// A short-lived pass handed out with every real answer: the background jobs that follow it (a backup
// drawing, tidying notes, a diagram check) show it, so they can't be faked to get free answers.
const PASS_MS = 10 * 60 * 1000;
const passSig = (userId, exp) => crypto.createHmac('sha256', keyBytes()).update(`pass|${userId}|${exp}`).digest('base64url').slice(0, 32);
export function mintPass(userId) { const exp = Date.now() + PASS_MS; return `${exp}.${passSig(userId, exp)}`; }
export function validPass(token, userId) {
  const [exp, sig] = String(token || '').split('.');
  if (!exp || !sig || +exp < Date.now() || +exp > Date.now() + PASS_MS) return false;
  const want = passSig(userId, +exp);
  return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}
export function encrypt(text) {
  if (!text) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyBytes(), iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}
export function decrypt(blob) {
  if (!blob) return '';
  const b = Buffer.from(blob, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', keyBytes(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

export async function readJSON(request) {
  try { return await request.json(); } catch { throw new HttpError(400, 'Invalid request body.'); }
}
