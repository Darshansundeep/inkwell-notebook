// Forces and simple machines, drawn the way physics textbooks do: a lever on a fulcrum, a fixed pulley,
// a block on an inclined plane, or a free-body diagram of a block being pushed along the ground.
// Arrows start on the object and point the way each force acts.
const r1 = v => Math.round(v * 10) / 10;
// A force arrow: thick shaft plus a solid head at (x2, y2).
function arrow(x1, y1, x2, y2, head = 8) {
  const a = Math.atan2(y2 - y1, x2 - x1), b = 0.4;
  return [
    { d: `M ${r1(x1)} ${r1(y1)} L ${r1(x2)} ${r1(y2)}`, w: 2 },
    { shape: 'polygon', points: [[r1(x2), r1(y2)], [r1(x2 - head * Math.cos(a - b)), r1(y2 - head * Math.sin(a - b))], [r1(x2 - head * Math.cos(a + b)), r1(y2 - head * Math.sin(a + b))]], fill: 'dense' },
  ];
}
// Ground: a line with short hatch ticks below it (skipping the gaps given as [x0, x1]).
function ground(x0, x1, y, gaps = []) {
  const out = [{ d: `M ${x0} ${y} L ${x1} ${y}`, w: 1.6 }];
  for (let x = x0 + 4; x < x1; x += 10) if (!gaps.some(([a, b]) => x + 2 > a - 6 && x - 8 < b + 6)) out.push({ d: `M ${x} ${y} L ${x - 7} ${y + 7}` });
  return out;
}
// A dimension line with end ticks (for the distances from the fulcrum).
// A box as a polygon (sketch rects take `w` as both width and pen weight).
const box = (x, y, w, h, fill) => ({ shape: 'polygon', points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], ...(fill ? { fill } : {}) });
const dim = (x0, x1, y) => [{ d: `M ${x0} ${y} L ${x1} ${y}` }, { d: `M ${x0} ${y - 4} L ${x0} ${y + 4}` }, { d: `M ${x1} ${y - 4} L ${x1} ${y + 4}` }];

const SETUPS = ['lever', 'pulley', 'ramp', 'free_body'];
const textOf = d => [d.setup, d.title, d.topic, d.text, d.caption, d.question, ...(Array.isArray(d.labels) ? d.labels.map(l => (typeof l === 'string' ? l : l?.text)) : [])]
  .filter(v => typeof v === 'string').join(' ').toLowerCase();
function pickSetup(d) {
  const s = String(d.setup || d.type || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (SETUPS.includes(s)) return s;
  if (/free.?body/.test(s)) return 'free_body';
  const t = textOf(d);
  if (/pulley|rope|tension/.test(t)) return 'pulley';
  if (/inclin|ramp|slope|wedge/.test(t)) return 'ramp';
  if (/lever|fulcrum|pivot|see.?saw|beam|moment|load|effort/.test(t)) return 'lever';
  return 'free_body';
}

function lever() {
  const shapes = [
    ...ground(14, 226, 128, [[104, 136]]),
    { shape: 'polygon', points: [[120, 92], [104, 128], [136, 128]], fill: 'hatch' },   // fulcrum
    box(16, 86, 208, 6),                                // beam
    box(32, 58, 32, 28, 'light'),                         // load
    ...arrow(48, 96, 48, 122),                                                             // weight of the load on the beam
    ...arrow(200, 38, 200, 83),                                                            // effort
    ...dim(48, 120, 142), ...dim(120, 200, 142),
  ];
  const anchors = { 'Fulcrum': [120, 116], 'Beam': [160, 89], 'Load': [48, 72], 'Effort': [200, 56], 'Load arm': [84, 142], 'Effort arm': [160, 142] };
  return { w: 240, h: 150, shapes, anchors, labels: ['Effort', 'Load', 'Fulcrum', 'Beam', 'Load arm', 'Effort arm'], title: 'A lever' };
}

function pulley() {
  const shapes = [
    box(50, 4, 100, 10, 'hatch'),                        // support (beam / ceiling)
    { d: 'M 100 14 L 100 34', w: 1.6 }, { d: 'M 94 34 L 100 54 L 106 34' },               // hanger
    { shape: 'circle', x: 100, y: 54, r: 18, w: 1.6 }, { shape: 'circle', x: 100, y: 54, r: 13 }, { shape: 'circle', x: 100, y: 54, r: 3, fill: 'dense' },
    { shape: 'arc', x: 100, y: 54, r: 18, from: 180, to: 360 },                           // rope in the groove
    { d: 'M 82 54 L 82 124', w: 1.6 }, { d: 'M 118 54 L 118 150', w: 1.6 },              // rope
    { d: 'M 82 124 L 82 130' }, { d: 'M 78 130 Q 82 136 86 130' },                        // hook
    box(64, 132, 36, 30, 'light'),                        // load
    ...arrow(82, 166, 82, 192),                                                            // its weight
    ...arrow(118, 150, 118, 188),                                                          // effort: pulling down
  ];
  const anchors = { 'Support': [128, 9], 'Pulley': [100, 36], 'Rope': [118, 100], 'Load': [82, 147], 'Weight': [82, 182], 'Effort': [118, 172] };
  return { w: 200, h: 200, shapes, anchors, labels: ['Support', 'Pulley', 'Rope', 'Load', 'Effort'], title: 'A fixed pulley' };
}

function ramp(d) {
  const pushed = /push|pull|effort|applied/.test(textOf(d));
  // Slope from (20,140) up to (220,40): angle about 26.6 degrees.
  const ux = 200 / Math.hypot(200, 100), uy = -100 / Math.hypot(200, 100);     // up the slope
  const nx = uy, ny = -ux;                                                    // out of the slope (up and left)
  const base = [20 + ux * 112, 140 + uy * 112], L = 34, H = 24;
  const at = (s, n) => [r1(base[0] + ux * s + nx * n), r1(base[1] + uy * s + ny * n)];
  const c = at(0, H / 2);
  const shapes = [
    ...ground(6, 234, 140, []),
    { shape: 'polygon', points: [[20, 140], [220, 140], [220, 40]] },     // inclined plane
    { shape: 'arc', x: 20, y: 140, r: 30, from: -26.6, to: 0 },                           // angle of the slope
    { shape: 'polygon', points: [at(-L / 2, 0), at(L / 2, 0), at(L / 2, H), at(-L / 2, H)], fill: 'hatch' }, // block
    ...arrow(c[0], c[1], c[0], c[1] + 52),                                                 // weight: straight down
    ...arrow(...at(0, H), ...at(0, H + 36)),                                               // normal reaction: out of the surface
  ];
  const anchors = { 'Inclined plane': [220, 104], 'Block': at(-10, 8), 'Weight': [c[0], c[1] + 40], 'Normal force': at(0, H + 26), 'Angle of slope': [44, 134] };
  if (pushed) {
    // Pushed up the slope: friction acts down the slope, against the motion.
    shapes.push(...arrow(...at(-L / 2 - 40, H / 2), ...at(-L / 2, H / 2)));               // push, up the slope
    shapes.push(...arrow(...at(L / 2 - 6, -6), ...at(-L / 2 - 26, -6)));                 // friction, down the slope (at the contact)
    anchors['Push'] = at(-L / 2 - 26, H / 2); anchors['Friction'] = at(-L / 2 - 12, -6);
  } else {
    // At rest (or sliding down): friction acts up the slope.
    shapes.push(...arrow(...at(L / 2, 3), ...at(L / 2 + 34, 3)));
    anchors['Friction'] = at(L / 2 + 20, 3);
  }
  return { w: 240, h: 150, shapes, anchors, labels: ['Inclined plane', 'Block', 'Weight', 'Normal force', 'Friction', ...(pushed ? ['Push'] : [])], title: 'Forces on a block on a slope' };
}

function freeBody() {
  const shapes = [
    ...ground(10, 230, 120, [[118, 122]]),
    box(92, 76, 56, 44, 'light'),                         // block
    ...arrow(120, 98, 120, 152),                                                           // weight (from the centre)
    ...arrow(120, 76, 120, 30),                                                            // normal reaction from the ground
    ...arrow(42, 92, 90, 92),                                                              // push
    ...arrow(91, 115, 52, 115),                                                            // friction: against the motion
  ];
  const anchors = { 'Block': [134, 88], 'Weight': [120, 140], 'Normal force': [120, 44], 'Push': [56, 92], 'Friction': [64, 115], 'Ground': [200, 120] };
  return { w: 240, h: 160, shapes, anchors, labels: ['Block', 'Push', 'Friction', 'Weight', 'Normal force'], title: 'Forces on a pushed block' };
}

export default {
  name: 'forces',
  title: 'Forces and simple machines',
  match: /\b(levers?|fulcrum|see-?saws?|pulleys?|inclined planes?|ramps?|simple machines?|forces?|friction|free[- ]body|push(es)? and pull(s)?|pushes|pulls|gravity|gravitational)\b/i,
  parts: ['Fulcrum', 'Beam', 'Load', 'Effort', 'Load arm', 'Effort arm', 'Pulley', 'Rope', 'Support', 'Inclined plane', 'Angle of slope', 'Block',
    'Weight', 'Normal force', 'Friction', 'Push', 'Ground'],
  synonyms: {
    'Fulcrum': ['pivot'], 'Beam': ['lever arm', 'bar', 'plank', 'rod'],
    'Load arm': ['load distance', 'distance of load from fulcrum', 'resistance arm'], 'Effort arm': ['effort distance', 'distance of effort from fulcrum'],
    'Pulley': ['pulley wheel', 'wheel', 'fixed pulley'], 'Rope': ['string', 'cable', 'tension'], 'Support': ['ceiling', 'beam support', 'hook'],
    'Inclined plane': ['ramp', 'slope', 'incline'], 'Angle of slope': ['angle', 'angle of incline'],
    'Block': ['box', 'object', 'mass', 'crate'],
    'Weight': ['gravity', 'force of gravity', 'gravitational force', 'weight force'],
    'Normal force': ['normal reaction', 'reaction force', 'normal reaction force', 'support force', 'reaction'],
    'Friction': ['frictional force', 'friction force', 'force of friction'],
    'Push': ['applied force', 'pushing force', 'push force'],
    'Ground': ['surface', 'floor'],
  },
  labels: ['Block', 'Push', 'Friction', 'Weight', 'Normal force'],
  options: '{"setup":"lever"|"pulley"|"ramp"|"free_body"} (ramp shows a push up the slope if you label "Push")',
  build(d = {}) {
    const setup = pickSetup(d || {});
    return setup === 'lever' ? lever() : setup === 'pulley' ? pulley() : setup === 'ramp' ? ramp(d || {}) : freeBody();
  },
};
