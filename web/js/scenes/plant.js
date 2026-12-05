// A flowering plant, as school books draw it: the shoot above the soil (flower, bud, leaves with veins,
// stem with nodes and a branch) and the root system below (tap root, lateral roots, root hairs).
// With {"show":"flower"}: a flower cut in half lengthways (sepal, petal, stamen = anther + filament,
// carpel = stigma + style + ovary with ovules, on the receptacle).
const r1 = v => Math.round(v * 10) / 10;
// Points given in a local frame (x along the part, y across it) placed at (ox, oy), turned by `deg`.
const frame = (ox, oy, deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return (x, y) => `${r1(ox + x * c - y * s)} ${r1(oy + x * s + y * c)}`; };

// A leaf on a short stalk (petiole) from (x, y), pointing at `deg`, with midrib and side veins.
function leaf(x, y, deg, L = 46, W = 15) {
  const P = frame(x, y, deg), p = 7, e = p + L;
  const out = [
    { d: `M ${P(0, 0)} L ${P(p, 0)}`, w: 1.4 },
    { d: `M ${P(p, 0)} C ${P(p + L * 0.25, -W)} ${P(p + L * 0.7, -W * 0.9)} ${P(e, 0)} C ${P(p + L * 0.7, W * 0.9)} ${P(p + L * 0.25, W)} ${P(p, 0)} Z` },
    { d: `M ${P(p, 0)} L ${P(e - 3, 0)}` },
  ];
  for (const f of [0.22, 0.42, 0.62, 0.8]) {
    const vx = p + L * f, reach = W * (f < 0.5 ? 0.62 : 0.5) * (1 - f * 0.35);
    out.push({ d: `M ${P(vx, 0)} Q ${P(vx + 5, -reach * 0.5)} ${P(vx + 9, -reach)}` }, { d: `M ${P(vx, 0)} Q ${P(vx + 5, reach * 0.5)} ${P(vx + 9, reach)}` });
  }
  return { shapes: out, vein: P(p + L * 0.42 + 6, -W * 0.38), blade: P(p + L * 0.55, W * 0.45) };
}

function wholePlant() {
  const shapes = [];
  // soil line and a few soil grains
  shapes.push({ d: 'M 8 172 L 212 172', w: 1.6 });
  for (const [x, y] of [[22, 186], [34, 214], [18, 240], [44, 258], [190, 188], [204, 222], [176, 252], [200, 260], [60, 182], [160, 182]]) shapes.push({ shape: 'circle', x, y, r: 1.6 });
  for (const [x, y] of [[16, 202], [196, 206], [30, 230], [188, 236], [56, 248], [170, 266]]) shapes.push({ shape: 'circle', x, y, r: 1.1 });
  // stem
  shapes.push({ d: 'M 107 172 C 106 132 108 92 108 50', w: 1.4 }, { d: 'M 113 172 C 114 132 112 92 112 50', w: 1.4 });
  // nodes (slight swellings where leaves and the branch join)
  for (const y of [142, 106, 80]) shapes.push({ d: `M 105 ${y} Q 110 ${y + 3} 115 ${y}` });
  // leaves
  const l1 = leaf(106, 142, 200, 52, 16), l2 = leaf(114, 106, -22, 48, 15), l3 = leaf(114, 158, -8, 34, 11);
  shapes.push(...l1.shapes, ...l2.shapes, ...l3.shapes);
  // branch with a bud
  shapes.push({ d: 'M 107 84 Q 88 66 72 54', w: 1.4 }, { d: 'M 107 77 Q 92 62 76 50', w: 1.4 });
  shapes.push({ d: 'M 72 54 Q 62 50 62 40 Q 66 28 74 24 Q 78 34 78 44 Q 78 50 76 50 Z', fill: 'light' });
  shapes.push({ d: 'M 72 54 Q 64 50 62 44' }, { d: 'M 76 50 Q 80 46 80 40' });
  // flower: sepals, petals round the centre
  shapes.push({ d: 'M 108 50 Q 100 46 96 40' }, { d: 'M 112 50 Q 120 46 124 40' });
  const cx = 110, cy = 30;
  for (let i = 0; i < 7; i++) {
    const P = frame(cx, cy, -90 + i * (360 / 7) + 12);
    shapes.push({ d: `M ${P(5, 0)} C ${P(10, -9)} ${P(22, -8)} ${P(24, 0)} C ${P(22, 8)} ${P(10, 9)} ${P(5, 0)} Z` });
  }
  shapes.push({ shape: 'circle', x: cx, y: cy, r: 5.5, fill: 'dense' });
  // roots: tap root, lateral roots with smaller branches, root hairs near the tips
  shapes.push({ d: 'M 107 172 Q 108 220 110 264 Q 112 220 113 172', w: 1.4 });
  const laterals = [
    'M 108 184 Q 86 190 58 214', 'M 112 186 Q 136 192 162 212', 'M 109 204 Q 92 214 76 240', 'M 111 208 Q 130 218 146 242',
    'M 110 228 Q 98 238 92 256', 'M 110 230 Q 122 240 128 258', 'M 80 196 Q 74 206 72 216', 'M 140 196 Q 148 206 150 218',
  ];
  for (const d of laterals) shapes.push({ d });
  const hairs = [];
  for (let y = 238; y <= 256; y += 4) { const x = 110; hairs.push(`M ${x - 1.5} ${y} L ${x - 6} ${y - 2}`, `M ${x + 1.5} ${y} L ${x + 6} ${y - 2}`); }
  for (const d of hairs) shapes.push({ d });
  const anchors = {
    'Flower': [110, 30], 'Petal': [110, 11], 'Bud': [70, 36], 'Leaf': l2.blade.split(' ').map(Number), 'Vein': l1.vein.split(' ').map(Number),
    'Stem': [110, 124], 'Node': [110, 107], 'Branch': [90, 66], 'Soil': [22, 172],
    'Root': [110, 214], 'Lateral roots': [72, 203], 'Root hairs': [116, 247],
  };
  return { w: 220, h: 270, shapes, anchors, labels: ['Flower', 'Bud', 'Leaf', 'Stem', 'Node', 'Root', 'Lateral roots', 'Root hairs'], title: 'Parts of a flowering plant' };
}

function flowerSection() {
  const shapes = [
    // flower stalk and receptacle
    { d: 'M 106 228 L 106 188', w: 1.4 }, { d: 'M 114 228 L 114 188', w: 1.4 },
    { d: 'M 106 188 Q 92 184 86 172 L 134 172 Q 128 184 114 188', fill: 'light' },
    // sepals
    { d: 'M 88 176 Q 70 180 56 198 Q 76 194 94 182 Z', fill: 'light' }, { d: 'M 132 176 Q 150 180 164 198 Q 144 194 126 182 Z', fill: 'light' },
    // petals
    { d: 'M 88 172 C 50 162 24 120 28 62 C 40 100 60 140 90 168 Z' }, { d: 'M 132 172 C 170 162 196 120 192 62 C 180 100 160 140 130 168 Z' },
    // carpel: ovary with ovules, style, stigma
    { d: 'M 107.5 126 C 88 134 90 172 110 172 C 130 172 132 134 112.5 126' },
    { d: 'M 107.5 126 L 107.5 62' }, { d: 'M 112.5 126 L 112.5 62' },
    { d: 'M 105 63 Q 99 52 106 53 Q 110 46 114 53 Q 121 52 115 63 Z', fill: 'dense' },
    { shape: 'circle', x: 110, y: 141, r: 3.6 }, { shape: 'circle', x: 110, y: 152, r: 3.6 }, { shape: 'circle', x: 110, y: 163, r: 3.6 },
    // stamens: filament with anther (two on each side)
    { d: 'M 97 172 C 91 140 84 110 80 86', w: 1.2 }, { d: 'M 79 66 C 86 68 86 84 80 87 C 73 84 72 68 79 66 Z', fill: 'dense' },
    { d: 'M 123 172 C 129 140 136 110 140 86', w: 1.2 }, { d: 'M 141 66 C 148 68 147 84 140 87 C 134 84 134 68 141 66 Z', fill: 'dense' },
    { d: 'M 92 172 C 82 146 70 122 62 104', w: 1.2 }, { d: 'M 60 86 C 67 87 68 102 62 105 C 55 103 54 88 60 86 Z', fill: 'dense' },
    { d: 'M 128 172 C 138 146 150 122 158 104', w: 1.2 }, { d: 'M 160 86 C 166 88 166 103 158 105 C 152 102 153 87 160 86 Z', fill: 'dense' },
  ];
  const anchors = {
    'Stigma': [110, 56], 'Style': [110, 96], 'Ovary': [126, 152], 'Ovule': [110, 152], 'Carpel': [94, 146],
    'Anther': [79, 76], 'Filament': [88, 126], 'Stamen': [132, 126], 'Petal': [36, 110], 'Sepal': [70, 187],
    'Receptacle': [110, 180], 'Flower stalk': [114, 212],
  };
  return { w: 220, h: 232, shapes, anchors, labels: ['Stigma', 'Style', 'Ovary', 'Ovule', 'Anther', 'Filament', 'Petal', 'Sepal'], title: 'Parts of a flower (cut open)' };
}

const FLOWER_WORDS = /\b(stamens?|anthers?|filaments?|stigmas?|styles?|ovar(y|ies)|ovules?|carpels?|pistils?|sepals?|receptacle|pollinat\w*|fertili[sz]\w*|parts of (a|the) flower|flower parts|reproductive parts)\b/i;
const textOf = d => [d.show, d.view, d.title, d.topic, d.text, d.caption, d.question, ...(Array.isArray(d.labels) ? d.labels.map(l => (typeof l === 'string' ? l : l?.text)) : [])]
  .filter(v => typeof v === 'string').join(' ');

export default {
  name: 'plant',
  title: 'A flowering plant (and a flower cut open)',
  match: /\b((parts of (a |the )?)?plants?(?! cells?)|flowers?|flowering|pollinat\w*|roots?|root hairs?|stems?|leaf|leaves|petals?|stamens?|pistils?|carpels?|sepals?|tap ?roots?|fibrous roots?)\b|पौध/i,
  parts: ['Flower', 'Petal', 'Bud', 'Leaf', 'Vein', 'Stem', 'Node', 'Branch', 'Root', 'Root hairs', 'Lateral roots', 'Soil',
    'Sepal', 'Stamen', 'Anther', 'Filament', 'Carpel', 'Stigma', 'Style', 'Ovary', 'Ovule', 'Receptacle', 'Flower stalk'],
  synonyms: {
    'Flower': ['bloom', 'blossom'], 'Bud': ['flower bud', 'axillary bud'], 'Leaf': ['leaves', 'leaf blade', 'lamina'], 'Vein': ['veins', 'midrib'],
    'Stem': ['shoot', 'main stem'], 'Node': ['nodes'], 'Branch': ['branches'],
    'Root': ['roots', 'tap root', 'taproot', 'main root', 'primary root'], 'Root hairs': ['root hair'], 'Lateral roots': ['lateral root', 'secondary roots', 'side roots'],
    'Soil': ['ground', 'soil line', 'ground level'],
    'Carpel': ['pistil', 'gynoecium'], 'Stamen': ['stamens', 'androecium'], 'Anther': ['anthers', 'pollen sac'], 'Ovule': ['ovules', 'egg cell'],
    'Flower stalk': ['pedicel', 'stalk', 'peduncle'], 'Sepal': ['sepals', 'calyx'],
  },
  labels: ['Flower', 'Bud', 'Leaf', 'Stem', 'Node', 'Root', 'Lateral roots', 'Root hairs'],
  options: '{"show":"flower"} for a flower cut open (sepal, petal, stamen, anther, filament, carpel, stigma, style, ovary, ovule); default is the whole plant',
  build(d = {}) {
    const show = String(d?.show || d?.view || '').toLowerCase();
    if (show === 'plant' || show === 'whole') return wholePlant();
    return show === 'flower' || FLOWER_WORDS.test(textOf(d || {})) ? flowerSection() : wholePlant();
  },
};
