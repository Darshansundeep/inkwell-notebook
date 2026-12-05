// Ink model and rendering. All coordinates are in page units (a page is PAGE_W x PAGE_H,
// the reMarkable's 1404 x 1872 grid). A stroke's points are a flat array: x, y, pressure, ...
import { uid } from './util.js';

export const PAGE_W = 1404, PAGE_H = 1872;
export const LINE = 64;          // ruled-line spacing; AI handwriting sits on these lines
export const TOP = 168;          // first ruled line
export const MARGIN_X = 128;     // left writing margin
export const PAPER = '#fbf9f4';
export const DESK = '#e7e3d9';

export const TOOLS = {
  pen:         { width: p => 0.42 + 0.95 * p, alpha: 1 },
  pencil:      { width: p => 0.32 + 0.6 * p, alpha: 0.72 },
  marker:      { flat: true, k: 2.6, alpha: 1 },
  highlighter: { flat: true, k: 7.5, alpha: 0.32, under: true },
};
export const SIZES = [2.4, 4, 7];
export const COLORS = ['#1c1c1e', '#6e6a64', '#1f4fbf', '#d1352b', '#1f8a4c', '#e2781c', '#7b3fbf', '#f2c418', '#f4f1e6'];
export const BOARD = '#22332b';
export const PRACTICE = { pitch: 192, band: 40 }; // 4-line practice rows: baseline every 192, x-height band 40

// Where handwriting sits on each paper: first baseline, line step and letter size.
export function templateGrid(template) {
  if (template === 'fourline') return { top: TOP + 40, step: PRACTICE.pitch, xh: 36, hxh: 38, practice: true };
  return { top: TOP, step: LINE, xh: 22, hxh: 30, practice: false };
}

export function maxWidth(s) {
  const t = TOOLS[s.tool] || TOOLS.pen;
  return t.flat ? s.size * t.k : s.size * t.width(1);
}

export function computeBounds(pts, pad) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i], y = pts[i + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}

export function makeStroke(tool, color, size, pts, extra = {}) {
  const s = { id: uid(), tool, color, size, pts, ...extra };
  s.b = computeBounds(pts, maxWidth(s) / 2 + 1);
  return s;
}

// minW: the thinnest a line may be, in page units (so ink stays readable on a small, zoomed-out screen).
export function drawStroke(ctx, s, pts = s.pts, minW = 0) {
  if (s.ai) minW = 0;   // the app's own drawings (fine shading, diagram lines) keep their designed width
  const t = TOOLS[s.tool] || TOOLS.pen;
  const n = pts.length / 3 | 0;
  if (!n) return;
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = s.color;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.globalAlpha = t.alpha;
  if (n === 1) {
    const w = Math.max(minW, t.flat ? s.size * t.k : s.size * t.width(pts[2]));
    ctx.beginPath(); ctx.arc(pts[0], pts[1], w / 2, 0, Math.PI * 2); ctx.fill();
    ctx.restore(); return;
  }
  ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
  if (t.flat) {
    ctx.lineWidth = Math.max(minW, s.size * t.k);
    for (let i = 1; i < n; i++) {
      const x = pts[i * 3], y = pts[i * 3 + 1];
      if (i < n - 1) ctx.quadraticCurveTo(x, y, (x + pts[i * 3 + 3]) / 2, (y + pts[i * 3 + 4]) / 2);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else {
    // Variable width: batch consecutive segments of (nearly) equal width into one path.
    let curW = -1, lx = pts[0], ly = pts[1];
    for (let i = 1; i < n; i++) {
      const x = pts[i * 3], y = pts[i * 3 + 1];
      const w = Math.max(minW, Math.round(s.size * t.width(pts[i * 3 + 2]) * 4) / 4);
      if (w !== curW) {
        if (curW > 0) { ctx.lineWidth = curW; ctx.stroke(); ctx.beginPath(); ctx.moveTo(lx, ly); }
        curW = w;
      }
      if (i < n - 1) { lx = (x + pts[i * 3 + 3]) / 2; ly = (y + pts[i * 3 + 4]) / 2; ctx.quadraticCurveTo(x, y, lx, ly); }
      else { ctx.lineTo(x, y); lx = x; ly = y; }
    }
    ctx.lineWidth = curW; ctx.stroke();
  }
  ctx.restore();
}

// Draws a list of strokes, highlighters first so they sit under the ink.
export function drawStrokes(ctx, strokes, clip, minW = 0) {
  for (const pass of [true, false]) {
    for (const s of strokes) {
      if (!!TOOLS[s.tool]?.under !== pass) continue;
      if (clip && (s.b[2] < clip[0] || s.b[0] > clip[2] || s.b[3] < clip[1] || s.b[1] > clip[3])) continue;
      drawStroke(ctx, s, s.pts, minW);
    }
  }
}

// boost thickens lines and dots for small previews.
export function drawTemplate(ctx, template, y0 = 0, y1 = PAGE_H, boost = 1) {
  ctx.save();
  if (template === 'board') {
    ctx.fillStyle = BOARD; ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1.4 * boost;
    ctx.beginPath();
    for (let y = TOP; y < PAGE_H - 40; y += LINE) if (y >= y0 - 2 && y <= y1 + 2) { ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); }
    ctx.stroke();
  } else if (template === 'fourline') {
    const { pitch, band } = PRACTICE;
    for (let b = TOP + 40; b < PAGE_H - 60; b += pitch) {
      if (b + band * 1.2 < y0 || b - band * 2.2 > y1) continue;
      ctx.lineWidth = 1.6 * boost;
      ctx.strokeStyle = '#9db8dd';
      ctx.beginPath(); ctx.moveTo(0, b - band * 2); ctx.lineTo(PAGE_W, b - band * 2); ctx.moveTo(0, b + band); ctx.lineTo(PAGE_W, b + band); ctx.stroke();
      ctx.strokeStyle = '#e59a9a';
      ctx.beginPath(); ctx.moveTo(0, b - band); ctx.lineTo(PAGE_W, b - band); ctx.moveTo(0, b); ctx.lineTo(PAGE_W, b); ctx.stroke();
    }
    ctx.strokeStyle = '#ebbcbc'; ctx.lineWidth = 1.6 * boost;
    ctx.beginPath(); ctx.moveTo(MARGIN_X - 28, 0); ctx.lineTo(MARGIN_X - 28, PAGE_H); ctx.stroke();
  } else if (template === 'lined') {
    ctx.strokeStyle = '#c8d5e6'; ctx.lineWidth = 1.6 * boost;
    ctx.beginPath();
    for (let y = TOP; y < PAGE_H - 40; y += LINE) if (y >= y0 - 2 && y <= y1 + 2) { ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); }
    ctx.stroke();
    ctx.strokeStyle = '#ebbcbc'; ctx.beginPath(); ctx.moveTo(MARGIN_X - 28, 0); ctx.lineTo(MARGIN_X - 28, PAGE_H); ctx.stroke();
  } else if (template === 'grid') {
    const g = LINE / 1.5;
    ctx.strokeStyle = '#dde3ea'; ctx.lineWidth = 1.3 * boost;
    ctx.beginPath();
    for (let x = g; x < PAGE_W; x += g) { ctx.moveTo(x, Math.max(0, y0)); ctx.lineTo(x, Math.min(PAGE_H, y1)); }
    for (let y = g; y < PAGE_H; y += g) if (y >= y0 - 2 && y <= y1 + 2) { ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); }
    ctx.stroke();
  } else if (template === 'dot') {
    const g = LINE / 1.5;
    ctx.fillStyle = '#b8b3a8';
    for (let y = g; y < PAGE_H; y += g) {
      if (y < y0 - 4 || y > y1 + 4) continue;
      for (let x = g; x < PAGE_W; x += g) { ctx.beginPath(); ctx.arc(x, y, 2.1 * boost, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  ctx.restore();
}

function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l = dx * dx + dy * dy;
  let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + t * dx - px, qy = ay + t * dy - py;
  return qx * qx + qy * qy;
}

export function hitStroke(s, x, y, r) {
  const b = s.b;
  if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) return false;
  const rr = (r + maxWidth(s) / 2) ** 2, P = s.pts;
  if (P.length === 3) return (P[0] - x) ** 2 + (P[1] - y) ** 2 <= rr;
  for (let i = 3; i < P.length; i += 3) if (segDist2(x, y, P[i - 3], P[i - 2], P[i], P[i + 1]) <= rr) return true;
  return false;
}

export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Returns a new stroke scaled by s about (ox, oy) then moved by (dx, dy).
export function transformStroke(st, ox, oy, s, dx, dy, extra = {}) {
  const P = st.pts, out = new Array(P.length);
  for (let i = 0; i < P.length; i += 3) {
    out[i] = Math.round(((P[i] - ox) * s + ox + dx) * 10) / 10;
    out[i + 1] = Math.round(((P[i + 1] - oy) * s + oy + dy) * 10) / 10;
    out[i + 2] = P[i + 2];
  }
  const { id, b, pts, ...rest } = st;
  return makeStroke(st.tool, st.color, st.size * s, out, { ...rest, ...extra });
}

export function unionBounds(strokes) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of strokes) {
    b[0] = Math.min(b[0], s.b[0]); b[1] = Math.min(b[1], s.b[1]);
    b[2] = Math.max(b[2], s.b[2]); b[3] = Math.max(b[3], s.b[3]);
  }
  return b;
}

// Renders a page (paper, template, ink) onto a new canvas `width` pixels wide.
export function renderPage(page, width, { background = true } = {}) {
  const c = document.createElement('canvas');
  const k = width / PAGE_W;
  c.width = Math.round(width); c.height = Math.round(PAGE_H * k);
  const ctx = c.getContext('2d');
  ctx.scale(k, k);
  if (background) { ctx.fillStyle = PAPER; ctx.fillRect(0, 0, PAGE_W, PAGE_H); drawTemplate(ctx, page.template); }
  drawStrokes(ctx, page.strokes);
  return c;
}

// Groups strokes into lines of writing (top to bottom). Returns [[x0, y0, x1, y1], ...].
export function inkLines(strokes) {
  const items = strokes.map(st => st.b).sort((a, b) => (a[1] + a[3]) - (b[1] + b[3]));
  const lines = [];
  for (const b of items) {
    const cy = (b[1] + b[3]) / 2;
    const line = lines.find(l => cy > l[1] - 6 && cy < l[3] + 6);
    if (line) { line[0] = Math.min(line[0], b[0]); line[1] = Math.min(line[1], b[1]); line[2] = Math.max(line[2], b[2]); line[3] = Math.max(line[3], b[3]); }
    else lines.push([...b]);
  }
  return lines.sort((a, b) => a[1] - b[1]);
}

// PNG of some strokes on the page's background colour, for vision models.
// With several lines of working, each line is numbered on the left so the model can refer to it.
const isDark = c => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '')); if (!m) return false; const n = parseInt(m[1], 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) < 90; };
export { isDark };
export function strokesImage(strokes, template, maxSide = 1100, lines = []) {
  // On the chalkboard, dark ink would be invisible to the AI reading the picture: show it as chalk.
  if (template === 'board') strokes = strokes.map(s => isDark(s.color) ? { ...s, color: '#f4f1e6' } : s);
  const [x0, y0, x1, y1] = unionBounds(strokes);
  const numbered = lines.length > 1;
  const pad = 24, left = numbered ? 70 : pad, w = x1 - x0 + pad + left, h = y1 - y0 + pad * 2;
  const k = Math.min(2, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const ctx = c.getContext('2d');
  ctx.fillStyle = template === 'board' ? BOARD : '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.setTransform(k, 0, 0, k, (left - x0) * k, (pad - y0) * k);
  drawStrokes(ctx, strokes);
  if (numbered) {
    ctx.fillStyle = '#c0392b'; ctx.font = 'bold 26px sans-serif'; ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(String(i + 1), x0 - left + 14, (l[1] + l[3]) / 2));
  }
  { const url = c.toDataURL('image/png'); c.width = c.height = 0; return url; }   // free the memory now (phones have a small limit)
}
