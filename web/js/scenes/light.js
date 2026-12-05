// Ray diagrams for light, as school textbooks draw them: reflection at a plane mirror, refraction through a
// rectangular glass block, a convex lens bringing parallel rays to the principal focus, a concave lens
// spreading them as if from the focus, and a prism splitting white light into a spectrum. Ray directions are
// computed with the law of reflection and Snell's law, so every angle is right. Coordinates: about 240 x 170.

const RAD = Math.PI / 180;
const f = v => Math.round(v * 10) / 10;
const L = (...p) => { let d = `M ${f(p[0])} ${f(p[1])}`; for (let i = 2; i < p.length; i += 2) d += ` L ${f(p[i])} ${f(p[i + 1])}`; return { d }; };
// Dashed straight line.
function dash(x1, y1, x2, y2, on = 4, off = 3) {
  const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  let d = '';
  for (let t = 0; t < len; t += on + off) { const e = Math.min(len, t + on); d += `M ${f(x1 + ux * t)} ${f(y1 + uy * t)} L ${f(x1 + ux * e)} ${f(y1 + uy * e)} `; }
  return { d: d.trim() };
}
// Arrowhead with its tip at (x, y) pointing along (dx, dy).
function head(x, y, dx, dy, len = 7) {
  const a = Math.atan2(dy, dx);
  const p = s => [x - Math.cos(a + s * 26 * RAD) * len, y - Math.sin(a + s * 26 * RAD) * len];
  return L(...p(-1), x, y, ...p(1));
}
// A ray from a to b with an arrow part-way along it (at fraction t).
function ray(a, b, t = 0.55, w = 1) {
  const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
  return [{ ...L(a[0], a[1], b[0], b[1]), w }, { ...head(x, y, b[0] - a[0], b[1] - a[1]), w }];
}
const along = (a, b, t) => [f(a[0] + (b[0] - a[0]) * t), f(a[1] + (b[1] - a[1]) * t)];
// Small handwritten-style letters used as marks on the drawing (F, O, i, r).
const LETTERS = {
  F: (x, y) => ({ d: `M ${x - 2.5} ${y + 5} L ${x - 2.5} ${y - 5} L ${x + 3} ${y - 5} M ${x - 2.5} ${y} L ${x + 2} ${y}` }),
  O: (x, y) => ({ shape: 'ellipse', x, y, rx: 3, ry: 4.5 }),
  i: (x, y) => [{ d: `M ${x} ${y - 1} L ${x} ${y + 4}` }, { shape: 'circle', x, y: y - 4, r: 0.6 }],
  r: (x, y) => ({ d: `M ${x - 1.5} ${y - 2} L ${x - 1.5} ${y + 4} M ${x - 1.5} ${y} Q ${x - 1} ${y - 2.5} ${x + 2.5} ${y - 2}` }),
};
const mark = (ch, x, y) => [LETTERS[ch](x, y)].flat();
// Snell's law: unit direction d meeting a surface with unit normal n (pointing into the new medium).
function refract([dx, dy], [nx, ny], n1, n2) {
  if (dx * nx + dy * ny < 0) { nx = -nx; ny = -ny; }
  const cosi = dx * nx + dy * ny, eta = n1 / n2, k = Math.max(0, 1 - eta * eta * (1 - cosi * cosi));
  // t = eta*d + (sqrt(k) - eta*cos i) * n, with n oriented along the ray
  const s = Math.sqrt(k) - eta * cosi, tx = eta * dx + s * nx, ty = eta * dy + s * ny, m = Math.hypot(tx, ty);
  return [tx / m, ty / m];
}
const unit = (x, y) => { const m = Math.hypot(x, y); return [x / m, y / m]; };
// Where the line p + t*d meets the segment a-b (as a point), or null.
function hit(p, d, a, b) {
  const ex = b[0] - a[0], ey = b[1] - a[1], den = d[0] * ey - d[1] * ex;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / den;
  return [p[0] + d[0] * t, p[1] + d[1] * t];
}
const arcAt = (x, y, r, from, to) => ({ shape: 'arc', x, y, r, from, to });

const SETUPS = {
  reflection(S, A) {
    const O = [115, 140], i = 40, len = 112;
    // plane mirror (silvered back hatched underneath)
    S.push({ ...L(28, 140, 202, 140), w: 2.2 });
    for (let x = 32; x <= 200; x += 9) S.push(L(x, 140, x - 6, 147));
    S.push(dash(115, 140, 115, 30));
    const src = [O[0] - len * Math.sin(i * RAD), O[1] - len * Math.cos(i * RAD)];
    const out = [O[0] + len * Math.sin(i * RAD), O[1] - len * Math.cos(i * RAD)];
    S.push(...ray(src, O), ...ray(O, out, 0.5));
    // equal angles: incidence (left of the normal) and reflection (right of it)
    S.push(arcAt(115, 140, 30, -90 - i, -90), arcAt(115, 140, 30, -90, -90 + i));
    S.push(...mark('i', 106, 98), ...mark('r', 124, 98));
    S.push(...mark('O', 115, 156));
    const m = a => [f(115 + 30 * Math.cos(a * RAD)), f(140 + 30 * Math.sin(a * RAD))];
    Object.assign(A, {
      'Incident ray': along(src, O, 0.3), 'Reflected ray': along(O, out, 0.7), Normal: [115, 40], Mirror: [60, 140],
      'Angle of incidence': m(-90 - i / 2), 'Angle of reflection': m(-90 + i / 2), 'Point of incidence': [115, 140],
    });
    return { w: 230, h: 165, labels: ['Incident ray', 'Reflected ray', 'Normal', 'Mirror', 'Angle of incidence', 'Angle of reflection'], title: 'Reflection at a plane mirror' };
  },

  refraction(S, A) {
    const top = 66, bot = 128, x0 = 40, x1 = 192, n = 1.5, i = 45;
    S.push({ shape: 'polygon', points: [[x0, top], [x1, top], [x1, bot], [x0, bot]], w: 1.4 });
    const P = [112, top], d0 = [Math.sin(i * RAD), Math.cos(i * RAD)];
    const src = [P[0] - d0[0] * 62, P[1] - d0[1] * 62];
    const d1 = refract(d0, [0, 1], 1, n);
    const Q = [P[0] + d1[0] * (bot - top) / d1[1], bot];
    const d2 = refract(d1, [0, 1], n, 1);
    const end = [Q[0] + d2[0] * 62, Q[1] + d2[1] * 62];
    S.push(...ray(src, P), ...ray(P, Q, 0.6), ...ray(Q, end, 0.5));
    S.push(dash(P[0], top - 40, P[0], top + 34), dash(Q[0], bot - 34, Q[0], bot + 40));
    const ri = Math.atan2(d1[1], d1[0]) / RAD;  // refracted ray angle on the page
    S.push(arcAt(P[0], P[1], 24, -90 - i, -90), arcAt(P[0], P[1], 28, ri, 90));
    S.push(...mark('i', P[0] - 8, top - 30), ...mark('r', P[0] + 4, top + 36));
    Object.assign(A, {
      'Incident ray': along(src, P, 0.35), 'Refracted ray': along(P, Q, 0.5), 'Emergent ray': along(Q, end, 0.75),
      Normal: [P[0], top - 37], 'Glass block': [x0, 112],
      'Angle of incidence': [f(P[0] + 24 * Math.cos((-90 - i / 2) * RAD)), f(top + 24 * Math.sin((-90 - i / 2) * RAD))],
      'Angle of refraction': [f(P[0] + 28 * Math.cos(((ri + 90) / 2) * RAD)), f(top + 28 * Math.sin(((ri + 90) / 2) * RAD))],
    });
    return { w: 230, h: 175, labels: ['Incident ray', 'Normal', 'Glass block', 'Refracted ray', 'Emergent ray', 'Angle of incidence', 'Angle of refraction'], title: 'Refraction through a glass block' };
  },

  convex_lens(S, A) {
    const cx = 105, ay = 80, F = 175, ys = [56, 68, 92, 104];
    S.push(L(10, ay, 232, ay));
    S.push({ d: `M ${cx} 22 Q ${cx + 18} ${ay} ${cx} 138 Q ${cx - 18} ${ay} ${cx} 22 Z`, w: 1.3 });
    for (const y of ys) {
      S.push(...ray([18, y], [cx, y], 0.5));
      const d = unit(F - cx, ay - y), end = [228, y + d[1] / d[0] * (228 - cx)];
      S.push(...ray([cx, y], end, 0.38));
    }
    S.push({ shape: 'circle', x: F, y: ay, r: 1.8, w: 1.6 }, ...mark('F', F + 1, ay + 12), ...mark('F', 2 * cx - F, ay + 12), { shape: 'circle', x: 2 * cx - F, y: ay, r: 1.8, w: 1.6 });
    // focal length, from the optical centre to F
    S.push(L(cx, 150, F, 150), head(cx, 150, -1, 0, 5), head(F, 150, 1, 0, 5), dash(F, ay + 20, F, 154, 2, 2));
    const t = 0.85, lx = cx - 36 * t * (1 - t), ly = (1 - t) ** 2 * 138 + 2 * t * (1 - t) * ay + t * t * 22;
    const top = unit(F - cx, ay - ys[0]);
    Object.assign(A, {
      Lens: [f(lx), f(ly)], 'Principal axis': [24, ay], 'Principal focus': [F, ay], 'Optical centre': [cx, ay],
      'Parallel rays': [40, ys[0]], 'Refracted ray': [f(cx + top[0] * 35), f(ys[0] + top[1] * 35)], 'Focal length': [140, 150],
    });
    return { w: 240, h: 160, labels: ['Parallel rays', 'Lens', 'Refracted ray', 'Principal focus', 'Principal axis', 'Focal length'], title: 'Convex (converging) lens' };
  },

  concave_lens(S, A) {
    const cx = 130, ay = 80, F = 66, ys = [60, 70, 90, 100];
    S.push(L(10, ay, 232, ay));
    S.push({ d: `M ${cx - 11} 24 L ${cx + 11} 24 Q ${cx + 2} ${ay} ${cx + 11} 136 L ${cx - 11} 136 Q ${cx - 2} ${ay} ${cx - 11} 24 Z`, w: 1.3 });
    let firstOut = null;
    for (const y of ys) {
      S.push(...ray([18, y], [cx, y], 0.5));
      const d = unit(cx - F, y - ay), end = [228, y + d[1] / d[0] * (228 - cx)];
      S.push(...ray([cx, y], end, 0.45));
      S.push(dash(cx, y, F, ay, 3, 3));   // traced back, the rays seem to come from F
      if (!firstOut) firstOut = { d, end };
    }
    S.push({ shape: 'circle', x: F, y: ay, r: 1.8, w: 1.6 }, ...mark('F', F, ay + 12));
    S.push(L(F, 150, cx, 150), head(F, 150, -1, 0, 5), head(cx, 150, 1, 0, 5), dash(F, ay + 20, F, 154, 2, 2));
    Object.assign(A, {
      Lens: [cx - 11, 30], 'Principal axis': [214, ay], 'Principal focus': [F, ay], 'Optical centre': [cx, ay],
      'Parallel rays': [40, ys[0]], 'Diverging rays': [f(cx + firstOut.d[0] * 60), f(ys[0] + firstOut.d[1] * 60)],
      'Rays traced back': along([cx, ys[0]], [F, ay], 0.45), 'Focal length': [98, 150],
    });
    return { w: 240, h: 160, labels: ['Parallel rays', 'Lens', 'Diverging rays', 'Rays traced back', 'Principal focus', 'Principal axis'], title: 'Concave (diverging) lens' };
  },

  prism(S, A) {
    const T = [108, 22], BL = [46, 134], BR = [170, 134];
    S.push({ shape: 'polygon', points: [T, BR, BL], w: 1.3 });
    const P = along(T, BL, 0.55), src = [10, 104];
    const d0 = unit(P[0] - src[0], P[1] - src[1]);
    const nIn = unit(T[1] - BL[1], BL[0] - T[0]);       // normal to the left face
    const nOut = unit(BR[1] - T[1], T[0] - BR[0]);      // normal to the right face
    S.push({ ...L(...src, ...P), w: 1.6 }, { ...head(...along(src, P, 0.55), d0[0], d0[1]), w: 1.6 });
    S.push(dash(P[0] - nIn[0] * 22, P[1] - nIn[1] * 22, P[0] + nIn[0] * 22, P[1] + nIn[1] * 22));
    const screenX = 228, ends = [];
    const idx = [1.40, 1.44, 1.47, 1.50, 1.53, 1.56, 1.60];   // red ... violet (dispersion exaggerated, as textbooks do)
    for (const n of idx) {
      const d1 = refract(d0, nIn, 1, n), Q = hit(P, d1, T, BR);
      const d2 = refract(d1, nOut, n, 1), E = [screenX, Q[1] + d2[1] / d2[0] * (screenX - Q[0])];
      S.push(L(...P, ...Q), L(...Q, ...E));
      ends.push({ Q, E, d2 });
    }
    const red = ends[0], vio = ends[ends.length - 1];
    S.push(head(...along(red.Q, red.E, 0.6), ...red.d2, 6), head(...along(vio.Q, vio.E, 0.6), ...vio.d2, 6));
    S.push({ ...L(screenX, red.E[1] - 14, screenX, vio.E[1] + 14), w: 2 });
    const mid = ends[3];
    Object.assign(A, {
      Prism: [f((BL[0] + BR[0]) / 2 - 20), BL[1]], 'White light': along(src, P, 0.3), Spectrum: [screenX, f(mid.E[1])],
      'Red light': along(red.Q, red.E, 0.85), 'Violet light': along(vio.Q, vio.E, 0.85), Screen: [screenX, f(vio.E[1] + 10)],
      Normal: [f(P[0] + nIn[0] * 17), f(P[1] + nIn[1] * 17)], 'Refracted ray': along(P, mid.Q, 0.5),
    });
    return { w: 240, h: 150, labels: ['White light', 'Prism', 'Red light', 'Violet light', 'Spectrum', 'Screen'], title: 'Dispersion of white light by a prism' };
  },
};

const PICK = [
  ['prism', /prism|spectrum|rainbow|dispers|colou?rs? of (white )?light|vibgyor/i],
  ['concave_lens', /concave|diverging lens/i],
  ['convex_lens', /convex|converging|lens|focus|focal/i],
  ['refraction', /refract|glass block|glass slab|bend(ing)? of light/i],
  ['reflection', /reflect|mirror|incidence/i],
];
function pick(opts) {
  const want = String(opts.setup || opts.variant || opts.type || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (SETUPS[want]) return want;
  for (const [name, re] of PICK) if (re.test(want.replace(/_/g, ' '))) return name;
  const words = [opts.title, opts.topic, opts.caption, ...(Array.isArray(opts.labels) ? opts.labels.map(l => typeof l === 'string' ? l : l?.text) : [])].join(' ');
  for (const [name, re] of PICK) if (re.test(words)) return name;
  return 'reflection';
}

export default {
  name: 'light',
  title: 'Light: ray diagram',
  match: /\b(reflection( of light)?|plane mirrors?|mirrors?|refraction|refracted|glass (block|slab)|lens(es)?|convex|concave|principal focus|focal (point|length)|prisms?|spectrum|rainbow|dispersion|light rays?|ray diagrams?)\b/i,
  parts: ['Incident ray', 'Reflected ray', 'Normal', 'Mirror', 'Angle of incidence', 'Angle of reflection', 'Point of incidence',
    'Glass block', 'Refracted ray', 'Emergent ray', 'Angle of refraction',
    'Lens', 'Principal axis', 'Principal focus', 'Optical centre', 'Parallel rays', 'Diverging rays', 'Rays traced back', 'Focal length',
    'Prism', 'White light', 'Spectrum', 'Red light', 'Violet light', 'Screen'],
  synonyms: {
    'Incident ray': ['incoming ray', 'ray of light', 'light ray', 'incident light'], 'Reflected ray': ['reflected light', 'outgoing ray'],
    Normal: ['normal line', 'the normal', 'perpendicular'], Mirror: ['plane mirror', 'reflecting surface', 'mirror surface'],
    'Angle of incidence': ['i', 'angle i', 'incidence angle'], 'Angle of reflection': ['r', 'angle r', 'reflection angle'], 'Point of incidence': ['o', 'point o'],
    'Glass block': ['glass slab', 'glass', 'rectangular block', 'block', 'medium'], 'Refracted ray': ['ray in glass', 'refracted light', 'converging rays', 'bent ray'],
    'Emergent ray': ['emerging ray', 'outgoing ray', 'emergent light'], 'Angle of refraction': ['r', 'angle r', 'refraction angle'],
    Lens: ['convex lens', 'concave lens', 'converging lens', 'diverging lens', 'glass lens'], 'Principal axis': ['axis', 'optical axis', 'main axis'],
    'Principal focus': ['focus', 'focal point', 'f', 'principal focal point'], 'Optical centre': ['optical center', 'centre of lens', 'o'],
    'Parallel rays': ['incident rays', 'rays of light', 'light rays', 'incoming rays', 'parallel light'], 'Diverging rays': ['refracted rays', 'spreading rays', 'refracted ray'],
    'Rays traced back': ['dashed lines', 'virtual rays', 'extended rays', 'back extensions', 'traced back'], 'Focal length': ['focal distance'],
    Prism: ['glass prism', 'triangular prism'], 'White light': ['incident light', 'sunlight', 'beam of white light', 'incident ray'],
    Spectrum: ['colours', 'colors', 'band of colours', 'vibgyor', 'rainbow', 'dispersion'], 'Red light': ['red'], 'Violet light': ['violet'], Screen: ['white screen'],
  },
  options: 'setup: reflection, refraction, convex_lens, concave_lens or prism',
  labels: ['Incident ray', 'Reflected ray', 'Normal', 'Mirror', 'Angle of incidence', 'Angle of reflection'],
  build(opts = {}) {
    const setup = pick(opts || {});
    const shapes = [], anchors = {};
    const r = SETUPS[setup](shapes, anchors);
    return { w: r.w, h: r.h, shapes, anchors, labels: r.labels, title: r.title };
  },
};
