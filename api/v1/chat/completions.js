// POST /api/v1/chat/completions — the app's only AI endpoint in hosted mode.
// OpenAI-compatible in and out, so the app talks to it like any model server. The caller is a signed-in
// learner; the real model, key and limits come from the admin panel.
import { handle, json, currentUser, quotaFor, usedToday, db, decrypt, readJSON, HttpError } from '../../_lib.js';

export const config = { maxDuration: 300 };

export const POST = handle(async request => {
  const { profile } = await currentUser(request);
  // Answers use up the daily allowance. Helper requests (a backup diagram, tidying memories) are
  // metered but don't, within their own cap, so a learner never loses answers to background work.
  const asked = request.headers.get('x-inkwell-kind');
  const kind = asked === 'helper' || asked === 'check' ? asked : 'answer';
  const [quota, used] = await Promise.all([quotaFor(profile), usedToday(profile.id, kind)]);
  if (kind === 'answer' && used >= quota) throw new HttpError(429, `You've used all ${quota} answer${quota === 1 ? '' : 's'} for today. Come back tomorrow for more!`);
  if (kind !== 'answer' && used >= quota + 5) throw new HttpError(429, 'Too many requests today. Please try again tomorrow.');

  const body = await readJSON(request);
  if (!Array.isArray(body.messages) || !body.messages.length) throw new HttpError(400, 'No messages.');
  if (JSON.stringify(body).length > 6e6) throw new HttpError(413, 'That request is too large.');
  const hasImage = JSON.stringify(body.messages).includes('"image_url"');
  // Helper requests are small background jobs (a backup drawing, tidying notes): never a full lesson.
  if (kind === 'helper') {
    if (hasImage) throw new HttpError(400, 'Helper requests cannot include images.');
    body.max_tokens = Math.min(+body.max_tokens || 2500, 2500);
  }
  if (kind === 'check') body.max_tokens = Math.min(+body.max_tokens || 900, 900); // a diagram check: short list of verdicts

  const providers = await db('providers?active=eq.true&order=priority.asc,created_at.asc&select=*');
  const candidates = providers.filter(p => !hasImage || p.vision);
  if (!candidates.length) throw new HttpError(503, hasImage ? 'No model that can read handwriting is switched on yet. Please tell the Inkwell admin.' : 'No AI model is set up yet. Please tell the Inkwell admin.');

  // Try models in the admin's order; fall back to the next one if a model is down.
  let lastError = '';
  for (const p of candidates) {
    try {
      const upstream = await callProvider(p, body);
      if (upstream.ok) return streamBack(p, upstream, profile, kind);
      lastError = `${p.name}: ${upstream.status} ${(await upstream.text()).slice(0, 200)}`;
    } catch (e) { lastError = `${p.name}: ${e.message}`; }
    console.warn('provider failed', lastError);
  }
  await db('usage', { method: 'POST', body: { user_id: profile.id, model: 'none', ok: false, kind } });
  throw new HttpError(502, 'The AI model is not answering right now. Please try again in a minute.');
});

// ---------------------------------------------------------------- providers

function toAnthropic(messages) {
  let system = '';
  const out = [];
  for (const m of messages) {
    if (m.role === 'system') { system += (system ? '\n\n' : '') + (typeof m.content === 'string' ? m.content : m.content.map(c => c.text || '').join('\n')); continue; }
    const content = typeof m.content === 'string' ? m.content : m.content.map(c => {
      if (c.type === 'image_url') {
        const [, mime, data] = String(c.image_url?.url || '').match(/^data:(image\/\w+);base64,(.*)$/s) || [];
        return mime ? { type: 'image', source: { type: 'base64', media_type: mime, data } } : { type: 'text', text: '[image]' };
      }
      return { type: 'text', text: c.text || '' };
    });
    out.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content });
  }
  return { system, messages: out };
}

async function callProvider(p, body) {
  const key = decrypt(p.api_key_enc);
  const extra = p.extra || {};
  if (p.type === 'anthropic') {
    const { system, messages } = toAnthropic(body.messages);
    return fetch(p.base_url.replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: p.model, max_tokens: Math.min(+body.max_tokens || 12000, 16000), stream: true, messages,
        // The long teaching instructions are identical every time: cache them to cut cost.
        system: system ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }] : undefined,
        ...(body.temperature != null ? { temperature: body.temperature } : {}), ...extra,
      }),
    });
  }
  return fetch(p.base_url.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({
      messages: body.messages, model: p.model, stream: true, stream_options: { include_usage: true },
      ...(body.temperature != null ? { temperature: body.temperature } : {}),
      ...(body.max_tokens ? { max_tokens: body.max_tokens } : {}), ...extra,
    }),
  });
}

// ---------------------------------------------------------------- stream back + metering

function streamBack(p, upstream, profile, kind = 'answer') {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const usage = { input: 0, output: 0 };
  const send = (controller, obj) => controller.enqueue(enc.encode(`data: ${typeof obj === 'string' ? obj : JSON.stringify(obj)}\n\n`));

  const stream = new ReadableStream({
    async start(controller) {
      const reader = upstream.body.getReader();
      let buf = '', ok = true, chars = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).replace(/\r$/, '');
            buf = buf.slice(i + 1);
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') continue;
            let j; try { j = JSON.parse(data); } catch { continue; }
            if (p.type === 'anthropic') {
              if (j.type === 'message_start') {
                const u = j.message?.usage || {};
                usage.input = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
              } else if (j.type === 'message_delta' && j.usage) usage.output = j.usage.output_tokens || usage.output;
              else if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') { chars += j.delta.text.length; send(controller, { choices: [{ index: 0, delta: { content: j.delta.text } }] }); }
              else if (j.type === 'error') { ok = false; send(controller, { error: { message: j.error?.message || 'Model error' } }); }
            } else {
              if (j.usage) { usage.input = j.usage.prompt_tokens || usage.input; usage.output = j.usage.completion_tokens || usage.output; }
              if (j.error) ok = false;
              for (const c of j.choices || []) chars += (c.delta?.content || '').length;
              if (j.choices?.length || j.error) send(controller, j);
            }
          }
        }
      } catch (e) {
        ok = false;
        send(controller, { error: { message: 'The answer was interrupted. Please try again.' } });
      }
      send(controller, '[DONE]');
      if (!chars) ok = false; // an empty reply does not use up an answer
      // Record usage before the function finishes.
      const cost = (usage.input * (+p.price_in || 0) + usage.output * (+p.price_out || 0)) / 1e6;
      try {
        await db('usage', { method: 'POST', body: { user_id: profile.id, provider_id: p.id, model: p.model, input_tokens: usage.input, output_tokens: usage.output, cost_usd: cost, ok, kind } });
      } catch (e) { console.error('usage write failed', e.message); }
      controller.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
}

// Lets the app's "Test connection" style checks see a model list.
export const GET = handle(async () => json({ data: [{ id: 'inkwell' }] }));
