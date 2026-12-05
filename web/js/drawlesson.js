// Learn to draw: a guided lesson on its own plain page.
//   trace  - each step appears as dotted lines to draw over
//   copy   - the pen draws each step on the left; the learner copies it on the right
//   memory - the finished drawing is shown for a few seconds, then hidden; the learner draws it
// Every step is scored by comparing the learner's lines with the example's shapes; at the end the AI
// can look at the drawing and write kind, specific feedback on the page.
import { $, h, settings, toast } from './util.js';
import { makeStroke, PAGE_W, MARGIN_X } from './ink.js';
import { loadHand } from './handwriting.js';
import { learnlog } from './learnlog.js';
import { SUBJECTS, sample } from './drawlib.js';

const GUIDE = '#aaa397', EXAMPLE = '#77736b';
const LEVELS = { trace: 'Trace', copy: 'Copy', memory: 'From memory' };
const NEXT_LEVEL = { trace: 'copy', copy: 'memory', memory: 'memory' };

export class DrawLesson {
  constructor(editor, app) { this.editor = editor; this.app = app; this.L = null; }
  get active() { return !!this.L; }

  // ---------------------------------------------------------------- start / stop

  async start(subjectId, level = 'trace') {
    const subject = typeof subjectId === 'object' ? subjectId : SUBJECTS.find(s => s.id === subjectId) || this.extra?.[subjectId];
    if (subject?.ai) (this.extra ||= {})[subject.id] = subject;
    if (!subject) return;
    this.stop();
    const page = await this.app.newPlainPage();
    const ed = this.editor;
    // Where the example and the learner's drawing go on the page.
    // Sized so the whole drawing stays on screen above the lesson bar on tablets and phones.
    // On a phone the page is narrow: the drawing fills the width, and copy stacks "Look" above "Your drawing".
    const phone = ed.W && ed.W < 600;
    const one = phone ? 1120 : 640, x1 = (PAGE_W - one) / 2;
    const box = level === 'copy'
      ? (phone ? { size: 660, ex: [(PAGE_W - 660) / 2, 350], me: [(PAGE_W - 660) / 2, 1070] } : { size: 560, ex: [110, 320], me: [734, 320] })
      : { size: one, ex: [x1, 280], me: [x1, 280] };
    this.L = { subject, level, page, box, step: 0, scores: [], since: Date.now(), color: settings.get('aiColor') || '#2448b8' };
    ed.pushHistory(page);
    const hand = await loadHand(settings.get('font'));
    this.hand = hand;
    this.write(`Let's draw ${/^[aeiou]/i.test(subject.name) ? 'an' : 'a'} ${subject.name.toLowerCase()}`, MARGIN_X, 210, phone ? 44 : 30, this.L.color);
    if (level === 'copy') {
      this.write('Look', box.ex[0] + 8, box.ex[1] - 26, phone ? 28 : 17, '#8a857b');
      this.write('Your drawing', box.me[0] + 8, box.me[1] - 26, phone ? 28 : 17, '#8a857b');
      this.frame(box.me[0], box.me[1], box.size);
    }
    this.app.drawMode(true);
    if (level === 'memory') return this.memoryIntro();
    this.showStep();
  }

  stop() {
    if (!this.L) return;
    clearTimeout(this.L.timer); cancelAnimationFrame(this.L.raf);
    this.editor.aiDraw = null; this.editor.markDirty('ai');
    this.L = null;
    this.app.drawMode(false);
  }

  // ---------------------------------------------------------------- page drawing

  toPage(pl, origin) {
    pl = sample(pl, 1.5); // dense points: the pen's smoothing then keeps corners sharp
    const k = this.L.box.size / 200, out = new Array(pl.length);
    for (let i = 0; i < pl.length; i += 2) { out[i] = origin[0] + pl[i] * k; out[i + 1] = origin[1] + pl[i + 1] * k; }
    return out;
  }
  addStroke(flat, color, size) {
    const pts = [];
    for (let i = 0; i < flat.length; i += 2) pts.push(Math.round(flat[i] * 10) / 10, Math.round(flat[i + 1] * 10) / 10, 0.5);
    if (pts.length < 6) pts.push(pts[0] + 0.5, pts[1] + 0.5, 0.5);
    this.editor.appendStroke(makeStroke('pen', color, size, pts, { ai: true, t: Date.now() }));
  }
  write(text, x, y, xh, color) {
    const sc = this.hand.scale(xh);
    for (const st of this.hand.line(text, x, y, sc)) this.addStroke(st, color, xh > 24 ? 2.8 : 2);
  }
  frame(x, y, size) {
    const r = [x, y, x + size, y, x + size, y + size, x, y + size, x, y];
    for (let i = 0; i < r.length - 2; i += 2) {
      const seg = sample([r[i], r[i + 1], r[i + 2], r[i + 3]], 22);
      for (let j = 0; j < seg.length - 2; j += 4) this.addStroke([seg[j], seg[j + 1], seg[j + 2], seg[j + 3]], '#d6d0c4', 1.6);
    }
  }
  dots(shape, origin) {
    for (const pl of shape) {
      const k = this.L.box.size / 200, q = sample(pl, 4), p = q.map((v, i) => v * k + origin[i % 2]);
      for (let i = 0; i < p.length; i += 2) this.addStroke([p[i], p[i + 1], p[i] + 0.6, p[i + 1] + 0.4], GUIDE, this.L.box.size > 900 ? 7 : 4.6);
    }
  }
  // The example is drawn by the pen, line by line.
  animate(shape, origin, done) {
    const lines = shape.map(pl => this.toPage(pl, origin));
    const total = lines.reduce((a, l) => a + l.length, 0), start = performance.now(), dur = Math.min(2600, 500 + total * 3);
    const ed = this.editor;
    const tick = now => {
      if (!this.L) return;
      const t = Math.min(1, (now - start) / dur);
      let budget = Math.round(t * total);
      ed.aiDraw = ctx => {
        ctx.save(); ctx.strokeStyle = EXAMPLE; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        let b = budget;
        for (const l of lines) {
          if (b <= 2) break;
          const n = Math.min(l.length, b); b -= n;
          ctx.beginPath(); ctx.moveTo(l[0], l[1]);
          for (let i = 2; i < n; i += 2) ctx.lineTo(l[i], l[i + 1]);
          ctx.stroke();
        }
        ctx.restore();
      };
      ed.markDirty('ai');
      if (t < 1) this.L.raf = requestAnimationFrame(tick);
      else { ed.aiDraw = null; for (const l of lines) this.addStroke(l, EXAMPLE, 2.6); done?.(); }
    };
    this.L.raf = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- steps

  showStep() {
    const { subject, level, step, box } = this.L;
    const st = subject.steps[step];
    this.L.stepSince = Date.now();
    this.bar({ step: `Step ${step + 1} of ${subject.steps.length} · ${LEVELS[level]}`, say: st.say,
      actions: [['Show again', () => this.showAgain(), 'ghost'], ['Done', () => this.check(), 'primary']] });
    if (level === 'trace') this.dots(st.shape, box.me);
    else this.animate(st.shape, box.ex);
    this.app.narrate(st.say);
  }
  showAgain() {
    const { subject, step, level, box } = this.L;
    if (level === 'memory') return this.memoryIntro(true);
    const lines = subject.steps[step].shape.map(pl => this.toPage(pl, level === 'copy' ? box.ex : box.me));
    // A brief highlight of the step's shape.
    this.editor.aiDraw = ctx => { ctx.save(); ctx.strokeStyle = 'rgba(36,72,184,.55)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      for (const l of lines) { ctx.beginPath(); ctx.moveTo(l[0], l[1]); for (let i = 2; i < l.length; i += 2) ctx.lineTo(l[i], l[i + 1]); ctx.stroke(); } ctx.restore(); };
    this.editor.markDirty('ai');
    clearTimeout(this.L.timer);
    this.L.timer = setTimeout(() => { this.editor.aiDraw = null; this.editor.markDirty('ai'); }, 1600);
  }

  memoryIntro(again = false) {
    const { subject, box } = this.L;
    const lines = subject.steps.flatMap(s => s.shape).map(pl => this.toPage(pl, box.ex));
    let left = 5;
    const show = () => {
      this.editor.aiDraw = ctx => { ctx.save(); ctx.strokeStyle = EXAMPLE; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const l of lines) { ctx.beginPath(); ctx.moveTo(l[0], l[1]); for (let i = 2; i < l.length; i += 2) ctx.lineTo(l[i], l[i + 1]); ctx.stroke(); } ctx.restore(); };
      this.editor.markDirty('ai');
    };
    show();
    this.bar({ step: `From memory · ${subject.name}`, say: `Look carefully… it hides in ${left} seconds.`, actions: [] });
    const tick = () => {
      if (!this.L) return;
      left--;
      if (left > 0) { this.bar({ step: `From memory · ${subject.name}`, say: `Look carefully… it hides in ${left} second${left === 1 ? '' : 's'}.`, actions: [] }); this.L.timer = setTimeout(tick, 1000); return; }
      this.editor.aiDraw = null; this.editor.markDirty('ai');
      if (!again) this.L.stepSince = Date.now();
      this.bar({ step: `From memory · ${subject.name}`, say: 'Now draw it yourself, as big as the one you saw.',
        actions: [['Peek again', () => this.memoryIntro(true), 'ghost'], ['Done', () => this.check(), 'primary']] });
    };
    this.L.timer = setTimeout(tick, 1000);
  }

  // ---------------------------------------------------------------- scoring

  // The learner's lines as evenly spaced points along every stroke (so long straight lines count fully),
  // plus the total length of ink drawn.
  learnerPoints(since) {
    const pts = []; let len = 0;
    for (const s of this.L.page.strokes) {
      if (s.ai || !(s.t > since) || s.tool === 'eraser') continue;
      const flat = [];
      for (let i = 0; i < s.pts.length; i += 3) flat.push(s.pts[i], s.pts[i + 1]);
      for (let i = 2; i < flat.length; i += 2) len += Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]);
      const even = flat.length >= 4 ? sample(flat, 4) : flat;
      for (const v of even) pts.push(v);
    }
    pts.inkLen = len;
    return pts;
  }
  // How well the learner's lines (L) follow the example (G): coverage of the example, and how much of
  // what they drew lies near it. With normalise, both are scaled to the same box first.
  score(G, Lp, tol, normalise, gLen = 0) {
    if (Lp.length < 4) return null;
    const inkLen = Lp.inkLen || 0, side = P => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i < P.length; i += 2) { a = Math.min(a, P[i]); c = Math.max(c, P[i]); b = Math.min(b, P[i + 1]); d = Math.max(d, P[i + 1]); } return Math.max(c - a, d - b) || 1; };
    // How much more ink was drawn than the example has (a scribble over everything is not a drawing).
    const ratio = !gLen ? 1 : normalise ? (inkLen / side(Lp)) / (gLen / side(G)) : inkLen / gLen;
    if (normalise) { G = norm(G); Lp = norm(Lp); }
    const near = (a, b, t) => { const t2 = t * t; for (let j = 0; j < b.length; j += 2) { const dx = a[0] - b[j], dy = a[1] - b[j + 1]; if (dx * dx + dy * dy <= t2) return true; } return false; };
    let cov = 0, prec = 0;
    for (let i = 0; i < G.length; i += 2) if (near([G[i], G[i + 1]], Lp, tol)) cov++;
    const stepL = Math.max(2, Math.floor(Lp.length / 400) * 2);
    let nL = 0;
    for (let i = 0; i < Lp.length; i += stepL) { nL++; if (near([Lp[i], Lp[i + 1]], G, tol * 1.6)) prec++; }
    cov /= G.length / 2; prec /= nL;
    const scribble = ratio > 2.5 ? 2.5 / ratio : 1; // far more ink than the example: scribbling over it
    if (!normalise && ratio > 1.8) prec *= 1.8 / ratio;
    if (normalise) {
      // From memory there is no position to match, so judge the shapes: a scribble that covers the
      // example by drawing far more ink than it has must not score well.
      if (ratio > 1.8) prec *= 1.8 / ratio;
      return { score: Math.round(100 * (0.45 * cov + 0.55 * prec) * scribble), cov, prec };
    }
    return { score: Math.round(100 * (0.6 * cov + 0.4 * prec) * scribble), cov, prec };
  }

  check() {
    const L = this.L;
    if (!L) return;
    const { subject, level, step, box } = L;
    const memory = level === 'memory';
    const shape = memory ? subject.steps.flatMap(s => s.shape) : subject.steps[step].shape;
    // Every other point of the example (kept as x,y pairs) is plenty for scoring.
    const G = shape.flatMap(pl => { const q = this.toPage(pl, box.me), out = []; for (let i = 0; i < q.length; i += 4) out.push(q[i], q[i + 1]); out.push(q[q.length - 2], q[q.length - 1]); return out; });
    const Lp = this.learnerPoints(memory ? L.stepSince || L.since : L.stepSince);
    const gLen = shape.reduce((a, pl) => { const q = this.toPage(pl, box.me); let t = 0; for (let i = 2; i < q.length; i += 2) t += Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]); return a + t; }, 0);
    const r = level === 'trace' ? this.score(G, Lp, 22, false, gLen) : level === 'copy' ? this.score(G, Lp, 30, false, gLen) : this.score(G, Lp, 0.06, true, gLen);
    if (!r) return toast(memory ? 'Draw it on the page first, then tap Done.' : 'Draw this step first, then tap Done.');
    const stars = memory ? (r.score >= 80 ? 3 : r.score >= 66 ? 2 : 1) : r.score >= 78 ? 3 : r.score >= 55 ? 2 : 1;
    const praise = stars === 3 ? ['Lovely!', 'Beautiful lines!', 'Spot on!', 'Great job!'][step % 4] : stars === 2 ? 'Good, nearly there.' : 'Good try!';
    const tip = stars === 3 ? '' : r.cov < r.prec
      ? (memory ? ' Try to include every part you saw.' : ' Try to draw the whole shape, all the way round.')
      : level === 'trace' ? ' Keep close to the dotted line.' : ' Look at the example: match its size and where it sits.';
    if (memory) { L.scores = [r.score]; return this.finish(praise + tip); }
    L.scores[step] = r.score;
    const last = step === subject.steps.length - 1;
    this.bar({ step: `Step ${step + 1} of ${subject.steps.length} · ${LEVELS[level]}`, say: praise + tip, stars,
      actions: [['Try again', () => this.retry(), stars === 1 ? 'primary' : 'ghost'], [last ? 'Finish' : 'Next step', () => this.next(), stars === 1 ? 'ghost' : 'primary']] });
  }
  retry() {
    const L = this.L;
    L.page.strokes = L.page.strokes.filter(s => s.ai || !(s.t > L.stepSince));
    this.editor.setPage(L.page); this.editor.changed();
    if (L.level === 'memory') return this.memoryIntro();
    L.step = Math.max(0, L.step); this.bar({ step: `Step ${L.step + 1} of ${L.subject.steps.length} · ${LEVELS[L.level]}`, say: L.subject.steps[L.step].say,
      actions: [['Show again', () => this.showAgain(), 'ghost'], ['Done', () => this.check(), 'primary']] });
    L.stepSince = Date.now();
  }
  next() {
    const L = this.L;
    if (L.step < L.subject.steps.length - 1) { L.step++; this.showStep(); }
    else this.finish();
  }

  finish(message) {
    const L = this.L;
    const avg = Math.round(L.scores.reduce((a, b) => a + (b || 0), 0) / Math.max(1, L.scores.length));
    const stars = avg >= 78 ? 3 : avg >= 55 ? 2 : 1;
    const result = avg >= 75 ? 'correct' : avg >= 50 ? 'partly' : 'wrong';
    learnlog.add({ kind: 'answer', result, kinds: ['drawing'], topic: `Drawing: ${L.subject.name}`, subject: 'Art', level: { trace: 1, copy: 3, memory: 5 }[L.level] });
    learnlog.add({ kind: 'drawing', drawing: L.subject.id, level: L.level, score: avg, notebookId: this.app.nb?.id, pageId: L.page.id });
    if (stars === 3) this.app.addStar?.();
    if (stars >= 2) this.app.celebrate?.();
    const up = NEXT_LEVEL[L.level];
    const done = `${message ? message + ' ' : ''}You finished the ${L.subject.name.toLowerCase()}!`;
    this.bar({ step: `${LEVELS[L.level]} · ${avg}%`, say: done, stars,
      actions: [
        ['Ask for feedback', () => this.feedback(), 'primary'],
        ...(up !== L.level ? [[`Next: ${LEVELS[up]}`, () => this.start(L.subject.ai ? L.subject : L.subject.id, up), 'ghost']] : [['Draw again', () => this.start(L.subject.ai ? L.subject : L.subject.id, L.level), 'ghost']]),
        ['Something else', () => { this.stop(); this.app.openDrawPicker(); }, 'ghost'],
        ['Close', () => this.stop(), 'ghost'],
      ] });
  }

  feedback() {
    const L = this.L;
    const strokes = L.page.strokes.filter(s => !s.ai && s.t > L.since);
    const info = { name: L.subject.name, level: LEVELS[L.level], score: Math.round(L.scores.reduce((a, b) => a + (b || 0), 0) / Math.max(1, L.scores.length)) };
    this.stop();
    this.app.askDrawingFeedback(strokes, info);
  }

  // ---------------------------------------------------------------- bar

  bar({ step, say, stars = 0, actions }) {
    $('#db-step').textContent = step;
    $('#db-say').textContent = say;
    $('#db-stars').textContent = stars ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '';
    $('#db-actions').replaceChildren(...actions.map(([label, fn, kind]) => h('button', { type: 'button', class: `btn ${kind || ''}`, onclick: fn }, label)),
      h('button', { type: 'button', class: 'icon round db-x', title: 'Stop drawing', 'aria-label': 'Stop drawing', onclick: () => this.stop(), html: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>' }));
  }
}

function norm(P) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < P.length; i += 2) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); }
  const s = Math.max(x1 - x0, y1 - y0) || 1, out = new Array(P.length);
  for (let i = 0; i < P.length; i += 2) { out[i] = (P[i] - x0) / s; out[i + 1] = (P[i + 1] - y0) / s; }
  return out;
}
