// POST /api/report  — "Something's wrong" from a learner or parent.
// A report about a picture makes the AI check that diagram again next time; two set it aside so a new
// one is found. Everything is listed for the admin under Reports.
import { handle, json, currentUser, db, q, readJSON, HttpError } from './_lib.js';
import { topicKey } from './diagram.js';

export const POST = handle(async request => {
  const { profile } = await currentUser(request);
  const b = await readJSON(request);
  const kind = ['picture', 'label', 'explanation', 'age', 'other'].includes(b.kind) ? b.kind : 'other';
  const cut = (v, n) => (v == null ? null : String(v).slice(0, n));
  const diagramKey = b.diagram ? topicKey(b.diagram) : null;
  await db('reports', { method: 'POST', body: { user_id: profile.id, kind, note: cut(b.note, 600), question: cut(b.question, 600), answer: cut(b.answer, 4000), topic: cut(b.topic, 120), diagram_key: diagramKey, diagram_source: cut(b.source, 200) } });
  let action = 'noted';
  if (diagramKey && (kind === 'picture' || kind === 'label')) {
    const [row] = await db(`diagrams?key=eq.${q(diagramKey)}&select=key,status,data,source_title,excluded`);
    if (row?.data && row.status !== 'pinned') {
      const reports = await db(`reports?diagram_key=eq.${q(diagramKey)}&status=eq.open&kind=in.(picture,label)&select=id`);
      if (reports.length >= 2 || kind === 'picture') {
        // Set aside: this file is excluded and the topic is searched again next time.
        await db(`diagrams?key=eq.${q(diagramKey)}`, { method: 'PATCH', body: { status: 'none', data: null, excluded: [...new Set([...(row.excluded || []), row.source_title].filter(Boolean))], updated_at: new Date(0).toISOString() } });
        action = 'replaced';
      } else {
        // Check every label again the next time it is used.
        await db(`diagrams?key=eq.${q(diagramKey)}`, { method: 'PATCH', body: { data: { ...row.data, verified: null } } });
        action = 'rechecked';
      }
    }
  }
  return json({ ok: true, action });
});
