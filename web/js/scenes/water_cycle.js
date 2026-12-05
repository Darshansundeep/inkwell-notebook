// The water cycle, as textbooks draw it: the Sun heats the sea and water evaporates; plants give off water
// vapour (transpiration); the vapour cools and condenses into clouds; rain falls on the hills
// (precipitation); water runs back over the land to the sea (surface run-off, collection) and soaks into
// the ground (infiltration) to become groundwater, which also seeps back to the sea. Coordinates: 240 x 190.
const f = v => Math.round(v * 10) / 10;
// An arrow head at (x, y) pointing along the direction from (px, py).
const head = (px, py, x, y, len = 5) => {
  const a = Math.atan2(y - py, x - px), p = t => `${f(x - len * Math.cos(a + t))} ${f(y - len * Math.sin(a + t))}`;
  return { d: `M ${p(0.45)} L ${f(x)} ${f(y)} L ${p(-0.45)}`, w: 1.2 };
};
// A wavy rising arrow (water vapour) from (x0, y0) to (x1, y1).
const vapour = (x0, y0, x1, y1, amp = 3) => {
  const n = 6, dx = (x1 - x0) / n, dy = (y1 - y0) / n, len = Math.hypot(dx, dy), px = -dy / len, py = dx / len;
  let d = `M ${x0} ${y0}`;
  for (let k = 0; k < n; k++) {
    const s = k % 2 ? -amp : amp;
    d += ` Q ${f(x0 + dx * (k + 0.5) + px * s)} ${f(y0 + dy * (k + 0.5) + py * s)} ${f(x0 + dx * (k + 1))} ${f(y0 + dy * (k + 1))}`;
  }
  return [{ d }, head(x1 - dx, y1 - dy, x1 + dx * 0.15, y1 + dy * 0.15)];
};
// A tree: trunk and a bumpy crown, standing at (x, y) (the foot of the trunk), h tall.
const tree = (x, y, h) => {
  const r = h * 0.3, cy = y - h + r, tw = h * 0.07;
  let d = `M ${f(x - tw)} ${f(cy + r * 0.8)}`;
  const bumps = 7;
  for (let i = 0; i < bumps; i++) {
    const a0 = 110 + (i * 320) / bumps, a1 = 110 + ((i + 1) * 320) / bumps, am = (a0 + a1) / 2, R = Math.PI / 180;
    d += ` Q ${f(x + Math.cos(am * R) * r * 1.35)} ${f(cy + Math.sin(am * R) * r * 1.2)} ${f(x + Math.cos(a1 * R) * r)} ${f(cy + Math.sin(a1 * R) * r * 0.95)}`;
  }
  return [{ d }, { d: `M ${f(x - tw)} ${f(cy + r * 0.8)} L ${f(x - tw)} ${f(y)}` }, { d: `M ${f(x + tw)} ${f(cy + r * 0.8)} L ${f(x + tw)} ${f(y)}` },
    { d: `M ${f(x)} ${f(cy + r * 0.85)} L ${f(x - r * 0.35)} ${f(cy + r * 0.3)}`, w: 0.7 }];
};
const line = (x1, y1, x2, y2, w = 1.1) => [{ d: `M ${x1} ${y1} L ${x2} ${y2}`, w }, head(x1, y1, x2, y2)];

export default {
  name: 'water_cycle',
  title: 'The water cycle',
  match: /\b(water cycle|hydrological cycle|hydrologic cycle|evaporation and condensation|condensation and evaporation|rain formation|how (is )?rain (is )?(formed|forms|made)|how clouds (are )?form(ed)?|why does it rain|where does rain come from|precipitation and evaporation)\b/i,
  parts: ['Sun', 'Evaporation', 'Transpiration', 'Condensation', 'Clouds', 'Precipitation', 'Collection', 'Surface run-off', 'Infiltration', 'Groundwater', 'Sea'],
  synonyms: {
    'Sun': ["sun's heat", 'heat from the sun', 'sunlight', 'the sun', 'solar energy'],
    'Evaporation': ['evaporate', 'water vapour', 'water vapor', 'vapour rises', 'evaporation from the sea'],
    'Transpiration': ['evapotranspiration', 'plants give off water', 'water from plants', 'plants'],
    'Condensation': ['condense', 'condenses', 'cloud formation', 'cooling'],
    'Clouds': ['cloud', 'rain cloud', 'water droplets'],
    'Precipitation': ['rain', 'rainfall', 'snow', 'hail', 'sleet', 'raining', 'falling rain'],
    'Collection': ['accumulation', 'storage', 'collects', 'water collects', 'run-off into the sea'],
    'Surface run-off': ['runoff', 'run-off', 'surface runoff', 'river', 'rivers', 'stream', 'streams', 'flows back'],
    'Infiltration': ['percolation', 'seepage', 'soaks into the ground', 'soaking in'],
    'Groundwater': ['ground water', 'groundwater flow', 'underground water', 'water table', 'aquifer'],
    'Sea': ['ocean', 'lake', 'sea or ocean', 'oceans', 'seas', 'water body', 'body of water'],
  },
  labels: ['Sun', 'Evaporation', 'Condensation', 'Precipitation', 'Transpiration', 'Surface run-off', 'Collection'],
  build() {
    const shapes = [
      // the Sun and the clouds
      { kit: 'sun', x: 22, y: 24, s: 40 },
      { kit: 'cloud', x: 86, y: 34, s: 46 },
      { kit: 'cloud', x: 162, y: 26, s: 54 },
      ...line(110, 27, 132, 27), // clouds blown over the land
      // rain falling from the cloud onto the hills
      { kit: 'raindrops', x: 163, y: 58, s: 32 },
      // the sea: surface waves, sea bed, a few ripples
      { d: 'M 0 130 Q 4 127 8 130 Q 12 133 16 130 Q 20 127 24 130 Q 28 133 32 130 Q 36 127 40 130 Q 44 133 48 130 Q 52 127 56 130 Q 60 133 64 130 Q 68 127 72 130 Q 76 133 80 130 Q 84 127 88 130 L 94 130' },
      { d: 'M 94 130 L 88 152 L 70 170 L 40 177 L 0 178 L 0 130', w: 1.2 },
      { d: 'M 62 139 Q 66 136 70 139 Q 74 142 78 139 Q 82 136 86 139' },
      { d: 'M 12 156 Q 16 153 20 156 Q 24 159 28 156 Q 32 153 36 156' },
      // the land: coast, lowland and a mountain with a snowy top
      { d: 'M 94 130 L 104 127 L 140 126 L 164 100 L 172 106 L 204 66 L 222 88 L 230 83 L 240 92 L 240 142', w: 1.4 },
      { d: 'M 197 75 Q 200 79 203 75 Q 206 79 209 74' },
      // groundwater: the saturated rock below the water table
      { d: 'M 88 152 Q 165 158 240 142 L 240 186 L 0 186 L 0 178 L 40 177 L 70 170 Z', fill: 'light' },
      // a tree on the lowland (standing just behind the river)
      ...tree(119, 121, 30),
      { d: 'M 110 121.5 Q 119 119.5 128 121.5', w: 0.7 },
      // evaporation from the sea, transpiration from the tree
      ...vapour(54, 124, 60, 52), ...vapour(70, 124, 74, 52), ...vapour(86, 122, 88, 53),
      ...vapour(122, 90, 128, 56, 2.5),
      // surface run-off: a river winding down the hillside and across the lowland into the sea
      { d: 'M 190 91 Q 178 96 180 102 Q 182 108 168 112 Q 152 116 146 122 Q 140 126 128 126 L 99 128.4', w: 1.3 }, head(104, 128, 96, 128.6),
      // infiltration: water soaking down to the water table
      ...line(132, 129, 132, 151), ...line(150, 121, 150, 150),
      // groundwater seeping back to the sea
      ...line(214, 166, 112, 168),
    ];
    const anchors = {
      'Sun': [13, 24], 'Condensation': [84, 45], 'Clouds': [160, 13], 'Precipitation': [165, 60], 'Evaporation': [56, 96],
      'Transpiration': [125, 73], 'Surface run-off': [164, 113], 'Collection': [80, 139], 'Infiltration': [150, 136],
      'Groundwater': [176, 167], 'Sea': [24, 156],
    };
    return { w: 240, h: 190, shapes, anchors };
  },
};
