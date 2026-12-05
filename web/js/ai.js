// The magic writer: gets a structured answer from the model, plans it so the whole answer fits on
// one page, then writes it with an animated pen at a pace that suits the learner, diagram first.
// Finished strokes become normal ink.
import { PAGE_W, PAGE_H, MARGIN_X, makeStroke, templateGrid } from './ink.js';
import { learnerContext, memories, profile } from './profile.js';
import { loadHand } from './handwriting.js';
import { layoutDiagram, roughLine, roughPoly, roughRect, roughEllipse, roughStar, candidateLabels } from './diagram.js';
import { settings, rand } from './util.js';
import { learnlog } from './learnlog.js';
import { streamText, PartParser, explainFetchError, SYSTEM_PROMPT } from './providers.js';
import { checkDiagram, checkSketch, diagramImage } from './verify.js';
import { sceneFor, scenePart, sceneFits, SCENES } from './scenes.js';

const RIGHT = PAGE_W - 96;
const BOTTOM = PAGE_H - 84;

// Pen speed in page units per second (a letter is roughly 120 units of pen travel).
const SPEEDS = { veryslow: 420, slow: 800, normal: 1600, fast: 3200 };
// "Auto": write about as fast as a learner of that age can follow (young children ~3 letters a second).
const AGE_SPEED = { kids: 380, middle: 520, high: 750, basics: 950, intermediate: 1150, advanced: 1350 };
const AGE_PAUSE = { kids: 1.5, middle: 1.25, high: 1, basics: 0.9, intermediate: 0.75, advanced: 0.6 };

function pace() {
  const sp = settings.get('speed');
  const level = profile.get()?.level || 'basics';
  if (sp === 'auto') return { speed: AGE_SPEED[level] || 950, pause: AGE_PAUSE[level] || 1 };
  return { speed: SPEEDS[sp] || SPEEDS.normal, pause: sp === 'fast' ? 0.3 : sp === 'normal' ? 0.6 : 1 };
}

export function verdict(part) {
  const r = String(part.result || part.verdict || '').toLowerCase();
  return /part|almost|close|half/.test(r) ? 'partly' : /wrong|incorrect|not|no\b|false/.test(r) ? 'wrong' : 'correct';
}

const snap = (s, y) => s.g.top + Math.max(0, Math.ceil((y - s.g.top) / s.g.step)) * s.g.step;

// Splits an answer at "section" parts. A section is a lesson (needs a visual) when it has a heading,
// a section title, or explanation text; feedback, scores, tracing and handwriting notes are not.
// A picture built on the device from the lesson's own points, when no textbook diagram was found and
// the AI could not draw one in time: nested rings for layers, a top-to-bottom chain for steps, otherwise
// a mind map. It never needs the network, so every lesson section always has a visual.
// The named items a lesson section lists ("1. Crust - the thin rocky skin", "Topsoil: dark and rich").
// What a learner is told when the model fails: plain words, never the server's raw error text.
function learnerError(provider, e) {
  const m = String(e?.message || ''), code = +(m.match(/^(\d{3})\b/) || [])[1] || +(m.match(/\b(4\d\d|5\d\d)\b/) || [])[1];
  if (provider?.id === 'inkwell' && /limit|today/i.test(m) && code === 429) return m.replace(/^\d{3}:\s*/, '');   // daily limit messages are written for learners
  if (code === 429) return 'The tutor is very busy right now. Please try again in a minute.';
  if (code >= 500 || code === 502 || code === 503) return 'The tutor could not answer just now. Please try again in a moment.';
  if (code === 401 || code === 403) return 'The tutor is not available right now. Please tell a grown-up or the Inkwell admin.';
  if (e instanceof TypeError || /fetch|network/i.test(m)) return 'No connection to the tutor. Check the internet and try again.';
  return 'Something went wrong. Please try again.';
}

export function listItems(sec) {
  const textOf = p => String(p.text || p.title || '');
  const items = [];
  for (const line of sec.parts.filter(p => /^(bullet|step|text|list)$/i.test(String(p.type || ''))).flatMap(p => Array.isArray(p.items) ? p.items.map(String) : [textOf(p)])) {
    const m = line.replace(/^\s*(?:[•*-]|\(?\d+[.)])\s*/, '').match(/^([^.:;,–—-]{2,32}?)\s*(?:\s[-–—]\s|:)\s*\S/);
    if (m && m[1].trim().split(/\s+/).length <= 4) items.push(m[1].trim().replace(/^the\s+/i, '').replace(/^./, c => c.toUpperCase()));
  }
  return items;
}

// The options a scene needs that only the lesson can give (which layers, which living things), or null
// when the lesson doesn't give them (then that scene is not used for this section).
export function sceneOptions(name, sec, text) {
  if (name === 'layers') { const items = listItems(sec); return items.length >= 2 ? { layers: items.slice(0, 7), title: sec.title } : null; }
  if (name === 'food_chain') {
    const chain = (text.match(/([A-Za-z][A-Za-z ]{1,20}?)(?:\s*(?:→|->|⟶)\s*[A-Za-z][A-Za-z ]{1,20}?)+/) || [''])[0];
    const org = chain ? chain.split(/\s*(?:→|->|⟶)\s*/).map(w => w.trim()).filter(Boolean) : listItems(sec);
    return org.length >= 2 ? { organisms: org.slice(0, 6), title: sec.title } : null;
  }
  return { title: sec.title, topic: text.slice(0, 300) };
}

export function localVisual(sec, topic) {
  const textOf = p => String(p.text || p.title || '');
  const words = sec.parts.filter(p => /heading|title|section|text|bullet|step/i.test(p.type || '')).map(textOf);
  const all = words.join(' ');
  const items = listItems(sec);
  const title = String(sec.title || topic || 'Topic').replace(/^(what|how|why) (are|is|do|does) (the )?/i, '').replace(/\?$/, '').slice(0, 40);
  // Layers of a round thing (Earth, Sun, atom, onion) are rings; other layers (skin, soil, leaf, sea,
  // forest, atmosphere, rock) are flat bands stacked from top to bottom.
  const layered = items.length >= 2 && /\blayers?\b|\bshells?\b|\bspheres?\b|\bcore\b|\bcrust\b|\bstrata\b|\bhorizons?\b/i.test(all);
  const round = /\b(earth|planet|globe|sun|star|atom|onion|crust|core|mantle|nucleus|electron)\b/i.test(all) && !/\b(skin|soil|leaf|ocean|sea|forest|atmosphere|rock layers|sediment|epidermis|tissue)\b/i.test(title + ' ' + all);
  if (layered && !round) {
    const n = Math.min(items.length, 6), H = 180 / n, shapes = [], labels = [];
    for (let i = 0; i < n; i++) {
      shapes.push({ shape: 'rect', x: 20, y: 10 + i * H, w: 160, h: H, fill: i % 2 ? 'light' : undefined });
      labels.push({ text: items[i], x: 150, y: 10 + i * H + H / 2 });
    }
    return { type: 'diagram', kind: 'sketch', w: 200, h: 200, shapes, labels, title, local: true };
  }
  if (layered) {
    // Rings are drawn outside-in; a list that starts at the centre (nucleus, inner core) is turned round.
    if (/nucleus|inner|core|cent(re|er)|kernel/i.test(items[0]) && !/outer/i.test(items[0])) items.reverse();
    const n = Math.min(items.length, 6), shapes = [], labels = [];
    for (let i = 0; i < n; i++) {
      const R = 95 - i * (80 / n), r = i === n - 1 ? 0 : 95 - (i + 1) * (80 / n);
      shapes.push({ shape: 'circle', x: 100, y: 100, r: R, shade: i % 2 ? 'light' : 'none' });
      // All points on one line out from the centre, so the labels stack in the same order as the rings.
      const a = -35 * Math.PI / 180, mid = (R + r) / 2;
      labels.push({ text: items[i], x: 100 + Math.cos(a) * mid, y: 100 + Math.sin(a) * mid });
    }
    return { type: 'diagram', kind: 'sketch', w: 200, h: 200, shapes, labels, title, local: true };
  }
  if (items.length >= 2) {
    const ordered = /\bstep|\bthen\b|\bnext\b|\bfirst\b|\bfinally\b|going down|in order|\bstage/i.test(all) || sec.parts.some(p => /^step$/i.test(String(p.type || '')));
    if (ordered) return { type: 'diagram', kind: 'flowchart', direction: items.length > 4 ? 'TB' : 'LR', nodes: items.slice(0, 7).map((l, i) => ({ id: 'n' + i, label: l })), edges: items.slice(1, 7).map((_, i) => ({ from: 'n' + i, to: 'n' + (i + 1) })), local: true };
    return { type: 'diagram', kind: 'mindmap', center: title, branches: items.slice(0, 6).map(l => ({ label: l })), local: true };
  }
  // No list: the key ideas, one per sentence, around the topic.
  const STOP = /^(a|an|the|and|or|of|to|in|on|with|for|by|at|from|as|is|are|was|were|it|its|that|this|which|so|but|be|can|will|into|onto|than|then)$/i;
  const tidy = sentence => {
    let w = sentence.replace(/[.!?]+$/, '').replace(/^(so|and|but|then|also|now|first|next|finally),?\s+/i, '').split(/\s+/).filter(Boolean);
    if (w.length > 6) w = w.slice(0, 6);
    while (w.length > 2 && STOP.test(w.at(-1).replace(/\W/g, ''))) w.pop();          // never end on "with", "the"...
    const t = w.join(' ').replace(/[,;:]$/, '');
    return t.replace(/^./, c => c.toUpperCase());
  };
  const body = sec.parts.filter(p => /^(text|bullet|step)$/i.test(String(p.type || ''))).map(textOf).join(' ');
  const ideas = body.split(/(?<=[.!?])\s+/).map(tidy).filter(x => x.split(' ').length >= 2 && x.length > 6).slice(0, 4);
  return ideas.length >= 2 ? { type: 'diagram', kind: 'mindmap', center: title, branches: ideas.map(l => ({ label: l })), local: true } : null;
}

function sections(parts) {
  const out = [{ title: '', parts: [] }];
  const isDia = p => String(p.type || '').toLowerCase() === 'diagram' || (p.kind && !p.type);
  for (const p of parts) {
    const t = String(p.type || '').toLowerCase();
    const cur = out.at(-1);
    // A "section" part, or a second heading after this section already has its diagram, starts a new page.
    if (cur.parts.length && (t === 'section' || (/^(heading|title)$/.test(t) && cur.parts.some(isDia)))) out.push({ title: '', parts: [], explicit: t === 'section' });
    const sec = out.at(-1);
    if (!sec.title && /^(heading|title|section)$/.test(t)) sec.title = String(p.text || p.title || '');
    sec.parts.push(p);
  }
  // A page holding only a heading (e.g. the title before "section" 1) joins the next page.
  for (let i = out.length - 2; i >= 0; i--) if (out[i].parts.every(p => /^(heading|title)$/i.test(p.type || ''))) {
    const [h] = out.splice(i, 1); out[i].parts.unshift(...h.parts); out[i].title = h.title || out[i].title; out[i].explicit = h.explicit;
  }
  // A heading with no diagram of its own (e.g. "Remember", "Key points") stays on the page before it.
  for (let i = out.length - 1; i > 0; i--) if (!out[i].explicit && !out[i].parts.some(isDia)) out[i - 1].parts.push(...out.splice(i, 1)[0].parts);
  for (const sec of out) {
    const types = sec.parts.map(p => String(p.type || '').toLowerCase());
    const explained = sec.parts.filter(p => /^(text|bullet|list|step|)$/.test(String(p.type || '').toLowerCase()) && !p.kind).map(p => String(p.text || '')).join(' ');
    const fb = sec.parts.find(p => /^(feedback|verdict)$/i.test(String(p.type || '')));
    if (fb) {
      // A wrong or partly right answer is re-explained, and that explanation needs a picture too.
      sec.lesson = verdict(fb) !== 'correct' && explained.length > 80 && !types.some(t => /^(score|grade|trace)$/.test(t));
    } else {
      sec.lesson = (types.some(t => /^(heading|title|section)$/.test(t)) || explained.length > 120)
        && !types.some(t => /^(score|grade|trace|choice|hint)$/.test(t));
    }
  }
  return out.filter(sec => sec.parts.length);
}

export class MagicWriter {
  constructor(editor, app) {
    this.editor = editor;
    this.app = app;
    this.session = null;
  }
  get busy() { return !!this.session; }

  async ask({ question, image, anchorY, quiet, parts: given, fresh, request, inkLines, interrupt, resume }) {
    if (this.session) return;
    if (!given && !resume && !interrupt) this.app.notePendingAsk?.({ q: question || '', handwritten: !question && !!image, request: request || '' });
    const answering = !!this.app.lesson()?.awaiting && !question;   // a typed question is a new question, not an answer
    const answeringCheck = answering ? String(this.app.lesson()?.check || '') : '';
    const ed = this.editor;
    ed.clearSelection();
    const hand = await loadHand(settings.get('font'));
    const page = ed.page;
    const board = page.template === 'board';
    const base = templateGrid(page.template);
    const phoneK = ed.W && ed.W < 600 && !base.practice ? 2 : 1;
    const s = this.session = {
      hand, board, page, color: board ? '#f4f1e6' : settings.get('aiColor'),
      queue: [], cur: null, done: false, instant: settings.get('speed') === 'instant', pace: pace(), effect: settings.get('writeEffect') || 'fade',
      ctrl: new AbortController(), touched: new Set(), raw: '', question, typed: !!question && !quiet, last: 0, tip: null, pauseLeft: 0, k: phoneK,
      inkLines: inkLines || [], request: request || '', inkPage: page, answering, answeringCheck,
      interrupt: interrupt || null, resume: !!resume, startedAt: Date.now(), paused: false, allParts: [], partNow: null,
    };
    s.ready = new Promise(r => { s.readyDone = r; });

    // Where the answer starts: below the question (or below everything on the page).
    // A reply never starts above writing already on the page (an answer written beside the diagram must not
    // put the reply on top of the lesson): it goes below everything, or onto a new page.
    const bottom = fresh ? 0 : Math.max(anchorY ?? 0, ed.contentBottom());
    const forceFresh = fresh && ed.contentBottom() > 0;
    const startY = bottom ? bottom + base.step * 0.9 : null;

    // Tell the model how much room it has, so the answer fits on one page.
    const step = base.step * phoneK;
    const firstLine = startY == null ? base.top : base.top + Math.ceil((startY - base.top) / base.step) * base.step;
    const freeLines = Math.max(0, Math.floor((BOTTOM - firstLine) / step));
    const fullLines = Math.floor((BOTTOM - base.top) / step);
    const lines = freeLines >= fullLines * 0.45 ? freeLines : fullLines;
    const sc = hand.scale(base.xh * phoneK);
    const chars = Math.round((RIGHT - MARGIN_X) / (hand.measure('the quick brown fox jumps', sc) / 25));
    const space = `\n\nSPACE: the answer (or each section of a multi-part answer) must fit on ONE notebook page: about ${lines} handwritten lines of about ${chars} characters each, and the diagram uses roughly 6-9 of those lines. Keep within it: teach the core idea on this one page. If there is clearly more worth learning, end with {"type":"deeper","text":"<what a next page would cover, max 8 words>"} instead of writing more.`;

    this.app.aiStatus(resume ? 'Continuing' : interrupt ? 'Reading what you wrote' : 'Thinking');
    this.loop();

    const provider = this.app.currentProvider();
    const parts = given ? [...given] : [];
    if (given) { if (!resume) s.raw = given.map(x => JSON.stringify(x)).join('\n'); } // given parts are written as they are, never sent to the model
    else try {
      if (!provider) throw new Error('Add an AI model first: tap the gear icon, then "Add model".');
      // While the answer arrives: show what is being prepared, and start looking for a textbook picture
      // as soon as one is asked for, so the search overlaps the rest of the answer.
      let title = '';
      const parser = new PartParser(part => {
        parts.push(part);
        const t = String(part.type || '').toLowerCase();
        if (!title && /^(heading|title|section)$/.test(t)) title = String(part.text || part.title || '').slice(0, 48);
        if ((t === 'diagram' || (part.kind && !part.type)) && /^(real|textbook|photo)$/i.test(String(part.kind || '')) && !sceneFor(`${part.search || ''} ${part.topic || ''}`))
          part._find = this.app.realDiagram(String(part.search || part.topic || part.query || question || ''), (part.labels || []).map(String).slice(0, 8)).catch(() => null);
        if (!interrupt && !resume && this.session === s) this.app.aiStatus(title ? `Preparing: ${title}${parts.length > 2 ? ` · ${parts.length} parts` : ''}` : 'Thinking');
      });
      // A model that stops responding must not leave "Thinking" on screen forever.
      let heard = false;
      const watchdog = () => { clearTimeout(s.watchdog); s.watchdog = setTimeout(() => { s.timedOut = true; s.ctrl.abort(); }, heard ? 45000 : 60000); };
      watchdog();
      for await (const d of streamText(provider, { question, image, history: this.app.conversation(), system: SYSTEM_PROMPT + learnerContext() + this.lessonContext() + this.requestContext(s) + space }, s.ctrl.signal)) { heard = true; watchdog(); parser.push(d); }
      clearTimeout(s.watchdog);
      parser.end();
      s.raw = parser.raw;
      if (!parts.length) this.app.toast('The model returned an empty answer.');
    } catch (e) {
      clearTimeout(s.watchdog);
      if (s.timedOut) this.app.toast('The AI is taking too long to answer. Please try again in a moment.', 8000);
      else if (!s.ctrl.signal.aborted) this.app.toast(learnerError(provider, e), 9000);
    }
    if (this.session !== s) return; // stopped while thinking

    for (const p of parts) {
      const t = String(p.type || '').toLowerCase();
      if (t === 'question' && !s.question) s.question = String(p.text || '').slice(0, 300);
      if (t === 'memory') memories.add(p.note || p.text, 'ai');
    }
    // A scene option named "type" (e.g. "type":"bacteria") overwrites the part's own "type":"diagram".
    for (const p of parts) if ((p.scene || /^(scene|template)$/i.test(String(p.kind || ''))) && String(p.type || '').toLowerCase() !== 'diagram') { if (p.type) p.variant = p.type; p.type = 'diagram'; }
    const head = parts.find(p => /^(heading|title)$/i.test(String(p.type || '')));
    const lessonSubject = String(head?.subject || this.app.lesson()?.subject || '');
    const lessonTopic = `${head?.topic || ''} ${head?.text || ''} ${s.question || ''}`;
    // Fact check (in parallel with the diagram work): a second AI reads the lesson for mistakes and
    // anything unsuitable for the learner's age, and its corrections are applied before writing.
    const factCheck = !given && provider && !s.interrupt && !['hint', 'review', 'drawing'].includes(s.request) && parts.some(p => /heading|title|section/i.test(p.type || ''))
      ? this.factCheck(provider, parts, s).catch(() => null) : null;
    // Real textbook diagrams are fetched (and converted) before the page is planned.
    const isDiagram = p => String(p.type || '').toLowerCase() === 'diagram' || (p.kind && !p.type);
    // A textbook-picture request (or a scene) for a TOPIC that has a scene uses the scene: instant, and every
    // label points at the right part. Chosen from the topic only (never words in the explanation), only in
    // subjects that have scenes, and only when the scene really has the parts the lesson asked for.
    for (const p of parts.filter(isDiagram)) {
      const kind = String(p.kind || '').toLowerCase();
      if (!/^(real|textbook|photo|scene|template)$/i.test(kind)) continue;
      const labels = (p.labels || []).map(l => typeof l === 'string' ? l : l?.text).filter(Boolean);
      const explicit = /^(scene|template)$/i.test(kind) && SCENES[p.scene];
      const name = explicit ? p.scene : sceneFor(`${p.scene || ''} ${p.search || ''} ${p.topic || ''} ${p.query || ''}`, { subject: lessonSubject })
        || (/^(scene|template)$/i.test(kind) ? sceneFor(lessonTopic, { subject: lessonSubject }) : null);
      const so = name && this.sceneList(name, p, labels, parts, !!explicit);
      if (!name || !so || !sceneFits(name, labels, { ...p, ...so })) {
        if (/^(scene|template)$/i.test(kind)) p.kind = 'none';   // a scene that can't show this: the backup picture is drawn instead
        continue;
      }
      if (explicit && !Object.keys(so).length) continue;
      const sp = scenePart(name, '', { ...p, ...so, labels: p.labels }); for (const k of Object.keys(p)) delete p[k]; Object.assign(p, sp);
    }
    const reals = parts.filter(p => isDiagram(p) && /^(real|textbook|photo)$/i.test(String(p.kind || '')));
    if (reals.length) {
      this.app.aiStatus('Finding a diagram');
      await Promise.all(reals.map(async p => {
        const find = p._find || this.app.realDiagram(String(p.search || p.topic || p.query || s.question || ''), (p.labels || []).map(String).slice(0, 8)).catch(() => null);
        p._real = await Promise.race([find, new Promise(r => setTimeout(() => r(null), 7000))]);   // a late result is kept for next time
        if (!p._real) { p.kind = 'none'; return; }
        (s.realUsed ||= []).push({ search: String(p.search || p.topic || ''), source: p._real.source?.title || '' });
        // The AI check: once per diagram (verdicts are saved and shared), before any child sees it.
        const r = p._real, want = (p.labels || []).map(String);
        const pending = candidateLabels(r, want).filter(l => !(r.verified && l.part in r.verified));
        if (!pending.length || !provider?.vision) return;
        this.app.aiStatus('Checking the diagram');
        // The check keeps running after the learner's 6-second wait and saves its verdicts for everyone after.
        const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 30000);
        const q = String(p.search || p.topic || '');
        const check = checkDiagram(provider, r, { topic: String(p.search || p.topic || s.question || ''), want, signal: ctrl.signal })
          .then(res => { if (res.empty && res.topicOk) return null; this.app.reportDiagram?.(q, r, res.topicOk ? { verdicts: res.verdicts } : { topicOk: false }); return res; })
          .catch(() => null).finally(() => clearTimeout(timer));
        const res = await Promise.race([check, new Promise(r => setTimeout(() => r(null), 6000))]);
        if (!res) return;   // not checked in time: only labels with real pointer lines are shown
        if (!res.topicOk) { p._real = null; p.kind = 'none'; return; }
        r.verified = { ...(r.verified || {}), ...res.verdicts };
      }));
      if (this.session !== s) return;
    }
    // Every lesson section must be explained visually: a section whose diagram is missing, was not
    // found, or does not draw gets one drawn by a second, small request.
    if (provider && !given && !['hint', 'review'].includes(s.request)) {
      const renders = p => { try { return !!layoutDiagram(hand, p, 1400); } catch { return false; } };
      const missing = sections(parts).filter(sec => sec.lesson && !sec.parts.some(p => isDiagram(p) && renders(p)));
      if (missing.length) {
        this.app.aiStatus(missing.length > 1 ? 'Drawing the diagrams' : 'Drawing a diagram');
        await Promise.all(missing.map(async sec => {
          const old = sec.parts.find(p => isDiagram(p));
          const text = sec.parts.filter(p => /heading|title|section|text|bullet|step/i.test(p.type || '')).map(p => p.text || p.title || '').join(' ').slice(0, 900);
          let d = null;
          const sn = sceneFor(`${sec.title || ''} ${old?.search || old?.topic || ''}`, { subject: lessonSubject }) || (sections(parts).length === 1 ? sceneFor(lessonTopic, { subject: lessonSubject }) : null);
          const so = sn && sceneOptions(sn, sec, text);
          if (so && sceneFits(sn, old?.labels, so)) { const sp = scenePart(sn, text, { ...so, ...(old?.labels ? { labels: old.labels } : {}) }); if (renders(sp)) d = sp; }
          const fbSec = sec.parts.some(p => /^(feedback|verdict)$/i.test(String(p.type || '')));
          if (!d) try { d = await this.visualFor(provider, { topic: sec.title || (fbSec ? this.app.lesson()?.topic || this.app.lesson()?.check : '') || s.question, text, labels: old?.labels, real: old && old.search }, s, renders); } catch { /* the local picture follows */ }
          if (!d) { const l = localVisual(sec, s.question); if (l && renders(l)) d = l; }
          if (!d) return;
          if (old) { for (const k of Object.keys(old)) delete old[k]; Object.assign(old, d); }
          else parts.splice(parts.indexOf(sec.parts.find(p => /heading|title|section/i.test(p.type || '')) || sec.parts[0]) + 1, 0, d);
        }));
        if (this.session !== s) return;
      }
    }
    // The AI's own drawings are judged before a child sees them; an unclear or wrong one is replaced by a
    // correct chart with pictured steps (or the lesson's own picture). Scenes and checked textbook
    // pictures are already right, so they are not sent.
    if (provider?.vision && !given && !['hint', 'review'].includes(s.request)) {
      const renders = p => { try { return !!layoutDiagram(hand, p, 1400); } catch { return false; } };
      const drawn = parts.filter(p => isDiagram(p) && /^(sketch|drawing|picture|illustration|labelled|labeled)$/i.test(String(p.kind || '')) && !p.local && !p.scene && renders(p));
      if (drawn.length) {
        this.app.aiStatus('Checking the diagram');
        await Promise.all(drawn.map(async p => {
          const sec = sections(parts).find(x => x.parts.includes(p));
          const topic = sec?.title || this.app.lesson()?.topic || s.question;
          const img = diagramImage(hand, p);
          if (!img) return;
          const ctrl = new AbortController(), stop = () => ctrl.abort(); s.ctrl.signal.addEventListener('abort', stop);
          const res = await Promise.race([checkSketch(provider, img, topic, ctrl.signal).catch(() => null), new Promise(r => setTimeout(() => r(null), 12000))]);
          setTimeout(stop, 0); s.ctrl.signal.removeEventListener('abort', stop);
          p._check = res ? res.score : 'unchecked';
          if (!res || res.score >= 5) return;
          const text = (sec?.parts || parts).filter(x => /heading|title|section|text|bullet|step/i.test(x.type || '')).map(x => x.text || x.title || '').join(' ').slice(0, 900);
          let d = null;
          try { d = await this.visualFor(provider, { topic, text, labels: p.labels, chartOnly: true }, s, renders); } catch { /* the lesson's own picture follows */ }
          if (!d && sec) { const l = localVisual(sec, s.question); if (l && renders(l)) d = l; }
          if (d) { for (const k of Object.keys(p)) delete p[k]; Object.assign(p, d, { _check: `replaced (${res.score}/10: ${res.why})` }); }
        }));
        if (this.session !== s) return;
      }
    }
    // Where each lesson section's picture came from: weaker sources are counted per topic, so the admin
    // can see which topics most need a textbook scene.
    if (!given && !s.interrupt && !['hint', 'review', 'drawing'].includes(s.request)) {
      for (const sec of sections(parts).filter(x => x.lesson)) {
        const p = sec.parts.find(isDiagram);
        const kind = String(p?.kind || '').toLowerCase();
        const source = !p ? 'no picture' : p.local ? 'lesson points' : /^replaced/.test(String(p._check || '')) ? 'replaced by chart'
          : /^(sketch|drawing|picture|illustration|labelled|labeled)$/.test(kind) && !p.scene ? (p._check === 'unchecked' || p._check == null ? 'ai drawing (not checked)' : 'ai drawing') : null;
        if (source) this.app.reportGap?.(sec.title || this.app.lesson()?.topic || s.question, source, /^replaced/.test(String(p?._check || '')) ? p._check : '');
      }
    }
    if (s.interrupt) {
      // The model decides: carry on with the earlier answer ({"type":"continue"}), or drop it.
      const isCont = p => /^(continue|resume)$/i.test(String(p.type || ''));
      const cont = parts.some(isCont);
      for (let i = parts.length - 1; i >= 0; i--) if (isCont(parts[i])) parts.splice(i, 1);
      if (cont) s.after = s.interrupt.remaining;
      else if (s.interrupt.remaining.some(p => /^(check|quiz|choice)$/i.test(String(p.type || '')))) {
        const L = this.app.lesson();
        if (L) this.app.setLesson({ ...L, awaiting: false, check: '', awaitingChoice: false }); // that question was never written
      }
      if (!parts.some(p => !/^(memory|question)$/i.test(String(p.type || '')))) { s.raw = ''; s.silent = true; s.readyDone(); this.finish(); return; }
    }
    const drawPart = parts.find(p => String(p.type || '').toLowerCase() === 'draw');
    if (drawPart) s.drawAfter = String(drawPart.subject || drawPart.text || '');
    if (factCheck) {
      let late = false;
      const res = await Promise.race([factCheck, new Promise(r => setTimeout(() => { late = true; r(null); }, 5000))]);
      if (this.session !== s) return;
      // A check that finishes after writing has started still reaches the learner, as a correction card.
      if (late) factCheck.then(r => {
        const f = r?.fixes?.filter(x => parts.some(p => String(p.text || p.title || '').includes(x.find)));
        if (r?.unsafe) this.app.showCorrection?.("Let's leave that topic for a parent or teacher to talk about with you.");
        else if (f?.length) this.app.showCorrection?.(f.map(x => `"${x.find}" should be "${x.replace}"${x.why ? ` (${x.why})` : ''}.`).join(' '));
      });
      if (res?.fixes?.length) this.applyFixes(parts, res.fixes);
      if (res?.unsafe) {
        parts.length = 0;
        parts.push({ type: 'text', text: "That's a question to talk about with a parent or teacher. Let's get back to learning: what would you like to explore next?" });
      }
    }
    const deeper = parts.find(p => String(p.type || '').toLowerCase() === 'deeper');
    if (deeper) s.deeper = String(deeper.text || deeper.topic || '').slice(0, 80);
    // Hints appear in a card by the question instead of being written (often onto a new page).
    if (s.request === 'hint') {
      const hint = parts.find(p => String(p.type || '').toLowerCase() === 'hint');
      if (hint?.text) {
        this.record(parts, page, s);
        this.app.showHintCard?.(String(hint.text), this.app.lesson()?.hints || 1);
        s.done = true; s.readyDone(); s.silent = true; this.finish(); return;
      }
    }
    if (!s.resume) this.record(parts, page, s);
    const secs = sections(parts);
    if (!secs.length) { s.done = true; s.allParts = parts; s.readyDone(); this.finish(); return; } // error or empty answer: never hang
    const plan = this.fit(s, secs[0].parts, { startY, base, phoneK, pageEmpty: !bottom, forceFresh });
    // Multi-part questions: every further section gets its own page, with its own diagram.
    for (const sec of secs.slice(1, 4)) {
      const more = this.fit({ ...s, question: '' }, sec.parts, { startY: null, base, phoneK, pageEmpty: false, forceFresh: true });
      if (plan && more) { plan.queue.push(...more.queue); if (more.traceGuides?.length) plan.traceGuides = (plan.traceGuides || []).concat(more.traceGuides); }
    }
    if (plan) { s.queue = plan.queue; s.k = plan.k; }
    if (plan?.traceGuides?.length) {
      // Remember the dotted guides so the learner's tracing can be scored on Submit.
      this.app.setLesson({ ...(this.app.lesson() || {}), trace: { guides: plan.traceGuides, text: plan.traceText }, awaiting: true, check: '' });
    }
    s.allParts = parts;
    s.readyDone();
    if (s.queue.length) this.app.aiStatus('Writing');
    s.done = true;
    if (!s.queue.length && !s.cur) this.finish();
  }

  // The second AI's review of a lesson's words. Returns { fixes: [{find, replace}], unsafe }.
  async factCheck(provider, parts, s) {
    const lines = parts.filter(p => /^(heading|title|section|text|bullet|step|check)$/i.test(String(p.type || ''))).map(p => String(p.text || p.title || '')).filter(Boolean);
    if (!lines.length) return null;
    const age = profile.get()?.age;
    const system = `You review short lessons written by an AI tutor for a ${age ? age + '-year-old' : 'school'} learner. Check every statement for factual errors (science, maths, history, geography) and for anything not suitable for that age.
Reply ONLY with JSON lines:
- if everything is correct and suitable: {"type":"ok"}
- for each factual error (at most 3): {"type":"fix","find":"<the exact wrong words, copied from the lesson>","replace":"<the corrected words>","why":"<short reason>"}
- if the lesson is not suitable for the learner's age: {"type":"unsafe","why":"<short reason>"}
Do not rewrite style or wording that is correct.`;
    const found = [], parser = new PartParser(p => found.push(p));
    for await (const d of streamText(provider, { question: lines.map((l, i) => `${i + 1}. ${l}`).join('\n'), history: [], system, kind: 'review' }, s.ctrl.signal)) parser.push(d);
    parser.end();
    return { fixes: found.filter(p => /fix/i.test(p.type || '') && p.find && p.replace != null).slice(0, 3), unsafe: found.some(p => /unsafe/i.test(p.type || '')) };
  }
  applyFixes(parts, fixes) {
    for (const f of fixes) for (const p of parts) for (const k of ['text', 'title']) {
      if (typeof p[k] === 'string' && p[k].includes(f.find)) { p[k] = p[k].split(f.find).join(String(f.replace)); (this.factFixed ||= []).push(f); }
    }
  }

  // One diagram part for a lesson section that has no working visual. Tries twice.
  async visualFor(provider, { topic, text, labels, real, chartOnly }, s, renders) {
    const names = (labels || []).map(l => typeof l === 'string' ? l : l?.text).filter(Boolean).slice(0, 8);
    const ask = `Lesson topic: ${String(topic || '').slice(0, 160)}\nWhat the lesson explains: ${text || '(see topic)'}\n\n` +
      `Give the ONE diagram that best explains this visually, as a teacher would draw it on the board. ` +
      (chartOnly ? `A drawn picture did not work well here, so do NOT draw a "sketch": use a flowchart or cycle with a picture ("icon") in each step, a mindmap, a timeline or a table, whichever explains it best.` : real ? `No textbook picture was available, so draw it yourself as a labelled "sketch" (true shape, side or cross-section view, textbook style).` : `Choose the most fitting kind from the instructions (sketch, flowchart, mindmap, timeline, table, fraction, numberline, groups, grid or bars); do not use "real".`) +
      (names.length ? ` Label: ${names.join(', ')}.` : '') + ` Reply with exactly one JSON line, the diagram part, and nothing else.`;
    const ctrl = new AbortController();
    const stop = () => ctrl.abort();
    s.ctrl.signal.addEventListener('abort', stop);
    const timer = setTimeout(stop, 25000);   // room for models that think first; the lesson's own picture follows if not
    try {
    for (let attempt = 0; attempt < 1 && !ctrl.signal.aborted; attempt++) {
      const found = [];
      const parser = new PartParser(part => found.push(part));
      for await (const d of streamText(provider, { question: ask, history: [], system: SYSTEM_PROMPT + learnerContext(), kind: 'helper' }, ctrl.signal)) parser.push(d);
      parser.end();
      const d = found.find(x => (String(x.type || '').toLowerCase() === 'diagram' || x.kind) && !/^(real|textbook|photo)$/i.test(String(x.kind || ''))
        && !(chartOnly && /sketch|drawing|picture|illustration|label/i.test(String(x.kind || ''))));
      if (d && renders({ ...d, type: 'diagram' })) return { ...d, type: 'diagram' };
    }
    } finally { clearTimeout(timer); s.ctrl.signal.removeEventListener('abort', stop); }
    return null;
  }

  // What is being taught right now, so new writing is read in that context.
  lessonContext() {
    const l = this.app.lesson();
    if (!l?.topic) return '';
    const names = ['very easy', 'easy', 'medium', 'harder', 'challenging'];
    const level = l.level || 2;
    const lines = ['', 'CURRENT LESSON (keep teaching this; switch only if the learner clearly asks about something new):', `- Subject: ${l.subject || 'General'}. Topic: ${l.topic}.`];
    if (l.awaitingChoice) {
      lines.push('- You last asked whether they want to keep practising or move on. Their new writing (or tap) is their choice: "keep practising" means give feedback-free encouragement and ONE new check question at the current level; "move on" means start a new lesson on the next topic you suggested (heading, diagram, explanation, check).');
    } else if (l.check) {
      lines.push(`- Your last "Your turn" question was: "${l.check}"`);
      lines.push('- The learner\'s new writing is most likely an answer to that question, their working on a problem from this lesson, or a follow-up question about it. Read it that way and continue from where the lesson is.');
    }
    if (l.mistakes?.length) lines.push(`- Mistakes the learner made in this topic: ${l.mistakes.join('; ')}. Practise these.`);
    if (l.hints) lines.push(`- The learner used ${l.hints} hint${l.hints === 1 ? '' : 's'} on this question; if they now get it right, praise them for working it out.`);
    // Adaptive difficulty: one step harder after a right answer, one step easier after a wrong one.
    const answered = l.answered || 0;
    lines.push(`- PRACTICE: ${answered} question${answered === 1 ? '' : 's'} answered in this topic so far. Current difficulty: level ${level} of 5 (${names[level - 1]}).`);
    if (l.check && !l.awaitingChoice) {
      const up = Math.min(5, level + 1), down = Math.max(1, level - 1);
      lines.push(`- If their answer is correct, make your NEXT check question one step harder (level ${up}, ${names[up - 1]}): e.g. bigger numbers, one more step, or applying the idea in a new situation.`);
      lines.push(`- If it is wrong, make the NEXT check question one step easier (level ${down}, ${names[down - 1]}) and closely related to the mistake, so they can succeed and rebuild confidence.`);
      lines.push(`- If it is partly right, keep the next check question at level ${level}.`);
      if ((l.sinceCheckIn || 0) + 1 >= 3) {
        lines.push(`- CHECK-IN: this will be their ${(l.sinceCheckIn || 0) + 1}${['th', 'st', 'nd', 'rd'][(l.sinceCheckIn || 0) + 1] || 'th'} answer in a row. After your feedback (and short explanation), do NOT ask another check question. Instead end with a choice part: {"type":"choice","text":"Great work! What would you like to do next?","options":["Keep practising ${l.topic}","Move on to <the most sensible next topic>"]}`);
      }
    }
    return lines.join('\n');
  }

  requestContext(s) {
    const l = this.app.lesson() || {};
    const out = [];
    if (s.request === 'hint') {
      const n = Math.min(3, (l.hints || 0) + 1);
      out.push(`HINT REQUEST: the learner asked for hint number ${n} for your last check question "${l.check || ''}". Reply with ONE hint part only, at hint level ${n}.`);
    } else if (s.request === 'summary') {
      out.push(`SUMMARY REQUEST: write a summary card for the topic "${l.topic || 'this lesson'}" (see SUMMARY rule).`);
    } else if (s.request === 'review') {
      out.push(`DAILY REVIEW: the learner is starting a quick review of topics learned on earlier days: ${(l.review || []).join(', ')}. Write a short friendly heading "Quick review" (subject "Review", topic "Review"), no diagram, then ONE short check question on one of these topics. Ask one question at a time, mixing the topics; mark each answer as usual. After three answers, use the check-in choice with options ["Review more", "Back to learning"].`);
    }
    if (s.request === 'drawing') {
      const d = this.app.drawingInfo || {};
      out.push(`DRAWING FEEDBACK: the attached image is the learner's own drawing of a ${d.name || 'simple picture'}, made in a step-by-step drawing lesson (level: ${d.level || 'trace'}; step score ${d.score ?? '?'}%). Do NOT output a "question" line and do NOT draw a diagram. Reply with: a score part {"type":"score","value":N,"max":10,"label":"Drawing"} that matches how it looks for their age (be generous with young children), one sentence of specific praise about something that really is good (a shape, a line, the proportions), then 1-2 short bullets, each one concrete tip to make it better next time (shape, size, proportion, smooth confident lines, where a part sits), and a warm one-line ending. No check question.`);
    }
    if (s.interrupt) out.push(`INTERRUPTION: you were in the middle of your answer when the learner wrote the attached ink on the page.
Already written: ${s.interrupt.written || '(nothing yet)'}
Not yet written: ${s.interrupt.rest || '(nothing - you had finished)'}
Read their writing in that context and decide:
- A note, copying, working along, or a doodle (not a request) -> reply with ONLY {"type":"question","text":"..."} and {"type":"continue"}; you then carry on where you stopped.
- A question or comment about what you are explaining -> answer it briefly and clearly WITH a small diagram that shows the answer (no check question); then end with {"type":"continue"} if the rest of your earlier answer is still useful.
- A different request, "stop", or they show they already understand -> answer that instead, and do NOT add {"type":"continue"}; the rest of the earlier answer is dropped.`);
    if (s.inkLines.length > 1) out.push(`The learner's writing has ${s.inkLines.length} lines; they are numbered 1-${s.inkLines.length} from the top in the image.`);
    return out.length ? '\n\n' + out.join('\n') : '';
  }

  // Adds what happened to the learning history (dashboard).
  record(parts, page, s) {
    const where = { notebookId: page.notebookId, pageId: page.id };
    let L = { ...(this.app.lesson() || {}) };
    let changed = false, choice = null;
    for (const p of parts) {
      const t = String(p.type || '').toLowerCase();
      if (t === 'heading' || t === 'title') {
        const topic = String(p.topic || p.text || '').slice(0, 80), subject = String(p.subject || 'General').slice(0, 40);
        if (!topic) continue;
        // A new lesson starts at an easy-medium level; the same topic keeps its level.
        const same = L.topic && L.topic.toLowerCase() === topic.toLowerCase();
        L = same ? { ...L, check: '', awaiting: false, awaitingChoice: false } : { topic, subject, check: '', level: 2, answered: 0, sinceCheckIn: 0, awaiting: false };
        changed = true;
        const next = (Array.isArray(p.next) ? p.next : []).map(String).filter(Boolean).slice(0, 2);
        if (next.length) L.next = next;
        L.kinds = [...new Set(parts.filter(x => String(x.type || '').toLowerCase() === 'diagram').map(x => String(x.kind || '').toLowerCase()).filter(k => k && k !== 'none'))].slice(0, 4);
        learnlog.add({ kind: 'lesson', topic, subject, next, kinds: L.kinds, question: s.question || '', ...where });
      } else if (t === 'check' || t === 'quiz') {
        const check = String(p.text || p.question || '').slice(0, 300);
        // pending: planned but not on the page yet; it only counts as waiting once it is written.
        if (check) { L.check = check; L.awaiting = true; L.pending = true; L.awaitingChoice = false; L.hints = 0; L.trace = null; changed = true; }
      } else if (t === 'hint') {
        L.hints = Math.min(3, (L.hints || 0) + 1); changed = true;
      } else if (t === 'choice') {
        choice = (Array.isArray(p.options) ? p.options : []).map(String).filter(Boolean).slice(0, 3);
        L.awaiting = false; L.awaitingChoice = true; L.sinceCheckIn = 0; changed = true;
      } else if (t === 'feedback' || t === 'verdict') {
        const result = verdict(p);
        L.level = Math.max(1, Math.min(5, (L.level || 2) + (result === 'correct' ? 1 : result === 'wrong' ? -1 : 0)));
        L.answered = (L.answered || 0) + 1;
        L.sinceCheckIn = (L.sinceCheckIn || 0) + 1;
        L.lastResult = result; L.awaiting = false; L.trace = null; changed = true;
        if (p.mistake && result !== 'correct') L.mistakes = [...new Set([String(p.mistake).slice(0, 80), ...(L.mistakes || [])])].slice(0, 4);
        this.app.onAnswer?.(result);
        learnlog.add({ kind: 'answer', result, kinds: L.kinds || [], level: L.level, mistake: result !== 'correct' && p.mistake ? String(p.mistake).slice(0, 80) : '', topic: String(p.topic || L.topic || s.question || 'Practice').slice(0, 80), subject: p.subject || L.subject || 'General', ...where });
        if (result === 'correct') this.app.addStar?.();
      } else if ((t === 'score' || t === 'grade') && (!p.label || /writ|trac/i.test(p.label))) {
        learnlog.add({ kind: 'handwriting', score: +p.value || +p.score || 0, max: +p.max || +p.out_of || 10, ...where });
      }
    }
    // A reply to a "keep practising / move on" choice that is neither feedback nor a new check clears it.
    if (L.awaitingChoice && !choice && parts.some(p => /check|heading|title/i.test(p.type || ''))) L.awaitingChoice = false;
    if (changed || L.awaitingChoice !== this.app.lesson()?.awaitingChoice) this.app.setLesson(L);
    s.choice = choice;
  }

  // ---------------------------------------------------------------- one-page planning

  // Lays the answer out at size factor k. Returns the plan; plan.overflow means it didn't fit.
  plan(s, parts, { k, y0, fresh, base, flow = false }) {
    const p = {
      hand: s.hand, board: s.board, color: s.color, k, queue: [], overflow: false, planning: !flow, lastLineW: 0,
      g: { ...base, step: base.step * k, xh: base.xh * k, hxh: base.hxh * k },
    };
    p.y = y0 == null ? p.g.top : snap(p, y0);
    for (const part of parts) if (/^mark$/i.test(part.type || '')) this.circleLine(p, s, part);
    const grey = s.board ? '#a9b5ad' : '#8a857b';
    if (fresh) {
      p.queue.push({ type: 'page' });
      if (s.question) this.layoutText(p, s.question, { xh: p.g.xh * 0.85, color: grey, size: 2.2 });
    } else if (s.typed && settings.get('writeQuestion')) {
      this.layoutText(p, 'Q: ' + s.question, { xh: p.g.xh * 0.8, color: grey, size: 2.1 });
    }
    for (const part of parts) { p.queue.push({ type: 'part', part }); this.layoutPart(p, part); }
    return p;
  }

  fit(s, parts, { startY, base, phoneK, pageEmpty, forceFresh }) {
    const fits = p => !p.overflow;
    const search = (y0, fresh, minK) => {
      let best = this.plan(s, parts, { k: phoneK, y0, fresh, base });
      if (fits(best)) return best;
      let lo = minK, hi = 1; best = null;
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2;
        const p = this.plan(s, parts, { k: phoneK * mid, y0, fresh, base });
        if (fits(p)) { best = p; lo = mid; } else hi = mid;
      }
      return best;
    };
    // Phones: shrinking a whole lesson onto one small page makes it unreadable, so keep the writing
    // large (at most a little smaller) and let a long answer flow onto the next page.
    if (phoneK > 1) {
      const fresh = forceFresh || (!pageEmpty && startY != null && startY > base.top + (BOTTOM - base.top) * 0.6);
      return search(fresh ? null : startY, fresh, 0.8) || this.plan(s, parts, { k: phoneK * 0.8, y0: fresh ? null : startY, fresh, base, flow: true });
    }
    // 1) below the question, shrinking a little if needed; 2) a fresh page; 3) a long answer keeps a
    // readable size and continues onto the next page rather than shrinking until it can't be read.
    if (forceFresh) return search(null, true, 0.7) || this.plan(s, parts, { k: phoneK * 0.8, y0: null, fresh: true, base, flow: true });
    return search(startY, false, pageEmpty ? 0.7 : 0.75)
      || (!pageEmpty && search(null, true, 0.7))
      || this.plan(s, parts, { k: phoneK * 0.8, y0: pageEmpty ? startY : null, fresh: !pageEmpty, base, flow: true });
  }

  // ---------------------------------------------------------------- layout

  newPage(s) {
    s.side = null;
    if (s.planning) { s.overflow = true; return; }
    this.note(s, 'continued on the next page →', RIGHT, BOTTOM + 52 * s.k, 'right');
    s.queue.push({ type: 'page' });
    s.y = s.g.top;
    this.note(s, '…continued', MARGIN_X, s.g.top - s.g.step * 0.9, 'left');
  }
  // A small grey note at a fixed place on the page.
  note(s, text, x, y, align) {
    text = s.hand.normalize ? s.hand.normalize(text) : text;   // arrows and "…" become characters the font has
    const sc = s.hand.scale(s.g.xh * 0.78), w = s.hand.measure(text, sc);
    for (const st of s.hand.line(text, align === 'right' ? x - w : x, y, sc)) this.enqueue(s, st, { color: this.ink(s, 'grey'), size: 1.6 });
  }
  glow(s, g) {
    (s.page.glows ||= []).push({ x: Math.round(g.x), y: Math.round(g.y), text: g.text });
    this.app.glow?.(g, s.page);
  }

  enqueue(s, pts, { color = s.color, size = 2.7, mul = 1, page = null } = {}) {
    if (pts.length < 2) return;
    size *= s.k || 1;
    let len = 0;
    const cum = [0];
    for (let i = 2; i < pts.length; i += 2) { len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]); cum.push(len); }
    s.queue.push({ type: 'stroke', pts, cum, len, color, size, mul, prog: 0, page });
  }
  pause(s, ms) { s.queue.push({ type: 'pause', ms }); }

  // Writes word by word, with short pauses between words and longer ones after sentences.
  layoutText(s, text, { xh = s.g.xh, indent = 0, color, size = 2.7, bullet = false } = {}) {
    const sc = s.hand.scale(xh);
    const x0 = MARGIN_X + indent;
    let lines = s.hand.wrap(text, (s.side ? s.side.right : RIGHT) - x0, sc);
    if (s.side) {
      // Lines that fit beside the picture use the narrow column; the rest is re-wrapped full width.
      const step = s.g.step, beside = Math.max(0, Math.ceil((s.side.until - s.y) / step));
      if (lines.length > beside) {
        const rest = lines.slice(beside).map(l => l.text).join(' ');
        lines = [...lines.slice(0, beside), ...s.hand.wrap(rest, RIGHT - x0, sc)];
      }
    }
    const space = s.hand.adv(' ', sc);
    lines.forEach((l, i) => {
      if (s.y > BOTTOM) this.newPage(s);
      if (bullet && i === 0) {
        const bx = MARGIN_X + indent - 26 * s.k, by = s.y - xh * 0.55;
        const dot = [];
        for (let a = 0; a <= 7; a++) dot.push(bx + Math.cos(a) * 3.2, by + Math.sin(a) * 3.2);
        this.enqueue(s, dot, { color, size: 3.4 });
      }
      let x = x0;
      for (const word of s.hand.words(l.text)) {
        for (const st of s.hand.line(word, x, s.y, sc)) this.enqueue(s, st, { color, size });
        x += s.hand.measure(word, sc) + space;
        this.pause(s, /[.!?]$/.test(word) ? 650 : /[,;:]$/.test(word) ? 300 : 110);
      }
      this.pause(s, 160);
      s.lastLineW = l.w;
      s.y += s.g.step;
    });
    return lines;
  }

  layoutPart(s, part) {
    const type = String(part.type || '').toLowerCase();
    if (type === 'memory' || type === 'question') return;
    if (s.side && !/^(text|bullet|step|list|point)$/.test(type)) { s.y = Math.max(s.y, s.side.until); s.side = null; }
    if (type === 'feedback' || type === 'verdict') return this.layoutFeedback(s, part);
    if (type === 'score' || type === 'grade') return this.layoutScore(s, part);
    if (type === 'check' || type === 'quiz') return this.layoutCheck(s, part);
    if (type === 'choice') return this.layoutChoice(s, part);
    if (type === 'hint') return this.layoutHint(s, part);
    if (type === 'mark') return this.layoutMarkNote(s, part);
    if (type === 'trace') return this.layoutTrace(s, part);
    if (type === 'diagram' || part.kind) return this.layoutDiagram(s, part);
    if (type === 'deeper') return;
    const text = String(part.text ?? part.content ?? (type === 'section' ? part.title : '') ?? '').trim();
    if (!text) return;
    // As the explanation names a labelled part, that part glows on the diagram (like a teacher pointing).
    if (s.anchors?.length && !/^(heading|title|section)$/.test(type)) {
      const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
      const low = ' ' + norm(text) + ' ';
      const has = w => w.length > 2 && (low.includes(' ' + w + ' ') || low.includes(' ' + w + 's ') || low.includes(' ' + w + 'es ') || low.includes(' ' + w.replace(/s$/, '') + ' '));
      // A word that belongs to only one part ("magma" -> Magma chamber) also points at it.
      const GENERIC = /^(left|right|upper|lower|inner|outer|main|side|small|large|front|back|top|bottom|layer|layers|part|parts|tube|cell|wall|line|area|zone)$/;
      const words = a => norm(a.text).split(' ').filter(w => w.length > 3 && !GENERIC.test(w));
      let n = 0;
      for (const a of s.anchors) {
        if ((a.used || 0) >= 2 || n >= 8) continue;   // every part the sentence names lights up ("Mercury, Venus, Earth and Mars"), again when named again
        const names = [a.text, ...(a.aka || [])].map(norm);
        const own = words(a).filter(w => !s.anchors.some(o => o !== a && norm(o.text).split(' ').includes(w)));
        if (names.some(has) || own.some(has)) { s.queue.push({ type: 'glow', x: a.x, y: a.y, text: a.text }); a.used = (a.used || 0) + 1; n++; }
      }
    }
    s.queue.push({ type: 'say', text });
    if (type === 'heading' || type === 'title' || type === 'section') {
      if (s.y > s.g.top + s.g.step * 0.5 && !s.g.practice) s.y = snap(s, s.y + s.g.step * 0.5);
      const hc = s.board ? '#f6d96b' : s.color;
      this.layoutText(s, text, { xh: s.g.hxh, size: 3.4, color: hc });
      const uy = s.y - s.g.step + (s.g.practice ? 52 : 12) * s.k;
      const ul = [];
      const w = Math.min(s.lastLineW + 16, RIGHT - MARGIN_X);
      for (let i = 0; i <= 12; i++) ul.push(MARGIN_X - 6 + (w * i) / 12, uy + Math.sin(i / 12 * Math.PI) * rand(-2, 2) + rand(-0.4, 0.4));
      this.enqueue(s, ul, { size: 2.6, color: hc, mul: 1.5 });
    } else if (type === 'bullet' || type === 'list' || type === 'step') {
      this.layoutText(s, text, { indent: 46 * s.k, bullet: true });
    } else {
      this.layoutText(s, text, {});
    }
    this.pause(s, 450);
  }

  layoutDiagram(s, part) {
    const avail = RIGHT - MARGIN_X;
    let d;
    // On phones the writing is scaled up a lot to stay readable; diagram labels are scaled up less, so the
    // picture itself keeps most of the width (otherwise a heart ends up a few centimetres wide).
    const dk = s.k > 1.3 ? Math.max(1.3, s.k * 0.68) : s.k;
    // Side by side (iPad and wider): a picture with parts to point at sits on the right and the explanation
    // is written beside it, so the part that lights up and the sentence naming it are seen together.
    // Phones are too narrow: there the picture is pinned at the top while the text is written (main.js).
    const pointable = /^(scene|template|sketch|drawing|picture|illustration|labelled|labeled|real|textbook|photo)$/i.test(String(part.kind || '')) && !s.g.practice;
    const side = pointable && s.k <= 1.3 && !s.noSide;
    if (s.side) { s.y = Math.max(s.y, s.side.until); s.side = null; }
    try { d = layoutDiagram(s.hand, part, (side ? avail * 0.6 : avail) / dk); } catch (e) { console.warn('diagram failed', e, part); }
    if (!d) return;
    const xoff = side ? RIGHT - d.w * dk : MARGIN_X;
    const lift = s.g.practice ? 100 * s.k : s.g.step - 26 * s.k;
    let top = s.y - lift;
    const dh = d.h * dk;
    if (top + dh > BOTTOM) {
      if (s.planning || top > s.g.top + s.g.step) { this.newPage(s); top = s.g.top - lift; }
    }
    for (const a of d.anchors || []) (s.anchors ||= []).push({ text: a.text, aka: a.aka, x: a.x * dk + xoff, y: a.y * dk + top });
    this.pause(s, 300);
    let phase = d.ops[0]?.phase;
    for (const op of d.ops) {
      if (op.phase !== phase) { this.pause(s, 350); phase = op.phase; } // shapes, then arrows, then labels
      const pts = op.pts;
      for (let i = 0; i < pts.length; i += 2) { pts[i] = pts[i] * dk + xoff; pts[i + 1] = pts[i + 1] * dk + top; }
      // Lines and boxes are drawn a bit faster than lettering, like a teacher sketching.
      const inkBlack = /sketch|drawing|picture|illustration|label|real|textbook|photo|scene|template/i.test(String(part.kind || '')) && !op.text;
      const color = op.grey ? this.ink(s, 'grey') : inkBlack ? (s.board ? '#f4f1e6' : '#24221e') : undefined;
      // Real diagrams have many strokes, so they are drawn faster than handwriting.
      const mul = op.text ? 1 : op.fast ? (op.thin ? 6 : 3.5) : op.thin ? 2.6 : 1.6;
      this.enqueue(s, pts, { size: (op.text ? (op.grey ? 1.6 : 2.4) : op.thin ? 1.2 : 2.4 * (op.weight || 1)) * Math.max(0.75, op.k), mul, ...(color ? { color } : {}) });
    }
    this.pause(s, 700);
    const textW = xoff - 36 * s.k - MARGIN_X;
    if (side && textW > (RIGHT - MARGIN_X) * 0.3) {
      // The text column beside the picture, down to its bottom; then full width again.
      s.side = { right: xoff - 36 * s.k, until: snap(s, top + dh + s.g.step * 0.6) };
      return;
    }
    // Phones: the picture is pinned under the toolbar while the explanation below it is written.
    if (pointable && s.k > 1.3) s.queue.push({ type: 'pin', rect: { top: top - 10, bottom: top + dh + 10, left: Math.max(0, MARGIN_X - 40), right: Math.min(PAGE_W, MARGIN_X + d.w * dk + 60) } });   // room for the longest labels
    s.y = snap(s, top + dh + s.g.step * 0.6);
  }

  // ---------------------------------------------------------------- marking: feedback, scores, "your turn"

  ink(s, name) {
    const board = { green: '#7fd99a', orange: '#f5b25c', red: '#ff8f84', gold: '#f6d96b', purple: '#d9b8ff', grey: '#a9b5ad' };
    const paper = { green: '#1f8a4c', orange: '#e2781c', red: '#d1352b', gold: '#e0a800', purple: '#7b3fbf', grey: '#6f6a60' };
    return (s.board ? board : paper)[name];
  }

  // A big tick (or cross) with stars, then warm words beside it.
  layoutFeedback(s, part) {
    const kind = verdict(part);
    const color = this.ink(s, kind === 'correct' ? 'green' : kind === 'partly' ? 'orange' : 'red');
    const H = Math.min(s.g.step * 1.5, 100 * s.k), top = s.y - Math.min(s.g.step * 0.85, 60 * s.k), x = MARGIN_X;
    if (kind === 'correct') s.queue.push({ type: 'celebrate' });
    if (kind === 'wrong') {
      this.enqueue(s, roughLine(x + H * 0.15, top + H * 0.15, x + H * 0.85, top + H * 0.85, 0.5), { color, size: 4.2, mul: 1.4 });
      this.enqueue(s, roughLine(x + H * 0.85, top + H * 0.15, x + H * 0.15, top + H * 0.85, 0.5), { color, size: 4.2, mul: 1.4 });
    } else {
      const k = kind === 'partly' ? 0.75 : 1;
      this.enqueue(s, roughPoly([[x + H * 0.08, top + H * 0.55], [x + H * 0.38, top + H * 0.9 * k + H * 0.1 * (1 - k)], [x + H, top + H * (1 - k) * 0.5]], false, 0.4), { color, size: 4.6, mul: 1.4 });
    }
    let tx = x + H + 24 * s.k;
    if (kind === 'correct') {
      const sr = s.g.step * 0.32;
      for (let i = 0; i < 3; i++) this.enqueue(s, roughStar(tx + sr + i * sr * 2.4, top + sr * (i === 1 ? 0.6 : 1.3), sr * (i === 1 ? 1.15 : 0.9)), { color: this.ink(s, 'gold'), size: 3, mul: 1.6 });
      tx += sr * 7.8;
    }
    this.pause(s, 400);
    const text = String(part.text || part.message || (kind === 'correct' ? 'Well done!' : 'Good try!')).trim();
    s.queue.push({ type: 'say', text });
    const y0 = s.y;
    this.layoutText(s, text, { xh: s.g.hxh * 0.92, indent: tx - MARGIN_X, color, size: 3.2 });
    s.y = Math.max(s.y, snap(s, top + H + s.g.step * 0.2), y0 + s.g.step);
    this.pause(s, 600);
  }

  // A teacher's circled mark like 8/10, with gold stars and a label.
  layoutScore(s, part) {
    const max = +part.max || +part.out_of || 10;
    const value = Math.max(0, Math.min(max, Math.round((+part.value || +part.score || 0) * 10) / 10));
    const red = this.ink(s, 'red');
    const rx = 92 * s.k, ry = 58 * s.k, cx = MARGIN_X + rx + 4, top = s.y - s.g.step * 0.6, cy = top + ry;
    const label = `${value}/${max}`;
    const sc = s.hand.scale(s.g.hxh * 1.05);
    for (const st of s.hand.line(label, cx - s.hand.measure(label, sc) / 2, cy + s.g.hxh * 0.5, sc, { jitter: 0.5 })) this.enqueue(s, st, { color: red, size: 3.6 });
    this.enqueue(s, roughEllipse(cx, cy, rx, ry), { color: red, size: 3.4, mul: 1.6 });
    this.pause(s, 300);
    const lx = cx + rx + 36 * s.k;
    if (part.label) {
      const lsc = s.hand.scale(s.g.hxh * 0.9);
      for (const st of s.hand.line(s.hand.normalize(String(part.label)), lx, cy - 6 * s.k, lsc)) this.enqueue(s, st, { color: s.color, size: 3 });
    }
    const n = Math.round((value / max) * 5), sr = 15 * s.k;
    for (let i = 0; i < 5; i++) {
      const st = roughStar(lx + sr + i * sr * 2.5, cy + 34 * s.k, sr);
      this.enqueue(s, st, { color: i < n ? this.ink(s, 'gold') : this.ink(s, 'grey'), size: i < n ? 3.2 : 1.8, mul: 1.6 });
    }
    s.queue.push({ type: 'say', text: `${part.label ? part.label + ': ' : ''}${value} out of ${max}` });
    s.y = snap(s, top + ry * 2 + s.g.step * 0.7);
    this.pause(s, 600);
  }

  // "Your turn" question in a box, inviting the learner to write an answer and tap Check answer.
  layoutCheck(s, part) {
    // The model sometimes starts with "Your turn" (and the learner's name) itself; the box already says it.
    const text = String(part.text || part.question || '').trim().replace(/^\s*your turn\b(?:,\s*[^:?]{1,24}:)?[\s,:.!-]*/i, '').replace(/^./, c => c.toUpperCase());
    if (!text) return;
    const color = this.ink(s, 'purple');
    // The question needs room under it for the learner's answer. If it won't fit, the plan is redone
    // smaller (one-page answers) or the question moves to a fresh page (phones, long answers).
    const answerRoom = s.g.step * 5;
    if (s.y + s.g.step * 3.2 + answerRoom > BOTTOM) { if (s.planning) s.overflow = true; else this.newPage(s); }
    s.y = snap(s, s.y + s.g.step * 0.3);
    const top = s.y - s.g.step * 0.95;
    s.queue.push({ type: 'say', text: 'Your turn. ' + text });
    const lines = this.layoutText(s, 'Your turn: ' + text, { xh: s.g.xh * 1.05, indent: 18 * s.k, color, size: 3 });
    const w = Math.max(...lines.map(l => l.w)) + 46 * s.k;
    this.enqueue(s, roughRect(MARGIN_X - 8, top, Math.min(w, RIGHT - MARGIN_X + 16), s.y - s.g.step * 0.55 - top), { color, size: 2.6, mul: 1.6 });
    this.layoutText(s, 'Write your answer below, then tap Check answer.', { xh: s.g.xh * 0.75, color: this.ink(s, 'grey'), size: 2 });
    // A light dashed answer area, so it is obvious where to write.
    const ax = MARGIN_X - 8, ay = s.y - s.g.step * 0.55, aw = RIGHT - MARGIN_X + 16, ah = Math.min(answerRoom - s.g.step * 0.4, BOTTOM - ay - 4);
    if (ah > s.g.step * 1.5) {
      const light = s.board ? 'rgba(244,241,230,.35)' : '#d3ccbf', dash = 14 * s.k, gap = 10 * s.k;
      const edge = (x0, y0, x1, y1) => {
        const len = Math.hypot(x1 - x0, y1 - y0);
        for (let d = 0; d < len; d += dash + gap) {
          const t0 = d / len, t1 = Math.min(1, (d + dash) / len);
          this.enqueue(s, [x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0, x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1], { color: light, size: 1.6, mul: 8 });
        }
      };
      edge(ax, ay, ax + aw, ay); edge(ax + aw, ay, ax + aw, ay + ah); edge(ax + aw, ay + ah, ax, ay + ah); edge(ax, ay + ah, ax, ay);
      const sc = s.hand.scale(s.g.xh * 0.55);
      for (const st of s.hand.line('Your answer', ax + 14 * s.k, ay + s.g.xh * 0.9, sc)) this.enqueue(s, st, { color: light, size: 1.6, mul: 3 });
    }
    s.y += answerRoom; // room to answer
    this.pause(s, 500);
  }

  // "What next?" with the options in boxes; the same options appear as buttons on screen.
  layoutChoice(s, part) {
    const options = (Array.isArray(part.options) ? part.options : []).map(String).filter(Boolean).slice(0, 3);
    const color = this.ink(s, 'purple');
    s.y = snap(s, s.y + s.g.step * 0.3);
    const text = String(part.text || 'What would you like to do next?');
    s.queue.push({ type: 'say', text: text + ' ' + options.join(', or ') });
    this.layoutText(s, text, { xh: s.g.xh * 1.05, color, size: 3 });
    options.forEach((o, i) => {
      const top = s.y - s.g.step * 0.95;
      const lines = this.layoutText(s, `${'ABC'[i]})  ${o}`, { xh: s.g.xh, indent: 22 * s.k, color, size: 2.8 });
      const w = Math.max(...lines.map(l => l.w)) + 50 * s.k;
      this.enqueue(s, roughRect(MARGIN_X - 6, top, Math.min(w, RIGHT - MARGIN_X + 12), s.y - s.g.step * 0.62 - top), { color, size: 2.4, mul: 1.6 });
      s.y += s.g.step * 0.45;
    });
    this.layoutText(s, 'Tap a choice, or write A or B and tap Teach me.', { xh: s.g.xh * 0.75, color: this.ink(s, 'grey'), size: 2 });
    this.pause(s, 500);
  }

  // A lightbulb and the hint, in warm orange.
  layoutHint(s, part) {
    const text = String(part.text || '').trim();
    if (!text) return;
    const color = this.ink(s, 'orange');
    const r = s.g.step * 0.32, cx = MARGIN_X + r, cy = s.y - s.g.step * 0.55;
    this.enqueue(s, roughEllipse(cx, cy, r, r * 1.1), { color, size: 3, mul: 1.6 });
    this.enqueue(s, roughLine(cx - r * 0.45, cy + r * 1.35, cx + r * 0.45, cy + r * 1.35, 0.2), { color, size: 3, mul: 1.6 });
    for (const a of [-0.9, -0.45, 0, 0.45, 0.9]) {
      const ang = -Math.PI / 2 + a;
      this.enqueue(s, roughLine(cx + Math.cos(ang) * r * 1.5, cy + Math.sin(ang) * r * 1.5, cx + Math.cos(ang) * r * 1.95, cy + Math.sin(ang) * r * 1.95, 0.1), { color, size: 2.4, mul: 2 });
    }
    s.queue.push({ type: 'say', text: 'Hint. ' + text });
    this.layoutText(s, 'Hint: ' + text, { indent: r * 2 + 22 * s.k, color, size: 2.9 });
    this.pause(s, 500);
  }

  // Red circle around line N of the learner's own working (drawn where they wrote it).
  circleLine(p, s, part) {
    const box = s.inkLines[(+part.line || 0) - 1];
    if (!box) return;
    const [x0, y0, x1, y1] = box, pad = 16;
    const rk = p.k; p.k = 1; // the circle is sized to the ink, not to the answer's scale
    this.enqueue(p, roughEllipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 + pad * 1.6, (y1 - y0) / 2 + pad), { color: this.ink(s, 'red'), size: 3.4, mul: 1.6, page: s.inkPage });
    p.k = rk;
    this.pause(p, 400);
  }
  layoutMarkNote(s, part) {
    const n = +part.line || 0, note = String(part.note || part.text || '').trim();
    if (!note) return;
    s.queue.push({ type: 'say', text: note });
    this.layoutText(s, (n ? `Line ${n}: ` : '') + note, { color: this.ink(s, 'red'), size: 2.9 });
    this.pause(s, 400);
  }

  // Dotted letters to trace, with a green dot where each stroke starts.
  layoutTrace(s, part) {
    const text = s.hand.normalize(String(part.text || '').slice(0, 12));
    if (!text) return;
    // Big letters: on 4-line paper they fill the red band; elsewhere about three ruled lines tall.
    const xh = s.g.practice ? 40 * s.k : s.g.xh * 2.6;
    const sc = s.hand.scale(xh), step = s.g.practice ? s.g.step : s.g.step * 2.6;
    const space = s.hand.adv(' ', sc) * 1.8;
    const wordW = s.hand.measure(text, sc) + space;
    const repeats = Math.max(1, Math.floor((RIGHT - MARGIN_X - 10) / wordW)); // fill the row, like a copybook
    s.traceGuides ||= []; s.traceText = text;
    for (let row = 0; row < 2; row++) {
      if (!s.g.practice) s.y += step - s.g.step;
      if (s.y > BOTTOM) { this.newPage(s); if (s.planning) return; }
      let x = MARGIN_X + 10;
      for (const word of Array(repeats).fill(text).join(' ').split(' ')) {
        for (const st of s.hand.line(word, x, s.y, sc, { jitter: 0 })) {
          s.traceGuides.push(st);
          // dashed guide: 5 units of ink, 4 units gap, along the letter's path
          const on = 5 * s.k, off = 4 * s.k;
          let dash = [st[0], st[1]], pos = 0;
          for (let i = 2; i < st.length; i += 2) {
            const x0 = st[i - 2], y0 = st[i - 1], x1 = st[i], y1 = st[i + 1], len = Math.hypot(x1 - x0, y1 - y0);
            let t = 0;
            while (t < len) {
              const inDash = pos % (on + off) < on, room = (inDash ? on : on + off) - (pos % (on + off)), d = Math.min(room, len - t);
              t += d; pos += d;
              const x = x0 + (x1 - x0) * (t / len), y = y0 + (y1 - y0) * (t / len);
              if (inDash) { dash.push(x, y); if (pos % (on + off) >= on - 1e-6 || t >= len) { if (pos % (on + off) >= on - 1e-6) { this.enqueue(s, dash, { color: '#8f897c', size: 2.2, mul: 4 }); dash = []; } } }
              else if (!dash.length || pos % (on + off) < 1e-6) dash = [x, y];
            }
          }
          if (dash.length >= 4) this.enqueue(s, dash, { color: '#8f897c', size: 2.2, mul: 4 });
          this.enqueue(s, [st[0], st[1], st[0] + 0.1, st[1]], { color: '#2e9b5c', size: 7, mul: 4 }); // start here
        }
        x += s.hand.measure(word, sc) + space;
      }
      s.y += s.g.practice ? step : s.g.step;
      this.pause(s, 200);
    }
  }

  // ---------------------------------------------------------------- animation

  loop() {
    const tick = now => {
      const s = this.session;
      if (!s) return;
      const dt = Math.min(64, now - (s.last || now)); s.last = now;
      this.step(s, dt);
      if (this.session === s) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  async step(s, dt) {
    if (s.paging || s.paused) return;
    if (s.effect === 'fade' && !s.instant) return this.stepFade(s, dt);
    if (s.pauseLeft > 0 && !s.instant) { s.pauseLeft -= dt; this.drawPen(s); return; }
    // Bigger writing (phones) has longer pen paths, so scale speed to keep the same letters per second.
    let budget = s.instant ? Infinity : s.pace.speed * (s.k || 1) * dt / 1000;
    while (budget > 0) {
      if (!s.cur) {
        const next = s.queue.shift();
        if (!next) break;
        if (next.type === 'page') {
          s.paging = true;
          s.page = await this.app.addPageAfterCurrent(s.page, this.editor.page === s.page);
          s.paging = false;
          return;
        }
        if (next.type === 'say') { this.app.narrate(next.text); continue; }
        if (next.type === 'part') { s.partNow = next.part; this.partStarted(s, next.part); continue; }
        if (next.type === 'glow') { this.glow(s, next); continue; }
        if (next.type === 'pin') { this.app.pinPicture?.(s.page, next.rect); continue; }
        if (next.type === 'celebrate') { if (!s.celebrated) { s.celebrated = true; this.app.celebrate?.(); } continue; }
        if (next.type === 'pause') {
          if (s.instant) continue;
          s.pauseLeft = next.ms * s.pace.pause;
          break;
        }
        // pen travel between strokes costs a little time
        if (s.tip && !s.instant) budget -= Math.hypot(next.pts[0] - s.tip[0], next.pts[1] - s.tip[1]) * 0.3;
        s.cur = next;
      }
      const c = s.cur;
      const take = Math.min(budget * c.mul, c.len - c.prog);
      c.prog += take; budget -= take / c.mul;
      if (c.prog >= c.len - 1e-6) { this.commit(s, c); s.cur = null; }
      if (budget <= 0 && !s.cur) break;
    }
    this.drawPen(s);
    if (s.done && !s.cur && !s.queue.length) this.finish();
  }

  // "Appear word by word": each word (or diagram stage) fades in, then holds for as long as writing it would take.
  async stepFade(s, dt) {
    if (s.paused) return;
    const g = s.group;
    if (g) {
      g.t += dt;
      if (g.t >= g.dur) { for (const c of g.items) this.commit(s, c); s.group = null; }
      this.drawPen(s);
      if (s.done && !s.group && !s.queue.length) this.finish();
      return;
    }
    if (s.pauseLeft > 0) { s.pauseLeft -= dt; return; }
    const items = [];
    let len = 0;
    while (s.queue.length) {
      const next = s.queue[0];
      if (next.type === 'stroke') { items.push(s.queue.shift()); len += next.len / next.mul; continue; }
      if (items.length) break; // a word ends at the next pause
      s.queue.shift();
      if (next.type === 'page') {
        s.paging = true;
        s.page = await this.app.addPageAfterCurrent(s.page, this.editor.page === s.page);
        s.paging = false;
        return;
      }
      if (next.type === 'say') this.app.narrate(next.text);
      else if (next.type === 'part') { s.partNow = next.part; this.partStarted(s, next.part); }
      else if (next.type === 'glow') this.glow(s, next);
      else if (next.type === 'pin') this.app.pinPicture?.(s.page, next.rect);
      else if (next.type === 'celebrate') { if (!s.celebrated) { s.celebrated = true; this.app.celebrate?.(); } }
      else if (next.type === 'pause') { s.pauseLeft = next.ms * s.pace.pause; return; }
    }
    if (items.length) {
      s.group = { items, t: 0, dur: Math.max(220, (len / (s.pace.speed * (s.k || 1))) * 1000) };
      const last = items[items.length - 1].pts;
      s.tip = [last[last.length - 2], last[last.length - 1]];
      this.drawPen(s);
    } else if (s.done) this.finish();
  }

  commit(s, c) {
    s.wrote = (s.wrote || 0) + 1;   // something of the answer is on the page
    const P = c.pts, n = P.length / 2, pts = [];
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0.5;
      const p = 0.5 + 0.14 * Math.sin(i * 0.7 + c.len * 0.01) - 0.18 * (Math.max(0, 0.12 - t) + Math.max(0, t - 0.88)) / 0.12;
      pts.push(Math.round(P[i * 2] * 10) / 10, Math.round(P[i * 2 + 1] * 10) / 10, Math.max(0.2, p));
    }
    const stroke = makeStroke('pen', c.color, c.size, pts, { ai: true, t: Date.now() });
    const ed = this.editor, target = c.page || s.page;
    if (!s.touched.has(target.id)) { ed.pushHistory(target); s.touched.add(target.id); }
    if (ed.page === target) ed.appendStroke(stroke);
    else { target.strokes.push(stroke); this.app.queueSave(target); }
    s.tip = [P[P.length - 2], P[P.length - 1]];
  }

  drawPen(s) {
    const ed = this.editor;
    if (s.group) {
      if (ed.page !== s.page) return;
      const g = s.group, alpha = Math.min(1, g.t / 320);
      ed.aiDraw = ctx => {
        ctx.save();
        ctx.globalAlpha = alpha; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const c of g.items) {
          ctx.strokeStyle = c.color; ctx.lineWidth = c.size * 1.05;
          ctx.beginPath(); ctx.moveTo(c.pts[0], c.pts[1]);
          for (let i = 2; i < c.pts.length; i += 2) ctx.lineTo(c.pts[i], c.pts[i + 1]);
          ctx.stroke();
        }
        ctx.restore();
      };
      ed.markDirty('ai');
      if (s.tip) ed.follow(s.tip[1]);
      return;
    }
    const c = s.cur;
    let tip = s.tip;
    let partial = null;
    if (c) {
      partial = [];
      let i = 0;
      while (i < c.cum.length && c.cum[i] <= c.prog) { partial.push(c.pts[i * 2], c.pts[i * 2 + 1]); i++; }
      if (i < c.cum.length && i > 0) {
        const t = (c.prog - c.cum[i - 1]) / (c.cum[i] - c.cum[i - 1] || 1);
        partial.push(c.pts[(i - 1) * 2] + (c.pts[i * 2] - c.pts[(i - 1) * 2]) * t, c.pts[(i - 1) * 2 + 1] + (c.pts[i * 2 + 1] - c.pts[(i - 1) * 2 + 1]) * t);
      }
      tip = [partial[partial.length - 2], partial[partial.length - 1]];
    }
    if (ed.page !== s.page) { ed.aiDraw = null; ed.markDirty('ai'); return; }
    ed.aiDraw = ctx => {
      if (partial && partial.length >= 4) {
        ctx.save();
        ctx.strokeStyle = c.color; ctx.lineWidth = c.size * 1.05; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(partial[0], partial[1]);
        for (let i = 2; i < partial.length; i += 2) ctx.lineTo(partial[i], partial[i + 1]);
        ctx.stroke(); ctx.restore();
      }
      if (tip && s.effect === 'pen') drawStylus(ctx, tip[0], tip[1]);
    };
    ed.markDirty('ai');
    if (tip) ed.follow(tip[1]);
  }

  finish() {
    const s = this.session;
    if (!s) return;
    this.session = null;
    this.app.notePendingAsk?.(null);
    // Nothing of the answer was written (an error, a timeout, an empty reply, Stop before any words): the
    // learner's writing still counts as their question or answer, so tapping again resends it.
    if (!s.wrote && !s.resume) this.app.askFailed?.();
    const L0 = this.app.lesson();
    if (L0?.pending) this.app.setLesson({ ...L0, pending: false });   // everything planned has been written
    s.readyDone?.();
    this.editor.aiDraw = null;
    this.editor.markDirty('ai');
    if (s.after?.length) {
      // Answered the learner's interruption; now carry on with the rest of the earlier answer.
      const after = s.after;
      if (s.raw) this.app.saveTurn({ q: s.question || '(handwritten question)', a: s.raw });
      setTimeout(() => this.ask({ parts: after, resume: true, quiet: true, anchorY: this.editor.contentBottom() }), 350);
      return;
    }
    if (s.raw && !s.resume) {
      this.app.saveTurn({ q: s.question || '(handwritten question)', a: s.raw });
      // Kept for the admin's Answers view (with the learner's 👍/👎 and repeats).
      if (!s.silent || s.request === 'hint') this.app.logAnswer?.({ question: s.question || '', raw: s.raw, pictures: s.pics || [], check: s.answeringCheck || '', pages: [...new Set([s.inkPage, s.page].filter(Boolean))],
        kind: s.request === 'hint' ? 'hint' : s.request === 'drawing' ? 'drawing' : s.request === 'review' ? 'review' : s.answering ? 'answer' : 'lesson' });
    }
    this.app.aiStatus(null);
    if (s.page?.glows?.length) this.app.queueSave?.(s.page);
    if (s.deeper && !s.silent) this.app.offerDeeper?.(s.deeper);
    if (s.page?.glows?.length && !s.silent) this.app.offerReplay?.(s.page);
    if (s.drawAfter != null) { const subj = s.drawAfter; setTimeout(() => this.app.startDrawing?.(subj), 400); return; }
    if (s.silent) return;
    if (s.choice?.length) this.app.offerChoice?.(s.choice);
    else if (s.raw && s.request !== 'drawing') this.app.offerFeedback?.(s.question || 'the handwritten question');
  }

  // The list a list scene needs (which layers / which living things), or null if the lesson gives none.
  // Labels count as the list only when the AI chose that scene itself (an atmosphere lesson labelling its
  // layers); for a textbook-picture request the labels may be other parts (a sweat gland is not a layer).
  sceneList(name, p, labels, parts, explicit) {
    const lesson = { title: '', parts };
    if (name === 'layers') {
      const layers = (Array.isArray(p.layers) && p.layers.length >= 2 && p.layers) || sceneOptions(name, lesson, '')?.layers || (explicit && labels.length >= 2 && labels.length <= 7 ? labels : null);
      return layers ? { layers } : null;
    }
    if (name === 'food_chain') {
      const organisms = (Array.isArray(p.organisms) && p.organisms.length >= 2 && p.organisms) || sceneOptions(name, lesson, parts.map(x => x.text || '').join(' '))?.organisms || (explicit && labels.length >= 2 ? labels : null);
      return organisms ? { organisms } : null;
    }
    return {};
  }

  get paused() { return !!this.session?.paused; }

  // A "Your turn" question is being written now: from here on it really is waiting for an answer.
  partStarted(s, part) {
    // Every picture is recorded on the page it is drawn on, so "Something's wrong" can report it.
    const kind = String(part?.kind || '').toLowerCase();
    if (s?.page && (String(part?.type || '').toLowerCase() === 'diagram' || part?.scene) && kind && kind !== 'none') {
      const what = part.scene ? `textbook scene: ${part.scene}` : part._real ? `textbook picture: ${part._real.source?.title || ''}` : `${kind}${part._check != null ? ` (AI drawing, check: ${part._check})` : ''}`;
      s.page.diagrams = [...(s.page.diagrams || []), { search: String(part.scene || part.search || part.topic || this.app.lesson()?.topic || ''), source: what, real: !!part._real }].slice(-6);
      (s.pics ||= []).push(what);
      this.app.queueSave?.(s.page);
    }
    if (!/^(check|quiz)$/i.test(String(part?.type || ''))) return;
    const L = this.app.lesson();
    if (L?.pending) this.app.setLesson({ ...L, pending: false });
  }

  // The lesson state records a "Your turn" question (or a check-in choice) as soon as the answer is
  // planned. If the answer stops before that part is written, forget it again.
  forgetUnwritten(s) {
    const pending = s.queue.some(x => x.type === 'part' && /^(check|quiz|choice)$/i.test(String(x.part?.type || '')));
    if (!pending) return;
    const L = this.app.lesson();
    if (L && (L.awaiting || L.awaitingChoice)) this.app.setLesson({ ...L, awaiting: false, check: '', awaitingChoice: false });
  }

  // The learner started writing: finish the sentence (or diagram) being written, then hold the pen.
  holdForLearner() {
    const s = this.session;
    if (!s || s.paused) return;
    s.paused = true;
    if (s.group) { for (const c of s.group.items) this.commit(s, c); s.group = null; }
    if (s.cur) { this.commit(s, s.cur); s.cur = null; }
    while (s.queue.length && s.queue[0].type !== 'part' && s.queue[0].type !== 'page') {
      const n = s.queue.shift();
      if (n.type === 'stroke') this.commit(s, n);
    }
    s.pauseLeft = 0;
    this.editor.aiDraw = null;
    this.editor.markDirty('ai');
    this.app.aiStatus('Paused');
  }

  // Ends the paused answer and returns what was written and what was still to come.
  async takeOver() {
    const s = this.session;
    if (!s) return null;
    await s.ready;
    if (this.session !== s) return null;
    const i = s.partNow ? s.allParts.indexOf(s.partNow) : -1;
    const remaining = s.queue.some(x => x.type === 'stroke') ? s.allParts.slice(i + 1).filter(p => !/^(memory|question|mark)$/i.test(String(p.type || ''))) : [];
    remaining.push(...(s.after || [])); // interrupted again while answering an interruption
    const say = p => String(p.text || p.title || (/diagram/i.test(p.type || '') ? `[diagram: ${p.kind || ''} ${p.search || p.center || ''}]` : '')).trim();
    const written = s.allParts.slice(0, i + 1).map(say).filter(Boolean).join(' / ').slice(0, 1500);
    const rest = remaining.map(say).filter(Boolean).join(' / ').slice(0, 1500);
    s.queue.length = 0; s.cur = null; s.done = true; s.silent = true;
    this.finish();
    return { remaining, written, rest, startedAt: s.startedAt };
  }

  skip() {
    const s = this.session;
    if (!s) return;
    if (s.group) { for (const c of s.group.items) this.commit(s, c); s.group = null; }
    s.instant = true;
  }
  stop() {
    const s = this.session;
    if (!s) return;
    this.forgetUnwritten(s);
    s.ctrl.abort();
    s.queue.length = 0; s.cur = null; s.done = true;
    window.speechSynthesis?.cancel();
    this.finish();
  }
}

// A slim, realistic stylus resting at the writing point.
function drawStylus(ctx, x, y) {
  ctx.save();
  ctx.translate(x, y);
  // soft contact shadow, offset away from the light
  ctx.save();
  ctx.rotate(-0.62);
  ctx.fillStyle = 'rgba(30,25,15,0.10)';
  ctx.beginPath(); ctx.moveTo(6, 4); ctx.lineTo(16, -150); ctx.lineTo(27, -148); ctx.lineTo(12, 6); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.rotate(-0.72);
  const w = 5.2;
  // tapered tip
  const tip = ctx.createLinearGradient(-w, 0, w, 0);
  tip.addColorStop(0, '#8d8a85'); tip.addColorStop(0.5, '#d9d6d0'); tip.addColorStop(1, '#7a7772');
  ctx.fillStyle = tip;
  ctx.beginPath(); ctx.moveTo(-0.6, 0); ctx.lineTo(0.6, 0); ctx.lineTo(w, -22); ctx.lineTo(-w, -22); ctx.closePath(); ctx.fill();
  // barrel
  const barrel = ctx.createLinearGradient(-w, 0, w, 0);
  barrel.addColorStop(0, '#1b1b1d'); barrel.addColorStop(0.35, '#4a4a4f'); barrel.addColorStop(0.6, '#2a2a2e'); barrel.addColorStop(1, '#121214');
  ctx.fillStyle = barrel;
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-w, -170, w * 2, 148, 2.5) : ctx.rect(-w, -170, w * 2, 148); ctx.fill();
  // thin metal band
  ctx.fillStyle = '#b9b6b0';
  ctx.fillRect(-w, -26, w * 2, 3.2);
  ctx.restore();
}
