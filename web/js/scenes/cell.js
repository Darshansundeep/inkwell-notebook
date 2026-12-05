// Cells as seen under a microscope, drawn the school-textbook way.
//   animal:   irregular cell membrane, cytoplasm, nucleus with nucleolus, mitochondria, ribosomes, rough ER,
//             Golgi apparatus, small vacuoles.
//   plant:    box-shaped cell wall with the cell membrane just inside, a large central vacuole, chloroplasts,
//             the nucleus pushed to one side, mitochondria, cytoplasm.
//   bacteria: capsule-shaped cell with cell wall, cell membrane, cytoplasm, a loop of DNA (no nucleus),
//             plasmids, ribosomes and a flagellum.
const r1 = v => Math.round(v * 10) / 10;
const dots = pts => pts.map(([x, y]) => ({ shape: 'circle', x, y, r: 1.3, fill: 'dense' }));
// A closed wobbly outline round (cx, cy) from a radius function.
function blob(cx, cy, rx, ry, wob, n = 64) {
  const p = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI, k = wob(a); p.push(`${r1(cx + Math.cos(a) * rx * k)} ${r1(cy + Math.sin(a) * ry * k)}`); }
  return `M ${p[0]} L ${p.slice(1).join(' L ')} Z`;
}
// A capsule (stadium) outline from x0..x1, y0..y1.
function stadium(x0, y0, x1, y1) {
  const r = (y1 - y0) / 2;
  return `M ${x0 + r} ${y0} L ${x1 - r} ${y0} A ${r} ${r} 0 0 1 ${x1 - r} ${y1} L ${x0 + r} ${y1} A ${r} ${r} 0 0 1 ${x0 + r} ${y0} Z`;
}
// A rounded rectangle outline.
const rounded = (x0, y0, x1, y1, c) => `M ${x0 + c} ${y0} L ${x1 - c} ${y0} Q ${x1} ${y0} ${x1} ${y0 + c} L ${x1} ${y1 - c} Q ${x1} ${y1} ${x1 - c} ${y1} L ${x0 + c} ${y1} Q ${x0} ${y1} ${x0} ${y1 - c} L ${x0} ${y0 + c} Q ${x0} ${y0} ${x0 + c} ${y0} Z`;

function animal() {
  const shapes = [
    { d: blob(110, 90, 100, 78, a => 1 + 0.035 * Math.sin(3 * a + 0.4) + 0.025 * Math.sin(5 * a + 1.3)), w: 1.6 },   // cell membrane
    { shape: 'circle', x: 96, y: 88, r: 26, w: 1.4 }, { shape: 'circle', x: 96, y: 88, r: 23 },                   // nucleus (double membrane)
    { shape: 'circle', x: 102, y: 84, r: 8, fill: 'dense' },                                                       // nucleolus
    // rough endoplasmic reticulum: folded sheets beside the nucleus, studded with ribosomes
    { shape: 'arc', x: 96, y: 88, r: 32, from: -60, to: 45 }, { shape: 'arc', x: 96, y: 88, r: 36, from: -55, to: 40 },
    { shape: 'arc', x: 96, y: 88, r: 42, from: -50, to: 35 }, { shape: 'arc', x: 96, y: 88, r: 46, from: -45, to: 30 },
    // Golgi apparatus: a stack of curved sacs with small vesicles
    { shape: 'arc', x: 196, y: 152, r: 28, from: 196, to: 256 }, { shape: 'arc', x: 196, y: 152, r: 33, from: 194, to: 258 },
    { shape: 'arc', x: 196, y: 152, r: 38, from: 196, to: 256 }, { shape: 'arc', x: 196, y: 152, r: 43, from: 200, to: 252 },
    { shape: 'circle', x: 160, y: 128, r: 2.2 }, { shape: 'circle', x: 184, y: 104, r: 2.2 }, { shape: 'circle', x: 154, y: 118, r: 1.8 },
    // mitochondria
    { kit: 'mitochondrion', x: 50, y: 128, s: 34, rot: 28 }, { kit: 'mitochondrion', x: 150, y: 40, s: 30, rot: -18 },
    { kit: 'mitochondrion', x: 102, y: 150, s: 26, rot: 6 },
    // small vacuoles
    { shape: 'circle', x: 48, y: 58, r: 8 }, { shape: 'circle', x: 132, y: 154, r: 5 },
  ];
  const er = [];
  for (const [r, a0, a1] of [[32, -60, 45], [36, -55, 40], [42, -50, 35], [46, -45, 30]]) for (let a = a0 + 6; a < a1; a += 12) er.push([r1(96 + Math.cos(a * Math.PI / 180) * (r + 1.8)), r1(88 + Math.sin(a * Math.PI / 180) * (r + 1.8))]);
  shapes.push(...er.map(([x, y]) => ({ shape: 'circle', x, y, r: 0.9, fill: 'dense' })));
  shapes.push(...dots([[30, 90], [40, 102], [62, 88], [76, 128], [70, 40], [96, 28], [178, 70], [190, 86], [166, 74], [132, 132], [86, 168], [56, 154], [150, 168], [26, 116]]));
  const anchors = {
    'Cell membrane': [26, 52], 'Cytoplasm': [48, 110], 'Nucleus': [71, 94], 'Nucleolus': [102, 84], 'Mitochondrion': [50, 128],
    'Ribosomes': [178, 70], 'Endoplasmic reticulum': [136, 76], 'Golgi apparatus': [172, 124], 'Vacuole': [48, 58],
  };
  return { w: 220, h: 180, shapes, anchors, labels: ['Cell membrane', 'Cytoplasm', 'Nucleus', 'Nucleolus', 'Mitochondrion', 'Ribosomes', 'Endoplasmic reticulum', 'Golgi apparatus'], title: 'An animal cell' };
}

function plant() {
  const shapes = [
    // cell wall: a firm double layer
    { d: 'M 6 6 L 214 6 L 214 164 L 6 164 Z', w: 1.8 }, { d: 'M 12 12 L 208 12 L 208 158 L 12 158 Z', w: 1.2 },
    { d: rounded(16, 16, 204, 154, 8) },                                                       // cell membrane
    { d: rounded(58, 38, 186, 134, 22), w: 1.4 },                                              // large central vacuole
    { shape: 'circle', x: 36, y: 44, r: 15, w: 1.4 }, { shape: 'circle', x: 38, y: 42, r: 4.5, fill: 'dense' },   // nucleus, nucleolus
    // chloroplasts round the edge of the cell
    { kit: 'chloroplast', x: 92, y: 27, s: 26 }, { kit: 'chloroplast', x: 146, y: 27, s: 26, rot: 4 },
    { kit: 'chloroplast', x: 195, y: 64, s: 24, rot: 90 }, { kit: 'chloroplast', x: 195, y: 114, s: 24, rot: 86 },
    { kit: 'chloroplast', x: 74, y: 144, s: 26 }, { kit: 'chloroplast', x: 132, y: 145, s: 26, rot: -4 }, { kit: 'chloroplast', x: 37, y: 116, s: 24, rot: 90 },
    { kit: 'mitochondrion', x: 37, y: 80, s: 20, rot: 90 }, { kit: 'mitochondrion', x: 176, y: 146, s: 18 },
    ...dots([[26, 140], [52, 148], [24, 64], [50, 22], [118, 22], [172, 20], [198, 140], [198, 90], [104, 150]]),
  ];
  const anchors = {
    'Cell wall': [110, 9], 'Cell membrane': [204, 40], 'Vacuole': [122, 86], 'Nucleus': [28, 48], 'Nucleolus': [38, 42],
    'Chloroplast': [146, 27], 'Mitochondrion': [37, 80], 'Cytoplasm': [36, 140], 'Ribosomes': [198, 140],
  };
  return { w: 220, h: 170, shapes, anchors, labels: ['Cell wall', 'Cell membrane', 'Cytoplasm', 'Nucleus', 'Vacuole', 'Chloroplast', 'Mitochondrion'], title: 'A plant cell' };
}

function bacteria() {
  const dna = [];
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * 2 * Math.PI;
    dna.push(`${r1(90 + (30 + 7 * Math.sin(7 * a)) * Math.cos(a))} ${r1(70 + (16 + 7 * Math.sin(7 * a + 1.2)) * Math.sin(a))}`);
  }
  const shapes = [
    { d: stadium(16, 30, 176, 110), w: 1.8 },                                                  // cell wall
    { d: stadium(22, 36, 170, 104) },                                                          // cell membrane
    { d: `M ${dna[0]} L ${dna.slice(1).join(' L ')} Z` },                                      // DNA loop (nucleoid)
    { shape: 'circle', x: 146, y: 52, r: 6.5 }, { shape: 'circle', x: 146, y: 52, r: 4.5 },   // plasmids
    { shape: 'circle', x: 46, y: 90, r: 5.5 }, { shape: 'circle', x: 46, y: 90, r: 3.6 },
    { d: 'M 176 70 Q 184 57 192 70 T 208 70 T 224 70 T 238 64', w: 1.6 },                     // flagellum
    ...dots([[42, 56], [54, 48], [68, 98], [126, 96], [156, 72], [114, 44], [32, 72], [158, 88], [100, 100], [78, 44]]),
  ];
  const anchors = {
    'Cell wall': [66, 30], 'Cell membrane': [136, 104], 'Cytoplasm': [140, 78], 'DNA': [90, 47], 'Plasmid': [146, 45.5],
    'Ribosomes': [126, 96], 'Flagellum': [208, 70],
  };
  return { w: 240, h: 140, shapes, anchors, labels: ['Cell wall', 'Cell membrane', 'Cytoplasm', 'DNA', 'Plasmid', 'Ribosomes', 'Flagellum'], title: 'A bacterial cell' };
}

const textOf = d => [d.type, d.cell, d.title, d.topic, d.text, d.caption, d.question, ...(Array.isArray(d.labels) ? d.labels.map(l => (typeof l === 'string' ? l : l?.text)) : [])]
  .filter(v => typeof v === 'string').join(' ').toLowerCase();
function pickType(d) {
  const t = String(d.cell || d.variant || (d.type !== 'diagram' ? d.type : '') || '').toLowerCase();
  if (/bacteri|prokaryot/.test(t)) return 'bacteria';
  if (/plant/.test(t)) return 'plant';
  if (/animal|human/.test(t)) return 'animal';
  const w = textOf(d);
  if (/bacteri|prokaryot|plasmid|flagell|nucleoid/.test(w)) return 'bacteria';
  if (/chloroplast|cell wall|plant/.test(w)) return 'plant';
  return 'animal';
}

export default {
  name: 'cell',
  title: 'Cells (animal, plant, bacterial)',
  match: /^(?!.*\b(electric|electrical|battery|batteries|solar|fuel|dry|circuits?|atoms?|atomic|spreadsheet|excel|phones?|mobile|prison|jail|towers?)\b).*\b(cells?|organelles?|nucle(us|i)|nucleolus|mitochondri(a|on|al)|chloroplasts?|ribosomes?|cytoplasm|vacuoles?|golgi|endoplasmic reticulum|bacteri(a|um|al)|prokaryot\w*|eukaryot\w*|plasmids?)\b/is,
  parts: ['Cell membrane', 'Cell wall', 'Nucleus', 'Nucleolus', 'Cytoplasm', 'Mitochondrion', 'Ribosomes', 'Vacuole', 'Chloroplast',
    'Endoplasmic reticulum', 'Golgi apparatus', 'Flagellum', 'Plasmid', 'DNA'],
  synonyms: {
    'Cell membrane': ['membrane', 'plasma membrane', 'cell surface membrane'],
    'Nucleus': ['nuclear membrane', 'nuclear envelope'],
    'Mitochondrion': ['mitochondria'], 'Ribosomes': ['ribosome'], 'Vacuole': ['vacuoles', 'central vacuole', 'large vacuole', 'sap vacuole'],
    'Chloroplast': ['chloroplasts'], 'Endoplasmic reticulum': ['er', 'rough er', 'rough endoplasmic reticulum'],
    'Golgi apparatus': ['golgi body', 'golgi', 'golgi complex'], 'Flagellum': ['flagella', 'tail'], 'Plasmid': ['plasmids'],
    'DNA': ['nucleoid', 'chromosomal dna', 'loop of dna', 'genetic material', 'chromosome'],
  },
  labels: ['Cell membrane', 'Cytoplasm', 'Nucleus', 'Nucleolus', 'Mitochondrion', 'Ribosomes', 'Endoplasmic reticulum', 'Golgi apparatus'],
  options: '{"cell":"animal"|"plant"|"bacteria"}',
  build(d = {}) {
    const type = pickType(d || {});
    return type === 'plant' ? plant() : type === 'bacteria' ? bacteria() : animal();
  },
};
