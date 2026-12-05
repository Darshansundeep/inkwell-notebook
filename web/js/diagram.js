// Lays out AI diagram specs (flowchart, mindmap, timeline, table) and turns them into
// hand-drawn pen strokes: shapes first, then connectors, then labels.
import { rand } from './util.js';
import { parsePath, hatchPolygon } from './svgpath.js';
import { bestPart } from './realdiagram.js';
import { expandKit, KIT } from './kit.js';
import { sceneSketch } from './scenes.js';

const XH = 19; // x-height of diagram labels, page units

// ---------------------------------------------------------------- rough primitives

export function roughLine(x1, y1, x2, y2, bow = 1) {
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
  const o0 = rand(-1, 2.5), o1 = rand(-1, 3.5);
  const b = rand(-1, 1) * Math.min(len * 0.025, 5) * bow;
  const n = Math.max(3, Math.ceil(len / 14));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, along = -o0 + t * (len + o0 + o1), off = b * Math.sin(Math.PI * t) + rand(-0.35, 0.35);
    pts.push(x1 + ux * along + nx * off, y1 + uy * along + ny * off);
  }
  return pts;
}

export function roughPoly(points, closed = false, bow = 0.6) {
  const out = [];
  const pts = closed ? [...points, points[0]] : points;
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = roughLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], bow);
    if (i) seg.splice(0, 2);
    out.push(...seg);
  }
  return out;
}

export function roughRect(x, y, w, h) {
  const j = () => rand(-2, 2);
  const c = [[x + j(), y + j()], [x + w + j(), y + j()], [x + w + j(), y + h + j()], [x + j(), y + h + j()]];
  const pts = roughPoly(c, true);
  const ov = Math.min(22, w * 0.15); // pen runs a little past the start, like a real hand
  pts.push(c[0][0] + ov, c[0][1] + rand(0.5, 2.5));
  return pts;
}

export function roughEllipse(cx, cy, rx, ry) {
  const n = Math.max(28, Math.ceil((rx + ry) / 6));
  const a0 = rand(0, Math.PI * 2), extra = rand(0.2, 0.45), wob = rand(-0.04, 0.04);
  const total = Math.round(n * (1 + extra / (Math.PI * 2)));
  const pts = [];
  for (let i = 0; i <= total; i++) {
    const t = a0 + (i / n) * Math.PI * 2, k = 1 + wob * Math.sin(t * 2 + 1) + (i / n) * 0.035;
    pts.push(cx + Math.cos(t) * rx * k, cy + Math.sin(t) * ry * k);
  }
  return pts;
}

function arrowHead(x1, y1, x2, y2, size = 17) {
  const a = Math.atan2(y2 - y1, x2 - x1), s = size * rand(0.9, 1.1), w = 0.42;
  return [x2 - s * Math.cos(a - w), y2 - s * Math.sin(a - w), x2, y2, x2 - s * Math.cos(a + w), y2 - s * Math.sin(a + w)];
}

// ---------------------------------------------------------------- text helpers

function measure(hand, text, maxW, xh) {
  const lines = hand.wrap(text, maxW, hand.scale(xh));
  return { lines, w: Math.max(0, ...lines.map(l => l.w)), h: xh * 1.85 + Math.max(0, lines.length - 1) * xh * 2 + xh * 0.7 };
}

// align: 'left' (x = left edge), 'right' (x = right edge), 'center' (x = middle)
function textOps(hand, text, x, top, maxW, xh, align = 'center', phase = 3) {
  const sc = hand.scale(xh);
  const m = measure(hand, text, maxW, xh);
  const ops = [];
  m.lines.forEach((l, i) => {
    const bx = align === 'center' ? x - l.w / 2 : align === 'right' ? x - l.w : x;
    for (const pts of hand.line(l.text, bx, top + xh * 1.85 + i * xh * 2, sc, { jitter: 0.6 })) ops.push({ pts, phase, text: true });
  });
  return { ops, ...m };
}

const str = v => (v == null ? '' : typeof v === 'string' ? v : String(v.label ?? v.text ?? v.name ?? v));

// ---------------------------------------------------------------- flowchart

function flowchart(hand, d, availW) {
  const kitName = v => { const k = String(v || '').toLowerCase().replace(/[\s-]+/g, '_'); return KIT[k] ? k : null; };
  const nodes = (d.nodes || d.steps || d.stages || []).slice(0, 12).map((n, i) => typeof n === 'string' ? { id: String(i), label: str(n) } : { id: String(n.id ?? i), label: str(n.label ?? n.text ?? n.name ?? n.id), icon: kitName(n.icon ?? n.kit ?? n.picture) });
  if (!nodes.length) return null;
  const byId = new Map(nodes.map(n => [n.id, n]));
  const edges = (d.edges || d.links || [])
    .map(e => ({ from: String(e.from ?? e.source), to: String(e.to ?? e.target), label: e.label ? str(e.label) : '' }))
    .filter(e => byId.has(e.from) && byId.has(e.to) && e.from !== e.to);
  // A cycle is drawn as a ring; steps with no links given are joined in order (and round, for a cycle).
  const ring = /cycle|ring|circle/i.test(`${d.kind || ''} ${d.layout || ''}`) && nodes.length >= 3;
  if (!edges.length && nodes.length > 1) nodes.forEach((n, i) => { if (i < nodes.length - 1 || ring) edges.push({ from: n.id, to: nodes[(i + 1) % nodes.length].id, label: '' }); });
  const ICON = 64;
  for (const n of nodes) { const m = measure(hand, n.label, 230, XH); n.m = m; n.w = Math.max(n.icon ? 136 : 124, m.w + 46); n.h = m.h + 30 + (n.icon ? ICON + 8 : 0); }

  // Mark back edges (cycles), then rank nodes by longest path.
  const out = new Map(nodes.map(n => [n.id, []]));
  edges.forEach(e => out.get(e.from).push(e));
  const state = new Map();
  const dfs = id => {
    state.set(id, 1);
    for (const e of out.get(id)) { const s = state.get(e.to); if (s === 1) e.back = true; else if (!s) dfs(e.to); }
    state.set(id, 2);
  };
  nodes.forEach(n => { if (!state.get(n.id)) dfs(n.id); });
  const rank = new Map(nodes.map(n => [n.id, 0]));
  for (let it = 0; it < nodes.length; it++) {
    let changed = false;
    for (const e of edges) if (!e.back && rank.get(e.from) + 1 > rank.get(e.to)) { rank.set(e.to, rank.get(e.from) + 1); changed = true; }
    if (!changed) break;
  }
  const layers = [];
  nodes.forEach(n => (layers[rank.get(n.id)] ||= []).push(n));
  for (let l = 1; l < layers.length; l++) {
    const prev = layers[l - 1] || [];
    const bary = n => {
      const ps = edges.filter(e => e.to === n.id && !e.back).map(e => prev.findIndex(p => p.id === e.from)).filter(i => i >= 0);
      return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 1e3;
    };
    (layers[l] || []).sort((a, b) => bary(a) - bary(b));
  }
  const L = layers.filter(Boolean);

  // Leave room between layers for edge labels.
  const labelW = Math.max(0, ...edges.filter(e => e.label).map(e => hand.measure(hand.normalize(e.label), hand.scale(XH * 0.78))));
  const gapLR = Math.max(96, Math.min(240, labelW + 44));
  const place = dir => {
    if (dir === 'TB') {
      let y = 0;
      for (const layer of L) {
        const lw = layer.reduce((s, n) => s + n.w, 0) + 46 * (layer.length - 1);
        const lh = Math.max(...layer.map(n => n.h));
        let x = -lw / 2;
        for (const n of layer) { n.x = x; n.y = y + (lh - n.h) / 2; x += n.w + 46; }
        y += lh + 76;
      }
    } else {
      let x = 0;
      for (const layer of L) {
        const lw = Math.max(...layer.map(n => n.w));
        const lh = layer.reduce((s, n) => s + n.h, 0) + 40 * (layer.length - 1);
        let y = -lh / 2;
        for (const n of layer) { n.x = x + (lw - n.w) / 2; n.y = y; y += n.h + 40; }
        x += lw + gapLR;
      }
    }
    return Math.max(...nodes.map(n => n.x + n.w)) - Math.min(...nodes.map(n => n.x));
  };
  const ops0 = [];
  // Steps run left to right when they all fit in one row (saves height, so text and picture are seen
  // together); otherwise top to bottom. Never wrapped into several rows. A "made of" stack stays vertical.
  let dir = /^(line|plain|none)$/i.test(String(d.connector || '')) && String(d.direction || '').toUpperCase() !== 'LR' ? 'TB' : 'LR';
  if (dir === 'LR' && place('LR') > availW) dir = 'TB';
  place(dir);

  if (ring) {
    for (const e of edges) e.back = false;
    const N = nodes.length, maxW = Math.max(...nodes.map(n => n.w)), maxH = Math.max(...nodes.map(n => n.h));
    const RX = Math.max(170, (maxW + 50) * N / (2 * Math.PI) + maxW * 0.25), RY = Math.max(120, RX * 0.62 + maxH * 0.25);
    nodes.forEach((n, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / N; n.x = RX * Math.cos(a) - n.w / 2; n.y = RY * Math.sin(a) - n.h / 2; });
    if (d.center || d.title) { const t = str(d.center || d.title); ops0.push(...textOps(hand, t, 0, -measure(hand, t, 200, XH * 1.1).h / 2, 200, XH * 1.1, 'center', 3).ops); }
  }
  const ops = ops0;
  for (const n of nodes) {
    ops.push({ pts: roughRect(n.x, n.y, n.w, n.h), phase: 1 });
    if (n.icon) for (const sh of expandKit({ kit: n.icon, x: n.x + n.w / 2, y: n.y + 12 + ICON / 2, s: ICON }) || [])
      for (const sub of parsePath(sh.d, 1.6)) ops.push({ pts: sub.pts, phase: 1 });
    collecting?.push({ text: n.label, x: n.x + n.w / 2, y: n.y + n.h / 2 });
  }
  const clip = (n, tx, ty, gap = 9) => {
    const cx = n.x + n.w / 2, cy = n.y + n.h / 2, dx = tx - cx, dy = ty - cy;
    const s = Math.min(dx ? (n.w / 2 + gap) / Math.abs(dx) : Infinity, dy ? (n.h / 2 + gap) / Math.abs(dy) : Infinity);
    return [cx + dx * s, cy + dy * s];
  };
  const maxX = Math.max(...nodes.map(n => n.x + n.w)), maxY = Math.max(...nodes.map(n => n.y + n.h));
  let backIdx = 0;
  for (const e of edges) {
    const a = byId.get(e.from), b = byId.get(e.to);
    let path, mid;
    if (e.back) {
      // Route loops around the outside of the diagram.
      const k = 34 + backIdx++ * 18;
      if (dir === 'TB') {
        const x = maxX + k, ay = a.y + a.h / 2, by = b.y + b.h / 2;
        path = [[a.x + a.w + 8, ay], [x, ay], [x, by], [b.x + b.w + 8, by]];
        mid = [x + 8, (ay + by) / 2];
      } else {
        const y = maxY + k, ax = a.x + a.w / 2, bx = b.x + b.w / 2;
        path = [[ax, a.y + a.h + 8], [ax, y], [bx, y], [bx, b.y + b.h + 8]];
        mid = [(ax + bx) / 2, y + 4];
      }
    } else {
      const p1 = clip(a, b.x + b.w / 2, b.y + b.h / 2), p2 = clip(b, a.x + a.w / 2, a.y + a.h / 2);
      path = [p1, p2];
      mid = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
    }
    const [p, q] = path.slice(-2);
    ops.push({ pts: roughPoly(path, false, 1.2), phase: 2 });
    if (!/^(line|plain|none)$/i.test(String(d.connector || ''))) ops.push({ pts: arrowHead(p[0], p[1], q[0], q[1]), phase: 2 });   // "connector":"line" = parts joined, no direction
    if (e.label) {
      const vertical = Math.abs(q[0] - p[0]) < Math.abs(q[1] - p[1]);
      ops.push(...textOps(hand, e.label, mid[0] + (vertical ? 12 : 0), mid[1] - (vertical ? 18 : 44), 230, XH * 0.78, vertical ? 'left' : 'center', 4).ops);
    }
  }
  for (const n of nodes) { const top = n.icon ? n.y + ICON + 14 : n.y; ops.push(...textOps(hand, n.label, n.x + n.w / 2, top + (n.y + n.h - top - n.m.h) / 2, 230, XH, 'center', 3).ops); }
  return ops;
}

// ---------------------------------------------------------------- mind map

function mindmap(hand, d) {
  const center = str(d.center ?? d.root ?? d.title ?? 'Topic');
  const branches = (d.branches || d.children || d.nodes || []).slice(0, 6).map(b => ({
    label: str(b.label ?? b.text ?? b),
    children: (Array.isArray(b.children) ? b.children : []).slice(0, 4).map(str),
  }));
  const ops = [];
  const cxh = XH * 1.15;
  const cm = measure(hand, center, 220, cxh);
  const crx = Math.max(110, cm.w / 2 + 42), cry = Math.max(52, cm.h / 2 + 26);
  ops.push({ pts: roughEllipse(0, 0, crx, cry), phase: 1 });
  ops.push(...textOps(hand, center, 0, -cm.h / 2, 220, cxh, 'center', 3).ops);
  const n = branches.length, RX = crx + 190, RY = cry + 140;
  branches.forEach((b, i) => {
    const ang = n === 1 ? 0 : ((i + 0.5) / n) * Math.PI * 2 - Math.PI / 2;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const bx = RX * ca, by = RY * sa;
    const align = Math.abs(ca) < 0.3 ? 'center' : ca > 0 ? 'left' : 'right';
    const ax = align === 'left' ? bx + 10 : align === 'right' ? bx - 10 : bx;
    const bm = measure(hand, b.label, 230, XH);
    const kxh = XH * 0.82;
    const kids = b.children.map(k => ({ t: '- ' + k, m: measure(hand, '- ' + k, 230, kxh) }));
    const kidsH = kids.reduce((s, k) => s + k.m.h + 4, 0);
    const up = sa < -0.3, down = sa > 0.3;
    const labelTop = up ? by - bm.h - 8 : down ? by + 8 : by - bm.h / 2;
    let kTop = up ? labelTop - 6 - kidsH : labelTop + bm.h + 10;
    ops.push({ pts: roughLine(crx * ca * 1.04, cry * sa * 1.04, bx, by, 2.2), phase: 2 });
    const ul = labelTop + bm.h + 2;
    const [l0, l1] = align === 'left' ? [ax, ax + bm.w] : align === 'right' ? [ax - bm.w, ax] : [ax - bm.w / 2, ax + bm.w / 2];
    ops.push({ pts: roughLine(l0 - 4, ul, l1 + 6, ul, 0.5), phase: 2 });
    ops.push(...textOps(hand, b.label, ax, labelTop, 230, XH, align, 3).ops);
    collecting?.push({ text: b.label, x: align === 'left' ? ax + bm.w / 2 : align === 'right' ? ax - bm.w / 2 : ax, y: labelTop + bm.h / 2 });
    for (const k of kids) { ops.push(...textOps(hand, k.t, ax, kTop, 230, kxh, align, 4).ops); kTop += k.m.h + 4; }
  });
  return ops;
}

// ---------------------------------------------------------------- timeline

function timeline(hand, d, availW) {
  const ev = (d.events || d.items || []).slice(0, 7).map(e => ({ when: str(e.when ?? e.date ?? e.time ?? ''), label: str(e.label ?? e.text ?? e.event ?? e) }));
  if (!ev.length) return null;
  const n = ev.length, W = Math.min(availW, Math.max(560, n * 230)), step = W / n;
  const ops = [{ pts: roughLine(-10, 0, W + 24, 0, 0.4), phase: 1 }, { pts: arrowHead(-10, 0, W + 24, 0, 20), phase: 1 }];
  const colW = Math.min(2 * step - 36, 300);
  ev.forEach((e, i) => {
    const x = step * (i + 0.5), above = i % 2 === 0;
    ops.push({ pts: roughEllipse(x, 0, 7, 7), phase: 2 });
    collecting?.push({ text: e.label, x, y: 0 });
    const wm = measure(hand, e.when, colW, XH * 1.05), lm = measure(hand, e.label, colW, XH * 0.88);
    const wTop = above ? -26 - (wm.h + 4 + lm.h) : 26;
    ops.push({ pts: roughLine(x, above ? -10 : 10, x, above ? -22 : 22, 0.3), phase: 2 });
    ops.push(...textOps(hand, e.when, x, wTop, colW, XH * 1.05, 'center', 3).ops);
    ops.push(...textOps(hand, e.label, x, wTop + wm.h + 4, colW, XH * 0.88, 'center', 3).ops);
  });
  return ops;
}

// ---------------------------------------------------------------- table

function table(hand, d, availW) {
  const cols = (d.columns || d.headers || []).slice(0, 5).map(str);
  const nc = Math.max(cols.length, ...(d.rows || []).map(r => (Array.isArray(r) ? r.length : 0)), 1);
  const rows = (d.rows || []).slice(0, 8).map(r => Array.from({ length: nc }, (_, i) => str((Array.isArray(r) ? r : Object.values(r || {}))[i] ?? '')));
  const all = cols.length ? [cols.concat(Array(nc - cols.length).fill('')), ...rows] : rows;
  if (!all.length) return null;
  const W = Math.min(availW, 270 * nc), cw = W / nc, pad = 14;
  const ops = [];
  let y = 0;
  const rowYs = [0];
  const cells = all.map((r, ri) => {
    const xh = ri === 0 && cols.length ? XH * 1.02 : XH * 0.9;
    const ms = r.map(t => measure(hand, t, cw - 2 * pad, xh));
    const rh = Math.max(...ms.map(m => m.h)) + 2 * pad;
    const row = { y, xh, rh, r };
    y += rh; rowYs.push(y);
    return row;
  });
  ops.push({ pts: roughRect(0, 0, W, y), phase: 1 });
  for (let i = 1; i < rowYs.length - 1; i++) ops.push({ pts: roughLine(0, rowYs[i], W, rowYs[i], 0.4), phase: 2 });
  if (cols.length && rowYs.length > 2) ops.push({ pts: roughLine(2, rowYs[1] + 5, W - 2, rowYs[1] + 5, 0.4), phase: 2 });
  for (let c = 1; c < nc; c++) ops.push({ pts: roughLine(c * cw, 0, c * cw, y, 0.4), phase: 2 });
  for (const row of cells) row.r.forEach((t, c) => { if (t) ops.push(...textOps(hand, t, c * cw + pad, row.y + pad, cw - 2 * pad, row.xh, 'left', 3).ops); });
  return ops;
}

// ---------------------------------------------------------------- entry

// ---------------------------------------------------------------- real visuals: shading helpers

// Diagonal hatching inside a rectangle (a hand-shaded fill).
function hatchRect(x, y, w, h, gap = 9) {
  const ops = [];
  for (let c = gap; c < w + h; c += gap) {
    const u1 = Math.max(0, c - h), u2 = Math.min(w, c);
    if (u2 - u1 < 2) continue;
    ops.push({ pts: roughLine(x + u1, y + (c - u1), x + u2, y + (c - u2), 0.15), phase: 2, thin: true });
  }
  return ops;
}
// Shading inside a pie slice: concentric arcs.
function hatchSector(cx, cy, r, a0, a1, gap = 7) {
  const ops = [];
  for (let rr = gap; rr < r - 3; rr += gap) {
    const n = Math.max(3, Math.ceil(((a1 - a0) * rr) / 10)), pts = [];
    for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; pts.push(cx + Math.cos(a) * rr + rand(-0.4, 0.4), cy + Math.sin(a) * rr + rand(-0.4, 0.4)); }
    ops.push({ pts, phase: 2, thin: true });
  }
  return ops;
}
function hatchCircle(cx, cy, r, gap = 8) {
  const ops = [];
  for (let d = -r + gap; d < r; d += gap) {
    // 45-degree chords
    const half = Math.sqrt(Math.max(0, r * r - d * d));
    const ux = Math.SQRT1_2, uy = -Math.SQRT1_2, nx = Math.SQRT1_2, ny = Math.SQRT1_2;
    const mx = cx + nx * d, my = cy + ny * d;
    ops.push({ pts: roughLine(mx - ux * half, my - uy * half, mx + ux * half, my + uy * half, 0.15), phase: 2, thin: true });
  }
  return ops;
}
const fmtNum = v => {
  if (Number.isInteger(v)) return String(v);
  for (let d = 2; d <= 12; d++) { const n = Math.round(v * d); if (Math.abs(n / d - v) < 1e-6) return `${n}/${d}`; }
  return String(Math.round(v * 100) / 100);
};
const num = (v, def = 0) => (Number.isFinite(+v) ? +v : def);

// ---------------------------------------------------------------- labelled sketch of a real object

// The model draws the object on a w x h canvas (y down) from simple shapes and names parts by
// anchor points; the app draws it hand-sketched and puts labels on both sides with pointer lines.
function sketch(hand, d, availW) {
  const W = Math.max(10, num(d.w ?? d.width, 100)), H = Math.max(10, num(d.h ?? d.height, 60));
  // Kit parts ({"kit":"bulb",...}) become ordinary drawn shapes; everything else is drawn as given.
  const shapes = (d.shapes || d.parts || d.elements || d.paths || []).slice(0, 160).flatMap(s => (s && s.kit ? expandKit(s) || [] : [s]));
  const labels = (d.labels || d.callouts || []).slice(0, 10).map(l => ({ text: str(l.text ?? l.label ?? l.name), x: num(l.x ?? l.at?.[0]), y: num(l.y ?? l.at?.[1]), aka: l.aka })).filter(l => l.text);
  if (!shapes.length) return null;
  const labelW = Math.max(130, Math.min(210, availW * 0.2));   // narrower label columns when the picture sits beside text
  const detailed = shapes.some(s => s.d);
  const drawW = Math.min(availW - (labels.length ? labelW * 2 + 60 : 0), detailed ? 700 : 620);
  const k = drawW / W, ox = labels.length ? labelW + 30 : 0, oy = 0;
  const P = (x, y) => [ox + num(x) * k, oy + num(y) * k];
  const pts = s => {
    const raw = s.points || s.pts || [];
    const arr = Array.isArray(raw[0]) ? raw : raw.reduce((a, v, i) => (i % 2 ? a[a.length - 1].push(v) : a.push([v]), a), []);
    return arr.map(([x, y]) => P(x, y));
  };
  const ops = [];
  // Pen-and-ink shading inside a closed outline (page coordinates).
  const shade = (poly, style) => {
    const st = style === true ? 'hatch' : String(style || '').toLowerCase();
    if (!st || st === 'none' || st === 'false') return;
    const gap = st === 'dense' ? 4 : st === 'light' ? 11 : 7;
    const angles = st === 'cross' ? [45, -45] : st === 'vertical' ? [90] : [45];
    for (const a of angles) for (const l of hatchPolygon(poly, gap * Math.max(0.7, Math.min(1.4, k / 3)), a)) ops.push({ pts: l, phase: 2, thin: true });
  };
  // Line weight: "weight"/"stroke", or "w" on lines and paths (on rects and boxes "w" is the width).
  const weight = s => Math.max(0.5, Math.min(3, num(s.weight ?? s.stroke ?? (/^(rect|box|rectangle)$/i.test(String(s.shape || s.type || s.kind || '')) ? 1 : s.w), 1)));
  for (const s of shapes) {
    const kind = String(s.shape || s.type || s.kind || (s.d ? 'path' : '')).toLowerCase();
    if (kind === 'path' || s.d) {
      for (const sub of parsePath(s.d, 1.6)) {
        const p = [];
        for (let i = 0; i < sub.pts.length; i += 2) { const [x, y] = P(sub.pts[i], sub.pts[i + 1]); p.push(x + rand(-0.25, 0.25), y + rand(-0.25, 0.25)); }
        ops.push({ pts: p, phase: 1, weight: weight(s) });
        if (s.fill && sub.closed) shade(p, s.fill);
      }
      continue;
    }
    if (kind === 'circle' || kind === 'wheel') {
      const [cx, cy] = P(s.x ?? s.cx, s.y ?? s.cy), r = num(s.r ?? s.radius, 5) * k;
      ops.push({ pts: roughEllipse(cx, cy, r, r), phase: 1, weight: weight(s) });
      if (s.fill) { const poly = []; for (let a = 0; a < 48; a++) poly.push(cx + Math.cos(a / 48 * 2 * Math.PI) * r, cy + Math.sin(a / 48 * 2 * Math.PI) * r); shade(poly, s.fill); }
    } else if (kind === 'ellipse' || kind === 'oval') {
      const [cx, cy] = P(s.x ?? s.cx, s.y ?? s.cy);
      ops.push({ pts: roughEllipse(cx, cy, num(s.rx, 8) * k, num(s.ry, 5) * k), phase: 1 });
    } else if (kind === 'rect' || kind === 'box' || kind === 'rectangle') {
      const [x, y] = P(s.x, s.y), w = num(s.w ?? s.width, 10) * k, h = num(s.h ?? s.height, 6) * k;
      ops.push({ pts: roughRect(x, y, w, h), phase: 1, weight: weight(s) });
      if (s.fill) shade([x, y, x + w, y, x + w, y + h, x, y + h], s.fill);
    } else if (kind === 'arc') {
      const [cx, cy] = P(s.x ?? s.cx, s.y ?? s.cy), r = num(s.r, 5) * k;
      const a0 = (num(s.from ?? s.start, 0) * Math.PI) / 180, a1 = (num(s.to ?? s.end, 180) * Math.PI) / 180, n = 24, p = [];
      for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; p.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
      ops.push({ pts: p, phase: 1 });
    } else if (kind === 'polygon') {
      const p = pts(s); if (p.length >= 3) { ops.push({ pts: roughPoly(p, true, 0.4), phase: 1, weight: weight(s) }); if (s.fill) shade(p.flat(), s.fill); }
    } else { // line / polyline / path
      const p = pts(s); if (p.length >= 2) ops.push({ pts: roughPoly(p, false, 0.5), phase: 1 });
    }
  }
  placeLabels(hand, ops, labels.map(l => { const [ax, ay] = P(l.x, l.y); return { text: l.text, ax, ay, aka: l.aka }; }), ox, drawW, labelW);
  if (d.title) { const m = measure(hand, str(d.title), drawW, 20); ops.push(...textOps(hand, str(d.title), ox + drawW / 2, H * k + 18, drawW, 20, 'center', 3).ops); void m; }
  return ops;
}

// Labels in columns beside a drawing, each with a pointer line to its part (anchors in layout coords).
// While a diagram is laid out, the labelled points are collected so lessons can highlight them.
let collecting = null;
function placeLabels(hand, ops, labels, ox, drawW, labelW, phase = 3) {
  let bottom = 0;
  for (const l of labels) collecting?.push({ text: l.text, x: l.ax, y: l.ay, aka: l.aka });
  const sides = { left: [], right: [] };
  for (const l of labels) (l.ax < ox + drawW / 2 ? sides.left : sides.right).push(l);
  const xh = 18, gapY = 46;
  for (const [side, list] of Object.entries(sides)) {
    list.sort((a, b) => a.ay - b.ay);
    let prev = -Infinity;
    for (const l of list) {
      // A word wider than the label column is written a little smaller rather than broken in two.
      let lx = xh;
      const longest = Math.max(...String(l.text).split(/\s+/).map(w => hand.measure(w, hand.scale(xh))));
      if (longest > labelW - 12) lx = Math.max(12, Math.floor(xh * (labelW - 12) / longest));
      const m = measure(hand, l.text, labelW - 10, lx);
      const ty = Math.max(l.ay - m.h / 2, prev + 8);
      prev = ty + Math.max(m.h, gapY - 8);
      bottom = Math.max(bottom, ty + m.h);
      const tx = side === 'left' ? ox - 22 : ox + drawW + 22;
      ops.push({ pts: roughEllipse(l.ax, l.ay, 3, 3), phase: phase - 1 });
      ops.push({ pts: roughLine(l.ax, l.ay, tx + (side === 'left' ? 4 : -4), ty + m.h / 2, 0.3), phase: phase - 1 });
      ops.push(...textOps(hand, l.text, tx, ty, labelW - 10, lx, side === 'left' ? 'right' : 'left', phase).ops);
    }
  }
  return bottom;
}

// ---------------------------------------------------------------- real textbook diagram (from Wikimedia Commons)

// part._real holds the converted drawing; part.labels names the parts the lesson explains.
// The labels a real diagram shows: the lesson's parts in its own words, then the diagram's own labels,
// up to 8. Labels the AI check rejected are never shown; when a diagram has been checked, only confirmed
// labels are shown; unchecked diagrams show only labels with a real pointer line (the reliable kind).
export function realLabels(r, wantLabels = []) {
  const want = wantLabels.map(str).filter(Boolean).slice(0, 8);
  const v = r.verified && Object.keys(r.verified).length ? r.verified : null, ok = p => v ? v[p.name] === true : !p.direct;
  const seen = new Set(), key = l => `${Math.round(l.x)},${Math.round(l.y)}`;
  const add = (text, p, out) => { if (p && ok(p) && !seen.has(key(p)) && out.length < 8) { seen.add(key(p)); out.push({ text, x: p.x, y: p.y, part: p.name }); } };
  const labels = [];
  for (const w of want) add(w, bestPart(w, (r.parts || []).filter(ok)), labels);
  const usedNames = new Set(labels.map(l => l.text.toLowerCase()));
  for (const p of r.parts || []) if (labels.length < 8 && !usedNames.has(p.name.toLowerCase()) && /^[a-z][a-z ()'-]+$/i.test(p.name)) add(p.name.replace(/\b\w/g, c => c.toUpperCase()).replace(/\b(Of|And|The)\b/g, m => m.toLowerCase()), p, labels);
  return labels;
}
// Candidate labels to put through the AI check (before any verdicts): pointer and pointerless alike.
export function candidateLabels(r, wantLabels = []) { return realLabels({ ...r, verified: Object.fromEntries((r.parts || []).map(p => [p.name, true])) }, wantLabels); }

function real(hand, d, availW) {
  const r = d._real;
  if (!r?.strokes?.length) return null;
  const labels = realLabels(r, d.labels || []);
  const labelW = labels.length ? Math.round(Math.max(110, Math.min(200, availW * 0.19))) : 0;
  let drawW = Math.min(availW - (labels.length ? labelW * 2 + 60 : 0), 720), k = drawW / r.w;
  if (r.h * k > 760) { k = 760 / r.h; drawW = r.w * k; }
  const ox = labels.length ? labelW + 30 + Math.max(0, (availW - labelW * 2 - 60 - drawW) / 2) : (availW - drawW) / 2;
  const ops = [];
  for (const s of r.strokes) {
    const pts = new Array(s.length - 1);
    for (let i = 1; i < s.length; i += 2) { pts[i - 1] = ox + s[i] * k; pts[i] = s[i + 1] * k; }
    ops.push({ pts, phase: 1, weight: Math.max(0.5, Math.min(1.8, s[0])), fast: true });
  }
  for (const h of r.hatch || []) ops.push({ pts: [ox + h[0] * k, h[1] * k, ox + h[2] * k, h[3] * k], phase: 2, thin: true, fast: true });
  const labelsBottom = placeLabels(hand, ops, labels.map(l => ({ text: l.text, ax: ox + l.x * k, ay: l.y * k })), ox, drawW, labelW, 4);
  const src = r.source || {};
  const credit = `Diagram: ${src.author || 'Wikimedia Commons contributors'}${src.license ? ' · ' + src.license : ''} · Wikimedia Commons`;
  // The credit goes under both the drawing and the lowest label, centred on the page.
  for (const o of textOps(hand, credit, availW / 2, Math.max(r.h * k, labelsBottom) + 12, Math.min(availW, Math.max(drawW, 520)), 11, 'center', 5).ops) ops.push({ ...o, grey: true });
  return ops;
}

// ---------------------------------------------------------------- maths visuals (exact proportions)

// Fractions as pies or bars, optionally compared side by side: { items:[{parts, shaded, label}], style, compare:"=" }
function fraction(hand, d, availW) {
  const items = (d.items || d.fractions || [d]).slice(0, 4).map(f => {
    let parts = Math.round(num(f.parts ?? f.denominator ?? f.of, 0)), shaded = Math.round(num(f.shaded ?? f.numerator, 0));
    const m = String(f.label || f.value || '').match(/(\d+)\s*\/\s*(\d+)/);
    if (m && !parts) { shaded = +m[1]; parts = +m[2]; }
    parts = Math.max(1, Math.min(24, parts || 1)); shaded = Math.max(0, Math.min(parts * 3, shaded));
    return { parts, shaded, label: str(f.label) || `${shaded}/${parts}` };
  });
  const style = String(d.style || d.shape || 'pie').toLowerCase().includes('bar') ? 'bar' : 'pie';
  const ops = [];
  const cellW = Math.min(240, (availW - 40) / items.length), R = Math.min(80, cellW / 2 - 34);
  items.forEach((f, i) => {
    const cx = i * cellW + cellW / 2;
    if (style === 'pie') {
      // more than one whole (improper fraction) draws several pies
      const wholes = Math.max(1, Math.ceil(f.shaded / f.parts));
      const r = wholes > 1 ? R / Math.min(wholes, 2) : R;
      for (let w = 0; w < wholes; w++) {
        const ccx = cx + (wholes > 1 ? (w - (wholes - 1) / 2) * (r * 2 + 10) : 0), ccy = R;
        ops.push({ pts: roughEllipse(ccx, ccy, r, r), phase: 1 });
        if (f.parts > 1) for (let p = 0; p < f.parts; p++) { const a = -Math.PI / 2 + (p * 2 * Math.PI) / f.parts; ops.push({ pts: roughLine(ccx, ccy, ccx + Math.cos(a) * r, ccy + Math.sin(a) * r, 0.2), phase: 1 }); }
        const here = Math.min(f.parts, f.shaded - w * f.parts);
        for (let p = 0; p < here; p++) { const a0 = -Math.PI / 2 + (p * 2 * Math.PI) / f.parts; ops.push(...hatchSector(ccx, ccy, r, a0, a0 + (2 * Math.PI) / f.parts)); }
      }
    } else {
      const bw = cellW - 30, bh = 56, x = cx - bw / 2, y = R - bh / 2;
      ops.push({ pts: roughRect(x, y, bw, bh), phase: 1 });
      for (let p = 1; p < f.parts; p++) ops.push({ pts: roughLine(x + (bw * p) / f.parts, y, x + (bw * p) / f.parts, y + bh, 0.2), phase: 1 });
      for (let p = 0; p < Math.min(f.parts, f.shaded); p++) ops.push(...hatchRect(x + (bw * p) / f.parts + 2, y + 2, bw / f.parts - 4, bh - 4, 8));
    }
    ops.push(...textOps(hand, f.label, cx, style === 'pie' ? R * 2 + 14 : R + 40, cellW - 10, 24, 'center', 3).ops);
    if (i && d.compare) ops.push(...textOps(hand, str(d.compare), i * cellW, R - 26, 40, 24, 'center', 3).ops);
  });
  return ops;
}

// Number line with marks and jumps: { from, to, step, marks:[{at,label}], jumps:[{from,to,label}] }
function numberline(hand, d, availW) {
  let a = num(d.from ?? d.start, 0), b = num(d.to ?? d.end, 10);
  if (b <= a) b = a + 10;
  let step = num(d.step, 0) || Math.max(1, Math.round((b - a) / 10));
  const n = Math.round((b - a) / step);
  if (n > 40) step = (b - a) / 20;
  const W = Math.min(availW - 20, 1000), x0 = 10, y = 150, X = v => x0 + ((v - a) / (b - a)) * W;
  const ops = [{ pts: roughLine(x0 - 14, y, x0 + W + 18, y, 0.2), phase: 1 }, { pts: arrowHead(x0 + W, y, x0 + W + 18, y, 16), phase: 1 }];
  const ticks = Math.round((b - a) / step), every = Math.ceil(ticks / 14);
  for (let i = 0; i <= ticks; i++) {
    const v = a + i * step, x = X(v);
    ops.push({ pts: roughLine(x, y - 10, x, y + 10, 0.1), phase: 1 });
    if (i % every === 0) ops.push(...textOps(hand, fmtNum(Math.round(v * 1000) / 1000), x, y + 16, 80, 15, 'center', 3).ops);
  }
  for (const j of (d.jumps || []).slice(0, 12)) {
    const f = num(j.from), t = num(j.to), x1 = X(f), x2 = X(t), mid = (x1 + x2) / 2, hgt = Math.min(90, 26 + Math.abs(x2 - x1) * 0.35);
    const p = [];
    for (let i = 0; i <= 20; i++) { const s = i / 20; p.push(x1 + (x2 - x1) * s, y - 4 - Math.sin(Math.PI * s) * hgt); }
    ops.push({ pts: p, phase: 2 });
    ops.push({ pts: arrowHead(p[p.length - 4], p[p.length - 3], x2, y - 4, 13), phase: 2 });
    if (j.label) ops.push(...textOps(hand, str(j.label), mid, y - hgt - 44, 120, 16, 'center', 3).ops);
  }
  for (const m of (d.marks || d.points || []).slice(0, 10)) {
    const v = num(m.at ?? m.value ?? m), x = X(v);
    ops.push({ pts: roughEllipse(x, y, 6, 6), phase: 2 });
    ops.push(...hatchCircle(x, y, 6, 3));
    if (m.label) ops.push(...textOps(hand, str(m.label), x, y + 44, 120, 15, 'center', 3).ops);
  }
  return ops;
}

// Equal groups of dots: { groups, each, label }  (multiplication and division)
function groups(hand, d, availW) {
  const G = Math.max(1, Math.min(12, Math.round(num(d.groups ?? d.count, 3)))), E = Math.max(1, Math.min(20, Math.round(num(d.each ?? d.per_group ?? d.size, 4))));
  const cols = Math.ceil(Math.sqrt(E)), rows = Math.ceil(E / cols), dot = 9, gap = 26;
  const gw = cols * gap + 26, gh = rows * gap + 26;
  const perRow = Math.max(1, Math.min(G, Math.floor((availW + 20) / (gw + 24))));
  const ops = [];
  for (let g = 0; g < G; g++) {
    const gx = (g % perRow) * (gw + 24), gy = Math.floor(g / perRow) * (gh + 24);
    ops.push({ pts: roughEllipse(gx + gw / 2, gy + gh / 2, gw / 2 + 4, gh / 2 + 4), phase: 1 });
    for (let i = 0; i < E; i++) {
      const cx = gx + 13 + (i % cols) * gap + gap / 2, cy = gy + 13 + Math.floor(i / cols) * gap + gap / 2;
      ops.push({ pts: roughEllipse(cx, cy, dot / 2 + 1, dot / 2 + 1), phase: 2 });
      ops.push(...hatchCircle(cx, cy, dot / 2, 2.6));
    }
  }
  const totalH = Math.ceil(G / perRow) * (gh + 24);
  ops.push(...textOps(hand, str(d.label || `${G} groups of ${E} = ${G * E}`), Math.min(perRow, G) * (gw + 24) / 2, totalH + 4, availW, 20, 'center', 3).ops);
  return ops;
}

// Grid of squares, first `shaded` cells shaded: { rows, cols, shaded, label }  (area, squares, percent, times tables)
function grid(hand, d, availW) {
  const R = Math.max(1, Math.min(20, Math.round(num(d.rows, 3)))), C = Math.max(1, Math.min(20, Math.round(num(d.cols ?? d.columns, R))));
  const shaded = Math.max(0, Math.min(R * C, Math.round(num(d.shaded ?? d.fill, R * C))));
  const cell = Math.min(46, (Math.min(availW, 520)) / C, 360 / R);
  const ops = [{ pts: roughRect(0, 0, C * cell, R * cell), phase: 1 }];
  for (let i = 1; i < C; i++) ops.push({ pts: roughLine(i * cell, 0, i * cell, R * cell, 0.1), phase: 1 });
  for (let j = 1; j < R; j++) ops.push({ pts: roughLine(0, j * cell, C * cell, j * cell, 0.1), phase: 1 });
  for (let s = 0; s < shaded; s++) ops.push(...hatchRect((s % C) * cell + 2, Math.floor(s / C) * cell + 2, cell - 4, cell - 4, Math.max(5, cell / 5)));
  if (d.label) ops.push(...textOps(hand, str(d.label), (C * cell) / 2, R * cell + 10, availW, 20, 'center', 3).ops);
  if (d.side_labels !== false && R > 1 && C > 1) {
    ops.push(...textOps(hand, String(C), (C * cell) / 2, -38, 60, 15, 'center', 3).ops);
    ops.push(...textOps(hand, String(R), -10, (R * cell) / 2 - 18, 60, 15, 'right', 3).ops);
  }
  return ops;
}

// Bars with heights in true proportion: { values:[...], labels:[...], title }  (exponents, growth, comparisons)
function bars(hand, d, availW) {
  const values = (d.values || d.data || []).slice(0, 10).map(v => Math.max(0, num(v?.value ?? v)));
  if (!values.length) return null;
  const labels = (d.labels || (d.data || []).map(v => v?.label) || []).map(str);
  const max = Math.max(...values) || 1, H = 260, bw = Math.min(70, (Math.min(availW, 900) - 20) / values.length - 18);
  const ops = [{ pts: roughLine(-6, H, values.length * (bw + 18) + 6, H, 0.2), phase: 1 }];
  values.forEach((v, i) => {
    const h = Math.max(2, (v / max) * H), x = i * (bw + 18) + 9, y = H - h;
    ops.push({ pts: roughRect(x, y, bw, h), phase: 1 });
    if (h > 10) ops.push(...hatchRect(x + 2, y + 2, bw - 4, h - 4, 8));
    ops.push(...textOps(hand, fmtNum(v), x + bw / 2, y - 34, bw + 30, 15, 'center', 3).ops);
    if (labels[i]) ops.push(...textOps(hand, labels[i], x + bw / 2, H + 6, bw + 34, 15, 'center', 3).ops);
  });
  return ops;
}

// A textbook scene (scenes.js): drawn by the app with exact part positions, then laid out like a sketch.
function scene(hand, d, availW) { const sk = sceneSketch(d); return sk ? sketch(hand, sk, availW) : null; }

const KINDS = {
  scene, template: scene,
  flowchart, flow: flowchart, process: flowchart, cycle: flowchart, mindmap, mind_map: mindmap, timeline, table, comparison: table,
  sketch, drawing: sketch, picture: sketch, labelled: sketch, labeled: sketch, illustration: sketch,
  real, textbook: real, photo: real,
  fraction, fractions: fraction, numberline, number_line: numberline, groups, array: groups, grid, area: grid, percent: grid,
  bars, bar: bars, bar_chart: bars, chart: bars,
};

// Returns { ops: [{ pts, phase, text }], w, h } with the top-left corner at (0, 0), scaled to fit availW.
export function layoutDiagram(hand, part, availW) {
  let kind = String(part.kind || part.diagram || '').toLowerCase().replace(/[\s-]/g, '_');
  if (!KINDS[kind]) kind = part.scene ? 'scene' : part.shapes ? 'sketch' : part.nodes ? 'flowchart' : part.branches ? 'mindmap' : part.events ? 'timeline' : part.jumps ? 'numberline' : part.values ? 'bars' : part.rows ? 'table' : '';
  if (!KINDS[kind]) return null;
  collecting = [];
  let ops;
  try { ops = KINDS[kind](hand, part, availW); } finally { var anchors = collecting; collecting = null; }
  if (!ops || !ops.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of ops) for (let i = 0; i < o.pts.length; i += 2) {
    x0 = Math.min(x0, o.pts[i]); x1 = Math.max(x1, o.pts[i]); y0 = Math.min(y0, o.pts[i + 1]); y1 = Math.max(y1, o.pts[i + 1]);
  }
  const k = Math.min(1, availW / (x1 - x0));
  const w = (x1 - x0) * k, dx = (availW - w) / 2;
  for (const o of ops) {
    for (let i = 0; i < o.pts.length; i += 2) { o.pts[i] = (o.pts[i] - x0) * k + dx; o.pts[i + 1] = (o.pts[i + 1] - y0) * k; }
    o.k = k;
  }
  ops.sort((a, b) => a.phase - b.phase);
  return { ops, w, h: (y1 - y0) * k, anchors: anchors.map(a => ({ text: a.text, aka: a.aka, x: (a.x - x0) * k + dx, y: (a.y - y0) * k })) };
}

// A five-pointed star outline centred on (cx, cy), drawn in one stroke.
export function roughStar(cx, cy, r) {
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = (i % 2 ? r * 0.45 : r) * rand(0.94, 1.06);
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return roughPoly(pts, false, 0.2);
}
