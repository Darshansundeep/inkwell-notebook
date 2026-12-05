// GET  /api/drawing?q=giraffe     a saved drawing lesson for a subject (or null)
// GET  /api/drawing?popular=1     the most-used drawings, for "Popular to draw"
// POST /api/drawing {name, steps, score}   save a drawing the AI designed and checked
import { handle, json, currentUser, db, q, readJSON, HttpError } from './_lib.js';

export const drawingKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/^(a|an|the) /, '').replace(/s$/, '').replace(/ /g, '-').slice(0, 60);

export const GET = handle(async request => {
  await currentUser(request);
  const u = new URL(request.url);
  // "Popular to draw" lists only drawings an admin has approved (learners type the names themselves).
  if (u.searchParams.get('popular')) {
    const rows = await db('drawings?status=eq.ok&select=key,name,steps,uses&order=uses.desc,created_at.desc&limit=12');
    return json({ drawings: rows });
  }
  const key = drawingKey(u.searchParams.get('q'));
  if (!key) throw new HttpError(400, 'Missing subject.');
  // Asking for the exact same thing reuses a drawing even before approval (never a blocked one).
  const [row] = await db(`drawings?key=eq.${q(key)}&status=in.(ok,pending)&select=key,name,steps`);
  if (row) db(`drawings?key=eq.${q(key)}`, { method: 'PATCH', body: { uses: (await db(`drawings?key=eq.${q(key)}&select=uses`))[0]?.uses + 1 || 1 } }).catch(() => {});
  return json({ drawing: row || null });
});

export const POST = handle(async request => {
  const { profile } = await currentUser(request);
  const b = await readJSON(request);
  const key = drawingKey(b.name);
  if (!/^[\p{L}\p{N} '-]{1,40}$/u.test(String(b.name || '').trim())) throw new HttpError(400, 'Use letters and numbers for the drawing name.');
  if (!key || !Array.isArray(b.steps) || b.steps.length < 3 || b.steps.length > 8 || JSON.stringify(b.steps).length > 40000) throw new HttpError(400, 'Not a valid drawing.');
  if ((+b.score || 0) < 6) throw new HttpError(400, 'Only checked drawings are shared.');
  await db('drawings', { method: 'POST', prefer: 'resolution=ignore-duplicates', body: { key, name: String(b.name).slice(0, 40), steps: b.steps, score: +b.score, created_by: profile.id, status: 'pending' } });
  return json({ ok: true, key });
});
