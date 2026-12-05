// An electric circuit drawn with standard school circuit symbols: a series loop, or a parallel circuit with
// the battery (and switch, ammeter) on the main line and each bulb/resistor/motor on its own branch between
// two rails. A voltmeter is drawn in parallel across the first bulb (or resistor); the current-direction
// arrow shows conventional current leaving the + terminal (the long plate). Coordinates: 240 x ~190.

const RAD = Math.PI / 180;
const f = v => Math.round(v * 10) / 10;
const line = (x1, y1, x2, y2) => ({ d: `M ${f(x1)} ${f(y1)} L ${f(x2)} ${f(y2)}` });
// An open arrowhead with its tip at (x, y), pointing along angle a (degrees).
const head = (x, y, a, len = 9) => ({ d: `M ${f(x - Math.cos((a - 28) * RAD) * len)} ${f(y - Math.sin((a - 28) * RAD) * len)} L ${f(x)} ${f(y)} L ${f(x - Math.cos((a + 28) * RAD) * len)} ${f(y - Math.sin((a + 28) * RAD) * len)}`, w: 1.6 });
const dot = (x, y) => [{ shape: 'circle', x, y, r: 2.2, w: 1.4 }, { shape: 'circle', x, y, r: 1 , w: 2 }];
// A point of a kit part (its own -50..50 box) placed at (x, y), size s, rotated rot degrees.
const kp = (c, px, py) => { const s = c.s / 100, a = (c.rot || 0) * RAD; return [c.x + px * s * Math.cos(a) - py * s * Math.sin(a), c.y + px * s * Math.sin(a) + py * s * Math.cos(a)]; };

// Meters and the motor: a circle with an upright letter (never turned on its side), leads along the wire.
const LETTER = { ammeter: [[-8, 10, 0, -10, 8, 10], [-4, 3, 4, 3]], voltmeter: [[-8, -10, 0, 10, 8, -10]], motor: [[-9, 10, -9, -10, 0, 2, 9, -10, 9, 10]] };
function meter(c) {
  const k = c.s / 100, r = 20 * k, v = Math.abs((c.rot || 0) % 180) === 90;
  const out = [{ shape: 'circle', x: c.x, y: c.y, r }];
  out.push(v ? line(c.x, c.y - c.s / 2, c.x, c.y - r) : line(c.x - c.s / 2, c.y, c.x - r, c.y));
  out.push(v ? line(c.x, c.y + r, c.x, c.y + c.s / 2) : line(c.x + r, c.y, c.x + c.s / 2, c.y));
  for (const pts of LETTER[c.kind]) { let d = ''; for (let i = 0; i < pts.length; i += 2) d += `${i ? ' L' : 'M'} ${f(c.x + pts[i] * k)} ${f(c.y + pts[i + 1] * k)}`; out.push({ d }); }
  return out;
}

const KIND = { battery: 'battery', batteries: 'battery', cell: 'cell', cells: 'cell', 'dry cell': 'cell', bulb: 'bulb', bulbs: 'bulb', lamp: 'bulb', lamps: 'bulb', 'light bulb': 'bulb', light: 'bulb',
  switch: 'switch_open', switch_open: 'switch_open', 'open switch': 'switch_open', key: 'switch_open', switch_closed: 'switch_closed', 'closed switch': 'switch_closed',
  resistor: 'resistor', resistors: 'resistor', resistance: 'resistor', ammeter: 'ammeter', voltmeter: 'voltmeter', motor: 'motor', 'electric motor': 'motor' };
const NAME = { battery: 'Battery', cell: 'Cell', bulb: 'Bulb', switch_open: 'Switch', switch_closed: 'Switch', resistor: 'Resistor', ammeter: 'Ammeter', voltmeter: 'Voltmeter', motor: 'Motor' };
const SIZE = { battery: 46, cell: 40, bulb: 40, switch_open: 40, switch_closed: 40, resistor: 40, ammeter: 38, voltmeter: 34, motor: 38 };
const MAIN = new Set(['battery', 'cell', 'switch_open', 'switch_closed', 'ammeter']);

function parse(opts) {
  let list = opts.components ?? opts.parts ?? [];
  if (typeof list === 'string') list = list.split(/[,;]+/);
  let comps = (Array.isArray(list) ? list : []).map(c => KIND[String(typeof c === 'string' ? c : c?.kit || c?.name || '').toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^switch (open|closed)$/, 'switch_$1')] || KIND[String(c).toLowerCase().trim()]).filter(Boolean);
  const words = `${opts.layout || ''} ${opts.title || ''} ${opts.topic || ''}`.toLowerCase();
  const layout = /parallel/.test(String(opts.layout || '').toLowerCase()) ? 'parallel' : /series/.test(String(opts.layout || '').toLowerCase()) ? 'series' : /parallel/.test(words) ? 'parallel' : 'series';
  if (!comps.length) comps = layout === 'parallel' ? ['battery', 'switch_open', 'bulb', 'bulb'] : ['battery', 'switch_open', 'bulb'];
  const voltmeter = comps.includes('voltmeter');
  comps = comps.filter(c => c !== 'voltmeter');
  if (!comps.some(c => c === 'battery' || c === 'cell')) comps.unshift('battery');
  // One power source, at most one switch and one ammeter; the rest are loads (at most 4).
  const source = comps.find(c => c === 'battery' || c === 'cell');
  const sw = comps.find(c => c.startsWith('switch'));
  const amm = comps.includes('ammeter');
  let loads = comps.filter(c => !MAIN.has(c)).slice(0, layout === 'parallel' ? 3 : 4);
  if (!loads.length) loads = ['bulb'];
  if (layout === 'parallel' && loads.length < 2) loads.push('bulb');
  return { layout, source, sw, amm, loads, voltmeter };
}

// Names components: "Bulb" when there is one, "Bulb 1", "Bulb 2" when repeated.
function nameAll(items) {
  const count = {}, seen = {};
  for (const c of items) count[NAME[c.kind]] = (count[NAME[c.kind]] || 0) + 1;
  for (const c of items) { const n = NAME[c.kind]; seen[n] = (seen[n] || 0) + 1; c.name = count[n] > 1 ? `${n} ${seen[n]}` : n; }
}

// A point on a component's ink, for its label.
function inkPoint(c) {
  switch (c.kind) {
    case 'battery': return kp(c, -20, -14);
    case 'cell': return kp(c, -6, -16);
    case 'switch_open': return kp(c, -1, -11);
    case 'switch_closed': return kp(c, 0, 0);
    case 'resistor': return kp(c, 0, -10);
    default: { const r = 20 * c.s / 100, a = { top: c.x < 120 ? 135 : 45, bottom: c.x < 120 ? -135 : -45, right: -45, left: -135 }[c.side] ?? -45; return [c.x + r * Math.cos(a * RAD), c.y + r * Math.sin(a * RAD)]; }
  }
}

// + and − beside the plates of a horizontal battery or cell (long plate = +, on the left).
function signs(c, shapes) {
  const s = c.s / 100, px = c.kind === 'battery' ? 20 : 6, top = c.y - (c.kind === 'battery' ? 24 : 26) * s - 5;
  const xp = c.x - px * s - 5, xm = c.x + px * s + 5;
  shapes.push(line(xp - 3, top, xp + 3, top), line(xp, top - 3, xp, top + 3), line(xm - 3, top, xm + 3, top));
}

export default {
  name: 'circuit',
  title: 'Electric circuit',
  match: /\b(electric(al)? circuits?|circuits?|electric current|current electricity|series circuits?|parallel circuits?|(light )?bulbs?|batter(y|ies)|switch(es)?|ammeter|voltmeter|resistors?)\b/i,
  parts: ['Battery', 'Cell', 'Switch', 'Bulb', 'Bulb 1', 'Bulb 2', 'Bulb 3', 'Resistor', 'Motor', 'Ammeter', 'Voltmeter', 'Wire', 'Junction', 'Current direction'],
  synonyms: {
    Battery: ['cell', 'cells', 'power supply', 'power source', 'source', 'dry cell', 'batteries', 'positive terminal', 'negative terminal'],
    Cell: ['battery', 'dry cell', 'power supply', 'power source', 'electric cell'],
    Switch: ['key', 'open switch', 'closed switch', 'plug key', 'switch open', 'switch closed'],
    Bulb: ['lamp', 'light bulb', 'bulbs', 'lamps', 'filament lamp', 'light'], 'Bulb 1': ['lamp 1', 'first bulb', 'bulb a', 'lamp'], 'Bulb 2': ['lamp 2', 'second bulb', 'bulb b'], 'Bulb 3': ['lamp 3', 'third bulb', 'bulb c'],
    Resistor: ['resistance', 'fixed resistor'], Motor: ['electric motor'],
    Wire: ['wires', 'connecting wire', 'connecting wires', 'conductor', 'copper wire', 'leads'],
    Junction: ['branch point', 'junctions', 'node'],
    'Current direction': ['current', 'electric current', 'conventional current', 'direction of current', 'flow of current', 'arrow'],
  },
  options: 'components: list of battery (or cell), switch (open) or switch_closed, bulb, resistor, ammeter, voltmeter, motor; layout: series or parallel',
  labels: ['Battery', 'Switch', 'Bulb', 'Wire', 'Current direction'],
  build(opts = {}) {
    const { layout, source, sw, amm, loads, voltmeter } = parse(opts || {});
    const shapes = [], anchors = {}, wires = [];
    const swi = sw ? [{ kind: sw }] : [], ami = amm ? [{ kind: 'ammeter' }] : [];
    const main = [{ kind: source }, ...(layout === 'parallel' ? [...ami, ...swi] : [...swi, ...ami])];
    const items = [...main, ...loads.map(kind => ({ kind }))];
    nameAll(items);
    for (const c of items) c.s = SIZE[c.kind];
    // Wire along a straight edge from a to b (x or y), with the given items sitting on it.
    const edge = (fx, fy, tx, ty, list) => {
      const horiz = fy === ty, sgn = horiz ? Math.sign(tx - fx) : Math.sign(ty - fy);
      let pos = horiz ? fx : fy;
      const sorted = [...list].sort((a, b) => sgn * ((horiz ? a.x - b.x : a.y - b.y)));
      for (const c of [...sorted, null]) {
        const end = c ? (horiz ? c.x : c.y) - sgn * c.s / 2 : (horiz ? tx : ty);
        if (Math.abs(end - pos) > 0.5) wires.push(horiz ? [pos, fy, end, fy] : [fx, pos, fx, end]);
        if (c) pos = (horiz ? c.x : c.y) + sgn * c.s / 2;
      }
    };
    let W = 240, H;
    let vmTarget = null, vmOut = null; // the component the voltmeter is across, and which way is "outside"
    if (layout === 'series') {
      const x0 = 40, x1 = 200, y0 = 40, y1 = 140;
      const n = Math.min(items.length, 7);
      const split = [[1, 0, 0, 0], [1, 0, 1, 0], [2, 0, 1, 0], [2, 0, 2, 0], [2, 1, 2, 0], [2, 1, 2, 1], [2, 1, 3, 1]][n - 1];
      const slots = { top: { 1: [120], 2: [85, 155] }, bottom: { 1: [120], 2: [85, 155], 3: [72, 120, 168] } };
      let k = 0;
      const top = [], right = [], bottom = [], left = [];
      for (let i = 0; i < split[0]; i++) { const c = items[k++]; c.x = slots.top[split[0]][i]; c.y = y0; c.rot = 0; c.side = 'top'; top.push(c); }
      for (let i = 0; i < split[1]; i++) { const c = items[k++]; c.x = x1; c.y = (y0 + y1) / 2; c.rot = 90; c.side = 'right'; right.push(c); }
      for (let i = 0; i < split[2]; i++) { const c = items[k++]; c.x = slots.bottom[split[2]][i]; c.y = y1; c.rot = 0; c.side = 'bottom'; bottom.push(c); }
      for (let i = 0; i < split[3]; i++) { const c = items[k++]; c.x = x0; c.y = (y0 + y1) / 2; c.rot = 90; c.side = 'left'; left.push(c); }
      items.length = k;
      edge(x0, y0, x1, y0, top); edge(x1, y0, x1, y1, right); edge(x1, y1, x0, y1, bottom); edge(x0, y1, x0, y0, left);
      // Conventional current: out of + (left of the battery on the top edge), so anticlockwise on the page.
      for (const wv of wires) wv.cur = 'ccw';
      if (voltmeter) vmTarget = items.find(c => c.kind === 'bulb' || c.kind === 'resistor') || items.find(c => c.kind === 'motor');
      if (vmTarget) vmOut = { top: [0, -1], bottom: [0, 1], right: [1, 0], left: [-1, 0] }[vmTarget.side];
      H = voltmeter && vmTarget?.side === 'bottom' ? 190 : 165;
      if (voltmeter && vmTarget?.side === 'right') W = 260;
      // Current direction: on the longest wire, pointing anticlockwise.
      const box = { x0, x1, y0, y1 };
      const lw = wires.filter(([a, b, c2, d]) => !(vmTarget && (a === vmTarget.x || b === vmTarget.y) && Math.hypot(c2 - a, d - b) < 30));
      const best = [...lw].sort((p, q) => Math.hypot(q[2] - q[0], q[3] - q[1]) - Math.hypot(p[2] - p[0], p[3] - p[1]))[0];
      const [ax, ay, bx, by] = best;
      // Anticlockwise on the page: top edge goes left, left edge goes down, bottom goes right, right goes up.
      const dir = ay === by ? (ay === box.y0 ? 180 : 0) : (ax === box.x0 ? 90 : -90);
      const mx = (ax + bx) / 2 + Math.cos(dir * RAD) * 5, my = (ay + by) / 2 + Math.sin(dir * RAD) * 5;
      shapes.push(head(mx, my, dir, 8));
      anchors['Current direction'] = [f(mx), f(my)];
      const other = lw.filter(x => x !== best).sort((p, q) => Math.hypot(q[2] - q[0], q[3] - q[1]) - Math.hypot(p[2] - p[0], p[3] - p[1]))[0] || best;
      anchors.Wire = other === best ? [f(ax + (bx - ax) * 0.2), f(ay + (by - ay) * 0.2)] : [f((other[0] + other[2]) / 2), f((other[1] + other[3]) / 2)];
    } else {
      // Parallel: main line on top between two rails; one branch per load.
      const x0 = 40, x1 = 200, y0 = 36;
      const mainX = { 1: [120], 2: [92, 152], 3: [76, 121, 166] }[main.length];
      main.forEach((c, i) => { c.x = mainX[i]; c.y = y0; c.rot = 0; c.side = 'top'; });
      if (main.length === 3) main.forEach(c => { c.s = Math.min(c.s, 38); });
      edge(x0, y0, x1, y0, main);
      const branch = items.filter(c => !main.includes(c));
      if (voltmeter) vmTarget = branch.find(c => c.kind === 'bulb' || c.kind === 'resistor') || branch[0];
      let y = y0;
      branch.forEach(c => { y += (c === branch[0] ? 46 : 44) + (voltmeter && branch[branch.indexOf(c) - 1] === vmTarget ? 30 : 0); c.x = 120; c.y = y; c.rot = 0; c.side = 'bottom'; edge(x0, y, x1, y, [c]); });
      const yl = y;
      wires.push([x0, y0, x0, yl], [x1, y0, x1, yl]);
      if (vmTarget) vmOut = [0, 1];
      // Junction dots where branches leave the rails (not at the corners).
      branch.slice(0, -1).forEach(c => { shapes.push(...dot(x0, c.y), ...dot(x1, c.y)); });
      if (branch.length > 1) anchors.Junction = [x0, branch[0].y];
      H = yl + (voltmeter && vmTarget === branch[branch.length - 1] ? 50 : 22);
      // Current leaves + (left of the battery) and runs down the left rail into the branches.
      const ym = (y0 + branch[0].y) / 2 + 6;
      shapes.push(head(x0, ym, 90, 8));
      anchors['Current direction'] = [x0, ym];
      anchors.Wire = [x1, f((y0 + branch[0].y) / 2)];
    }
    for (const [a, b, c, d] of wires) shapes.push(line(a, b, c, d));
    for (const c of items) {
      if (LETTER[c.kind]) shapes.push(...meter(c)); else shapes.push({ kit: c.kind, x: c.x, y: c.y, s: c.s, rot: c.rot || 0 });
      if (c.kind === 'battery' || c.kind === 'cell') signs(c, shapes);
      const [px, py] = inkPoint(c);
      anchors[c.name] = [f(px), f(py)];
    }
    // Voltmeter across the chosen component: taps on the wire either side, out to a parallel branch.
    if (vmTarget && vmOut) {
      const [ox, oy] = vmOut, horiz = oy !== 0, off = 32, half = vmTarget.s / 2 + 6;
      const t1 = horiz ? [vmTarget.x - half, vmTarget.y] : [vmTarget.x, vmTarget.y - half];
      const t2 = horiz ? [vmTarget.x + half, vmTarget.y] : [vmTarget.x, vmTarget.y + half];
      const vx = vmTarget.x + ox * off, vy = vmTarget.y + oy * off, vs = SIZE.voltmeter;
      const e1 = [t1[0] + ox * off, t1[1] + oy * off], e2 = [t2[0] + ox * off, t2[1] + oy * off];
      shapes.push(line(...t1, ...e1), line(...t2, ...e2));
      if (horiz) shapes.push(line(e1[0], e1[1], vx - vs / 2, vy), line(vx + vs / 2, vy, e2[0], e2[1]));
      else shapes.push(line(e1[0], e1[1], vx, vy - vs / 2), line(vx, vy + vs / 2, e2[0], e2[1]));
      shapes.push(...dot(...t1), ...dot(...t2));
      shapes.push(...meter({ kind: 'voltmeter', x: vx, y: vy, s: vs, rot: horiz ? 0 : 90 }));
      const r = 20 * vs / 100;
      anchors.Voltmeter = [f(vx + r * Math.cos(45 * RAD)), f(vy + r * Math.sin(45 * RAD))];
    }
    const labels = ['Battery' in anchors ? 'Battery' : 'Cell', ...items.filter(c => !MAIN.has(c.kind) || c.kind.startsWith('switch') || c.kind === 'ammeter').map(c => c.name), ...(anchors.Voltmeter ? ['Voltmeter'] : []), 'Current direction', 'Wire'].slice(0, 7);
    return { w: W, h: H, shapes, anchors, labels, title: layout === 'parallel' ? 'Parallel circuit' : 'Series circuit' };
  },
};
