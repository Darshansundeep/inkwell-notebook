// The magic writer: gets a structured answer from the model, plans it so the whole answer fits on
// one page, then writes it with an animated pen at a pace that suits the learner, diagram first.
// Finished strokes become normal ink.
import { PAGE_W, PAGE_H, MARGIN_X, makeStroke, templateGrid } from './ink.js';
import { learnerContext, memories, profile } from './profile.js';
import { loadHand } from './handwriting.js';
import { layoutDiagram } from './diagram.js';
import { settings, rand } from './util.js';
import { streamText, PartParser, explainFetchError, SYSTEM_PROMPT } from './providers.js';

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

const snap = (s, y) => s.g.top + Math.max(0, Math.ceil((y - s.g.top) / s.g.step)) * s.g.step;

export class MagicWriter {
  constructor(editor, app) {
    this.editor = editor;
    this.app = app;
    this.session = null;
  }
  get busy() { return !!this.session; }

  async ask({ question, image, anchorY }) {
    if (this.session) return;
    const ed = this.editor;
    ed.clearSelection();
    const hand = await loadHand(settings.get('font'));
    const page = ed.page;
    const board = page.template === 'board';
    const base = templateGrid(page.template);
    const phoneK = ed.W && ed.W < 600 && !base.practice ? 2 : 1;
    const s = this.session = {
      hand, board, page, color: board ? '#f4f1e6' : settings.get('aiColor'),
      queue: [], cur: null, done: false, instant: settings.get('speed') === 'instant', pace: pace(),
      ctrl: new AbortController(), touched: new Set(), raw: '', question, typed: !!question, last: 0, tip: null, pauseLeft: 0, k: phoneK,
    };

    // Where the answer starts: below the question (or below everything on the page).
    const bottom = anchorY ?? ed.contentBottom();
    const startY = bottom ? bottom + base.step * 0.9 : null;

    // Tell the model how much room it has, so the answer fits on one page.
    const step = base.step * phoneK;
    const firstLine = startY == null ? base.top : base.top + Math.ceil((startY - base.top) / base.step) * base.step;
    const freeLines = Math.max(0, Math.floor((BOTTOM - firstLine) / step));
    const fullLines = Math.floor((BOTTOM - base.top) / step);
    const lines = freeLines >= fullLines * 0.45 ? freeLines : fullLines;
    const sc = hand.scale(base.xh * phoneK);
    const chars = Math.round((RIGHT - MARGIN_X) / (hand.measure('the quick brown fox jumps', sc) / 25));
    const space = `\n\nSPACE: the whole answer must fit on ONE notebook page: about ${lines} handwritten lines of about ${chars} characters each, and the diagram uses roughly 6-9 of those lines. Keep within it.`;

    this.app.aiStatus('Thinking about how to explain it…');
    this.loop();

    const provider = this.app.currentProvider();
    const parts = [];
    try {
      if (!provider) throw new Error('Add an AI model first: tap the gear icon, then "Add model".');
      const parser = new PartParser(part => parts.push(part));
      for await (const d of streamText(provider, { question, image, history: page.chat || [], system: SYSTEM_PROMPT + learnerContext() + space }, s.ctrl.signal)) parser.push(d);
      parser.end();
      s.raw = parser.raw;
      if (!parts.length) this.app.toast('The model returned an empty answer.');
    } catch (e) {
      if (!s.ctrl.signal.aborted) this.app.toast(provider ? explainFetchError(provider, e) : e.message, 9000);
    }
    if (this.session !== s) return; // stopped while thinking

    for (const p of parts) {
      const t = String(p.type || '').toLowerCase();
      if (t === 'question' && !s.question) s.question = String(p.text || '').slice(0, 300);
      if (t === 'memory') memories.add(p.note || p.text, 'ai');
    }
    const plan = this.fit(s, parts, { startY, base, phoneK, pageEmpty: !bottom });
    if (plan) { s.queue = plan.queue; s.k = plan.k; }
    if (s.queue.length) this.app.aiStatus(`Writing · ${provider?.model || ''}`);
    s.done = true;
    if (!s.queue.length && !s.cur) this.finish();
  }

  // ---------------------------------------------------------------- one-page planning

  // Lays the answer out at size factor k. Returns the plan; plan.overflow means it didn't fit.
  plan(s, parts, { k, y0, fresh, base }) {
    const p = {
      hand: s.hand, board: s.board, color: s.color, k, queue: [], overflow: false, planning: true, lastLineW: 0,
      g: { ...base, step: base.step * k, xh: base.xh * k, hxh: base.hxh * k },
    };
    p.y = y0 == null ? p.g.top : snap(p, y0);
    const grey = s.board ? '#a9b5ad' : '#8a857b';
    if (fresh) {
      p.queue.push({ type: 'page' });
      if (s.question) this.layoutText(p, s.question, { xh: p.g.xh * 0.85, color: grey, size: 2.2 });
    } else if (s.typed && settings.get('writeQuestion')) {
      this.layoutText(p, 'Q: ' + s.question, { xh: p.g.xh * 0.8, color: grey, size: 2.1 });
    }
    for (const part of parts) this.layoutPart(p, part);
    return p;
  }

  fit(s, parts, { startY, base, phoneK, pageEmpty }) {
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
    // 1) below the question, shrinking a little if needed; 2) otherwise a fresh page.
    return search(startY, false, pageEmpty ? 0.4 : 0.75)
      || (!pageEmpty && search(null, true, 0.4))
      || this.plan(s, parts, { k: phoneK * 0.4, y0: null, fresh: !pageEmpty, base });
  }

  // ---------------------------------------------------------------- layout

  newPage(s) {
    if (s.planning) { s.overflow = true; return; }
    s.queue.push({ type: 'page' });
    s.y = s.g.top;
  }

  enqueue(s, pts, { color = s.color, size = 2.7, mul = 1 } = {}) {
    if (pts.length < 2) return;
    size *= s.k || 1;
    let len = 0;
    const cum = [0];
    for (let i = 2; i < pts.length; i += 2) { len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]); cum.push(len); }
    s.queue.push({ type: 'stroke', pts, cum, len, color, size, mul, prog: 0 });
  }
  pause(s, ms) { s.queue.push({ type: 'pause', ms }); }

  // Writes word by word, with short pauses between words and longer ones after sentences.
  layoutText(s, text, { xh = s.g.xh, indent = 0, color, size = 2.7, bullet = false } = {}) {
    const sc = s.hand.scale(xh);
    const x0 = MARGIN_X + indent;
    const lines = s.hand.wrap(text, RIGHT - x0, sc);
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
      for (const word of l.text.split(' ')) {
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
    if (type === 'diagram' || part.kind) return this.layoutDiagram(s, part);
    const text = String(part.text ?? part.content ?? '').trim();
    if (!text) return;
    s.queue.push({ type: 'say', text });
    if (type === 'heading' || type === 'title') {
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
    try { d = layoutDiagram(s.hand, part, avail / s.k); } catch (e) { console.warn('diagram failed', e, part); }
    if (!d) return;
    const lift = s.g.practice ? 100 * s.k : s.g.step - 26 * s.k;
    let top = s.y - lift;
    const dh = d.h * s.k;
    if (top + dh > BOTTOM) {
      if (s.planning || top > s.g.top + s.g.step) { this.newPage(s); top = s.g.top - lift; }
    }
    this.pause(s, 300);
    let phase = d.ops[0]?.phase;
    for (const op of d.ops) {
      if (op.phase !== phase) { this.pause(s, 350); phase = op.phase; } // shapes, then arrows, then labels
      const pts = op.pts;
      for (let i = 0; i < pts.length; i += 2) { pts[i] = pts[i] * s.k + MARGIN_X; pts[i + 1] = pts[i + 1] * s.k + top; }
      // Lines and boxes are drawn a bit faster than lettering, like a teacher sketching.
      this.enqueue(s, pts, { size: (op.text ? 2.4 : 3) * Math.max(0.75, op.k), mul: op.text ? 1 : 1.6 });
    }
    this.pause(s, 700);
    s.y = snap(s, top + dh + s.g.step * 0.6);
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
    if (s.paging) return;
    if (s.pauseLeft > 0 && !s.instant) { s.pauseLeft -= dt; this.drawPen(s); return; }
    // Bigger writing (phones) has longer pen paths, so scale speed to keep the same letters per second.
    let budget = s.instant ? Infinity : s.pace.speed * (s.k || 1) * dt / 1000;
    while (budget > 0) {
      if (!s.cur) {
        const next = s.queue.shift();
        if (!next) break;
        if (next.type === 'page') {
          s.paging = true;
          s.page = await this.app.addPageAfterCurrent(s.page);
          s.paging = false;
          return;
        }
        if (next.type === 'say') { this.app.narrate(next.text); continue; }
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

  commit(s, c) {
    const P = c.pts, n = P.length / 2, pts = [];
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0.5;
      const p = 0.5 + 0.14 * Math.sin(i * 0.7 + c.len * 0.01) - 0.18 * (Math.max(0, 0.12 - t) + Math.max(0, t - 0.88)) / 0.12;
      pts.push(Math.round(P[i * 2] * 10) / 10, Math.round(P[i * 2 + 1] * 10) / 10, Math.max(0.2, p));
    }
    const stroke = makeStroke('pen', c.color, c.size, pts, { ai: true });
    const ed = this.editor;
    if (!s.touched.has(s.page.id)) { ed.pushHistory(s.page); s.touched.add(s.page.id); }
    if (ed.page === s.page) ed.appendStroke(stroke);
    else { s.page.strokes.push(stroke); this.app.queueSave(s.page); }
    s.tip = [P[P.length - 2], P[P.length - 1]];
  }

  drawPen(s) {
    const ed = this.editor;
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
      if (tip) drawNib(ctx, tip[0], tip[1], s.color);
    };
    ed.markDirty('ai');
    if (tip) ed.follow(tip[1]);
  }

  finish() {
    const s = this.session;
    if (!s) return;
    this.session = null;
    this.editor.aiDraw = null;
    this.editor.markDirty('ai');
    if (s.raw) {
      const target = s.page;
      target.chat = [...(target.chat || []), { q: s.question || '(handwritten question)', a: s.raw }].slice(-6);
      this.app.queueSave(target);
    }
    this.app.aiStatus(null);
    if (s.raw) this.app.offerFeedback?.(s.question || 'the handwritten question');
  }

  skip() { if (this.session) this.session.instant = true; }
  stop() {
    const s = this.session;
    if (!s) return;
    s.ctrl.abort();
    s.queue.length = 0; s.cur = null; s.done = true;
    window.speechSynthesis?.cancel();
    this.finish();
  }
}

function drawNib(ctx, x, y, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.75);
  ctx.fillStyle = 'rgba(40,36,30,0.18)';
  ctx.beginPath(); ctx.ellipse(10, 16, 7, 40, 0.15, 0, Math.PI * 2); ctx.fill(); // soft shadow
  ctx.fillStyle = '#2b2a28';
  ctx.beginPath(); ctx.moveTo(-6, -20); ctx.lineTo(6, -20); ctx.lineTo(6, -110); ctx.lineTo(-6, -110); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c9a85b';
  ctx.beginPath(); ctx.moveTo(-6, -20); ctx.lineTo(6, -20); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(0, 0, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
