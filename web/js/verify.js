// The AI check for real diagrams: before a child sees a labelled textbook diagram, a vision model looks
// at the drawing with numbered dots where the pointers end (no label names, so it is not nudged) and
// says what each dot is on. Labels it does not confirm are not shown. Verdicts are saved with the
// diagram, so each one is checked once and shared.
import { streamText, PartParser } from './providers.js';
import { candidateLabels, layoutDiagram } from './diagram.js';

// A lesson diagram as a picture (as the learner would see it), for the AI to judge.
export function diagramImage(hand, part, width = 900) {
  let d; try { d = layoutDiagram(hand, structuredClone(part), width); } catch { return null; }
  if (!d) return null;
  const pad = 24, c = document.createElement('canvas');
  c.width = Math.ceil(width) + pad * 2; c.height = Math.ceil(d.h) + pad * 2;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.lineCap = g.lineJoin = 'round';
  for (const o of d.ops) {
    g.strokeStyle = o.text ? '#1f3f9f' : '#222'; g.lineWidth = o.thin ? 0.8 : o.text ? 1.8 : 1.6;
    g.beginPath(); for (let i = 0; i < o.pts.length; i += 2) (i ? g.lineTo(o.pts[i] + pad, o.pts[i + 1] + pad) : g.moveTo(o.pts[i] + pad, o.pts[i + 1] + pad)); g.stroke();
  }
  { const url = c.toDataURL('image/jpeg', 0.85); c.width = c.height = 0; return url; }   // free the memory now (phones have a small limit)
}

// The AI's own drawing, judged before a child sees it: does it clearly and correctly show the topic?
const SKETCH_CHECK = `You check diagrams drawn for school lessons before a child sees them. Look at the picture and judge honestly:
does it clearly and correctly show the topic named, as a textbook would, with each label on the right part? A vague or wrong picture is worse than none.
Reply ONLY with one JSON line: {"type":"verdict","score":<1-10>,"why":"<one short reason>"}  (7+ = good, 5-6 = acceptable, 1-4 = unclear or wrong)`;
export async function checkSketch(provider, image, topic, signal) {
  const found = [], parser = new PartParser(p => found.push(p));
  for await (const d of streamText(provider, { question: `Topic: ${String(topic).slice(0, 160)}`, image, history: [], system: SKETCH_CHECK, kind: 'check' }, signal)) parser.push(d);
  parser.end();
  const v = found.find(p => /verdict/i.test(p.type || ''));
  return v && +v.score ? { score: +v.score, why: String(v.why || '') } : null;
}

export function checkImage(r, labels, size = 1000) {
  const k = size / Math.max(r.w, r.h), W = Math.round(r.w * k) + 40, H = Math.round(r.h * k) + 40;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#222';
  for (const s of r.strokes) { g.lineWidth = Math.max(1, s[0] * 1.2); g.beginPath(); for (let i = 1; i < s.length; i += 2) { const x = 20 + s[i] * k, y = 20 + s[i + 1] * k; i === 1 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); }
  g.lineWidth = 0.7; g.strokeStyle = '#888';
  for (const h of r.hatch || []) { g.beginPath(); g.moveTo(20 + h[0] * k, 20 + h[1] * k); g.lineTo(20 + h[2] * k, 20 + h[3] * k); g.stroke(); }
  labels.forEach((l, i) => {
    const x = 20 + l.x * k, y = 20 + l.y * k;
    g.fillStyle = '#e0201b'; g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill();
    g.font = 'bold 20px sans-serif'; g.lineWidth = 4; g.strokeStyle = '#fff';
    const tx = Math.min(W - 24, x + 9), ty = Math.max(20, y - 9);
    g.strokeText(String(i + 1), tx, ty); g.fillText(String(i + 1), tx, ty);
  });
  { const url = c.toDataURL('image/png'); c.width = c.height = 0; return url; }   // free the memory now (phones have a small limit)
}

const SYSTEM = `You check labelled textbook diagrams before they are shown to school children. Accuracy matters more than anything: when in doubt, say so.
Look at the drawing. Red numbered dots mark points on it. For each number, say exactly which structure the dot sits ON (use the standard textbook name), or "blank" if it is on empty paper, an empty box, a frame or a border, or "unclear" if you cannot tell.
Then compare with the intended label for that number: "match" is true only if the dot is clearly on that structure (or a standard synonym of it).
Also say whether the whole drawing really is a diagram of the stated topic.
Reply ONLY with JSON lines, one per dot: {"type":"dot","n":1,"sees":"aorta","match":true}, then one line {"type":"topic","ok":true}.`;

export async function checkDiagram(provider, r, { topic, want = [], signal } = {}) {
  const labels = candidateLabels(r, want);
  if (!labels.length) return { verdicts: {}, topicOk: true, checked: 0 };
  const image = checkImage(r, labels);
  const question = `Topic: ${topic}\nIntended labels:\n` + labels.map((l, i) => `${i + 1}. ${l.part}`).join('\n');
  const found = [], parser = new PartParser(p => found.push(p));
  for await (const d of streamText(provider, { question, image, history: [], system: SYSTEM, kind: 'check' }, signal)) parser.push(d);
  parser.end();
  const verdicts = {};
  for (const p of found) if (/dot/i.test(p.type || '') && labels[+p.n - 1]) verdicts[labels[+p.n - 1].part] = p.match === true && !/^(blank|unclear)/i.test(String(p.sees || ''));
  const t = found.find(p => /topic/i.test(p.type || ''));
  // No verdicts at all (an empty or unreadable reply) means "not checked", never "every label failed".
  if (!Object.keys(verdicts).length) return { verdicts: {}, topicOk: t ? t.ok !== false : true, checked: 0, empty: true };
  return { verdicts, topicOk: t ? t.ok !== false : true, checked: Object.keys(verdicts).length };
}
