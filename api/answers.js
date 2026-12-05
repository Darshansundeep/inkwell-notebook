// POST /api/answers               {question, response, topic, subject, kind, pictures, notebookId} -> {id, repeat}
// POST /api/answers?action=rate   {id, rating: 1 | -1, note}
// A question asked again soon after a similar one (same learner, within 2 hours) is marked as a repeat:
// a sign the first answer didn't work.
import { handle, json, currentUser, db, q, readJSON, HttpError } from './_lib.js';

const STOP = new Set('a an the of to in on is are was were be how what why when where which who does do did can could would should will i me my you your it its this that and or for with about from please explain tell show teach again me us'.split(' '));
const words = t => new Set(String(t || '').toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(w => w.replace(/s$/, '')));
function similar(a, b) {
  const A = words(a), B = words(b);
  if (A.size < 1 || B.size < 1) return false;
  let both = 0; for (const w of A) if (B.has(w)) both++;
  return both / Math.min(A.size, B.size) >= 0.75 && both >= 1;
}
const cut = (v, n) => (v == null ? null : String(v).slice(0, n));

export const POST = handle(async request => {
  const { profile } = await currentUser(request);
  const action = new URL(request.url).searchParams.get('action');
  const b = await readJSON(request);
  if (action === 'rate') {
    const rating = +b.rating === 1 ? 1 : +b.rating === -1 ? -1 : null;
    if (!b.id) throw new HttpError(400, 'Missing answer.');
    await db(`answer_log?id=eq.${q(b.id)}&user_id=eq.${q(profile.id)}`, { method: 'PATCH', body: { rating, ...(b.note != null ? { rating_note: cut(b.note, 300) } : {}) } });
    return json({ ok: true });
  }
  const question = cut(b.question, 600), kind = ['lesson', 'answer', 'hint', 'drawing', 'review'].includes(b.kind) ? b.kind : 'lesson';
  // A repeat: a similar question (or the same topic, asked as a new lesson) in the last 2 hours.
  let repeatOf = null;
  if (kind === 'lesson' && (question || b.topic)) {
    const since = new Date(Date.now() - 2 * 3600e3).toISOString();
    const recent = await db(`answer_log?user_id=eq.${q(profile.id)}&kind=eq.lesson&at=gte.${q(since)}&select=id,question,topic,repeat_of,repeats&order=at.desc&limit=15`).catch(() => []);
    const hit = recent.find(r => (question && r.question && !/^\(handwritten/.test(question) && similar(question, r.question)) || (b.topic && r.topic && String(b.topic).toLowerCase() === String(r.topic).toLowerCase()));
    if (hit) {
      repeatOf = hit.repeat_of || hit.id;
      const [orig] = await db(`answer_log?id=eq.${q(repeatOf)}&select=repeats`).catch(() => [null]);
      await db(`answer_log?id=eq.${q(repeatOf)}`, { method: 'PATCH', body: { repeats: (orig?.repeats || 0) + 1 } }).catch(() => {});
    }
  }
  // Storage: page pictures are kept for 60 days (questions and answer text always stay).
  if (Math.random() < 0.03) {
    const old = new Date(Date.now() - 60 * 864e5).toISOString();
    db(`answer_log?at=lt.${q(old)}&pictures->snapshots=not.is.null`, { method: 'PATCH', body: { pictures: { labels: [], snapshots: null, pruned: true } } }).catch(() => {});
  }
  const [row] = await db('answer_log', { method: 'POST', prefer: 'return=representation', body: {
    user_id: profile.id, notebook_id: cut(b.notebookId, 60), kind, question, topic: cut(b.topic, 120), subject: cut(b.subject, 60),
    response: cut(b.response, 6000), repeat_of: repeatOf,
    // The pictures used, and small images of the answer's pages (what the learner saw), for the admin.
    pictures: { check: cut(b.check, 400) || undefined, labels: Array.isArray(b.pictures) ? b.pictures.slice(0, 6).map(p => cut(p, 160)) : [],
      snapshots: (Array.isArray(b.snapshots) ? b.snapshots : []).filter(x => typeof x === 'string' && /^data:image\/(jpeg|png);base64,/.test(x) && x.length < 400000).slice(0, 2) },
  } });
  return json({ id: row?.id, repeat: !!repeatOf });
});
