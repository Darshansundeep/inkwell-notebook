// POST /api/gap {topic, source, note} — a lesson picture came from a weaker source; counted per topic.
import { handle, json, currentUser, db, q, readJSON } from './_lib.js';

const SOURCES = ['ai drawing', 'ai drawing (not checked)', 'replaced by chart', 'lesson points', 'no picture'];
export const POST = handle(async request => {
  await currentUser(request);
  const b = await readJSON(request);
  const topic = String(b.topic || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const key = topic.toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const source = SOURCES.includes(b.source) ? b.source : null;
  if (!key || !source) return json({ ok: false });
  const [row] = await db(`visual_gaps?key=eq.${q(key)}&select=key,count,sources,status`);
  const sources = { ...(row?.sources || {}), [source]: ((row?.sources || {})[source] || 0) + 1 };
  const body = { key, topic, count: (row?.count || 0) + 1, sources, last_at: new Date().toISOString(), ...(b.note ? { last_note: String(b.note).slice(0, 200) } : {}), ...(row?.status === 'done' ? { status: 'open' } : {}) };
  await db('visual_gaps', { method: 'POST', prefer: 'resolution=merge-duplicates', body });
  return json({ ok: true });
});
