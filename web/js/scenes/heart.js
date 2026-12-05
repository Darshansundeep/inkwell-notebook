// The human heart in the classic school front-view section. Seen from the front, so the heart's RIGHT
// side is on the LEFT of the picture. Oxygen-poor blood (shaded) comes in through the venae cavae to the
// right atrium, passes the tricuspid valve into the right ventricle and leaves by the pulmonary artery
// for the lungs; oxygen-rich blood (unshaded) returns in the pulmonary veins to the left atrium, passes
// the bicuspid (mitral) valve into the thick-walled left ventricle and leaves by the aorta.
// Coordinates: 240 x 262.
const r1 = v => Math.round(v * 10) / 10;
// A blood-flow arrow: shaft plus a small solid head.
function arrow(x1, y1, x2, y2, head = 6) {
  const a = Math.atan2(y2 - y1, x2 - x1), b = 0.42;
  return [
    { d: `M ${x1} ${y1} L ${x2} ${y2}`, w: 1.5 },
    { shape: 'polygon', points: [[x2, y2], [r1(x2 - head * Math.cos(a - b)), r1(y2 - head * Math.sin(a - b))], [r1(x2 - head * Math.cos(a + b)), r1(y2 - head * Math.sin(a + b))]], fill: 'dense' },
  ];
}

export default {
  name: 'heart',
  title: 'The human heart (front view, section)',
  match: /\b((?<!by )hearts?|cardiac|chambers of the heart|atri(um|a)|ventricles?|circulation of (the )?blood|blood circulation|blood flow through|double circulation|aorta|vena cava)\b/i,
  parts: ['Right atrium', 'Left atrium', 'Right ventricle', 'Left ventricle', 'Septum', 'Aorta', 'Pulmonary artery', 'Pulmonary veins',
    'Superior vena cava', 'Inferior vena cava', 'Tricuspid valve', 'Bicuspid valve', 'Pulmonary valve', 'Aortic valve', 'Oxygen-poor blood', 'Oxygen-rich blood'],
  synonyms: {
    'Right atrium': ['right auricle'], 'Left atrium': ['left auricle'],
    'Septum': ['interventricular septum', 'ventricular septum', 'septum wall', 'wall between ventricles'],
    'Aorta': ['aortic arch', 'arch of aorta', 'artery to the body'],
    'Pulmonary artery': ['pulmonary arteries', 'pulmonary trunk', 'artery to the lungs'],
    'Pulmonary veins': ['pulmonary vein', 'veins from the lungs'],
    'Superior vena cava': ['vena cava', 'venae cavae', 'vena cavae', 'superior venae cavae', 'precaval vein', 'vein from the upper body'],
    'Inferior vena cava': ['postcaval vein', 'vein from the lower body'],
    'Tricuspid valve': ['tricuspid', 'right atrioventricular valve', 'right av valve'],
    'Bicuspid valve': ['mitral valve', 'mitral', 'bicuspid', 'left atrioventricular valve', 'left av valve'],
    'Pulmonary valve': ['semilunar valve', 'semilunar valves', 'pulmonary semilunar valve', 'pulmonic valve'],
    'Aortic valve': ['aortic semilunar valve'],
    'Oxygen-poor blood': ['deoxygenated blood', 'deoxygenated', 'oxygen poor blood', 'blood low in oxygen'],
    'Oxygen-rich blood': ['oxygenated blood', 'oxygenated', 'oxygen rich blood', 'blood rich in oxygen'],
  },
  labels: ['Superior vena cava', 'Right atrium', 'Right ventricle', 'Pulmonary artery', 'Aorta', 'Left atrium', 'Left ventricle', 'Pulmonary veins'],
  options: 'none (front view: the heart\'s right side is on the left of the picture; shaded = oxygen-poor blood)',
  build() {
    // Right side (oxygen-poor): one shaded cavity running SVC -> right atrium -> right ventricle -> pulmonary
    // artery and its branches, with the inferior vena cava joining from below. The branch to the right lung
    // passes behind the superior vena cava.
    const poor = 'M 68 6 L 68 96 Q 86 98 86 114 L 86 140 Q 86 150 81 155 Q 90 152 92 144 L 92 72 L 69 72 L 69 58 L 238 58 L 238 72 '
      + 'L 110 72 L 110 148 Q 116 186 108 220 Q 100 238 80 236 Q 54 232 49 206 L 48 178 Q 50 162 59 156 L 38 156 '
      + 'L 34 250 L 18 250 L 22 152 C 15 124 22 98 50 96 L 50 6 Z';
    // Left side (oxygen-rich): pulmonary veins -> left atrium -> left ventricle -> aorta (unshaded).
    const rich = 'M 136 72 L 136 120 Q 140 140 160 153 Q 151 148 150 138 L 150 104 Q 150 94 160 94 L 196 94 Q 206 94 206 100 '
      + 'L 238 100 L 238 110 L 206 110 L 206 120 L 238 120 L 238 130 L 206 130 L 206 142 Q 206 150 195 153 Q 206 158 206 174 '
      + 'Q 206 214 186 232 Q 166 246 146 234 Q 126 216 126 176 L 126 166 Q 120 160 118 148 L 118 72';
    const shapes = [
      { d: poor, fill: 'hatch' },
      { d: 'M 50 58 L 12 58 L 12 72 L 50 72', fill: 'hatch' },            // right pulmonary artery, beyond the vena cava
      { d: rich },
      // aorta: ascending (behind the pulmonary artery), arch, and descending behind the heart
      { d: 'M 118 58 L 118 40 C 118 2 208 2 208 40 L 208 58' }, { d: 'M 136 58 L 136 40 C 136 22 190 22 190 40 L 190 58' },
      { d: 'M 190 72 L 190 86 L 208 86 L 208 72' },
      // outer wall of the heart (thin over the right ventricle, thick over the left)
      { d: 'M 50 86 C 8 86 2 140 21 168', w: 1.4 },
      { d: 'M 38 176 C 38 214 58 240 92 244 C 118 248 138 260 160 258 Q 202 250 218 214 Q 228 186 226 162 Q 225 140 212 130', w: 1.4 },
      { d: 'M 212 120 L 212 110', w: 1.4 }, { d: 'M 212 100 Q 212 86 196 86 L 152 86 Q 140 86 136 90', w: 1.4 },
      { d: 'M 110 88 L 118 88', w: 1.4 }, { d: 'M 68 86 Q 80 82 92 86', w: 1.4 },
      // valves: tricuspid and bicuspid flaps held by tendons; semilunar cusps at the bases of the arteries
      { d: 'M 81 155 L 74 174', w: 2 }, { d: 'M 59 156 L 64 174', w: 2 },
      { d: 'M 74 174 L 78 198' }, { d: 'M 64 174 L 60 198' }, { d: 'M 56 204 Q 60 194 64 204' }, { d: 'M 74 204 Q 78 194 82 204' },
      { d: 'M 160 153 L 170 174', w: 2 }, { d: 'M 195 153 L 187 174', w: 2 },
      { d: 'M 170 174 L 168 200' }, { d: 'M 187 174 L 190 200' }, { d: 'M 163 206 Q 168 196 173 206' }, { d: 'M 185 206 Q 190 196 195 206' },
      { d: 'M 92 92 Q 96.5 100 101 92 Q 105.5 100 110 92', w: 1.6 }, { d: 'M 118 92 Q 122.5 100 127 92 Q 131.5 100 136 92', w: 1.6 },
      // blood flow
      ...arrow(59, 14, 59, 52), ...arrow(26, 242, 29, 184), ...arrow(70, 118, 70, 150),
      ...arrow(99, 218, 100, 104), ...arrow(214, 65, 234, 65), ...arrow(42, 65, 18, 65),
      ...arrow(236, 105, 214, 105), ...arrow(236, 125, 214, 125), ...arrow(178, 106, 178, 150),
      ...arrow(158, 228, 128, 104), ...arrow(152, 18, 174, 18),
    ];
    const anchors = {
      'Superior vena cava': [59, 32], 'Inferior vena cava': [26, 222], 'Right atrium': [42, 124], 'Right ventricle': [86, 222],
      'Pulmonary artery': [101, 80], 'Aorta': [163, 15], 'Left atrium': [190, 112], 'Left ventricle': [180, 220],
      'Pulmonary veins': [226, 125], 'Septum': [120, 196], 'Tricuspid valve': [77, 166], 'Bicuspid valve': [189, 166],
      'Pulmonary valve': [105, 96], 'Aortic valve': [127, 96], 'Oxygen-poor blood': [32, 142], 'Oxygen-rich blood': [166, 128],
    };
    return { w: 240, h: 262, shapes, anchors };
  },
};
