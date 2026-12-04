// The magic writer: streams a structured answer from the backend and writes it onto the page
// as animated handwriting and hand-drawn diagrams. Finished strokes become normal ink.
import { PAGE_W, PAGE_H, MARGIN_X, makeStroke, templateGrid } from './ink.js';
import { learnerContext, memories } from './profile.js';
import { loadHand } from './handwriting.js';
import { layoutDiagram } from './diagram.js';
import { settings, rand } from './util.js';
import { streamText, PartParser, explainFetchError, SYSTEM_PROMPT } from './providers.js';

const SPEEDS = { slow: 1300, normal: 2600, fast: 5200 }; // page units of pen travel per second
const RIGHT = PAGE_W - 96;
const BOTTOM = PAGE_H - 84;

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
    const color = board ? '#f4f1e6' : settings.get('aiColor');
    const s = this.session = {
      hand, color, board, page, g: templateGrid(page.template), queue: [], cur: null, done: false, instant: settings.get('speed') === 'instant',
      ctrl: new AbortController(), touched: new Set(), raw: '', question, last: 0, tip: null,
    };
    // Where to start writing: below the selection, or below everything on the page.
    const bottom = anchorY ?? ed.contentBottom();
    // On phones a whole page is shown very small, so write at double size.
    s.k = ed.W && ed.W < 600 && !s.g.practice ? 2 : 1;
    if (s.k > 1) s.g = { ...s.g, step: s.g.step * s.k, xh: s.g.xh * s.k, hxh: s.g.hxh * s.k };
    s.y = bottom ? snap(s, bottom + s.g.step * 0.9) : s.g.top;
    if (s.y > BOTTOM - s.g.step * 3) this.newPage(s);

    this.app.aiStatus('Thinking…');
    if (question && settings.get('writeQuestion')) this.layoutText(s, 'Q: ' + question, { xh: s.g.practice ? 30 : 17 * s.k, color: board ? '#a9b5ad' : '#8a857b', size: 2.1 });
    this.loop();

    const provider = this.app.currentProvider();
    try {
      if (!provider) throw new Error('Add an AI model first: tap the gear icon, then "Add model".');
      this.app.aiStatus(`Writing · ${provider.model}`);
      const parser = new PartParser(part => this.layoutPart(s, part));
      for await (const d of streamText(provider, { question, image, history: page.chat || [], system: SYSTEM_PROMPT + learnerContext() }, s.ctrl.signal)) parser.push(d);
      parser.end();
      s.raw = parser.raw;
      if (!parser.count) this.app.toast('The model returned an empty answer.');
    } catch (e) {
      if (!s.ctrl.signal.aborted) this.app.toast(provider ? explainFetchError(provider, e) : e.message, 9000);
    }
    s.done = true;
    if (!s.queue.length && !s.cur) this.finish();
  }

  // ---------------------------------------------------------------- layout

  newPage(s) {
    s.queue.push({ type: 'page' });
    s.y = s.g.top;
  }

  enqueue(s, pts, { color = s.color, size = 2.7, page } = {}) {
    if (pts.length < 2) return;
    size *= s.k || 1;
    let len = 0;
    const cum = [0];
    for (let i = 2; i < pts.length; i += 2) { len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]); cum.push(len); }
    s.queue.push({ type: 'stroke', pts, cum, len, color, size, prog: 0 });
  }

  layoutText(s, text, { xh = s.g.xh, indent = 0, color, size = 2.7, bullet = false } = {}) {
    const sc = s.hand.scale(xh);
    const x0 = MARGIN_X + indent;
    const lines = s.hand.wrap(text, RIGHT - x0, sc);
    lines.forEach((l, i) => {
      if (s.y > BOTTOM) this.newPage(s);
      if (bullet && i === 0) {
        const bx = MARGIN_X + indent - 26 * s.k, by = s.y - xh * 0.55;
        const dot = [];
        for (let a = 0; a <= 7; a++) dot.push(bx + Math.cos(a) * 3.2, by + Math.sin(a) * 3.2);
        this.enqueue(s, dot, { color, size: 3.4 });
      }
      for (const st of s.hand.line(l.text, x0, s.y, sc)) this.enqueue(s, st, { color, size });
      s.lastLineW = l.w;
      s.y += s.g.step;
    });
    return lines;
  }

  layoutPart(s, part) {
    const type = String(part.type || '').toLowerCase();
    if (type === 'memory') { memories.add(part.note || part.text, 'ai'); return; }
    if (type === 'question') { if (!s.question) s.question = String(part.text || '').slice(0, 300); return; }
    if (type === 'diagram' || part.kind) return this.layoutDiagram(s, part);
    const text = String(part.text ?? part.content ?? '').trim();
    if (!text) return;
    s.queue.push({ type: 'say', text });
    if (type === 'heading' || type === 'title') {
      if (s.y > s.g.top + s.g.step * 0.5 && !s.g.practice) s.y = snap(s, s.y + s.g.step * 0.5);
      const xh = s.g.hxh;
      const hc = s.board ? '#f6d96b' : s.color;
      this.layoutText(s, text, { xh, size: 3.4, color: hc });
      const uy = s.y - s.g.step + (s.g.practice ? 52 : 12);
      const ul = [];
      const w = Math.min(s.lastLineW + 16, RIGHT - MARGIN_X);
      for (let i = 0; i <= 12; i++) ul.push(MARGIN_X - 6 + (w * i) / 12, uy + Math.sin(i / 12 * Math.PI) * rand(-2, 2) + rand(-0.4, 0.4));
      this.enqueue(s, ul, { size: 2.6, color: hc });
    } else if (type === 'bullet' || type === 'list' || type === 'step') {
      this.layoutText(s, text, { indent: 46 * s.k, bullet: true });
    } else {
      this.layoutText(s, text, {});
    }
  }

  layoutDiagram(s, part) {
    const avail = RIGHT - MARGIN_X;
    let d;
    try { d = layoutDiagram(s.hand, part, avail / s.k); } catch (e) { console.warn('diagram failed', e, part); }
    if (!d) return;
    const lift = s.g.practice ? 100 : s.g.step - 26;
    let top = s.y - lift;
    const dh = d.h * s.k;
    if (top + dh > BOTTOM && top > s.g.top + s.g.step) { this.newPage(s); top = s.g.top - lift; }
    for (const op of d.ops) {
      const pts = op.pts;
      for (let i = 0; i < pts.length; i += 2) { pts[i] = pts[i] * s.k + MARGIN_X; pts[i + 1] = pts[i + 1] * s.k + top; }
      this.enqueue(s, pts, { size: (op.text ? 2.4 : 3) * Math.max(0.75, op.k) });
    }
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
    let budget = s.instant ? Infinity : (SPEEDS[settings.get('speed')] || SPEEDS.normal) * dt / 1000;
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
        // pen travel between strokes costs a little time
        if (s.tip && !s.instant) budget -= Math.hypot(next.pts[0] - s.tip[0], next.pts[1] - s.tip[1]) * 0.3;
        s.cur = next;
      }
      const c = s.cur;
      const take = Math.min(budget, c.len - c.prog);
      c.prog += take; budget -= take;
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
      // Interpolate the visible part of the current stroke.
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
