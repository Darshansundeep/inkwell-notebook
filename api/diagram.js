// GET /api/diagram?q=human heart  — a real textbook diagram for a topic, as Inkwell ink.
// Looks in the shared cache first; otherwise finds one on Wikimedia Commons, converts it and saves it.
import { handle, json, currentUser, db, rpc, HttpError, q, getSettings, readJSON } from './_lib.js';
import { findDiagram, convertSvg, diagramFit, goodEnough, BusyError, setCommonsBusyUntil } from '../web/js/realdiagram.js';

const UA = { 'user-agent': process.env.DIAGRAM_USER_AGENT || 'InkwellDiagramClient/1.0' };
const RETRY_NONE_AFTER = 7 * 864e5; // try again a week after finding nothing

export const topicKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => !['the', 'a', 'an', 'of', 'diagram'].includes(w)).join('-').slice(0, 80);

export async function saveDiagram(key, query, d, status = 'auto', excluded) {
  const data = { w: d.w, h: d.h, strokes: d.strokes, hatch: d.hatch, parts: d.parts, ...(d.checkedAt ? { checkedAt: d.checkedAt } : {}), ...(d.verified ? { verified: d.verified } : {}) };
  const row = {
    key, query, status, data, size_bytes: JSON.stringify(data).length, updated_at: new Date().toISOString(),
    source_title: d.source?.title || null, source_page: d.source?.page || null, license: d.source?.license || null,
    license_url: d.source?.licenseUrl || null, author: d.source?.author || null,
    ...(excluded ? { excluded } : {}),
  };
  await db('diagrams', { method: 'POST', prefer: 'resolution=merge-duplicates', body: row });
  return row;
}

export const publicDiagram = r => r && r.data ? { ...r.data, source: { title: r.source_title, page: r.source_page, license: r.license, licenseUrl: r.license_url, author: r.author } } : null;

// Converts one specific Commons file (used when the admin pins a diagram).
export async function fetchCommonsFile(title) {
  const t = String(title).replace(/^File:/i, '').trim();
  const api = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent('File:' + t)}&prop=imageinfo&iiprop=url|mime|extmetadata&iiextmetadatafilter=LicenseShortName|Artist|LicenseUrl&format=json`;
  const info = await (await fetch(api, { headers: UA })).json();
  const ii = Object.values(info.query?.pages || {})[0]?.imageinfo?.[0];
  if (!ii || ii.mime !== 'image/svg+xml') throw new HttpError(400, 'That file was not found, or it is not an SVG diagram.');
  const strip = v => String(v?.value || '').replace(/<[^>]+>/g, '').trim();
  const d = convertSvg(await (await fetch(ii.url, { headers: UA })).text());
  if (!d) throw new HttpError(400, 'That diagram could not be converted.');
  return { ...d, source: { title: t, page: ii.descriptionurl, license: strip(ii.extmetadata?.LicenseShortName), licenseUrl: strip(ii.extmetadata?.LicenseUrl), author: strip(ii.extmetadata?.Artist).slice(0, 120) } };
}

// When Wikimedia asks us to pause, every server instance pauses until then (saved in settings).
export async function commonsPaused() {
  const until = +(await getSettings().catch(() => ({}))).wikimedia_busy_until || 0;
  setCommonsBusyUntil(until);
  return until > Date.now();
}
export const notePaused = e => e instanceof BusyError && e.until > Date.now() + 30000
  ? db('settings', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { key: 'wikimedia_busy_until', value: e.until } }).catch(() => {}) : null;

export const GET = handle(async request => {
  await currentUser(request);
  const query = (new URL(request.url).searchParams.get('q') || '').trim().slice(0, 120);
  const key = topicKey(query);
  if (!key) throw new HttpError(400, 'Missing topic.');

  const want = (new URL(request.url).searchParams.get('labels') || '').split('|').map(s => s.trim()).filter(Boolean).slice(0, 8);
  const [row] = await db(`diagrams?key=eq.${q(key)}&select=*`);
  if (row?.status === 'blocked') return json({ diagram: null });
  if (row?.data && row.status !== 'none') {
    // A saved diagram that labels few of the parts lessons explain gets one more search (at most weekly);
    // a better-labelled one replaces it. Pinned diagrams are the admin's choice and are kept.
    const fit = diagramFit(row.data, want), checked = +row.data.checkedAt || 0;
    const poor = !goodEnough(fit, want) || (want.length >= 3 && fit.matched < 0.5);
    if (row.status === 'auto' && want.length >= 3 && poor && Date.now() - checked > RETRY_NONE_AFTER && !(await commonsPaused())) {
      const better = await findDiagram(query, { headers: UA, exclude: row.excluded || [], timeLimit: 9000, want }).catch(e => { notePaused(e); return null; });
      const bf = better && diagramFit(better, want);
      if (better && bf.score > fit.score + 1) {
        const saved = await saveDiagram(key, query, { ...better, checkedAt: Date.now() }, 'auto', row.excluded);
        rpc('diagram_used', { p_key: key }).catch(() => {});
        return json({ diagram: publicDiagram(saved) });
      }
      await db(`diagrams?key=eq.${q(key)}`, { method: 'PATCH', body: { data: { ...row.data, checkedAt: Date.now() } } }).catch(() => {});
      // A saved diagram that labels too little of this lesson is not shown: the lesson gets its fallback drawing.
      if (!goodEnough(fit, want)) return json({ diagram: null });
    }
    rpc('diagram_used', { p_key: key }).catch(() => {});
    return json({ diagram: publicDiagram(row) });
  }
  if (row?.status === 'none' && Date.now() - new Date(row.updated_at).getTime() < RETRY_NONE_AFTER) return json({ diagram: null });

  if (await commonsPaused()) return json({ diagram: null, busy: true });
  let timedOut = false;
  const d = await findDiagram(query, { headers: UA, exclude: row?.excluded || [], timeLimit: 12000, want }).catch(e => { timedOut = true; notePaused(e); return null; });
  if (!d) {
    // Remember "nothing found" only when Commons actually answered; a slow or busy moment is retried next time.
    if (!timedOut) await db('diagrams', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { key, query, status: 'none', updated_at: new Date().toISOString() } });
    return json({ diagram: null });
  }
  const saved = await saveDiagram(key, query, d, 'auto', row?.excluded);
  rpc('diagram_used', { p_key: key }).catch(() => {});
  return json({ diagram: publicDiagram(saved) });
});

// POST /api/diagram  {q, verdicts: {partName: true|false}, topicOk, source}
// Saves the AI check of a diagram's labels so every learner gets the checked version. A diagram on the
// wrong subject is set aside (its file is excluded) and the topic is searched again later.
export const POST = handle(async request => {
  await currentUser(request);
  const b = await readJSON(request);
  const key = topicKey(String(b.q || '').slice(0, 120));
  if (!key) throw new HttpError(400, 'Missing topic.');
  const [row] = await db(`diagrams?key=eq.${q(key)}&select=*`);
  if (!row?.data || (b.source && row.source_title !== b.source)) return json({ ok: false });
  if (row.status === 'pinned' && b.topicOk === false) return json({ ok: false }); // the admin's choice stands
  if (b.topicOk === false) {
    await db(`diagrams?key=eq.${q(key)}`, { method: 'PATCH', body: { status: 'none', data: null, excluded: [...new Set([...(row.excluded || []), row.source_title].filter(Boolean))], updated_at: new Date(0).toISOString() } });
    return json({ ok: true });
  }
  const verified = { ...(row.data.verified || {}) };
  for (const [k, v] of Object.entries(b.verdicts || {}).slice(0, 40)) if (typeof v === 'boolean') verified[String(k).slice(0, 80)] = v;
  await db(`diagrams?key=eq.${q(key)}`, { method: 'PATCH', body: { data: { ...row.data, verified } } });
  return json({ ok: true });
});
