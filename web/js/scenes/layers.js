// A layered structure, as textbooks draw it. Round things (the Earth, the Sun, an onion, a fruit) are a
// ball with a wedge cut out so the layers show as rings; atom shells are concentric rings round the
// nucleus; everything else (skin, soil, the atmosphere, ocean zones, rock strata, forest layers, a leaf
// in section) is a stack of bands from top to bottom. Options: {"layers":[...], "style":"round"|"flat",
// "thickness":[...]}. Each anchor is a layer name, placed inside its layer.
const f = v => Math.round(v * 10) / 10;
const RAD = Math.PI / 180;
const at = (cx, cy, r, deg) => [f(cx + Math.cos(deg * RAD) * r), f(cy + Math.sin(deg * RAD) * r)];
// An arc as path segments (SVG "A"), from angle a0 to a1 in degrees (y down, clockwise).
const arcTo = (cx, cy, r, a1, sweep = 1) => { const [x, y] = at(cx, cy, r, a1); return `A ${f(r)} ${f(r)} 0 0 ${sweep} ${x} ${y}`; };

const EARTH = ['Crust', 'Mantle', 'Outer core', 'Inner core'];
// Layer names that only belong to flat (banded) structures, and to round ones.
const FLAT_NAME = /\b(skin|soil|top ?soil|sub ?soil|humus|bedrock|horizons?|leaf litter|parent (rock|material)|weathered rock|(tropo|strato|meso|thermo|exo|iono)sphere|ozone|sunlight|twilight|midnight|abyss(al)?|hadal|trench|epipelagic|mesopelagic|bathypelagic|abyssopelagic|emergent|canopy|understor(e)?y|shrub|herb layer|forest floor|epidermis|dermis|hypodermis|subcutaneous|palisade|spongy|mesophyll|cuticle|stratum|strata|sediment|sandstone|limestone|shale|clay|sand|gravel)\b/i;
const ROUND_NAME = /\b(crust|mantle|core|inner core|outer core|lithosphere|asthenosphere|nucleus|shells?|electron|energy levels?|orbitals?|radiative|convect(ive|ion)|photosphere|chromosphere|corona|peel|pith|rind|zest|flesh|yolk|albumen|seed coat|kernel)\b/i;
const FLAT_TITLE = /\b(skin|soil|atmosphere|ocean|sea|forest|rain ?forest|strata|rock layers?|sedimentary|leaf|cross[- ]section of a leaf|horizons?|lake|pond)\b/i;
const ROUND_TITLE = /\b(earth|planet|globe|sun|star|atom|onion|fruit|orange|egg|ball|sphere|interior)\b/i;
const RINGS = /\b(atom|electrons?|shells?|energy levels?|orbitals?|bohr)\b/i;
const CENTRE = /^(the )?(inner core|core|nucleus|cent(re|er)|middle|kernel|seed|yolk|pith)\b/i;
const BOTTOM = /\b(troposphere|bedrock|parent (rock|material)|r horizon|c horizon|bottom|lowest|base|hypodermis|subcutaneous|forest floor|hadal|trench|ocean floor|sea ?bed|lower epidermis|oldest)\b/i;

// Flat band textures, by what the layer is.
const TEXTURE = [
  [/humus|leaf litter|o horizon|organic/i, 'dense'],
  [/parent (rock|material)|c horizon|weathered|gravel|pebble/i, 'pebbles'],
  [/bedrock|r horizon|rock\b|granite|basalt/i, 'cross'],
  [/sand|subsoil|b horizon/i, 'dots'],
  [/top ?soil|a horizon/i, 'hatch'],
  [/palisade/i, 'columns'],
  [/spongy|mesophyll/i, 'bubbles'],
  [/cuticle|wax/i, 'plain'],
  [/epidermis/i, 'cells'],
  [/hypodermis|subcutaneous|fat/i, 'fat'],
  [/dermis/i, 'light'],
  [/limestone/i, 'bricks'],
  [/shale|clay|mud/i, 'lines'],
  [/abyss|hadal|trench|abyssopelagic|hadopelagic/i, 'dense'],
  [/midnight|bathy/i, 'hatch'],
  [/twilight|meso ?pelagic/i, 'light'],
  [/sunlight|epipelagic/i, 'plain'],
  [/emergent/i, 'emergent'],
  [/canopy/i, 'canopy'],
  [/understor/i, 'understorey'],
  [/shrub|bush/i, 'shrubs'],
  [/forest floor|ground layer|floor/i, 'floor'],
];
const wavy = /soil|horizon|humus|bedrock|rock|strat|sediment|sand|clay|shale|limestone|gravel|dermis|skin/i;

function pickStyle(names, title, given) {
  if (/^(round|ring|rings|circle|circular|sphere|concentric)$/i.test(given || '')) return 'round';
  if (/^(flat|band|bands|stack|stacked|horizontal)$/i.test(given || '')) return 'flat';
  const all = names.join(' ');
  if (/\bonion|\batom|\bbohr/i.test(title)) return 'round';
  const fl = names.filter(n => FLAT_NAME.test(n)).length, ro = names.filter(n => ROUND_NAME.test(n)).length;
  if (fl > ro) return 'flat';
  if (ro > fl) return 'round';
  if (FLAT_TITLE.test(title) && !ROUND_TITLE.test(title)) return 'flat';
  if (ROUND_TITLE.test(title + ' ' + all)) return 'round';
  return 'flat';
}

// Relative band sizes: given ones, or thin skins/crusts and roughly true Earth proportions.
function weights(names, given) {
  return names.map((n, i) => {
    const g = +given?.[i];
    if (Number.isFinite(g) && g > 0) return g;
    if (/crust|lithosphere|cuticle|peel|rind|skin|zest/i.test(n)) return 0.35;
    if (/photosphere|chromosphere/i.test(n)) return 0.6;
    if (/mantle/i.test(n)) return 1.4;
    if (/inner core/i.test(n)) return 0.85;
    return 1;
  });
}
// Sizes in units, each at least `min`, adding up to `total`.
function sizes(w, total, min) {
  let s = w.map(v => v * total / w.reduce((a, b) => a + b, 0));
  for (let k = 0; k < 3; k++) {
    const small = s.map(v => v < min), fixed = small.filter(Boolean).length * min;
    const rest = s.reduce((a, v, i) => a + (small[i] ? 0 : v), 0);
    s = s.map((v, i) => small[i] ? min : v * (total - fixed) / rest);
  }
  return s;
}

function round(names, thick, title) {
  const W = 220, H = 200, cx = 104, cy = 104, R = 90, n = names.length;
  const shapes = [], anchors = {};
  if (RINGS.test(names.join(' ') + ' ' + title)) {
    // Atom: nucleus in the middle and the electron shells as rings round it.
    const nucleus = CENTRE.test(names[n - 1]) || n === 1;
    const shells = nucleus ? n - 1 : n, r0 = nucleus ? 14 : 10, step = (R - r0) / Math.max(1, shells);
    if (nucleus) {
      shapes.push({ shape: 'circle', x: cx, y: cy, r: 9, fill: 'dense' });
      anchors[names[n - 1]] = [cx - 3, cy + 2];
    }
    for (let i = 0; i < shells; i++) {
      const r = R - i * step;
      shapes.push({ shape: 'circle', x: cx, y: cy, r });
      anchors[names[i]] = at(cx, cy, r, -38 + i * 3);
    }
    return { w: W, h: H, shapes, anchors };
  }
  // A ball with the top-right quarter cut away: each layer shows as a ring in the cut.
  const s = sizes(weights(names, thick), R, n > 5 ? 7 : 8);
  const radii = []; let r = R;
  for (const v of s) { radii.push(r); r -= v; }
  const FILLS = ['hatch', 'light', 'cross', 'light', 'hatch', 'light'];
  for (let i = 0; i < n; i++) {
    const ro = radii[i], ri = i === n - 1 ? 0 : radii[i + 1];
    const fill = i === n - 1 ? 'dense' : FILLS[i % FILLS.length];
    const [ax, ay] = at(cx, cy, ro, 0), [bx, by] = at(cx, cy, ro, -90);
    const d = ri > 0
      ? `M ${ax} ${ay} A ${f(ro)} ${f(ro)} 0 0 0 ${bx} ${by} L ${cx} ${f(cy - ri)} A ${f(ri)} ${f(ri)} 0 0 1 ${f(cx + ri)} ${cy} Z`
      : `M ${cx} ${cy} L ${ax} ${ay} A ${f(ro)} ${f(ro)} 0 0 0 ${bx} ${by} Z`;
    shapes.push({ d, fill, w: i === 0 ? 1.5 : 1 });
    // The point sits half-way through the layer; outer layers higher up the cut, so the labels stack in order.
    const ang = n > 1 ? -72 + (52 * i) / (n - 1) : -45;
    anchors[names[i]] = at(cx, cy, ri ? (ro + ri) / 2 : ro * 0.5, ang);
  }
  // The rest of the outer surface.
  shapes.push({ d: `M ${f(cx + R)} ${cy} ${arcTo(cx, cy, R, 90)} ${arcTo(cx, cy, R, 180)} ${arcTo(cx, cy, R, 270)}`, w: 1.5 });
  const what = names.join(' ') + ' ' + title;
  if (/\bsun\b|star|photosphere|radiative|convective|corona/i.test(what)) {
    // Sun: short rays round the visible surface.
    for (let a = 20; a <= 250; a += 23) { const [x1, y1] = at(cx, cy, R + 4, a), [x2, y2] = at(cx, cy, R + 10, a); shapes.push({ d: `M ${x1} ${y1} L ${x2} ${y2}` }); }
  } else if (/earth|planet|globe|crust|mantle/i.test(what)) {
    // Earth: the equator and a meridian on the outside of the ball, so it reads as a globe.
    shapes.push({ d: `M ${cx - R} ${cy} Q ${cx} ${f(cy + R * 0.62)} ${cx + R} ${cy}`, w: 0.7 });
    shapes.push({ d: `M ${cx} ${cy - R} Q ${f(cx - R * 0.95)} ${cy} ${cx} ${cy + R}`, w: 0.7 });
  }
  return { w: W, h: H, shapes, anchors };
}

function flat(names, thick, title) {
  const W = 220, x0 = 14, x1 = 206, top = 8, n = names.length;
  const total = Math.min(190, Math.max(110, n * 32));
  const s = sizes(weights(names, thick).map((v, i) => (+thick?.[i] > 0 ? v : Math.max(v, 0.6))), total, 16);
  const ys = [top]; for (const v of s) ys.push(ys[ys.length - 1] + v);
  const all = names.join(' ') + ' ' + title;
  const isAir = /sphere|atmosphere|ozone/i.test(all), isSea = /ocean|sea\b|pelagic|sunlight zone|twilight|midnight|abyss|hadal/i.test(all);
  const wav = wavy.test(all) && !isAir && !isSea;
  // A boundary line across the stack, left to right (wavy for soil, rock and skin).
  const edge = (y, i) => {
    if (!wav || i === 0 || i === n) return `L ${x1} ${f(y)}`;
    let d = ''; const segs = 6, step = (x1 - x0) / segs;
    for (let k = 0; k < segs; k++) d += ` Q ${f(x0 + step * (k + 0.5))} ${f(y + ((k + i) % 2 ? 2.6 : -2.6))} ${f(x0 + step * (k + 1))} ${f(y)}`;
    return d.trim();
  };
  const back = (y, i) => { // the same boundary, right to left
    if (!wav || i === 0 || i === n) return `L ${x0} ${f(y)}`;
    let d = ''; const segs = 6, step = (x1 - x0) / segs;
    for (let k = segs - 1; k >= 0; k--) d += ` Q ${f(x0 + step * (k + 0.5))} ${f(y + ((k + i) % 2 ? 2.6 : -2.6))} ${f(x0 + step * k)} ${f(y)}`;
    return d.trim();
  };
  const shapes = [], anchors = {};
  const ALT = [null, 'light', 'hatch', 'light', null, 'hatch', 'light'];
  for (let i = 0; i < n; i++) {
    const ya = ys[i], yb = ys[i + 1];
    let tex = (TEXTURE.find(([re]) => re.test(names[i])) || [])[1];
    if (!tex && isAir) tex = [null, 'light', null, 'light', null, 'light', null][n - 1 - i];
    if (!tex && !isAir) tex = ALT[i % ALT.length];
    const fill = ['dense', 'cross', 'hatch', 'light'].includes(tex) ? tex : undefined;
    shapes.push({ d: `M ${x0} ${f(ya)} ${edge(ya, i)} L ${x1} ${f(yb)} ${back(yb, i + 1)} Z`, ...(fill ? { fill } : {}), w: i === 0 || i === n - 1 ? 1.4 : 1 });
    const h = yb - ya, mid = (ya + yb) / 2;
    // Hand-drawn textures for cells, pebbles and the like (kept clear of the label point on the right).
    if (tex === 'cells') for (let x = x0 + 11; x < x1 - 4; x += 11) shapes.push({ d: `M ${f(x)} ${f(ya + 2)} L ${f(x)} ${f(yb - 2)}`, w: 0.6 });
    if (tex === 'columns') for (let x = x0 + 4; x < x1 - 8; x += 9) shapes.push({ d: `M ${f(x)} ${f(yb - 3)} L ${f(x)} ${f(ya + 6)} Q ${f(x + 3.5)} ${f(ya + 2)} ${f(x + 7)} ${f(ya + 6)} L ${f(x + 7)} ${f(yb - 3)} Z`, w: 0.6 });
    if (tex === 'bubbles' || tex === 'fat' || tex === 'pebbles' || tex === 'dots') {
      const r = tex === 'fat' ? Math.min(6, h / 3.4) : tex === 'bubbles' ? Math.min(4.5, h / 4) : tex === 'pebbles' ? Math.min(3.6, h / 5) : 1;
      const gap = tex === 'dots' ? 9 : r * 3.2;
      let row = 0;
      for (let y = ya + r + 3; y < yb - r - 2; y += r * (tex === 'dots' ? 6 : 2.6), row++)
        for (let x = x0 + r + 4 + (row % 2) * gap / 2; x < x1 - r - 3; x += gap) shapes.push({ shape: 'circle', x: f(x), y: f(y), r: f(r * (tex === 'pebbles' ? 0.8 + ((x * 7 + y) % 5) / 10 : 1)) });
    }
    if (tex === 'bricks') for (let y = ya + h / 2; y < yb - 1; y += h) { shapes.push({ d: `M ${x0} ${f(y)} L ${x1} ${f(y)}`, w: 0.6 }); for (let x = x0 + 16; x < x1; x += 22) { shapes.push({ d: `M ${f(x)} ${f(ya + 4)} L ${f(x)} ${f(y)}`, w: 0.6 }); shapes.push({ d: `M ${f(x + 11)} ${f(y)} L ${f(x + 11)} ${f(yb - 4)}`, w: 0.6 }); } }
    // Forest layers: trees of the right height in each band.
    const trees = { emergent: [2, 1.0], canopy: [5, 0.95], understorey: [6, 0.8], shrubs: [8, 0.55] }[tex];
    if (trees) {
      const [count, sc] = trees, span = (x1 - x0) * (tex === 'emergent' ? 0.55 : 0.92), sz = Math.min(h * sc, span / count * 1.35);
      for (let k = 0; k < count; k++) {
        const x = x0 + (tex === 'emergent' ? 26 + k * span / 1.4 : 10 + sz * 0.3 + k * (span - sz * 0.3) / count + sz * 0.15);
        if (tex === 'shrubs') shapes.push({ d: `M ${f(x - sz * 0.4)} ${f(yb - 1)} Q ${f(x - sz * 0.45)} ${f(yb - sz * 0.7)} ${f(x)} ${f(yb - sz * 0.75)} Q ${f(x + sz * 0.45)} ${f(yb - sz * 0.7)} ${f(x + sz * 0.4)} ${f(yb - 1)}`, w: 0.8 });
        else shapes.push({ kit: 'tree', x: f(x), y: f(yb - sz * 0.48 - 1), s: f(sz) });
      }
    }
    if (tex === 'floor') for (let x = x0 + 6; x < x1 - 6; x += 9) shapes.push({ d: `M ${f(x)} ${f(ya + h * 0.5)} Q ${f(x + 2)} ${f(ya + h * 0.3)} ${f(x + 4)} ${f(ya + h * 0.5)}`, w: 0.7 });
    if (tex === 'lines') for (let y = ya + 5; y < yb - 3; y += 5) shapes.push({ d: `M ${x0 + 3} ${f(y)} L ${x1 - 3} ${f(y)}`, w: 0.5 });
    anchors[names[i]] = [f(x0 + (x1 - x0) * 0.74), f(mid)];
  }
  const H = ys[n] + 6;
  // Picture hints that help a learner read the stack (never on the label points).
  if (isAir && /tropo/i.test(names[n - 1])) {
    const ya = ys[n - 1], yb = ys[n], h = yb - ya, ms = Math.min(34, h * 1.2);
    shapes.push({ kit: 'mountain', x: x0 + 34, y: f(yb - ms * 0.4), s: f(ms) });
    shapes.push({ kit: 'cloud', x: x0 + 82, y: f(ya + h * 0.4), s: f(Math.min(26, h)) });
  }
  if (isSea) { // waves on the surface
    let d = `M ${x0} ${top}`; for (let x = x0; x < x1; x += 12) d += ` Q ${f(x + 3)} ${top - 3} ${f(x + 6)} ${top} Q ${f(x + 9)} ${top + 3} ${f(Math.min(x1, x + 12))} ${top}`;
    shapes.push({ d });
  }
  return { w: W, h: f(H), shapes, anchors };
}

export default {
  name: 'layers',
  title: 'Layers (cut-away ball or stacked bands)',
  match: /\b(layers?|structure|interior|inside) of (the )?(earth|planet|sun|atmosphere|skin|soil|ocean|sea|forest|onion|leaf)\b|\b(earth'?s?|atmospheric|skin|soil|ocean|rock|forest) (layers|structure|zones|horizons)\b|\bsoil (profile|horizons?)\b|\bocean zones\b|\b(rock )?strata\b|\bcrust,? mantle\b|\bmantle and core\b|\belectron shells\b/i,
  parts: EARTH,
  synonyms: { 'Crust': ["earth's crust", 'the crust', 'lithosphere'], 'Mantle': ['upper mantle', 'lower mantle', 'the mantle'],
    'Outer core': ['liquid outer core', 'outer core (liquid)'], 'Inner core': ['solid inner core', 'inner core (solid)', 'centre', 'core'] },
  options: '{"layers":[outer/top layer first, 2-7 names], "style":"round" (Earth, Sun, onion, atom shells) or "flat" (skin, soil, atmosphere, ocean, strata, forest, leaf), "thickness":[optional relative sizes]}',
  labels: EARTH,
  build(opts = {}) {
    let names = (Array.isArray(opts.layers) ? opts.layers : Array.isArray(opts.items) ? opts.items : [])
      .map(l => String(typeof l === 'string' ? l : l?.name || l?.text || '').trim().slice(0, 40)).filter(Boolean);
    names = [...new Set(names)].slice(0, 7);
    if (names.length < 2) names = EARTH.slice();
    let thick = Array.isArray(opts.thickness) ? opts.thickness.slice(0, names.length) : null;
    const title = String(opts.title || '');
    const style = pickStyle(names, title, opts.style);
    const flip = () => { names.reverse(); if (thick) { while (thick.length < names.length) thick.push(undefined); thick.reverse(); } };
    // Round: drawn outside-in, so a list that starts at the centre is turned round.
    if (style === 'round' && CENTRE.test(names[0]) && !/outer/i.test(names[0])) flip();
    // Flat: drawn top to bottom, so a list that starts at the bottom (troposphere, bedrock) is turned round.
    if (style === 'flat' && BOTTOM.test(names[0]) && !BOTTOM.test(names[names.length - 1])) flip();
    const built = style === 'round' ? round(names, thick, title) : flat(names, thick, title);
    return { ...built, labels: names };
  },
};
