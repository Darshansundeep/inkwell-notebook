// Hosted beta: keeps the learner's profile, memories and learning record on the Inkwell server, so they
// follow the learner to every device. Changes are kept on the device first and sent a few seconds later
// (and retried when the connection comes back). Self-hosted copies don't use this.
import { account } from './account.js';
import { store, useDatabase } from './store.js';
import { profile, memories, changed } from './profile.js';
import { learnlog } from './learnlog.js';

const PEND = 'inkwell.sync.pending', OWNER = 'inkwell.sync.owner';
// Everything on this device that belongs to one learner (device settings like pen and writing speed stay shared).
const USER_KEYS = ['inkwell.profile', 'inkwell.memories', 'inkwell.memories.deleted', 'inkwell.time', 'inkwell.stars', 'inkwell.sync.pending',
  'inkwell.fbCount', 'inkwell.goal', 'inkwell.goalDays', 'inkwell.last', 'inkwell.reviewOffered', 'inkwell.reviews', 'inkwell.pin', 'inkwell.tour',
  'inkwell.sync.nbdirty', 'inkwell.sync.nbcursor', 'inkwell.sync.nbinit'];
const TKEY = 'inkwell.time', SKEY = 'inkwell.stars', PKEY = 'inkwell.profile', MKEY = 'inkwell.memories', DKEY = 'inkwell.memories.deleted';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

let timer = null, pushing = false, active = false, applying = false, listening = false;

async function api(method, body) {
  const text = body ? JSON.stringify(body) : '';
  const r = await fetch('/api/learner', {
    method, cache: 'no-store', keepalive: text.length < 60000, // lets the last save finish when the app closes
    headers: { authorization: `Bearer ${await account.token()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: text } : {}),
  });
  if (!r.ok) throw new Error(`sync ${r.status}`);
  return r.json();
}

// Server state -> this device (without triggering another upload).
function apply(state) {
  if (!state) return;
  applying = true;
  try {
    const deleted = [...new Set([...memories.deleted(), ...(state.deleted || [])])];
    write(DKEY, deleted.slice(-400));
    const gone = new Set(deleted), byId = new Map();
    for (const m of [...(state.memories || []), ...memories.list()]) if (m?.id && !gone.has(m.id)) byId.set(m.id, m);
    memories.save([...byId.values()].sort((a, b) => (a.at || 0) - (b.at || 0)), { silent: true });
    const local = profile.get();
    if (state.profile && (!local || (+state.profile_at || 0) > (+local.updatedAt || 0))) profile.set({ ...state.profile, updatedAt: +state.profile_at || Date.now() }, { silent: true });
    const t = read(TKEY, {});
    for (const [k, v] of Object.entries(state.times || {})) t[k] = Math.max(+t[k] || 0, +v || 0);
    write(TKEY, t);
    localStorage.setItem(SKEY, String(Math.max(learnlog.stars(), +state.stars || 0)));
  } finally { applying = false; }
}

export const sync = {
  get active() { return active; },

  // Called once after sign-in. A different learner on this device gets their own data, not the last one's.
  async start(userId) {
    if (!account.hosted || !userId) return;
    const owner = localStorage.getItem(OWNER);
    if (active && owner === userId) return this.refresh();
    if (owner !== userId) {
      // Put the previous learner's things aside (kept on this device for when they sign in again)
      // and bring back this learner's, if they have used this device before.
      if (owner) {
        const bundle = {};
        for (const k of USER_KEYS) { const v = localStorage.getItem(k); if (v != null) bundle[k] = v; localStorage.removeItem(k); }
        write('inkwell.user.' + owner, bundle);
      }
      const mine = read('inkwell.user.' + userId, null);
      if (mine) { for (const [k, v] of Object.entries(mine)) localStorage.setItem(k, v); localStorage.removeItem('inkwell.user.' + userId); }
      localStorage.setItem(OWNER, userId);
    }
    // Notebooks and pages: one database per learner. The first learner keeps the original one.
    const dbs = read('inkwell.sync.dbs', {});
    if (!dbs[userId]) { dbs[userId] = Object.values(dbs).includes('inkwell') ? 'inkwell-' + userId : 'inkwell'; write('inkwell.sync.dbs', dbs); }
    useDatabase(dbs[userId]);
    active = true;
    try {
      const { state, log } = await api('GET');
      apply(state);
      const have = new Set((await learnlog.list()).map(e => e.id));
      for (const e of log || []) if (!have.has(e.id)) await store.addLog(e).catch(() => {});
      // First time on the server: send everything this device already has.
      if (!state) write(PEND, (await learnlog.list()).map(e => e.id));
    } catch (e) { console.warn('learner sync: pull failed', e); }
    changed('synced');
    this.schedule(500);
    await nbsync.start();   // notebooks first, so a new device does not make an empty one of its own
    if (!listening) {
      listening = true;
      window.addEventListener('online', () => this.schedule(500));
      window.addEventListener('online', () => nbsync.schedule(500));
      document.addEventListener('visibilitychange', () => { if (document.hidden) { this.push(); nbsync.push(); } else { this.refresh(); nbsync.pull(); } });
      window.addEventListener('pagehide', () => { this.push(); nbsync.push(); });
    }
  },

  async refresh() {
    if (!active) return;
    try { apply((await api('GET')).state); changed('synced'); } catch { /* offline: try later */ }
  },

  note(detail) {
    if (!active || applying) return;
    if (detail?.what === 'log' && detail.entry?.id) write(PEND, [...read(PEND, []), detail.entry.id].slice(-2000));
    if (detail?.what !== 'synced') this.schedule(detail?.what === 'time' ? 20000 : 2500);
  },

  schedule(ms) { clearTimeout(timer); timer = setTimeout(() => this.push(), ms); },

  async push() {
    if (!active || pushing) return;
    pushing = true;
    try {
      const pend = read(PEND, []);
      const want = new Set(pend.slice(0, 500));
      const log = want.size ? (await learnlog.list()).filter(e => want.has(e.id)) : [];
      const p = profile.get();
      const { state } = await api('POST', {
        profile: p, profileAt: p?.updatedAt || 0, memories: memories.list(), deleted: memories.deleted(),
        times: read(TKEY, {}), stars: learnlog.stars(), log,
      });
      write(PEND, read(PEND, []).filter(id => !want.has(id)));
      apply(state);
      if (read(PEND, []).length) this.schedule(1000);
    } catch (e) { console.warn('learner sync: push failed, will retry', e); this.schedule(30000); }
    finally { pushing = false; }
  },
};

window.addEventListener('inkwell:learner', e => sync.note(e.detail));

// ---------------------------------------------------------------- notebooks and pages
// Each changed notebook or page is compressed and sent a few seconds after the change. On start and
// whenever the app comes back to the front, only what changed on other devices is fetched. If the same
// page was changed on two devices, the later change wins.
const NBD = 'inkwell.sync.nbdirty', NBC = 'inkwell.sync.nbcursor', NBI = 'inkwell.sync.nbinit';
let nbTimer = null, nbPushing = false, nbPulling = false, nbActive = false;

async function nbApi(method, query = '', body) {
  const r = await fetch('/api/notebooks' + query, { method, cache: 'no-store', keepalive: !!body && JSON.stringify(body).length < 60000,
    headers: { authorization: `Bearer ${await account.token()}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!r.ok) throw new Error(`notebook sync ${r.status}`);
  return r.json();
}
async function pack(text) {
  if (typeof CompressionStream === 'undefined') return { enc: 'json', data: text };
  const buf = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return { enc: 'gzip', data: btoa(bin) };
}
async function unpack(enc, data) {
  if (enc === 'json') return data;
  const bin = atob(data), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

export const nbsync = {
  dirty() { return read(NBD, {}); },
  mark(kind, id, deleted) {
    if (!nbActive || !id) return;
    const d = this.dirty(); d[id] = { kind, deleted: !!deleted, v: Date.now() }; write(NBD, d);
    this.schedule(1500);
  },
  schedule(ms) { clearTimeout(nbTimer); nbTimer = setTimeout(() => this.push(), ms); },

  async start() {
    nbActive = true;
    await this.pull();
    // First time on this device for this learner: send everything that is here already.
    if (!localStorage.getItem(NBI)) {
      const d = this.dirty(), now = Date.now();
      for (const nb of await store.listNotebooks()) d[nb.id] ??= { kind: 'notebook', v: now };
      for (const id of await store.allPageIds()) d[id] ??= { kind: 'page', v: now };
      write(NBD, d); localStorage.setItem(NBI, '1');
    }
    this.schedule(1500);
  },

  async push() {
    if (!nbActive || nbPushing || !navigator.onLine) return;
    const all = Object.entries(this.dirty()).sort((a, b) => b[1].v - a[1].v);   // newest change first
    if (!all.length) return;
    nbPushing = true;
    try {
      let items = [], size = 0;
      const send = async () => {
        if (!items.length) return;
        const sent = items; items = []; size = 0;
        const r = await nbApi('POST', '', { items: sent.map(({ v, ...i }) => i) });
        const d = this.dirty();
        for (const i of sent) if (d[i.id]?.v === i.v && (r.saved.includes(i.id) || r.older.includes(i.id))) delete d[i.id];
        write(NBD, d);
      };
      for (const [id, e] of all) {
        const rec = e.deleted ? null : e.kind === 'page' ? await store.getPage(id) : await store.getNotebook(id);
        const item = { id, kind: e.kind, v: e.v, updated: rec?.syncAt || e.v, deleted: !rec };
        if (rec) {
          const { thumb, ...rest } = rec;   // thumbnails are made again on each device
          Object.assign(item, { notebook_id: rec.notebookId || null }, await pack(JSON.stringify(rest)));
          if (item.data.length > 2900000) { console.warn('page too large to sync', id); continue; }
        }
        // While the app is being closed, one item per request: small enough for the browser to finish it
        // after the page has gone (keepalive requests are limited to about 64 KB).
        if (items.length >= (document.hidden ? 1 : 40) || size + (item.data?.length || 0) > 3200000) await send();
        items.push(item); size += item.data?.length || 0;
      }
      await send();
    } catch (e) { console.warn('notebook sync: push failed, will retry', e); this.schedule(30000); }
    finally { nbPushing = false; }
  },

  async pull() {
    if (!nbActive || nbPulling) return;
    nbPulling = true;
    const changedIds = [];
    try {
      let cursor = localStorage.getItem(NBC) || '', more = true;
      while (more) {
        const r = await nbApi('GET', cursor ? `?since=${encodeURIComponent(cursor)}` : '');
        const d = this.dirty(), need = [];
        for (const it of r.items) {
          const local = it.kind === 'page' ? await store.getPage(it.id) : await store.getNotebook(it.id);
          const mine = d[it.id];
          if (mine && (local?.syncAt || mine.v) > +it.updated) continue;            // this device's change is newer
          if (it.deleted) {
            if (local) { if (it.kind === 'page') await store.deletePage(it.id, { remote: true }); else await store.deleteNotebook({ ...local, pageIds: [] }, { remote: true }); changedIds.push(it.id); }
          } else if (!local || (+local.syncAt || 0) < +it.updated) need.push(it.id);
          if (mine) { delete d[it.id]; write(NBD, d); }
        }
        for (let i = 0; i < need.length; i += 20) {
          const { items } = await nbApi('GET', `?ids=${encodeURIComponent(need.slice(i, i + 20).join(','))}`);
          for (const it of items) {
            if (!it.data) continue;
            const rec = { ...JSON.parse(await unpack(it.enc, it.data)), syncAt: +it.updated };
            if (it.kind === 'page') await store.putPage(rec, { remote: true }); else await store.putNotebook(rec, { remote: true });
            changedIds.push(it.id);
          }
        }
        cursor = r.cursor || cursor; more = r.more;
        if (cursor) localStorage.setItem(NBC, cursor);
      }
    } catch (e) { console.warn('notebook sync: pull failed', e); }
    finally { nbPulling = false; }
    if (changedIds.length) window.dispatchEvent(new CustomEvent('inkwell:remote', { detail: { ids: changedIds } }));
  },
};
window.addEventListener('inkwell:store', e => nbsync.mark(e.detail.kind, e.detail.id, e.detail.deleted));
