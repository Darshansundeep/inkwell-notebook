import { $, $$, h, uid, toast, settings, debounce, fmtDate, showLogin } from './util.js';
import { providerStore, testProvider, testConnection, PRESETS, streamText, PartParser } from './providers.js';
import { account } from './account.js';
import { APP_VERSION } from './version.js';
import { profile, memories, LEVELS, STYLES, levelForAge, setRecordDigest } from './profile.js';
import { sync } from './sync.js';
import { store, useDatabase } from './store.js';
import { Editor } from './editor.js';
import { MagicWriter } from './ai.js';
import { loadHand } from './handwriting.js';
import { learnlog, summary, fmtDuration, dayKey, learnerDigest } from './learnlog.js';
import { findDiagram } from './realdiagram.js';
import { DrawLesson } from './drawlesson.js';
import { SUBJECTS, thumbSVG, findSubject, subjectFromSpec } from './drawlib.js';
import { makeDrawing } from './drawdesign.js';
import { COLORS, SIZES, PAGE_W, PAPER, drawTemplate, drawStrokes, renderPage, strokesImage, unionBounds, inkLines, isDark } from './ink.js';

const TEMPLATES = [
  ['lined', 'Ruled', 'Everyday notes'], ['blank', 'Plain', 'Draw freely'], ['fourline', '4-line', 'Handwriting practice'],
  ['grid', 'Grid', 'Maths and diagrams'], ['dot', 'Dots', 'Bullet journal'], ['board', 'Board', 'Chalkboard lessons'],
];
const tplName = t => (TEMPLATES.find(x => x[0] === t) || TEMPLATES[0])[1];
const TOOL_DEFAULTS = {
  pen: { color: COLORS[0], size: 0 }, pencil: { color: COLORS[1], size: 0 },
  marker: { color: COLORS[2], size: 1 }, highlighter: { color: COLORS[7], size: 1 },
};

const app = {
  nb: null, pages: new Map(), pageIdx: 0,
  toolPrefs: JSON.parse(localStorage.getItem('inkwell.tools') || 'null') || TOOL_DEFAULTS,
};

// ---------------------------------------------------------------- editor & writer

const editor = new Editor($('#stage'), {
  onChange: page => { app.queueSave(page); markReady(); updatePageHint(); },
  onSelection: box => showSelMenu(box),
  onPen: () => renderFingerBtn(),
  onInkStart: () => clearTimeout(interruptTimer),
  // A real pen stroke (not a tap) while the AI answers pauses it; 2.5 s after the last stroke it reads the writing.
  onInk: st => {
    markReady();
    if (writer.busy && !interrupting && isRealStroke(st)) writer.holdForLearner();
    if (writer.paused) { clearTimeout(interruptTimer); interruptTimer = setTimeout(handleInterrupt, 2500); }
  },
  onView: () => { if (editor.sel && !editor.action && !editor.pointers.size) showSelMenu(editor.selClientBox()); },
});
editor.fingerMode = settings.get('fingerMode') || 'auto';
const writer = new MagicWriter(editor, app);
const draw = new DrawLesson(editor, app);

app.toast = toast;
app.narrate = text => {
  if (!settings.get('narrate') || !window.speechSynthesis) return;
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
};
// Status pill (in place of the Teach me button while the AI works): an ink line that keeps drawing itself.
app.aiStatus = text => {
  // While paused for the learner's writing, background steps (diagram search…) don't change the pill.
  if (text && writer.paused && !/^(Paused|Reading)/.test(text)) text = 'Paused';
  const pill = $('#ai-status');
  pill.classList.toggle('hidden', !text);
  if (text) {
    $('#ai-status-text').textContent = text;
    const paused = text === 'Paused';
    pill.classList.toggle('paused', paused);
    $('#ai-status-text').textContent = paused ? 'Paused while you write' : text;
    $('#ai-ask-now').classList.toggle('hidden', !paused);
    $('#ai-skip').classList.toggle('hidden', paused || text !== 'Writing');
  }
  $('#start-btn').classList.toggle('busy', !!text);
  if (text) $('#start-btn').classList.remove('ready');
  updateHintBtn();
  updatePageHint();
};

// ---------------------------------------------------------------- writing while the AI answers

// Writing on the page pauses the AI after its current sentence. When the learner stops writing (or taps
// Ask now), the AI reads it in the context of its answer and decides whether to carry on or change course.
let interruptTimer = null, interrupting = false;
function isRealStroke(st) {
  const P = st?.pts || [];
  if (P.length < 6) return false;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < P.length; i += 3) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); }
  return Math.max(x1 - x0, y1 - y0) > 8;
}
async function handleInterrupt() {
  clearTimeout(interruptTimer);
  if (!writer.paused || interrupting) return;
  interrupting = true;
  try {
    app.aiStatus('Reading what you wrote');
    const taken = await writer.takeOver();
    if (!taken) return;
    const strokes = editor.page.strokes.filter(st => !st.ai && st.t > taken.startedAt);
    const p = currentProvider();
    if (!strokes.length || !p?.vision) {
      if (taken.remaining.length) writer.ask({ parts: taken.remaining, resume: true, quiet: true, anchorY: editor.contentBottom() });
      return;
    }
    const lines = inkLines(strokes);
    const image = strokesImage(strokes, editor.page.template, 1100, lines);
    if (app.nb) app.nb.lastAskAt = Date.now();
    $('#start-btn').classList.remove('ready');
    writer.ask({ question: '', image, anchorY: editor.contentBottom(), inkLines: lines, interrupt: taken });
  } finally { interrupting = false; }
}
$('#ai-ask-now').onclick = () => handleInterrupt();

// The Teach me / Check answer button lights up once there is new writing to send.
function markReady() {
  if (writer.busy) return;
  $('#start-btn').classList.toggle('ready', questionInk().length > 0);
}

// ---------------------------------------------------------------- saving

const dirty = new Set();
const saveNow = async () => {
  const pages = [...dirty]; dirty.clear();
  for (const p of pages) {
    p.thumb = imageOnce(renderPage(p, 240), 'image/jpeg', 0.8);
    await store.putPage(p);
    if (app.nb && p.notebookId === app.nb.id && app.nb.pageIds[0] === p.id) app.nb.cover = p.thumb;
  }
  if (app.nb && pages.length) { app.nb.updated = Date.now(); await store.putNotebook(app.nb); }
};
const saveSoon = debounce(() => saveNow().catch(e => toast('Could not save: ' + e.message)), 700);
app.queueSave = page => { dirty.add(page); saveSoon(); };
const flushSave = async () => { saveSoon.flush(); await saveNow(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
window.addEventListener('pagehide', () => flushSave());

// ---------------------------------------------------------------- library

async function showLibrary() {
  cancelDesign(); unpin(); hideRateBar();
  writer.stop();
  draw.stop();
  editor.clearSelection();
  closePops();
  await flushSave();
  app.nb = null;
  $('#editor').classList.add('hidden');
  $('#dashboard').classList.add('hidden');
  $('#library').classList.remove('hidden');
  renderHome();
  const grid = $('#nb-grid');
  grid.replaceChildren(h('div', { class: 'nb-card' },
    h('button', { class: 'nb-cover nb-new', onclick: () => openNewNotebook(), html: '<div><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>New notebook</div>' })));
  for (const nb of await store.listNotebooks()) {
    const more = h('button', { class: 'icon', title: 'Options', html: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></svg>' });
    more.onclick = e => { e.stopPropagation(); notebookMenu(nb, more); };
    grid.append(h('div', { class: 'nb-card' },
      h('button', { class: 'nb-cover', onclick: () => openNotebook(nb.id) }, nb.cover ? h('img', { src: nb.cover, alt: '' }) : coverFor(nb)),
      h('div', { class: 'nb-meta' },
        h('div', {}, h('b', {}, nb.title), h('small', {}, `${nb.pageIds.length} page${nb.pageIds.length === 1 ? '' : 's'} · ${tplName(nb.template)} · ${fmtDate(nb.updated)}`)),
        more)));
  }
}

function notebookMenu(nb, anchor) {
  const m = $('#nb-menu');
  m.replaceChildren(
    h('button', { onclick: () => { closePops(); openNotebook(nb.id); }, html: '<svg viewBox="0 0 24 24"><path d="M4 5a2 2 0 012-2h12v18H6a2 2 0 01-2-2z"/><path d="M8 7h6"/></svg>Open' }),
    h('button', { onclick: () => { closePops(); renameNotebook(nb).then(showLibrary); }, html: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>Rename' }),
    h('hr'),
    h('button', { class: 'danger', onclick: async () => {
      closePops();
      if (!confirm(`Delete "${nb.title}" and its ${nb.pageIds.length} page${nb.pageIds.length === 1 ? '' : 's'}? This cannot be undone.`)) return;
      await store.deleteNotebook(nb);
      if (localStorage.getItem('inkwell.last') === nb.id) localStorage.removeItem('inkwell.last');
      showLibrary();
    }, html: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>Delete' }));
  $('#library').append(m);
  openPop(m, anchor);
}

async function renameNotebook(nb) {
  const name = prompt('Notebook name', nb.title);
  if (name == null || !name.trim()) return;
  nb.title = name.trim().slice(0, 60);
  await store.putNotebook(nb);
  if (app.nb?.id === nb.id) $('#nb-title').textContent = nb.title;
}
$('#new-nb').onclick = () => openNewNotebook();

function tplPreview(t, w = 66, hgt = 88) {
  const c = h('canvas', { width: w * 2, height: hgt * 2 });
  const ctx = c.getContext('2d');
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, c.width, c.height);
  const k = c.width / PAGE_W;
  ctx.scale(k, k);
  drawTemplate(ctx, t, 0, 1872, Math.max(1, 0.9 / k));
  return c;
}

function tplButtons(container, current, onPick) {
  container.replaceChildren(...TEMPLATES.map(([t, label, desc]) =>
    h('button', { type: 'button', class: 'tpl' + (t === current ? ' active' : ''), onclick: () => onPick(t) }, tplPreview(t), h('b', {}, label), h('small', {}, desc))));
}

function openNewNotebook() {
  const dlg = $('#nb-dlg');
  let tpl = 'lined';
  const draw = () => tplButtons($('#nb-tpl'), tpl, t => { tpl = t; draw(); });
  draw();
  $('#nb-name').value = '';
  $('#nb-cancel').onclick = () => dlg.close();
  $('#nb-form').onsubmit = async e => {
    e.preventDefault();
    const title = $('#nb-name').value.trim() || 'Untitled';
    dlg.close();
    const nb = await createNotebook(title, tpl);
    openNotebook(nb.id);
  };
  dlg.showModal();
  setTimeout(() => $('#nb-name').focus(), 50);
}

async function createNotebook(title, template) {
  const now = Date.now();
  const page = { id: uid(), template, strokes: [], chat: [] };
  const nb = { id: uid(), title, template, pageIds: [page.id], created: now, updated: now, cover: '' };
  page.notebookId = nb.id;
  await store.putPage(page);
  await store.putNotebook(nb);
  return nb;
}

// ---------------------------------------------------------------- notebook & pages

async function openNotebook(id) {
  const nb = await store.getNotebook(id);
  if (!nb) return showLibrary();
  settleInterrupted(nb);
  app.nb = nb;
  app.pages = new Map();
  localStorage.setItem('inkwell.last', id);
  $('#library').classList.add('hidden');
  $('#dashboard').classList.add('hidden');
  $('#editor').classList.remove('hidden');
  $('#nb-title').textContent = nb.title;
  closePops();
  $('#choice-bar').classList.add('hidden');
  updateStartLabel();
  renderGoal(); renderTimer();
  setTimeout(maybeOfferReview, 1500);
  await goToPage(Math.min(nb.lastPage || 0, nb.pageIds.length - 1));
  // An answer that was cut off (reload, app closed): offer to ask the same question again.
  const pend = nb.pendingAsk;
  // Only where it was asked (another device may still be writing that answer), and not while it may still be
  // arriving (a page reload during an answer is offered at once).
  if (pend && !writer.busy && pend.device === deviceId() && Date.now() - pend.at < 7 * 864e5) {
    delete nb.pendingAsk; store.putNotebook(nb);
    if (pend.q) showPop({ title: 'Your last question was cut off', text: `"${pend.q.slice(0, 120)}"`, ttl: 20000,
      actions: [{ label: 'Ask it again', primary: true, run: () => runAsk({ question: pend.q, anchorY: editor.contentBottom() }) }, { label: 'Not now' }] });
    else if (pend.handwritten) toast('Your last question was cut off before the answer was written. Tap Teach me to ask it again.', 7000);
  }
  if (profile.get()) setTimeout(startTour, 700); // first time in a notebook: a short tour (once)
}

// Notebooks or pages changed on another device arrived: show them (never mid-lesson or mid-stroke).
window.addEventListener('inkwell:remote', async e => {
  const ids = new Set(e.detail.ids);
  if (!$('#library').classList.contains('hidden')) return showLibrary();
  if (!app.nb || $('#editor').classList.contains('hidden')) return;
  const open = editor.page?.id;
  for (const id of ids) if (id !== open) app.pages?.delete(id);
  if (ids.has(app.nb.id)) {
    const nb = await store.getNotebook(app.nb.id);
    if (!nb) return showLibrary();
    Object.assign(app.nb, nb); $('#nb-title').textContent = nb.title; updatePageInd();
  }
  if (open && ids.has(open) && !writer.busy) {
    app.pages.delete(open);
    const i = app.nb.pageIds.indexOf(open);
    await goToPage(i >= 0 ? i : Math.min(app.pageIdx || 0, app.nb.pageIds.length - 1));
  }
});

async function getPage(id) {
  let p = app.pages.get(id);
  if (!p) {
    p = (await store.getPage(id)) || { id, notebookId: app.nb.id, template: app.nb.template, strokes: [], chat: [] };
    p.strokes ||= []; p.chat ||= [];
    app.pages.set(id, p);
  }
  return p;
}

async function goToPage(i) {
  const nb = app.nb;
  i = Math.max(0, Math.min(nb.pageIds.length - 1, i));
  editor.clearSelection();
  const page = await getPage(nb.pageIds[i]);
  app.pageIdx = i;
  nb.lastPage = i;
  editor.setPage(page);
  updatePageHint();
  updatePageInd();
  updatePaperBtn();
  if (!$('#pages-panel').classList.contains('hidden')) renderPagesPanel();
}

function updatePageInd() {
  $('#page-ind').textContent = `${app.pageIdx + 1} / ${app.nb.pageIds.length}`;
  $('#prev-page').disabled = app.pageIdx === 0;
}

async function insertPage(at, template) {
  const nb = app.nb;
  const page = { id: uid(), notebookId: nb.id, template: template || editor.page?.template || nb.template, strokes: [], chat: [] };
  app.pages.set(page.id, page);
  nb.pageIds.splice(at, 0, page.id);
  await store.putPage(page);
  nb.updated = Date.now();
  await store.putNotebook(nb);
  return page;
}

// The conversation and the lesson in progress belong to the notebook, so the thread
// continues across pages.
app.conversation = () => {
  const nb = app.nb;
  if (!nb) return [];
  if (!nb.chat?.length) { // notebooks from before v0.4.2 kept it on the page
    const legacy = editor.page?.chat || [];
    return legacy.slice(-6);
  }
  return nb.chat.slice(-8);
};
app.saveTurn = turn => {
  const nb = app.nb;
  if (!nb) return;
  nb.chat = [...(nb.chat || []), { ...turn, at: Date.now() }].slice(-12);
  store.putNotebook(nb);
};
app.lesson = () => app.nb?.lesson || null;
app.setLesson = l => {
  if (!app.nb) return;
  app.nb.lesson = { ...l, at: Date.now() };
  store.putNotebook(app.nb);
  updateStartLabel();
};

// The learner's question is kept until its answer is finished, so an answer cut off by a reload or the
// app closing can be asked again. A "Your turn" question planned but never written is not waiting.
app.notePendingAsk = ask => {
  if (!app.nb) return;
  if (ask) app.nb.pendingAsk = { ...ask, at: Date.now(), device: deviceId() }; else if (!app.nb.pendingAsk) return; else delete app.nb.pendingAsk;
  store.putNotebook(app.nb);
};
function deviceId() {
  let id = localStorage.getItem('inkwell.device');
  if (!id) { id = Math.random().toString(36).slice(2, 10); try { localStorage.setItem('inkwell.device', id); } catch { /* private mode */ } }
  return id;
}
function settleInterrupted(nb) {
  if (!nb || writer.busy) return false;
  let changed = false;
  if (nb.lesson?.pending) { nb.lesson = { ...nb.lesson, awaiting: false, check: '', pending: false }; changed = true; }
  if (changed) store.putNotebook(nb);
  return changed;
}

// The main button says "Check answer" when a "Your turn" question is waiting for an answer, else "Teach me".
function updateStartLabel() {
  const waiting = !!app.nb?.lesson?.awaiting;
  $('#start-btn span').textContent = waiting ? 'Check answer' : 'Teach me';
  $('#start-btn').title = waiting ? 'Write your answer on the page, then tap Check answer' : 'Write your question on the page, then tap Teach me';
  updateHintBtn();
}

// "Keep practising / move on" choice buttons after a check-in.
app.offerChoice = options => {
  const bar = $('#choice-bar');
  const l = app.nb?.lesson;
  const isCheckIn = l && !l.review && !l.trace && !options.some(o => /^trace /i.test(o));
  const all = isCheckIn ? [...options, 'Make a summary card'] : options;
  bar.replaceChildren(...all.map((o, i) => h('button', { onclick: () => {
    bar.classList.add('hidden');
    if (o === 'Make a summary card') runAsk({ question: 'Make a summary card', quiet: true, request: 'summary', fresh: true });
    else runAsk({ question: o, quiet: true, anchorY: editor.contentBottom() });
  } }, h('b', {}, 'ABCD'[i]), o)));
  bar.classList.remove('hidden');
  if (isCheckIn) setTimeout(() => proficiencyPop('checkin'), 900);
};

// Real textbook diagrams: from the Inkwell server (shared cache) when hosted, otherwise straight from
// Wikimedia Commons, converted on this device and cached here.
const realCache = new Map();
app.realDiagram = async (query, want = []) => {
  const key = query.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!key) return null;
  if (realCache.has(key)) return realCache.get(key);
  let d = null;
  if (account.hosted) {
    const r = await fetch(`/api/diagram?q=${encodeURIComponent(query)}&labels=${encodeURIComponent(want.join('|'))}`, { headers: { authorization: `Bearer ${await account.token()}` }, cache: 'no-store' });
    d = r.ok ? (await r.json()).diagram : null;
  } else {
    d = await store.getDiagram(key).catch(() => null);
    if (!d) { d = await findDiagram(query, { want }).catch(() => null); if (d) store.putDiagram(key, d).catch(() => {}); }
  }
  realCache.set(key, d);
  return d;
};

// A lesson picture came from a weaker source: counted per topic for the admin's "needs a better picture" list.
// After a lesson: "Show me again", "Go deeper" and "How was that?" share one stack, so they never cover each
// other (top to bottom: replay, deeper, feedback).
{ const bar = document.getElementById('after-bar'); for (const id of ['replay-btn', 'deeper-btn', 'feedback', 'rate-bar']) { const el = document.getElementById(id); if (el && bar) bar.append(el); } }

// Every answer is kept for the admin's Answers view; the learner can rate it 👍/👎 (and say why for 👎).
let rated = null;
function answerParts(raw) { const out = []; const p = new PartParser(x => out.push(x)); p.push(String(raw || '')); p.end(); return out; }
function plainAnswer(raw) {
  const out = answerParts(raw).filter(x => !/^(question|memory)$/i.test(String(x.type || '')));
  return out.map(x => { const t = String(x.type || '').toLowerCase(), text = String(x.text || x.title || x.question || '').trim();
    if (!text) return /diagram/.test(t) ? `[picture: ${x.scene || x.kind || 'diagram'}]` : '';
    return t === 'check' || t === 'quiz' ? `Your turn: ${text}` : /heading|title|section/.test(t) ? `# ${text}` : text; }).filter(Boolean).join('\n');
}
app.logAnswer = async ({ question, raw, pictures, kind, pages = [], check = '' }) => {
  if (!account.hosted || !app.nb) return;
  const L = app.lesson() || {};
  // A handwritten question: the AI's reading of it (the first line of its answer).
  if (!question) question = String(answerParts(raw).find(x => /^question$/i.test(String(x.type || '')))?.text || '').trim() || '(handwritten question)';
  // What the learner saw: a small picture of each page of the answer (their writing, the diagram, the text).
  const snapshots = [];
  // One small picture (the first page of the answer, where its diagram is): about 20 KB.
  for (const pg of pages.slice(0, 1)) { try { if (pg?.strokes?.length) snapshots.push(imageOnce(renderPage(pg, 500), 'image/jpeg', 0.55)); } catch { /* skip */ } }
  try {
    const r = await fetch('/api/answers', { method: 'POST', headers: { authorization: `Bearer ${await account.token()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ question, response: plainAnswer(raw), topic: L.topic || '', subject: L.subject || '', kind, pictures, snapshots, check, notebookId: app.nb.id }) });
    const j = await r.json().catch(() => ({}));
    if (j.id && (kind === 'lesson' || kind === 'answer')) showRateBar(j.id);
  } catch { /* offline: not logged */ }
};
function showRateBar(id) {
  rated = id;
  $('#rate-q').textContent = 'Was this helpful?';
  $('#rate-why').classList.add('hidden');
  $$('#rate-bar .rate-btn').forEach(b => { b.classList.remove('on'); b.disabled = false; b.classList.remove('hidden'); });
  $('#rate-bar').classList.remove('hidden');
}
const hideRateBar = () => { $('#rate-bar').classList.add('hidden'); rated = null; };
async function sendRating(body) {
  try { await fetch('/api/answers?action=rate', { method: 'POST', headers: { authorization: `Bearer ${await account.token()}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { /* offline */ }
}
$('#rate-bar').addEventListener('click', e => {
  const b = e.target.closest('[data-rate]'), why = e.target.closest('[data-why]');
  if (!rated) return;
  if (b) {
    const rating = +b.dataset.rate, id = rated;
    sendRating({ id, rating });
    $$('#rate-bar .rate-btn').forEach(x => { x.classList.toggle('on', x === b); x.disabled = true; });
    if (rating === 1) { $('#rate-q').textContent = 'Thank you!'; setTimeout(() => { if (rated === id) hideRateBar(); }, 1800); }
    else { $('#rate-q').textContent = 'What was the problem?'; $$('#rate-bar .rate-btn').forEach(x => x.classList.add('hidden')); $('#rate-why').classList.remove('hidden'); }
  } else if (why) {
    sendRating({ id: rated, rating: -1, note: why.dataset.why });
    $('#rate-why').classList.add('hidden'); $('#rate-q').textContent = "Thank you! We'll use this to make lessons better.";
    const id = rated; setTimeout(() => { if (rated === id) hideRateBar(); }, 2500);
  }
});

app.reportGap = async (topic, source, note = '') => {
  if (!account.hosted || !topic) return;
  fetch('/api/gap', { method: 'POST', headers: { authorization: `Bearer ${await account.token()}`, 'content-type': 'application/json' }, body: JSON.stringify({ topic, source, note }) }).catch(() => {});
};

// Diagram check results are kept with the diagram so it is checked only once.
app.reportDiagram = async (query, r, { verdicts, topicOk }) => {
  const key = query.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  realCache.delete(key);
  if (account.hosted) {
    fetch('/api/diagram', { method: 'POST', headers: { authorization: `Bearer ${await account.token()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ q: query, verdicts: verdicts || {}, topicOk: topicOk !== false, source: r.source?.title || '' }) }).catch(() => {});
  } else if (topicOk === false) store.putDiagram(key, null).catch(() => {});
  else store.putDiagram(key, r).catch(() => {});
};

// Used by the magic writer when an answer runs past the bottom of the page.
// follow = the learner is looking at the answer's page; otherwise the answer continues without moving them.
app.addPageAfterCurrent = async (fromPage, follow = true) => {
  const idx = app.nb.pageIds.indexOf(fromPage.id);
  const next = app.nb.pageIds[idx + 1];
  const nextPage = next && await getPage(next);
  if (nextPage && !nextPage.strokes.length) { if (follow) await goToPage(idx + 1); else answerContinues(idx + 1); return nextPage; }
  const curId = editor.page?.id;
  const page = await insertPage(idx + 1, fromPage.template);
  if (follow) await goToPage(idx + 1);
  else { app.pageIdx = Math.max(0, app.nb.pageIds.indexOf(curId)); $('#page-ind').textContent = `${app.pageIdx + 1} / ${app.nb.pageIds.length}`; $('#next-page').disabled = app.pageIdx >= app.nb.pageIds.length - 1; answerContinues(idx + 1); }
  return page;
};
function answerContinues(i) { toast(`The answer continues on page ${i + 1} →`, 5000); }

// ---------------------------------------------------------------- diagram highlights, "Show me again", "Go deeper"

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || settings.get('animations') === false;
// A canvas turned into an image and then freed at once (phones allow only a little picture memory).
function imageOnce(cv, type, q) { const url = cv.toDataURL(type, q); cv.width = cv.height = 0; return url; }

// Phones: a picture with parts is pinned under the toolbar while the explanation below it is written, so
// the part that lights up and the sentence naming it are seen together. It shows only while the real
// picture is scrolled out of view.
let pin = null;
function unpin() { if (pin) { pin.cv.width = pin.cv.height = 0; pin.wrap.remove(); pin = null; } }
app.pinPicture = (page, rect) => {
  unpin();
  const cv = h('canvas');
  const wrap = h('div', { class: 'pin-pic' }, cv,
    h('button', { class: 'pin-x', type: 'button', title: 'Make the picture small', 'aria-label': 'Make the picture small', onclick: e => { e.stopPropagation(); if (pin) pin.open = false; } }, '×'),
    h('button', { class: 'pin-chip', type: 'button', onclick: () => { if (pin) pin.open = true; } }, 'Picture'));
  ($('#editor .stage') || document.body).append(wrap);
  pin = { page, rect, wrap, cv, pad: 0 };
  const w = rect.right - rect.left, hgt = rect.bottom - rect.top, dpr = devicePixelRatio || 1;
  const k = Math.min((Math.min(innerWidth, 560) * 0.62) / w, innerHeight * 0.2 / hgt);   // a compact card: the page under it stays readable
  cv.width = Math.round(w * k * dpr); cv.height = Math.round(hgt * k * dpr);
  cv.style.width = `${Math.round(w * k)}px`; cv.style.height = `${Math.round(hgt * k)}px`;
  const ctx = cv.getContext('2d');
  ctx.setTransform(k * dpr, 0, 0, k * dpr, -rect.left * k * dpr, -rect.top * k * dpr);
  drawStrokes(ctx, page.strokes.filter(st => st.ai && st.b[1] < rect.bottom && st.b[3] > rect.top && st.b[0] < rect.right && st.b[2] > rect.left));
  pin.k = k;
  const follow = () => {
    if (!pin || pin.wrap !== wrap) return;
    if ($('#editor').classList.contains('hidden') || !app.nb?.pageIds.includes(page.id)) return unpin();
    // Shown when the explanation has moved on: the picture scrolled out of view on its own page, or the lesson
    // continues on the next pages (on a phone it usually does).
    let show;
    if (editor.page === page) { const [, yb] = editor.pageToClient(rect.left, rect.bottom); show = yb < ($('#editor .stage')?.getBoundingClientRect().top || 0) + 30; }
    else { const d = app.nb.pageIds.indexOf(editor.page?.id) - app.nb.pageIds.indexOf(page.id); show = d >= 1 && d <= 3; }
    // Large while the explanation is being written (parts glow on it); afterwards a small "Picture" button,
    // so it never covers the "Your turn" question or the learner's answer.
    wrap.classList.toggle('show', !!show);
    wrap.classList.toggle('mini', !!show && !writer.busy && !pin.open);
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
};
app.glow = (g, page) => {
  // Also on the pinned copy, when the part is in it.
  if (pin && pin.page === page && pin.wrap.classList.contains('show') && g.x >= pin.rect.left && g.x <= pin.rect.right && g.y >= pin.rect.top && g.y <= pin.rect.bottom && !reduceMotion()) {
    const r = h('div', { class: 'glow-ring pin-glow', style: { left: `${(g.x - pin.rect.left) * pin.k + pin.cv.offsetLeft}px`, top: `${(g.y - pin.rect.top) * pin.k + pin.cv.offsetTop}px` } });
    pin.wrap.append(r); setTimeout(() => r.remove(), 2600);
  }
  if (reduceMotion() || editor.page !== page) return;
  // The ring follows its point while the page scrolls or zooms (writing moves the view down).
  const ring = h('div', { class: 'glow-ring' });
  const place = () => { const [x, y] = editor.pageToClient(g.x, g.y); ring.style.left = `${x}px`; ring.style.top = `${y}px`; };
  place(); document.body.append(ring);
  const end = performance.now() + 2600;
  const follow = () => { if (!ring.isConnected) return; if (performance.now() > end || editor.page !== page) return ring.remove(); place(); requestAnimationFrame(follow); };
  requestAnimationFrame(follow);
};
let replayTimer = null;
app.offerReplay = page => {
  const b = $('#replay-btn');
  b.classList.remove('hidden');
  b.onclick = () => replayGlows(page);
  clearTimeout(replayTimer); replayTimer = setTimeout(() => b.classList.add('hidden'), 30000);
};
async function replayGlows(page) {
  $('#replay-btn').classList.add('hidden');
  for (const g of page.glows || []) {
    if (editor.page !== page) return;
    editor.follow?.(g.y); app.glow(g, page); app.narrate(g.text);
    await new Promise(r => setTimeout(r, 1500));
  }
}
app.offerDeeper = text => {
  const b = $('#deeper-btn');
  $('#deeper-text').textContent = text;
  b.classList.remove('hidden');
  b.onclick = () => { b.classList.add('hidden'); runAsk({ question: `Go deeper: ${text}`, quiet: true, fresh: true }); };
};
app.showHintCard = (text, n) => {
  $('#hint-card-n').textContent = `Hint ${Math.min(3, n)} of 3`;
  $('#hint-card-text').textContent = text;
  $('#hint-card').classList.remove('hidden');
  app.narrate('Hint. ' + text);
};
app.showCorrection = text => {
  $('#hint-card-n').textContent = 'Correction';
  $('#hint-card-text').textContent = text;
  $('#hint-card').classList.remove('hidden');
  app.narrate('A correction. ' + text);
};
$('#hint-card-x').onclick = () => $('#hint-card').classList.add('hidden');

// A notebook cover that came from another device without its preview: the paper now, the first page's
// preview as soon as it is drawn.
function coverFor(nb) {
  const blank = tplPreview(nb.template, 168, 224);
  store.getPage(nb.pageIds[0]).then(pg => {
    if (!pg?.strokes?.length) return;
    pagePreview(pg.id).then(src => { if (src && blank.isConnected) blank.replaceWith(h('img', { src, alt: '' })); });
  }).catch(() => {});
  return blank;
}

// A page's small preview. Pages that came from another device have none (previews are not synced), so it
// is drawn here from the page itself and kept.
async function pagePreview(id) {
  const pg = app.pages?.get(id) || await store.getPage(id);
  if (!pg) return null;
  if (pg.thumb) return pg.thumb;
  pg.thumb = imageOnce(renderPage({ ...pg, strokes: pg.strokes || [] }, 240), 'image/jpeg', 0.8);
  store.putPage(pg, { remote: true }).catch(() => {});   // a preview is not a change to sync
  return pg.thumb;
}

function renderPagesPanel() {
  const list = $('#pages-list');
  const nb = app.nb;
  list.replaceChildren(...nb.pageIds.map((id, i) => {
    const p = app.pages.get(id);
    const thumbSrc = p ? (p === editor.page ? imageOnce(renderPage(p, 240), 'image/jpeg', 0.8) : p.thumb) : null;
    const img = h('img', { alt: `Page ${i + 1}` });
    if (thumbSrc) img.src = thumbSrc;
    else pagePreview(id).then(src => { if (src) img.src = src; });
    return h('div', { class: 'pg' + (i === app.pageIdx ? ' current' : '') },
      h('button', { class: 'pg-thumb', onclick: () => { goToPage(i); $('#pages-panel').classList.add('hidden'); } }, img),
      h('div', { class: 'pg-row' }, h('span', {}, String(i + 1)), h('div', { class: 'spacer' }),
        h('button', { class: 'icon', title: 'Move earlier', disabled: i === 0, html: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>', onclick: () => movePage(i, -1) }),
        h('button', { class: 'icon', title: 'Move later', disabled: i === nb.pageIds.length - 1, html: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>', onclick: () => movePage(i, 1) })));
  }));
}

async function movePage(i, d) {
  const ids = app.nb.pageIds, j = i + d;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  if (app.pageIdx === i) app.pageIdx = j; else if (app.pageIdx === j) app.pageIdx = i;
  await store.putNotebook(app.nb);
  updatePageInd(); renderPagesPanel();
}

async function deleteCurrentPage() {
  const nb = app.nb;
  if (nb.pageIds.length === 1) return toast('A notebook needs at least one page. Use "Clear page" instead.');
  if (!confirm(`Delete page ${app.pageIdx + 1}?`)) return;
  writer.stop();
  const id = nb.pageIds[app.pageIdx];
  nb.pageIds.splice(app.pageIdx, 1);
  app.pages.delete(id);
  dirty.forEach(p => { if (p.id === id) dirty.delete(p); });
  await store.deletePage(id);
  await store.putNotebook(nb);
  await goToPage(Math.min(app.pageIdx, nb.pageIds.length - 1));
}

// ---------------------------------------------------------------- toolbar

function setTool(tool) {
  editor.clearSelection();
  editor.tool = tool;
  const pref = app.toolPrefs[tool];
  if (pref) { editor.color = pref.color; editor.size = SIZES[pref.size] * (tool === 'highlighter' ? 1.2 : 1); }
  $$('#tools .tool').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
  $('#ink-btn').classList.toggle('hidden', !pref);
  $('#ink-btn').previousElementSibling.classList.toggle('hidden', !pref);
  if (pref) $('#ink-dot').style.background = pref.color;
  if (!$('#ink-pop').classList.contains('hidden')) renderInkPop();
  fitPenToPaper();
}
// On the chalkboard a dark pen would be invisible: write in chalk there, and go back to the chosen colour elsewhere.
const CHALK = '#f4f1e6';
function fitPenToPaper() {
  const pref = app.toolPrefs?.[editor.tool];
  if (!pref) return;
  const board = editor.page?.template === 'board';
  editor.color = board && isDark(pref.color) ? CHALK : pref.color;
  $('#ink-dot').style.background = editor.color;
}
function savePrefs() { localStorage.setItem('inkwell.tools', JSON.stringify(app.toolPrefs)); }

function swatch(color, active, onclick) {
  return h('button', { class: 'swatch' + (active ? ' active' : ''), title: color, onclick }, h('i', { style: { background: color } }));
}

// ---- popovers: one open at a time, closed by tapping elsewhere
function closePops() { $$('.popover').forEach(p => p.classList.add('hidden')); }
function openPop(pop, anchor) {
  const wasOpen = !pop.classList.contains('hidden') && pop._anchor === anchor;
  closePops();
  if (wasOpen) return false;
  pop._anchor = anchor;
  pop.classList.remove('hidden');
  const a = anchor.getBoundingClientRect(), r = pop.getBoundingClientRect();
  const left = Math.max(8, Math.min(innerWidth - r.width - 8, a.left + a.width / 2 - r.width / 2));
  pop.style.left = left + 'px';
  pop.style.top = Math.min(innerHeight - r.height - 8, a.bottom + 8) + 'px';
  return true;
}
document.addEventListener('pointerdown', e => {
  if (e.target.closest('.popover') || e.target.closest('[data-pop]')) return;
  const open = $$('.popover').some(p => !p.classList.contains('hidden'));
  closePops();
  if (open && e.target.closest('#stage')) { e.stopPropagation(); e.preventDefault(); }
}, true);

// ---- colour & thickness
function renderInkPop() {
  const pref = app.toolPrefs[editor.tool];
  if (!pref) return;
  $('#ink-colors').replaceChildren(...COLORS.map(c => swatch(c, c === pref.color, () => {
    pref.color = c; savePrefs(); setTool(editor.tool);
  })));
  $('#ink-sizes').replaceChildren(...SIZES.map((sz, i) => h('button', { class: 'size' + (i === pref.size ? ' active' : ''), title: ['Fine', 'Medium', 'Bold'][i], onclick: () => {
    pref.size = i; savePrefs(); setTool(editor.tool);
  } }, h('i', { style: { height: `${2 + i * 3}px`, background: pref.color } }))));
}
$('#ink-btn').dataset.pop = '1';
$('#ink-btn').onclick = () => { if (openPop($('#ink-pop'), $('#ink-btn'))) renderInkPop(); };

// ---- paper
function updatePaperBtn() {
  fitPenToPaper();
  const t = editor.page?.template || 'lined';
  $('#paper-name').textContent = tplName(t);
  $('#paper-icon').replaceChildren(tplPreview(t, 26, 34));
}
function renderPaperPop() {
  tplButtons($('#paper-grid'), editor.page.template, async t => {
    if ($('#paper-all').checked) {
      for (const id of app.nb.pageIds) { const pg = await getPage(id); if (pg.template !== t) { pg.template = t; app.queueSave(pg); } }
    }
    app.nb.template = t; // new pages use it too
    editor.setTemplate(t);
    updatePaperBtn();
    renderPaperPop();
    store.putNotebook(app.nb);
  });
}
$('#paper-btn').dataset.pop = '1';
$('#paper-btn').onclick = () => { if (openPop($('#paper-pop'), $('#paper-btn'))) renderPaperPop(); };

$$('#tools .tool').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
$('#undo').onclick = () => editor.undo();
$('#redo').onclick = () => editor.redo();
$('#back').onclick = () => showLibrary();
$('#nb-title').onclick = () => renameNotebook(app.nb);
$('#prev-page').onclick = () => goToPage(app.pageIdx - 1);
$('#next-page').onclick = async () => {
  if (app.pageIdx === app.nb.pageIds.length - 1) await insertPage(app.pageIdx + 1);
  goToPage(app.pageIdx + 1);
};
$('#add-page').onclick = async () => { await insertPage(app.pageIdx + 1); goToPage(app.pageIdx + 1); };
$('#page-ind').onclick = () => { $('#pages-panel').classList.remove('hidden'); renderPagesPanel(); };
$('#pages-close').onclick = () => $('#pages-panel').classList.add('hidden');

// ---- more menu
$('#more').dataset.pop = '1';
$('#more').onclick = () => openPop($('#more-menu'), $('#more'));
$('#more-menu').addEventListener('click', async e => {
  const act = e.target.closest('button[data-act]')?.dataset.act;
  if (!act) return;
  closePops();
  if (act === 'type') openTypeDialog();
  else if (act === 'learning') showDashboard('editor');
  else if (act === 'draw') openDrawPicker();
  else if (act === 'report') openReport();
  else if (act === 'png') exportPNG();
  else if (act === 'pdf') exportPDF();
  else if (act === 'clear') {
    if (!editor.page.strokes.length || !confirm('Clear everything on this page? (You can undo.)')) return;
    editor.clearSelection(); editor.pushHistory(); editor.page.strokes = []; editor.page.chat = [];
    editor.rebuildCache(); editor.changed();
  } else if (act === 'delete-page') deleteCurrentPage();
});

// Keyboard shortcuts (handy with a Magic Keyboard or on a desktop browser)
document.addEventListener('keydown', e => {
  if (e.target.closest('input, textarea, select, dialog') || $('#editor').classList.contains('hidden')) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? editor.redo() : editor.undo(); }
  else if (!mod && { p: 'pen', n: 'pencil', m: 'marker', h: 'highlighter', e: 'eraser', l: 'lasso' }[e.key]) setTool({ p: 'pen', n: 'pencil', m: 'marker', h: 'highlighter', e: 'eraser', l: 'lasso' }[e.key]);
  else if ((e.key === 'Delete' || e.key === 'Backspace') && editor.sel) editor.deleteSelection();
  else if (e.key === 'Escape') editor.clearSelection();
});

// ---------------------------------------------------------------- selection menu

function showSelMenu(box) {
  const m = $('#sel-menu');
  if (!box || box.bottom < 70 || box.top > innerHeight - 20) return m.classList.add('hidden');
  $('#sel-colors').replaceChildren(...COLORS.slice(0, 6).map(c => swatch(c, false, () => editor.recolorSelection(c))));
  m.classList.remove('hidden');
  const r = m.getBoundingClientRect();
  const x = Math.max(8, Math.min(innerWidth - r.width - 8, (box.left + box.right) / 2 - r.width / 2));
  let y = box.top - r.height - 18;
  if (y < 70) y = Math.min(innerHeight - r.height - 8, box.bottom + 22);
  m.style.left = x + 'px'; m.style.top = y + 'px';
}
$('#sel-menu').addEventListener('click', e => {
  const act = e.target.closest('button[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'delete') editor.deleteSelection();
  else if (act === 'explain') {
    if (!checkVision()) return;
    const image = editor.selectionImage();
    const anchorY = editor.selBox()[3];
    editor.clearSelection();
    runAsk({ question: '', image, anchorY });
  }
});

function currentProvider() {
  if (account.hosted) return account.signedIn ? account.provider() : null;
  const list = providerStore.list();
  return list.find(p => p.id === settings.get('providerId')) || list[0] || null;
}
app.currentProvider = currentProvider;
function checkVision() {
  const p = currentProvider();
  if (p && !p.vision) {
    toast(`"${p.name}" can't read handwriting. Choose a vision model in Settings (or mark it as vision-capable).`, 6000);
    return false;
  }
  return true;
}

// ---------------------------------------------------------------- Start: read the handwritten question

async function runAsk(opts) {
  cancelDesign(); unpin(); hideRateBar();
  for (const id of ['#deeper-btn', '#replay-btn', '#hint-card']) if (opts?.request !== 'hint' || id !== '#hint-card') $(id).classList.add('hidden');
  if (writer.busy) writer.stop(); // a new question interrupts; the conversation so far is kept
  if (account.hosted) {
    if (!(await account.token())) return showAuth('Please sign in again.');
  } else if (!currentProvider()) { toast('First connect an AI model.', 4000); openSettings(); editProvider(null); return; }
  $('#feedback').classList.add('hidden');
  $('#choice-bar').classList.add('hidden');
  if (app.nb) { app.prevAskAt = app.nb.lastAskAt; app.nb.lastAskAt = Date.now(); }
  writer.ask(opts);
}
app.askFailed = () => { if (app.nb && 'prevAskAt' in app) app.nb.lastAskAt = app.prevAskAt; };

// The question is what the learner wrote since they last tapped Start (or the lasso selection).
// Works even if they wrote while the AI was still writing.
function questionInk() {
  if (editor.sel) return editor.selTransformed();
  const S = editor.page.strokes, since = app.nb?.lastAskAt;
  if (since && S.some(st => st.t)) return S.filter(st => !st.ai && st.t > since);
  const out = [];
  for (let i = S.length - 1; i >= 0 && !S[i].ai; i--) out.unshift(S[i]);
  return out;
}

$('#start-btn').onclick = () => {
  if (writer.paused) return handleInterrupt();
  $('#start-btn').classList.remove('ready');
  const p = currentProvider();
  if (!p) { if (account.hosted) return showAuth(); toast('First connect an AI model.', 4000); openSettings(); editProvider(null); return; }
  const strokes = questionInk();
  if (!strokes.length) return toast(app.nb?.lesson?.awaiting ? 'Write your answer on the page, then tap Check answer.' : 'Write your question on the page, then tap Teach me.');
  if (!p.vision && !app.nb?.lesson?.trace) return toast(`"${p.name}" can't read handwriting. Choose a vision model in Settings, or use ⋯ → Use the keyboard instead.`, 8000);
  if (app.nb?.lesson?.trace) { editor.clearSelection(); return scoreTracing(strokes); }
  const lines = inkLines(strokes);
  const image = strokesImage(strokes, editor.page.template, 1100, lines);
  const anchorY = unionBounds(strokes)[3];
  editor.clearSelection();
  runAsk({ question: '', image, anchorY, inkLines: lines });
};

function openTypeDialog() {
  const dlg = $('#type-dlg');
  $('#type-q').value = '';
  $('#type-cancel').onclick = () => dlg.close();
  $('#type-form').onsubmit = e => {
    e.preventDefault();
    const q = $('#type-q').value.trim();
    if (!q) return;
    dlg.close();
    runAsk({ question: q });
  };
  dlg.showModal();
  setTimeout(() => $('#type-q').focus(), 60);
}
$('#ai-skip').onclick = () => writer.skip();
$('#ai-stop').onclick = () => { cancelDesign(); writer.stop(); };

// ---------------------------------------------------------------- export

async function shareOrDownload(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function exportPNG() {
  renderPage(editor.page, PAGE_W).toBlob(b => shareOrDownload(b, `${app.nb.title} - page ${app.pageIdx + 1}.png`), 'image/png');
}
async function exportPDF() {
  await flushSave();
  const root = $('#print-root');
  root.replaceChildren();
  toast('Preparing pages…');
  for (const id of app.nb.pageIds) {
    const p = await getPage(id);
    root.append(h('img', { src: imageOnce(renderPage(p, 1200), 'image/jpeg', 0.92) }));
  }
  await Promise.all([...root.images || root.querySelectorAll('img')].map(i => i.decode?.().catch(() => {})));
  toast('In the print screen, choose “Save to Files” (or pinch out on the preview) to get a PDF.', 6000);
  setTimeout(() => { window.print(); }, 300);
}
window.addEventListener('afterprint', () => $('#print-root').replaceChildren());

// ---------------------------------------------------------------- settings & models

function openSettings() {
  const dlg = $('#settings-dlg');
  if (!dlg.open && !pinOk()) return false;
  $('#set-goal').value = String(settings.get('dailyGoal') || 5);
  $('#set-break').value = String(settings.get('breakAfter') || 'auto');
  renderPinUI();
  renderFonts();
  $('#set-speed').value = settings.get('speed');
  $('#set-effect').value = settings.get('writeEffect');
  $('#set-writeq').checked = settings.get('writeQuestion');
  $('#set-narrate').checked = settings.get('narrate');
  $('#set-finger').value = editor.fingerMode;
  $('#app-version').textContent = APP_VERSION;
  const drawColors = () => $('#set-colors').replaceChildren(...COLORS.slice(0, 7).map(c => swatch(c, c === settings.get('aiColor'), () => { settings.set('aiColor', c); drawColors(); })));
  drawColors();
  $('#models-section').classList.toggle('hidden', account.hosted);
  $('#acct-section').classList.toggle('hidden', !account.hosted);
  if (account.hosted) {
    $('#acct-email').textContent = showLogin(account.session?.email) || 'Signed in';
    $('#acct-usage').textContent = 'Checking today\'s answers…';
    account.me().then(m => { if (m) { $('#acct-usage').textContent = `${m.used} of ${m.quota} answers used today${m.role === 'admin' ? ' · admin' : ''}`; showAdminLinks(m.role === 'admin'); } });
  } else renderProviders();
  renderLearner();
  settingsTabs.refresh();
  if (!dlg.open) dlg.showModal();
}
// Settings as tabs: every section that starts with a heading becomes a tab.
const settingsTabs = (() => {
  const dlg = $('#settings-dlg'), head = dlg.querySelector('.dlg-head');
  const nav = h('nav', { class: 'set-nav' }), panels = h('div', { class: 'set-panels' });
  let panel = null;
  for (const el of [...dlg.children]) {
    if (el === head) continue;
    const title = el.tagName === 'H4' ? el.textContent : el.firstElementChild?.tagName === 'H4' ? el.firstElementChild.textContent : null;
    if (title || !panel) { panel = h('section', { class: 'set-panel' }); panel.dataset.title = title || 'General'; panels.append(panel); }
    panel.append(el);
  }
  const ORDER = ['Learner', 'Goals & breaks', 'Parents', 'Account', 'AI models', 'Magic writing', 'Pen & touch', 'About'];
  [...panels.children].sort((a, b) => ORDER.indexOf(a.dataset.title) - ORDER.indexOf(b.dataset.title)).forEach(p => panels.append(p));
  dlg.append(nav, panels);
  dlg.classList.add('tabbed');
  let current = null;
  const show = t => {
    current = t;
    $$('.set-panel', panels).forEach(p => p.classList.toggle('hidden', p.dataset.title !== t));
    $$('button', nav).forEach(b => b.classList.toggle('active', b.dataset.title === t));
  };
  return {
    refresh() {
      // A tab is hidden when everything in it is hidden (e.g. "AI models" for signed-in learners).
      const visible = $$('.set-panel', panels).filter(p => [...p.children].some(c => !c.classList.contains('hidden')));
      const ADV = ['AI models', 'Magic writing', 'Pen & touch', 'About'];
      const btn = p => h('button', { type: 'button', 'data-title': p.dataset.title, onclick: () => show(p.dataset.title) }, p.dataset.title === 'Magic writing' ? 'Writing & voice' : p.dataset.title);
      const everyday = visible.filter(p => !ADV.includes(p.dataset.title)), adv = visible.filter(p => ADV.includes(p.dataset.title));
      nav.replaceChildren(...everyday.map(btn), ...(adv.length ? [h('small', { class: 'set-sep' }, 'Advanced'), ...adv.map(btn)] : []));
      show(visible.some(p => p.dataset.title === current) ? current : visible[0]?.dataset.title);
    },
  };
})();

// Writing focus: the toolbar and buttons step back while the pen is on the page.
let focusTimer = null;
$('#stage').addEventListener('pointerdown', () => { clearTimeout(focusTimer); $('#editor').classList.add('focus'); });
for (const ev of ['pointerup', 'pointercancel']) $('#stage').addEventListener(ev, () => { clearTimeout(focusTimer); focusTimer = setTimeout(() => $('#editor').classList.remove('focus'), 700); });

$('#lib-settings').onclick = openSettings;
$('#settings-btn').onclick = openSettings;
$('#settings-done').onclick = () => $('#settings-dlg').close();
const FONTS = [
  ['felix', 'Felix', 'Natural handwriting'], ['school', 'School print', 'Clear letters for young learners'],
  ['elfin', 'Elfin', 'Casual print'], ['rounded', 'Rounded print', 'Friendly and round'],
  ['slanted', 'Neat slanted', 'Tidy italic print'], ['allure', 'Allure', 'Joined-up cursive'],
  ['cursive', 'Classic cursive', 'Traditional script'], ['engineer', "Engineer's print", 'Technical capitals style'],
];
async function renderFonts() {
  const cur = settings.get('font');
  const tiles = await Promise.all(FONTS.map(async ([id, name, desc]) => {
    const c = h('canvas', { width: 380, height: 92 });
    loadHand(id).then(hand => {
      const ctx = c.getContext('2d');
      ctx.strokeStyle = settings.get('aiColor'); ctx.lineWidth = 2.4; ctx.lineCap = ctx.lineJoin = 'round';
      const text = 'Hello! ' + name.replace("'", '');
      const sc = Math.min(hand.scale(17), 360 / hand.measure(hand.normalize(text), 1));
      for (const st of hand.line(hand.normalize(text), 8, 58, sc, { jitter: 0.4 })) {
        ctx.beginPath(); ctx.moveTo(st[0], st[1]);
        for (let i = 2; i < st.length; i += 2) ctx.lineTo(st[i], st[i + 1]);
        ctx.stroke();
      }
    });
    return h('button', { type: 'button', class: 'font-tile' + (id === cur ? ' active' : ''), onclick: () => { settings.set('font', id); renderFonts(); } }, c, h('small', {}, desc));
  }));
  $('#set-fonts').replaceChildren(...tiles);
}
$('#set-speed').onchange = e => settings.set('speed', e.target.value);
$('#set-effect').onchange = e => settings.set('writeEffect', e.target.value);
$('#set-goal').onchange = e => { settings.set('dailyGoal', +e.target.value); renderGoal(); };
$('#set-break').onchange = e => { settings.set('breakAfter', e.target.value); renderTimer(); };
$('#set-writeq').onchange = e => settings.set('writeQuestion', e.target.checked);
$('#set-narrate').onchange = e => settings.set('narrate', e.target.checked);
$('#set-finger').onchange = e => setFingerMode(e.target.value);
$('#check-update').onclick = e => { e.preventDefault(); checkForUpdate(true); };

function renderProviders() {
  const cur = currentProvider();
  const list = providerStore.list();
  $('#prov-list').replaceChildren(...list.map(p => {
    const status = h('span', {});
    return h('div', { class: 'prov' },
      h('input', { type: 'radio', name: 'prov', checked: cur && p.id === cur.id, onchange: () => settings.set('providerId', p.id) }),
      h('div', { class: 'info' }, h('b', {}, p.name), h('small', {}, `${p.model} · ${p.baseUrl}`),
        h('div', {}, h('span', { class: 'badge' }, p.type === 'anthropic' ? 'Anthropic' : 'OpenAI-compatible'),
          p.vision ? h('span', { class: 'badge ok' }, 'vision') : null,
          p.apiKey ? h('span', { class: 'badge ok' }, 'key saved') : null,
          location.protocol === 'https:' && /^http:/i.test(p.baseUrl) ? h('span', { class: 'badge err' }, 'needs https') : null,
          status)),
      h('button', { class: 'btn', onclick: async e => {
        const b = e.currentTarget; b.disabled = true; status.className = 'badge'; status.textContent = 'testing…';
        const r = await testProvider(p);
        status.className = 'badge ' + (r.ok ? 'ok' : 'err');
        status.textContent = r.ok ? `works · ${(r.ms / 1000).toFixed(1)} s` : 'failed';
        if (!r.ok) toast(r.error, 9000);
        b.disabled = false;
      } }, 'Test'),
      h('button', { class: 'btn', onclick: () => editProvider(p) }, 'Edit'));
  }));
  if (!list.length) $('#prov-list').append(h('p', { class: 'hint' }, 'No models yet. Tap "Add model" to connect your vLLM server, Ollama, OpenAI, Anthropic or any OpenAI-compatible endpoint.'));
}

function editProvider(p) {
  const dlg = $('#prov-dlg');
  if (!$('#settings-dlg').open && localStorage.getItem('inkwell.pin')) return; // locked behind the parent PIN
  const isNew = !p;
  p = p || { id: '', name: '', type: 'openai', baseUrl: 'https://', model: '', vision: false, apiKey: '' };
  const fill = v => {
    $('#pv-name').value = v.name || ''; $('#pv-type').value = v.type || 'openai'; $('#pv-url').value = v.baseUrl || '';
    $('#pv-model').value = v.model || '';
  };
  fill(p);
  $('#prov-title').textContent = isNew ? 'Add model' : 'Edit model';
  $('#pv-presets').classList.toggle('hidden', !isNew);
  $('#pv-presets').replaceChildren(...Object.entries(PRESETS).map(([k, v]) => h('button', { type: 'button', class: 'chip', onclick: () => fill(v) }, v.name)));
  $('#pv-key').value = p.apiKey || '';
  $('#pv-vision').checked = !!p.vision;
  $('#pv-temp').value = p.temperature ?? ''; $('#pv-max').value = p.maxTokens ?? '';
  $('#pv-extra').value = p.extra || '';
  $('#pv-delete').classList.toggle('hidden', isNew);
  $('#pv-cancel').onclick = () => dlg.close();
  $('#pv-delete').onclick = () => {
    if (!confirm(`Delete "${p.name}"?`)) return;
    providerStore.remove(p.id); renderProviders(); dlg.close();
  };
  const readForm = () => ({
    id: p.id, name: $('#pv-name').value.trim(), type: $('#pv-type').value,
    baseUrl: $('#pv-url').value.trim().replace(/\/+$/, ''), model: $('#pv-model').value.trim(),
    apiKey: $('#pv-key').value.trim(), vision: $('#pv-vision').checked,
    temperature: $('#pv-temp').value, maxTokens: $('#pv-max').value, extra: $('#pv-extra').value.trim(),
  });

  // Test connection: checks the details as typed, before saving.
  $('#pv-steps').replaceChildren();
  $('#pv-models').classList.add('hidden');
  $('#pv-test').onclick = async () => {
    const cfg = readForm();
    if (cfg.extra) { try { JSON.parse(cfg.extra); } catch { return toast('Extra request JSON is not valid JSON.'); } }
    const btn = $('#pv-test'), steps = $('#pv-steps'), rows = {};
    btn.disabled = true;
    steps.replaceChildren();
    $('#pv-models').classList.add('hidden');
    const icon = { ok: '✓', warn: '!', fail: '×', run: '' };
    await testConnection(cfg, ({ key, state, text, models }) => {
      const li = rows[key] || (rows[key] = steps.appendChild(h('li', {})));
      li.className = state;
      li.replaceChildren(h('i', {}, icon[state]), h('span', {}, text));
      if (models?.length > 1) {
        const pick = () => $$('#pv-models .chip').forEach(c => c.classList.toggle('active', c.textContent === $('#pv-model').value));
        $('#pv-models').replaceChildren(...models.slice(0, 60).map(m => h('button', { type: 'button', class: 'chip', onclick: () => { $('#pv-model').value = m; pick(); } }, m)));
        $('#pv-models').classList.remove('hidden');
        pick();
      } else if (models?.length === 1 && !$('#pv-model').value) $('#pv-model').value = models[0];
    }).catch(e => toast(e.message));
    btn.disabled = false;
  };

  $('#prov-form').onsubmit = e => {
    e.preventDefault();
    const cfg = readForm();
    if (cfg.extra) { try { JSON.parse(cfg.extra); } catch { return toast('Extra request JSON is not valid JSON.'); } }
    const saved = providerStore.upsert(cfg);
    if (isNew || providerStore.list().length === 1) settings.set('providerId', saved.id);
    renderProviders();
    dlg.close();
  };
  dlg.showModal();
}
$('#prov-add').onclick = () => editProvider(null);

// ---------------------------------------------------------------- offline & updates

let swReg = null;
async function checkForUpdate(manual) {
  if (!swReg) { if (manual) toast(`Inkwell ${APP_VERSION}. Updates work when the app is installed from its https address.`); return; }
  await swReg.update().catch(() => {});
  if (manual && !swReg.waiting && !swReg.installing) toast(`You have the latest version (${APP_VERSION}).`);
}
function offerUpdate(worker) {
  const t = $('#toast');
  t.replaceChildren('A new version of Inkwell is ready. ', h('button', { class: 'chip', onclick: () => worker.postMessage('skipWaiting') }, 'Update now'));
  t.classList.remove('hidden');
}
if ('serviceWorker' in navigator && window.isSecureContext && APP_VERSION !== 'dev') {
  navigator.serviceWorker.register('sw.js').then(reg => {
    swReg = reg;
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w); });
    });
    // Look for a new version every minute while the app is in use, and whenever it comes back to the front
    // (phones keep a home-screen app open for days, so waiting for a fresh launch is not enough).
    const check = () => { if (!document.hidden && navigator.onLine) reg.update().catch(() => {}); };
    setInterval(check, 60 * 1000);
    document.addEventListener('visibilitychange', check);
    addEventListener('focus', check);
    addEventListener('online', check);
  }).catch(e => console.warn('Service worker failed', e));
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', async () => {
    if (reloading) return; reloading = true;
    await flushSave();
    location.reload();
  });
}

// ---------------------------------------------------------------- finger mode

const FINGER_ICONS = {
  draw: '<svg viewBox="0 0 24 24"><path d="M9 11V5a1.5 1.5 0 013 0v6"/><path d="M12 10V9a1.5 1.5 0 013 0v2"/><path d="M15 11a1.5 1.5 0 013 0v3a6 6 0 01-6 6h-1a5 5 0 01-4-2l-3-4a1.5 1.5 0 012.4-1.8L8 13"/><path d="M3 21l3-2" stroke-dasharray="1.5 2"/></svg>',
  scroll: '<svg viewBox="0 0 24 24"><path d="M12 3v18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3"/></svg>',
};
function fingersDraw() { return editor.fingerMode === 'draw' || (editor.fingerMode === 'auto' && !editor.penSeen); }
function renderFingerBtn() {
  const draw = fingersDraw();
  const b = $('#finger-btn');
  b.innerHTML = draw ? FINGER_ICONS.draw : FINGER_ICONS.scroll;
  b.title = draw ? 'Fingers draw (tap to make fingers scroll)' : 'Fingers scroll (tap to let fingers draw)';
  b.classList.toggle('active', draw && editor.fingerMode === 'draw');
}
function setFingerMode(mode) {
  editor.fingerMode = mode;
  settings.set('fingerMode', mode);
  renderFingerBtn();
}
$('#finger-btn').onclick = () => {
  const mode = fingersDraw() ? 'scroll' : 'draw';
  setFingerMode(mode);
  toast(mode === 'draw' ? 'Fingers draw. Use two fingers to scroll and zoom.' : 'Fingers scroll and zoom. Draw with your stylus.');
};
renderFingerBtn();

// ---------------------------------------------------------------- learning dashboard

let dashFrom = 'library';
async function showDashboard(from) {
  dashFrom = from;
  closePops();
  if (from === 'editor') { writer.stop(); editor.clearSelection(); await flushSave(); }
  $('#library').classList.add('hidden');
  $('#editor').classList.add('hidden');
  $('#dashboard').classList.remove('hidden');
  const p = profile.get();
  $('#dash-sub').textContent = p?.name ? `${p.name}'s progress` : 'Your progress';
  const d = await summary();
  const body = $('#dash-body');
  const pct = d.answers ? Math.round((d.right / d.answers) * 100) : 0;
  const subjectNames = Object.keys(d.subjects);

  const tiles = h('div', { class: 'dash-tiles' },
    tile('Time this week', fmtDuration(d.weekSecs), `Today ${fmtDuration(d.todaySecs)} · Total ${fmtDuration(d.totalSecs)}`),
    tile('Topics learned', String(d.topicCount), subjectNames.length ? `in ${subjectNames.length} subject${subjectNames.length === 1 ? '' : 's'}` : 'Ask a question to start'),
    tile('Answers right', d.answers ? `${d.right} / ${d.answers}` : '–', d.answers ? `${pct}% correct` : 'Answer a "Your turn" question'),
    tile('Stars', `★ ${d.stars}`, d.streak ? `${d.streak}-day streak` : 'Learn today to start a streak'));

  if (!d.topicCount && !d.totalSecs && !d.handwriting.length) {
    body.replaceChildren(tiles, h('div', { class: 'card dash-empty' }, h('b', {}, 'Nothing here yet'),
      'Open a notebook, write a question on the page and tap Teach me. Your topics, answers and time will show up here.'));
    return;
  }

  const timeCard = h('div', { class: 'card' }, h('h3', {}, 'Minutes learning, last 14 days'),
    h('p', { class: 'card-sub' }, `${fmtDuration(d.weekSecs)} this week`));
  const topicsCard = h('div', { class: 'card' }, h('h3', {}, 'Topics'),
    h('p', { class: 'card-sub' }, 'Proficiency comes from your answers to "Your turn" questions. Tap a topic to open its page.'));
  for (const [subject, list] of Object.entries(d.subjects)) {
    topicsCard.append(h('div', { class: 'subject' }, subject));
    for (const t of list) {
      const detail = t.attempts ? `${t.correct} of ${t.attempts} answer${t.attempts === 1 ? '' : 's'} right` : 'Not checked yet';
      topicsCard.append(h('button', { class: 'topic', onclick: () => openTopic(t) },
        h('b', {}, t.name),
        h('span', { class: 'level ' + t.level }, t.level),
        h('small', {}, `Learned ${fmtDate(t.first)} · ${detail}`),
        t.mistakes?.length ? h('span', { class: 'weak' }, 'Practise: ' + t.mistakes.slice(0, 2).join('; ')) : null,
        h('span', { class: 'meter', title: `${Math.round(t.mastery * 100)}%` }, h('i', { style: { width: `${Math.round(t.mastery * 100)}%` } }))));
    }
  }
  if (!subjectNames.length) topicsCard.append(h('p', { class: 'hint' }, 'No topics yet.'));

  const side = h('div', {});
  if (d.handwriting.length) {
    const last = d.handwriting[d.handwriting.length - 1];
    const hw = h('div', { class: 'card' }, h('h3', {}, 'Handwriting'),
      h('p', { class: 'card-sub' }, 'Ask "how is my handwriting?" to get a new score'),
      h('div', { class: 'hw-latest' }, h('b', {}, `${last.score}/${last.max}`), h('span', { class: 'hint' }, `latest · ${fmtDate(last.at)}`)));
    side.append(hw);
    requestAnimationFrame(() => hw.append(columns(hw, d.handwriting.map(x => ({ value: Math.round((x.score / x.max) * 10 * 10) / 10, label: fmtDate(x.at), tip: `${x.score}/${x.max} · ${fmtDate(x.at)}` })), 10, 120)));
  }
  const recent = h('ul', { class: 'recent' }, ...d.recent.map(e => h('li', {},
    h('span', {}, e.kind === 'lesson' ? `Learned ${e.topic}${e.subject && e.subject !== 'General' ? ` (${e.subject})` : ''}`
      : e.kind === 'answer' ? `Answered a question on ${e.topic}: ${e.result === 'correct' ? 'right ✓' : e.result === 'partly' ? 'partly right' : 'not yet'}`
      : e.kind === 'drawing' ? `Drew a ${e.drawing} (${{ trace: 'traced', copy: 'copied', memory: 'from memory' }[e.level] || e.level}) · ${e.score}%`
      : `Handwriting scored ${e.score}/${e.max}`),
    h('small', {}, fmtDate(e.at)))));
  side.append(h('div', { class: 'card' }, h('h3', {}, 'Recent activity'), d.recent.length ? recent : h('p', { class: 'hint' }, 'Nothing yet.')));

  // Learning path: topics in the order learned, then suggested next topics.
  const pathCard = h('div', { class: 'card' }, h('h3', {}, 'Learning path'), h('p', { class: 'card-sub' }, 'What you have learned, and what to learn next (dashed).'));
  for (const [subject, list] of Object.entries(d.subjects)) {
    const ordered = [...list].sort((a, b) => a.first - b.first);
    const learned = new Set(ordered.map(t => t.name.toLowerCase()));
    const next = [...new Set(ordered.flatMap(t => t.next || []))].filter(n => !learned.has(n.toLowerCase())).slice(0, 2);
    const nodes = [];
    ordered.forEach((t, i) => { if (i) nodes.push(h('span', { class: 'arrow' }, '→')); nodes.push(h('span', { class: 'node ' + t.level, title: t.level }, t.name)); });
    next.forEach(n => { nodes.push(h('span', { class: 'arrow' }, '→')); nodes.push(h('span', { class: 'node next', title: 'Suggested next' }, n)); });
    pathCard.append(h('div', { class: 'subject' }, subject), h('div', { class: 'path' }, ...nodes));
  }
  const badges = h('div', { class: 'card' }, h('h3', {}, 'Badges'),
    h('div', { class: 'badges' }, ...badgesFor(d).map(([icon, name, got]) => h('span', { class: 'badge-item' + (got ? '' : ' locked'), title: got ? 'Earned' : 'Not yet' }, h('i', {}, icon), name))));
  body.replaceChildren(tiles, timeCard, pathCard, h('div', { class: 'dash-cols' }, topicsCard, side), badges);
  const days = d.days.map((x, i) => ({ value: x.minutes, label: x.date.toLocaleDateString([], { weekday: 'narrow' }) + ' ' + x.date.getDate(), tip: `${x.minutes} min · ${x.date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}`, today: i === d.days.length - 1 }));
  if (days.every(x => !x.minutes)) timeCard.append(h('div', { class: 'chart-empty' }, 'Your learning time will show here after your first lesson.'));
  else timeCard.append(columns(timeCard, days, null, 180));
}

function tile(label, value, sub) {
  return h('div', { class: 'tile' }, h('span', {}, label), h('b', {}, value), h('small', {}, sub));
}

// A single-series column chart: thin columns with rounded tops, hairline grid, tooltip on hover/tap.
function columns(container, data, fixedMax, height) {
  const NS = 'http://www.w3.org/2000/svg';
  const W = Math.max(260, container.clientWidth - 40), H = height, padL = 30, padB = 22, padT = 8;
  const plotW = W - padL, plotH = H - padB - padT;
  const raw = Math.max(1, ...data.map(d => d.value));
  const max = fixedMax || [4, 10, 20, 30, 40, 60, 90, 120, 180, 240].find(m => m >= raw) || Math.ceil(raw / 120) * 120;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', data.map(d => `${d.tip}`).join('; '));
  const el = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); svg.appendChild(e); return e; };
  for (const v of [0, max / 2, max]) {
    const y = padT + plotH - (v / max) * plotH;
    el('line', { x1: padL, x2: W, y1: y, y2: y, class: 'grid' });
    const t = el('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end', class: 'axis' }); t.textContent = Math.round(v * 10) / 10;
  }
  const band = plotW / data.length, bw = Math.min(24, band * 0.62);
  const tip = $('#dash-tip');
  const narrow = band < 34;
  data.forEach((d, i) => {
    const x = padL + band * i + (band - bw) / 2, hgt = (d.value / max) * plotH, y = padT + plotH - hgt;
    if (hgt > 0) {
      const r = Math.min(4, hgt, bw / 2); // 4px rounded top, square at the baseline
      el('path', { class: 'bar' + (d.today ? ' today' : ''), d: `M${x},${y + hgt} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${y + hgt} Z` });
    }
    if (!narrow || i % 2 === data.length % 2 || d.today) {
      const t = el('text', { x: padL + band * i + band / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis' }); t.textContent = d.label;
    }
    const hit = el('rect', { x: padL + band * i, y: padT, width: band, height: plotH, class: 'hit' });
    const show = () => {
      const b = hit.getBoundingClientRect();
      tip.textContent = d.tip;
      tip.style.left = b.left + b.width / 2 + 'px';
      tip.style.top = (svg.getBoundingClientRect().top + (y / H) * svg.getBoundingClientRect().height) + 'px';
      tip.classList.remove('hidden');
    };
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', () => tip.classList.add('hidden'));
  });
  return svg;
}

async function openTopic(t) {
  if (!t.notebookId) return;
  const nb = await store.getNotebook(t.notebookId);
  if (!nb) return toast('That notebook was deleted.');
  $('#dashboard').classList.add('hidden');
  await openNotebook(nb.id);
  const i = nb.pageIds.indexOf(t.pageId);
  if (i >= 0) await goToPage(i);
}

$('#dash-btn').onclick = () => showDashboard('library');
$('#dash-back').onclick = () => {
  $('#dashboard').classList.add('hidden');
  $('#dash-tip').classList.add('hidden');
  if (dashFrom === 'editor' && app.nb) $('#editor').classList.remove('hidden'); else showLibrary();
};

// Time spent learning: counts while a notebook is open and the learner is active (or the AI is writing).
let lastActive = Date.now();
for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true, capture: true });
setInterval(() => {
  if (document.hidden || $('#editor').classList.contains('hidden')) return;
  if (!writer.busy && Date.now() - lastActive > 120000) return;
  learnlog.addTime(15);
}, 15000);

// Stars and a little celebration for correct answers.
app.addStar = () => {
  const n = learnlog.addStar();
  setTimeout(() => toast(`★ +1 star! You have ${n} star${n === 1 ? '' : 's'} now.`, 3500), 1200);
};
app.celebrate = () => {
  const box = h('div', { class: 'confetti' });
  const colors = ['#2f5bd3', '#1f8a4c', '#e0a800', '#d1352b', '#7b3fbf', '#e2781c'];
  for (let i = 0; i < 60; i++) {
    const piece = h('i', { style: { left: `${Math.random() * 100}%`, background: colors[i % colors.length], animationDelay: `${Math.random() * 0.5}s` } });
    piece.style.setProperty('--dx', `${(Math.random() - 0.5) * 240}px`);
    piece.style.setProperty('--rot', `${Math.random() * 720 - 360}deg`);
    box.append(piece);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 3200);
};

// ---------------------------------------------------------------- pop-up card (fades away by itself)

let popTimer = null, popHideTimer = null;
function showPop({ title, big, sub, meter, text, actions = [], ttl = 9000 }) {
  const c = $('#pop-card');
  clearTimeout(popTimer); clearTimeout(popHideTimer); // a card closing just now must not hide this new one
  c.classList.remove('fading', 'hidden');
  c.replaceChildren(...[
    h('h4', {}, title),
    big ? h('div', { class: 'big' }, big, sub ? h('small', { style: { color: sub.color } }, sub.text) : null) : null,
    meter != null ? h('span', { class: 'meter' }, h('i', { style: { width: `${Math.round(meter * 100)}%` } })) : null,
    text ? h('p', {}, text) : null,
    actions.length ? h('div', { class: 'row' }, ...actions.map(a => h('button', { class: 'btn' + (a.primary ? ' primary' : ''), onclick: () => { hidePop(true); a.run?.(); } }, a.label))) : null,
  ].filter(Boolean));
  c.onpointerdown = () => clearTimeout(popTimer); // touching it keeps it open
  popTimer = setTimeout(() => hidePop(), ttl);
}
function hidePop(fast) {
  const c = $('#pop-card');
  c.classList.add('fading');
  clearTimeout(popHideTimer);
  popHideTimer = setTimeout(() => c.classList.add('hidden'), fast ? 300 : 900);
}

// ---------------------------------------------------------------- session timer & breaks

let sessionStart = Date.now(), lastTick = Date.now(), breakNudged = false, hiddenAt = 0;
const sessionSecs = () => Math.floor((Date.now() - sessionStart) / 1000);
function breakLimit() {
  const v = settings.get('breakAfter') || 'auto';
  if (v !== 'auto') return +v;
  const p = profile.get();
  return (p?.age && p.age < 13) || ['kids', 'middle'].includes(p?.level) ? 20 : 40;
}
function resetSession() { sessionStart = Date.now(); breakNudged = false; renderTimer(); }
function renderTimer() {
  const secs = sessionSecs(), m = Math.floor(secs / 60);
  $('#session-timer span').textContent = m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} m` : `${m}:${String(secs % 60).padStart(2, '0')}`;
  const lim = breakLimit();
  $('#session-timer').classList.toggle('long', !!lim && m >= lim);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 5 * 60 * 1000) resetSession(); // away 5+ minutes counts as a break
});
setInterval(() => {
  const now = Date.now();
  if (now - lastTick > 5 * 60 * 1000) resetSession(); // app was suspended for a while
  lastTick = now;
  if (document.hidden || $('#editor').classList.contains('hidden')) return;
  renderTimer();
  const lim = breakLimit();
  if (lim && !breakNudged && sessionSecs() >= lim * 60 && !writer.busy) { breakNudged = true; proficiencyPop('break'); }
}, 1000);

// Tapping the session clock: take a break, or end the session with a short summary.
async function endSession() {
  writer.stop();
  const mins = Math.max(1, Math.round(sessionSecs() / 60));
  const since = sessionStart;
  const log = (await learnlog.list()).filter(e => e.at >= since);
  const answers = log.filter(e => e.kind === 'answer'), right = answers.filter(e => e.result === 'correct').length;
  const topics = [...new Set(log.filter(e => e.topic).map(e => e.topic))].slice(0, 3);
  const L = app.lesson();
  if (L) app.setLesson({ ...L, awaiting: false, check: '', awaitingChoice: false, sinceCheckIn: 0 });
  $('#choice-bar').classList.add('hidden'); $('#feedback').classList.add('hidden');
  resetSession();
  showPop({
    title: 'Session ended', big: `${mins} min`,
    text: answers.length ? `${right} of ${answers.length} answers right${topics.length ? ` · ${topics.join(', ')}` : ''}. Well done today!` : topics.length ? `You learned about ${topics.join(', ')}. Well done today!` : 'See you next time!',
    actions: [{ label: 'Back to notebooks', primary: true, run: () => showLibrary() }, { label: 'Stay here' }], ttl: 15000,
  });
}
function sessionMenu() {
  const mins = Math.floor(sessionSecs() / 60);
  showPop({ title: 'This session', big: mins < 1 ? 'Just started' : `${mins} min`, text: 'Take a short break, or end the session for today.',
    actions: [{ label: 'End session', run: endSession }, { label: 'Take a break', run: startBreak }, { label: 'Keep going', primary: true }], ttl: 12000 });
}
$('#session-timer').onclick = sessionMenu;
$('#session-timer').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sessionMenu(); } };

let breakTimer = null;
function startBreak() {
  writer.stop();
  const total = (breakLimit() <= 20 ? 5 : 10) * 60;
  const end = Date.now() + total * 1000;
  $('#break-screen').classList.remove('hidden');
  const tick = () => {
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    $('#break-clock').textContent = left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Ready when you are!';
    if (!left) clearInterval(breakTimer);
  };
  clearInterval(breakTimer); tick(); breakTimer = setInterval(tick, 1000);
}
$('#break-done').onclick = () => {
  clearInterval(breakTimer);
  $('#break-screen').classList.add('hidden');
  resetSession();
  toast('Welcome back! The session clock starts again.');
};

// ---------------------------------------------------------------- proficiency pop-up

const LEVEL_COLOR = { Mastered: '#1f7a45', Good: '#2448a8', Learning: '#a85a0c', Started: '#5d5a54', New: '#77736b' };
async function topicProficiency(topic) {
  const d = await summary();
  for (const list of Object.values(d.subjects)) for (const t of list) {
    if (t.name.toLowerCase() !== topic.toLowerCase()) continue;
    const l = app.nb?.lesson, lvl = l?.topic?.toLowerCase() === topic.toLowerCase() ? (l.level || 2) : 2;
    // How much they know: mostly accuracy, plus how far up the difficulty ladder they've climbed.
    const pct = t.attempts ? Math.round((t.mastery * 0.75 + ((lvl - 1) / 4) * 0.25) * 100) : 0;
    return { pct, level: t.level, t };
  }
  return null;
}
async function proficiencyPop(reason) {
  const l = app.nb?.lesson;
  const mins = Math.max(1, Math.floor(sessionSecs() / 60));
  const actions = [{ label: 'Take a break', run: startBreak }, { label: 'Keep going', primary: true }];
  const p = l?.topic && !l.review ? await topicProficiency(l.topic) : null;
  if (!p) {
    if (reason === 'break') showPop({ title: 'Time for a break?', big: `${mins} min`, text: 'You have been learning without a break. A short rest helps your brain remember.', actions, ttl: 14000 });
    return;
  }
  showPop({
    title: `${l.topic} · how much you know`, big: `${p.pct}%`, sub: { text: p.level, color: LEVEL_COLOR[p.level] }, meter: p.pct / 100,
    text: reason === 'break'
      ? `You've been learning for ${mins} minutes without a break. A short break helps you remember. Stop here, or keep going?`
      : `${p.t.correct} of ${p.t.attempts} answers right so far. A good moment for a short break, or keep going!`,
    actions, ttl: 12000,
  });
}

// ---------------------------------------------------------------- daily goal & badges

function goalState() {
  try { const g = JSON.parse(localStorage.getItem('inkwell.goal') || '{}'); if (g.date === dayKey()) return g; } catch {}
  return { date: dayKey(), count: 0, done: false };
}
function renderGoal() {
  const goal = +settings.get('dailyGoal') || 5, g = goalState(), f = Math.min(1, g.count / goal), C = 2 * Math.PI * 15;
  $('#goal-ring').innerHTML = `<svg viewBox="0 0 38 38"><circle class="track" cx="19" cy="19" r="15" stroke-width="4"/><circle class="fill" cx="19" cy="19" r="15" stroke-width="4" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - f)}" transform="rotate(-90 19 19)"/><text x="19" y="22.5" text-anchor="middle">${g.count}/${goal}</text></svg>`;
  $('#goal-ring').classList.toggle('done', g.count >= goal);
  $('#goal-ring').title = `Today's goal: ${g.count} of ${goal} questions answered`;
}
app.onAnswer = () => {
  const g = goalState(), goal = +settings.get('dailyGoal') || 5;
  g.count++;
  if (g.count >= goal && !g.done) {
    g.done = true;
    const days = JSON.parse(localStorage.getItem('inkwell.goalDays') || '[]');
    if (!days.includes(g.date)) days.push(g.date);
    localStorage.setItem('inkwell.goalDays', JSON.stringify(days.slice(-400)));
    setTimeout(() => { app.celebrate(); showPop({ title: "Today's goal", big: 'Goal reached!', text: `You answered ${goal} questions today. Brilliant work!`, ttl: 8000 }); }, 2500);
  }
  localStorage.setItem('inkwell.goal', JSON.stringify(g));
  renderGoal();
};
$('#goal-ring').onclick = () => { const g = goalState(); toast(`Today's goal: ${g.count} of ${+settings.get('dailyGoal') || 5} questions answered.`); };

function badgesFor(d) {
  const goalDays = JSON.parse(localStorage.getItem('inkwell.goalDays') || '[]').length;
  const all = Object.values(d.subjects).flat();
  const best = Math.max(0, ...d.handwriting.map(x => (x.score / x.max) * 10));
  return [
    ['📘', 'First lesson', d.topicCount >= 1], ['⭐', 'First star', d.stars >= 1], ['🌟', '25 stars', d.stars >= 25], ['🏆', '100 stars', d.stars >= 100],
    ['🔥', '3-day streak', d.streak >= 3], ['🚀', '7-day streak', d.streak >= 7], ['🎯', 'Daily goal', goalDays >= 1], ['📅', 'Goal on 7 days', goalDays >= 7],
    ['🧠', 'Topic mastered', all.some(t => t.level === 'Mastered')], ['🗺️', '5 topics', d.topicCount >= 5], ['✍️', 'Neat writer (8/10)', best >= 8],
  ];
}

// ---------------------------------------------------------------- daily review (spaced repetition)

const REVIEW_DAYS = [1, 3, 7, 14, 30];
function dueTopics(d) {
  const reviews = JSON.parse(localStorage.getItem('inkwell.reviews') || '{}'), now = Date.now(), DAY = 864e5, out = [];
  for (const list of Object.values(d.subjects)) for (const t of list) {
    const r = reviews[t.name.toLowerCase()] || { count: 0, last: t.first };
    if ((now - r.last) / DAY >= REVIEW_DAYS[Math.min(r.count, REVIEW_DAYS.length - 1)] - 0.25) out.push(t.name);
  }
  return out.slice(0, 4);
}
async function maybeOfferReview() {
  if (localStorage.getItem('inkwell.reviewOffered') === dayKey()) return;
  const due = dueTopics(await summary());
  if (!due.length) return;
  localStorage.setItem('inkwell.reviewOffered', dayKey());
  showPop({
    title: 'Daily review', big: `${due.length} topic${due.length === 1 ? '' : 's'}`,
    text: `Time to refresh: ${due.join(', ')}. A few quick questions help you remember for much longer.`,
    actions: [{ label: 'Later' }, { label: 'Start review', primary: true, run: () => startReview(due) }], ttl: 15000,
  });
}
function startReview(due) {
  const reviews = JSON.parse(localStorage.getItem('inkwell.reviews') || '{}');
  for (const t of due) { const k = t.toLowerCase(), r = reviews[k] || { count: 0 }; reviews[k] = { count: r.count + 1, last: Date.now() }; }
  localStorage.setItem('inkwell.reviews', JSON.stringify(reviews));
  app.setLesson({ topic: 'Review', subject: 'Review', review: due, level: 2, answered: 0, sinceCheckIn: 0 });
  runAsk({ question: 'Start my daily review', quiet: true, request: 'review', anchorY: editor.contentBottom() });
}

// ---------------------------------------------------------------- hints

function updateHintBtn() {
  const l = app.nb?.lesson;
  const show = !!(l?.awaiting && !l.trace && (l.hints || 0) < 3 && !writer.busy && !$('#editor').classList.contains('hidden'));
  $('#hint-btn').classList.toggle('hidden', !show);
  if (show) $('#hint-btn').lastChild.textContent = (l.hints || 0) ? `Another hint (${l.hints}/3)` : 'Need a hint?';
}
$('#hint-btn').onclick = () => runAsk({ question: 'Can I have a hint?', quiet: true, request: 'hint', anchorY: editor.contentBottom() });

// ---------------------------------------------------------------- tracing practice (scored on the device)

function scoreTracing(strokes) {
  const L = app.nb.lesson, guides = L.trace.guides;
  const gp = [], up = [];
  for (const g of guides) for (let i = 0; i < g.length; i += 2) gp.push(g[i], g[i + 1]);
  for (const st of strokes) for (let i = 0; i < st.pts.length; i += 3) up.push(st.pts[i], st.pts[i + 1]);
  const R2 = 15 * 15;
  const near = (x, y, arr) => { for (let i = 0; i < arr.length; i += 2) { const dx = arr[i] - x, dy = arr[i + 1] - y; if (dx * dx + dy * dy <= R2) return true; } return false; };
  let cov = 0, acc = 0;
  for (let i = 0; i < gp.length; i += 2) if (near(gp[i], gp[i + 1], up)) cov++;
  for (let i = 0; i < up.length; i += 2) if (near(up[i], up[i + 1], gp)) acc++;
  const coverage = cov / Math.max(1, gp.length / 2), accuracy = acc / Math.max(1, up.length / 2);
  const score = Math.max(0, Math.min(10, Math.round(10 * (0.6 * coverage + 0.4 * accuracy))));
  const result = score >= 8 ? 'correct' : score >= 5 ? 'partly' : 'wrong';
  const praise = score >= 8 ? 'Super neat tracing! Your pen stayed right on the dots.' : score >= 5 ? 'Good effort! You traced most of it nicely.' : 'Good try! Tracing takes practice. Let\'s do it again.';
  const tip = coverage < 0.75 ? 'Tip: trace every part of each letter, from the green dot to the end.'
    : accuracy < 0.75 ? 'Tip: go slowly and keep your pen on the dots.'
    : 'Tip: now try writing it once more on your own, without the dots.';
  app.setLesson({ ...L, trace: null, awaiting: false });
  runAsk({
    question: '', quiet: true, anchorY: unionBounds(strokes)[3],
    parts: [
      { type: 'score', value: score, max: 10, label: 'Tracing' },
      { type: 'feedback', result, topic: 'Handwriting practice', subject: 'Handwriting', text: praise },
      { type: 'bullet', text: tip },
      { type: 'choice', text: 'What next?', options: [`Trace "${L.trace.text}" again`, 'Practise a new word'] },
    ],
  });
}

// ---------------------------------------------------------------- parents: PIN and weekly report

function pinOk() {
  const pin = localStorage.getItem('inkwell.pin');
  if (!pin) return true;
  const v = prompt('Parent PIN');
  if (v === pin) return true;
  if (v != null) toast('Wrong PIN.');
  return false;
}
function renderPinUI() {
  const has = !!localStorage.getItem('inkwell.pin');
  $('#pin-btn').textContent = has ? 'Change or remove PIN' : 'Set a parent PIN';
  $('#pin-hint').textContent = has ? 'Settings are locked with a PIN. It is asked for each time Settings opens.' : 'A PIN locks Settings, including AI models and API keys, so children can\'t change them.';
}
$('#pin-btn').onclick = () => {
  const v = prompt(localStorage.getItem('inkwell.pin') ? 'New 4-digit PIN (leave empty to remove the PIN)' : 'Choose a 4-digit parent PIN');
  if (v == null) return;
  if (!v.trim()) { localStorage.removeItem('inkwell.pin'); toast('PIN removed.'); }
  else if (/^\d{4,8}$/.test(v.trim())) { localStorage.setItem('inkwell.pin', v.trim()); toast('PIN set. Settings now ask for it.'); }
  else toast('Use 4 to 8 digits.');
  renderPinUI();
};

async function weeklyReport() {
  const d = await summary(), p = profile.get() || {};
  const log = await learnlog.list(), since = Date.now() - 7 * 864e5, week = log.filter(e => e.at >= since);
  const ans = week.filter(e => e.kind === 'answer'), right = ans.filter(e => e.result === 'correct').length;
  const learned = [...new Set(week.filter(e => e.kind === 'lesson' && e.subject !== 'Review').map(e => e.topic))];
  const mistakes = [...new Set(week.map(e => e.mistake).filter(Boolean))];
  const hw = week.filter(e => e.kind === 'handwriting');
  const all = Object.values(d.subjects).flat();
  const from = new Date(since).toLocaleDateString([], { day: 'numeric', month: 'short' }), to = new Date().toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const row = (...c) => h('tr', {}, ...c.map(x => h('td', {}, x)));
  const report = h('div', { class: 'report' },
    h('h1', {}, `${p.name || 'Learner'}'s weekly learning report`),
    h('div', { class: 'muted' }, `${from} – ${to}${p.age ? ` · age ${p.age}` : ''}`),
    h('div', { class: 'kpis' },
      h('div', {}, h('b', {}, fmtDuration(d.weekSecs)), 'time learning'),
      h('div', {}, h('b', {}, String(learned.length)), 'new topics'),
      h('div', {}, h('b', {}, ans.length ? `${Math.round((right / ans.length) * 100)}%` : '–'), `${right} of ${ans.length} answers right`),
      h('div', {}, h('b', {}, `${d.streak} days`), 'learning streak')),
    h('h2', {}, 'Time per day'),
    h('table', {}, h('tr', {}, ...d.days.slice(-7).map(x => h('th', {}, x.date.toLocaleDateString([], { weekday: 'short' })))), h('tr', {}, ...d.days.slice(-7).map(x => h('td', {}, `${x.minutes} min`)))),
    h('h2', {}, 'Topics and proficiency'),
    all.length ? h('table', {}, h('tr', {}, h('th', {}, 'Topic'), h('th', {}, 'Subject'), h('th', {}, 'Level'), h('th', {}, 'Answers right')),
      ...all.map(t => row(t.name, t.subject, t.level, t.attempts ? `${t.correct} of ${t.attempts}` : 'not checked yet'))) : h('p', { class: 'muted' }, 'No topics yet.'),
    h('h2', {}, 'Things to practise'),
    mistakes.length ? h('ul', {}, ...mistakes.map(m => h('li', {}, m))) : h('p', { class: 'muted' }, 'No repeated mistakes this week.'),
    h('h2', {}, 'Handwriting'),
    hw.length ? h('p', {}, `Average score ${(hw.reduce((a, e) => a + (e.score / (e.max || 10)) * 10, 0) / hw.length).toFixed(1)}/10 over ${hw.length} check${hw.length === 1 ? '' : 's'}.`) : h('p', { class: 'muted' }, 'No handwriting checks this week.'),
    h('h2', {}, 'Suggested next topics'),
    h('p', {}, [...new Set(log.filter(e => e.next?.length).slice(-5).flatMap(e => e.next))].filter(n => !all.some(t => t.name.toLowerCase() === n.toLowerCase())).slice(0, 4).join(', ') || '–'),
    h('p', { class: 'muted', style: { marginTop: '18pt' } }, `Made by Inkwell on ${new Date().toLocaleString()}.`));
  $('#print-root').replaceChildren(report);
  toast('In the print screen, choose "Save to Files" (or share) to keep the PDF.', 6000);
  setTimeout(() => window.print(), 300);
}
$('#report-btn').onclick = weeklyReport;
$('#dash-report').onclick = weeklyReport;

// ---------------------------------------------------------------- learner profile & memories

function openProfile(first = false) {
  const dlg = $('#profile-dlg');
  const p = profile.get() || {};
  $('#pf-name').value = p.name || '';
  $('#pf-age').value = p.age || '';
  $('#pf-level').replaceChildren(...LEVELS.map(([v, l]) => h('option', { value: v, selected: v === (p.level || 'basics') }, l)));
  $('#pf-interests').value = p.interests || '';
  $('#pf-safe').checked = p.childSafe ?? true;
  $('#pf-narrate').checked = !!settings.get('narrate');
  $('#pf-styles').replaceChildren(...STYLES.map(([v, l]) => h('label', {}, h('input', { type: 'checkbox', value: v, checked: (p.styles || ['diagrams', 'steps']).includes(v) }), l)));
  let font = settings.get('font') === 'school' ? 'school' : 'felix';
  const showFont = () => $$('#pf-font button').forEach(b => b.classList.toggle('active', b.dataset.font === font));
  $$('#pf-font button').forEach(b => b.onclick = () => { font = b.dataset.font; showFont(); });
  showFont();
  // The level follows the age unless it is changed by hand.
  let levelTouched = !!p.level && !first;
  const levelName = () => (LEVELS.find(l => l[0] === $('#pf-level').value) || LEVELS[0])[1];
  const showLevel = () => {
    $('#pf-level-line').replaceChildren(...(+$('#pf-age').value || levelTouched
      ? ['Explaining at: ', h('b', {}, levelName()), ' ', h('button', { type: 'button', class: 'linkish', onclick: () => { $('#pf-level-wrap').classList.remove('hidden'); $('#pf-level-line').classList.add('hidden'); } }, 'Change')]
      : ['Your age helps Inkwell explain things at the right level.']));
  };
  $('#pf-level').onchange = () => { levelTouched = true; };
  $('#pf-age').oninput = () => { if (!levelTouched) $('#pf-level').value = levelForAge($('#pf-age').value); showLevel(); };
  $('#pf-level-wrap').classList.add('hidden'); $('#pf-level-line').classList.remove('hidden');
  showLevel();
  // First time: two short steps (who, then how you like to learn). Later: everything on one page.
  let step = 1;
  const show = () => {
    const two = first && step === 2;
    $('#pf-title').textContent = !first ? 'Learner profile' : step === 1 ? 'Welcome! Who is learning?' : 'Help me teach you better';
    $('#pf-intro').textContent = !first ? '' : step === 1 ? 'Inkwell explains things at the right level for you. You can change this any time in Settings.' : 'All optional. You can change these later in Settings.';
    $('#pf-intro').classList.toggle('hidden', !first);
    $('#pf-dots').classList.toggle('hidden', !first);
    $$('#pf-dots i').forEach((d, i) => d.classList.toggle('on', i === step - 1));
    $('#pf-step1').classList.toggle('hidden', first && step === 2);
    $('#pf-step2').classList.toggle('hidden', first && step === 1);
    $('#pf-back').classList.toggle('hidden', !two);
    $('#pf-skip').classList.toggle('hidden', !two);
    $('#pf-go').textContent = first && step === 1 ? 'Next' : first ? 'Start learning' : 'Save';
  };
  $('#pf-back').onclick = () => { step = 1; show(); };
  const save = () => {
    const level = $('#pf-level').value;
    profile.set({
      ...p, name: $('#pf-name').value.trim(), age: +$('#pf-age').value || null, level,
      shift: level !== p.level ? 0 : p.shift || 0,
      interests: $('#pf-interests').value.trim(),
      childSafe: $('#pf-safe').checked,
      styles: $$('#pf-styles input:checked').map(i => i.value),
    });
    settings.set('narrate', $('#pf-narrate').checked);
    if ((settings.get('font') === 'school') !== (font === 'school')) { settings.set('font', font); renderFonts?.(); }
    dlg.close();
    renderLearner();
    if (first && !account.hosted && !providerStore.list().length) { toast('Now connect an AI model.', 3000); openSettings(); editProvider(null); }
    else if (first) setTimeout(startTour, 500);
  };
  $('#pf-skip').onclick = save;
  dlg.oncancel = e => { if (first) e.preventDefault(); };
  $('#profile-form').onsubmit = e => {
    e.preventDefault();
    if (first && step === 1) {
      if (!$('#pf-name').value.trim()) return $('#pf-name').focus();
      step = 2; return show();
    }
    save();
  };
  show();
  dlg.showModal();
}

function renderLearner() {
  const p = profile.get() || {};
  $('#mem-note').textContent = (account.hosted ? 'Saved to your account, so it follows you to every device you sign in on. ' : 'Saved on this device. ')
    + 'The AI adds notes as it learns what you like and find hard, and your "Too easy / Too hard" taps adjust the level.';
  $('#lp-summary').textContent = (p.name || 'Learner') + (p.age ? `, ${p.age}` : '');
  const lvl = (LEVELS.find(l => l[0] === p.level) || LEVELS[3])[1];
  const shift = p.shift ? ` · tuned ${p.shift > 0 ? 'deeper' : 'simpler'} (${p.shift > 0 ? '+' : ''}${p.shift})` : '';
  $('#lp-detail').textContent = lvl + shift + (p.interests ? ` · likes ${p.interests}` : '');
  const list = memories.list();
  $('#mem-list').replaceChildren(...list.slice().reverse().map(m => h('div', { class: 'mem' },
    h('span', {}, m.note, ' ', h('small', {}, m.source === 'ai' ? '· learned by AI' : m.source === 'feedback' ? '· from feedback' : '· added by you')),
    h('button', { title: 'Forget', onclick: () => { memories.remove(m.id); renderLearner(); } }, '×'))));
  if (!list.length) $('#mem-list').append(h('p', { class: 'hint' }, 'Nothing yet. It fills in as you learn.'));
}
$('#lp-edit').onclick = () => openProfile(false);
$('#mem-add').onclick = () => { memories.add($('#mem-new').value, 'user'); $('#mem-new').value = ''; renderLearner(); };
$('#mem-clear').onclick = () => {
  if (!confirm('Forget everything Inkwell has learned about you (and reset the level tuning)?')) return;
  memories.clear();
  const p = profile.get();
  if (p) { p.shift = 0; profile.set(p); }
  renderLearner();
};

let fbTimer = null, fbTopic = '';
app.offerFeedback = topic => {
  fbTopic = topic;
  setTimeout(tidyMemories, 2000);
  // Ask "How was that?" now and then (first lesson, then every third), not after every answer.
  const n = +localStorage.getItem('inkwell.fbCount') || 0;
  localStorage.setItem('inkwell.fbCount', String(n + 1));
  if (n % 3 !== 0) return;
  $('#feedback').classList.remove('hidden');
  clearTimeout(fbTimer);
  fbTimer = setTimeout(() => $('#feedback').classList.add('hidden'), 20000);
};
$('#feedback').addEventListener('click', e => {
  const kind = e.target.closest('[data-fb]')?.dataset.fb;
  if (!kind) return;
  $('#feedback').classList.add('hidden');
  if (kind === 'close') return;
  if (kind === 'report') return openReport();
  profile.feedback(kind, fbTopic);
  learnlog.add({ kind: 'feedback', rating: kind, topic: String(fbTopic || '').slice(0, 80), kinds: app.lesson()?.kinds || [] });
  toast(kind === 'right' ? "Great, I'll keep this level." : kind === 'easy' ? "Got it, I'll go a bit deeper next time." : "Got it, I'll explain more simply next time.");
});

// ---------------------------------------------------------------- "Something's wrong"

function openReport() {
  const dlg = $('#report-dlg');
  const dia = editor.page?.diagrams?.at(-1);
  $$('#report-kinds input').forEach(i => { i.checked = i.value === (dia ? 'label' : 'other'); i.closest('label').classList.toggle('hidden', !dia && (i.value === 'picture' || i.value === 'label')); });
  $('#report-note').value = '';
  $('#report-cancel').onclick = () => dlg.close();
  $('#report-form').onsubmit = async e => {
    e.preventDefault();
    const kind = $('#report-kinds input:checked')?.value || 'other';
    const turn = app.conversation?.().at(-1) || {};
    dlg.close();
    if (!account.hosted) { toast('Thank you. (Reports are collected on the hosted Inkwell.)'); return; }
    try {
      const r = await fetch('/api/report', { method: 'POST', headers: { authorization: `Bearer ${await account.token()}`, 'content-type': 'application/json' },
        body: JSON.stringify({ kind, note: $('#report-note').value.trim(), question: turn.q || '', answer: turn.a || '', topic: app.lesson()?.topic || '', diagram: (kind === 'picture' || kind === 'label') && dia?.real ? dia.search : null, source: dia ? `${dia.source}${dia.search ? ` (${dia.search})` : ''}` : '' }) });
      const j = await r.json().catch(() => ({}));
      toast(j.action === 'replaced' ? 'Thank you! That picture has been set aside; a better one will be found.' : j.action === 'rechecked' ? 'Thank you! The labels will be checked again.' : 'Thank you! The Inkwell team will look at it.', 5000);
    } catch { toast('Thank you. It could not be sent right now; please try again later.'); }
  };
  dlg.showModal();
}

// ---------------------------------------------------------------- first-use guidance

// A faint prompt on an empty page, so a new learner knows where to start. It goes away on the first stroke.
function updatePageHint() {
  const show = !$('#editor').classList.contains('hidden') && !writer.busy && !draw.active && !!editor.page && !editor.page.strokes.length;
  $('#page-hint').classList.toggle('hidden', !show);
}
$('#stage').addEventListener('pointerdown', () => $('#page-hint').classList.add('hidden'));

// One-time tour of the main controls, shown after the welcome (or the first time a notebook opens).
const TOUR = [
  ['#stage', 'Write any question on the page, with a stylus or your finger.'],
  ['#start-btn', 'Then tap Teach me. Inkwell answers right on the page, with a drawing that explains it.'],
  ['#tools', 'Pen, pencil, marker, highlighter, eraser and select. Tap the colour dot to change colour and size.'],
  ['#session-timer', 'Your session clock. Tap it to take a break or end the session. The ring next to it is your daily goal.'],
  ['#more', 'More: My learning, Learn to draw, export pages, or the keyboard if you can\'t write.'],
];
let tourStep = -1;
function startTour() {
  if (localStorage.getItem('inkwell.tour') || $('#editor').classList.contains('hidden')) return;
  if (draw.active || writer.busy || $$('dialog[open]').length) return setTimeout(startTour, 3000); // not over a lesson or a dialog
  tourStep = 0; showTourStep();
}
function showTourStep() {
  const t = $('#tour');
  if (tourStep < 0 || tourStep >= TOUR.length) { t.classList.add('hidden'); $$('.tour-target').forEach(e => e.classList.remove('tour-target')); if (tourStep >= TOUR.length) localStorage.setItem('inkwell.tour', '1'); tourStep = -1; return; }
  const [sel, text] = TOUR[tourStep];
  const target = $(sel);
  $$('.tour-target').forEach(e => e.classList.remove('tour-target'));
  if (sel !== '#stage') target?.classList.add('tour-target');
  $('#tour-text').textContent = text;
  $('#tour-count').textContent = `${tourStep + 1} of ${TOUR.length}`;
  $('#tour-next').textContent = tourStep === TOUR.length - 1 ? 'Got it' : 'Next';
  t.classList.remove('hidden');
  const r = sel === '#stage' ? { left: innerWidth / 2 - 10, right: innerWidth / 2 + 10, top: innerHeight * 0.32, bottom: innerHeight * 0.32 } : target.getBoundingClientRect();
  const w = Math.min(320, innerWidth - 24), below = r.top < innerHeight / 2;
  t.style.width = w + 'px';
  t.style.left = Math.max(12, Math.min(innerWidth - w - 12, (r.left + r.right) / 2 - w / 2)) + 'px';
  t.style.top = below ? (r.bottom + 12) + 'px' : 'auto';
  t.style.bottom = below ? 'auto' : (innerHeight - r.top + 12) + 'px';
  t.classList.toggle('up', !below);
}
$('#tour-next').onclick = () => { tourStep++; showTourStep(); };
$('#tour-skip').onclick = () => { tourStep = TOUR.length; showTourStep(); };

// Escape closes open menus (the ⋯ menu, colour picker…).
document.addEventListener('keydown', e => { if (e.key === 'Escape') closePops(); });

// ---------------------------------------------------------------- library home

// What a notebook's lesson has covered so far, from its saved conversation (no AI needed): the questions
// asked, the headings of the answers, and a "Your turn" question still waiting for an answer.
function lessonSummary(nb) {
  const turns = (nb?.chat || []).filter(t => t && (t.q || t.a));
  const asked = turns.map(t => String(t.q || '').replace(/\s+/g, ' ').trim()).filter(q => q && q.length < 160 && !/^[\[{]/.test(q));
  const covered = [];
  for (const t of turns) for (const line of String(t.a || '').split('\n')) {
    try { const x = JSON.parse(line.trim().replace(/,$/, '')); if (/^(heading|section|title)$/i.test(x.type || '') && x.text) covered.push(String(x.text)); } catch { /* not a part line */ }
  }
  const L = nb?.lesson || {};
  return { asked: [...new Set(asked)].slice(-3), covered: [...new Set(covered)].slice(-4), waiting: L.awaiting && L.check && !L.pending ? String(L.check) : '', topic: L.topic || '',
    interrupted: nb?.pendingAsk?.q ? String(nb.pendingAsk.q) : '' };
}
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

async function renderHome() {
  const box = $('#lib-home');
  const p = profile.get() || {};
  const hr = new Date().getHours();
  const hello = `${hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening'}${p.name ? ', ' + p.name : ''}`;
  const [d, nbs] = await Promise.all([summary(), store.listNotebooks()]);
  const goal = goalState(), target = +settings.get('dailyGoal') || 5;
  const lessons = nbs.filter(n => n.kind !== 'drawings');   // "Continue" is for lessons; drawings have their own card
  const last = lessons.find(n => n.id === localStorage.getItem('inkwell.last')) || lessons.sort((a, b) => (b.syncAt || b.updated || 0) - (a.syncAt || a.updated || 0))[0];
  const all = Object.values(d.subjects).flat().filter(t => !/^Drawing:/.test(t.name));
  const review = all.filter(t => t.attempts && t.level !== 'Mastered').sort((a, b) => (a.mastery - b.mastery) || (a.last - b.last))[0];
  const sub = d.streak > 1 ? `${d.streak} days in a row. Keep it going!` : d.answers ? 'Pick up where you left off, or start something new.' : 'Write any question in a notebook and tap Teach me.';
  const cards = [];
  if (last) {
    const sm = lessonSummary(last);
    cards.push(h('button', { class: 'home-card primary wide', onclick: () => openNotebook(last.id) },
      h('small', {}, sm.waiting ? 'Continue your lesson' : 'Continue'), h('b', {}, sm.topic || last.title),
      h('span', {}, `${last.title} · ${last.pageIds.length} page${last.pageIds.length === 1 ? '' : 's'} · ${ago(last.syncAt || last.updated || Date.now())}`),
      sm.covered.length ? h('span', { class: 'home-sum' }, `Covered so far: ${sm.covered.join(' · ')}`) : sm.asked.length ? h('span', { class: 'home-sum' }, `You asked: ${sm.asked.map(q => `"${q}"`).join(', ')}`) : null,
      sm.waiting ? h('span', { class: 'home-sum wait' }, `Waiting for your answer: "${sm.waiting}"`) : null,
      !sm.waiting && sm.interrupted ? h('span', { class: 'home-sum wait' }, `Cut off before the answer: "${sm.interrupted}"`) : null));
  }
  cards.push(h('div', { class: 'home-card' }, h('small', {}, "Today's goal"), h('b', {}, `${Math.min(goal.count, target)} of ${target}`),
    h('div', { class: 'home-meter' }, h('i', { style: { width: `${Math.min(100, (goal.count / target) * 100)}%` } })), h('span', {}, goal.count >= target ? 'Goal reached. Brilliant!' : 'questions answered today')));
  if (review && last) cards.push(h('button', { class: 'home-card', onclick: async () => { await openNotebook(last.id); runAsk({ question: `Give me one practice question on ${review.name}`, quiet: true, anchorY: editor.contentBottom() }); } },
    h('small', {}, 'Practise'), h('b', {}, review.name), h('span', {}, review.mistakes?.[0] ? `Last time: ${review.mistakes[0]}` : 'A quick question to keep it fresh')));
  cards.push(h('button', { class: 'home-card', onclick: () => openDrawPicker() }, h('small', {}, 'New'), h('b', {}, 'Learn to draw'), h('span', {}, 'Step-by-step drawings with stars for each step')));
  box.replaceChildren(h('div', { class: 'home-hello' }, h('h1', {}, hello), h('p', {}, sub)), h('div', { class: 'home-cards' }, ...cards));
}

// ---------------------------------------------------------------- learn to draw

app.newPlainPage = async () => {
  if (!app.nb) return null;
  const cur = editor.page;
  if (cur && !cur.strokes.length) { editor.setTemplate('blank'); updatePaperBtn(); return cur; }
  const at = app.pageIdx + 1;
  await insertPage(at, 'blank');
  await goToPage(at);
  updatePaperBtn();
  return editor.page;
};
app.drawMode = on => {
  if (on && tourStep >= 0) { $('#tour').classList.add('hidden'); $$('.tour-target').forEach(e => e.classList.remove('tour-target')); tourStep = -1; } // the tour waits for later
  $('#editor').classList.toggle('drawing', on);
  $('#draw-bar').classList.toggle('hidden', !on);
  updateHintBtn(); updatePageHint();
};
// Drawing lessons go into their own "My drawings" notebook, each on a new page at the end, never into a
// lesson notebook.
async function drawingNotebook() {
  let nb = (await store.listNotebooks()).find(n => n.kind === 'drawings');
  if (!nb && app.syncReady) { await Promise.race([app.syncReady, new Promise(r => setTimeout(r, 10000))]); nb = (await store.listNotebooks()).find(n => n.kind === 'drawings'); }
  if (!nb) { nb = await createNotebook('My drawings', 'blank'); nb.kind = 'drawings'; await store.putNotebook(nb); }
  if (app.nb?.id !== nb.id || $('#editor').classList.contains('hidden')) await openNotebook(nb.id);
  await goToPage(app.nb.pageIds.length - 1);   // the new drawing goes after the last one
}
async function ensureNotebook() {
  if (app.nb && !$('#editor').classList.contains('hidden')) return;
  const nbs = await store.listNotebooks();
  const last = nbs.find(n => n.id === localStorage.getItem('inkwell.last')) || nbs[0];
  if (last) await openNotebook(last.id);
  else { await createNotebook('My notebook', 'blank'); const n = (await store.listNotebooks())[0]; if (n) await openNotebook(n.id); }
}
function openDrawPicker(message) {
  const dlg = $('#draw-dlg');
  let pick = null, level = 'trace';
  $('#draw-form .hint').textContent = message || 'Pick something to draw. Inkwell shows it one simple shape at a time.';
  $('#draw-grid').replaceChildren(...SUBJECTS.map(sj => h('button', { type: 'button', class: 'draw-tile', 'data-id': sj.id, onclick: e => {
    pick = sj.id; $$('#draw-grid .draw-tile').forEach(b => b.classList.toggle('active', b === e.currentTarget)); $('#draw-go').disabled = false;
  } }, h('span', { class: 'draw-thumb', html: thumbSVG(sj) }), h('b', {}, sj.name), h('small', {}, `${sj.steps.length} steps`))));
  $$('#draw-level button').forEach(b => { b.classList.toggle('active', b.dataset.level === level); b.onclick = () => { level = b.dataset.level; $$('#draw-level button').forEach(x => x.classList.toggle('active', x === b)); }; });
  $('#draw-go').disabled = true;
  $('#draw-any').value = '';
  $('#draw-any-go').onclick = () => { const v = $('#draw-any').value.trim(); if (!v) return $('#draw-any').focus(); drawAnything(v, level, { dlg }); };
  $('#draw-any').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#draw-any-go').click(); } };
  // Drawings other learners asked for (shared, already checked).
  if (account.hosted) (async () => {
    const r = await fetch('/api/drawing?popular=1', { headers: { authorization: `Bearer ${await account.token()}` }, cache: 'no-store' }).catch(() => null);
    const list = r?.ok ? (await r.json()).drawings || [] : [];
    for (const d of list) {
      const sj = subjectFromSpec(d.name, d.steps).subject;
      if (!sj || SUBJECTS.some(x => x.name.toLowerCase() === sj.name.toLowerCase())) continue;
      $('#draw-grid').append(h('button', { type: 'button', class: 'draw-tile shared', onclick: () => { dlg.close(); drawingNotebook().then(() => draw.start(sj, level)); } },
        h('span', { class: 'draw-thumb', html: thumbSVG(sj) }), h('b', {}, sj.name), h('small', {}, 'Popular')));
    }
  })();
  $('#draw-cancel').onclick = () => dlg.close();
  $('#draw-form').onsubmit = async e => { e.preventDefault(); if (!pick) return; dlg.close(); await drawingNotebook(); draw.start(pick, level); };
  dlg.showModal();
}
app.openDrawPicker = openDrawPicker;
$('#draw-btn').onclick = () => openDrawPicker();
// The AI was asked to teach a drawing.
app.startDrawing = async subject => {
  const sj = findSubject(subject);
  if (sj) { await drawingNotebook(); draw.start(sj.id, 'trace'); }
  else if (subject) drawAnything(subject);
  else openDrawPicker();
};

// "Draw anything": a shared drawing if someone asked for it before, otherwise the AI designs and checks one.
const localDrawings = () => { try { return JSON.parse(localStorage.getItem('inkwell.drawings') || '{}'); } catch { return {}; } };
const drawKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/^(a|an|the) /, '').replace(/s$/, '').replace(/ /g, '-').slice(0, 60);
let designing = false;
let designCtrl = null;
const cancelDesign = () => { if (designCtrl) { designCtrl.abort(); designCtrl = null; designing = false; app.aiStatus(null); } };
async function drawAnything(name, level = 'trace', { dlg = null } = {}) {
  name = String(name || '').trim().slice(0, 40);
  if (!name || designing) return;
  const p = currentProvider();
  if (!p) return toast('First connect an AI model.');
  designing = true;
  // In the picker: it stays open with a progress panel and Cancel until the drawing is ready. From a lesson,
  // a new question, Stop or leaving the notebook cancels it (it must never open later over something else).
  const ctrl = new AbortController();
  designCtrl = ctrl;
  const busy = on => { if (!dlg) return; $('#draw-busy').classList.toggle('hidden', !on); dlg.classList.toggle('designing', on); };
  const status = t => { if (dlg) $('#draw-busy-text').textContent = `${t}…`; else app.aiStatus(t); };
  $('#draw-busy-cancel').onclick = () => { ctrl.abort(); busy(false); designing = false; };
  busy(true); status(`Getting "${name}" ready`);
  try {
    let steps = null;
    if (account.hosted) {
      const r = await fetch(`/api/drawing?q=${encodeURIComponent(name)}`, { headers: { authorization: `Bearer ${await account.token()}` }, cache: 'no-store' }).catch(() => null);
      steps = r?.ok ? (await r.json()).drawing?.steps : null;
    } else steps = localDrawings()[drawKey(name)] || null;
    let subject = steps && subjectFromSpec(name, steps).subject;
    if (!subject) {
      const made = await makeDrawing(p, name, { onStatus: status, signal: ctrl.signal });
      app.aiStatus(null);
      if (ctrl.signal.aborted) return;
      if (made.error) { busy(false); dlg?.close(); openDrawPicker(`I couldn't make a good "${name}" drawing this time (${made.error}). Try another, or pick one of these:`); return; }
      subject = made.subject;
      if (made.score >= 6 && account.hosted) fetch('/api/drawing', { method: 'POST', headers: { authorization: `Bearer ${await account.token()}`, 'content-type': 'application/json' }, body: JSON.stringify({ name, steps: made.steps, score: made.score }) }).catch(() => {});
      else if (made.score >= 6) { const all = localDrawings(); all[drawKey(name)] = made.steps; localStorage.setItem('inkwell.drawings', JSON.stringify(all)); }
    }
    if (ctrl.signal.aborted) return;
    busy(false); dlg?.close();
    await drawingNotebook();
    draw.start(subject, level);
  } catch (e) { busy(false); app.aiStatus(null); if (!ctrl.signal.aborted) toast(`Couldn't make that drawing: ${e.message}`); }
  finally { designing = false; app.aiStatus(null); if (designCtrl === ctrl) designCtrl = null; }
}
// The learner asked for feedback on a finished drawing: the AI looks at it and writes on the page.
app.askDrawingFeedback = (strokes, info) => {
  if (!strokes.length) return toast('Draw something first.');
  app.drawingInfo = info;
  const image = strokesImage(strokes, 'plain', 1100, []);
  runAsk({ question: '', image, request: 'drawing', anchorY: editor.contentBottom() });
};

// ---------------------------------------------------------------- the AI's knowledge of the learner

// The learning record summary that goes into every answer, kept fresh as the learner works.
const refreshDigest = debounce(() => learnerDigest().then(setRecordDigest).catch(() => {}), 1500);
window.addEventListener('inkwell:learner', e => { if (['log', 'synced'].includes(e.detail?.what)) refreshDigest(); });

// When the AI's notes about the learner pile up, it merges them into a few lasting ones instead of
// forgetting the oldest. Runs quietly after an answer; counts as a helper request, not an answer.
let tidying = false;
async function tidyMemories() {
  const list = memories.list(), p = currentProvider();
  if (list.length <= 30 || tidying || writer.busy || !p) return;
  tidying = true;
  try {
    const system = 'You keep a tutor\'s private notes about ONE learner. Merge the notes you are given into at most 12 short, lasting, useful notes (max 20 words each): interests, what they find hard or easy, how they like to learn, their level in each subject, what motivates them. Combine duplicates, prefer the newest when notes disagree, and drop one-off details. Never include personal details such as full name, address, school or phone. Reply ONLY with JSON lines like {"type":"memory","note":"..."}.';
    const found = [], parser = new PartParser(x => found.push(x));
    for await (const d of streamText(p, { question: list.map(m => `- ${m.note}`).join('\n'), history: [], system, kind: 'helper' }, AbortSignal.timeout(90000))) parser.push(d);
    parser.end();
    const notes = found.filter(x => /memory/i.test(x.type || '') && x.note).map(x => String(x.note).trim()).filter(Boolean).slice(0, 12);
    if (notes.length >= 3) memories.replace(list.map(m => m.id), notes);
  } catch (e) { console.warn('memory tidy-up skipped', e); }
  finally { tidying = false; }
}

// ---------------------------------------------------------------- sign in (hosted beta)

let authMode = 'login', afterAuth = null;
function setAuthMode(mode) {
  authMode = mode;
  $$('#auth-seg button').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  $('#au-code-wrap').classList.toggle('hidden', mode !== 'signup' || account.signupOpen);
  $('#au-go').textContent = mode === 'signup' ? 'Create account' : 'Sign in';
  $('#au-pass').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
  $('#au-msg').textContent = '';
}
function showAuth(message, mode) {
  writer.stop();
  for (const v of ['#library', '#editor', '#dashboard', '#landing']) $(v).classList.add('hidden');
  $('#auth').classList.remove('hidden');
  if (mode) authMode = mode;
  setAuthMode(authMode);
  $('#au-msg').textContent = message || '';
  setTimeout(() => $('#au-email').focus(), 50);
}

// The public front page for visitors who are not signed in (hosted beta only).
let landingReady = false;
function showLanding() {
  writer.stop();
  for (const v of ['#library', '#editor', '#dashboard', '#auth']) $(v).classList.add('hidden');
  const L = $('#landing');
  L.classList.remove('hidden');
  if (landingReady) return;
  landingReady = true;
  $$('#landing [data-auth]').forEach(b => b.onclick = () => showAuth('', b.dataset.auth));
  // In-page links scroll inside the landing view.
  $$('#landing a[href^="#"]').forEach(a => a.onclick = e => {
    const t = L.querySelector(a.getAttribute('href'));
    if (!t) return;
    e.preventDefault();
    L.scrollTo({ top: a.getAttribute('href') === '#landing-top' ? 0 : t.offsetTop - 70, behavior: 'smooth' });
  });
  const reveal = els => els.forEach(el => el.classList.add('in'));
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { root: L, rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    $$('#landing .reveal').forEach(el => io.observe(el));
  } else reveal($$('#landing .reveal'));
}
$('#auth-back').onclick = () => showLanding();
$$('#auth-seg button').forEach(b => b.onclick = () => setAuthMode(b.dataset.mode));
$('#auth-form').onsubmit = async e => {
  e.preventDefault();
  const email = $('#au-email').value.trim(), password = $('#au-pass').value;
  $('#au-go').disabled = true; $('#au-msg').textContent = '';
  try {
    if (authMode === 'signup') await account.signup(email, password, $('#au-code').value.trim());
    else await account.login(email, password);
    $('#auth').classList.add('hidden');
    $('#au-pass').value = '';
    const me = await account.me();
    showAdminLinks(me?.role === 'admin');
    await Promise.race([sync.start(me?.id), new Promise(r => setTimeout(r, 6000))]);
    refreshDigest();
    (afterAuth || startApp)();
  } catch (err) { $('#au-msg').textContent = err.message; }
  $('#au-go').disabled = false;
};
$('#acct-signout').onclick = () => {
  if (!confirm('Sign out of Inkwell on this device? Your notebooks stay on this device.')) return;
  account.signOut();
  $('#settings-dlg').close();
  showLanding();
};

// ---------------------------------------------------------------- start

async function startApp() {
  if (!localStorage.getItem('inkwell.mig.speed')) { if (settings.get('speed') === 'normal') settings.set('speed', 'auto'); localStorage.setItem('inkwell.mig.speed', '1'); }
  setTool('pen');
  updatePaperBtn();
  renderGoal(); renderTimer();
  if (!profile.get()) setTimeout(() => openProfile(true), 400);
  let nbs = await store.listNotebooks();
  // On a new device with a slow connection, the learner's notebooks may still be arriving: wait for them
  // before making an empty "My notebook" (which would then appear on every device).
  if (!nbs.length && app.syncReady) { await Promise.race([app.syncReady, new Promise(r => setTimeout(r, 25000))]); nbs = await store.listNotebooks(); }
  if (!nbs.length) { await createNotebook('My notebook', 'lined'); nbs = await store.listNotebooks(); }
  // Every launch (and refresh) starts on the home page; its "Continue" card goes back to the last lesson.
  showLibrary();
}

// Admin accounts get a way into the admin panel from the app.
function showAdminLinks(isAdmin) {
  $('#admin-link').classList.toggle('hidden', !isAdmin);
  $('#acct-admin').classList.toggle('hidden', !isAdmin);
}

(async function boot() {
  // A shared device opens the last signed-in learner's own notebooks, even if the server can't be reached
  // at launch (never the first learner's, which live in the original database).
  try {
    const owner = localStorage.getItem('inkwell.sync.owner'), dbs = JSON.parse(localStorage.getItem('inkwell.sync.dbs') || '{}');
    if (owner && dbs[owner]) useDatabase(dbs[owner]);
  } catch { /* first use */ }
  await account.detect();
  if (account.hosted) {
    const me = account.signedIn ? await account.me() : null;
    if (!me) return showLanding();
    showAdminLinks(me.role === 'admin');
    // Bring this learner's profile, memories and record to this device (don't wait long if offline).
    app.syncReady = sync.start(me.id).catch(() => {});
    await Promise.race([app.syncReady, new Promise(r => setTimeout(r, 6000))]);
  }
  refreshDigest();
  startApp();
})();
