// Lays out AI diagram specs (flowchart, mindmap, timeline, table) and turns them into
// hand-drawn pen strokes: shapes first, then connectors, then labels.
import { rand } from './util.js';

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
  const nodes = (d.nodes || []).slice(0, 12).map((n, i) => ({ id: String(n.id ?? i), label: str(n.label ?? n.text ?? n.id) }));
  if (!nodes.length) return null;
  const byId = new Map(nodes.map(n => [n.id, n]));
  const edges = (d.edges || d.links || [])
    .map(e => ({ from: String(e.from ?? e.source), to: String(e.to ?? e.target), label: e.label ? str(e.label) : '' }))
    .filter(e => byId.has(e.from) && byId.has(e.to) && e.from !== e.to);

  for (const n of nodes) { const m = measure(hand, n.label, 230, XH); n.m = m; n.w = Math.max(124, m.w + 46); n.h = m.h + 30; }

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
  let dir = String(d.direction || '').toUpperCase() === 'LR' ? 'LR' : 'TB';
  const w1 = place(dir);
  if (w1 > availW) {
    const other = dir === 'LR' ? 'TB' : 'LR';
    if (place(other) < w1) dir = other; else place(dir);
  }

  const ops = [];
  for (const n of nodes) ops.push({ pts: roughRect(n.x, n.y, n.w, n.h), phase: 1 });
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
    ops.push({ pts: arrowHead(p[0], p[1], q[0], q[1]), phase: 2 });
    if (e.label) {
      const vertical = Math.abs(q[0] - p[0]) < Math.abs(q[1] - p[1]);
      ops.push(...textOps(hand, e.label, mid[0] + (vertical ? 12 : 0), mid[1] - (vertical ? 18 : 44), 230, XH * 0.78, vertical ? 'left' : 'center', 4).ops);
    }
  }
  for (const n of nodes) ops.push(...textOps(hand, n.label, n.x + n.w / 2, n.y + (n.h - n.m.h) / 2, 230, XH, 'center', 3).ops);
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

const KINDS = { flowchart, flow: flowchart, process: flowchart, cycle: flowchart, mindmap, mind_map: mindmap, timeline, table, comparison: table };

// Returns { ops: [{ pts, phase, text }], w, h } with the top-left corner at (0, 0), scaled to fit availW.
export function layoutDiagram(hand, part, availW) {
  let kind = String(part.kind || part.diagram || '').toLowerCase().replace(/[\s-]/g, '_');
  if (!KINDS[kind]) kind = part.nodes ? 'flowchart' : part.branches ? 'mindmap' : part.events ? 'timeline' : part.rows ? 'table' : '';
  if (!KINDS[kind]) return null;
  const ops = KINDS[kind](hand, part, availW);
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
  return { ops, w, h: (y1 - y0) * k };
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
