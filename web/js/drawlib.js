// Learn to draw: simple subjects built from basic shapes, one step at a time, the way an art
// teacher shows it on the board. Coordinates are in a 200 x 200 box; every shape becomes a list of
// polylines [x, y, x, y, ...].

const RAD = Math.PI / 180;

// ---------------------------------------------------------------- shape helpers

// Ellipse (or part of one), optionally rotated. Angles in degrees, 0 = right, clockwise on screen.
function E(cx, cy, rx, ry, rot = 0, a0 = 0, a1 = 360) {
  const pts = [], n = Math.max(12, Math.round((Math.abs(a1 - a0) / 360) * 48));
  const cr = Math.cos(rot * RAD), sr = Math.sin(rot * RAD);
  for (let i = 0; i <= n; i++) {
    const a = (a0 + ((a1 - a0) * i) / n) * RAD, x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    pts.push(cx + x * cr - y * sr, cy + x * sr + y * cr);
  }
  return [pts];
}
const C = (cx, cy, r) => E(cx, cy, r, r);
const A = (cx, cy, r, a0, a1) => E(cx, cy, r, r, 0, a0, a1);   // arc of a circle
const L = (x1, y1, x2, y2) => [[x1, y1, x2, y2]];
// Polyline through points; close = join back to the start.
function P(...args) {
  const close = args.at(-1) === true;
  const pts = close ? args.slice(0, -1) : args;
  return [close ? [...pts, pts[0], pts[1]] : pts];
}
// Quadratic curve from (x0, y0) bending towards (cx, cy), ending at (x1, y1).
function Q(x0, y0, cx, cy, x1, y1) {
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, u = 1 - t;
    pts.push(u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1);
  }
  return [pts];
}
// A leaf or petal: two curves between the same two points.
const LEAF = (x0, y0, x1, y1, bend) => {
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * bend, ny = (dx / len) * bend;
  return [...Q(x0, y0, mx + nx, my + ny, x1, y1), ...Q(x0, y0, mx - nx, my - ny, x1, y1)];
};
const all = (...shapes) => shapes.flat();

// ---------------------------------------------------------------- subjects

export const SUBJECTS = [
  { id: 'cat', name: 'Cat', steps: [
    { say: 'Draw a big circle for the head.', shape: C(100, 78, 38) },
    { say: 'Add two triangle ears on top.', shape: all(P(70, 55, 68, 24, 90, 43), P(110, 43, 132, 24, 130, 55)) },
    { say: 'Draw an oval under the head for the body.', shape: E(100, 152, 44, 36) },
    { say: 'Two round eyes and a little triangle nose.', shape: all(C(86, 74, 5), C(114, 74, 5), P(95, 88, 105, 88, 100, 94, true)) },
    { say: 'Whiskers: three short lines on each side.', shape: all(L(66, 90, 90, 93), L(64, 98, 90, 98), L(110, 93, 134, 90), L(110, 98, 136, 98)) },
    { say: 'Finish with a curly tail.', shape: Q(142, 160, 190, 145, 168, 108) },
  ] },
  { id: 'fish', name: 'Fish', steps: [
    { say: 'Draw a long oval for the body.', shape: E(92, 100, 58, 34) },
    { say: 'Add a triangle tail at the back.', shape: P(148, 100, 186, 70, 186, 130, true) },
    { say: 'A fin on top, like a small hill.', shape: Q(72, 68, 92, 38, 112, 67) },
    { say: 'A curved line for the gills.', shape: A(70, 100, 20, -55, 55) },
    { say: 'Add a round eye and a small smile.', shape: all(C(56, 92, 6), Q(38, 108, 44, 114, 50, 110)) },
  ] },
  { id: 'bird', name: 'Bird', steps: [
    { say: 'Draw an oval for the body.', shape: E(96, 115, 50, 34) },
    { say: 'Add a circle for the head.', shape: C(140, 78, 22) },
    { say: 'A pointy triangle beak and a dot eye.', shape: all(P(160, 74, 182, 81, 160, 88, true), C(146, 74, 3)) },
    { say: 'A curved wing in the middle.', shape: Q(70, 112, 98, 82, 126, 114) },
    { say: 'Tail feathers at the back.', shape: P(48, 106, 18, 92, 22, 128, true) },
    { say: 'Two thin legs.', shape: all(L(92, 148, 88, 176), L(108, 148, 112, 176)) },
  ] },
  { id: 'house', name: 'House', steps: [
    { say: 'Draw a big square for the house.', shape: P(50, 100, 150, 100, 150, 180, 50, 180, true) },
    { say: 'A triangle roof on top.', shape: P(40, 100, 100, 44, 160, 100, true) },
    { say: 'A tall door in the middle.', shape: P(88, 180, 88, 140, 112, 140, 112, 180) },
    { say: 'Two square windows.', shape: all(P(60, 114, 80, 114, 80, 134, 60, 134, true), P(120, 114, 140, 114, 140, 134, 120, 134, true)) },
    { say: 'A chimney on the roof.', shape: P(124, 66, 124, 46, 140, 46, 140, 81) },
  ] },
  { id: 'tree', name: 'Tree', steps: [
    { say: 'Draw the trunk with two lines going up.', shape: P(88, 186, 92, 118, 108, 118, 112, 186) },
    { say: 'A big round cloud of leaves on top.', shape: A(100, 80, 38, 160, 380) },
    { say: 'Two rounder bumps on the sides.', shape: all(A(70, 100, 26, 80, 290), A(130, 100, 26, -110, 100), L(70, 126, 92, 122), L(108, 122, 130, 126)) },
    { say: 'A line for the ground.', shape: L(40, 186, 160, 186) },
    { say: 'Add some round apples.', shape: all(C(84, 78, 5), C(116, 96, 5), C(98, 60, 5)) },
  ] },
  { id: 'flower', name: 'Flower', steps: [
    { say: 'A small circle in the middle.', shape: C(100, 76, 14) },
    { say: 'Draw petals all around it, like ovals.', shape: all(...[0, 60, 120, 180, 240, 300].map(a => E(100 + Math.cos(a * RAD) * 30, 76 + Math.sin(a * RAD) * 30, 17, 10, a))) },
    { say: 'A long curved stem going down.', shape: Q(100, 106, 94, 146, 100, 186) },
    { say: 'Two leaves on the stem.', shape: all(LEAF(98, 150, 66, 132, 9), LEAF(99, 166, 132, 148, 9)) },
  ] },
  { id: 'sun', name: 'Sun', steps: [
    { say: 'Draw a circle in the middle.', shape: C(100, 100, 34) },
    { say: 'Rays all around: short straight lines.', shape: all(...[0, 45, 90, 135, 180, 225, 270, 315].map(a => L(100 + Math.cos(a * RAD) * 46, 100 + Math.sin(a * RAD) * 46, 100 + Math.cos(a * RAD) * 70, 100 + Math.sin(a * RAD) * 70))) },
    { say: 'Two happy eyes.', shape: all(C(88, 93, 4), C(112, 93, 4)) },
    { say: 'And a big smile.', shape: A(100, 100, 18, 25, 155) },
  ] },
  { id: 'car', name: 'Car', steps: [
    { say: 'Draw the body: a long shape with a bump on top.', shape: P(30, 132, 170, 132, 170, 106, 140, 104, 124, 80, 72, 80, 56, 104, 30, 106, true) },
    { say: 'Two round wheels.', shape: all(C(64, 136, 16), C(138, 136, 16)) },
    { say: 'Two windows.', shape: all(P(76, 86, 96, 86, 96, 103, 64, 103, true), P(104, 86, 120, 86, 132, 103, 104, 103, true)) },
    { say: 'Small circles in the wheels and a headlight.', shape: all(C(64, 136, 5), C(138, 136, 5), C(164, 114, 4)) },
  ] },
  { id: 'butterfly', name: 'Butterfly', steps: [
    { say: 'Draw a thin oval for the body.', shape: E(100, 100, 6, 36) },
    { say: 'Two big wings at the top.', shape: all(E(70, 80, 30, 22, -30), E(130, 80, 30, 22, 30)) },
    { say: 'Two smaller wings below.', shape: all(E(76, 126, 20, 15, 30), E(124, 126, 20, 15, -30)) },
    { say: 'Two curly feelers.', shape: all(Q(97, 66, 92, 44, 80, 40), Q(103, 66, 108, 44, 120, 40)) },
    { say: 'Spots on the wings.', shape: all(C(68, 80, 8), C(132, 80, 8), C(76, 126, 5), C(124, 126, 5)) },
  ] },
  { id: 'owl', name: 'Owl', steps: [
    { say: 'Draw a big egg shape for the body.', shape: E(100, 112, 50, 64) },
    { say: 'Two pointy ear tufts.', shape: all(P(62, 64, 66, 34, 84, 54), P(116, 54, 134, 34, 138, 64)) },
    { say: 'Two big round eyes.', shape: all(C(80, 86, 16), C(120, 86, 16)) },
    { say: 'Pupils and a small beak.', shape: all(C(80, 86, 5), C(120, 86, 5), P(95, 102, 105, 102, 100, 114, true)) },
    { say: 'Wings on both sides.', shape: all(Q(56, 104, 42, 140, 70, 164), Q(144, 104, 158, 140, 130, 164)) },
  ] },
  { id: 'rocket', name: 'Rocket', steps: [
    { say: 'Draw two tall lines for the body.', shape: all(L(84, 160, 84, 72), L(116, 160, 116, 72), L(84, 160, 116, 160)) },
    { say: 'A pointy nose on top.', shape: Q(84, 72, 100, 22, 116, 72) },
    { say: 'A round window.', shape: C(100, 96, 10) },
    { say: 'Two fins at the bottom.', shape: all(P(84, 128, 62, 166, 84, 160), P(116, 128, 138, 166, 116, 160)) },
    { say: 'Fire coming out!', shape: all(Q(90, 160, 100, 198, 110, 160), Q(95, 160, 100, 180, 105, 160)) },
  ] },
  { id: 'boat', name: 'Boat', steps: [
    { say: 'Draw the boat: wide at the top, narrow at the bottom.', shape: P(40, 130, 160, 130, 140, 160, 60, 160, true) },
    { say: 'A tall line for the mast.', shape: L(100, 130, 100, 44) },
    { say: 'A triangle sail.', shape: P(104, 50, 104, 122, 152, 122, true) },
    { say: 'A small flag on top.', shape: P(100, 44, 82, 50, 100, 56) },
    { say: 'Wavy water underneath.', shape: all(Q(30, 172, 45, 162, 60, 172), Q(60, 172, 75, 162, 90, 172), Q(90, 172, 105, 162, 120, 172), Q(120, 172, 135, 162, 150, 172)) },
  ] },
  { id: 'snowman', name: 'Snowman', steps: [
    { say: 'A big circle at the bottom.', shape: C(100, 150, 38) },
    { say: 'A middle circle on top of it.', shape: C(100, 90, 26) },
    { say: 'A small circle for the head.', shape: C(100, 48, 18) },
    { say: 'Eyes and a carrot nose.', shape: all(C(94, 44, 2.5), C(106, 44, 2.5), P(100, 50, 120, 53, 100, 55)) },
    { say: 'Stick arms and a hat.', shape: all(L(74, 88, 40, 68), L(126, 88, 160, 68), P(84, 32, 116, 32), P(88, 32, 90, 12, 110, 12, 112, 32)) },
  ] },
  { id: 'turtle', name: 'Turtle', steps: [
    { say: 'Draw a half circle for the shell.', shape: all(E(100, 118, 56, 44, 0, 180, 360), L(44, 118, 156, 118)) },
    { say: 'A round head at the front.', shape: C(168, 108, 14) },
    { say: 'Four little legs under the shell.', shape: all(E(62, 118, 10, 12, 0, 0, 180), E(86, 118, 10, 12, 0, 0, 180), E(114, 118, 10, 12, 0, 0, 180), E(138, 118, 10, 12, 0, 0, 180)) },
    { say: 'A pattern on the shell.', shape: all(P(84, 100, 100, 88, 116, 100, 112, 116, 88, 116, true), L(84, 100, 66, 96), L(116, 100, 134, 96)) },
    { say: 'An eye and a short tail.', shape: all(C(172, 104, 2.5), P(44, 114, 30, 120, 44, 118)) },
  ] },
  { id: 'apple', name: 'Apple', steps: [
    { say: 'Draw the left side of the apple.', shape: all(Q(100, 62, 44, 36, 46, 110), Q(46, 110, 56, 176, 100, 164)) },
    { say: 'Now the right side, like a mirror.', shape: all(Q(100, 62, 156, 36, 154, 110), Q(154, 110, 144, 176, 100, 164)) },
    { say: 'A short stem.', shape: Q(100, 62, 98, 46, 106, 34) },
    { say: 'And a leaf.', shape: LEAF(104, 46, 134, 36, 8) },
  ] },
];

// Whole words only: "carrot" is not "car", "street" is not "tree".
export const findSubject = text => {
  const t = String(text || '').toLowerCase();
  return SUBJECTS.find(s => new RegExp(`\\b(${s.id}|${s.name.toLowerCase()})(s|es)?\\b`).test(t)) || null;
};

// A small SVG picture of a finished subject (for the picker).
export function thumbSVG(subject) {
  const d = subject.steps.flatMap(s => s.shape).map(pl => {
    let out = '';
    for (let i = 0; i < pl.length; i += 2) out += `${i ? 'L' : 'M'}${pl[i].toFixed(1)} ${pl[i + 1].toFixed(1)}`;
    return out;
  }).join(' ');
  return `<svg viewBox="10 10 180 180" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

// Points every `step` units along a polyline (for dotted guides and for scoring).
export function sample(pl, step = 6) {
  const out = [pl[0], pl[1]];
  let carry = 0;
  for (let i = 2; i < pl.length; i += 2) {
    const x0 = pl[i - 2], y0 = pl[i - 1], x1 = pl[i], y1 = pl[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    let d = step - carry;
    while (d <= len) { const t = d / len; out.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t); d += step; }
    carry = (carry + len) % step;
  }
  return out;
}

// ---------------------------------------------------------------- AI-designed drawings ("Draw anything")

// Shapes the AI may use, in the same 200 x 200 box: {"c":[x,y,r]} circle, {"e":[x,y,rx,ry,rot]} oval,
// {"a":[x,y,r,from,to]} arc, {"l":[x1,y1,x2,y2]} line, {"p":[x,y,x,y,...],"close":true} polyline,
// {"q":[x0,y0,cx,cy,x1,y1]} curve.
export function shapeFromSpec(sh) {
  const n = v => (Array.isArray(v) ? v.map(Number) : []).map(x => (Number.isFinite(x) ? x : 0));
  if (sh.c) { const [x, y, r] = n(sh.c); return C(x, y, r); }
  if (sh.e) { const [x, y, rx, ry, rot = 0] = n(sh.e); return E(x, y, rx, ry, rot); }
  if (sh.a) { const [x, y, r, a0, a1] = n(sh.a); return A(x, y, r, a0, a1); }
  if (sh.l) { const [x1, y1, x2, y2] = n(sh.l); return L(x1, y1, x2, y2); }
  if (sh.q) { const [x0, y0, cx, cy, x1, y1] = n(sh.q); return Q(x0, y0, cx, cy, x1, y1); }
  if (sh.p) { const v = n(sh.p); if (v.length < 4) return null; return sh.close ? P(...v, true) : P(...v); }
  return null;
}
// Turns AI steps into a lesson subject, or explains why it is not usable.
export function subjectFromSpec(name, steps) {
  if (!Array.isArray(steps) || steps.length < 3 || steps.length > 8) return { error: 'needs 3 to 8 steps' };
  const out = [];
  for (const st of steps) {
    const shapes = (st.shapes || []).slice(0, 8).map(shapeFromSpec).filter(Boolean);
    if (!shapes.length || !String(st.say || '').trim()) return { error: 'a step has no shapes or no instruction' };
    const flat = shapes.flat(2);
    if (flat.some(v => v < -5 || v > 205)) return { error: 'shapes go outside the 200 x 200 box' };
    out.push({ say: String(st.say).slice(0, 90), shape: shapes.flat(1) });
  }
  const all = out.flatMap(s => s.shape).flat();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < all.length; i += 2) { x0 = Math.min(x0, all[i]); x1 = Math.max(x1, all[i]); y0 = Math.min(y0, all[i + 1]); y1 = Math.max(y1, all[i + 1]); }
  if (x1 - x0 < 60 || y1 - y0 < 50) return { error: 'the drawing is too small' };
  return { subject: { id: 'ai-' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30), name: String(name).replace(/^./, c => c.toUpperCase()).slice(0, 30), steps: out, ai: true } };
}
