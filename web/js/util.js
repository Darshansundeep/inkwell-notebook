export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
// crypto.randomUUID needs a secure context, which plain http on the LAN is not.
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const rand = (a, b) => a + Math.random() * (b - a);

export function debounce(fn, ms) {
  let t = null, args = null;
  const d = (...a) => { args = a; clearTimeout(t); t = setTimeout(() => { t = null; fn(...args); }, ms); };
  d.flush = () => { if (t) { clearTimeout(t); t = null; fn(...args); } };
  return d;
}

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}

let toastTimer;
export function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}

const SKEY = 'inkwell.settings';
const DEFAULTS = {
  aiColor: '#1f4fbf', speed: 'auto', writeEffect: 'fade', font: 'felix', narrate: false, fingerMode: 'auto',
  providerId: '', writeQuestion: true,
};
export const settings = {
  _v: null,
  all() { return this._v ||= { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SKEY) || '{}') }; },
  get(k) { return this.all()[k]; },
  set(k, v) { this.all()[k] = v; localStorage.setItem(SKEY, JSON.stringify(this._v)); },
};

// Accounts made with a plain username are stored with a placeholder address; show just the username.
export const showLogin = e => String(e || '').replace(/@users\.inkwell-notebook\.app$/i, '');

export function fmtDate(t) {
  const d = new Date(t), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
