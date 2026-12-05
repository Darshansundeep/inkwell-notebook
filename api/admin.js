// /api/admin?action=... — everything the admin panel does. Admin accounts only.
import crypto from 'node:crypto';
import { handle, json, currentUser, db, rpc, readJSON, encrypt, decrypt, authApi, getSettings, startOfTodayUTC, HttpError, q, toLogin } from './_lib.js';
import { topicKey, saveDiagram, fetchCommonsFile, commonsPaused, notePaused } from './diagram.js';
import { findDiagram, diagramFit, goodEnough, commonsBusyUntil } from '../web/js/realdiagram.js';
import { loadLearner, saveLearnerState } from './learner.js';

const DAY = 864e5;
const PROVIDER_FIELDS = ['name', 'type', 'base_url', 'model', 'vision', 'active', 'priority', 'price_in', 'price_out', 'extra', 'max_concurrent', 'rpm', 'weight', 'roles', 'cooldown_until'];
const publicProvider = p => ({ ...Object.fromEntries(PROVIDER_FIELDS.map(k => [k, p[k]])), id: p.id, has_key: !!p.api_key_enc, created_at: p.created_at });

export const GET = handle(async request => {
  await currentUser(request, { admin: true });
  const action = new URL(request.url).searchParams.get('action');

  if (action === 'overview') {
    const since30 = new Date(Date.now() - 30 * DAY).toISOString(), since14 = new Date(Date.now() - 13 * DAY);
    since14.setUTCHours(0, 0, 0, 0);
    const [users, rows, settings] = await Promise.all([
      db('profiles?select=id,status,created_at'),
      db(`usage?at=gte.${q(since30)}&select=at,model,input_tokens,output_tokens,cost_usd,ok,user_id,kind&order=at.desc&limit=50000`),
      getSettings(),
    ]);
    const today = startOfTodayUTC(), ok = rows.filter(r => r.ok);
    const sum = (list, k) => list.reduce((a, r) => a + (+r[k] || 0), 0);
    const isAnswer = r => (r.kind || 'answer') === 'answer';
    const days = [];
    for (let t = since14.getTime(); t <= Date.now(); t += DAY) {
      const key = new Date(t).toISOString().slice(0, 10), list = ok.filter(r => r.at.slice(0, 10) === key);
      days.push({ day: key, answers: list.filter(isAnswer).length, cost: sum(list, 'cost_usd') });
    }
    const byModel = {};
    for (const r of ok) { const m = (byModel[r.model] ||= { model: r.model, answers: 0, input: 0, output: 0, cost: 0 }); if (isAnswer(r)) m.answers++; m.input += r.input_tokens; m.output += r.output_tokens; m.cost += +r.cost_usd; }
    const todayRows = ok.filter(r => r.at >= today);
    return json({
      users: users.length, activeToday: new Set(todayRows.map(r => r.user_id)).size,
      answersToday: todayRows.filter(isAnswer).length, costToday: sum(todayRows, 'cost_usd'),
      answers30: ok.filter(isAnswer).length, cost30: sum(ok, 'cost_usd'), failed30: rows.length - ok.length,
      avgCost: ok.filter(isAnswer).length ? sum(ok, 'cost_usd') / ok.filter(isAnswer).length : 0,
      days, byModel: Object.values(byModel).sort((a, b) => b.answers - a.answers), settings,
    });
  }
  if (action === 'users') {
    // period: 1 = today, 7 / 30 = last N days, 0 = all time
    const period = +(new URL(request.url).searchParams.get('period') ?? 30);
    const since = period === 1 ? startOfTodayUTC() : period ? new Date(Date.now() - period * DAY).toISOString() : '1970-01-01T00:00:00Z';
    const [users, usage, today] = await Promise.all([
      db('profiles?select=*&order=created_at.desc'),
      rpc('usage_by_user', { p_since: since }),
      rpc('usage_by_user', { p_since: startOfTodayUTC() }),
    ]);
    const up = new Map(usage.map(r => [r.user_id, r])), ut = new Map(today.map(r => [r.user_id, r]));
    return json(users.map(u => {
      const r = up.get(u.id) || {};
      return { ...u, answers_today: +(ut.get(u.id)?.answers || 0), answers: +(r.answers || 0), input_tokens: +(r.input_tokens || 0), output_tokens: +(r.output_tokens || 0), cost: +(r.cost_usd || 0) };
    }));
  }
  if (action === 'user_usage') {
    // One learner: day by day and per model, last 30 days.
    const id = new URL(request.url).searchParams.get('id');
    const since = new Date(Date.now() - 30 * DAY).toISOString();
    const rows = await db(`usage?user_id=eq.${q(id)}&at=gte.${q(since)}&ok=eq.true&select=at,model,input_tokens,output_tokens,cost_usd,kind&order=at.desc&limit=20000`);
    const days = {}, models = {};
    for (const r of rows) {
      const d = (days[r.at.slice(0, 10)] ||= { day: r.at.slice(0, 10), answers: 0, input: 0, output: 0, cost: 0 });
      const m = (models[r.model] ||= { model: r.model, answers: 0, input: 0, output: 0, cost: 0 });
      for (const x of [d, m]) { if ((r.kind || 'answer') === 'answer') x.answers++; x.input += r.input_tokens; x.output += r.output_tokens; x.cost += +r.cost_usd; }
    }
    return json({ days: Object.values(days), models: Object.values(models) });
  }
  if (action === 'learner') {
    // One learner's profile, memories and topics (what the dashboard shows them).
    const id = new URL(request.url).searchParams.get('id');
    const { state, log } = await loadLearner(id, { logLimit: 3000 });
    return json({ state, log });
  }
  if (action === 'answers') {
    // Learners' questions and the answers given, newest first; filters: disliked, liked, repeated, a learner.
    const sp = new URL(request.url).searchParams, f = sp.get('filter') || 'all', who = sp.get('user');
    const where = [f === 'disliked' && 'rating=eq.-1', f === 'liked' && 'rating=eq.1', f === 'repeated' && 'repeats=gt.0', who && `user_id=eq.${q(who)}`].filter(Boolean).join('&');
    const week = new Date(Date.now() - 7 * 864e5).toISOString();
    const [rows, recent] = await Promise.all([
      db(`answer_log?${where ? where + '&' : ''}select=id,at,kind,notebook_id,question,topic,subject,response,labels:pictures->labels,check:pictures->>check,rating,rating_note,repeats,repeat_of,user_id,profiles(email)&order=at.desc&limit=${who ? 1000 : 200}`),
      db(`answer_log?at=gte.${q(week)}&select=rating,repeats,repeat_of,topic,kind&limit=20000`).catch(() => []),
    ]);
    const lessons = recent.filter(r => r.kind === 'lesson'), topics = {};
    for (const r of lessons) if (r.repeats > 0 && r.topic) topics[r.topic] = (topics[r.topic] || 0) + r.repeats;
    return json({ rows, week: { answers: recent.length, liked: recent.filter(r => r.rating === 1).length, disliked: recent.filter(r => r.rating === -1).length,
      repeated: lessons.filter(r => r.repeat_of).length, topRepeated: Object.entries(topics).sort((a, b) => b[1] - a[1]).slice(0, 8) } });
  }
  if (action === 'answer_users') {
    // One line per learner: lessons, last active, likes, dislikes, repeats (last 180 days).
    const since = new Date(Date.now() - 180 * 864e5).toISOString();
    const rows = await db(`answer_log?at=gte.${q(since)}&select=user_id,at,kind,rating,repeats,repeat_of,profiles(email)&order=at.desc&limit=50000`).catch(() => []);
    const by = new Map();
    for (const r of rows) {
      const u = by.get(r.user_id) || { user_id: r.user_id, email: r.profiles?.email || '', answers: 0, lessons: 0, last: r.at, liked: 0, disliked: 0, repeated: 0 };
      u.answers++; if (r.kind === 'lesson') u.lessons++; if (r.rating === 1) u.liked++; if (r.rating === -1) u.disliked++; if (r.repeat_of) u.repeated++;
      by.set(r.user_id, u);
    }
    return json([...by.values()].sort((a, b) => b.last.localeCompare(a.last)));
  }
  if (action === 'answers_export') {
    const sp = new URL(request.url).searchParams, who = sp.get('user'), days = Math.min(365, +sp.get('days') || 90);
    const since = new Date(Date.now() - days * 864e5).toISOString();
    return json(await db(`answer_log?at=gte.${q(since)}${who ? `&user_id=eq.${q(who)}` : ''}&select=id,at,kind,notebook_id,question,topic,subject,response,labels:pictures->labels,check:pictures->>check,rating,rating_note,repeats,repeat_of,user_id,profiles(email)&order=at.asc&limit=20000`));
  }
  if (action === 'answer_pages') {
    const [row] = await db(`answer_log?id=eq.${q(new URL(request.url).searchParams.get('id'))}&select=snapshots:pictures->snapshots`);
    return json({ snapshots: Array.isArray(row?.snapshots) ? row.snapshots : [] });
  }
  if (action === 'drawings') return json(await db('drawings?select=key,name,status,uses,created_at,profiles(email)&order=status.desc,created_at.desc&limit=200').catch(() => []));
  if (action === 'gaps') return json(await db('visual_gaps?status=eq.open&select=*&order=count.desc,last_at.desc&limit=60').catch(() => []));
  if (action === 'reports') return json(await db('reports?select=*,profiles(email)&order=status.asc,created_at.desc&limit=300'));
  if (action === 'invites') return json(await db('invites?select=*&order=created_at.desc'));
  if (action === 'diagrams') {
    const rows = await db('diagrams?select=key,query,status,source_title,source_page,license,author,size_bytes,uses,updated_at,excluded&order=updated_at.desc&limit=1000');
    return json({ rows, totalBytes: rows.reduce((a, r) => a + (r.size_bytes || 0), 0) });
  }
  if (action === 'providers') {
    // With live health: requests in flight, answers, failures and average first-reply time in the last hour.
    const hourAgo = new Date(Date.now() - 3600e3).toISOString(), stale = new Date(Date.now() - 5 * 60e3).toISOString();
    const today = startOfTodayUTC(), since30 = new Date(Date.now() - 30 * 864e5).toISOString();
    const [list, load, usage, month] = await Promise.all([
      db('providers?select=*&order=priority.asc,created_at.asc'),
      db(`provider_load?started_at=gte.${q(stale)}&select=provider_id`).catch(() => []),
      db(`usage?at=gte.${q(hourAgo)}&provider_id=not.is.null&select=provider_id,ok,first_ms&limit=20000`).catch(() => []),
      db(`usage?at=gte.${q(since30)}&provider_id=not.is.null&select=provider_id,at,input_tokens,output_tokens,cost_usd&limit=200000`).catch(() => []),
    ]);
    const sum = rows => rows.reduce((a, u) => ({ input: a.input + (u.input_tokens || 0), output: a.output + (u.output_tokens || 0), cost: a.cost + (+u.cost_usd || 0), requests: a.requests + 1 }), { input: 0, output: 0, cost: 0, requests: 0 });
    return json(list.map(p => {
      const mine = usage.filter(u => u.provider_id === p.id), times = mine.map(u => u.first_ms).filter(v => v != null);
      return { ...publicProvider(p), health: {
        inFlight: load.filter(l => l.provider_id === p.id).length, lastHour: mine.length, failed: mine.filter(u => !u.ok).length,
        firstMs: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null,
        restingUntil: p.cooldown_until && new Date(p.cooldown_until) > new Date() ? p.cooldown_until : null,
      }, tokens: { today: sum(month.filter(u => u.provider_id === p.id && u.at >= today)), month: sum(month.filter(u => u.provider_id === p.id)) } };
    }));
  }
  if (action === 'settings') return json(await getSettings());
  throw new HttpError(404, 'Unknown action.');
});

export const POST = handle(async request => {
  const { profile: me } = await currentUser(request, { admin: true });
  const action = new URL(request.url).searchParams.get('action');
  const b = await readJSON(request);

  if (action === 'user_update') {
    if (!b.id) throw new HttpError(400, 'Missing user.');
    if (b.id === me.id && (b.role === 'user' || b.status === 'blocked')) throw new HttpError(400, "You can't remove your own admin access.");
    const patch = {};
    if (['user', 'admin'].includes(b.role)) patch.role = b.role;
    if (['active', 'blocked'].includes(b.status)) patch.status = b.status;
    if ('daily_quota' in b) patch.daily_quota = b.daily_quota === '' || b.daily_quota == null ? null : Math.max(0, Math.round(+b.daily_quota));
    await db(`profiles?id=eq.${q(b.id)}`, { method: 'PATCH', body: patch });
    return json({ ok: true });
  }
  if (action === 'user_create') {
    const email = toLogin(b.login);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter an email address, or a username of letters and numbers.');
    const password = String(b.password || '');
    if (password.length < 8) throw new HttpError(400, 'Use a password of at least 8 characters.');
    let user;
    try { user = await authApi('admin/users', { admin: true, body: { email, password, email_confirm: true } }); }
    catch (e) { throw new HttpError(400, /already|registered|exists/i.test(e.message) ? 'That username or email is already taken.' : e.message); }
    await db('profiles', { method: 'POST', body: {
      id: user.id, email, role: b.role === 'admin' ? 'admin' : 'user',
      daily_quota: b.daily_quota === '' || b.daily_quota == null ? null : Math.max(0, Math.round(+b.daily_quota)),
      invite_code: 'created by admin',
    } });
    return json({ ok: true, id: user.id, login: email });
  }
  if (action === 'set_password') {
    if (!b.id || String(b.password || '').length < 8) throw new HttpError(400, 'Use a password of at least 8 characters.');
    await authApi(`admin/users/${q(b.id)}`, { method: 'PUT', admin: true, body: { password: String(b.password) } });
    return json({ ok: true });
  }
  if (action === 'invite_create') {
    const code = (String(b.code || '').trim() || crypto.randomBytes(4).toString('hex')).toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const days = Math.max(0, +b.expires_days || 0);
    const [row] = await db('invites', { method: 'POST', prefer: 'return=representation', body: {
      code, note: String(b.note || '').slice(0, 120), max_uses: Math.max(1, Math.min(1000, +b.max_uses || 1)),
      expires_at: days ? new Date(Date.now() + days * DAY).toISOString() : null,
    } });
    return json(row);
  }
  if (action === 'memory_delete') {
    const [cur] = await db(`learner_state?user_id=eq.${q(b.user)}&select=*`);
    if (!cur) throw new HttpError(404, 'No learner record.');
    await saveLearnerState(b.user, cur, { deleted: [String(b.id)] });
    return json({ ok: true });
  }
  if (action === 'diagram_prepare') {
    // Prepare one library topic: keep a good saved diagram, otherwise search (gently) and save.
    const search = String(b.search || '').slice(0, 120), want = (b.labels || []).map(String).slice(0, 8), key = topicKey(search);
    if (!key) throw new HttpError(400, 'Missing topic.');
    const [row] = await db(`diagrams?key=eq.${q(key)}&select=key,status,data,source_title,excluded`);
    if (row?.status === 'pinned' || (row?.data && goodEnough(diagramFit(row.data, want), want))) return json({ status: 'ready', title: row.source_title });
    if (await commonsPaused()) return json({ status: 'busy', until: commonsBusyUntil() });
    let d = null;
    try { d = await findDiagram(search, { headers: { 'user-agent': process.env.DIAGRAM_USER_AGENT || 'InkwellDiagramClient/1.0' }, exclude: row?.excluded || [], want, timeLimit: 25000, maxTries: 6 }); }
    catch (e) { notePaused(e); return json({ status: 'busy', until: e.until || Date.now() + 60000 }); }
    if (!d) { await db('diagrams', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { key, query: search, status: 'none', updated_at: new Date().toISOString() } }); return json({ status: 'none' }); }
    await saveDiagram(key, search, d, 'auto', row?.excluded);
    return json({ status: 'found', title: d.source.title, labels: d.parts.length });
  }
  if (action === 'drawing_status') { await db(`drawings?key=eq.${q(b.key)}`, { method: 'PATCH', body: { status: ['ok', 'blocked', 'pending'].includes(b.status) ? b.status : 'pending' } }); return json({ ok: true }); }
  if (action === 'gap_done') { await db(`visual_gaps?key=eq.${q(b.key)}`, { method: 'PATCH', body: { status: 'done' } }); return json({ ok: true }); }
  if (action === 'report_resolve') { await db(`reports?id=eq.${q(b.id)}`, { method: 'PATCH', body: { status: b.open ? 'open' : 'resolved' } }); return json({ ok: true }); }
  if (action === 'invite_delete') { await db(`invites?code=eq.${q(b.code)}`, { method: 'DELETE' }); return json({ ok: true }); }

  if (action === 'diagram_block') {
    // Reject the current file for this topic; the next request searches again without it.
    const [row] = await db(`diagrams?key=eq.${q(b.key)}&select=key,source_title,excluded`);
    if (!row) throw new HttpError(404, 'Unknown diagram.');
    const excluded = [...new Set([...(row.excluded || []), row.source_title].filter(Boolean))];
    await db(`diagrams?key=eq.${q(b.key)}`, { method: 'PATCH', body: { status: b.forever ? 'blocked' : 'none', data: null, size_bytes: 0, excluded, updated_at: new Date(0).toISOString() } });
    return json({ ok: true });
  }
  if (action === 'diagram_pin') {
    const key = topicKey(b.topic);
    if (!key || !b.title) throw new HttpError(400, 'Enter a topic and a Wikimedia Commons file name.');
    const d = await fetchCommonsFile(b.title);
    const [row] = await db(`diagrams?key=eq.${q(key)}&select=excluded`);
    await saveDiagram(key, String(b.topic), d, 'pinned', row?.excluded || []);
    return json({ ok: true, key, parts: d.parts.length });
  }
  if (action === 'diagram_delete') { await db(`diagrams?key=eq.${q(b.key)}`, { method: 'DELETE' }); return json({ ok: true }); }

  if (action === 'provider_save') {
    const row = {};
    for (const k of PROVIDER_FIELDS) if (k in b) row[k] = b[k];
    if ('type' in row && !['openai', 'anthropic'].includes(row.type)) throw new HttpError(400, 'Type must be openai or anthropic.');
    for (const k of ['priority', 'price_in', 'price_out']) if (k in row) row[k] = +row[k] || 0;
    for (const k of ['max_concurrent', 'rpm']) if (k in row) row[k] = +row[k] > 0 ? Math.round(+row[k]) : null;
    if ('weight' in row) row.weight = Math.max(1, Math.min(100, Math.round(+row.weight || 1)));
    if ('roles' in row) row.roles = (Array.isArray(row.roles) ? row.roles : []).filter(r => ['lesson', 'vision', 'helper', 'check'].includes(r));
    if ('cooldown_until' in row && row.cooldown_until !== null) delete row.cooldown_until; // only clearing it (Wake up) is allowed
    if (typeof row.extra === 'string') { try { row.extra = row.extra.trim() ? JSON.parse(row.extra) : null; } catch { throw new HttpError(400, 'Extra JSON is not valid.'); } }
    if (b.api_key === null) row.api_key_enc = null;               // remove the key
    else if (b.api_key) row.api_key_enc = encrypt(String(b.api_key).trim()); // new key; empty keeps the old one
    if (b.id) {
      await db(`providers?id=eq.${q(b.id)}`, { method: 'PATCH', body: row });
      return json({ ok: true, id: b.id });
    }
    for (const k of ['name', 'type', 'base_url', 'model']) if (!row[k]) throw new HttpError(400, `Missing ${k.replace('_', ' ')}.`);
    const [created] = await db('providers', { method: 'POST', prefer: 'return=representation', body: row });
    return json({ ok: true, id: created.id });
  }
  if (action === 'provider_delete') { await db(`providers?id=eq.${q(b.id)}`, { method: 'DELETE' }); return json({ ok: true }); }
  if (action === 'provider_test') {
    const [p] = await db(`providers?id=eq.${q(b.id)}&select=*`);
    if (!p) throw new HttpError(404, 'Unknown model.');
    const key = decrypt(p.api_key_enc), t0 = Date.now();
    const res = p.type === 'anthropic'
      ? await fetch(p.base_url.replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1/messages', { method: 'POST', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: p.model, max_tokens: 20, messages: [{ role: 'user', content: 'Say: ready' }] }) })
      : await fetch(p.base_url.replace(/\/+$/, '') + '/chat/completions', { method: 'POST', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ model: p.model, max_tokens: 20, messages: [{ role: 'user', content: 'Say: ready' }] }) });
    const text = await res.text();
    return json({ ok: res.ok, ms: Date.now() - t0, status: res.status, detail: res.ok ? 'Model answered.' : text.slice(0, 300) });
  }
  if (action === 'settings_save') {
    for (const [key, value] of Object.entries(b)) {
      if (!['default_daily_quota', 'signup_open', 'currency', 'fx_rate'].includes(key)) continue;
      const v = key === 'signup_open' ? !!value : key === 'currency' ? (value === 'INR' ? 'INR' : 'USD') : key === 'fx_rate' ? Math.max(0, +value || 0) : Math.max(0, Math.round(+value || 0));
      await db('settings', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { key, value: v } });
    }
    return json({ ok: true });
  }
  throw new HttpError(404, 'Unknown action.');
});
