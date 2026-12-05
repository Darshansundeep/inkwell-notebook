// "Draw anything": the AI designs a step-by-step drawing lesson from simple shapes, the app checks the
// geometry, and the AI then looks at the finished picture to confirm a child would recognise it.
import { streamText, PartParser } from './providers.js';
import { subjectFromSpec } from './drawlib.js';

const DESIGN = `You design step-by-step drawing lessons for children, like a good "how to draw" book: simple, friendly cartoon drawings built from basic shapes.
Coordinates are in a 200 x 200 box (x to the right, y downwards). Keep every shape between 15 and 185, and let the finished drawing fill most of the box.
Shapes: {"c":[x,y,r]} circle; {"e":[x,y,rx,ry,rotation]} oval; {"a":[x,y,r,fromDeg,toDeg]} arc (0 = right, 90 = down); {"l":[x1,y1,x2,y2]} straight line; {"p":[x1,y1,x2,y2,...],"close":true} connected lines (close makes a shape like a triangle); {"q":[x0,y0,cx,cy,x1,y1]} curve from (x0,y0) to (x1,y1) bending towards (cx,cy).
Rules: 4 to 7 steps. Step 1 is the biggest shape (head or body or outline), then the other big parts, then details (eyes, patterns) last. 1 to 5 shapes per step. Parts that touch must really touch. The "say" is one short instruction a 7-year-old understands ("Draw a big oval for the body.").
Reply ONLY with JSON lines, one per step: {"type":"step","say":"...","shapes":[...]}`;

const CHECK = `You check simple children's drawings. Look at the picture and answer honestly.
Reply ONLY with one JSON line: {"type":"verdict","score":<1-10, how clearly a 7-year-old would recognise it as the named thing>,"why":"<one short reason>"}`;

// One request with its own time limit (and the learner's Cancel). A request that runs out of time throws.
async function collect(provider, req, signal, ms) {
  const ctrl = new AbortController(), stop = () => ctrl.abort();
  const timer = setTimeout(stop, ms); signal?.addEventListener('abort', stop);
  const found = [], parser = new PartParser(p => found.push(p));
  try { for await (const d of streamText(provider, req, ctrl.signal)) parser.push(d); }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
  parser.end();
  return found;
}

export function drawingImage(subject, size = 600) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), k = size / 200;
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.strokeStyle = '#111'; g.lineWidth = 4; g.lineCap = g.lineJoin = 'round';
  for (const st of subject.steps) for (const pl of st.shape) { g.beginPath(); for (let i = 0; i < pl.length; i += 2) (i ? g.lineTo(pl[i] * k, pl[i + 1] * k) : g.moveTo(pl[i] * k, pl[i + 1] * k)); g.stroke(); }
  { const url = c.toDataURL('image/png'); c.width = c.height = 0; return url; }   // free the memory now (phones have a small limit)
}

// Returns { subject, steps, score } or { error }.
export async function makeDrawing(provider, name, { signal, onStatus } = {}) {
  let feedback = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    onStatus?.(attempt ? 'Making it simpler' : 'Designing your drawing');
    let parts;
    try { parts = await collect(provider, { question: `Design a drawing lesson for: ${name}.${feedback ? ` The last design was not good enough: ${feedback}. Make it simpler and more clearly a ${name}.` : ''}`, history: [], system: DESIGN, kind: 'helper' }, signal, 90000); }
    catch (e) { if (signal?.aborted) throw e; return { error: 'the AI took too long to design it' }; }
    const steps = parts.filter(p => /step/i.test(p.type || '')).map(p => ({ say: p.say, shapes: p.shapes }));
    const made = subjectFromSpec(name, steps);
    if (made.error) { feedback = made.error; continue; }
    if (!provider.vision) return { subject: made.subject, steps, score: 6 };
    onStatus?.('Checking your drawing');
    let v;
    try { v = (await collect(provider, { question: `Is this a drawing of: ${name}?`, image: drawingImage(made.subject), history: [], system: CHECK, kind: 'check' }, signal, 40000)).find(p => /verdict/i.test(p.type || '')); }
    catch (e) { if (signal?.aborted) throw e; return { subject: made.subject, steps, score: 0 }; }   // not checked in time: use it, but don't share it
    if (!v || !(+v.score)) return { subject: made.subject, steps, score: 0 };   // no clear verdict: use it, but don't share it
    const score = +v.score;
    if (score >= 6) return { subject: made.subject, steps, score };
    feedback = v?.why || 'it does not look like the thing';
  }
  return { error: feedback || 'could not design it' };
}
