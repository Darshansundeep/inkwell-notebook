// School laboratory set-ups drawn as textbook apparatus diagrams (2-D cross-section style): heating a liquid,
// filtration, simple distillation, evaporation and electrolysis. Every labelled piece has an anchor on its ink.
// Coordinates: about 230-250 wide, 200-210 high.

const f = v => Math.round(v * 10) / 10;
const RAD = Math.PI / 180;
const L = (...p) => { let d = `M ${f(p[0])} ${f(p[1])}`; for (let i = 2; i < p.length; i += 2) d += ` L ${f(p[i])} ${f(p[i + 1])}`; return { d }; };
const head = (x, y, a, len = 7) => ({ d: `M ${f(x - Math.cos((a - 28) * RAD) * len)} ${f(y - Math.sin((a - 28) * RAD) * len)} L ${f(x)} ${f(y)} L ${f(x - Math.cos((a + 28) * RAD) * len)} ${f(y - Math.sin((a + 28) * RAD) * len)}`, w: 1.3 });
// A wavy rising line (steam / vapour).
const wisp = (x, y0, y1) => ({ d: `M ${x} ${y0} Q ${x - 4} ${(y0 * 3 + y1) / 4} ${x} ${(y0 + y1) / 2} Q ${x + 4} ${(y0 + 3 * y1) / 4} ${x} ${y1}` });

// Bunsen burner standing on the bench (baseY), tube up to tubeTop, flame above it.
function burner(x, baseY, tubeTop, flame = 26) {
  const t = tubeTop;
  return {
    shapes: [
      { shape: 'polygon', points: [[x - 18, baseY], [x + 18, baseY], [x + 13, baseY - 7], [x - 13, baseY - 7]] },
      L(x - 5, baseY - 7, x - 5, t), L(x + 5, baseY - 7, x + 5, t), L(x - 5, t, x + 5, t),
      { shape: 'circle', x, y: baseY - 15, r: 2.2 },                               // air hole
      L(x - 13, baseY - 5, x - 30, baseY - 5), L(x - 13, baseY - 2, x - 30, baseY - 2), // gas inlet
      { d: `M ${x - 5} ${t} Q ${x - 10} ${t - flame * 0.5} ${x} ${t - flame} Q ${x + 10} ${t - flame * 0.5} ${x + 5} ${t}` },
      { d: `M ${x - 3} ${t} Q ${x - 4} ${t - flame * 0.3} ${x} ${t - flame * 0.5} Q ${x + 4} ${t - flame * 0.3} ${x + 3} ${t}` },
    ],
    anchors: { 'Bunsen burner': [x - 5, f((t + baseY) / 2)], Flame: [x - 4, f(t - flame * 0.45)], 'Air hole': [x - 2.2, baseY - 15], 'Gas supply': [x - 28, baseY - 5] },
  };
}
// Tripod with wire gauze on top (gauze at gy, feet on the bench at baseY).
function tripod(x, gy, baseY, hw = 46) {
  const l0 = [x - hw + 6, gy], l1 = [x - hw - 6, baseY], r0 = [x + hw - 6, gy], r1 = [x + hw + 6, baseY];
  return {
    shapes: [{ shape: 'rect', x: x - hw, y: gy - 3, w: hw * 2, h: 3, fill: 'cross' }, L(...l0, ...l1, ), L(...r0, ...r1)],
    anchors: { Tripod: [f(l0[0] + (l1[0] - l0[0]) * 0.55), f(gy + (baseY - gy) * 0.55)], Gauze: [x - hw + 3, gy - 1.5] },
  };
}
const bench = (x0, x1, y) => L(x0, y, x1, y);
// Liquid in the bottom of a round flask: chord at y, below the centre.
const flaskLiquid = (cx, cy, r, y) => { const h = Math.sqrt(r * r - (y - cy) ** 2); return { d: `M ${f(cx - h)} ${y} L ${f(cx + h)} ${y} A ${r} ${r} 0 0 1 ${f(cx - h)} ${y} Z`, fill: 'light' }; };

const SETUPS = {
  heating(shapes, A) {
    const by = 196;
    shapes.push(bench(20, 210, by));
    const b = burner(115, by, 140, 30); shapes.push(...b.shapes); Object.assign(A, b.anchors);
    const t = tripod(115, 100, by); shapes.push(...t.shapes); Object.assign(A, t.anchors);
    // beaker on the gauze, with a lip, liquid and graduation marks
    shapes.push(L(84, 30, 84, 97, 146, 97, 146, 30), L(84, 30, 79, 26));
    shapes.push({ shape: 'polygon', points: [[84, 58], [146, 58], [146, 97], [84, 97]], fill: 'light' });
    shapes.push(L(138, 44, 146, 44), L(138, 70, 146, 70), L(138, 84, 146, 84));
    // thermometer standing in the liquid
    shapes.push({ d: 'M 106 8 L 106 80 M 112 8 L 112 80 M 106 8 L 112 8' }, { shape: 'circle', x: 109, y: 84, r: 4.5, fill: 'dense' }, L(109, 79, 109, 50));
    Object.assign(A, { Beaker: [84, 45], Liquid: [126, 78], Thermometer: [112, 22] });
    return { w: 230, h: 200, labels: ['Thermometer', 'Beaker', 'Liquid', 'Gauze', 'Tripod', 'Bunsen burner', 'Flame'], title: 'Heating a liquid' };
  },

  filtration(shapes, A) {
    const by = 204;
    shapes.push(bench(30, 200, by));
    // conical flask
    shapes.push(L(101, 116, 101, 140, 70, by, 150, by, 119, 140, 119, 116));
    shapes.push({ shape: 'polygon', points: [[79, 184], [141, 184], [150, by], [70, by]], fill: 'light' });
    // filter funnel: cone and stem (stem runs down into the flask neck)
    shapes.push(L(64, 34, 106, 98, 106, 150), L(156, 34, 114, 98, 114, 146, 106, 150), L(64, 34, 156, 34));
    // filter paper folded into a cone, with the fold showing
    shapes.push(L(74, 38, 110, 92, 146, 38), L(122, 38, 110, 92));
    // mixture in the paper, residue collecting at the bottom of the cone
    shapes.push({ shape: 'polygon', points: [[87, 58], [133, 58], [118, 80], [102, 80]], fill: 'light' });
    shapes.push({ shape: 'polygon', points: [[102, 80], [118, 80], [110, 92]], fill: 'dense' });
    // drops of filtrate
    shapes.push({ shape: 'circle', x: 110, y: 160, r: 1.6 }, { shape: 'circle', x: 110, y: 171, r: 1.6 });
    // the pouring: glass rod and the mixture running down it
    shapes.push(L(126, 10, 112, 48), L(129, 10, 115, 48));
    Object.assign(A, {
      'Filter funnel': [f(64 + 42 * 0.25), f(34 + 64 * 0.25)], 'Filter paper': [116, 50], Mixture: [110, 64], Residue: [110, 86],
      Filtrate: [124, 195], 'Conical flask': [f(101 - 31 * 0.55), f(140 + 64 * 0.55)], 'Glass rod': [122, 20], 'Stem': [106, 112],
    });
    return { w: 220, h: 210, labels: ['Glass rod', 'Filter funnel', 'Filter paper', 'Residue', 'Filtrate', 'Conical flask'], title: 'Filtration' };
  },

  distillation(shapes, A) {
    const by = 198;
    shapes.push(bench(10, 258, by));
    const b = burner(58, by, 166, 20); shapes.push(...b.shapes); Object.assign(A, b.anchors);
    const t = tripod(58, 150, by, 36); shapes.push(...t.shapes); Object.assign(A, t.anchors);
    // round-bottomed flask on the gauze (centre 58,120, r 26) with a tall neck and stopper
    const cx = 58, cy = 120, r = 26, nk = 5;
    const a0 = Math.asin(nk / r) / RAD;
    const ny = cy - Math.sqrt(r * r - nk * nk);
    shapes.push({ d: `M ${cx - nk} 52 L ${cx - nk} ${f(ny)} A ${r} ${r} 0 1 0 ${cx + nk} ${f(ny)} L ${cx + nk} 70 M ${cx + nk} 63 L ${cx + nk} 52` });
    void a0;
    shapes.push(flaskLiquid(cx, cy, r, 128));
    shapes.push({ shape: 'rect', x: cx - 7, y: 44, w: 14, h: 8 });
    // anti-bumping granules
    shapes.push({ shape: 'circle', x: 52, y: 141, r: 1.5 }, { shape: 'circle', x: 63, y: 142, r: 1.5 });
    // thermometer through the stopper, bulb level with the side arm
    shapes.push({ d: `M ${cx - 2.5} 10 L ${cx - 2.5} 62 M ${cx + 2.5} 10 L ${cx + 2.5} 62 M ${cx - 2.5} 10 L ${cx + 2.5} 10` }, { shape: 'circle', x: cx, y: 65, r: 3.2, fill: 'dense' });
    // side arm -> Liebig condenser (axis from the neck, sloping down to the right) -> receiver
    const ox = cx + nk, oy = 66, ux = 0.928, uy = 0.371, nx = -uy, ny2 = ux;
    const P = (tt, o = 0) => [ox + ux * tt + nx * o, oy + uy * tt + ny2 * o];
    const inner = 2.2, jacket = 9, j0 = 58, j1 = 150, tEnd = 172;
    shapes.push(L(...P(0, -inner), ...P(tEnd, -inner)), L(...P(0, inner), ...P(tEnd, inner)));
    shapes.push(L(...P(j0, -jacket), ...P(j1, -jacket)), L(...P(j0, jacket), ...P(j1, jacket)), L(...P(j0, -jacket), ...P(j0, jacket)), L(...P(j1, -jacket), ...P(j1, jacket)));
    // water stubs: in at the lower end (underneath), out at the upper end (on top)
    const wi = P(j1 - 12, jacket), wo = P(j0 + 12, -jacket);
    shapes.push(L(wi[0] - 2.5, wi[1], wi[0] - 2.5, wi[1] + 14), L(wi[0] + 2.5, wi[1], wi[0] + 2.5, wi[1] + 14));
    shapes.push(L(wo[0] - 2.5, wo[1], wo[0] - 2.5, wo[1] - 14), L(wo[0] + 2.5, wo[1], wo[0] + 2.5, wo[1] - 14));
    shapes.push(L(wi[0], wi[1] + 30, wi[0], wi[1] + 17), head(wi[0], wi[1] + 17, -90));   // water flows in (up)
    shapes.push(L(wo[0], wo[1] - 17, wo[0], wo[1] - 30), head(wo[0], wo[1] - 30, -90));   // and out at the top
    // delivery end bends down into the receiving flask
    const e = P(tEnd, 0);
    shapes.push(L(e[0] - inner, e[1] - 1, e[0] - inner, 168), L(e[0] + inner, e[1] + 1, e[0] + inner, 168));
    const fx = e[0];
    shapes.push(L(fx - 7, 156, fx - 7, 168, fx - 30, by, fx + 30, by, fx + 7, 168, fx + 7, 156));
    shapes.push({ shape: 'polygon', points: [[fx - 21, 186], [fx + 21, 186], [fx + 30, by], [fx - 30, by]], fill: 'light' });
    shapes.push({ shape: 'circle', x: fx, y: 174, r: 1.4 });
    const c = P((j0 + j1) / 2 + 14, jacket);
    Object.assign(A, {
      'Round-bottomed flask': [f(cx - r), cy], Mixture: [cx - 16, 134], Thermometer: [cx + 2.5, 24],
      Condenser: [f(c[0]), f(c[1])], 'Water in': [f(wi[0]), f(wi[1] + 26)], 'Water out': [f(wo[0]), f(wo[1] - 24)],
      'Receiving flask': [f(fx + 7 + 23 * 0.5), f(168 + 30 * 0.5)], Distillate: [f(fx - 6), 193], 'Side arm': P(18, -inner).map(f),
    });
    return { w: 262, h: 204, labels: ['Thermometer', 'Round-bottomed flask', 'Mixture', 'Condenser', 'Water in', 'Water out', 'Distillate', 'Bunsen burner'], title: 'Simple distillation' };
  },

  evaporation(shapes, A) {
    const by = 196;
    shapes.push(bench(20, 210, by));
    const b = burner(115, by, 140, 30); shapes.push(...b.shapes); Object.assign(A, b.anchors);
    const t = tripod(115, 100, by); shapes.push(...t.shapes); Object.assign(A, t.anchors);
    // evaporating basin: a shallow round dish with a lip, resting on the gauze
    shapes.push({ d: 'M 66 68 L 72 70 Q 78 97 115 97 Q 152 97 158 70 L 164 68' });
    shapes.push({ d: 'M 75 80 L 155 80 Q 148 95 115 95 Q 82 95 75 80 Z', fill: 'light' });
    // water vapour rising
    shapes.push(wisp(100, 64, 36), wisp(115, 60, 30), wisp(130, 64, 36));
    Object.assign(A, { 'Evaporating basin': [158, 70], Solution: [104, 88], 'Water vapour': [115, 44] });
    return { w: 230, h: 200, labels: ['Water vapour', 'Evaporating basin', 'Solution', 'Gauze', 'Tripod', 'Bunsen burner'], title: 'Evaporation' };
  },

  electrolysis(shapes, A) {
    // battery on top (long plate + on the left), wires down to the two electrodes in the electrolyte
    shapes.push({ kit: 'battery', x: 110, y: 26, s: 50 });
    shapes.push(L(90, 13, 96, 13), L(93, 10, 93, 16), L(124, 13, 130, 13));
    shapes.push(L(85, 26, 72, 26, 72, 56), L(135, 26, 148, 26, 148, 56));
    // beaker and electrolyte
    shapes.push(L(46, 70, 46, 190, 174, 190, 174, 70), L(46, 70, 41, 66));
    shapes.push({ shape: 'polygon', points: [[46, 92], [174, 92], [174, 190], [46, 190]], fill: 'light' });
    // electrodes (carbon rods)
    shapes.push({ shape: 'rect', x: 68, y: 56, w: 8, h: 110 }, { shape: 'rect', x: 144, y: 56, w: 8, h: 110 });
    shapes.push(L(58, 46, 64, 46), L(61, 43, 61, 49), L(156, 46, 162, 46));
    // bubbles of gas rising from both electrodes (more at the cathode)
    for (const [x, y, r] of [[81, 150, 2], [83, 132, 2.4], [81, 114, 2], [157, 158, 2], [159, 142, 2.4], [156, 126, 2], [159, 110, 2.6], [157, 98, 2]]) shapes.push({ shape: 'circle', x, y, r });
    Object.assign(A, {
      Battery: [100, 14], Wire: [72, 40], Anode: [68, 120], Cathode: [152, 134], Electrolyte: [164, 172], Beaker: [174, 80],
      'Bubbles of gas': [161.6, 110], 'Positive terminal': [61, 46], 'Negative terminal': [159, 46],
    });
    return { w: 220, h: 196, labels: ['Battery', 'Anode', 'Cathode', 'Electrolyte', 'Bubbles of gas', 'Beaker', 'Wire'], title: 'Electrolysis' };
  },
};

const PICK = [
  ['distillation', /distil|condenser|distillate|liebig/i],
  ['filtration', /filt(er|rat)|residue|funnel/i],
  ['electrolysis', /electroly|electrode|anode|cathode|electroplat/i],
  ['evaporation', /evaporat|crystalli[sz]|evaporating basin|dish/i],
  ['heating', /heat|boil|bunsen|tripod|gauze|warm/i],
];
function pick(opts) {
  const want = String(opts.setup || opts.variant || opts.type || '').toLowerCase();
  if (SETUPS[want]) return want;
  for (const [name, re] of PICK) if (re.test(want)) return name;
  const words = [opts.title, opts.topic, opts.caption, ...(Array.isArray(opts.labels) ? opts.labels.map(l => typeof l === 'string' ? l : l?.text) : [])].join(' ');
  for (const [name, re] of PICK) if (re.test(words)) return name;
  return 'heating';
}

export default {
  name: 'lab',
  title: 'Laboratory apparatus set-up',
  // Specific apparatus words only ("experiment" alone, or the evaporation in the water cycle, are not lab set-ups).
  match: /\b(lab(oratory)? (set-?up|apparatus|equipment)|apparatus|filtration|filter (paper|funnel)|filter(ing)? (out|the|sand|a mixture)|separat(e|ing) .{0,30}(by|using) (filtration|filtering|distillation|evaporation)|distil(l(ation|ed|ing))?|liebig|condenser|evaporating (basin|dish)|salt crystals|crystalli[sz](ation|e)|electroly(sis|te|tic)|electrodes?|bunsen|heat(ing)? (a |the )?(liquid|water|solution) (safely|in the lab)|safely heat)\b/i,
  parts: ['Bunsen burner', 'Flame', 'Air hole', 'Gas supply', 'Tripod', 'Gauze', 'Beaker', 'Liquid', 'Thermometer',
    'Filter funnel', 'Filter paper', 'Mixture', 'Residue', 'Filtrate', 'Conical flask', 'Glass rod', 'Stem',
    'Round-bottomed flask', 'Condenser', 'Water in', 'Water out', 'Receiving flask', 'Distillate', 'Side arm',
    'Evaporating basin', 'Solution', 'Water vapour',
    'Battery', 'Wire', 'Anode', 'Cathode', 'Electrolyte', 'Bubbles of gas', 'Positive terminal', 'Negative terminal'],
  synonyms: {
    'Bunsen burner': ['burner', 'bunsen', 'heat', 'heat source', 'spirit lamp'], Flame: ['blue flame'], 'Gas supply': ['gas', 'gas tap', 'gas inlet', 'rubber tubing'],
    Tripod: ['tripod stand', 'stand'], Gauze: ['wire gauze', 'wire mesh', 'mesh'], Beaker: ['glass beaker', 'container'],
    Liquid: ['water', 'solution', 'boiling water'], Thermometer: ['temperature'],
    'Filter funnel': ['funnel'], 'Filter paper': ['paper', 'folded filter paper'], Mixture: ['suspension', 'muddy water', 'insoluble mixture', 'solution', 'impure liquid', 'salty water', 'sea water', 'ink'],
    Residue: ['solid', 'insoluble solid', 'sand', 'precipitate'], Filtrate: ['clear liquid', 'filtered liquid', 'clear water', 'filtered water', 'water', 'liquid'], 'Conical flask': ['flask', 'erlenmeyer flask', 'receiving flask'],
    'Round-bottomed flask': ['round bottom flask', 'distillation flask', 'flask', 'round flask'], Condenser: ['liebig condenser', 'cooling tube', 'water jacket'],
    'Water in': ['cold water in', 'cold water', 'water inlet', 'inlet'], 'Water out': ['warm water out', 'water outlet', 'outlet'],
    'Receiving flask': ['receiver', 'collecting flask', 'conical flask', 'flask'], Distillate: ['pure water', 'pure liquid', 'distilled water', 'condensed liquid'],
    'Side arm': ['delivery tube', 'vapour', 'steam'],
    'Evaporating basin': ['evaporating dish', 'china dish', 'basin', 'dish'], Solution: ['salt solution', 'salty water', 'liquid'], 'Water vapour': ['steam', 'vapour', 'water evaporates'],
    Battery: ['cell', 'power supply', 'dc supply', 'power source'], Wire: ['wires', 'connecting wire', 'leads'], Anode: ['positive electrode', 'anode (+)', '+ electrode'],
    Cathode: ['negative electrode', 'cathode (-)', '- electrode'], Electrolyte: ['solution', 'electrolyte solution', 'liquid'], 'Bubbles of gas': ['bubbles', 'gas', 'gas bubbles', 'hydrogen', 'oxygen'],
  },
  options: 'setup: heating, filtration, distillation, evaporation or electrolysis',
  labels: ['Beaker', 'Liquid', 'Gauze', 'Tripod', 'Bunsen burner', 'Flame'],
  build(opts = {}) {
    const setup = pick(opts || {});
    const shapes = [], anchors = {};
    const r = SETUPS[setup](shapes, anchors);
    return { w: r.w, h: r.h, shapes, anchors, labels: r.labels, title: r.title };
  },
};
