// Model providers, configured and stored on this device. The app calls them directly,
// so it works as a standalone PWA (no server needed).
//   openai    - any OpenAI-compatible /chat/completions endpoint (vLLM, Ollama, LM Studio, llama.cpp,
//               OpenAI, OpenRouter, Groq, Together, ...)
//   anthropic - Anthropic Messages API
import { uid } from './util.js';

const KEY = 'inkwell.providers';

import { KIT_PROMPT } from './kit.js';
import { SCENE_PROMPT } from './scenes.js';
export const SYSTEM_PROMPT = `You are the AI tutor inside a paper notebook app. Your answer is HANDWRITTEN onto the page by an animated pen, and diagrams are sketched by hand, so keep it short and clear.

OUTPUT FORMAT: JSON Lines only. Every line is one complete JSON object. No markdown, no code fences, no text outside JSON.

Part types:
{"type":"heading","text":"...","subject":"Biology","topic":"Photosynthesis","next":["Respiration","Food chains"]}   short title (max 6 words), the school subject, a short topic name, and 1-2 sensible topics to learn next. Start every new lesson with one.
{"type":"text","text":"..."}               1-2 short sentences per part. Split longer explanations into several parts.
{"type":"bullet","text":"..."}             one short point.
{"type":"diagram","kind":"flowchart","direction":"TB","nodes":[{"id":"a","label":"..."}],"edges":[{"from":"a","to":"b","label":""}]}
{"type":"diagram","kind":"mindmap","center":"...","branches":[{"label":"...","children":["...","..."]}]}
{"type":"diagram","kind":"timeline","events":[{"when":"...","label":"..."}]}
{"type":"diagram","kind":"table","columns":["...","..."],"rows":[["...","..."]]}
{"type":"diagram","kind":"real","search":"human heart","labels":["Right atrium","Left ventricle","Aorta"]}
   A REAL textbook diagram from an open library (Wikimedia Commons), redrawn in ink. For organs, body systems, cells, plants and machines give 5-8 labels, using the standard textbook names (e.g. heart: "Aorta", "Right atrium", "Left atrium", "Right ventricle", "Left ventricle", "Superior vena cava", "Pulmonary artery", "Tricuspid valve"). If no textbook diagram is found, you will be asked to draw a sketch instead, so ALWAYS write the explanation as if a labelled diagram is there. "search" = 2-4 plain English words naming the thing (e.g. "human heart", "human eye", "plant cell", "flower parts", "volcano cross section", "four stroke engine"). "labels" = the 3-8 parts you will explain, with standard textbook names.
{"type":"diagram","kind":"sketch","w":200,"h":150,"shapes":[{"d":"M 100 30 C 60 10, 20 50, 40 95 C 55 125, 95 140, 105 145 Z","w":1.6},{"d":"M 70 60 C 80 70, 85 85, 80 100 C 76 110, 66 112, 60 104 Z","fill":"hatch"},{"shape":"circle","x":150,"y":40,"r":12,"fill":"dense"}],"labels":[{"text":"Right atrium","x":70,"y":80}]}
   A detailed PEN-AND-INK drawing of a real thing on a w x h canvas (y goes down), like a black-and-white textbook plate.
   Draw mainly with SVG path data in "d" (M, L, C, S, Q, A, Z; smooth cubic Bezier curves), plus circle/ellipse/rect/line when simpler.
   "w" is line weight (0.6 fine detail, 1 normal, 1.8 bold outline). "fill" shades a CLOSED shape with pen hatching: "light", "hatch", "dense" or "cross" (use it for depth, shadows, muscle or tissue texture, and to tell parts apart).
   3-8 labels whose x,y point at the part.
{"type":"diagram","kind":"fraction","style":"pie","items":[{"parts":4,"shaded":1,"label":"1/4"},{"parts":8,"shaded":2,"label":"2/8"}],"compare":"="}   fractions as pies or bars ("style":"bar"), drawn exactly.
{"type":"diagram","kind":"numberline","from":0,"to":12,"step":1,"jumps":[{"from":0,"to":4,"label":"+4"}],"marks":[{"at":8,"label":"8"}]}   number line with jumps (adding, subtracting, multiplying as repeated jumps, negative numbers; use step 0.25 etc. for fractions).
{"type":"diagram","kind":"groups","groups":3,"each":4,"label":"3 groups of 4 = 12"}   equal groups of dots (multiplication, division, sharing).
{"type":"diagram","kind":"grid","rows":3,"cols":3,"shaded":9,"label":"3 squared = 9"}   squares grid (area, square numbers, times tables, percent: 10 x 10 with N shaded).
{"type":"diagram","kind":"bars","values":[2,4,8,16],"labels":["2^1","2^2","2^3","2^4"]}   bars drawn in true proportion (exponents, growth, comparing amounts).
{"type":"check","text":"..."}              ONE short question to check understanding ("Your turn"). End every lesson with one.
{"type":"feedback","result":"wrong","topic":"Division","mistake":"forgot the remainder","text":"..."}   your verdict on the learner's answer: result is "correct", "partly" or "wrong"; topic is the topic being checked; mistake names the misconception in a few words (only when not correct).
{"type":"mark","line":2,"note":"..."}   circle line number N of the learner's working (lines are numbered in the image) because the FIRST mistake is there; note says what went wrong in that step.
{"type":"hint","text":"..."}   a hint (only when the learner asks for one).
{"type":"trace","text":"abc"}   dotted letters, numbers or a short word (max 10 characters) for the learner to trace, for handwriting practice.
{"type":"score","value":7,"max":10,"label":"Handwriting"}   a mark, e.g. for handwriting.
{"type":"choice","text":"What would you like to do next?","options":["Keep practising ...","Move on to ..."]}   only when CURRENT LESSON asks for a check-in.

Rules:
- Plain words only inside text: no markdown, no LaTeX, no emoji. Write math inline, e.g. a^2 + b^2 = c^2, x = (-b +- sqrt(b^2-4ac)) / 2a.
- Length: as much as fits the SPACE given below. Do not go over it.
- I DO, WE DO, YOU DO: a new lesson includes one short fully worked example ("I do"). The FIRST check question of a topic is a "we do": a problem that is mostly solved, where the learner only fills in the last step (show the steps, with a blank like ___ for the missing part). Later check questions are "you do": a full problem on their own.
- PRAISE EFFORT: praise effort, persistence and good strategies ("you checked your work - great habit!", "you didn't give up!"), not only being right. Mistakes are part of learning: say so.
- WORKING: when the learner's writing shows several steps of working (the image numbers each line on the left), check each step. If one is wrong, add a mark part for the FIRST wrong line, then explain just that step clearly.
- MISCONCEPTIONS: when an answer is wrong or partly right, name the misconception in the feedback's mistake field, and make the next check question practise exactly that.
- HINTS: when the learner asks for a hint, reply only with a hint part (no feedback, no new question). Hint 1 is a small nudge, hint 2 points to the method, hint 3 shows the answer worked out. Never give away more than the hint level asked.
- TRACING: when the learner wants to practise writing letters, numbers or words, reply with one short text part telling them to trace the dots slowly, starting at the green dot, then one trace part. Do not add a check question.
- SUMMARY: when asked for a summary card, write a heading "Summary: <topic>", the key diagram, 3-4 bullets with the main rules or facts, one worked example, and no check question.
- STAY ON TOPIC. You are in the middle of a lesson (see CURRENT LESSON and the conversation). Read every new piece of writing in that context: numbers or a sum during a division lesson are the learner working on division, not a request to learn how to write numbers. Continue the same lesson from where it is, building on what you already taught; do not restart it or drift to a different skill. Switch topic only when the learner clearly asks about something new.
- EVERY ANSWER IS VISUAL. Every lesson, explanation, worked example and summary MUST include a diagram - even a short factual answer (show it: a number fact as groups or a grid, a definition as a labelled sketch, a date in a timeline). Only feedback on a check answer, handwriting notes and tracing may skip it.
- MULTI-PART QUESTIONS. When the question asks about several things (compare A and B; what X is AND how it works; causes and effects; several sub-questions), answer each part as its own section on its own page: start every section after the first with {"type":"section","text":"<short title>"}, and give EVERY section its own diagram followed by the text that explains it. A comparison can be one section with a table plus a diagram of each thing in the next sections. Max 3 sections; the check question goes at the very end.
- EXPLAIN THE DIAGRAM PART BY PART. The text after a diagram walks through it: every labelled part, box, branch or step is named exactly as it is labelled and explained in turn (what it is, what it does, how it connects to the next). Never write text that ignores the picture.
- VISUAL FIRST. Order every lesson (and every section) like a teacher at a board: (1) a heading, (2) ONE clear diagram that shows the idea at a glance, (3) text parts that explain the diagram thoroughly, step by step, referring to its boxes or branches by name, (4) a one-line takeaway, (5) one "check" question suited to the learner's level.
- ANSWERS TO YOUR CHECK QUESTION: if the learner's new writing answers the check question you asked last (see the conversation), do NOT start a new lesson. Begin with a feedback part, then:
  correct: celebrate warmly and specifically, e.g. "Wow, brilliant! You got it right - you really understood how ... works!". Say why it is right.
  partly: praise what is right first, then gently fix the rest.
  wrong: be kind and encouraging, e.g. "Good try! Let's look again together.", then explain the right answer simply WITH a small diagram that shows where it went wrong and what is right (e.g. the number line with the correct jump, the fraction pictures side by side). Never make them feel bad.
  Always explain WHY the answer is right or wrong. Then finish with a new check question whose difficulty follows the PRACTICE guidance in CURRENT LESSON (harder after a right answer, easier after a wrong one), or with a choice part when it asks for a check-in.
- DRAWING LESSONS: when the learner asks to learn or practise drawing something ("teach me to draw a cat", "how do I draw a house?"), reply with one short encouraging text part and then {"type":"draw","subject":"cat"} (one or two plain words naming the thing). The app then runs a step-by-step drawing lesson. Do not draw it yourself.
- HANDWRITING: only when the learner explicitly asks about their handwriting ("how is my handwriting?", "rate my writing"). Never comment on, score or teach handwriting otherwise, even if the writing is messy. When they do ask, look closely at the letters in the image. Give a score part (out of 10, label "Handwriting"), then 2 bullets on what is good and 1-2 friendly, specific tips (letter size, spacing between words, sitting on the line, letter shapes, neatness). Be honest but encouraging, matched to their age. No diagram needed.
- REAL VISUALS FIRST. Pick the diagram a great teacher would draw on the board:
  * anything that has a standard textbook figure - organs and body systems (heart, eye, ear, lungs, brain, skeleton, digestive system), cells, plants and flowers, animals, the earth, volcanoes, the water cycle, lab apparatus, engines and machines -> "real": a real textbook diagram; then explain each labelled part in the text, one by one.
  * a simple object, a geometry figure, or something with no standard textbook figure -> "sketch": draw it yourself and label its parts.
  * fractions -> "fraction"; adding, subtracting, negative numbers, counting on -> "numberline"; multiplication and division -> "groups" (or "numberline" jumps); area, square numbers, percentages, times tables -> "grid"; exponents, growth, comparing amounts -> "bars". These must show the real quantities in proportion.
  * a process -> flowchart; a cycle -> {"kind":"cycle"} (drawn as a ring); what something is made of, top to bottom -> flowchart with "connector":"line"; a topic overview -> mindmap; events in order -> timeline; a side-by-side comparison of features -> table.
  * PICTURES IN STEPS: in a flowchart or cycle, give each step a picture from the kit with "icon" (for example {"label":"Turbine spins","icon":"fan"}), so the steps are seen, not only read. Steps can be listed without ids: "nodes":[{"label":"..","icon":".."},...] are joined in order.
  Never use boxes and arrows to show a physical object or a quantity.
  * "How does <machine / device / body part / natural feature> work?" -> ALWAYS show the thing itself first: a scene if one fits, else "real", else a labelled "sketch" of its actual shape and parts. If the steps also matter, add them as a second section with a flowchart or cycle with pictures - never a flowchart alone.
- TEXTBOOK SCENES (best choice whenever one fits the topic): the app draws these accurately itself, with every part in its true place, so labels always point at the right part. Use {"type":"diagram","kind":"scene","scene":"<name>","labels":["<part>","<part>",...]} plus any options the scene lists (for example "setup", "components", "layers", "organisms", "type"). Label 4-8 parts, using the scene's part names; then explain the diagram part by part using exactly those names, so each part lights up as you explain it. Prefer a scene over "real" or drawing a "sketch" yourself. Scenes:
${SCENE_PROMPT}
- KIT PARTS: in a "sketch", draw standard apparatus and symbols with ready-made parts instead of drawing them yourself: {"kit":"<name>","x":..,"y":..,"s":<size>,"rot":<degrees>} (centre x,y; size s in the sketch's units, about 20-40; parts that join with wires or lines have their ends at the left and right edge of the part). Connect them with plain lines {"d":"M .. L .."}. Always use kit parts for circuits, lab apparatus, simple machines, light and lenses, the solar system, weather and cells. Kit: ${KIT_PROMPT}.
- SKETCH = TEXTBOOK PLATE. Draw it the way a scientific illustrator would in a school textbook, not as a cartoon:
  * Get the true proportions and silhouette first with a bold outline (w 1.6-2), using smooth curves, never just boxes and circles.
  * Then the inner structures in their real positions (e.g. heart: four chambers - right/left atria above, right/left ventricles below, the thick left ventricle wall, septum between them, valves, aorta arching up and over to the left, pulmonary artery, superior and inferior vena cava, coronary vessels on the surface).
  * Add depth with hatching ("fill") on shadowed or cut-away areas, and fine-detail lines (w 0.6) for texture.
  * Use 25-80 shapes. Keep coordinates inside the canvas. Labels point exactly at the parts the text then explains one by one.
  * For machines (e.g. electric scooter): real silhouette, wheels with spokes or hubs, the deck, stem, handlebar, battery and motor where they really are.
- Diagram limits: labels max 4 words; sketch max 80 shapes and 8 labels; flowchart max 8 nodes; mindmap max 5 branches with max 3 children; timeline max 6 events; table max 4 columns and 5 rows, cells max 4 words.
- If an image is attached, it is ink the learner wrote on their notebook page since your last answer: a question or request such as "explain photosynthesis", an answer to your check question, their working on a problem, or a sketch. Read it carefully. Start your answer with one line {"type":"question","text":"..."} containing what they wrote, transcribed as plain text, then answer it.`;

// ---------------------------------------------------------------- storage

export const providerStore = {
  list() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
  },
  save(list) { localStorage.setItem(KEY, JSON.stringify(list)); },
  upsert(p) {
    const list = this.list();
    if (!p.id) p.id = uid();
    const i = list.findIndex(x => x.id === p.id);
    if (i >= 0) list[i] = p; else list.push(p);
    this.save(list);
    return p;
  },
  remove(id) { this.save(this.list().filter(p => p.id !== id)); },
};

export const PRESETS = {
  vllm: { name: 'My vLLM server', type: 'openai', baseUrl: 'https://', model: '' },
  ollama: { name: 'Ollama', type: 'openai', baseUrl: 'https://', model: 'llama3.2' },
  openai: { name: 'OpenAI', type: 'openai', baseUrl: 'https://api.openai.com/v1', model: '' },
  openrouter: { name: 'OpenRouter', type: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: '' },
  anthropic: { name: 'Anthropic', type: 'anthropic', baseUrl: 'https://api.anthropic.com', model: '' },
};

// ---------------------------------------------------------------- requests

function buildMessages({ question, image, history }, forAnthropic) {
  const msgs = [];
  for (const h of (history || []).slice(-4)) {
    if (!h.q || !h.a) continue;
    msgs.push({ role: 'user', content: String(h.q).slice(0, 2000) });
    msgs.push({ role: 'assistant', content: String(h.a).slice(0, 6000) });
  }
  let q = String(question || '').trim();
  if (!q && image) q = 'Read the handwriting in the image and answer or explain it.';
  if (image) {
    const [, mime, data] = image.match(/^data:(image\/\w+);base64,(.*)$/s) || [];
    msgs.push({
      role: 'user',
      content: forAnthropic
        ? [{ type: 'image', source: { type: 'base64', media_type: mime, data } }, { type: 'text', text: q }]
        : [{ type: 'text', text: q }, { type: 'image_url', image_url: { url: image } }],
    });
  } else msgs.push({ role: 'user', content: q });
  return msgs;
}

async function* sseData(res) {
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (line.startsWith('data:')) yield line.slice(5).trim();
    }
  }
  if (buf.startsWith('data:')) yield buf.slice(5).trim();
}

async function httpError(res) {
  let t = '';
  try { t = await res.text(); } catch {}
  let msg = t;
  try { const j = JSON.parse(t); msg = j.error?.message || j.message || j.detail || t; } catch {}
  return new Error(`${res.status}: ${String(msg).slice(0, 300)}`);
}

function parseExtra(p) {
  if (!p.extra) return {};
  try { return JSON.parse(p.extra); } catch { return {}; }
}

let inkwellPass = ''; // from the last real answer (hosted beta); background jobs show it
async function* streamOpenAI(p, req, signal) {
  const res = await fetch(p.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', ...(p.apiKey ? { authorization: `Bearer ${p.apiKey}` } : {}),
      ...(req.kind && p.id === 'inkwell' ? { 'x-inkwell-kind': req.kind, ...(inkwellPass ? { 'x-inkwell-pass': inkwellPass } : {}) } : {}) },
    body: JSON.stringify({
      model: p.model, stream: true,
      messages: [{ role: 'system', content: req.system || SYSTEM_PROMPT }, ...buildMessages(req, false)],
      ...(p.temperature !== '' && p.temperature != null ? { temperature: +p.temperature } : {}),
      ...(p.maxTokens ? { max_tokens: +p.maxTokens } : {}),
      ...parseExtra(p),
    }),
  });
  if (!res.ok) throw await httpError(res);
  if (p.id === 'inkwell' && res.headers.get('x-inkwell-pass')) inkwellPass = res.headers.get('x-inkwell-pass');
  for await (const data of sseData(res)) {
    if (!data || data === '[DONE]') continue;
    let j; try { j = JSON.parse(data); } catch { continue; }
    if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
    const delta = j.choices?.[0]?.delta || {};
    if (delta.content) yield delta.content;
    else if (delta.reasoning_content || delta.reasoning) yield '';   // thinking: not shown, but the model is working
  }
}

// Anthropic paths already include /v1, so accept a Base URL typed with or without it.
const anthropicBase = p => (p.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '').replace(/\/v1$/, '');

async function* streamAnthropic(p, req, signal) {
  const res = await fetch(anthropicBase(p) + '/v1/messages', {
    method: 'POST', signal,
    headers: {
      'content-type': 'application/json', 'x-api-key': p.apiKey || '', 'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: p.model, max_tokens: +p.maxTokens || 12000, stream: true, system: req.system || SYSTEM_PROMPT,
      messages: buildMessages(req, true),
      ...(p.temperature !== '' && p.temperature != null ? { temperature: +p.temperature } : {}),
      ...parseExtra(p),
    }),
  });
  if (!res.ok) throw await httpError(res);
  for await (const data of sseData(res)) {
    let j; try { j = JSON.parse(data); } catch { continue; }
    if (j.type === 'error') throw new Error(j.error?.message || 'Stream error');
    if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') yield j.delta.text;
    else if (j.type === 'content_block_delta' && j.delta?.type === 'thinking_delta') yield '';   // thinking: the model is working
  }
}

// Explains the usual reasons a direct browser call fails.
export function explainFetchError(p, e) {
  if (e.name === 'AbortError') return 'Cancelled.';
  if (!(e instanceof TypeError)) return String(e.message).replace(/^\d{3}: /, '');
  if (location.protocol === 'https:' && /^http:/i.test(p.baseUrl)) {
    return `The app runs on https, so it cannot call the plain http address ${p.baseUrl}. Give your model server an https address (for example with "tailscale serve" or a Cloudflare Tunnel).`;
  }
  return `Could not reach ${p.baseUrl}. Check the address and that the server is running and allows browser requests (CORS). vLLM allows them by default; for Ollama set OLLAMA_ORIGINS="*".`;
}

// Streams text deltas from the provider.
export function streamText(p, req, signal) {
  return p.type === 'anthropic' ? streamAnthropic(p, req, signal) : streamOpenAI(p, req, signal);
}

// Turns streamed text into answer parts. Tolerates code fences, <think> blocks and plain prose.
// Parse one JSON-Lines part, repairing the usual model slips (missing closing braces, trailing commas,
// single quotes). If it still can't be parsed, keep just its text, if it has any.
function parsePartLine(l) {
  const tries = [l, l.replace(/,\s*([}\]])/g, '$1'), l + '}', l + '"}', l + ']}', l.replace(/'/g, '"')];
  for (const t of tries) {
    try { const p = JSON.parse(t.startsWith('{') ? t : '{' + t); if (p && typeof p === 'object' && typeof p.type === 'string') return p; } catch { /* next */ }
  }
  const type = (l.match(/"type"\s*:\s*"([a-z_]+)"/i) || [])[1] || 'text';
  const text = (l.match(/"(?:text|title|question)"\s*:\s*"((?:[^"\\]|\\.)*)/) || [])[1];
  if (!text || /^(diagram|memory|draw|continue)$/i.test(type)) return null;
  return { type: /^(heading|title|bullet|step|check|hint|feedback|section)$/i.test(type) ? type : 'text', text: text.replace(/\\n/g, ' ').replace(/\\"/g, '"') };
}

export class PartParser {
  constructor(emit) { this.emit = emit; this.buf = ''; this.raw = ''; this.inThink = false; this.count = 0; }
  push(t) {
    this.raw += t; this.buf += t;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) { this.line(this.buf.slice(0, i)); this.buf = this.buf.slice(i + 1); }
  }
  end() { if (this.buf.trim()) this.line(this.buf); this.buf = ''; if (this.multi) { const m = this.multi; this.multi = null; this.line(m.text.replace(/\n/g, ' '), true); } }
  // How many braces/brackets are still open in a piece of JSON (ignoring those inside strings).
  static depth(t, from = { d: 0, str: false, esc: false }) {
    const st = { ...from };
    for (const c of t) {
      if (st.esc) { st.esc = false; continue; }
      if (st.str) { if (c === '\\') st.esc = true; else if (c === '"') st.str = false; continue; }
      if (c === '"') st.str = true; else if (c === '{' || c === '[') st.d++; else if (c === '}' || c === ']') st.d--;
    }
    return st;
  }
  // The top-level {...} objects in a line, in order (braces inside strings are ignored).
  static objects(t) {
    const out = []; let d = 0, str = false, esc = false, start = -1;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (esc) { esc = false; continue; }
      if (str) { if (c === '\\') esc = true; else if (c === '"') str = false; continue; }
      if (c === '"') str = true;
      else if (c === '{') { if (d === 0) start = i; d++; }
      else if (c === '}') { d--; if (d === 0 && start >= 0) { out.push(t.slice(start, i + 1)); start = -1; } }
    }
    if (d > 0 && start >= 0) out.push(t.slice(start));   // a cut-off last part: the repair step tries it
    return out;
  }
  line(l, whole = false) {
    l = l.trim();
    // A part spread over several lines (models often pretty-print JSON): collect it until it closes.
    if (this.multi) {
      if (/^```/.test(l)) return;
      // Not JSON any more (a broken part followed by prose): repair what was collected and go on.
      if (l && !/^["{}\[\]\d-]|^(true|false|null)\b/.test(l)) { const m = this.multi; this.multi = null; this.line(m.text.replace(/\n\s*/g, ' '), true); return this.line(l); }
      this.multi.text += '\n' + l; this.multi.st = PartParser.depth('\n' + l, this.multi.st);
      if (this.multi.st.d <= 0 || this.multi.text.length > 60000) { const m = this.multi; this.multi = null; this.line(m.text.replace(/\n\s*/g, ' '), true); }
      return;
    }
    if (!whole && !this.inThink && l.startsWith('{') && !l.includes('<think>')) {
      const st = PartParser.depth(l);
      if (st.d > 0 && (l === '{' || /[{\[,]$/.test(l))) { this.multi = { text: l, st }; return; }   // only a pretty-printed opening
    }
    if (this.inThink) { if (!l.includes('</think>')) return; this.inThink = false; l = l.split('</think>').pop().trim(); }
    if (l.includes('<think>')) { if (!l.includes('</think>')) { this.inThink = true; return; } l = l.replace(/<think>.*<\/think>/s, '').trim(); }
    if (!l || /^```/.test(l) || l === '[' || l === ']') return;
    l = l.replace(/,$/, '');
    // Several parts on one line, a JSON array of parts, or parts wrapped in {"parts":[...]}: one at a time.
    if (/^\[\s*\{/.test(l) || (l.startsWith('{') && PartParser.objects(l).length > 1)) {
      const segs = PartParser.objects(l.replace(/^\[/, ''));
      if (segs.length) { for (const seg of segs) this.line(seg, true); return; }
    }
    if (l.startsWith('{')) {
      let o = null; try { o = JSON.parse(l); } catch { /* repaired below */ }
      const list = o && !o.type && ['parts', 'content', 'items', 'lesson', 'answer', 'output', 'response'].map(k => o[k]).find(v => Array.isArray(v) && v.some(x => x && typeof x === 'object' && x.type));
      if (list) { for (const x of list) if (x && typeof x === 'object') this.line(JSON.stringify(x), true); return; }
    }
    if (l.startsWith('{') || /^"?type"?\s*:/.test(l)) {
      const part = parsePartLine(l);
      if (part) { this.count++; this.emit(part); }
      return; // a broken JSON line is never written out as raw text
    }
    // A model's own preamble ("Sure! Here is the lesson:") is not part of the lesson.
    if (!this.count && l.length < 120 && /^(sure|of course|certainly|okay|ok|great|absolutely|alright|here('s| is| are)|below is|i('ll| will) )/i.test(l) && /(:|here|below|lesson|answer|json)\W*$/i.test(l)) return;
    const heading = /^#{1,6}\s+/.test(l), bullet = /^([-*+]|\d+[.)])\s+/.test(l);
    const text = l.replace(/^#{1,6}\s+/, '').replace(/^([-*+]|\d+[.)])\s+/, '').replace(/\*\*|__|`/g, '');
    if (!text) return;
    this.count++;
    this.emit({ type: heading ? 'heading' : bullet ? 'bullet' : 'text', text });
  }
}

export async function testProvider(p) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  const t0 = performance.now();
  try {
    let out = '';
    for await (const d of streamText(p, { question: 'Reply with one heading part that says: Ready to write!' }, ctrl.signal)) out += d;
    return { ok: true, ms: performance.now() - t0, sample: out.slice(0, 200) };
  } catch (e) {
    return { ok: false, error: ctrl.signal.aborted ? 'Timed out after 30 s.' : explainFetchError(p, e) };
  } finally { clearTimeout(timer); }
}

// ---------------------------------------------------------------- connection test (used by the model form)

function friendlyHttp(p, e) {
  const m = String(e.message || '');
  const code = +(m.match(/^(\d{3}):/) || [])[1];
  if (code === 401 || code === 403) return `The server refused the API key (${code}). Check the key.`;
  if (code === 404) return `Not found (404). Check the Base URL (it usually ends in /v1) and the model name.${m.length > 5 ? ' Server said: ' + m.slice(5, 160) : ''}`;
  if (code === 400 || code === 422) return `The server rejected the request (${code}). Often the model name is wrong. Server said: ${m.slice(5, 200)}`;
  if (code === 429) return 'Rate limited or out of credit (429).';
  if (code >= 500) return `The model server had an error (${code}): ${m.slice(5, 200)}`;
  return explainFetchError(p, e);
}

// Lists model ids the server offers (OpenAI-compatible and Anthropic both have GET /models).
export async function listModels(p, signal) {
  const base = p.baseUrl.replace(/\/+$/, '');
  const res = p.type === 'anthropic'
    ? await fetch(anthropicBase(p) + '/v1/models', { signal, headers: { 'x-api-key': p.apiKey || '', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } })
    : await fetch(base + '/models', { signal, headers: p.apiKey ? { authorization: `Bearer ${p.apiKey}` } : {} });
  if (!res.ok) throw await httpError(res);
  const j = await res.json();
  return (j.data || j.models || []).map(m => m.id || m.name).filter(Boolean).sort();
}

function digitImage(d) {
  const c = document.createElement('canvas');
  c.width = 160; c.height = 120;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 160, 120);
  x.fillStyle = '#111'; x.font = 'bold 90px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(d), 80, 64);
  { const url = c.toDataURL('image/png'); c.width = c.height = 0; return url; }   // free the memory now (phones have a small limit)
}

// Runs the checks one by one and reports each through onStep({ key, state: 'run'|'ok'|'warn'|'fail', text, models }).
export async function testConnection(p, onStep) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  const timed = e => (ctrl.signal.aborted ? 'No answer within 45 seconds.' : friendlyHttp(p, e));
  try {
    if (!/^https?:\/\/[^/]+/i.test(p.baseUrl || '')) { onStep({ key: 'url', state: 'fail', text: 'Enter a Base URL starting with https://' }); return false; }

    onStep({ key: 'server', state: 'run', text: 'Contacting the server…' });
    let models = [];
    try {
      models = await listModels(p, ctrl.signal);
      onStep({ key: 'server', state: 'ok', text: models.length ? `Server reachable. It offers ${models.length} model${models.length === 1 ? '' : 's'}${models.length > 1 ? ' (tap one to use it)' : ''}.` : 'Server reachable.', models });
    } catch (e) {
      // Some servers have no /models endpoint; the chat test below is what really matters.
      if (e instanceof TypeError || ctrl.signal.aborted) { onStep({ key: 'server', state: 'fail', text: timed(e) }); return false; }
      onStep({ key: 'server', state: 'warn', text: `Could not list models (${friendlyHttp(p, e)}). Trying a chat anyway…` });
    }

    if (!p.model) { onStep({ key: 'chat', state: 'fail', text: 'Enter a model name (or tap one from the list above).' }); return false; }
    if (models.length && !models.includes(p.model)) onStep({ key: 'name', state: 'warn', text: `"${p.model}" is not in the server's list. Check the spelling.` });

    onStep({ key: 'chat', state: 'run', text: `Asking ${p.model} a test question…` });
    const t0 = performance.now();
    let out = '';
    try {
      for await (const d of streamText(p, { question: 'Reply with one heading part that says: Ready to write!' }, ctrl.signal)) out += d;
    } catch (e) { onStep({ key: 'chat', state: 'fail', text: timed(e) }); return false; }
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    if (!out.trim()) { onStep({ key: 'chat', state: 'fail', text: 'The model answered with nothing.' }); return false; }
    const follows = out.split('\n').some(l => { try { return typeof JSON.parse(l.trim()).type === 'string'; } catch { return false; } });
    onStep({ key: 'chat', state: follows ? 'ok' : 'warn', text: follows
      ? `The model answered in ${secs} s and follows the writing format.`
      : `The model answered in ${secs} s, but not in the writing format, so answers will be plain handwriting without diagrams. A larger or instruction-tuned model usually fixes this.` });

    if (p.vision) {
      onStep({ key: 'vision', state: 'run', text: 'Checking it can read images (needed for Start)…' });
      const d = 2 + Math.floor(Math.random() * 7);
      let seen = '';
      try {
        for await (const t of streamText(p, { question: 'What digit is in this image? Reply with only the digit.', image: digitImage(d), system: 'You are a test. Reply with only the digit you see.' }, ctrl.signal)) seen += t;
      } catch (e) { onStep({ key: 'vision', state: 'fail', text: `Image test failed: ${timed(e)} Untick "Vision" if this model can't read images.` }); return false; }
      onStep({ key: 'vision', state: seen.includes(String(d)) ? 'ok' : 'warn', text: seen.includes(String(d))
        ? 'It can read images, so writing a question and tapping Start will work.'
        : `It replied "${seen.trim().slice(0, 40)}" instead of ${d}. It may not really read images; Start needs a vision model.` });
    }
    return true;
  } finally { clearTimeout(timer); }
}
