// Turns text into single-line pen strokes using EMS single-stroke fonts (SIL OFL),
// with small random variations so it looks hand-written rather than typeset.
import { rand } from './util.js';

const cache = {};
export async function loadHand(name) {
  if (!cache[name]) {
    cache[name] = fetch(`fonts/${name}.json`).then(r => {
      if (!r.ok) throw new Error(`Font ${name} failed to load`);
      return r.json();
    }).then(f => new Hand(f));
  }
  return cache[name];
}

const MAP = {
  '‘': "'", '’': "'", '‚': ',', '′': "'", '″': '"', ' ': ' ', ' ': ' ', ' ': ' ',
  '…': '...', '•': '-', '‣': '-', '●': '-', '−': '-', '∙': '.', '⋅': '.',
};

// Characters the handwriting font lacks (Hindi, Chinese, Arabic, emoji…) are drawn once with the device's
// own font on a hidden canvas and traced into outline strokes, so they appear as clear print instead of
// disappearing. Words in scripts that join or stack letters (Arabic, Hebrew, Indic, Thai) are traced as a
// whole word so they are shaped correctly.
const COMPLEX = /[\u0590-\u08FF\u0900-\u0DFF\u0E00-\u0E7F\u0F00-\u0FFF\u1000-\u109F\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
// Splits text into drawable units: single characters, or whole runs of a joining script.
const RTL_RUN = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF](?:[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\s\d.,!?،؟:]*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF])?/g;
function units(str) {
  const out = [];
  let last = 0;
  for (const m of String(str).matchAll(RTL_RUN)) { out.push(...ltrUnits(str.slice(last, m.index))); out.push(m[0]); last = m.index + m[0].length; }
  out.push(...ltrUnits(str.slice(last)));
  return out;
}
function ltrUnits(str) {
  const g = segmenter ? [...segmenter.segment(str)].map(x => x.segment) : [...str];
  const out = [];
  for (const u of g) {
    if (COMPLEX.test(u) && out.length && COMPLEX.test(out[out.length - 1]) && !/\s/.test(u)) out[out.length - 1] += u;
    else out.push(u);
  }
  // Right-to-left runs are drawn by the canvas in the right order; keep each run as one unit.
  return out;
}
function traceGlyph(text, xh) {
  if (typeof document === 'undefined') return null;
  const px = 72, pad = 8;
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  const font = `${px}px system-ui, -apple-system, "Segoe UI", "Noto Sans", "Noto Sans Devanagari", "Noto Sans Arabic", "Noto Sans CJK SC", sans-serif`;
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + pad * 2, h = Math.ceil(px * 1.5) + pad * 2;
  if (w < 4) return null;
  c.width = w; c.height = h;
  g.font = font; g.textBaseline = 'alphabetic'; g.direction = RTL.test(text) ? 'rtl' : 'ltr'; g.textAlign = 'left';
  g.fillStyle = '#000';
  const base = pad + px * 1.1;
  g.fillText(text, pad, base);
  const data = g.getImageData(0, 0, w, h).data;
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] > 110;
  // Marching squares: boundary segments between filled and empty pixels, chained into outlines.
  const segs = new Map(), key = (x, y) => x * 4096 + y;
  const add = (x0, y0, x1, y1) => { const k = key(x0, y0); (segs.get(k) || segs.set(k, []).get(k)).push([x1, y1]); };
  for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) {
    const a = on(x - 1, y - 1), b = on(x, y - 1), cc = on(x - 1, y), d = on(x, y);
    if (a !== b) add(x, y - 1, x, y);   // vertical edge between columns
    if (cc !== a) add(x - 1, y, x, y);  // horizontal edge between rows
  }
  // Treat the edge graph as undirected and walk it into polylines.
  const adj = new Map();
  for (const [k, list] of segs) for (const [x1, y1] of list) {
    const k2 = key(x1, y1);
    (adj.get(k) || adj.set(k, []).get(k)).push(k2);
    (adj.get(k2) || adj.set(k2, []).get(k2)).push(k);
  }
  const strokes = [], unit = xh / (px * 0.52);
  for (const start of adj.keys()) {
    if (!adj.get(start).length) continue;
    const pts = []; let cur = start;
    for (let guard = 0; guard < 20000; guard++) {
      pts.push(Math.floor(cur / 4096), cur % 4096);
      const nb = adj.get(cur); if (!nb.length) break;
      const nxt = nb.pop(); const back = adj.get(nxt); back.splice(back.indexOf(cur), 1);
      cur = nxt; if (cur === start) { pts.push(Math.floor(cur / 4096), cur % 4096); break; }
    }
    if (pts.length < 8) continue;
    // Thin out the staircase into a smooth outline (every few points), in font units with y up.
    const out = [];
    for (let i = 0; i < pts.length; i += 6) out.push((pts[i] - pad) * unit, (base - pts[i + 1]) * unit);
    out.push((pts[pts.length - 2] - pad) * unit, (base - pts[pts.length - 1]) * unit);
    strokes.push(out);
  }
  return strokes.length ? { a: (w - pad) * unit, s: strokes, traced: true } : null;
}

export class Hand {
  constructor(font) {
    this.font = font;
    this.g = font.glyphs;
    // Measure the real x-height from the 'x' glyph; the declared one is not always accurate.
    let top = 0;
    for (const s of this.g.x?.s || []) for (let i = 1; i < s.length; i += 2) top = Math.max(top, s[i]);
    this.xh = top || font.xHeight || 300;
  }
  scale(xHeight) { return xHeight / this.xh; }

  normalize(str) {
    let out = '';
    for (const ch of units(String(str).replace(/\s+/g, ' '))) {
      if (this.g[ch]) out += ch;
      else if (MAP[ch]) out += MAP[ch];
      else {
        const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
        if (this.g[base]) { out += base; continue; }
        if (!ch.trim()) { out += ' '; continue; }
        const t = traceGlyph(ch, this.xh);   // clear print for anything the font lacks
        if (t) { this.g[ch] = t; out += ch; }
      }
    }
    return out.trim();
  }
  // Words of a line, keeping a right-to-left phrase together (its words read right to left).
  words(line) {
    const out = [];
    for (const w of String(line).split(' ').filter(Boolean)) {
      if (RTL.test(w) && out.length && RTL.test(out[out.length - 1])) out[out.length - 1] += ' ' + w; else out.push(w);
    }
    return out;
  }
  adv(ch, sc) { return ((this.g[ch] || this.g['?']).a) * sc; }
  measure(str, sc) { let w = 0; for (const ch of units(str)) w += this.adv(ch, sc); return w; }

  // Greedy word wrap. Returns [{ text, w }]
  wrap(text, maxW, sc) {
    const words = [];
    for (const w of this.normalize(text).split(' ').filter(Boolean)) {
      if (RTL.test(w) && words.length && RTL.test(words[words.length - 1]) && this.measure(words[words.length - 1] + ' ' + w, sc) < maxW) words[words.length - 1] += ' ' + w;
      else words.push(w);
    }
    const lines = []; let cur = '';
    const space = this.adv(' ', sc);
    for (let w of words) {
      // Break words that are longer than a whole line.
      while (this.measure(w, sc) > maxW) {
        let i = 1; while (i < w.length && this.measure(w.slice(0, i + 1) + '-', sc) <= maxW) i++;
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(w.slice(0, i) + '-'); w = w.slice(i);
      }
      const test = cur ? cur + ' ' + w : w;
      if (cur && this.measure(cur, sc) + space + this.measure(w, sc) > maxW) { lines.push(cur); cur = w; }
      else cur = test;
    }
    if (cur) lines.push(cur);
    return lines.map(t => ({ text: t, w: this.measure(t, sc) }));
  }

  // Strokes for one line of text with its baseline at y. Each stroke is a flat [x, y, x, y, ...] list.
  line(str, x, y, sc, { jitter = 1 } = {}) {
    const strokes = [];
    const slope = rand(-0.006, 0.006) * jitter;
    let drift = 0, cx = x;
    for (const ch of units(str)) {
      const g = this.g[ch] || this.g['?'];
      drift += rand(-0.25, 0.25) * jitter; drift *= 0.85;
      const k = sc * (1 + rand(-0.035, 0.035) * jitter);
      const dy = drift + (cx - x) * slope;
      for (const s of g.s) {
        const out = [];
        const j = g.traced ? 0 : jitter; // traced print stays crisp
        for (let i = 0; i < s.length; i += 2) {
          out.push(cx + s[i] * k + rand(-0.25, 0.25) * j, y + dy - s[i + 1] * k + rand(-0.25, 0.25) * j);
        }
        strokes.push(out);
      }
      cx += g.a * sc;
    }
    return strokes;
  }
}
