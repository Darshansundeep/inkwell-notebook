import { $, $$, h, uid, toast, settings, debounce, fmtDate } from './util.js';
import { providerStore, testProvider, PRESETS } from './providers.js';
import { APP_VERSION } from './version.js';
import { profile, memories, LEVELS, STYLES, levelForAge } from './profile.js';
import { store } from './store.js';
import { Editor } from './editor.js';
import { MagicWriter } from './ai.js';
import { COLORS, SIZES, PAGE_W, PAPER, drawTemplate, renderPage } from './ink.js';

const TEMPLATES = [['lined', 'Ruled'], ['blank', 'Plain'], ['fourline', '4-line'], ['grid', 'Grid'], ['dot', 'Dots'], ['board', 'Board']];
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
  onChange: page => { app.queueSave(page); },
  onSelection: box => showSelMenu(box),
  onPen: () => renderFingerBtn(),
  onView: () => { if (editor.sel && !editor.action && !editor.pointers.size) showSelMenu(editor.selClientBox()); },
});
editor.fingerMode = settings.get('fingerMode') || 'auto';
const writer = new MagicWriter(editor, app);

app.toast = toast;
app.narrate = text => {
  if (!settings.get('narrate') || !window.speechSynthesis) return;
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
};
app.aiStatus = text => {
  $('#ai-status').classList.toggle('hidden', !text);
  if (text) $('#ai-status-text').textContent = text;
  $('#ask-go').disabled = !!text;
};

// ---------------------------------------------------------------- saving

const dirty = new Set();
const saveNow = async () => {
  const pages = [...dirty]; dirty.clear();
  for (const p of pages) {
    p.thumb = renderPage(p, 240).toDataURL('image/jpeg', 0.8);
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
  writer.stop();
  editor.clearSelection();
  await flushSave();
  app.nb = null;
  $('#editor').classList.add('hidden');
  $('#library').classList.remove('hidden');
  const grid = $('#nb-grid');
  grid.replaceChildren();
  grid.append(h('div', { class: 'nb-card' },
    h('button', { class: 'nb-cover nb-new', onclick: () => openNewNotebook() }, h('div', {}, h('span', {}, '+'), 'New notebook'))));
  for (const nb of await store.listNotebooks()) {
    grid.append(h('div', { class: 'nb-card' },
      h('button', { class: 'nb-cover', onclick: () => openNotebook(nb.id) }, nb.cover ? h('img', { src: nb.cover, alt: '' }) : null),
      h('div', { class: 'nb-meta' },
        h('div', {}, h('b', {}, nb.title), h('small', {}, `${nb.pageIds.length} page${nb.pageIds.length === 1 ? '' : 's'} · ${fmtDate(nb.updated)}`)),
        h('button', { class: 'icon', title: 'Rename or delete', html: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>', onclick: () => notebookMenu(nb) }))));
  }
}

async function notebookMenu(nb) {
  const name = prompt(`Rename "${nb.title}" (or type DELETE to delete it):`, nb.title);
  if (name == null) return;
  if (name.trim() === 'DELETE') {
    if (!confirm(`Delete "${nb.title}" and all ${nb.pageIds.length} pages? This cannot be undone.`)) return;
    await store.deleteNotebook(nb);
  } else if (name.trim()) {
    nb.title = name.trim(); await store.putNotebook(nb);
  }
  showLibrary();
}

function tplPreview(t, w = 36, hgt = 48) {
  const c = h('canvas', { width: w * 2, height: hgt * 2 });
  const ctx = c.getContext('2d');
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, c.width, c.height);
  ctx.scale(c.width / PAGE_W, c.width / PAGE_W);
  ctx.lineWidth = 6;
  drawTemplate(ctx, t);
  return c;
}

function tplButtons(container, current, onPick) {
  container.replaceChildren(...TEMPLATES.map(([t, label]) =>
    h('button', { type: 'button', class: 'tpl' + (t === current ? ' active' : ''), onclick: () => onPick(t) }, tplPreview(t), label)));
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
  app.nb = nb;
  app.pages = new Map();
  localStorage.setItem('inkwell.last', id);
  $('#library').classList.add('hidden');
  $('#editor').classList.remove('hidden');
  $('#nb-title').textContent = nb.title;
  await goToPage(Math.min(nb.lastPage || 0, nb.pageIds.length - 1));
}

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
  updatePageInd();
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

// Used by the magic writer when an answer runs past the bottom of the page.
app.addPageAfterCurrent = async fromPage => {
  const idx = app.nb.pageIds.indexOf(fromPage.id);
  const next = app.nb.pageIds[idx + 1];
  const nextPage = next && await getPage(next);
  if (nextPage && !nextPage.strokes.length) { await goToPage(idx + 1); return nextPage; }
  const page = await insertPage(idx + 1, fromPage.template);
  await goToPage(idx + 1);
  return page;
};

function renderPagesPanel() {
  const list = $('#pages-list');
  const nb = app.nb;
  list.replaceChildren(...nb.pageIds.map((id, i) => {
    const p = app.pages.get(id);
    const thumbSrc = p ? (p === editor.page ? renderPage(p, 240).toDataURL('image/jpeg', 0.8) : p.thumb) : null;
    const img = h('img', { alt: `Page ${i + 1}` });
    if (thumbSrc) img.src = thumbSrc;
    else store.getPage(id).then(pg => { if (pg?.thumb) img.src = pg.thumb; });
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
  renderColorBar(); renderSizes();
}
function savePrefs() { localStorage.setItem('inkwell.tools', JSON.stringify(app.toolPrefs)); }

function swatch(color, active, onclick) {
  return h('button', { class: 'swatch' + (active ? ' active' : ''), title: color, onclick }, h('i', { style: { background: color } }));
}
function renderColorBar() {
  const pref = app.toolPrefs[editor.tool];
  $('#colors').classList.toggle('hidden', !pref);
  $('#sizes').classList.toggle('hidden', !pref);
  if (!pref) return;
  $('#colors').replaceChildren(...COLORS.map(c => swatch(c, c === pref.color, () => {
    pref.color = c; editor.color = c; savePrefs(); renderColorBar();
  })));
}
function renderSizes() {
  const pref = app.toolPrefs[editor.tool];
  if (!pref) return;
  $('#sizes').replaceChildren(...SIZES.map((s, i) => h('button', { class: 'size' + (i === pref.size ? ' active' : ''), title: ['Fine', 'Medium', 'Bold'][i], onclick: () => {
    pref.size = i; savePrefs(); setTool(editor.tool);
  } }, h('i', { style: { width: `${4 + i * 3}px`, height: `${4 + i * 3}px` } }))));
}

$$('#tools .tool').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
$('#undo').onclick = () => editor.undo();
$('#redo').onclick = () => editor.redo();
$('#back').onclick = () => showLibrary();
$('#prev-page').onclick = () => goToPage(app.pageIdx - 1);
$('#next-page').onclick = async () => {
  if (app.pageIdx === app.nb.pageIds.length - 1) await insertPage(app.pageIdx + 1);
  goToPage(app.pageIdx + 1);
};
$('#add-page').onclick = async () => { await insertPage(app.pageIdx + 1); goToPage(app.pageIdx + 1); };
$('#page-ind').onclick = () => { $('#pages-panel').classList.remove('hidden'); renderPagesPanel(); };
$('#pages-close').onclick = () => $('#pages-panel').classList.add('hidden');

// "More" menu
$('#more').onclick = e => {
  e.stopPropagation();
  const m = $('#more-menu');
  if (!m.classList.contains('hidden')) return m.classList.add('hidden');
  tplButtons($('#tpl-row'), editor.page.template, t => { editor.setTemplate(t); m.classList.add('hidden'); });
  m.classList.remove('hidden');
};
document.addEventListener('pointerdown', e => {
  const m = $('#more-menu');
  if (!m.classList.contains('hidden') && !m.contains(e.target) && !$('#more').contains(e.target)) m.classList.add('hidden');
});
$('#more-menu').addEventListener('click', async e => {
  const act = e.target.closest('button[data-act]')?.dataset.act;
  if (!act) return;
  $('#more-menu').classList.add('hidden');
  if (act === 'png') exportPNG();
  else if (act === 'pdf') exportPDF();
  else if (act === 'clear') {
    if (!editor.page.strokes.length || !confirm('Clear everything on this page? (You can undo.)')) return;
    editor.clearSelection(); editor.pushHistory(); editor.page.strokes = []; editor.page.chat = [];
    editor.rebuildCache(); editor.changed();
  } else if (act === 'delete-page') deleteCurrentPage();
  else if (act === 'settings') openSettings();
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
  else if (act === 'explain' || act === 'ask') {
    if (!checkVision()) return;
    const image = editor.selectionImage();
    const anchorY = editor.selBox()[3];
    if (act === 'explain') { editor.clearSelection(); runAsk({ question: 'Explain this.', image, anchorY }); }
    else openAsk({ image, anchorY });
  }
});

function currentProvider() {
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

// ---------------------------------------------------------------- ask bar

let attachment = null; // { image, anchorY } from a lasso selection
function setAttachment(att) {
  attachment = att;
  $('#ask-att').classList.toggle('hidden', !att);
  if (att) $('#ask-att img').src = att.image;
  $('#ask-q').placeholder = att ? 'What should I explain about this? (Leave empty to just read and answer it)' : 'What do you want to learn? Type, dictate, or write here';
}
$('#ask-att-x').onclick = () => setAttachment(null);

function runAsk(opts) {
  if (writer.busy) return toast('Still writing the last answer…');
  if (!currentProvider()) { toast('First add an AI model in Settings.', 4000); openSettings(); return; }
  $('#feedback').classList.add('hidden');
  writer.ask(opts);
}

// "Ask about it…" from the lasso menu: attach the ink and jump to the question bar.
function openAsk({ image, anchorY }) {
  setAttachment({ image, anchorY });
  $('#ask-q').focus();
}

$('#askbar').onsubmit = e => {
  e.preventDefault();
  const q = $('#ask-q').value.trim();
  if (!q && !attachment) { $('#ask-q').focus(); return toast('Write or type a question first.'); }
  recognition?.stop();
  $('#ask-q').blur();
  editor.clearSelection();
  runAsk({ question: q, image: attachment?.image, anchorY: attachment?.anchorY });
  $('#ask-q').value = '';
  setAttachment(null);
};

let recognition = null;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
$('#ask-mic').classList.toggle('hidden', !(SR && window.isSecureContext));
$('#ask-mic').onclick = () => {
  if (recognition) { recognition.stop(); return; }
  recognition = new SR();
  recognition.lang = navigator.language || 'en-US';
  recognition.interimResults = true;
  const base = $('#ask-q').value;
  recognition.onresult = ev => { $('#ask-q').value = (base + ' ' + [...ev.results].map(r => r[0].transcript).join('')).trim(); };
  recognition.onend = () => { recognition = null; $('#ask-mic').classList.remove('rec'); };
  recognition.start();
  $('#ask-mic').classList.add('rec');
};
$('#ai-skip').onclick = () => writer.skip();
$('#ai-stop').onclick = () => writer.stop();

function fillProviderSelect() {
  const sel = $('#ask-provider'), list = providerStore.list(), cur = currentProvider();
  sel.replaceChildren(...list.map(p => h('option', { value: p.id, selected: p === cur || (cur && p.id === cur.id) }, p.name)));
  if (!list.length) sel.append(h('option', { value: '' }, 'No model yet'));
  sel.onchange = () => {
    if (!sel.value) return openSettings();
    settings.set('providerId', sel.value);
  };
}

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
    root.append(h('img', { src: renderPage(p, 1200).toDataURL('image/jpeg', 0.92) }));
  }
  await Promise.all([...root.images || root.querySelectorAll('img')].map(i => i.decode?.().catch(() => {})));
  toast('In the print screen, choose “Save to Files” (or pinch out on the preview) to get a PDF.', 6000);
  setTimeout(() => { window.print(); }, 300);
}
window.addEventListener('afterprint', () => $('#print-root').replaceChildren());

// ---------------------------------------------------------------- settings & models

function openSettings() {
  const dlg = $('#settings-dlg');
  $('#set-font').value = settings.get('font');
  $('#set-speed').value = settings.get('speed');
  $('#set-writeq').checked = settings.get('writeQuestion');
  $('#set-narrate').checked = settings.get('narrate');
  $('#set-finger').value = editor.fingerMode;
  $('#app-version').textContent = APP_VERSION;
  const drawColors = () => $('#set-colors').replaceChildren(...COLORS.slice(0, 7).map(c => swatch(c, c === settings.get('aiColor'), () => { settings.set('aiColor', c); drawColors(); })));
  drawColors();
  renderProviders();
  renderLearner();
  if (!dlg.open) dlg.showModal();
}
$('#lib-settings').onclick = openSettings;
$('#settings-btn').onclick = openSettings;
$('#settings-done').onclick = () => { $('#settings-dlg').close(); fillProviderSelect(); };
$('#set-font').onchange = e => settings.set('font', e.target.value);
$('#set-speed').onchange = e => settings.set('speed', e.target.value);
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
      h('input', { type: 'radio', name: 'prov', checked: cur && p.id === cur.id, onchange: () => { settings.set('providerId', p.id); fillProviderSelect(); } }),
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
  fillProviderSelect();
}

function editProvider(p) {
  const dlg = $('#prov-dlg');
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
  $('#prov-form').onsubmit = e => {
    e.preventDefault();
    const extra = $('#pv-extra').value.trim();
    if (extra) { try { JSON.parse(extra); } catch { return toast('Extra request JSON is not valid JSON.'); } }
    const saved = providerStore.upsert({
      id: p.id, name: $('#pv-name').value.trim(), type: $('#pv-type').value,
      baseUrl: $('#pv-url').value.trim().replace(/\/+$/, ''), model: $('#pv-model').value.trim(),
      apiKey: $('#pv-key').value.trim(), vision: $('#pv-vision').checked,
      temperature: $('#pv-temp').value, maxTokens: $('#pv-max').value, extra,
    });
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
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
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

// ---------------------------------------------------------------- learner profile & memories

function openProfile(first = false) {
  const dlg = $('#profile-dlg');
  const p = profile.get() || {};
  $('#pf-title').textContent = first ? 'Welcome! Who is learning?' : 'Learner profile';
  $('#pf-intro').classList.toggle('hidden', !first);
  $('#pf-name').value = p.name || '';
  $('#pf-age').value = p.age || '';
  $('#pf-level').replaceChildren(...LEVELS.map(([v, l]) => h('option', { value: v, selected: v === (p.level || 'basics') }, l)));
  $('#pf-interests').value = p.interests || '';
  $('#pf-styles').replaceChildren(...STYLES.map(([v, l]) => h('label', {}, h('input', { type: 'checkbox', value: v, checked: (p.styles || ['diagrams', 'steps']).includes(v) }), l)));
  let levelTouched = !!p.level;
  $('#pf-level').onchange = () => { levelTouched = true; };
  $('#pf-age').oninput = () => { if (!levelTouched) $('#pf-level').value = levelForAge($('#pf-age').value); };
  dlg.oncancel = e => { if (first) e.preventDefault(); };
  $('#profile-form').onsubmit = e => {
    e.preventDefault();
    const level = $('#pf-level').value;
    profile.set({
      ...p, name: $('#pf-name').value.trim(), age: +$('#pf-age').value || null, level,
      shift: level !== p.level ? 0 : p.shift || 0,
      interests: $('#pf-interests').value.trim(),
      styles: $$('#pf-styles input:checked').map(i => i.value),
    });
    dlg.close();
    renderLearner();
    if (first && !providerStore.list().length) { toast('Now connect an AI model.', 3000); openSettings(); editProvider(null); }
  };
  dlg.showModal();
}

function renderLearner() {
  const p = profile.get() || {};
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
  $('#feedback').classList.remove('hidden');
  clearTimeout(fbTimer);
  fbTimer = setTimeout(() => $('#feedback').classList.add('hidden'), 20000);
};
$('#feedback').addEventListener('click', e => {
  const kind = e.target.closest('[data-fb]')?.dataset.fb;
  if (!kind) return;
  $('#feedback').classList.add('hidden');
  if (kind === 'close') return;
  profile.feedback(kind, fbTopic);
  toast(kind === 'right' ? "Great, I'll keep this level." : kind === 'easy' ? "Got it, I'll go a bit deeper next time." : "Got it, I'll explain more simply next time.");
});

// ---------------------------------------------------------------- start

(async function start() {
  setTool('pen');
  fillProviderSelect();
  if (!profile.get()) setTimeout(() => openProfile(true), 400);
  let nbs = await store.listNotebooks();
  if (!nbs.length) { await createNotebook('My notebook', 'lined'); nbs = await store.listNotebooks(); }
  const last = localStorage.getItem('inkwell.last');
  if (last && nbs.some(n => n.id === last)) openNotebook(last);
  else if (nbs.length === 1) openNotebook(nbs[0].id);
  else showLibrary();
})();
