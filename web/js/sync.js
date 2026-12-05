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
  'inkwell.fbCount', 'inkwell.goal', 'inkwell.goalDays', 'inkwell.last', 'inkwell.reviewOffered', 'inkwell.reviews', 'inkwell.pin', 'inkwell.tour'];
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
    if (!listening) {
      listening = true;
      window.addEventListener('online', () => this.schedule(500));
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.push(); else this.refresh(); });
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
