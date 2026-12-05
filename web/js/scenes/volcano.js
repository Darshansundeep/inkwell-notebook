// A volcano in cross-section, as textbooks draw it: cone of ash and lava layers, crater, main vent from the
// magma chamber, a side vent, lava flowing down the side and an ash cloud above. Coordinates: 220 x 190.
const tri = (pts) => ({ shape: 'polygon', points: pts });
export default {
  name: 'volcano',
  title: 'Volcano (cross-section)',
  match: /\b(volcano(es)?|volcanic|lava|magma|eruptions?|erupt(s|ing)?)\b/i,
  parts: ['Ash cloud', 'Crater', 'Main vent', 'Side vent', 'Lava flow', 'Layers of ash and lava', 'Magma chamber', 'Crust'],
  synonyms: { 'Main vent': ['vent', 'conduit', 'pipe', 'central vent'], 'Side vent': ['secondary vent', 'parasitic cone', 'side vents'], 'Lava flow': ['lava'],
    'Layers of ash and lava': ['layers', 'strata', 'cone', 'ash and lava layers', 'layers of lava', 'layers of ash'], 'Magma chamber': ['magma', 'magma reservoir'],
    'Ash cloud': ['ash', 'gas and ash', 'eruption cloud', 'volcanic bombs'], 'Crust': ['earth crust', 'bedrock', "earth's crust"] },
  labels: ['Ash cloud', 'Crater', 'Main vent', 'Lava flow', 'Layers of ash and lava', 'Magma chamber'],
  build() {
    const shapes = [
      // ground surface either side of the volcano
      { d: 'M 0 140 L 22 140' }, { d: 'M 198 140 L 220 140' },
      // crust: rock layers under the ground (a few strata lines, not a fill, so the magma stands out)
      { d: 'M 0 152 L 64 152' }, { d: 'M 156 152 L 220 152' }, { d: 'M 0 166 L 60 166' }, { d: 'M 160 166 L 220 166' }, { d: 'M 0 180 L 70 180' }, { d: 'M 150 180 L 220 180' },
      // the cone, with a dip for the crater
      { d: 'M 22 140 Q 66 112 92 52 L 99 58 L 121 58 L 128 52 Q 154 112 198 140' },
      // layers of ash and lava inside the cone
      { d: 'M 44 132 Q 76 104 95 64' }, { d: 'M 125 64 Q 144 104 176 132' },
      { d: 'M 66 124 Q 86 98 98 70' }, { d: 'M 122 70 Q 134 98 154 124' },
      // main vent (conduit) from the magma chamber to the crater
      { d: 'M 105 157 L 105 58' }, { d: 'M 115 157 L 115 58' },
      // side vent
      { d: 'M 115 112 Q 134 104 150 90' }, { d: 'M 115 121 Q 138 113 156 98' },
      // magma chamber (shaded) deep in the crust
      { d: 'M 66 170 Q 66 156 110 156 Q 154 156 154 170 Q 154 186 110 186 Q 66 186 66 170 Z', fill: 'dense' },
      // lava flowing down the left side
      { d: 'M 93 54 Q 84 76 74 90 Q 66 100 56 108 Q 66 106 76 98 Q 88 84 97 62 Z', fill: 'dense' },
      // ash cloud above the crater (one puffy outline) and gas rising into it
      { d: 'M 88 34 Q 80 22 94 18 Q 98 4 116 8 Q 130 0 138 14 Q 152 16 146 30 Q 150 42 134 40 Q 122 48 110 40 Q 96 46 88 34 Z', fill: 'light' },
      { d: 'M 106 52 L 108 44' }, { d: 'M 114 52 L 114 44' },
    ];
    const anchors = {
      'Ash cloud': [120, 22], 'Crater': [110, 57], 'Main vent': [110, 132], 'Side vent': [143, 99], 'Lava flow': [76, 92],
      'Layers of ash and lava': [160, 124], 'Magma chamber': [96, 172], 'Crust': [30, 166],
    };
    return { w: 220, h: 190, shapes, anchors };
  },
};
