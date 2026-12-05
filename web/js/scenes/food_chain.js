// A food chain, as textbooks draw it: each living thing in a box with a small picture, joined by arrows
// that mean "is eaten by" (the arrow shows the way energy flows), starting from the Sun when the chain
// starts with a plant. Read from top to bottom; names are labelled on the left, feeding roles (producer,
// primary consumer, ...) on the right. Options: {"organisms":["Grass","Rabbit","Fox"]} (2-6, eaten first).
const f = v => Math.round(v * 10) / 10;
const DEFAULT = ['Grass', 'Grasshopper', 'Frog', 'Snake', 'Eagle'];
const ROLES = ['Producer', 'Primary consumer', 'Secondary consumer', 'Tertiary consumer', 'Quaternary consumer', 'Fifth-level consumer'];
const PRODUCER = /\b(grass(es)?|plants?|trees?|algae|alga|phytoplankton|seaweeds?|kelp|leaf|leaves|seeds?|grains?|wheat|corn|maize|rice|fruits?|berr(y|ies)|flowers?|nectar|cabbages?|lettuce|carrots?|crops?|vegetables?|bush(es)?|shrubs?|clover|acorns?|oak|moss|ferns?|producers?|cactus|water plants?|pondweed|duckweed|nuts?|apples?)\b/i;

// Little pictures, drawn in a box about 24 x 14 around (0, 0), then moved and enlarged into place.
const P = () => (d) => ({ d, w: 0.8 });
const place = (shapes, x, y, k) => shapes.map(s => s.d
  ? { ...s, d: s.d.replace(/(-?\d+(\.\d+)?) (-?\d+(\.\d+)?)/g, (_, a, __, b) => `${f(x + a * k)} ${f(y + b * k)}`) }
  : { ...s, x: f(x + s.x * k), y: f(y + s.y * k), ...(s.r ? { r: f(s.r * k) } : {}), ...(s.rx ? { rx: f(s.rx * k), ry: f(s.ry * k) } : {}) });
const ICONS = {
  grass: (x, y) => { const p = P(x, y); return [p('M -11 6 L 11 6'), p('M -8 6 Q -8 0 -11 -5'), p('M -4 6 Q -4 -2 -2 -7'), p('M 0 6 Q 1 -1 5 -6'), p('M 4 6 Q 6 0 10 -3'), p('M 7 6 Q 8 2 11 1'), p('M -6 6 Q -7 1 -6 -2')]; },
  plant: (x, y) => { const p = P(x, y); return [p('M -10 6 L 10 6'), p('M 0 6 L 0 -6'), p('M 0 1 Q -6 -4 -10 -1 Q -6 3 0 1 Z'), p('M 0 -2 Q 6 -8 10 -5 Q 6 0 0 -2 Z'), p('M 0 -6 Q -2 -8 0 -8 Q 2 -8 0 -6')]; },
  tree: (x, y) => { const p = P(x, y); return [p('M -10 7 L 10 7'), p('M -1.5 7 L -1.5 0'), p('M 1.5 7 L 1.5 0'), p('M -1.5 0 Q -9 1 -8 -4 Q -9 -9 -3 -9 Q 0 -12 3 -9 Q 9 -9 8 -4 Q 9 1 1.5 0')]; },
  algae: (x, y) => { const p = P(x, y); return [p('M -6 7 Q -9 3 -6 0 Q -3 -3 -6 -7'), p('M 0 7 Q -3 2 0 -1 Q 3 -4 1 -8'), p('M 6 7 Q 3 3 6 0 Q 9 -3 7 -6'), p('M -11 7 L 11 7')]; },
  insect: (x, y) => { const p = P(x, y); return [{ shape: 'ellipse', x: f(x + 2), y: f(y), rx: 7, ry: 3 }, { shape: 'circle', x: f(x - 7), y: f(y - 1), r: 2.4 },
    p('M -8 -3 Q -9 -7 -12 -8'), p('M -6 -3 Q -6 -7 -4 -9'), p('M -1 2 L -3 6'), p('M 2 2 L 2 6'), p('M 5 2 L 8 6'), p('M 3 -2 Q 8 -9 12 -2')]; },
  caterpillar: (x, y) => [-8, -3, 2, 7].map((dx, i) => ({ shape: 'circle', x: f(x + dx), y: f(y + (i % 2 ? -1 : 1)), r: 3 })).concat([{ shape: 'circle', x: f(x - 12), y: f(y - 1), r: 2.2 }]),
  bird: (x, y) => { const p = P(x, y); return [{ shape: 'ellipse', x: f(x), y: f(y), rx: 7, ry: 4 }, { shape: 'circle', x: f(x - 8), y: f(y - 4), r: 2.6 },
    p('M -10.5 -4.5 L -13 -3 L -10.5 -2.5'), p('M -3 -1 Q 2 -9 9 -7 Q 5 -1 -3 -1'), p('M 6 1 L 12 3 L 7 3'), p('M -1 4 L -2 7'), p('M 2 4 L 3 7')]; },
  snake: (x, y) => { const p = P(x, y); return [p('M 11 4 Q 6 7 2 3 Q -2 -1 -6 3 Q -9 6 -12 3'), p('M 11 1 Q 6 4 2 0 Q -2 -4 -6 0 Q -9 3 -11 0'), p('M 11 1 Q 14 -3 11 -6 Q 7 -5 9 -1'), p('M 12 -6 L 14 -8')]; },
  frog: (x, y) => { const p = P(x, y); return [p('M -10 1 Q -8 -5 -3 -4 Q 4 -5 9 1 Q 9 5 4 5 L -6 5 Q -10 5 -10 1 Z'), { shape: 'circle', x: f(x - 5), y: f(y - 4.5), r: 1.8 },
    p('M 4 2 Q 12 -1 12 6 L 5 6'), p('M -5 4 L -7 7.5'), p('M -10 1 L -6 1.5')]; },
  squid: (x, y) => { const p = P(x, y); return [p('M 12 0 L 2 -5 Q -3 -4 -3 0 Q -3 4 2 5 Z'), { shape: 'circle', x: f(x - 1), y: f(y), r: 0.9 },
    p('M -3 -2 Q -8 -4 -12 -2'), p('M -3 -0.7 Q -8 -1 -12 0'), p('M -3 0.7 Q -8 1 -12 2'), p('M -3 2 Q -8 4 -12 4')]; },
  seal: (x, y) => { const p = P(x, y); return [p('M -11 -1 Q -10 -5 -5 -4 Q 4 -3 10 2 L 13 0 L 12 4 Q 2 6 -6 3 Q -11 2 -11 -1 Z'), { shape: 'circle', x: f(x - 7.5), y: f(y - 2), r: 0.7 },
    p('M -2 3 L -4 7 L 0 6'), p('M -12 0 L -14 -1'), p('M -12 0.6 L -14 1.4')]; },
  fish: (x, y) => { const p = P(x, y); return [p('M -11 0 Q -4 -7 5 0 Q -4 7 -11 0 Z'), p('M 5 0 L 11 -5 L 11 5 Z'), { shape: 'circle', x: f(x - 7), y: f(y - 1), r: 0.8 }, p('M -3 -3 Q -1 0 -3 3')]; },
  mammal: (x, y, longEars) => { const p = P(x, y); return [{ shape: 'ellipse', x: f(x + 2), y: f(y + 1), rx: 7.5, ry: 4 }, { shape: 'circle', x: f(x - 7.5), y: f(y - 2.5), r: 3 },
    longEars ? p('M -8 -5 Q -9 -11 -7 -12 Q -6 -9 -7 -5') : p('M -9 -5 L -9 -8 L -7 -5.5'), longEars ? p('M -6.5 -5 Q -5 -11 -3.5 -11 Q -3.5 -8 -5.5 -4.5') : p('M -7 -5.2 L -5.5 -8 L -5 -4.5'),
    p('M -3 4 L -3 8'), p('M 0 5 L 0 8'), p('M 5 5 L 5 8'), p('M 8 4 L 8 8'), longEars ? { shape: 'circle', x: f(x + 10), y: f(y - 1), r: 1.5 } : p('M 9.5 0 Q 13 -1 13 -5')]; },
  human: (x, y) => { const p = P(x, y); return [{ shape: 'circle', x: f(x), y: f(y - 5), r: 2.4 }, p('M 0 -2.6 L 0 3'), p('M -5 0 L 0 -1.5 L 5 0'), p('M 0 3 L -3.5 8'), p('M 0 3 L 3.5 8')]; },
  fungus: (x, y) => { const p = P(x, y); return [p('M -9 0 Q -8 -8 0 -8 Q 8 -8 9 0 Z'), p('M -2.5 0 L -2.5 7 L 2.5 7 L 2.5 0'), p('M -11 7 L 11 7')]; },
};
function iconFor(name) {
  const n = name.toLowerCase();
  if (/caterpillar|worm|larva|maggot|slug|snail/.test(n)) return ICONS.caterpillar;
  if (/insect|grasshopper|locust|cricket|beetle|ant\b|ants\b|bee|butterfly|moth|aphid|fly|flies|ladybird|ladybug|termite|mosquito|dragonfly|spider|zooplankton|krill|shrimp|prawn/.test(n)) return ICONS.insect;
  if (/frog|toad|newt|salamander|lizard|chameleon/.test(n)) return ICONS.frog;
  if (/snake|cobra|python|viper|adder|rattlesnake|eel/.test(n)) return ICONS.snake;
  if (/bird|eagle|hawk|owl|falcon|kite|robin|sparrow|heron|kingfisher|thrush|crow|vulture|penguin|gull|duck|hen|chicken|blackbird|finch|osprey|stork/.test(n)) return ICONS.bird;
  if (/squid|octopus|cuttlefish/.test(n)) return ICONS.squid;
  if (/seal|sea lion|walrus|otter/.test(n)) return ICONS.seal;
  if (/fish|shark|salmon|tuna|trout|minnow|cod|herring|mackerel|sardine|pike|perch|whale|dolphin|orca/.test(n)) return ICONS.fish;
  if (/human|man\b|people|person|woman/.test(n)) return ICONS.human;
  if (/fung|mushroom|bacteria|decomposer/.test(n)) return ICONS.fungus;
  if (/rabbit|hare|bunny|mouse|mice|rat\b|vole|deer|fox|wolf|lion|tiger|cat\b|dog|cow|goat|sheep|zebra|antelope|squirrel|hedgehog|badger|bear|leopard|cheetah|hyena|giraffe|elephant|weasel|stoat/.test(n)) return (x, y) => ICONS.mammal(x, y, /rabbit|hare|bunny/.test(n));
  if (/grass|wheat|corn|maize|rice|grain|crop/.test(n)) return ICONS.grass;
  if (/tree|oak|acorn|bush|shrub/.test(n)) return ICONS.tree;
  if (/alga|phytoplankton|seaweed|kelp|pondweed|duckweed|water plant/.test(n)) return ICONS.algae;
  if (PRODUCER.test(n)) return ICONS.plant;
  return (x, y) => ICONS.mammal(x, y, false);
}

const box = (x, y, w, h, r = 4) => ({ d: `M ${f(x + r)} ${f(y)} L ${f(x + w - r)} ${f(y)} Q ${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + r)} L ${f(x + w)} ${f(y + h - r)} Q ${f(x + w)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)} L ${f(x + r)} ${f(y + h)} Q ${f(x)} ${f(y + h)} ${f(x)} ${f(y + h - r)} L ${f(x)} ${f(y + r)} Q ${f(x)} ${f(y)} ${f(x + r)} ${f(y)} Z`, w: 1.2 });
const arrowDown = (x, y0, y1) => [{ d: `M ${f(x)} ${f(y0)} L ${f(x)} ${f(y1)}`, w: 1.6 }, { d: `M ${f(x - 3.2)} ${f(y1 - 5)} L ${f(x)} ${f(y1)} L ${f(x + 3.2)} ${f(y1 - 5)}`, w: 1.6 }];

export default {
  name: 'food_chain',
  title: 'Food chain',
  match: /\b(food chains?|food webs?|producers? and consumers?|consumers? and producers?|primary consumers?|secondary consumers?|tertiary consumers?|predators? and prey|prey and predators?|energy flow in (an |the )?ecosystem|flow of energy in (an |the )?ecosystem|trophic levels?|herbivores?,? carnivores?)\b/i,
  parts: ['Sun', ...DEFAULT, 'Producer', 'Primary consumer', 'Secondary consumer', 'Tertiary consumer', 'Quaternary consumer', 'Top predator', 'Energy flow'],
  synonyms: {
    'Sun': ['the sun', 'sunlight', 'light energy', 'energy from the sun', 'solar energy'],
    'Producer': ['producers', 'plant', 'green plant', 'autotroph', 'first trophic level', 'makes its own food'],
    'Primary consumer': ['primary consumers', 'herbivore', 'first consumer', 'first-order consumer', 'plant eater', 'second trophic level'],
    'Secondary consumer': ['secondary consumers', 'carnivore', 'second consumer', 'second-order consumer', 'third trophic level'],
    'Tertiary consumer': ['tertiary consumers', 'third consumer', 'third-order consumer', 'fourth trophic level'],
    'Quaternary consumer': ['quaternary consumers', 'fourth consumer', 'fourth-order consumer'],
    'Top predator': ['apex predator', 'top consumer', 'top carnivore', 'top of the food chain'],
    'Energy flow': ['energy', 'arrow', 'arrows', 'is eaten by', 'eaten by', 'direction of energy flow', 'energy transfer', 'flow of energy'],
  },
  options: '{"organisms":["Grass","Rabbit","Fox"]} 2-6 living things, the one eaten first (usually a plant) first',
  labels: ['Sun', ...DEFAULT, 'Producer', 'Energy flow'],
  build(opts = {}) {
    let names = (Array.isArray(opts.organisms) ? opts.organisms : Array.isArray(opts.items) ? opts.items : Array.isArray(opts.chain) ? opts.chain : [])
      .map(o => String(typeof o === 'string' ? o : o?.name || o?.text || '').trim().slice(0, 30)).filter(n => n && !/^(the )?sun(light)?$/i.test(n));
    names = [...new Set(names)].slice(0, 6);
    if (names.length < 2) names = DEFAULT.slice();
    const plantFirst = PRODUCER.test(names[0]);
    const nodes = (plantFirst ? ['Sun'] : []).concat(names);
    const W = 200, cx = 102, bw = 50, bh = 24, step = 38, top = 6;
    const shapes = [], anchors = {}, roles = {};
    nodes.forEach((name, i) => {
      const y = top + i * step, cy = y + bh / 2;
      if (name === 'Sun' && i === 0 && plantFirst) {
        shapes.push({ kit: 'sun', x: cx, y: cy, s: 26 });
        anchors.Sun = [f(cx - 6.2), f(cy)];
      } else {
        shapes.push(box(cx - bw / 2, y, bw, bh));
        shapes.push(...place(iconFor(name)(0, 0), cx, cy, 1.3));
        anchors[name] = [f(cx - bw / 2), f(cy)];
        // Its feeding role, on the right-hand edge of the same box.
        const k = i - (plantFirst ? 1 : 0), role = plantFirst ? ROLES[k] : ROLES[k + 1];
        if (role && !anchors[role]) { anchors[role] = [f(cx + bw / 2), f(cy + 2)]; roles[role] = name; }
      }
      if (i < nodes.length - 1) {
        const y0 = name === 'Sun' ? cy + 12 : y + bh + 1.5, y1 = y + step - 1.5;
        shapes.push(...arrowDown(cx, y0, y1));
        // "Energy flow" sits on the arrow from the first living thing to the one that eats it.
        if (i === (plantFirst ? 1 : 0)) anchors['Energy flow'] = [cx, f((y0 + y1) / 2)];
      }
    });
    // The last animal in a longer chain is also its top predator (just above its role point).
    const last = names[names.length - 1];
    if (names.length >= 3 && anchors[last]) anchors['Top predator'] = [f(cx + bw / 2), f(anchors[last][1] - 4)];
    const h = top + nodes.length * step - (step - bh) + 4;
    const labels = [...nodes, ...(plantFirst ? ['Producer', 'Energy flow'] : ['Energy flow'])];
    return { w: W, h: f(h), shapes, anchors, labels };
  },
};
