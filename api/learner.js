// GET  /api/learner  — this learner's profile, memories and learning record (for a new device).
// POST /api/learner  — merge this device's changes in; returns the merged state.
import { handle, json, currentUser, db, q, readJSON, HttpError } from './_lib.js';

const MAX_MEMORIES = 80, MAX_LOG_PUSH = 500;

export async function loadLearner(userId, { logLimit = 5000 } = {}) {
  const [[state], log] = await Promise.all([
    db(`learner_state?user_id=eq.${q(userId)}&select=*`),
    db(`learn_log?user_id=eq.${q(userId)}&select=id,at,kind,data&order=at.desc&limit=${logLimit}`),
  ]);
  return { state: state || null, log: log.reverse().map(r => ({ ...(r.data || {}), id: r.id, at: +r.at, kind: r.kind })) };
}

const clean = s => String(s ?? '').slice(0, 200);
export function mergeMemories(a = [], b = [], deleted = []) {
  const gone = new Set(deleted), byId = new Map();
  for (const m of [...a, ...b]) if (m?.id && m.note && !gone.has(m.id)) byId.set(m.id, { id: String(m.id).slice(0, 40), note: clean(m.note), source: clean(m.source).slice(0, 20), at: +m.at || 0 });
  return [...byId.values()].sort((x, y) => x.at - y.at).slice(-MAX_MEMORIES);
}

export async function saveLearnerState(userId, cur, patch) {
  const deleted = [...new Set([...(cur?.deleted || []), ...(patch.deleted || [])].map(String))].slice(-400);
  const times = { ...(cur?.times || {}) };
  for (const [k, v] of Object.entries(patch.times || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(k)) times[k] = Math.max(+times[k] || 0, Math.min(86400, +v || 0));
  const takeProfile = patch.profile && typeof patch.profile === 'object' && (+patch.profileAt || 0) >= (+cur?.profile_at || 0);
  const row = {
    user_id: userId,
    profile: takeProfile ? patch.profile : cur?.profile ?? null,
    profile_at: takeProfile ? +patch.profileAt || Date.now() : +cur?.profile_at || 0,
    memories: mergeMemories(cur?.memories, patch.memories, deleted),
    deleted, times,
    stars: Math.max(+cur?.stars || 0, +patch.stars || 0),
    updated_at: new Date().toISOString(),
  };
  if (JSON.stringify(row.profile || {}).length > 20000) throw new HttpError(413, 'Profile too large.');
  await db('learner_state', { method: 'POST', prefer: 'resolution=merge-duplicates', body: row });
  return row;
}

export const GET = handle(async request => {
  const { profile } = await currentUser(request);
  return json(await loadLearner(profile.id));
});

export const POST = handle(async request => {
  const { profile } = await currentUser(request);
  const b = await readJSON(request);
  const log = (Array.isArray(b.log) ? b.log : []).slice(0, MAX_LOG_PUSH).filter(e => e?.id && e.kind).map(e => {
    const { id, at, kind, ...data } = e;
    const s = JSON.stringify(data);
    return { user_id: profile.id, id: String(id).slice(0, 40), at: +at || Date.now(), kind: String(kind).slice(0, 20), data: s.length > 4000 ? {} : data };
  });
  if (log.length) await db('learn_log', { method: 'POST', prefer: 'resolution=ignore-duplicates', body: log });
  const [cur] = await db(`learner_state?user_id=eq.${q(profile.id)}&select=*`);
  const row = await saveLearnerState(profile.id, cur, b);
  return json({ state: row, saved: log.length });
});
