// Model providers, configured and stored on this device. The app calls them directly,
// so it works as a standalone PWA (no server needed).
//   openai    - any OpenAI-compatible /chat/completions endpoint (vLLM, Ollama, LM Studio, llama.cpp,
//               OpenAI, OpenRouter, Groq, Together, ...)
//   anthropic - Anthropic Messages API
import { uid } from './util.js';

const KEY = 'inkwell.providers';

export const SYSTEM_PROMPT = `You are the AI tutor inside a paper notebook app. Your answer is HANDWRITTEN onto the page by an animated pen, and diagrams are sketched by hand, so keep it short and clear.

OUTPUT FORMAT: JSON Lines only. Every line is one complete JSON object. No markdown, no code fences, no text outside JSON.

Part types:
{"type":"heading","text":"..."}            short title, max 6 words. Always start with one.
{"type":"text","text":"..."}               1-2 short sentences per part. Split longer explanations into several parts.
{"type":"bullet","text":"..."}             one short point.
{"type":"diagram","kind":"flowchart","direction":"TB","nodes":[{"id":"a","label":"..."}],"edges":[{"from":"a","to":"b","label":""}]}
{"type":"diagram","kind":"mindmap","center":"...","branches":[{"label":"...","children":["...","..."]}]}
{"type":"diagram","kind":"timeline","events":[{"when":"...","label":"..."}]}
{"type":"diagram","kind":"table","columns":["...","..."],"rows":[["...","..."]]}

Rules:
- Plain words only inside text: no markdown, no LaTeX, no emoji. Write math inline, e.g. a^2 + b^2 = c^2, x = (-b +- sqrt(b^2-4ac)) / 2a.
- Aim for 50-180 words in total.
- Teach like a great teacher at a whiteboard: build the idea step by step, intuition first, then the key facts, and end with a one-line takeaway.
- For any "how", "why", "explain" or "teach me" question, include ONE clear diagram: a process or cycle (flowchart, direction "TB" or "LR"), a topic overview (mindmap), events in order (timeline), or a comparison (table). Skip it only for one-line factual answers.
- Diagram limits: labels max 4 words; flowchart max 8 nodes; mindmap max 5 branches with max 3 children; timeline max 6 events; table max 4 columns and 5 rows, cells max 4 words.
- Usually put the diagram after the first text part, then explain it.
- If an image is attached, it is ink the learner wrote on their notebook page: usually a handwritten question or request such as "explain photosynthesis", or a sketch or problem. Read it carefully. Start your answer with one line {"type":"question","text":"..."} containing what they wrote, transcribed as plain text, then answer it.`;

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

async function* streamOpenAI(p, req, signal) {
  const res = await fetch(p.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', ...(p.apiKey ? { authorization: `Bearer ${p.apiKey}` } : {}) },
    body: JSON.stringify({
      model: p.model, stream: true,
      messages: [{ role: 'system', content: req.system || SYSTEM_PROMPT }, ...buildMessages(req, false)],
      ...(p.temperature !== '' && p.temperature != null ? { temperature: +p.temperature } : {}),
      ...(p.maxTokens ? { max_tokens: +p.maxTokens } : {}),
      ...parseExtra(p),
    }),
  });
  if (!res.ok) throw await httpError(res);
  for await (const data of sseData(res)) {
    if (!data || data === '[DONE]') continue;
    let j; try { j = JSON.parse(data); } catch { continue; }
    if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
    const d = j.choices?.[0]?.delta?.content;
    if (d) yield d;
  }
}

async function* streamAnthropic(p, req, signal) {
  const res = await fetch((p.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '') + '/v1/messages', {
    method: 'POST', signal,
    headers: {
      'content-type': 'application/json', 'x-api-key': p.apiKey || '', 'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: p.model, max_tokens: +p.maxTokens || 4096, stream: true, system: req.system || SYSTEM_PROMPT,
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
  }
}

// Explains the usual reasons a direct browser call fails.
export function explainFetchError(p, e) {
  if (e.name === 'AbortError') return 'Cancelled.';
  if (!(e instanceof TypeError)) return e.message;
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
export class PartParser {
  constructor(emit) { this.emit = emit; this.buf = ''; this.raw = ''; this.inThink = false; this.count = 0; }
  push(t) {
    this.raw += t; this.buf += t;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) { this.line(this.buf.slice(0, i)); this.buf = this.buf.slice(i + 1); }
  }
  end() { if (this.buf.trim()) this.line(this.buf); this.buf = ''; }
  line(l) {
    l = l.trim();
    if (this.inThink) { if (!l.includes('</think>')) return; this.inThink = false; l = l.split('</think>').pop().trim(); }
    if (l.includes('<think>')) { if (!l.includes('</think>')) { this.inThink = true; return; } l = l.replace(/<think>.*<\/think>/s, '').trim(); }
    if (!l || /^```/.test(l) || l === '[' || l === ']') return;
    l = l.replace(/,$/, '');
    if (l.startsWith('{')) {
      try {
        const part = JSON.parse(l);
        if (part && typeof part.type === 'string') { this.count++; this.emit(part); return; }
      } catch { /* treat as prose */ }
    }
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
