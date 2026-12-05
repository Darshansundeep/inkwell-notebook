// Inkwell admin panel: models and keys, users and quotas, invites, settings, usage and cost.
import { $, $$, h, toast, fmtDate, showLogin as loginName } from './util.js';
import { account } from './account.js';
import { CURRICULUM } from './curriculum.js';
import { checkDiagram } from './verify.js';

let cur = { currency: 'USD', fx: 1 };
const money = v => {
  const x = (+v || 0) * (cur.currency === 'INR' ? cur.fx : 1), sym = cur.currency === 'INR' ? '₹' : '$';
  return `${sym}${x.toFixed(x && x < 1 ? (cur.currency === 'INR' ? 2 : 4) : 2)}`;
};
const loadCurrency = async () => {
  const s = await api('settings');
  cur = { currency: s.currency === 'INR' && +s.fx_rate > 0 ? 'INR' : 'USD', fx: +s.fx_rate || 1 };
};
const tokens = v => { v = +v || 0; return v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : v.toLocaleString(); };
const n = v => (+v || 0).toLocaleString();

async function api(action, body) {
  const token = await account.token();
  if (!token) { showLogin('Please sign in again.'); throw new Error('signed out'); }
  const r = await fetch(`/api/admin?action=${action}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { account.signOut(); showLogin('Please sign in again.'); }
  if (!r.ok) throw new Error(j.error?.message || `Error ${r.status}`);
  return j;
}
const run = fn => async (...a) => { try { await fn(...a); } catch (e) { if (e.message !== 'signed out') toast(e.message, 6000); } };

// ---------------------------------------------------------------- sign in

function showLogin(msg) {
  $('#a-main').classList.add('hidden');
  $('#a-login').classList.remove('hidden');
  $('#a-msg').textContent = msg || '';
}
$('#a-login-form').onsubmit = async e => {
  e.preventDefault();
  try {
    await account.login($('#a-email').value.trim(), $('#a-pass').value);
    const me = await account.me();
    if (me?.role !== 'admin') { account.signOut(); throw new Error('This account is not an admin.'); }
    $('#a-pass').value = '';
    start();
  } catch (err) { $('#a-msg').textContent = err.message; }
};
$('#a-signout').onclick = () => { account.signOut(); showLogin(); };

// ---------------------------------------------------------------- tabs

const TABS = { overview, models, users, invites, settingsTab, diagrams, reports, answers };
let tab = 'overview';
$$('#a-tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
function render() {
  $$('#a-tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $('#a-body').replaceChildren(h('p', { class: 'lead' }, 'Loading…'));
  run(TABS[tab === 'settings' ? 'settingsTab' : tab])();
}

// Tables never scroll sideways: each cell is labelled with its column, and a table that doesn't fit
// its space is shown as a list of cards instead (checked again when the screen turns or resizes).
function fitTables() {
  // Tables in pop-ups get the same treatment.
  for (const t of $$('#a-dlg table.a-table')) if (!t.parentElement.classList.contains('a-table-wrap')) { const w = h('div', { class: 'a-table-wrap flat' }); t.replaceWith(w); w.append(t); }
  for (const wrap of $$('#a-body .a-table-wrap, #a-dlg .a-table-wrap')) {
    const t = wrap.querySelector('table'); if (!t) continue;
    const heads = [...t.querySelectorAll('tr:first-child th')].map(th => th.textContent.trim());
    if (heads.length) for (const tr of t.querySelectorAll('tr')) [...tr.children].forEach((td, i) => { if (td.tagName === 'TD' && !td.hasAttribute('data-label')) td.dataset.label = heads[i] || ''; });
    wrap.classList.remove('cards');
    if (t.scrollWidth > wrap.clientWidth + 2) wrap.classList.add('cards');
  }
}
new MutationObserver(() => requestAnimationFrame(fitTables)).observe(document.getElementById('a-body'), { childList: true, subtree: true });
new MutationObserver(() => requestAnimationFrame(fitTables)).observe(document.getElementById('a-dlg'), { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
new ResizeObserver(() => requestAnimationFrame(fitTables)).observe(document.getElementById('a-body'));

function tile(label, value, sub) { return h('div', { class: 'tile' }, h('span', {}, label), h('b', {}, value), sub ? h('small', {}, sub) : null); }

function barChart(days) {
  const NS = 'http://www.w3.org/2000/svg', W = 900, H = 200, pad = 28, max = Math.max(4, ...days.map(d => d.answers));
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'chart');
  const el = (t, a, text) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (text != null) e.textContent = text; svg.append(e); return e; };
  for (const v of [0, Math.round(max / 2), max]) { const y = H - 22 - (v / max) * (H - 22 - pad); el('line', { x1: pad, x2: W, y1: y, y2: y, class: 'grid' }); el('text', { x: pad - 6, y: y + 4, 'text-anchor': 'end', class: 'axis' }, v); }
  const band = (W - pad) / days.length, bw = Math.min(24, band * 0.6);
  days.forEach((d, i) => {
    const bh = (d.answers / max) * (H - 22 - pad), x = pad + band * i + (band - bw) / 2, y = H - 22 - bh;
    if (bh > 0) { const r = Math.min(4, bh); el('path', { class: 'bar', d: `M${x},${y + bh} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${y + bh} Z` }); }
    const hit = el('rect', { x: pad + band * i, y: pad, width: band, height: H - 22 - pad, class: 'hit' });
    el('title', {}, `${d.day}: ${d.answers} answers, ${money(d.cost)}`); hit.append(svg.lastChild);
    if (i % 2 === days.length % 2 || i === days.length - 1) el('text', { x: pad + band * i + band / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis' }, d.day.slice(5));
  });
  return svg;
}

// ---------------------------------------------------------------- overview

async function overview() {
  const o = await api('overview');
  $('#a-body').replaceChildren(
    h('h2', {}, 'Overview'), h('p', { class: 'lead' }, 'Answers and model cost. Days are in UTC.'),
    h('div', { class: 'dash-tiles' },
      tile('Learners', n(o.users), `${n(o.activeToday)} active today`),
      tile('Answers today', n(o.answersToday), `${money(o.costToday)} model cost`),
      tile('Last 30 days', n(o.answers30), `${money(o.cost30)} · ${money(o.avgCost)} per answer`),
      tile('Failed answers', n(o.failed30), 'last 30 days')),
    h('div', { class: 'card' }, h('h3', {}, 'Answers per day, last 14 days'), barChart(o.days)),
    h('div', { class: 'card' }, h('h3', {}, 'By model, last 30 days'),
      o.byModel.length ? h('div', { class: 'a-table-wrap flat' }, h('table', { class: 'a-table' }, h('tr', {}, ...['Model', 'Answers', 'Tokens (in · out)', 'Cost'].map(t => h('th', {}, t))),
        ...o.byModel.map(m => h('tr', {}, h('td', {}, m.model), h('td', { class: 'num' }, n(m.answers)), h('td', { class: 'num' }, `${fmtTok(m.input)} · ${fmtTok(m.output)}`), h('td', { class: 'num' }, money(m.cost))))))
        : h('p', { class: 'hint' }, 'No answers yet.')));
}

// ---------------------------------------------------------------- models

const PRESETS = {
  Anthropic: { name: 'Claude', type: 'anthropic', base_url: 'https://api.anthropic.com', model: '' },
  OpenAI: { name: 'OpenAI', type: 'openai', base_url: 'https://api.openai.com/v1', model: '' },
  OpenRouter: { name: 'OpenRouter', type: 'openai', base_url: 'https://openrouter.ai/api/v1', model: '' },
  'Own vLLM': { name: 'DGX Spark (vLLM)', type: 'openai', base_url: 'https://', model: '' },
};

const fmtTok = v => v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : v >= 1e4 ? Math.round(v / 1e3) + 'k' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : String(v || 0);
const fmtCost = v => money(v);
async function models() {
  const list = await api('providers');
  const all = list.reduce((a, p) => ({ today: a.today + (p.tokens?.today.input || 0) + (p.tokens?.today.output || 0), month: a.month + (p.tokens?.month.input || 0) + (p.tokens?.month.output || 0), cost: a.cost + (p.tokens?.month.cost || 0) }), { today: 0, month: 0, cost: 0 });
  $('#a-body').replaceChildren(
    h('div', { class: 'a-row', style: { justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '6px' } },
      h('div', {}, h('h2', {}, 'Models'), h('p', { class: 'lead', style: { marginBottom: 0 } }, 'Requests go to the active models suited to them, lowest priority number first; same priority shares the load by weight. Rate-limited models rest, slow ones are skipped. Keys are encrypted and never shown again.')),
      h('button', { class: 'btn primary', onclick: () => editModel() }, 'Add model')),
    list.length ? h('div', { class: 'dash-tiles', style: { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', margin: '18px 0' } },
      tile('Tokens today', fmtTok(all.today), 'all models, input + output'), tile('Tokens, last 30 days', fmtTok(all.month), 'all models'), tile('Cost, last 30 days', fmtCost(all.cost), 'at the prices set per model')) : null,
    list.length ? h('div', { class: 'm-grid' }, ...list.map(modelCard))
      : h('div', { class: 'a-empty' }, 'No models yet. Add your Claude (Anthropic) key, or your own vLLM server, to let learners ask questions.'));
}

function modelCard(p) {
  const result = h('span', { class: 'hint' });
  const T = p.tokens || { today: {}, month: {} };
  const stat = (label, big, small) => h('div', { class: 'm-stat' }, h('span', {}, label), h('b', {}, big), small ? h('small', {}, small) : null);
  const roles = ROLE_NAMES.filter(([x]) => !p.roles?.length || p.roles.includes(x)).filter(([x]) => p.vision || (x !== 'vision' && x !== 'check'));
  const limits = [p.max_concurrent && `≤ ${p.max_concurrent} at once`, p.rpm && `≤ ${p.rpm}/min`, (p.weight || 1) > 1 && `weight ${p.weight}`].filter(Boolean);
  return h('div', { class: 'm-card' + (p.active ? '' : ' off') },
    h('div', { class: 'm-head' },
      h('div', { class: 'm-prio', title: 'Priority (lower goes first)' }, String(p.priority)),
      h('div', { class: 'm-title' }, h('b', {}, p.name), h('div', { class: 'hint' }, h('code', { class: 'code' }, p.model), ` · ${p.type === 'anthropic' ? 'Anthropic' : 'OpenAI-compatible'} · ${p.base_url}`)),
      h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: p.active, onchange: run(async e => {
        await api('provider_save', { id: p.id, active: e.target.checked }); toast(e.target.checked ? `${p.name} is on.` : `${p.name} is off.`); render();
      }) }), h('i'), h('span', {}, p.active ? 'On' : 'Off'))),
    healthCell(p),
    h('div', { class: 'm-stats' },
      stat('Today', fmtTok((T.today.input || 0) + (T.today.output || 0)), `${fmtTok(T.today.input)} in · ${fmtTok(T.today.output)} out`),
      stat('30 days', fmtTok((T.month.input || 0) + (T.month.output || 0)), `${fmtTok(T.month.input)} in · ${fmtTok(T.month.output)} out`),
      stat('Requests', (T.month.requests || 0).toLocaleString(), `${(T.today.requests || 0).toLocaleString()} today`),
      stat('Cost', fmtCost(T.month.cost), `${fmtCost(T.today.cost)} today`)),
    h('div', { class: 'm-meta' },
      ...(roles.length === ROLE_NAMES.length ? [h('span', { class: 'chip-soft' }, 'Used for everything')] : roles.map(([, n]) => h('span', { class: 'chip-soft' }, n))),
      ...limits.map(l => h('span', { class: 'chip-soft' }, l)),
      p.vision ? h('span', { class: 'chip-soft' }, 'Sees images') : null,
      h('span', { class: 'chip-soft' }, `$${p.price_in} / $${p.price_out} per 1M`),
      p.has_key ? h('span', { class: 'pill-status on' }, 'Key saved') : h('span', { class: 'pill-status off' }, 'No key')),
    h('div', { class: 'm-foot' },
      h('button', { class: 'btn sm', onclick: run(async e => { const btn = e.currentTarget; btn.disabled = true; result.textContent = 'testing…'; try { const r = await api('provider_test', { id: p.id }); result.textContent = r.ok ? `works · ${(r.ms / 1000).toFixed(1)} s` : `failed (${r.status})`; if (!r.ok) toast(r.detail, 8000); } finally { btn.disabled = false; } }) }, 'Test'),
      h('button', { class: 'btn sm', onclick: () => editModel(p) }, 'Edit'),
      result, h('div', { class: 'spacer' }),
      h('button', { class: 'btn sm ghost danger', onclick: run(async () => { if (!confirm(`Delete "${p.name}"?`)) return; await api('provider_delete', { id: p.id }); render(); }) }, 'Delete')));
}

const ROLE_NAMES = [['lesson', 'Lessons'], ['vision', 'Reading handwriting'], ['helper', 'Background jobs'], ['check', 'Diagram checks']];
function healthCell(p) {
  const hh = p.health || {};
  if (!p.active) return h('span', { class: 'hint' }, 'Off');
  const rest = hh.restingUntil ? h('div', {}, h('span', { class: 'pill-status bad' }, `Resting until ${new Date(hh.restingUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`), ' ',
    h('button', { class: 'btn sm ghost', onclick: run(async () => { await api('provider_save', { id: p.id, cooldown_until: null }); render(); }) }, 'Wake up')) : null;
  return h('div', { class: 'm-meta' }, rest || h('span', { class: 'pill-status on' }, hh.inFlight ? `Busy · ${hh.inFlight} now` : 'Ready'),
    h('span', { class: 'hint' }, `Last hour: ${hh.lastHour || 0} requests${hh.failed ? ` · ${hh.failed} failed` : ''}${hh.firstMs != null ? ` · first words in ${(hh.firstMs / 1000).toFixed(1)} s` : ''}`));
}

function editModel(p) {
  const dlg = $('#a-dlg'), isNew = !p;
  p = p || { name: '', type: 'anthropic', base_url: 'https://api.anthropic.com', model: '', vision: true, active: true, priority: 10, price_in: 0, price_out: 0, extra: null };
  const f = {};
  const field = (label, el) => h('label', { class: 'field' }, label, el);
  f.name = h('input', { value: p.name, required: true });
  f.type = h('select', {}, h('option', { value: 'anthropic', selected: p.type === 'anthropic' }, 'Anthropic'), h('option', { value: 'openai', selected: p.type === 'openai' }, 'OpenAI-compatible (OpenAI, vLLM, Ollama, OpenRouter…)'));
  f.base_url = h('input', { value: p.base_url, required: true, autocapitalize: 'off', spellcheck: 'false' });
  f.model = h('input', { value: p.model, required: true, autocapitalize: 'off', spellcheck: 'false', placeholder: 'exact model name' });
  f.api_key = h('input', { type: 'password', autocomplete: 'off', placeholder: p.has_key ? '•••••• saved (type to replace)' : 'paste the API key' });
  f.priority = h('input', { type: 'number', value: p.priority, min: 0 });
  f.price_in = h('input', { type: 'number', value: p.price_in, step: 'any', min: 0 });
  f.price_out = h('input', { type: 'number', value: p.price_out, step: 'any', min: 0 });
  f.vision = h('input', { type: 'checkbox', checked: p.vision });
  f.active = h('input', { type: 'checkbox', checked: p.active });
  f.extra = h('input', { value: p.extra ? JSON.stringify(p.extra) : '', placeholder: '{"top_p": 0.9}', autocapitalize: 'off', spellcheck: 'false' });
  f.max_concurrent = h('input', { type: 'number', min: 0, value: p.max_concurrent || '', placeholder: 'no limit' });
  f.rpm = h('input', { type: 'number', min: 0, value: p.rpm || '', placeholder: 'no limit' });
  f.weight = h('input', { type: 'number', min: 1, max: 100, value: p.weight || 1 });
  const roles = p.roles?.length ? p.roles : ROLE_NAMES.map(([r]) => r);
  f.roles = ROLE_NAMES.map(([r, n]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: r, checked: roles.includes(r) }), n));
  const form = h('form', { method: 'dialog' },
    h('h3', {}, isNew ? 'Add model' : 'Edit model'),
    isNew ? h('div', { class: 'preset-row' }, ...Object.entries(PRESETS).map(([k, v]) => h('button', { type: 'button', class: 'chip', onclick: () => { for (const key in v) if (f[key]) f[key].value = v[key]; } }, k))) : null,
    h('div', { class: 'grid2' }, field('Name', f.name), field('API type', f.type)),
    field('Base URL', f.base_url), field('Model name', f.model), field('API key', f.api_key),
    h('div', { class: 'grid2' }, field('Priority (lower first)', f.priority), field('Extra request JSON (optional)', f.extra)),
    h('div', { class: 'grid2' }, field('Price per 1M input tokens (USD)', f.price_in), field('Price per 1M output tokens (USD)', f.price_out)),
    h('div', { class: 'grid3' }, field('Max requests at once', f.max_concurrent), field('Max requests per minute', f.rpm), field('Weight', f.weight)),
    h('div', { class: 'field' }, 'Use this model for'), h('div', { class: 'role-row' }, ...f.roles),
    h('p', { class: 'hint' }, 'Tip: give "Diagram checks" and "Reading handwriting" to your strongest vision model, and "Background jobs" to a cheaper one.'),
    h('p', { class: 'hint' }, "Prices are only used to show costs. Copy them from your provider's pricing page."),
    h('label', { class: 'check' }, f.vision, 'Vision model (can read handwriting, needed for Start)'),
    h('label', { class: 'check' }, f.active, 'Active (learners can use it)'),
    h('div', { class: 'ask-foot' }, h('div', { class: 'spacer' }), h('button', { type: 'button', class: 'btn ghost', onclick: () => dlg.close() }, 'Cancel'), h('button', { type: 'submit', class: 'btn primary' }, 'Save')));
  form.onsubmit = run(async e => {
    e.preventDefault();
    if (!f.roles.some(l => l.querySelector('input').checked)) return toast('Tick at least one thing this model is used for.', 5000);
    await api('provider_save', {
      id: p.id, name: f.name.value.trim(), type: f.type.value, base_url: f.base_url.value.trim(), model: f.model.value.trim(),
      api_key: f.api_key.value.trim(), priority: +f.priority.value, price_in: +f.price_in.value, price_out: +f.price_out.value,
      vision: f.vision.checked, active: f.active.checked, extra: f.extra.value.trim(),
      max_concurrent: +f.max_concurrent.value || null, rpm: +f.rpm.value || null, weight: +f.weight.value || 1,
      roles: f.roles.map(l => l.querySelector('input')).filter(i => i.checked).map(i => i.value),
    });
    dlg.close(); toast('Saved.'); render();
  });
  dlg.replaceChildren(form);
  dlg.classList.remove('wide');
  dlg.showModal();
}

// ---------------------------------------------------------------- users

let usersPeriod = 30;
async function users() {
  const list = await api(`users&period=${usersPeriod}`);
  const periodSel = h('select', {}, ...[[1, 'Today'], [7, 'Last 7 days'], [30, 'Last 30 days'], [0, 'All time']].map(([v, l]) => h('option', { value: v, selected: v === usersPeriod }, l)));
  periodSel.onchange = () => { usersPeriod = +periodSel.value; render(); };
  const tot = list.reduce((t, u) => ({ answers: t.answers + u.answers, input: t.input + u.input_tokens, output: t.output + u.output_tokens, cost: t.cost + u.cost }), { answers: 0, input: 0, output: 0, cost: 0 });
  $('#a-body').replaceChildren(
    h('h2', {}, 'Users'),
    h('p', { class: 'lead' }, `${list.length} account${list.length === 1 ? '' : 's'}. Token use and cost per person, priced with each model's rates from Models. Leave the daily limit empty to use the default from Settings.`),
    h('div', { class: 'a-row' },
      h('button', { class: 'btn primary', onclick: () => addUser() }, 'Add user'),
      h('input', { class: 'a-search', type: 'search', placeholder: 'Search users', oninput: e => {
        const q = e.target.value.trim().toLowerCase();
        $$('#a-body tr[data-search]').forEach(tr => { tr.style.display = !q || tr.dataset.search.includes(q) ? '' : 'none'; });
      } }),
      h('div', { class: 'spacer' }), h('label', { class: 'field-inline' }, 'Usage for', periodSel)),
    h('div', { class: 'a-table-wrap' }, h('table', { class: 'a-table' },
      h('tr', {}, ...['User', 'Role', 'Status', 'Daily limit', 'Answers', 'Tokens', 'Cost', ''].map(t => h('th', {}, t))),
      ...list.map(u => {
        const quota = h('input', { type: 'number', min: 0, value: u.daily_quota ?? '', placeholder: 'default' });
        quota.onchange = run(async () => { await api('user_update', { id: u.id, daily_quota: quota.value }); toast('Daily limit saved.'); });
        const role = h('select', {}, h('option', { value: 'user', selected: u.role === 'user' }, 'Learner'), h('option', { value: 'admin', selected: u.role === 'admin' }, 'Admin'));
        role.onchange = run(async () => { await api('user_update', { id: u.id, role: role.value }); toast('Role saved.'); });
        return h('tr', { 'data-search': loginName(u.email).toLowerCase() },
          h('td', {}, h('b', {}, loginName(u.email)), h('div', { class: 'hint' }, u.invite_code === 'created by admin' ? `created by admin · ${fmtDate(new Date(u.created_at).getTime())}` : u.invite_code ? `invite ${u.invite_code}` : `joined ${fmtDate(new Date(u.created_at).getTime())}`)),
          h('td', {}, role),
          h('td', {}, h('label', { class: 'switch', title: 'Paused accounts cannot sign in or ask questions' },
            h('input', { type: 'checkbox', checked: u.status !== 'blocked', onchange: run(async e => {
              await api('user_update', { id: u.id, status: e.target.checked ? 'active' : 'blocked' });
              e.target.parentElement.querySelector('span').textContent = e.target.checked ? 'Active' : 'Paused';
              toast(e.target.checked ? 'Account active.' : 'Account paused.');
            }) }), h('i'), h('span', {}, u.status === 'blocked' ? 'Paused' : 'Active'))),
          h('td', {}, quota),
          h('td', { class: 'num' }, h('b', {}, n(u.answers)), h('div', { class: 'hint' }, `${n(u.answers_today)} today`)),
          h('td', { class: 'num' }, h('b', {}, tokens((u.input_tokens || 0) + (u.output_tokens || 0))), h('div', { class: 'hint' }, `${tokens(u.input_tokens)} in · ${tokens(u.output_tokens)} out`)),
          h('td', { class: 'num' }, h('b', {}, money(u.cost)), h('div', { class: 'hint' }, u.answers ? `${money(u.cost / u.answers)} per answer` : '–')),
          h('td', {}, h('div', { class: 'a-row', style: { margin: 0, flexWrap: 'wrap', justifyContent: 'flex-end' } },
            h('button', { class: 'btn sm', onclick: run(() => userLearning(u)) }, 'Learning'),
            h('button', { class: 'btn sm', onclick: run(() => userUsage(u)) }, 'Usage'),
            h('button', { class: 'btn sm', onclick: run(async () => {
              const pw = prompt(`New password for ${loginName(u.email)} (at least 8 characters)`);
              if (!pw) return; await api('set_password', { id: u.id, password: pw }); toast('Password changed. Share it with the user privately.', 6000);
            }) }, 'Password'))));
      }),
      h('tr', { class: 'total' }, h('td', {}, h('b', {}, 'Total')), h('td', {}), h('td', {}), h('td', {}),
        h('td', { class: 'num' }, h('b', {}, n(tot.answers))),
        h('td', { class: 'num' }, h('b', {}, tokens((tot.input || 0) + (tot.output || 0))), h('div', { class: 'hint' }, `${tokens(tot.input)} in · ${tokens(tot.output)} out`)),
        h('td', { class: 'num' }, h('b', {}, money(tot.cost)), h('div', { class: 'hint' }, tot.answers ? `${money(tot.cost / tot.answers)} per answer` : '–')), h('td', {})))));
}

// One user's token use and cost, day by day and per model (last 30 days).
async function userUsage(u) {
  const d = await api(`user_usage&id=${encodeURIComponent(u.id)}`);
  const sum = d.days.reduce((t, x) => ({ answers: t.answers + x.answers, input: t.input + x.input, output: t.output + x.output, cost: t.cost + x.cost }), { answers: 0, input: 0, output: 0, cost: 0 });
  const row = x => [n(x.answers), tokens(x.input), tokens(x.output), tokens(x.input + x.output), money(x.cost)].map(v => h('td', { class: 'num' }, v));
  const dlg = $('#a-dlg');
  dlg.replaceChildren(h('div', {},
    h('h3', {}, `${loginName(u.email)} · last 30 days`),
    h('div', { class: 'dash-tiles', style: { gridTemplateColumns: 'repeat(4, 1fr)' } },
      tile('Answers', n(sum.answers)), tile('Tokens', tokens(sum.input + sum.output), `${tokens(sum.input)} in · ${tokens(sum.output)} out`),
      tile('Cost', money(sum.cost)), tile('Per answer', sum.answers ? money(sum.cost / sum.answers) : '–')),
    h('h4', {}, 'By model'),
    d.models.length ? h('table', { class: 'a-table' }, h('tr', {}, ...['Model', 'Answers', 'Input', 'Output', 'Total tokens', 'Cost'].map(t => h('th', {}, t))),
      ...d.models.map(m => h('tr', {}, h('td', {}, h('code', { class: 'code' }, m.model)), ...row(m)))) : h('p', { class: 'hint' }, 'No answers in the last 30 days.'),
    h('h4', {}, 'By day (UTC)'),
    d.days.length ? h('table', { class: 'a-table' }, h('tr', {}, ...['Day', 'Answers', 'Input', 'Output', 'Total tokens', 'Cost'].map(t => h('th', {}, t))),
      ...d.days.map(x => h('tr', {}, h('td', {}, x.day), ...row(x)))) : null,
    h('div', { class: 'ask-foot' }, h('div', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => dlg.close() }, 'Close'))));
  dlg.classList.add('wide');
  dlg.showModal();
}

// What one learner has learned: profile, topics with level and mistakes, and the AI's notes about them.
async function userLearning(u) {
  const { state, log } = await api(`learner&id=${encodeURIComponent(u.id)}`);
  const dlg = $('#a-dlg');
  const topics = new Map();
  const norm = t => String(t || '').trim().toLowerCase();
  for (const e of log) {
    if (!e.topic || e.subject === 'Review' || !['lesson', 'answer'].includes(e.kind)) continue;
    const t = topics.get(norm(e.topic)) || { name: e.topic, subject: e.subject || 'General', lessons: 0, attempts: 0, right: 0, partly: 0, mistakes: [], last: 0 };
    t.last = Math.max(t.last, e.at);
    if (e.kind === 'lesson') t.lessons++;
    else { t.attempts++; if (e.result === 'correct') t.right++; else if (e.result === 'partly') t.partly++; if (e.mistake && !t.mistakes.includes(e.mistake)) t.mistakes.unshift(e.mistake); }
    topics.set(norm(e.topic), t);
  }
  const list = [...topics.values()].sort((a, b) => b.last - a.last);
  const level = t => { const m = t.attempts ? (t.right + t.partly * 0.5) / t.attempts : 0; return !t.attempts ? 'New' : t.attempts < 3 ? 'Started' : m >= 0.85 ? 'Mastered' : m >= 0.6 ? 'Good' : 'Learning'; };
  const answers = log.filter(e => e.kind === 'answer'), right = answers.filter(e => e.result === 'correct').length;
  const mins = Math.round(Object.values(state?.times || {}).reduce((a, b) => a + (+b || 0), 0) / 60);
  const p = state?.profile || {};
  const mems = state?.memories || [];
  const pill = l => h('span', { class: 'pill-status ' + ({ Mastered: 'on', Good: 'on', Learning: 'bad', Started: 'off', New: 'off' }[l]) }, l);
  const render = () => dlg.replaceChildren(h('div', {},
    h('h3', {}, `${loginName(u.email)} · learning`),
    h('p', { class: 'hint' }, [p.name && `Learner name: ${p.name}`, p.age && `age ${p.age}`, p.level && `level: ${p.level}`, p.interests && `interests: ${p.interests}`].filter(Boolean).join(' · ') || 'No learner profile yet.'),
    h('div', { class: 'dash-tiles', style: { gridTemplateColumns: 'repeat(4, 1fr)' } },
      tile('Topics', n(list.length)), tile('Answers', n(answers.length), answers.length ? `${Math.round(right / answers.length * 100)}% right` : ''),
      tile('Time learning', mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} m` : `${mins} min`), tile('Stars', n(state?.stars || 0))),
    h('h4', {}, 'Topics'),
    list.length ? h('div', { class: 'a-table-wrap' }, h('table', { class: 'a-table', style: { minWidth: '0' } },
      h('tr', {}, ...['Topic', 'Subject', 'Level', 'Answers', 'Mistakes', 'Last'].map(t => h('th', {}, t))),
      ...list.map(t => h('tr', {}, h('td', {}, h('b', {}, t.name)), h('td', {}, t.subject), h('td', {}, pill(level(t))),
        h('td', { class: 'num' }, t.attempts ? `${t.right}/${t.attempts}` : '–'), h('td', {}, t.mistakes.slice(0, 2).join('; ') || '–'),
        h('td', {}, new Date(t.last).toLocaleDateString()))))) : h('p', { class: 'hint' }, 'Nothing learned yet.'),
    h('h4', {}, `What the AI remembers (${mems.length})`),
    h('p', { class: 'hint' }, 'Notes the AI keeps about this learner to personalise lessons. Remove anything wrong or unwanted; it disappears from all their devices.'),
    mems.length ? h('ul', { class: 'mem-list' }, ...mems.slice().reverse().map(m => h('li', {}, h('span', {}, m.note),
      h('button', { class: 'btn sm ghost danger', onclick: run(async () => { await api('memory_delete', { user: u.id, id: m.id }); state.memories = mems.filter(x => x.id !== m.id); mems.splice(mems.indexOf(m), 1); render(); }) }, 'Remove'))))
      : h('p', { class: 'hint' }, 'No notes yet.'),
    h('div', { class: 'ask-foot' }, h('div', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => dlg.close() }, 'Close'))));
  render();
  dlg.classList.add('wide');
  dlg.showModal();
}

// Create an account directly and hand over the login details.
function makePassword() {
  const words = ['sun', 'kite', 'moon', 'leaf', 'star', 'wave', 'bird', 'rain', 'tree', 'cloud', 'river', 'tiger', 'panda', 'mango', 'rocket'];
  const pick = () => words[crypto.getRandomValues(new Uint32Array(1))[0] % words.length];
  return `${pick()}-${pick()}-${crypto.getRandomValues(new Uint32Array(1))[0] % 90 + 10}`;
}
function addUser() {
  const dlg = $('#a-dlg');
  const login = h('input', { required: true, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'e.g. riya.s  or  parent@email.com' });
  const pass = h('input', { required: true, value: makePassword(), autocapitalize: 'off', spellcheck: 'false' });
  const role = h('select', {}, h('option', { value: 'user' }, 'Learner'), h('option', { value: 'admin' }, 'Admin'));
  const quota = h('input', { type: 'number', min: 0, placeholder: 'default' });
  const form = h('form', { method: 'dialog' },
    h('h3', {}, 'Add user'),
    h('label', { class: 'field' }, 'Username or email', login),
    h('p', { class: 'hint' }, 'A child without email can use a simple username (letters, numbers, dots). They sign in with exactly that.'),
    h('label', { class: 'field' }, 'Password (at least 8 characters)', h('div', { class: 'a-row', style: { margin: 0, flexWrap: 'nowrap' } }, pass, h('button', { type: 'button', class: 'btn sm', onclick: () => { pass.value = makePassword(); } }, 'New'))),
    h('div', { class: 'grid2' }, h('label', { class: 'field' }, 'Role', role), h('label', { class: 'field' }, 'Daily answer limit', quota)),
    h('div', { class: 'ask-foot' }, h('div', { class: 'spacer' }), h('button', { type: 'button', class: 'btn ghost', onclick: () => dlg.close() }, 'Cancel'), h('button', { type: 'submit', class: 'btn primary' }, 'Create user')));
  form.onsubmit = run(async e => {
    e.preventDefault();
    const r = await api('user_create', { login: login.value, password: pass.value, role: role.value, daily_quota: quota.value });
    const name = loginName(r.login);
    const message = `Welcome to Inkwell!\nOpen ${location.origin} on your iPad or tablet\nSign in with:\nUsername: ${name}\nPassword: ${pass.value}\n(Tip: in Safari tap Share → Add to Home Screen)`;
    const done = h('div', {},
      h('h3', {}, 'User created'),
      h('p', {}, 'Share these login details privately with the learner or their parent:'),
      h('pre', { class: 'code', style: { whiteSpace: 'pre-wrap', padding: '12px', userSelect: 'text', WebkitUserSelect: 'text' } }, message),
      h('div', { class: 'ask-foot' }, h('div', { class: 'spacer' }),
        h('button', { type: 'button', class: 'btn', onclick: () => { dlg.close(); render(); } }, 'Done'),
        h('button', { type: 'button', class: 'btn primary', onclick: async () => { try { await navigator.clipboard.writeText(message); toast('Login details copied.'); } catch { toast('Select the text and copy it.'); } } }, 'Copy login details')));
    dlg.replaceChildren(done);
  });
  dlg.replaceChildren(form);
  dlg.classList.remove('wide');
  dlg.showModal();
  setTimeout(() => login.focus(), 50);
}

// ---------------------------------------------------------------- invites

async function invites() {
  const list = await api('invites');
  const note = h('input', { placeholder: 'Who is it for? e.g. Sharma family' }), uses = h('input', { type: 'number', value: 1, min: 1 }), days = h('input', { type: 'number', value: 14, min: 0 });
  const create = run(async () => {
    const inv = await api('invite_create', { note: note.value, max_uses: +uses.value, expires_days: +days.value });
    const text = `You're invited to try Inkwell! Open ${location.origin} and create an account with invite code ${inv.code}`;
    try { await navigator.clipboard.writeText(text); toast(`Invite ${inv.code} created and copied to the clipboard.`, 5000); } catch { toast(`Invite ${inv.code} created.`, 5000); }
    render();
  });
  $('#a-body').replaceChildren(
    h('h2', {}, 'Invites'), h('p', { class: 'lead' }, 'During the beta, people need an invite code to create an account (unless you open sign-up in Settings).'),
    h('div', { class: 'card' }, h('div', { class: 'grid2' }, h('label', { class: 'field' }, 'Note', note), h('div', { class: 'grid2' }, h('label', { class: 'field' }, 'Uses', uses), h('label', { class: 'field' }, 'Expires after (days, 0 = never)', days))),
      h('button', { class: 'btn primary', onclick: create }, 'Create invite and copy message')),
    list.length ? h('div', { class: 'a-table-wrap' }, h('table', { class: 'a-table' }, h('tr', {}, ...['Code', 'Note', 'Used', 'Expires', 'Created', ''].map(t => h('th', {}, t))),
      ...list.map(i => {
        const expired = i.expires_at && new Date(i.expires_at) < new Date(), full = i.uses >= i.max_uses;
        return h('tr', {},
          h('td', {}, h('code', { class: 'code' }, i.code)), h('td', {}, i.note || '–'),
          h('td', {}, h('span', { class: 'pill-status ' + (full || expired ? 'off' : 'on') }, `${i.uses} / ${i.max_uses}`)),
          h('td', {}, i.expires_at ? (expired ? 'expired' : fmtDate(new Date(i.expires_at).getTime())) : 'never'),
          h('td', {}, fmtDate(new Date(i.created_at).getTime())),
          h('td', {}, h('button', { class: 'btn sm ghost danger', onclick: run(async () => { if (!confirm(`Delete invite ${i.code}?`)) return; await api('invite_delete', { code: i.code }); render(); }) }, 'Delete')));
      }))) : h('div', { class: 'a-empty' }, 'No invites yet.'));
}

// ---------------------------------------------------------------- answers

let answerFilter = 'all';
async function answers() {
  const [{ week }, people] = await Promise.all([api(`answers&filter=${answerFilter}`), api('answer_users')]);
  const pct = week.liked + week.disliked ? Math.round(week.liked / (week.liked + week.disliked) * 100) : null;
  const chip = (key, label) => h('button', { class: 'chip' + (answerFilter === key ? ' active' : ''), onclick: () => { answerFilter = key; render(); } }, label);
  const list = people.filter(u => answerFilter === 'all' || (answerFilter === 'disliked' && u.disliked) || (answerFilter === 'liked' && u.liked) || (answerFilter === 'repeated' && u.repeated));
  $('#a-body').replaceChildren(...[
    h('div', { class: 'a-row', style: { justifyContent: 'space-between', alignItems: 'flex-end' } },
      h('div', {}, h('h2', {}, 'Answers'), h('p', { class: 'lead', style: { marginBottom: 0 } }, 'Each learner\'s lessons: what they asked and the page Inkwell wrote back. Open a learner, then a lesson, to see it in full. Learners\' questions are private: let learners and parents know admins can see them.')),
      h('div', { class: 'a-row', style: { margin: 0 } },
        h('button', { class: 'btn', onclick: run(() => exportExcel()) }, 'Download all (Excel)'))),
    h('div', { class: 'dash-tiles', style: { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', marginTop: '16px' } },
      tile('Answers, last 7 days', n(week.answers)), tile('Liked', pct == null ? '–' : `${pct}%`, `${week.liked} 👍 · ${week.disliked} 👎`),
      tile('Disliked', n(week.disliked), 'need a look'), tile('Asked again', n(week.repeated), 'questions repeated soon after')),
    week.topRepeated?.length ? h('div', { class: 'card' }, h('h3', {}, 'Most repeated topics this week'),
      h('div', { class: 'm-meta' }, ...week.topRepeated.map(([t, c]) => h('span', { class: 'chip-soft' }, `${t} · asked again ${c}×`)))) : null,
    h('div', { class: 'a-row' }, chip('all', 'All learners'), chip('disliked', '👎 With dislikes'), chip('liked', '👍 With likes'), chip('repeated', '🔁 Asked again'),
      h('input', { class: 'a-search', placeholder: 'Find a learner', oninput: e => { const t = e.target.value.toLowerCase(); $$('.ans-person').forEach(el => el.classList.toggle('hidden', !el.dataset.name.includes(t))); } })),
    list.length ? h('div', { class: 'ans-list' }, ...list.map(personRow)) : h('div', { class: 'a-empty' }, answerFilter === 'all' ? 'No lessons yet. They appear here as learners ask questions.' : 'Nobody here yet.'),
  ].filter(Boolean));
}
const ago = t => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 60 ? `${Math.max(1, m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const toggleOpen = (row, body, load) => async () => { const open = !row.classList.contains('open'); row.classList.toggle('open', open); if (open && !body.dataset.loaded) { body.dataset.loaded = '1'; await load(); } };
// One line per learner; opening it lists their lessons, one line each.
function personRow(u) {
  const body = h('div', { class: 'ans-body' }, h('p', { class: 'hint' }, 'Loading…'));
  const row = h('div', { class: 'ans-person', 'data-name': loginName(u.email).toLowerCase() });
  const head = h('button', { class: 'ans-line', type: 'button' },
    h('b', {}, loginName(u.email)),
    h('span', { class: 'hint' }, `${u.lessons} lesson${u.lessons === 1 ? '' : 's'} · ${u.answers} answer${u.answers === 1 ? '' : 's'} · last ${ago(u.last)}`),
    h('span', { class: 'm-meta' }, u.liked ? h('span', { class: 'pill-status on' }, `👍 ${u.liked}`) : null, u.disliked ? h('span', { class: 'pill-status bad' }, `👎 ${u.disliked}`) : null, u.repeated ? h('span', { class: 'pill-status bad' }, `🔁 ${u.repeated}`) : null),
    h('span', { class: 'ans-chev' }, '›'));
  head.onclick = toggleOpen(row, body, async () => {
    const { rows } = await api(`answers&filter=${answerFilter}&user=${encodeURIComponent(u.user_id)}`);
    const threads = makeThreads(rows), seen = pageObserver();
    body.replaceChildren(
      h('div', { class: 'a-row', style: { margin: '4px 0 8px' } },
        h('button', { class: 'btn sm', onclick: run(() => exportExcel(u)) }, 'Download (Excel)'),
        h('button', { class: 'btn sm', onclick: run(() => exportPdf(u, threads)) }, 'Save as PDF')),
      ...(threads.length ? threads.map(t => lessonRow(t, seen)) : [h('p', { class: 'hint' }, 'Nothing for this filter.')]));
  });
  row.append(head, body);
  return row;
}
function makeThreads(rows) {
  const threads = [];
  for (const r of [...rows].sort((a, b) => a.at.localeCompare(b.at))) {
    const t = threads.findLast(x => x.nb === r.notebook_id && new Date(r.at) - new Date(x.last) < 3 * 3600e3);
    if (t) { t.turns.push(r); t.last = r.at; } else threads.push({ nb: r.notebook_id, email: r.profiles?.email || '', first: r.at, last: r.at, turns: [r] });
  }
  return threads.reverse();
}
const pageObserver = () => new IntersectionObserver(function (es) { es.forEach(e => { if (e.isIntersecting) { this.unobserve(e.target); e.target._load?.(); } }); }, { rootMargin: '300px' });
// One line per lesson; opening it shows the whole conversation with its pages.
function lessonRow(t, seen) {
  const when = d => new Date(d).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const body = h('div', { class: 'ans-body' });
  const row = h('div', { class: 'ans-lesson' });
  const bad = t.turns.filter(r => r.rating === -1).length, rep = t.turns.some(r => r.repeats || r.repeat_of);
  const head = h('button', { class: 'ans-line', type: 'button' },
    h('b', {}, t.turns[0].topic || shownQuestion(t.turns[0]) || 'Lesson'),
    h('span', { class: 'hint' }, `${when(t.first)} · ${t.turns.length} question${t.turns.length === 1 ? '' : 's'} · "${shownQuestion(t.turns[0]).slice(0, 70)}"`),
    h('span', { class: 'm-meta' }, bad ? h('span', { class: 'pill-status bad' }, `👎 ${bad}`) : null, rep ? h('span', { class: 'pill-status bad' }, '🔁') : null),
    h('span', { class: 'ans-chev' }, '›'));
  head.onclick = toggleOpen(row, body, async () => {
    body.replaceChildren(...[
      t.turns[0].kind === 'answer' ? h('p', { class: 'hint', style: { margin: 0 } }, 'This lesson started before its question was saved, so it begins with the learner\'s answers.') : null,
      ...t.turns.map(r => turnView(r, seen))].filter(Boolean));
  });
  row.append(head, body);
  return row;
}

// Downloads for evaluation: Excel (a CSV that Excel opens) and a printable PDF with the page pictures.
async function exportExcel(u) {
  const rows = await api(`answers_export${u ? `&user=${encodeURIComponent(u.user_id)}` : ''}&days=180`);
  const cells = [['Date', 'Time', 'Learner', 'Topic', 'Subject', 'Type', 'Inkwell asked (Your turn)', 'Learner asked / answered', 'Inkwell answered', 'Pictures used', 'Rating', 'Reason', 'Asked again']];
  for (const r of rows) {
    const d = new Date(r.at);
    cells.push([d.toLocaleDateString(), d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), loginName(r.profiles?.email || ''), r.topic || '', r.subject || '', KIND_ASK[r.kind] || r.kind,
      r.check || '', shownQuestion(r), String(r.response || '').replace(/\n+/g, ' / '), (r.labels || []).join('; '), r.rating === 1 ? 'Liked' : r.rating === -1 ? 'Disliked' : '', r.rating_note || '', r.repeats || (r.repeat_of ? 'repeat' : '')]);
  }
  const csv = '﻿' + cells.map(row => row.map(v => { const t = String(v ?? ''); return /[",\n;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }).join(',')).join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: `inkwell-answers-${u ? loginName(u.email).replace(/\W+/g, '-') : 'all'}-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a); a.click(); a.remove();
  toast(`Downloaded ${rows.length} answer${rows.length === 1 ? '' : 's'}. It opens in Excel.`);
}
async function exportPdf(u, threads) {
  const w = window.open('', '_blank');
  if (!w) return toast('Allow pop-ups for this page to save a PDF.', 6000);
  w.document.write('<!doctype html><meta charset="utf-8"><title>Inkwell lessons</title><p style="font:16px system-ui;padding:24px">Preparing the lessons…</p>');
  const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let html = `<!doctype html><meta charset="utf-8"><title>Inkwell lessons · ${esc(loginName(u.email))}</title>
  <style>body{font:14px/1.5 system-ui,sans-serif;color:#1d2433;margin:28px}h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:26px 0 6px;border-top:1px solid #ddd;padding-top:14px}
  .q{background:#eef2fd;border-radius:10px;padding:6px 10px;margin:8px 0;display:inline-block}.c{background:#f3eefc;border-radius:10px;padding:6px 10px;margin:8px 0;display:inline-block;color:#5a2f9a}
  .m{color:#666;font-size:12px}img{width:420px;max-width:100%;border:1px solid #ddd;border-radius:8px;margin:6px 0;display:block}.turn{break-inside:avoid;margin-bottom:10px}pre{white-space:pre-wrap;font:inherit;margin:4px 0}
  @media print{body{margin:12mm}}</style>
  <h1>${esc(loginName(u.email))}: lessons</h1><p class="m">Printed ${esc(new Date().toLocaleString())} from Inkwell admin · ${threads.length} lesson${threads.length === 1 ? '' : 's'}</p>`;
  for (const t of threads) {
    html += `<h2>${esc(t.turns[0].topic || 'Lesson')} <span class="m">· ${esc(new Date(t.first).toLocaleString())}</span></h2>`;
    for (const r of t.turns) {
      let pics = [];
      try { pics = (await api(`answer_pages&id=${r.id}`)).snapshots || []; } catch { /* text only */ }
      html += `<div class="turn">${r.check ? `<div class="c">Inkwell asked: Your turn: ${esc(r.check)}</div><br>` : ''}<div class="q"><b>${esc(KIND_ASK[r.kind] || 'Asked')}:</b> ${esc(shownQuestion(r))}</div>
        ${pics.map(src => `<img src="${src}">`).join('') || `<pre>${esc(r.response)}</pre>`}
        <div class="m">${r.rating === 1 ? '👍 Liked' : r.rating === -1 ? `👎 ${esc(r.rating_note || 'Disliked')}` : ''} ${r.repeats ? `· asked again ${r.repeats}×` : ''}</div></div>`;
    }
  }
  html += '<script>window.onload=()=>setTimeout(()=>print(),300)<\/script>';
  w.document.open(); w.document.write(html); w.document.close();
}
// Lessons saved before the handwriting was read back: the AI's reading of it is the first line of the answer.
function shownQuestion(r) {
  if (r.question && !/^\(handwritten question\)$/.test(r.question)) return r.question;
  const first = String(r.response || '').split('\n')[0].trim();
  return first && !first.startsWith('#') && !first.startsWith('[') && first.length < 200 ? first : (r.question || '(question)');
}
const KIND_ASK = { lesson: 'Asked', answer: 'Learner answered', hint: 'Asked for a hint', drawing: 'Asked about their drawing', review: 'Daily review' };
function turnView(r, seen) {
  const pages = h('div', { class: 'ans-pages' }, h('span', { class: 'hint' }, 'Loading the page…'));
  pages._load = async () => {
    try {
      const { snapshots } = await api(`answer_pages&id=${r.id}`);
      pages.replaceChildren(...(snapshots.length ? snapshots.map(src => h('img', { src, alt: 'The page Inkwell wrote', loading: 'lazy' })) : [h('span', { class: 'hint' }, 'No picture of this page (answered before pictures were kept).')]));
    } catch { pages.replaceChildren(h('span', { class: 'hint' }, 'Could not load the page.')); }
  };
  seen.observe(pages);
  const text = h('div', { class: 'ans-text open hidden' }, String(r.response || ''));
  return h('div', { class: 'ans-turn' },
    r.check ? h('div', { class: 'ans-check' }, h('small', {}, 'Inkwell asked'), h('span', {}, `Your turn: ${r.check}`)) : null,
    h('div', { class: 'ans-q' }, h('small', {}, KIND_ASK[r.kind] || 'Asked'), h('b', {}, shownQuestion(r))),
    h('div', { class: 'ans-a' },
      h('small', {}, `Inkwell answered · ${new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`),
      pages,
      h('div', { class: 'm-meta' },
        r.rating === 1 ? h('span', { class: 'pill-status on' }, '👍 Liked') : r.rating === -1 ? h('span', { class: 'pill-status bad' }, `👎 ${r.rating_note || 'Disliked'}`) : null,
        r.repeats ? h('span', { class: 'pill-status bad' }, `🔁 asked again ${r.repeats}×`) : r.repeat_of ? h('span', { class: 'chip-soft' }, '🔁 a repeat') : null,
        ...(r.labels || []).map(p => h('span', { class: 'chip-soft' }, p)),
        r.response ? h('button', { class: 'btn sm ghost', onclick: e => { text.classList.toggle('hidden'); e.currentTarget.textContent = text.classList.contains('hidden') ? 'Show as text' : 'Hide text'; } }, 'Show as text') : null),
      text));
}

// ---------------------------------------------------------------- reports

const KIND_LABEL = { picture: 'Wrong picture', label: 'Wrong label', explanation: 'Mistake in explanation', age: 'Not suitable for age', other: 'Other' };
async function reports() {
  const rows = await api('reports');
  const open = rows.filter(r => r.status === 'open');
  $('#a-body').replaceChildren(
    h('h2', {}, 'Reports'),
    h('p', { class: 'lead' }, `"Something's wrong" reports from learners and parents. Reports about pictures and labels are acted on automatically (checked again, or set aside); explanations and age concerns need a person.`),
    h('div', { class: 'dash-tiles', style: { gridTemplateColumns: 'repeat(3, 1fr)' } },
      tile('Open', n(open.length)), tile('About pictures and labels', n(rows.filter(r => r.kind === 'picture' || r.kind === 'label').length), 'handled automatically'),
      tile('About explanations or age', n(rows.filter(r => r.kind === 'explanation' || r.kind === 'age').length), 'need a look')),
    rows.length ? h('div', { class: 'a-table-wrap' }, h('table', { class: 'a-table' },
      h('tr', {}, ...['When', 'What', 'Learner', 'Topic', 'Details', ''].map(t => h('th', {}, t))),
      ...rows.map(r => h('tr', { class: r.status === 'resolved' ? 'muted-row' : '' },
        h('td', {}, fmtDate(new Date(r.created_at).getTime())),
        h('td', {}, h('span', { class: 'pill-status ' + (r.status === 'open' ? 'bad' : 'off') }, KIND_LABEL[r.kind] || r.kind)),
        h('td', {}, loginName(r.profiles?.email || '')),
        h('td', {}, r.topic || '–', r.diagram_source ? h('div', { class: 'hint' }, r.diagram_source) : null),
        h('td', { style: { maxWidth: '380px' } }, r.note ? h('div', {}, `"${r.note}"`) : null, r.question ? h('div', { class: 'hint' }, `Q: ${r.question.slice(0, 140)}`) : null),
        h('td', {}, h('button', { class: 'btn sm', onclick: run(async () => { await api('report_resolve', { id: r.id, open: r.status !== 'open' }); render(); }) }, r.status === 'open' ? 'Resolve' : 'Reopen'))))))
      : h('div', { class: 'a-empty' }, 'No reports yet.'));
}

// ---------------------------------------------------------------- diagrams

const kb = b => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
async function diagrams() {
  const [{ rows, totalBytes }, gaps, drawings] = await Promise.all([api('diagrams'), api('gaps').catch(() => []), api('drawings').catch(() => [])]);
  const found = rows.filter(r => r.status === 'auto' || r.status === 'pinned');
  const topic = h('input', { class: 'a-search', style: { maxWidth: '220px', backgroundImage: 'none', paddingLeft: '12px' }, placeholder: 'Topic, e.g. human heart' });
  const file = h('input', { class: 'a-search', style: { maxWidth: '360px', backgroundImage: 'none', paddingLeft: '12px' }, placeholder: 'Commons file, e.g. Heart diagram-en.svg' });
  const statusPill = r => h('span', { class: 'pill-status ' + (r.status === 'pinned' || r.status === 'auto' ? 'on' : r.status === 'blocked' ? 'bad' : 'off') },
    { auto: 'Found', pinned: 'Pinned', blocked: 'Blocked', none: 'Not found' }[r.status] || r.status);
  const keyOf = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => !['the', 'a', 'an', 'of', 'diagram'].includes(w)).join('-').slice(0, 80);
  const have = new Map(rows.map(r => [r.key, r]));
  const readyCount = CURRICULUM.filter(([, search]) => { const r = have.get(keyOf(search)); return r && (r.status === 'auto' || r.status === 'pinned'); }).length;
  const log = h('div', { class: 'prep-log' });
  const bar = h('i', { style: { width: `${Math.round(readyCount / CURRICULUM.length * 100)}%` } });
  const status = h('span', {}, `${readyCount} of ${CURRICULUM.length} common topics ready`);
  const startBtn = h('button', { class: 'btn primary' }, prep.running ? 'Pause' : 'Prepare library');
  startBtn.onclick = () => { prep.running = !prep.running; startBtn.textContent = prep.running ? 'Pause' : 'Prepare library'; if (prep.running) prepareLoop(keyOf, log, status, bar).catch(e => toast(e.message)); };
  $('#a-body').replaceChildren(
    h('h2', {}, 'Diagrams'),
    h('div', { class: 'card' }, h('h3', {}, 'Topics that need a better picture'),
      h('p', { class: 'card-sub' }, 'Lessons where the picture came from the AI\'s own drawing, a replacement chart, or the lesson\'s own points, because no textbook scene or checked textbook picture fitted. The most-asked are at the top: these are the next textbook scenes to add. Mark one done once it has a scene.'),
      gaps.length ? h('div', { class: 'a-table-wrap flat' }, h('table', { class: 'a-table' },
        h('tr', {}, ...['Topic', 'Times', 'How it was shown', 'Last', ''].map(t => h('th', {}, t))),
        ...gaps.map(g => h('tr', {},
          h('td', {}, h('b', {}, g.topic), g.last_note ? h('div', { class: 'hint' }, g.last_note) : null),
          h('td', { class: 'num' }, String(g.count)),
          h('td', {}, h('div', { class: 'm-meta' }, ...Object.entries(g.sources || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => h('span', { class: 'chip-soft' }, `${k} · ${v}`)))),
          h('td', {}, fmtDate(new Date(g.last_at).getTime())),
          h('td', {}, h('button', { class: 'btn sm', onclick: run(async () => { await api('gap_done', { key: g.key }); render(); }) }, 'Done'))))))
        : h('p', { class: 'hint' }, 'Nothing yet. Topics appear here as learners ask about things that have no textbook scene.')),
    h('div', { class: 'card' }, h('h3', {}, 'Shared drawings'),
      h('p', { class: 'card-sub' }, 'Drawings learners asked for in "Draw anything". Approve them to list them under "Popular to draw" for everyone (learners type the names themselves, so check them first). Blocked drawings are never shown again.'),
      drawings.length ? h('div', { class: 'a-table-wrap flat' }, h('table', { class: 'a-table' },
        h('tr', {}, ...['Drawing', 'Status', 'Used', 'Asked by', ''].map(t => h('th', {}, t))),
        ...drawings.map(d => h('tr', {},
          h('td', {}, h('b', {}, d.name)), h('td', {}, h('span', { class: 'pill-status ' + (d.status === 'ok' ? 'on' : d.status === 'blocked' ? 'bad' : 'off') }, { ok: 'Approved', blocked: 'Blocked', pending: 'Waiting' }[d.status] || d.status)),
          h('td', { class: 'num' }, String(d.uses || 0)), h('td', {}, loginName(d.profiles?.email || '')),
          h('td', {}, h('div', { class: 'a-row', style: { margin: 0 } },
            d.status !== 'ok' ? h('button', { class: 'btn sm', onclick: run(async () => { await api('drawing_status', { key: d.key, status: 'ok' }); render(); }) }, 'Approve') : null,
            d.status !== 'blocked' ? h('button', { class: 'btn sm ghost danger', onclick: run(async () => { await api('drawing_status', { key: d.key, status: 'blocked' }); render(); }) }, 'Block') : null))))))
        : h('p', { class: 'hint' }, 'None yet.')),
    h('div', { class: 'card' }, h('h3', {}, 'Prepare the library'),
      h('p', { class: 'card-sub' }, `Finds, converts and AI-checks diagrams for ${CURRICULUM.length} common school topics ahead of time, slowly and politely, so learners get a ready, checked diagram instantly. Keep this tab open while it runs; it pauses by itself when Wikimedia asks it to.`),
      h('div', { class: 'home-meter prep-meter' }, bar), h('div', { class: 'a-row', style: { alignItems: 'center', marginBottom: 0 } }, status, h('div', { class: 'spacer' }), startBtn), log),
    h('p', { class: 'lead' }, 'Real textbook diagrams found on Wikimedia Commons the first time a topic is taught, converted to ink and shared by all learners. Block a poor one to search again, or pin a specific Commons file for a topic.'),
    h('div', { class: 'dash-tiles', style: { gridTemplateColumns: 'repeat(3, 1fr)' } },
      tile('Topics with a diagram', n(found.length), `${n(rows.length - found.length)} not found or blocked`),
      tile('Storage used', kb(totalBytes), 'in the database (compressed further by Postgres)'),
      tile('Times shown', n(rows.reduce((a, r) => a + (r.uses || 0), 0)), 'all diagrams')),
    h('div', { class: 'card' }, h('h3', {}, 'Pin a diagram'),
      h('p', { class: 'card-sub' }, 'Find a diagram on commons.wikimedia.org, copy its file name, and pin it for a topic.'),
      h('div', { class: 'a-row', style: { marginBottom: 0 } }, topic, file,
        h('button', { class: 'btn primary', onclick: run(async e => {
          e.currentTarget.disabled = true;
          try { const r = await api('diagram_pin', { topic: topic.value, title: file.value }); toast(`Pinned for "${topic.value}" (${r.parts} labelled parts).`); render(); }
          finally { e.currentTarget.disabled = false; }
        }) }, 'Pin'))),
    rows.length ? h('div', { class: 'a-table-wrap' }, h('table', { class: 'a-table' },
      h('tr', {}, ...['Topic', 'Status', 'Diagram', 'Licence', 'Shown', 'Size', ''].map(t => h('th', {}, t))),
      ...rows.map(r => h('tr', {},
        h('td', {}, h('b', {}, r.query), h('div', { class: 'hint' }, r.key)),
        h('td', {}, statusPill(r)),
        h('td', {}, r.source_title ? h('a', { href: r.source_page, target: '_blank', rel: 'noopener' }, r.source_title) : '–', r.author ? h('div', { class: 'hint' }, r.author) : null),
        h('td', {}, r.license || '–'),
        h('td', { class: 'num' }, n(r.uses)),
        h('td', { class: 'num' }, r.size_bytes ? kb(r.size_bytes) : '–'),
        h('td', {}, h('div', { class: 'a-row', style: { margin: 0, flexWrap: 'nowrap' } },
          r.source_title ? h('button', { class: 'btn sm', title: 'Reject this file and search again next time', onclick: run(async () => { await api('diagram_block', { key: r.key }); toast('Blocked. A different diagram will be found next time.'); render(); }) }, 'Find another') : null,
          h('button', { class: 'btn sm ghost danger', onclick: run(async () => { await api('diagram_delete', { key: r.key }); render(); }) }, 'Remove')))))))
      : h('div', { class: 'a-empty' }, 'No diagrams yet. They appear here the first time a learner is taught a topic with a textbook figure.'));
}

// The "Prepare library" loop: one topic at a time, waits whenever Wikimedia asks, AI-checks each new diagram.
const prep = { running: false };
const pause = ms => new Promise(r => setTimeout(r, ms));
async function prepareLoop(keyOf, log, status, bar) {
  const line = (t, cls = '') => { log.prepend(h('div', { class: cls }, `${new Date().toLocaleTimeString()} · ${t}`)); while (log.children.length > 12) log.lastChild.remove(); };
  const provider = account.provider();
  let done = 0;
  for (const [name, search, labels] of CURRICULUM) {
    if (!prep.running) { line('Paused.'); return; }
    let res;
    for (;;) {
      res = await api('diagram_prepare', { search, labels });
      if (res.status !== 'busy') break;
      const wait = Math.max(30000, (res.until || 0) - Date.now());
      line(`Wikimedia asked us to pause. Continuing at ${new Date(Date.now() + wait).toLocaleTimeString()}…`, 'muted');
      for (let t = 0; t < wait && prep.running; t += 5000) await pause(5000);
      if (!prep.running) { line('Paused.'); return; }
    }
    if (res.status === 'found') {
      line(`${name}: found "${res.title}" (${res.labels} labels). Checking labels…`);
      try {
        const r = await fetch(`/api/diagram?q=${encodeURIComponent(search)}&labels=${encodeURIComponent(labels.join('|'))}`, { headers: { authorization: `Bearer ${await account.token()}` }, cache: 'no-store' });
        const d = (await r.json()).diagram;
        if (d) {
          const chk = await checkDiagram(provider, d, { topic: search, want: labels, signal: AbortSignal.timeout(90000) });
          if (chk.empty && chk.topicOk) { line(`${name}: the AI check gave no answer; it will be checked when first used.`, 'muted'); continue; }
          await fetch('/api/diagram', { method: 'POST', headers: { authorization: `Bearer ${await account.token()}`, 'content-type': 'application/json' }, body: JSON.stringify({ q: search, verdicts: chk.verdicts, topicOk: chk.topicOk, source: d.source?.title || '' }) });
          const ok = Object.values(chk.verdicts).filter(Boolean).length;
          line(chk.topicOk ? `${name}: ${ok} of ${chk.checked} labels confirmed.` : `${name}: the AI says this is not a diagram of ${name}; set aside.`, chk.topicOk ? 'good' : 'bad');
        }
      } catch (e) { line(`${name}: saved, but the AI check could not run (${e.message}). It will be checked when first used.`, 'muted'); }
      await pause(6000); // gentle with Wikimedia
    } else if (res.status === 'none') { line(`${name}: no suitable textbook diagram; lessons will draw one from the kit.`, 'muted'); await pause(4000); }
    done++;
    status.textContent = `${name} done (${done} of ${CURRICULUM.length} looked at this run)`;
  }
  prep.running = false; line('Library prepared.', 'good'); render();
}

// ---------------------------------------------------------------- settings

async function settingsTab() {
  const s = await api('settings');
  const quota = h('input', { type: 'number', min: 0, value: s.default_daily_quota ?? 15 });
  const open = h('input', { type: 'checkbox', checked: !!s.signup_open });
  const currency = h('select', {}, h('option', { value: 'USD', selected: s.currency !== 'INR' }, 'US dollars ($)'), h('option', { value: 'INR', selected: s.currency === 'INR' }, 'Indian rupees (₹)'));
  const fx = h('input', { type: 'number', min: 0, step: '0.01', value: s.fx_rate || '', placeholder: 'rupees per 1 US dollar' });
  $('#a-body').replaceChildren(
    h('h2', {}, 'Settings'),
    h('div', { class: 'card' },
      h('label', { class: 'field' }, 'Default daily answers per learner', quota),
      h('p', { class: 'hint' }, 'Each Start, Submit or hint counts as one answer. Days reset at midnight UTC.'),
      h('label', { class: 'check' }, open, 'Open sign-up (anyone can create an account without an invite)'),
      h('div', { class: 'grid2' }, h('label', { class: 'field' }, 'Show costs in', currency), h('label', { class: 'field' }, 'Exchange rate (₹ per $1)', fx)),
      h('p', { class: 'hint' }, 'Model prices are in US dollars (as providers charge). For rupees, enter today\'s exchange rate.'),
      h('button', { class: 'btn primary', onclick: run(async () => {
        if (currency.value === 'INR' && !(+fx.value > 0)) return toast('Enter the exchange rate to show rupees.');
        await api('settings_save', { default_daily_quota: +quota.value, signup_open: open.checked, currency: currency.value, fx_rate: +fx.value || 0 });
        await loadCurrency(); toast('Settings saved.');
      }) }, 'Save')));
}

// ---------------------------------------------------------------- start

async function start() {
  $('#a-login').classList.add('hidden');
  $('#a-main').classList.remove('hidden');
  await loadCurrency().catch(() => {});
  render();
}
(async () => {
  await account.detect();
  if (!account.hosted) { showLogin(); $('#a-msg').textContent = 'The admin panel only works on the hosted Inkwell site.'; return; }
  const me = account.signedIn ? await account.me() : null;
  if (me?.role === 'admin') start(); else showLogin();
})();
