// Real textbook diagrams: find an openly licensed diagram on Wikimedia Commons and convert its SVG
// into Inkwell ink — outlines as pen strokes, fills as hatching (darker = denser), hidden lines removed,
// and the original labels turned into anchor points so Inkwell can write its own labels.
// Pure JS (no DOM), so it runs both in the browser and on the server.
import { parsePath, hatchPolygon } from './svgpath.js';

// ---------------------------------------------------------------- Wikimedia Commons search

const API = 'https://commons.wikimedia.org/w/api.php';
const OK_LICENSE = /^(public domain|pd|cc0|cc[ -]?by(-sa)?([ -][\d.]+)?( [a-z]+)?$|gfdl)/i;
const words = s => String(s).toLowerCase().replace(/\.svg$/, '').split(/[^a-z0-9]+/).filter(w => w.length > 2);

const sleep = ms => new Promise(res => setTimeout(res, ms));
// Fetch with back-off: Wikimedia answers 429 when asked too often.
// Never waits past `deadline` (ms timestamp): a learner should not sit waiting for a picture.
async function politeFetch(url, fetchFn, headers, deadline = Infinity, tries = 3) {
  for (let i = 0; i < tries; i++) {
    if (Date.now() > deadline) return null;
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl && setTimeout(() => ctrl.abort(), Math.max(500, Math.min(8000, deadline - Date.now())));
      const r = await fetchFn(url, { headers, ...(ctrl ? { signal: ctrl.signal } : {}) });
      clearTimeout(timer);
      if (r.status !== 429 && r.status !== 503) return r;
      const wait = Math.min(4, +r.headers.get('retry-after') || 1.5 * (i + 1)) * 1000;
      if (Date.now() + wait > deadline) return null;
      await sleep(wait);
    } catch { if (Date.now() + 800 > deadline) return null; await sleep(800); }
  }
  return null;
}
async function getJSON(url, fetchFn, headers, deadline) {
  const r = await politeFetch(url, fetchFn, headers, deadline);
  const t = r ? await r.text() : '';
  if (r?.ok && t.startsWith('{')) return JSON.parse(t);
  throw new Error('Wikimedia Commons did not answer');
}

// Returns licensed SVG diagrams for a topic, best first.
export async function searchCommons(query, { fetchFn = fetch, headers = {}, exclude = [], deadline = Infinity } = {}) {
  const q = `${query} diagram filetype:drawing`;
  const url = `${API}?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrnamespace=6&gsrlimit=40`
    + `&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiextmetadatafilter=LicenseShortName|Artist|LicenseUrl&format=json&origin=*`;
  const data = await getJSON(url, fetchFn, headers, deadline);
  const qw = new Set(words(query));
  // Every key word of the topic must appear in the file name ("suspension" alone must not match a bridge
  // when the topic is "car suspension").
  const stem = w => w.replace(/(ies|es|s)$/, '');
  const GENERIC = new Set(['human', 'the', 'and', 'diagram', 'parts', 'part', 'structure', 'anatomy', 'labelled', 'labeled', 'how', 'works', 'work', 'system', 'simple', 'basic']);
  const need = [...qw].filter(w => !GENERIC.has(w)).map(stem);
  const out = [];
  for (const p of Object.values(data.query?.pages || {})) {
    const ii = p.imageinfo?.[0];
    if (!ii || ii.mime !== 'image/svg+xml' || ii.size < 3000 || ii.size > 1600000) continue;
    const title = p.title.replace(/^File:/, '');
    if (exclude.includes(title)) continue;
    const meta = ii.extmetadata || {};
    const strip = v => String(v?.value || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const license = strip(meta.LicenseShortName);
    if (!OK_LICENSE.test(license)) continue;
    const tw = words(title);
    const have = new Set(tw.map(stem));
    if (need.length && !need.every(w => have.has(w))) continue;
    let score = 20 - (p.index || 0) * 0.5;
    score += tw.filter(w => qw.has(w)).length * 4;
    if (/(^|[-_ (])en([)._ -]|$)|english/i.test(title)) score += 8;
    // labels in another language
    if (/(^|[-_ (])(ar|fa|eo|es|fr|de|it|pt|ru|rus|zh|zh-hans|zh-hant|zh-tw|ja|ko|hi|bn|ta|te|ml|mr|pa|gu|kn|ur|tr|pl|nl|sv|no|nb|da|fi|cs|sk|hu|ro|el|he|uk|vi|id|ms|th|ca|gl|eu|hr|sr|sl|bg|lt|lv|et|is|ga|cy|az|kk|ka|hy|sq|mk|bs|af|sw|be|lmo|su|ast|oc|la)([-_ .)0-9]|$)/i.test(title.replace(/\.svg$/i, ' ')) || /farsi|persian|arabic|spanish|french|german|russian|chinese|hindi|italian|portuguese/i.test(title)) score -= 16;
    if (/diagram|labell?ed|anatomy|structure|cross.?section|parts/i.test(title)) score += 2;
    if (/numlabel|numbered|numbers|blank|unlabell?ed|no.?text|without.?text|\bclean\b|map|flag|logo|icon|simple/i.test(title)) score -= 10;
    // Any other short language code at the end ("… syc.svg", "…-pt-br.svg") means labels in another language.
    const tail = title.replace(/\.svg$/i, '').match(/[-_ (]([a-z]{2,3})(?:[-_][a-z]{2,4})?\)?$/i);
    if (tail && !/^(en|svg|art|map|png|new|old|big|alt)$/i.test(tail[1])) score -= 12;
    out.push({ title, url: ii.url.split('?')[0], page: ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title)}`,
      size: ii.size, license, licenseUrl: strip(meta.LicenseUrl), author: strip(meta.Artist).slice(0, 120), score });
  }
  return out.sort((a, b) => b.score - a.score);
}

// Finds, downloads and converts the best diagram. Returns the converted diagram or null.
// Prefers diagrams with real text labels (so Inkwell can write its own), and avoids ones whose
// lettering was turned into drawn shapes (it would be redrawn as blotchy ink).
// Does a label the AI wants ("Right atrium") name a part of this diagram? Direction and size words
// (left, right, upper…) don't count on their own, so "Right atrium" never matches "Right lung".
// Finds, downloads and converts the best diagram. Returns the converted diagram or null.
// Prefers diagrams with real text labels (so Inkwell can write its own), and avoids ones whose
// lettering was turned into drawn shapes (it would be redrawn as blotchy ink).
// Does a label the AI wants ("Right atrium") name a part of this diagram? Direction and size words
// (left, right, upper…) don't count on their own, so "Right atrium" never matches "Right lung".
const GENERIC = new Set(['left', 'right', 'upper', 'lower', 'top', 'bottom', 'front', 'back', 'inner', 'outer', 'middle', 'main', 'small', 'large', 'big', 'the', 'and', 'of', 'part', 'side']);
const lwords = t => String(t).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
const stemW = w => w.replace(/(ies|es|s)$/, '');
export function labelScore(want, part) {
  const a = lwords(want).join(' '), b = lwords(part).join(' ');
  if (!a || !b) return 0;
  if (a === b) return 10;
  const wa = lwords(want).map(stemW), wb = new Set(lwords(part).map(stemW));
  const key = wa.filter(w => !GENERIC.has(w) && w.length > 2);
  const hits = key.filter(w => wb.has(w)).length;
  if (!hits) return 0;                                    // only shared words like "left" or "right"
  const sideA = wa.filter(w => GENERIC.has(w)), sideB = lwords(part).map(stemW).filter(w => GENERIC.has(w));
  if (sideA.some(w => ['left', 'right'].includes(w)) && sideB.some(w => ['left', 'right'].includes(w)) && !sideA.some(w => sideB.includes(w))) return 0; // left vs right
  if (hits < key.length && !wb.has(key.at(-1))) return 0;  // "pulmonary artery" is not "pulmonary valve": the kind of part must agree
  return hits === key.length ? 6 + hits : 2 + hits;
}
export function bestPart(want, parts) {
  let best = null, bs = 0;
  for (const p of parts || []) { const sc = labelScore(want, p.name); if (sc > bs) { bs = sc; best = p; } }
  return bs >= 3 ? best : null;
}
// How well a diagram suits a lesson: the share of the wanted parts it labels, plus how richly labelled it is.
export function diagramFit(d, want = []) {
  const english = (d.parts || []).filter(p => /^[a-z][a-z ()'-]+$/i.test(p.name) && /[aeiou]/i.test(p.name)).length;
  const matched = want.length ? want.filter(w => bestPart(w, d.parts)).length / want.length : 0;
  return { english, matched, score: matched * 10 + Math.min(english, 14) * 0.5 };
}

// Finds, downloads and converts the best diagram for a topic. Several candidates are compared and the
// one that labels the most of the parts the lesson explains wins (then the most richly labelled).
// Diagrams whose lettering was turned into drawn shapes are avoided (they redraw as blotchy ink).
export async function findDiagram(query, { fetchFn = fetch, headers = {}, exclude = [], maxTries = 9, timeLimit = 12000, want = [] } = {}) {
  const deadline = Date.now() + timeLimit;
  const cands = await searchCommons(query, { fetchFn, headers, exclude, deadline });
  let best = null, bestScore = -1, busy = false, good = 0;
  const pool = cands.slice(0, maxTries);
  const tryOne = async c => {
    try {
      const r = await politeFetch(c.url, fetchFn, headers, deadline);
      if (!r) { busy = true; return; }
      if (!r.ok) return;
      const d = convertSvg(await r.text());
      if (!d || d.strokes.length < 8 || d.stats.letterShapes) return;
      const fit = diagramFit(d, want);
      if (fit.english >= 3) good++;
      // Search order breaks ties, so an equally good file that ranked higher wins.
      const score = fit.score + (fit.english >= 3 ? 3 : 0) - pool.indexOf(c) * 0.01;
      if (score > bestScore) { bestScore = score; best = { ...d, fit, source: { title: c.title, page: c.page, license: c.license, licenseUrl: c.licenseUrl, author: c.author } }; }
    } catch { /* try the next one */ }
  };
  // Three at a time, stopping once a diagram covers most of the lesson's parts and is well labelled.
  for (let i = 0; i < pool.length; i += 3) {
    if (Date.now() > deadline) { busy = true; break; }
    await Promise.all(pool.slice(i, i + 3).map(tryOne));
    if (best && ((want.length && best.fit.matched >= 0.75 && best.fit.english >= 5) || (!want.length && good >= 2))) break;
  }
  if (best) delete best.fit;
  // Throttled or out of time: say so, so callers retry later instead of remembering "nothing found".
  if (!best && busy) throw new Error('Wikimedia Commons is busy');
  return best;
}

// ---------------------------------------------------------------- tiny XML parser

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);

export function parseXML(src) {
  src = src.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[^[>]*(\[[\s\S]*?\])?\s*>/i, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c) => c.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
  const root = { tag: '#root', attrs: {}, kids: [] }, stack = [root];
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined) { if (m[5].trim()) top.kids.push({ tag: '#text', text: decode(m[5]) }); continue; }
    if (m[1]) { // closing tag
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === m[2]) { stack.length = i; break; }
      continue;
    }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decode(a[3] ?? a[4] ?? '');
    const el = { tag: m[2].replace(/^svg:/, ''), attrs, kids: [] };
    top.kids.push(el);
    if (!m[4]) stack.push(el);
  }
  return root;
}

// ---------------------------------------------------------------- styles, colours, transforms

const NAMED = { black: '#000', white: '#fff', red: '#f00', green: '#008000', blue: '#00f', gray: '#808080', grey: '#808080', yellow: '#ff0', orange: '#ffa500', purple: '#800080', brown: '#a52a2a', pink: '#ffc0cb', silver: '#c0c0c0', navy: '#000080', maroon: '#800000', olive: '#808000', teal: '#008080', aqua: '#0ff', lime: '#0f0', fuchsia: '#f0f' };
function luminance(c, grads) {
  if (!c || c === 'none' || c === 'transparent') return null;
  c = c.trim().toLowerCase();
  const u = c.match(/url\(\s*['"]?#([^)'"]+)/);
  if (u) return grads.get(u[1]) ?? 0.7;
  if (NAMED[c]) c = NAMED[c];
  let r, g, b;
  if (c[0] === '#') {
    const h = c.slice(1);
    [r, g, b] = h.length >= 6 ? [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) : [0, 1, 2].map(i => parseInt(h[i] + h[i], 16));
  } else {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return 0.5;
    [r, g, b] = m[1].split(',').map(v => (v.includes('%') ? parseFloat(v) * 2.55 : parseFloat(v)));
  }
  if ([r, g, b].some(v => isNaN(v))) return 0.5;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function parseCss(text) {
  const rules = [];
  for (const m of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const decl = Object.fromEntries(m[2].split(';').map(d => d.split(':').map(s => s.trim())).filter(d => d[0] && d[1] !== undefined));
    for (const sel of m[1].split(',').map(s => s.trim())) rules.push([sel, decl]);
  }
  return rules;
}

const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
function parseTransform(t) {
  let m = [1, 0, 0, 1, 0, 0];
  for (const [, fn, args] of String(t || '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = (args.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number);
    let n = [1, 0, 0, 1, 0, 0];
    if (fn === 'matrix' && v.length === 6) n = v;
    else if (fn === 'translate') n = [1, 0, 0, 1, v[0] || 0, v[1] || 0];
    else if (fn === 'scale') n = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0];
    else if (fn === 'rotate') {
      const a = ((v[0] || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), cx = v[1] || 0, cy = v[2] || 0;
      n = [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
    } else if (fn === 'skewX') n = [1, 0, Math.tan(((v[0] || 0) * Math.PI) / 180), 1, 0, 0];
    else if (fn === 'skewY') n = [1, Math.tan(((v[0] || 0) * Math.PI) / 180), 0, 1, 0, 0];
    m = mul(m, n);
  }
  return m;
}
const apply = (m, pts) => { const o = new Array(pts.length); for (let i = 0; i < pts.length; i += 2) { o[i] = m[0] * pts[i] + m[2] * pts[i + 1] + m[4]; o[i + 1] = m[1] * pts[i] + m[3] * pts[i + 1] + m[5]; } return o; };
const scaleOf = m => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;

// ---------------------------------------------------------------- geometry helpers

function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) { if (pts[i] < x0) x0 = pts[i]; if (pts[i] > x1) x1 = pts[i]; if (pts[i + 1] < y0) y0 = pts[i + 1]; if (pts[i + 1] > y1) y1 = pts[i + 1]; }
  return [x0, y0, x1, y1];
}
function polyArea(p) { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += (p[j] - p[i]) * (p[j + 1] + p[i + 1]); return Math.abs(a / 2); }
function inPoly(x, y, p) {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  return c;
}
// Ramer–Douglas–Peucker on a flat polyline.
function simplify(p, tol) {
  const n = p.length / 2;
  if (n <= 2) return p;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1, bd = tol * tol;
    const ax = p[a * 2], ay = p[a * 2 + 1], dx = p[b * 2] - ax, dy = p[b * 2 + 1] - ay, L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      let t = L ? ((p[i * 2] - ax) * dx + (p[i * 2 + 1] - ay) * dy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + t * dx - p[i * 2], ey = ay + t * dy - p[i * 2 + 1], d = ex * ex + ey * ey;
      if (d > bd) { bd = d; best = i; }
    }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(p[i * 2], p[i * 2 + 1]);
  return o;
}
// Parts of a polyline not covered by any of the given filled polygons (painter's algorithm).
function visibleParts(line, covers) {
  if (!covers.length) return [line];
  const out = [];
  let cur = [];
  const hidden = (x, y) => covers.some(c => x >= c.b[0] && x <= c.b[2] && y >= c.b[1] && y <= c.b[3] && inPoly(x, y, c.p));
  for (let i = 0; i < line.length; i += 2) {
    // sample long segments so partial cover is detected
    const steps = i ? Math.max(1, Math.ceil(Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]) / 3)) : 1;
    for (let k = 1; k <= steps; k++) {
      const x = i ? line[i - 2] + ((line[i] - line[i - 2]) * k) / steps : line[i], y = i ? line[i - 1] + ((line[i + 1] - line[i - 1]) * k) / steps : line[i + 1];
      if (hidden(x, y)) { if (cur.length >= 4) out.push(cur); cur = []; }
      else cur.push(x, y);
      if (!i) break;
    }
  }
  if (cur.length >= 4) out.push(cur);
  return out;
}

// ---------------------------------------------------------------- SVG -> ink

const SKIP = new Set(['defs', 'clipPath', 'mask', 'symbol', 'pattern', 'marker', 'metadata', 'title', 'desc', 'namedview', 'sodipodi:namedview', 'linearGradient', 'radialGradient', 'filter', 'style', 'script', 'foreignObject']);

export function convertSvg(svgText, { width = 1000 } = {}) {
  const root = parseXML(svgText);
  const svg = (function find(n) { if (n.tag === 'svg') return n; for (const k of n.kids || []) { const f = find(k); if (f) return f; } return null; })(root);
  if (!svg) return null;
  const ids = new Map(), css = [], grads = new Map();
  (function index(n) {
    if (n.attrs?.id) ids.set(n.attrs.id, n);
    if (n.tag === 'style') css.push(...parseCss(n.kids.map(k => k.text || '').join('')));
    for (const k of n.kids || []) index(k);
  })(svg);
  // gradients: average stop brightness (follows xlink:href chains)
  const gradLum = (g, depth = 0) => {
    const stops = (g.kids || []).filter(k => k.tag === 'stop');
    if (!stops.length && depth < 4) { const ref = ids.get((g.attrs['xlink:href'] || g.attrs.href || '').slice(1)); return ref ? gradLum(ref, depth + 1) : 0.7; }
    const ls = stops.map(s => luminance(s.attrs['stop-color'] || (s.attrs.style || '').match(/stop-color:\s*([^;]+)/)?.[1] || '#000', new Map())).filter(v => v != null);
    return ls.length ? ls.reduce((a, b) => a + b, 0) / ls.length : 0.7;
  };
  for (const [id, n] of ids) if (/Gradient$/.test(n.tag)) grads.set(id, gradLum(n));

  const styleOf = (n, inherited) => {
    const s = { ...inherited };
    const set = (k, v) => { if (v != null && v !== '' && v !== 'inherit') s[k.trim()] = String(v).trim(); };
    for (const k of ['fill', 'stroke', 'stroke-width', 'display', 'visibility', 'opacity', 'fill-opacity', 'font-size', 'text-anchor']) set(k, n.attrs[k]);
    for (const cls of String(n.attrs.class || '').split(/\s+/).filter(Boolean)) for (const [sel, decl] of css) if (sel === '.' + cls || sel === `${n.tag}.${cls}`) for (const k in decl) set(k, decl[k]);
    for (const d of String(n.attrs.style || '').split(';')) { const i = d.indexOf(':'); if (i > 0) set(d.slice(0, i), d.slice(i + 1)); }
    return s;
  };

  const vb = (svg.attrs.viewBox || '').split(/[\s,]+/).map(Number);
  const diag = vb.length === 4 && vb[2] > 0 ? Math.hypot(vb[2], vb[3]) : 1500;
  const step = Math.max(0.5, diag / 900);
  const shapes = [], texts = [];

  const geometry = (n, m) => {
    const a = n.attrs, f = k => parseFloat(a[k]) || 0;
    const subs = [];
    if (n.tag === 'path') for (const s of parsePath(a.d, step)) subs.push({ pts: s.pts, closed: s.closed });
    else if (n.tag === 'rect') { const x = f('x'), y = f('y'), w = f('width'), h = f('height'); if (w && h) subs.push({ pts: [x, y, x + w, y, x + w, y + h, x, y + h, x, y], closed: true }); }
    else if (n.tag === 'circle' || n.tag === 'ellipse') {
      const cx = f('cx'), cy = f('cy'), rx = n.tag === 'circle' ? f('r') : f('rx'), ry = n.tag === 'circle' ? f('r') : f('ry');
      if (rx && ry) { const p = []; const k = Math.max(16, Math.min(96, Math.ceil((rx + ry) / step))); for (let i = 0; i <= k; i++) p.push(cx + Math.cos((i / k) * 2 * Math.PI) * rx, cy + Math.sin((i / k) * 2 * Math.PI) * ry); subs.push({ pts: p, closed: true }); }
    } else if (n.tag === 'line') subs.push({ pts: [f('x1'), f('y1'), f('x2'), f('y2')], closed: false });
    else if (n.tag === 'polyline' || n.tag === 'polygon') {
      const v = (a.points || '').match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi)?.map(Number) || [];
      if (v.length >= 4) subs.push({ pts: n.tag === 'polygon' ? [...v.slice(0, v.length - (v.length % 2)), v[0], v[1]] : v.slice(0, v.length - (v.length % 2)), closed: n.tag === 'polygon' });
    }
    return subs.map(s => ({ pts: apply(m, s.pts), closed: s.closed }));
  };

  const walk = (n, m, st, depth = 0) => {
    if (depth > 40 || SKIP.has(n.tag)) return;
    const s = styleOf(n, st);
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return;
    const mm = n.attrs.transform ? mul(m, parseTransform(n.attrs.transform)) : m;
    if (n.tag === 'text') {
      const content = (function collect(k) { return k.tag === '#text' ? k.text : (k.kids || []).map(collect).join(' '); })(n).replace(/\s+/g, ' ').trim();
      if (!content) return;
      const first = (function firstPos(k) { if (k.attrs && (k.attrs.x || k.attrs.y)) return k.attrs; for (const c of k.kids || []) { const r = firstPos(c); if (r) return r; } return null; })(n) || {};
      const fsRaw = (s['font-size'] || '').match(/[\d.]+/);
      const fsz = (fsRaw ? parseFloat(fsRaw[0]) : 12) * scaleOf(mm);
      const [x, y] = apply(mm, [parseFloat(String(first.x).split(/[\s,]/)[0]) || 0, parseFloat(String(first.y).split(/[\s,]/)[0]) || 0]);
      const w = content.length * fsz * 0.52, anchor = s['text-anchor'];
      texts.push({ text: content, x: anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x, y, size: fsz, w });
      return;
    }
    if (n.tag === 'switch') {
      // Multi-language diagrams: use the English version (or the language-neutral one).
      const kids = (n.kids || []).filter(k => k.tag !== '#text');
      const pick = kids.find(k => /(^|[\s,])en([-_\s,]|$)/i.test(k.attrs?.systemLanguage || '')) || kids.find(k => !k.attrs?.systemLanguage) || kids[0];
      if (pick) walk(pick, mm, s, depth + 1);
      return;
    }
    if (n.tag === 'use') {
      const ref = ids.get((n.attrs['xlink:href'] || n.attrs.href || '').slice(1));
      if (ref) walk({ ...ref, attrs: { ...ref.attrs, id: undefined } }, mul(mm, [1, 0, 0, 1, parseFloat(n.attrs.x) || 0, parseFloat(n.attrs.y) || 0]), s, depth + 1);
      return;
    }
    if (['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'].includes(n.tag)) {
      const fillLum = parseFloat(s['fill-opacity']) === 0 ? null : luminance(s.fill ?? '#000', grads);
      const strokeOn = s.stroke && s.stroke !== 'none';
      const sw = (parseFloat(s['stroke-width']) || 1) * scaleOf(mm);
      for (const g of geometry(n, mm)) shapes.push({ ...g, fill: ['line', 'polyline'].includes(n.tag) || (n.tag === 'path' && !g.closed) ? null : fillLum, stroke: strokeOn, sw });
      return;
    }
    for (const k of n.kids || []) walk(k, mm, s, depth + 1);
  };
  walk(svg, [1, 0, 0, 1, 0, 0], { fill: '#000' });
  if (!shapes.length) return null;

  // Labels: a text box plus a thin open line touching it is a label with a pointer.
  const medianText = texts.length ? texts.map(t => t.size).sort((a, b) => a - b)[Math.floor(texts.length / 2)] : 12;
  const labels = texts.filter(t => t.size <= medianText * 1.6 && t.text.length <= 48 && /[a-z]/i.test(t.text));
  const near = (x, y, t, pad) => x >= t.x - pad && x <= t.x + t.w + pad && y >= t.y - t.size - pad && y <= t.y + pad * 0.6;
  let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
  for (const sh of shapes) { const b = bbox(sh.pts); sh.bb = b; gx0 = Math.min(gx0, b[0]); gy0 = Math.min(gy0, b[1]); gx1 = Math.max(gx1, b[2]); gy1 = Math.max(gy1, b[3]); }
  const maxLeader = Math.hypot(gx1 - gx0, gy1 - gy0) * 0.45;
  const parts = [];
  for (const t of labels) {
    const pad = Math.max(t.size * 0.9, 4);
    let best = null;
    for (const sh of shapes) {
      if (sh.leader || (sh.fill != null && sh.closed) || sh.closed) continue;
      if (Math.hypot(sh.bb[2] - sh.bb[0], sh.bb[3] - sh.bb[1]) > maxLeader) continue; // pointers are short lines
      const n = sh.pts.length;
      const ends = [[sh.pts[0], sh.pts[1], sh.pts[n - 2], sh.pts[n - 1]], [sh.pts[n - 2], sh.pts[n - 1], sh.pts[0], sh.pts[1]]];
      for (const [ax, ay, bx, by] of ends) if (near(ax, ay, t, pad) && Math.hypot(bx - ax, by - ay) > t.size * 0.8) { best = { sh, x: bx, y: by }; break; }
      if (best) break;
    }
    if (best) { best.sh.leader = true; parts.push({ name: t.text, x: best.x, y: best.y }); }
    else parts.push({ name: t.text, x: t.x + t.w / 2, y: t.y - t.size * 0.35, direct: true });
  }
  // A label without a pointer marks its part by sitting on it or next to it. Written inside a shape
  // (e.g. "Left ventricle" in the chamber) it points at that spot; written in empty space beside a
  // part, it points at the nearest line of the drawing instead of at blank paper.
  const inside = (x, y, pts) => { let c = false; for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) { const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) c = !c; } return c; };
  const solid = shapes.filter(sh => !sh.leader && sh.pts.length >= 6);
  for (const pt of parts) {
    if (!pt.direct) continue;
    if (solid.some(sh => sh.closed && sh.bb[0] <= pt.x && pt.x <= sh.bb[2] && sh.bb[1] <= pt.y && pt.y <= sh.bb[3] && inside(pt.x, pt.y, sh.pts))) continue;
    let bd = Infinity, bx = pt.x, by = pt.y;
    for (const sh of solid) {
      if (sh.bb[0] - bd > pt.x || sh.bb[2] + bd < pt.x || sh.bb[1] - bd > pt.y || sh.bb[3] + bd < pt.y) continue;
      for (let i = 0; i < sh.pts.length; i += 2) { const d = Math.hypot(sh.pts[i] - pt.x, sh.pts[i + 1] - pt.y); if (d < bd) { bd = d; bx = sh.pts[i]; by = sh.pts[i + 1]; } }
    }
    if (bd < maxLeader * 0.5) { pt.x = bx; pt.y = by; pt.snapped = true; }
  }

  // Drawn shapes (without the old labels' pointers), cropped to their bounds.
  const drawn = shapes.filter(s => !s.leader);
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const s of drawn) { const b = bbox(s.pts); s.b = b; bx0 = Math.min(bx0, b[0]); by0 = Math.min(by0, b[1]); bx1 = Math.max(bx1, b[2]); by1 = Math.max(by1, b[3]); }
  const fullArea = (bx1 - bx0) * (by1 - by0);
  // drop a page-sized light background
  const content = drawn.filter(s => !(s.closed && s.fill != null && s.fill > 0.85 && (s.b[2] - s.b[0]) * (s.b[3] - s.b[1]) > fullArea * 0.85));
  if (content.length !== drawn.length) {
    bx0 = by0 = Infinity; bx1 = by1 = -Infinity;
    for (const s of content) { bx0 = Math.min(bx0, s.b[0]); by0 = Math.min(by0, s.b[1]); bx1 = Math.max(bx1, s.b[2]); by1 = Math.max(by1, s.b[3]); }
  }
  const k = width / Math.max(1, bx1 - bx0), H = Math.round((by1 - by0) * k);
  const N = p => { const o = new Array(p.length); for (let i = 0; i < p.length; i += 2) { o[i] = (p[i] - bx0) * k; o[i + 1] = (p[i + 1] - by0) * k; } return o; };
  const medSw = content.filter(s => s.stroke).map(s => s.sw * k).sort((a, b) => a - b)[Math.floor(content.filter(s => s.stroke).length / 2)] || 2;

  const items = content.map(s => {
    const p = N(s.pts);
    return { p, b: bbox(p), closed: s.closed, fill: s.fill, stroke: s.stroke, w: s.stroke ? Math.max(0.5, Math.min(2.2, (s.sw * k) / medSw)) : 0.7 };
  }).filter(s => (s.b[2] - s.b[0]) + (s.b[3] - s.b[1]) > 1.5);

  // Opaque fills hide what is drawn underneath them.
  const covers = items.map((s, i) => (s.closed && s.fill != null && polyArea(s.p) > 4 ? { p: s.p, b: s.b, i } : null)).filter(Boolean);
  const coversAbove = i => covers.filter(c => c.i > i);
  const strokes = [], hatch = [];
  const tol = 0.7;
  items.forEach((s, i) => {
    const above = coversAbove(i).filter(c => c.b[0] <= s.b[2] && c.b[2] >= s.b[0] && c.b[1] <= s.b[3] && c.b[3] >= s.b[1]);
    // outline: every visible shape gets a pen outline (fills become line art)
    for (const vis of visibleParts(s.p, above)) {
      const q = simplify(vis, tol);
      if (q.length >= 4) strokes.push([Math.round(s.w * 10) / 10, ...q.map(v => Math.round(v * 10) / 10)]);
    }
    // shading from the fill colour
    // Light, sparse shading like a textbook plate: only darker tones are hatched.
    if (s.closed && s.fill != null && s.fill < 0.62) {
      const area = polyArea(s.p);
      if (area > fullArea * k * k * 0.6 && s.fill < 0.15) return; // huge dark backgrounds
      if (area < 60) return;
      const gap = 9 + s.fill * 16;
      const angles = s.fill < 0.12 ? [45, -45] : [45];
      for (const a of angles) for (const l of hatchPolygon(s.p, gap, a)) for (const vis of visibleParts(l, above)) hatch.push(vis.slice(0, 2).concat(vis.slice(-2)).map(v => Math.round(v * 10) / 10));
    }
  });
  const ptsCount = strokes.reduce((a, s) => a + s.length, 0);
  const tiny = items.filter(s => s.closed && s.fill != null && s.fill < 0.4 && !s.stroke && Math.hypot(s.b[2] - s.b[0], s.b[3] - s.b[1]) < width * 0.018).length;
  return {
    v: 1, w: width, h: H, strokes, hatch,
    parts: parts.map(p => ({ name: p.name, x: Math.round((p.x - bx0) * k), y: Math.round((p.y - by0) * k), ...(p.direct ? { direct: true } : {}) }))
      .filter(p => p.x > -50 && p.y > -50 && p.x < width + 50 && p.y < H + 50),
    stats: { shapes: items.length, strokes: strokes.length, points: ptsCount / 2, hatch: hatch.length, labels: parts.length, tiny, letterShapes: tiny > 120 && parts.length < 3 },
  };
}
