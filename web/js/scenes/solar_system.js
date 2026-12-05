// The solar system, as textbooks draw it: the Sun as a large curve at the left and the eight planets in
// order on their orbits (Mercury, Venus, Earth, Mars, the asteroid belt, Jupiter, Saturn, Uranus, Neptune),
// with rough relative sizes (Jupiter largest, Saturn with its rings). Distances are not to scale.
// Coordinates: 250 x 176; the Sun's centre is off the page at the left.
const f = v => Math.round(v * 10) / 10;
const RAD = Math.PI / 180;
const SX = -130, SY = 88, SR = 150, W = 250, H = 176;
const at = (r, deg) => [SX + Math.cos(deg * RAD) * r, SY + Math.sin(deg * RAD) * r];
// Orbit radius, height on the page (inner planets step down, outer ones step up, so label lines never
// cross a planet), planet radius. The angle on the orbit follows from the height.
const PLANETS = [
  ['Mercury', 166, 30, 2.2], ['Venus', 182, 58, 3.4], ['Earth', 200, 90, 3.6], ['Mars', 216, 124, 2.8],
  ['Jupiter', 267, 136, 11], ['Saturn', 301, 106, 8.5], ['Uranus', 331, 68, 6], ['Neptune', 358, 30, 5.8],
].map(([n, r, y, pr]) => [n, r, Math.asin((y - SY) / r) / RAD, pr]);
const BELT = [226, 241];
// How far round an orbit of radius r stays on the page.
const span = r => Math.min(Math.asin(Math.min(1, (SY - 4) / r)), Math.acos(Math.min(1, (-SX + 2) / r))) / RAD;
const polyline = pts => ({ d: pts.map(([x, y], i) => `${i ? 'L' : 'M'} ${f(x)} ${f(y)}`).join(' ') });
const arcPts = (r, a0, a1) => { const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 3)), p = []; for (let i = 0; i <= n; i++) p.push(at(r, a0 + ((a1 - a0) * i) / n)); return p; };

export default {
  name: 'solar_system',
  title: 'The solar system',
  match: /\b(asteroid belt|gas giants?|(planet )?(jupiter|saturn|uranus|neptune)|inner planets|outer planets|solar system|the planets|eight planets|8 planets|planets? (of|in) (the|our) solar|orbits? of (the )?planets|planets? (orbit|go round|revolve)|the sun and (the )?planets|inner (and|&) outer planets|order of the planets)\b/i,
  parts: ['Sun', 'Mercury', 'Venus', 'Earth', 'Mars', 'Asteroid belt', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Orbit'],
  synonyms: {
    'Sun': ['the sun', 'star', 'our star'],
    'Earth': ['the earth', 'our planet', 'planet earth'],
    'Asteroid belt': ['asteroids', 'the asteroid belt', 'main belt'],
    'Orbit': ['orbits', 'orbital path', 'path of a planet', 'orbit path'],
    'Jupiter': ['largest planet', 'gas giant'], 'Saturn': ["saturn's rings", 'rings', 'ringed planet'],
    'Mercury': ['closest planet', 'nearest planet'], 'Neptune': ['farthest planet', 'furthest planet'],
  },
  labels: ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'],
  build() {
    const shapes = [], anchors = {};
    // The Sun: the edge of a huge ball, a glow line inside it, and rays.
    const sa = Math.acos(-SX / SR) / RAD - 1;
    shapes.push({ ...polyline(arcPts(SR, -sa, sa)), w: 2 });
    shapes.push({ ...polyline(arcPts(SR - 8, -sa + 6, sa - 6)), w: 0.6 });
    for (let a = -24; a <= 24; a += 6) {
      const [x1, y1] = at(SR + 4, a), [x2, y2] = at(SR + 9, a);
      shapes.push({ d: `M ${f(x1)} ${f(y1)} L ${f(x2)} ${f(y2)}`, w: 0.8 });
    }
    // light shading inside the visible edge of the Sun
    for (let c = -30; c < H; c += 7) {
      // the 45-degree line y = x + c, from the page edge (x = 0) to the Sun's outline
      const B = 2 * (-SX) + 2 * (c - SY), C = SX * SX + (c - SY) ** 2 - SR * SR, x = (-B + Math.sqrt(B * B - 4 * 2 * C)) / 4;
      const p0 = [0, c], p1 = [x - 3, x - 3 + c];
      const y0 = Math.max(4, p0[1]), y1 = Math.min(H - 4, p1[1]);
      if (y1 - y0 > 2) shapes.push({ d: `M ${f(y0 - c)} ${f(y0)} L ${f(y1 - c)} ${f(y1)}`, w: 0.45 });
    }
    anchors['Sun'] = at(SR, 24).map(f);
    // Orbits, with a gap where each planet sits.
    for (const [, r, a, pr] of PLANETS) {
      const m = span(r), gap = ((pr + (pr > 8 ? 9 : 1.6)) / r) / RAD;
      if (a - gap > -m) shapes.push({ ...polyline(arcPts(r, -m, a - gap)), w: 0.6 });
      if (a + gap < m) shapes.push({ ...polyline(arcPts(r, a + gap, m)), w: 0.6 });
    }
    // Planets.
    for (const [name, r, a, pr] of PLANETS) {
      const [x, y] = at(r, a);
      if (name === 'Saturn') {
        // Rings tilted across the planet: the part behind the ball is hidden.
        const tilt = -18 * RAD, rx = pr * 2, ry = pr * 0.55, segs = [[]];
        for (let i = 0; i <= 64; i++) {
          const t = (i / 64) * 2 * Math.PI, lx = Math.cos(t) * rx, ly = Math.sin(t) * ry;
          const px = x + lx * Math.cos(tilt) - ly * Math.sin(tilt), py = y + lx * Math.sin(tilt) + ly * Math.cos(tilt);
          const hidden = ly < 0 && Math.hypot(px - x, py - y) < pr + 0.6;
          if (hidden) { if (segs[segs.length - 1].length) segs.push([]); } else segs[segs.length - 1].push([px, py]);
        }
        for (const s of segs) if (s.length > 1) shapes.push({ ...polyline(s), w: 0.9 });
        // the ball, minus the part in front of it covered by the ring
        shapes.push({ shape: 'circle', x: f(x), y: f(y), r: pr });
      } else shapes.push({ shape: 'circle', x: f(x), y: f(y), r: pr, ...(name === 'Earth' || name === 'Neptune' ? { fill: 'light' } : name === 'Mars' ? { fill: 'hatch' } : {}) });
      if (name === 'Jupiter') { // cloud bands and the Great Red Spot
        for (const dy of [-5, -1.5, 3.5]) { const w = Math.sqrt(pr * pr - dy * dy) - 0.8; shapes.push({ d: `M ${f(x - w)} ${f(y + dy)} Q ${f(x)} ${f(y + dy + 1.2)} ${f(x + w)} ${f(y + dy)}`, w: 0.6 }); }
        shapes.push({ shape: 'ellipse', x: f(x + 3.5), y: f(y + 5.6), rx: 2, ry: 1.1 });
      }
      if (name === 'Uranus') shapes.push({ d: `M ${f(x - 1.2)} ${f(y - pr - 2.5)} L ${f(x + 1.2)} ${f(y + pr + 2.5)}`, w: 0.6 }); // tipped on its side
      // The label point sits on the planet's outline (Saturn: on the ball itself).
      anchors[name] = [f(x), f(y)];
    }
    // The asteroid belt: rocks scattered between Mars and Jupiter.
    const m = span(BELT[1]);
    for (let i = 0; i < 46; i++) {
      const a = -m + 2 + ((2 * m - 4) * i) / 45 + Math.sin(i * 12.9898) * 1.2;
      const r = BELT[0] + (BELT[1] - BELT[0]) * (0.5 + 0.5 * Math.sin(i * 78.233));
      const [x, y] = at(r, a);
      // keep clear of Mars and Jupiter
      if (PLANETS.some(([, pr0, pa, prr]) => { const [px, py] = at(pr0, pa); return Math.hypot(px - x, py - y) < prr + 3; })) continue;
      shapes.push({ shape: 'circle', x: f(x), y: f(y), r: 0.8 + (i % 3) * 0.25 });
    }
    const [bx, by] = at(234, -16.5);
    shapes.push({ shape: 'circle', x: f(bx), y: f(by), r: 1.2 });
    anchors['Asteroid belt'] = [f(bx), f(by)];
    anchors['Orbit'] = at(358, 11.6).map(f);
    return { w: W, h: H, shapes, anchors };
  },
};
