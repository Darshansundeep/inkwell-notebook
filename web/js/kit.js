// A kit of correct parts for AI-drawn diagrams. The AI places parts by name ({"kit":"battery","x":40,"y":60,
// "s":30,"rot":90}) and joins them with plain lines; the parts themselves are drawn the way school
// textbooks draw them, so a circuit, a lab set-up or a cell always looks right.
// Each part is drawn in a box from -50 to 50 around its centre, then scaled to `s` and rotated by `rot`.

const RAD = Math.PI / 180;
const arc = (cx, cy, rx, ry, a0 = 0, a1 = 360, n = 40) => { const p = []; for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * RAD; p.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry); } return p; };
const circ = (cx, cy, r) => arc(cx, cy, r, r);
const line = (...p) => p;
const box = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0];
const curve = (x0, y0, cx, cy, x1, y1, n = 16) => { const p = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; p.push(u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1); } return p; };
const zig = (x0, x1, y, h, n) => { const p = [x0, y]; const w = (x1 - x0) / n; for (let i = 0; i < n; i++) p.push(x0 + w * (i + 0.5), y + (i % 2 ? h : -h)); p.push(x1, y); return p; };
const arrowHead = (x, y, a, len = 10) => [x - Math.cos((a - 25) * RAD) * len, y - Math.sin((a - 25) * RAD) * len, x, y, x - Math.cos((a + 25) * RAD) * len, y - Math.sin((a + 25) * RAD) * len];
const S = (pts, extra = {}) => ({ pts, ...extra });          // a stroke
const F = (pts, fill = 'hatch', extra = {}) => ({ pts, fill, closed: true, ...extra }); // a shaded closed shape

export const KIT = {
  // ---------------- electricity
  cell: { desc: 'electric cell (long and short plates), wires leave left and right', parts: () => [S(line(-50, 0, -6, 0)), S(line(-6, -26, -6, 26), { w: 2 }), S(line(6, -13, 6, 13), { w: 2.6 }), S(line(6, 0, 50, 0))] },
  battery: { desc: 'battery of two cells', parts: () => [S(line(-50, 0, -20, 0)), S(line(-20, -24, -20, 24), { w: 2 }), S(line(-10, -12, -10, 12), { w: 2.6 }), S(line(10, -24, 10, 24), { w: 2 }), S(line(20, -12, 20, 12), { w: 2.6 }), S(line(20, 0, 50, 0)), S(line(-4, 0, 4, 0), { dash: true })] },
  bulb: { desc: 'lamp: circle with a cross, wires left and right', parts: () => [S(line(-50, 0, -22, 0)), S(circ(0, 0, 22)), S(line(-15.5, -15.5, 15.5, 15.5)), S(line(-15.5, 15.5, 15.5, -15.5)), S(line(22, 0, 50, 0))] },
  switch_open: { desc: 'open switch', parts: () => [S(line(-50, 0, -20, 0)), S(circ(-20, 0, 3)), S(line(-20, 0, 18, -22)), S(circ(20, 0, 3)), S(line(20, 0, 50, 0))] },
  switch_closed: { desc: 'closed switch', parts: () => [S(line(-50, 0, -20, 0)), S(circ(-20, 0, 3)), S(line(-20, 0, 20, 0)), S(circ(20, 0, 3)), S(line(20, 0, 50, 0))] },
  resistor: { desc: 'resistor (rectangle)', parts: () => [S(line(-50, 0, -24, 0)), S(box(-24, -10, 24, 10)), S(line(24, 0, 50, 0))] },
  ammeter: { desc: 'ammeter (circle with A)', parts: () => [S(line(-50, 0, -20, 0)), S(circ(0, 0, 20)), S(line(-8, 10, 0, -10, 8, 10)), S(line(-4, 3, 4, 3)), S(line(20, 0, 50, 0))] },
  voltmeter: { desc: 'voltmeter (circle with V)', parts: () => [S(line(-50, 0, -20, 0)), S(circ(0, 0, 20)), S(line(-8, -10, 0, 10, 8, -10)), S(line(20, 0, 50, 0))] },
  motor: { desc: 'motor (circle with M)', parts: () => [S(line(-50, 0, -20, 0)), S(circ(0, 0, 20)), S(line(-9, 10, -9, -10, 0, 2, 9, -10, 9, 10)), S(line(20, 0, 50, 0))] },
  magnet: { desc: 'bar magnet, N on the left, S on the right', parts: () => [F(box(-50, -14, 0, 14), 'dense'), S(box(0, -14, 50, 14)), S(line(-34, 6, -34, -6, -22, 6, -22, -6)), S([31, -5, 28, -7, 23, -6, 22, -3, 25, 0, 30, 2, 31, 5, 28, 7, 22, 6])] },
  // ---------------- forces and machines
  arrow: { desc: 'force or motion arrow pointing right (rotate it)', parts: () => [S(line(-50, 0, 50, 0), { w: 2 }), S(arrowHead(50, 0, 0, 16), { w: 2 })] },
  block: { desc: 'solid block or box', parts: () => [F(box(-40, -30, 40, 30), 'light')] },
  spring: { desc: 'spring (coils left to right)', parts: () => [S(line(-50, 0, -36, 0)), S(zig(-36, 36, 0, 16, 10)), S(line(36, 0, 50, 0))] },
  pulley: { desc: 'pulley wheel with axle and rope', parts: () => [S(circ(0, 0, 26)), S(circ(0, 0, 5)), S(line(0, -5, 0, -50)), S(line(-26, 0, -26, 50)), S(line(26, 0, 26, 50))] },
  lever: { desc: 'lever on a fulcrum', parts: () => [S(line(-50, -6, 50, -6), { w: 2.4 }), F(line(0, -4, -12, 18, 12, 18, 0, -4), 'dense')] },
  ramp: { desc: 'inclined plane (ramp)', parts: () => [F(line(-50, 30, 50, 30, 50, -30, -50, 30), 'light')] },
  wheel: { desc: 'wheel and axle', parts: () => [S(circ(0, 0, 40)), S(circ(0, 0, 8)), ...[0, 60, 120].map(a => S(line(Math.cos(a * RAD) * 8, Math.sin(a * RAD) * 8, Math.cos(a * RAD) * 40, Math.sin(a * RAD) * 40))), ...[180, 240, 300].map(a => S(line(Math.cos(a * RAD) * 8, Math.sin(a * RAD) * 8, Math.cos(a * RAD) * 40, Math.sin(a * RAD) * 40)))] },
  // ---------------- light
  lens_convex: { desc: 'convex (converging) lens', parts: () => [S([...curve(0, -50, 16, 0, 0, 50), ...curve(0, 50, -16, 0, 0, -50).slice(2)], { closed: true })] },
  lens_concave: { desc: 'concave (diverging) lens', parts: () => [S([-12, -50, 12, -50, ...curve(12, -50, 3, 0, 12, 50).slice(2), -12, 50, ...curve(-12, 50, -3, 0, -12, -50).slice(2)], { closed: true })] },
  mirror: { desc: 'plane mirror (shading on the back)', parts: () => [S(line(0, -50, 0, 50), { w: 2.4 }), ...Array.from({ length: 9 }, (_, i) => S(line(0, -44 + i * 11, 8, -50 + i * 11)))] },
  prism: { desc: 'triangular glass prism', parts: () => [F(line(0, -44, 44, 34, -44, 34, 0, -44), 'light')] },
  ray: { desc: 'light ray with arrow (rotate it)', parts: () => [S(line(-50, 0, 50, 0)), S(arrowHead(8, 0, 0, 10))] },
  // ---------------- space and earth
  sun: { desc: 'the Sun with rays', parts: () => [F(circ(0, 0, 24), 'light'), ...Array.from({ length: 12 }, (_, i) => { const a = i * 30 * RAD; return S(line(Math.cos(a) * 30, Math.sin(a) * 30, Math.cos(a) * 46, Math.sin(a) * 46)); })] },
  planet: { desc: 'planet or the Earth (circle with an axis)', parts: () => [S(circ(0, 0, 36)), S(line(-8, -46, 8, 46), { dash: true }), S(curve(-36, 6, 0, 18, 36, 6))] },
  moon: { desc: 'the Moon (half lit, half in shadow)', parts: () => [S(circ(0, 0, 30)), F([...arc(0, 0, 30, 30, 90, 270), 0, 30], 'light')] },
  orbit: { desc: 'orbit path (an ellipse)', parts: () => [S(arc(0, 0, 50, 34, 0, 360, 60), { dash: true })] },
  mountain: { desc: 'mountain', parts: () => [S(line(-50, 40, -10, -40, 10, -10, 22, -26, 50, 40)), S(line(-18, -24, -10, -40, -2, -26))] },
  volcano: { desc: 'volcano cross-section with magma chamber and vent', parts: () => [S(line(-50, 40, -12, -34, 12, -34, 50, 40)), F([-5, -34, 5, -34, 5, 20, -5, 20, -5, -34], 'dense'), F(arc(0, 30, 22, 10), 'dense')] },
  cloud: { desc: 'cloud', parts: () => [S([...arc(-22, 6, 18, 16, 90, 270), ...arc(-2, -8, 22, 22, 180, 360), ...arc(24, 4, 18, 18, 250, 450), -22, 22])] },
  raindrops: { desc: 'falling rain', parts: () => Array.from({ length: 9 }, (_, i) => S(line(-36 + (i % 3) * 30 + (i > 2 ? 8 : 0), -40 + Math.floor(i / 3) * 30, -42 + (i % 3) * 30 + (i > 2 ? 8 : 0), -26 + Math.floor(i / 3) * 30))) },
  waves: { desc: 'water surface (waves)', parts: () => [S(Array.from({ length: 41 }, (_, i) => [-50 + i * 2.5, Math.sin(i / 3) * 5]).flat()), S(Array.from({ length: 41 }, (_, i) => [-50 + i * 2.5, 14 + Math.sin(i / 3 + 1) * 5]).flat())] },
  // ---------------- everyday things (for pictures in process steps and cycles)
  gear: { desc: 'gear wheel', parts: () => { const p = []; for (let i = 0; i < 10; i++) { const a0 = i * 36, a1 = a0 + 14, a2 = a0 + 22; p.push(...arc(0, 0, 40, 40, a0, a1, 3), ...arc(0, 0, 50, 50, a1, a2, 2)); } return [S([...p, p[0], p[1]]), S(circ(0, 0, 12))]; } },
  fan: { desc: 'fan blades', parts: () => [S(circ(0, 0, 7)), ...[0, 120, 240].map(a => S([...curve(Math.cos(a * RAD) * 7, Math.sin(a * RAD) * 7, Math.cos((a + 40) * RAD) * 55, Math.sin((a + 40) * RAD) * 55, Math.cos((a + 20) * RAD) * 46, Math.sin((a + 20) * RAD) * 46), ...curve(Math.cos((a + 20) * RAD) * 46, Math.sin((a + 20) * RAD) * 46, Math.cos((a - 10) * RAD) * 30, Math.sin((a - 10) * RAD) * 30, Math.cos(a * RAD) * 7, Math.sin(a * RAD) * 7).slice(2)]))] },
  house: { desc: 'house', parts: () => [S(line(-40, -2, 0, -42, 40, -2)), S(box(-32, -8, 32, 46)), S(box(-9, 18, 9, 46)), S(box(-26, 2, -12, 14)), S(box(12, 2, 26, 14))] },
  person: { desc: 'person', parts: () => [S(circ(0, -34, 12)), S(line(0, -22, 0, 14)), S(line(-24, -8, 0, -14, 24, -8)), S(line(-16, 48, 0, 14, 16, 48))] },
  drop: { desc: 'water drop', parts: () => [S([...curve(0, -46, 30, 0, 26, 18), ...arc(0, 18, 26, 26, 0, 180, 24).slice(2), ...curve(-26, 18, -30, 0, 0, -46).slice(2)], { closed: true })] },
  flame: { desc: 'flame or fire', parts: () => [S([...curve(0, -48, 30, -10, 24, 18), ...arc(0, 18, 24, 26, 0, 180, 20).slice(2), ...curve(-24, 18, -24, -10, -6, -20).slice(2), ...curve(-6, -20, 4, -30, 0, -48).slice(2)]), S([...curve(0, -6, 12, 10, 8, 26), ...curve(8, 26, -10, 30, -8, 16).slice(2), ...curve(-8, 16, -6, 6, 0, -6).slice(2)])] },
  car: { desc: 'car (side view)', parts: () => [S([-50, 12, -50, -4, -34, -6, -20, -26, 18, -26, 32, -6, 50, -2, 50, 12, 36, 12]), S(line(-22, 12, 22, 12)), S(circ(-29, 14, 9)), S(circ(29, 14, 9)), S(line(-16, -22, -10, -8, 26, -8, 16, -22))] },
  factory: { desc: 'factory or power station', parts: () => [S([-48, 46, -48, -2, -24, -18, -24, -2, 0, -18, 0, -2, 24, -18, 24, 46, -48, 46]), S(box(30, -46, 42, 46)), S(box(-36, 14, -24, 26)), S(box(-12, 14, 0, 26)), S([...curve(36, -50, 44, -58, 38, -66)])] },
  pipe: { desc: 'pipe or tube (horizontal)', parts: () => [S(line(-50, -8, 50, -8)), S(line(-50, 8, 50, 8))] },
  phone: { desc: 'mobile phone', parts: () => [S(box(-22, -46, 22, 46)), S(box(-16, -36, 16, 30)), S(circ(0, 38, 3))] },
  tree: { desc: 'tree', parts: () => [S(line(-8, 48, -8, 9)), S(line(8, 48, 8, 9)), S(arc(0, -16, 30, 26, 105, 435, 48))] },
  // ---------------- laboratory
  beaker: { desc: 'beaker with liquid', parts: () => [S(line(-30, -44, -30, 44, 30, 44, 30, -44)), S(line(-30, -44, -36, -48)), F([-30, 4, 30, 4, 30, 44, -30, 44, -30, 4], 'light'), ...[-24, -12, 0, 12].map(y => S(line(18, y, 30, y)))] },
  conical_flask: { desc: 'conical (Erlenmeyer) flask', parts: () => [S(line(-8, -50, -8, -18, -38, 44, 38, 44, 8, -18, 8, -50)), F([-22, 12, 22, 12, 38, 44, -38, 44, -22, 12], 'light')] },
  round_flask: { desc: 'round-bottomed flask', parts: () => [S([-8, -50, -8, -18, ...arc(0, 12, 32, 32, 255, -75, 48), 8, -18, 8, -50])] },
  test_tube: { desc: 'test tube', parts: () => [S([-12, -50, -12, 34, ...arc(0, 34, 12, 12, 180, 0).slice(2), 12, -50]), F([-12, 10, 12, 10, ...arc(0, 34, 12, 12, 0, 180).slice(2), -12, 10], 'light')] },
  measuring_cylinder: { desc: 'measuring cylinder with scale', parts: () => [S(line(-14, -50, -14, 40, 14, 40, 14, -50)), S(line(-26, 40, 26, 40, 26, 48, -26, 48, -26, 40)), ...Array.from({ length: 7 }, (_, i) => S(line(4, -38 + i * 11, 14, -38 + i * 11)))] },
  funnel: { desc: 'filter funnel', parts: () => [S(line(-36, -40, 36, -40, 5, 0, 5, 44)), S(line(-36, -40, -5, 0, -5, 44))] },
  burner: { desc: 'Bunsen burner with flame', parts: () => [S(line(-30, 48, 30, 48)), S(line(-24, 48, -24, 40, 24, 40, 24, 48)), S(line(-6, 40, -6, -14, 6, -14, 6, 40)), S(curve(-8, -16, -12, -36, 0, -50)), S(curve(8, -16, 12, -36, 0, -50))] },
  tripod: { desc: 'tripod with gauze', parts: () => [S(line(-40, -30, 40, -30), { w: 2.4 }), S(line(-30, -30, -40, 48)), S(line(30, -30, 40, 48)), S(line(0, -30, 0, 48))] },
  thermometer: { desc: 'thermometer', parts: () => [S([-6, -50, 6, -50, 6, 30, ...arc(0, 38, 11, 11, -60, 240).slice(2), -6, 30, -6, -50]), F(arc(0, 38, 7, 7), 'dense'), S(line(0, 30, 0, -10), { w: 2.4 })] },
  atom: { desc: 'atom: nucleus with electron shells', parts: () => [F(circ(0, 0, 8), 'dense'), S(circ(0, 0, 26)), S(circ(0, 0, 46)), ...[[26, 0], [-26, 0], [0, 46], [32.5, -32.5], [-32.5, 32.5], [0, -46]].map(([x, y]) => F(circ(x, y, 4), 'dense'))] },
  // ---------------- cells and plants
  animal_cell: { desc: 'animal cell outline with nucleus', parts: () => [S([...arc(0, 0, 48, 38, 0, 360, 60)].map((v, i) => v + (i % 2 ? Math.sin(i) * 2 : 0))), F(circ(6, -4, 13), 'light'), F(circ(8, -6, 4), 'dense')] },
  plant_cell: { desc: 'plant cell: cell wall, membrane, nucleus, vacuole', parts: () => [S(box(-48, -40, 48, 40), { w: 2.4 }), S(box(-43, -35, 43, 35)), S([...arc(4, 4, 26, 20)]), F(circ(-28, -20, 9), 'light')] },
  nucleus: { desc: 'nucleus with nucleolus', parts: () => [F(circ(0, 0, 40), 'light'), F(circ(8, -6, 12), 'dense')] },
  mitochondrion: { desc: 'mitochondrion with folded inner membrane', parts: () => [S(arc(0, 0, 48, 24)), S(arc(0, 0, 42, 18)), S(zig(-34, 34, 0, 14, 8))] },
  chloroplast: { desc: 'chloroplast with stacks (grana)', parts: () => [S(arc(0, 0, 48, 26)), ...[-26, -6, 14, 32].map(x => F(box(x - 6, -10, x + 6, 10), 'dense'))] },
  leaf: { desc: 'leaf with midrib and veins', parts: () => [S([...curve(-50, 0, 0, -40, 50, 0), ...curve(50, 0, 0, 40, -50, 0).slice(2)]), S(line(-50, 0, 50, 0)), ...[-25, 0, 25].map(x => S(line(x, 0, x + 14, -14))), ...[-25, 0, 25].map(x => S(line(x, 0, x + 14, 14)))] },
  root: { desc: 'roots', parts: () => [S(line(0, -50, 0, 10)), S(curve(0, 0, -20, 20, -30, 48)), S(curve(0, 6, 22, 24, 34, 46)), S(curve(0, 10, 0, 30, -4, 50)), S(curve(-14, 22, -26, 26, -36, 30))] },
};

export const KIT_NAMES = Object.keys(KIT);
export const KIT_PROMPT = Object.keys(KIT).join(', ');

// Turns {"kit":"battery","x":..,"y":..,"s":..,"rot":..} into ordinary sketch shapes ({d, w, fill}) in the
// sketch's own coordinates. Unknown names return null (the shape is skipped).
export function expandKit(sh) {
  const part = KIT[String(sh.kit || '').toLowerCase().replace(/[\s-]+/g, '_')];
  if (!part) return null;
  const x = +sh.x || 0, y = +sh.y || 0, s = Math.max(4, +(sh.s ?? sh.size ?? 30)) / 100, a = (+sh.rot || 0) * RAD, flip = sh.flip ? -1 : 1;
  const ca = Math.cos(a), sa = Math.sin(a);
  return part.parts().map(st => {
    const p = st.pts, out = [];
    for (let i = 0; i + 1 < p.length; i += 2) { const px = p[i] * s * flip, py = p[i + 1] * s; out.push(x + px * ca - py * sa, y + px * sa + py * ca); }
    let d = `M ${out[0].toFixed(1)} ${out[1].toFixed(1)}`;
    for (let i = 2; i < out.length; i += 2) d += ` L ${out[i].toFixed(1)} ${out[i + 1].toFixed(1)}`;
    if (st.closed) d += ' Z';
    return { d, w: st.w ? st.w * 0.7 : 1, ...(st.fill ? { fill: st.fill } : {}) };
  });
}
