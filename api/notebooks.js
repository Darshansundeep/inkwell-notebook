// Notebook sync for the hosted beta.
// GET  /api/notebooks?since=<cursor>  — what changed since the cursor (ids and times, no content)
// GET  /api/notebooks?ids=a,b,c       — the content of those notebooks and pages
// POST /api/notebooks {items:[...]}   — save changes; an older copy never replaces a newer one
import { handle, json, currentUser, db, q, readJSON, HttpError } from './_lib.js';

const MAX_ITEM = 3_000_000, MAX_ITEMS = 6000, PAGE = 500;
const list = ids => ids.map(i => `"${String(i).replace(/["\\]/g, '')}"`).join(',');

export const GET = handle(async request => {
  const { profile } = await currentUser(request);
  const url = new URL(request.url);
  const ids = (url.searchParams.get('ids') || '').split(',').filter(Boolean).slice(0, 40);
  if (ids.length) {
    const rows = await db(`notebook_items?user_id=eq.${q(profile.id)}&id=in.(${encodeURIComponent(list(ids))})&select=id,kind,notebook_id,updated,deleted,enc,data`);
    return json({ items: rows });
  }
  const since = url.searchParams.get('since');
  const rows = await db(`notebook_items?user_id=eq.${q(profile.id)}${since ? `&changed_at=gt.${q(since)}` : ''}&select=id,kind,notebook_id,updated,deleted,changed_at&order=changed_at.asc&limit=${PAGE}`);
  return json({ items: rows.map(({ changed_at, ...r }) => r), cursor: rows.at(-1)?.changed_at || since || null, more: rows.length === PAGE });
});

export const POST = handle(async request => {
  const { profile } = await currentUser(request);
  const b = await readJSON(request);
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 60).filter(i => i?.id && (i.kind === 'notebook' || i.kind === 'page')).map(i => ({
    user_id: profile.id, id: String(i.id).slice(0, 60), kind: i.kind, notebook_id: i.notebook_id ? String(i.notebook_id).slice(0, 60) : null,
    updated: Math.max(0, Math.round(+i.updated || 0)), deleted: !!i.deleted, enc: i.enc === 'json' ? 'json' : 'gzip',
    data: i.deleted ? null : String(i.data ?? ''), size: i.deleted ? 0 : String(i.data ?? '').length, changed_at: new Date().toISOString(),
  }));
  if (items.some(i => i.size > MAX_ITEM)) throw new HttpError(413, 'A page is too large to save online.');
  if (!items.length) return json({ saved: [], older: [] });
  const have = await db(`notebook_items?user_id=eq.${q(profile.id)}&id=in.(${encodeURIComponent(list(items.map(i => i.id)))})&select=id,updated`);
  const theirs = new Map(have.map(r => [r.id, +r.updated]));
  const newer = items.filter(i => !theirs.has(i.id) || i.updated >= theirs.get(i.id));
  if (newer.some(i => !theirs.has(i.id))) {
    const [{ count } = { count: 0 }] = await db(`notebook_items?user_id=eq.${q(profile.id)}&select=count`).catch(() => [{ count: 0 }]);
    if (+count + newer.length > MAX_ITEMS) throw new HttpError(413, 'Online notebook space is full. Delete old notebooks to keep syncing.');
  }
  if (newer.length) await db('notebook_items', { method: 'POST', prefer: 'resolution=merge-duplicates', body: newer });
  return json({ saved: newer.map(i => i.id), older: items.filter(i => !newer.includes(i)).map(i => i.id) });
});
