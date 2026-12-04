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
  '‘': "'", '’': "'", '‚': ',', '′': "'", '″': '"', ' ': ' ', ' ': ' ', ' ': ' ',
  '…': '...', '•': '-', '‣': '-', '●': '-', '→': '->', '←': '<-', '↔': '<->', '⇒': '=>',
  '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~', '−': '-', '∙': '.', '⋅': '.',
  '√': 'sqrt', 'π': 'pi', '∞': 'infinity', 'Δ': 'delta ', 'θ': 'theta', 'λ': 'lambda',
  'μ': 'mu', 'α': 'alpha', 'β': 'beta', 'σ': 'sigma', 'Σ': 'sum ', '∑': 'sum ', '₃': '3', '₂': '2',
  '₁': '1', '₀': '0', '⁴': '^4', 'ⁿ': '^n', '✓': 'v', '✔': 'v',
};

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
    for (const ch of String(str).replace(/\s+/g, ' ')) {
      if (this.g[ch]) out += ch;
      else if (MAP[ch]) out += MAP[ch];
      else {
        const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
        out += this.g[base] ? base : (ch.trim() ? '' : ' ');
      }
    }
    return out.trim();
  }
  adv(ch, sc) { return ((this.g[ch] || this.g['?']).a) * sc; }
  measure(str, sc) { let w = 0; for (const ch of str) w += this.adv(ch, sc); return w; }

  // Greedy word wrap. Returns [{ text, w }]
  wrap(text, maxW, sc) {
    const words = this.normalize(text).split(' ').filter(Boolean);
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
    for (const ch of str) {
      const g = this.g[ch] || this.g['?'];
      drift += rand(-0.25, 0.25) * jitter; drift *= 0.85;
      const k = sc * (1 + rand(-0.035, 0.035) * jitter);
      const dy = drift + (cx - x) * slope;
      for (const s of g.s) {
        const out = [];
        for (let i = 0; i < s.length; i += 2) {
          out.push(cx + s[i] * k + rand(-0.25, 0.25) * jitter, y + dy - s[i + 1] * k + rand(-0.25, 0.25) * jitter);
        }
        strokes.push(out);
      }
      cx += g.a * sc;
    }
    return strokes;
  }
}
