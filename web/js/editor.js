// The ink canvas: pen input with pressure, palm rejection, pan/zoom, eraser, lasso, undo/redo.
// Four stacked canvases: paper (page + template + cached ink), live (stroke being drawn),
// ai (the magic writer's pen), overlay (lasso and selection).
import {
  PAGE_W, PAGE_H, PAPER, DESK, TOOLS, SIZES, COLORS,
  makeStroke, drawStroke, drawStrokes, drawTemplate, hitStroke, pointInPoly, transformStroke, unionBounds, strokesImage,
} from './ink.js';
import { clamp } from './util.js';

const MAX_CACHE_SCALE = 2;
// Whether a canvas really got its memory: phones (iPhone Safari especially) silently give a blank canvas
// when a page has used up its picture memory. Draw one pixel and read it back.
function canvasWorks(ctx) {
  try {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, 1, 1);
    const ok = ctx.getImageData(0, 0, 1, 1).data[0] > 200;
    ctx.clearRect(0, 0, 1, 1); ctx.restore();
    return ok;
  } catch { return false; }
}

export class Editor {
  constructor(stage, hooks = {}) {
    this.stage = stage;
    this.hooks = hooks;
    this.cv = {}; this.ctx = {};
    for (const name of ['paper', 'live', 'ai', 'overlay']) {
      const c = document.createElement('canvas');
      c.className = 'layer layer-' + name;
      stage.append(c);
      this.cv[name] = c;
      // Plain canvases: an "opaque" paper layer shows black on some Android phones when the graphics chip
      // drops it, and "low-latency" (desynchronized) canvases misbehave on some Android graphics chips.
      this.ctx[name] = c.getContext('2d');
      // If the phone drops a layer's drawing (graphics memory), draw everything again when it comes back.
      c.addEventListener('contextlost', e => e.preventDefault());
      c.addEventListener('contextrestored', () => this.redrawAll());
    }
    this.cache = document.createElement('canvas');
    this.cctx = this.cache.getContext('2d');
    this.cache.addEventListener('contextlost', e => { e.preventDefault(); this.cacheBroken = true; this.markDirty('paper'); });
    this.cache.addEventListener('contextrestored', () => { this.cacheBroken = false; this.redrawAll(); });
    // Coming back to the app (phones may drop canvas memory while it is in the background): redraw.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.redrawAll(); });
    this.cacheScale = 0;
    // Phones draw the page straight from its strokes every time instead of keeping a page-sized image:
    // that image is what some phones' graphics chips silently drop (writing then vanishes after lifting
    // the finger). A phone's page is small enough for this to stay smooth.
    this.direct = Math.min(screen.width, screen.height) < 600;
    this.view = { z: 0.5, tx: 0, ty: 0 };
    this.W = 0; this.H = 0; this.dpr = 1;
    this.tool = 'pen'; this.color = COLORS[0]; this.size = SIZES[0];
    this.page = null;
    this.pointers = new Map(); this.gStart = null;
    this.action = null; this.penSeen = false; this.fingerMode = 'auto';
    this.sel = null; this.lasso = null; this.eraserPos = null;
    this.aiDraw = null; this.userScrolledAt = 0;
    this.dirty = new Set(); this.raf = 0;

    const target = this.cv.overlay;
    target.addEventListener('pointerdown', e => this.onDown(e));
    target.addEventListener('pointermove', e => this.onMove(e));
    target.addEventListener('pointerup', e => this.onUp(e));
    target.addEventListener('pointercancel', e => this.onUp(e));
    target.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    // Stop iOS from turning long presses and double taps into text selection or zoom.
    for (const ev of ['touchstart', 'touchmove', 'gesturestart', 'contextmenu']) stage.addEventListener(ev, e => e.preventDefault(), { passive: false });
    new ResizeObserver(() => this.resize()).observe(stage);
  }

  // ---------------------------------------------------------------- view

  resize() {
    const r = this.stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const firstFit = !this.W;
    const oldZFit = this.fitZ();
    this.W = r.width; this.H = r.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    for (const c of Object.values(this.cv)) { c.width = Math.round(this.W * this.dpr); c.height = Math.round(this.H * this.dpr); }
    if (firstFit || Math.abs(this.view.z - oldZFit) < 1e-3) this.fit(!firstFit);
    this.clampView();
    this.ensureCache();
    this.markDirty('paper', 'live', 'ai', 'overlay');
  }
  fitZ() { return this.W ? Math.min((this.W - 24) / PAGE_W, 0.72) : 0.5; }
  fit(keepTop = false) {
    const pageTop = keepTop ? (12 - this.view.ty) / this.view.z : 0;
    this.view.z = this.fitZ();
    this.view.ty = 12 - pageTop * this.view.z;
    this.clampView();
  }
  clampView() {
    const v = this.view, pw = PAGE_W * v.z, ph = PAGE_H * v.z;
    v.tx = pw + 24 <= this.W ? (this.W - pw) / 2 : clamp(v.tx, this.W - pw - 12, 12);
    v.ty = ph + 24 <= this.H ? (this.W < 600 ? 12 : Math.max(12, (this.H - ph) / 2 - 30)) : clamp(v.ty, this.H - ph - 96, 12);
  }
  toPage(e) {
    const r = this.stage.getBoundingClientRect();
    return [(e.clientX - r.left - this.view.tx) / this.view.z, (e.clientY - r.top - this.view.ty) / this.view.z];
  }
  pageToClient(x, y) {
    const r = this.stage.getBoundingClientRect();
    return [r.left + x * this.view.z + this.view.tx, r.top + y * this.view.z + this.view.ty];
  }
  applyView(ctx) {
    const d = this.dpr, v = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(d * v.z, 0, 0, d * v.z, d * v.tx, d * v.ty);
  }
  viewChanged() {
    this.markDirty('paper', 'live', 'ai', 'overlay');
    this.hooks.onView?.();
  }
  // Gently scrolls so page coordinate y stays in view (used while the AI writes).
  follow(y) {
    if (this.pointers.size || Date.now() - this.userScrolledAt < 2500) return;
    const sy = y * this.view.z + this.view.ty;
    const lo = this.H * 0.15, hi = this.H * 0.7;
    if (sy > hi || sy < lo) {
      const target = this.view.ty + ((sy > hi ? hi : lo) - sy);
      this.view.ty += (target - this.view.ty) * 0.12;
      this.clampView();
      this.viewChanged();
    }
  }
  scrollToY(y) {
    this.view.ty = this.H * 0.25 - y * this.view.z;
    this.clampView(); this.viewChanged();
  }

  // ---------------------------------------------------------------- rendering

  markDirty(...layers) {
    for (const l of layers) this.dirty.add(l);
    if (!this.raf) this.raf = requestAnimationFrame(() => this.flush());
  }
  flush() {
    this.raf = 0;
    const d = this.dirty; this.dirty = new Set();
    if (!this.page) return;
    if (d.has('paper')) this.renderPaper();
    if (d.has('live')) this.renderLive();
    if (d.has('ai')) { this.applyView(this.ctx.ai); this.aiDraw?.(this.ctx.ai); }
    if (d.has('overlay')) this.renderOverlay();
  }
  redrawAll() {
    if (!this.page) return;
    this.cacheScale = 0;   // forces the page image to be rebuilt (and checked)
    this.rebuildCache();
    this.markDirty('paper', 'live', 'ai', 'overlay');
  }
  ensureCache() {
    const cs = Math.min(this.view.z * this.dpr, MAX_CACHE_SCALE);
    if (Math.abs(cs - this.cacheScale) > 0.01) this.rebuildCache();
  }
  rebuildCache() {
    if (!this.page) return;
    const cs = Math.min(this.view.z * this.dpr, MAX_CACHE_SCALE);
    if (this.direct) {   // phones: no page image at all (see constructor)
      this.cacheBroken = true; this.cacheScale = cs;
      if (this.cache.width > 1) this.cache.width = this.cache.height = 1;
      this.markDirty('paper', 'overlay');
      return;
    }
    const w = Math.round(PAGE_W * cs), h = Math.round(PAGE_H * cs);
    if (this.cache.width !== w || this.cache.height !== h) { this.cache.width = w; this.cache.height = h; }
    this.cacheBroken = this.direct || !canvasWorks(this.cctx);
    this.cacheScale = cs;
    const c = this.cctx;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h);
    c.setTransform(cs, 0, 0, cs, 0, 0);
    const ids = this.sel?.ids;
    drawStrokes(c, ids ? this.page.strokes.filter(s => !ids.has(s.id)) : this.page.strokes, null, this.minW());
    this.markDirty('paper', 'overlay');
  }
  addToCache(s) {
    if (this.cacheBroken) {
      // No page image (phones): add the new line straight onto the visible page instead of redrawing every
      // line (a detailed diagram has hundreds, written one after another). A full redraw happens on scroll/zoom.
      if (TOOLS[s.tool]?.under || this.dirty.has('paper')) { this.markDirty('paper'); return; }
      const c = this.ctx.paper, v = this.view, d = this.dpr;
      c.setTransform(d * v.z, 0, 0, d * v.z, d * v.tx, d * v.ty);   // position only: the page is not cleared
      drawStroke(c, s, s.pts, this.minW());
      return;
    }
    const c = this.cctx;
    if (TOOLS[s.tool]?.under) c.globalCompositeOperation = 'destination-over';
    drawStroke(c, s, s.pts, this.minW());
    c.globalCompositeOperation = 'source-over';
    this.markDirty('paper');
  }
  renderPaper() {
    const c = this.ctx.paper, v = this.view, d = this.dpr;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.fillStyle = DESK; c.fillRect(0, 0, this.W, this.H);
    c.setTransform(d * v.z, 0, 0, d * v.z, d * v.tx, d * v.ty);
    c.save();
    c.shadowColor = 'rgba(60,50,30,0.16)'; c.shadowBlur = 14 * d; c.shadowOffsetY = 2 * d;
    c.fillStyle = PAPER; c.fillRect(0, 0, PAGE_W, PAGE_H);
    c.restore();
    drawTemplate(c, this.page.template, -v.ty / v.z, (this.H - v.ty) / v.z);
    if (this.cacheBroken) drawStrokes(c, this.page.strokes, [-v.tx / v.z, -v.ty / v.z, (this.W - v.tx) / v.z, (this.H - v.ty) / v.z], this.minW());   // no page image: draw directly
    else c.drawImage(this.cache, 0, 0, PAGE_W, PAGE_H);
  }
  renderLive() {
    const c = this.ctx.live;
    this.applyView(c);
    const a = this.action;
    if (a?.kind === 'ink') drawStroke(c, a.stroke, a.pred.length ? a.stroke.pts.concat(a.pred) : a.stroke.pts, this.minW());
  }
  renderOverlay() {
    const c = this.ctx.overlay, z = this.view.z;
    this.applyView(c);
    if (this.lasso) {
      c.save(); c.setLineDash([8 / z, 7 / z]); c.lineWidth = 1.6 / z; c.strokeStyle = '#55524c';
      c.beginPath(); c.moveTo(this.lasso[0], this.lasso[1]);
      for (let i = 2; i < this.lasso.length; i += 2) c.lineTo(this.lasso[i], this.lasso[i + 1]);
      c.stroke(); c.restore();
    }
    if (this.sel) {
      const s = this.sel, [bx, by] = s.box;
      c.save();
      c.translate(bx + s.dx, by + s.dy); c.scale(s.s, s.s); c.translate(-bx, -by);
      drawStrokes(c, s.strokes);
      c.restore();
      const [x0, y0, x1, y1] = this.selBox();
      c.save(); c.setLineDash([7 / z, 6 / z]); c.lineWidth = 1.5 / z; c.strokeStyle = '#3f6bd8';
      c.strokeRect(x0 - 6, y0 - 6, x1 - x0 + 12, y1 - y0 + 12);
      c.setLineDash([]); c.fillStyle = '#fff'; c.lineWidth = 2 / z;
      c.beginPath(); c.arc(x1 + 6, y1 + 6, 11 / z, 0, Math.PI * 2); c.fill(); c.stroke();
      c.restore();
    }
    if (this.eraserPos) {
      c.save(); c.strokeStyle = 'rgba(0,0,0,0.45)'; c.lineWidth = 1.5 / z;
      c.beginPath(); c.arc(this.eraserPos[0], this.eraserPos[1], this.eraserR(), 0, Math.PI * 2); c.stroke(); c.restore();
    }
  }

  // ---------------------------------------------------------------- page & history

  setPage(page) {
    this.clearSelection();
    this.action = null; this.lasso = null;
    this.page = page;
    this.view.ty = 12; this.clampView();
    this.rebuildCache();
    this.markDirty('paper', 'live', 'ai', 'overlay');
  }
  changed() { this.hooks.onChange?.(this.page); }
  pushHistory(page = this.page) {
    (page._undo ||= []).push(page.strokes.slice());
    if (page._undo.length > 80) page._undo.shift();
    page._redo = [];
  }
  undo() {
    this.clearSelection();
    const p = this.page;
    if (!p?._undo?.length) return;
    (p._redo ||= []).push(p.strokes);
    p.strokes = p._undo.pop();
    this.rebuildCache(); this.changed();
  }
  redo() {
    this.clearSelection();
    const p = this.page;
    if (!p?._redo?.length) return;
    p._undo.push(p.strokes);
    p.strokes = p._redo.pop();
    this.rebuildCache(); this.changed();
  }
  appendStroke(s) {
    this.page.strokes.push(s);
    this.addToCache(s);
    this.changed();
  }
  setTemplate(t) { this.page.template = t; this.markDirty('paper'); this.changed(); }
  contentBottom() {
    let y = 0;
    for (const s of this.page.strokes) y = Math.max(y, s.b[3]);
    return y;
  }

  // ---------------------------------------------------------------- input

  onDown(e) {
    if (!this.page) return;
    if (e.pointerType === 'pen' && !this.penSeen) { this.penSeen = true; this.hooks.onPen?.(); }
    const touch = e.pointerType === 'touch';
    try { this.cv.overlay.setPointerCapture(e.pointerId); } catch {}
    const fingersScroll = this.fingerMode === 'scroll' || (this.fingerMode === 'auto' && this.penSeen);
    if (touch && (fingersScroll || this.pointers.size)) return this.gestureDown(e);
    if (touch && this.action) {
      if (this.action.pointerType === 'touch') {
        // A second finger while finger-drawing means pan/zoom. A line already being written is kept (a hand
        // holding the phone often touches the screen edge); only a just-started touch is dropped.
        const a = this.action;
        if (a.kind === 'ink' && a.stroke.pts.length >= 3 * 6) this.onUp({ pointerId: a.pointerId }); else this.cancelAction();
        this.gestureDown({ pointerId: a.pointerId, clientX: a.client[0], clientY: a.client[1] });
        return this.gestureDown(e);
      }
      return; // finger while the pencil draws: palm, ignore
    }
    if (this.action) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return this.gestureDown(e);
    this.startAction(e);
  }

  pressure(e) {
    if (e.pointerType !== 'pen') return 0.5;
    const p = e.pressure > 0 ? e.pressure : (this.lastP || 0.5);
    this.lastP = p;
    return clamp(Math.pow(p, 0.8), 0.05, 1);
  }
  // Ink is never thinner than about 1.7 screen pixels, however far the page is zoomed out (phones).
  minW() { return 1.7 / Math.max(0.05, this.view.z); }
  eraserR() { return Math.max(9, 13 / this.view.z); }

  startAction(e) {
    const [x, y] = this.toPage(e);
    const base = { pointerId: e.pointerId, pointerType: e.pointerType, client: [e.clientX, e.clientY] };
    if (TOOLS[this.tool]) {
      if (this.sel) this.clearSelection();
      this.action = { ...base, kind: 'ink', pred: [], stroke: { tool: this.tool, color: this.color, size: this.size, pts: [x, y, this.pressure(e)] } };
      this.markDirty('live');
      this.hooks.onInkStart?.();
    } else if (this.tool === 'eraser') {
      this.clearSelection();
      this.action = { ...base, kind: 'erase', before: this.page.strokes.slice(), erased: false };
      this.eraseAt(x, y);
    } else if (this.tool === 'lasso') {
      if (this.sel) {
        const [x0, y0, x1, y1] = this.selBox();
        const hr = 26 / this.view.z;
        if (Math.hypot(x - x1 - 6, y - y1 - 6) < hr) {
          this.action = { ...base, kind: 'scale' }; this.hooks.onSelection?.(null); return;
        }
        if (x > x0 - 10 && x < x1 + 10 && y > y0 - 10 && y < y1 + 10) {
          this.action = { ...base, kind: 'move', sx: x, sy: y, dx0: this.sel.dx, dy0: this.sel.dy }; this.hooks.onSelection?.(null); return;
        }
        this.clearSelection();
      }
      this.lasso = [x, y];
      this.action = { ...base, kind: 'lasso' };
    }
  }

  onMove(e) {
    if (this.pointers.has(e.pointerId)) return this.gestureMove(e);
    const a = this.action;
    if (!a || a.pointerId !== e.pointerId) return;
    a.client = [e.clientX, e.clientY];
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
    for (const ev of evs.length ? evs : [e]) {
      const [x, y] = this.toPage(ev);
      if (a.kind === 'ink') {
        const P = a.stroke.pts, n = P.length;
        if ((P[n - 3] - x) ** 2 + (P[n - 2] - y) ** 2 < 0.8) continue;
        P.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10, this.pressure(ev));
      } else if (a.kind === 'erase') this.eraseAt(x, y);
      else if (a.kind === 'lasso') {
        const L = this.lasso;
        if ((L[L.length - 2] - x) ** 2 + (L[L.length - 1] - y) ** 2 > 9) L.push(x, y);
      } else if (a.kind === 'move') { this.sel.dx = a.dx0 + x - a.sx; this.sel.dy = a.dy0 + y - a.sy; }
      else if (a.kind === 'scale') {
        const s = this.sel, [bx, by, bx1, by1] = s.box;
        const ox = bx + s.dx, oy = by + s.dy;
        s.s = clamp(((x - ox) / Math.max(1, bx1 - bx) + (y - oy) / Math.max(1, by1 - by)) / 2, 0.15, 6);
      }
    }
    if (a.kind === 'ink') {
      a.pred = [];
      const pe = e.getPredictedEvents ? e.getPredictedEvents() : [];
      for (const ev of pe.slice(0, 2)) { const [x, y] = this.toPage(ev); a.pred.push(x, y, this.pressure(ev)); }
      this.markDirty('live');
    } else this.markDirty('overlay');
  }

  onUp(e) {
    if (this.pointers.has(e.pointerId)) return this.gestureUp(e);
    const a = this.action;
    if (!a || a.pointerId !== e.pointerId) return;
    this.action = null;
    if (a.kind === 'ink') {
      const st = a.stroke;
      const s = makeStroke(st.tool, st.color, st.size, st.pts, { t: Date.now() });
      this.pushHistory();
      this.page.strokes.push(s);
      this.addToCache(s);
      this.markDirty('live');
      this.changed();
      this.hooks.onInk?.(s);
    } else if (a.kind === 'erase') {
      this.eraserPos = null;
      if (a.erased) {
        (this.page._undo ||= []).push(a.before); this.page._redo = [];
        this.changed();
      }
      this.markDirty('overlay');
    } else if (a.kind === 'lasso') {
      this.finishLasso();
    } else {
      this.hooks.onSelection?.(this.selClientBox());
      this.markDirty('overlay');
    }
  }

  cancelAction() {
    this.action = null; this.lasso = null; this.eraserPos = null;
    this.markDirty('live', 'overlay');
  }

  eraseAt(x, y) {
    this.eraserPos = [x, y];
    const r = this.eraserR();
    const keep = this.page.strokes.filter(s => !hitStroke(s, x, y, r));
    if (keep.length !== this.page.strokes.length) {
      this.page.strokes = keep;
      this.action.erased = true;
      this.rebuildCache();
    }
    this.markDirty('overlay');
  }

  // ---------------------------------------------------------------- pan & zoom

  local(e) {
    const r = this.stage.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  gestureDown(e) {
    this.pointers.set(e.pointerId, this.local(e));
    this.gStart = { view: { ...this.view }, pts: new Map(this.pointers) };
    this.hooks.onSelection?.(null);
  }
  gestureMove(e) {
    this.pointers.set(e.pointerId, this.local(e));
    const s = this.gStart; if (!s) return;
    const ids = [...s.pts.keys()].filter(id => this.pointers.has(id));
    const v = this.view;
    if (ids.length === 1) {
      const [a0, a1] = [s.pts.get(ids[0]), this.pointers.get(ids[0])];
      v.tx = s.view.tx + a1[0] - a0[0]; v.ty = s.view.ty + a1[1] - a0[1];
    } else if (ids.length >= 2) {
      const [p0, q0] = [s.pts.get(ids[0]), s.pts.get(ids[1])], [p1, q1] = [this.pointers.get(ids[0]), this.pointers.get(ids[1])];
      const c0 = [(p0[0] + q0[0]) / 2, (p0[1] + q0[1]) / 2], c1 = [(p1[0] + q1[0]) / 2, (p1[1] + q1[1]) / 2];
      const d0 = Math.hypot(p0[0] - q0[0], p0[1] - q0[1]) || 1, d1 = Math.hypot(p1[0] - q1[0], p1[1] - q1[1]);
      const fz = this.fitZ();
      v.z = clamp(s.view.z * d1 / d0, fz * 0.7, fz * 4);
      const px = (c0[0] - s.view.tx) / s.view.z, py = (c0[1] - s.view.ty) / s.view.z;
      v.tx = c1[0] - px * v.z; v.ty = c1[1] - py * v.z;
    }
    this.clampView();
    this.userScrolledAt = Date.now();
    this.viewChanged();
  }
  gestureUp(e) {
    this.pointers.delete(e.pointerId);
    this.gStart = { view: { ...this.view }, pts: new Map(this.pointers) };
    if (!this.pointers.size) {
      this.gStart = null;
      this.ensureCache();
      if (this.sel) this.hooks.onSelection?.(this.selClientBox());
    }
  }
  onWheel(e) {
    e.preventDefault();
    const v = this.view;
    if (e.ctrlKey) {
      const [cx, cy] = this.local(e), fz = this.fitZ();
      const z = clamp(v.z * Math.exp(-e.deltaY * 0.01), fz * 0.7, fz * 4);
      v.tx = cx - (cx - v.tx) * z / v.z; v.ty = cy - (cy - v.ty) * z / v.z; v.z = z;
      clearTimeout(this.wheelT); this.wheelT = setTimeout(() => this.ensureCache(), 150);
    } else { v.tx -= e.deltaX; v.ty -= e.deltaY; }
    this.clampView();
    this.userScrolledAt = Date.now();
    this.viewChanged();
    if (this.sel) this.hooks.onSelection?.(this.selClientBox());
  }

  // ---------------------------------------------------------------- selection

  finishLasso() {
    const poly = this.lasso;
    this.lasso = null;
    this.markDirty('overlay');
    if (!poly || poly.length < 8) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < poly.length; i += 2) { x0 = Math.min(x0, poly[i]); x1 = Math.max(x1, poly[i]); y0 = Math.min(y0, poly[i + 1]); y1 = Math.max(y1, poly[i + 1]); }
    const picked = this.page.strokes.filter(s => {
      if (s.b[2] < x0 || s.b[0] > x1 || s.b[3] < y0 || s.b[1] > y1) return false;
      const P = s.pts, n = P.length / 3, step = Math.max(1, Math.floor(n / 24));
      let inside = 0, total = 0;
      for (let i = 0; i < n; i += step) { total++; if (pointInPoly(P[i * 3], P[i * 3 + 1], poly)) inside++; }
      return inside / total >= 0.5;
    });
    if (!picked.length) return;
    this.select(picked);
  }
  select(strokes) {
    this.sel = { strokes, ids: new Set(strokes.map(s => s.id)), box: unionBounds(strokes), dx: 0, dy: 0, s: 1 };
    this.rebuildCache();
    this.hooks.onSelection?.(this.selClientBox());
  }
  selBox() {
    const s = this.sel, [bx, by, bx1, by1] = s.box;
    return [bx + s.dx, by + s.dy, bx + s.dx + (bx1 - bx) * s.s, by + s.dy + (by1 - by) * s.s];
  }
  selClientBox() {
    if (!this.sel) return null;
    const [x0, y0, x1, y1] = this.selBox();
    const [a, b] = this.pageToClient(x0, y0), [c, d] = this.pageToClient(x1, y1);
    return { left: a, top: b, right: c, bottom: d };
  }
  selTransformed(extra) {
    const s = this.sel, [bx, by] = s.box;
    return s.strokes.map(st => transformStroke(st, bx, by, s.s, s.dx, s.dy, extra));
  }
  replaceSel(newStrokes) {
    const map = new Map(this.sel.strokes.map((s, i) => [s.id, newStrokes[i]]));
    this.page.strokes = this.page.strokes.map(s => map.get(s.id) || s);
  }
  clearSelection() {
    if (!this.sel) return;
    const s = this.sel;
    if (s.dx || s.dy || s.s !== 1) { this.pushHistory(); this.replaceSel(this.selTransformed()); this.changed(); }
    this.sel = null;
    this.rebuildCache();
    this.hooks.onSelection?.(null);
  }
  deleteSelection() {
    if (!this.sel) return;
    this.pushHistory();
    const ids = this.sel.ids;
    this.page.strokes = this.page.strokes.filter(s => !ids.has(s.id));
    this.sel = null;
    this.rebuildCache(); this.changed();
    this.hooks.onSelection?.(null);
  }
  recolorSelection(color) {
    if (!this.sel) return;
    this.pushHistory();
    const fresh = this.selTransformed({ color });
    for (const s of fresh) s.color = color;
    this.replaceSel(fresh);
    this.sel = null;
    this.select(fresh);
    this.changed();
  }
  // PNG of the selected ink, for vision models.
  selectionImage() {
    return this.sel ? strokesImage(this.selTransformed(), this.page.template) : null;
  }
}
