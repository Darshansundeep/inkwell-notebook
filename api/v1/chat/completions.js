// POST /api/v1/chat/completions — the app's only AI endpoint in hosted mode.
// OpenAI-compatible in and out, so the app talks to it like any model server. The caller is a signed-in
// learner; the real model, key and limits come from the admin panel.
import { handle, json, currentUser, quotaFor, usedToday, db, decrypt, readJSON, HttpError, q, mintPass, validPass } from '../../_lib.js';

export const config = { maxDuration: 300 };

export const POST = handle(async request => {
  const { profile } = await currentUser(request);
  // Answers use up the daily allowance. Helper requests (a backup diagram, tidying memories) are
  // metered but don't, within their own cap, so a learner never loses answers to background work.
  const asked = request.headers.get('x-inkwell-kind');
  // Background jobs need the pass from a recent real answer (admins excepted); otherwise they count as answers.
  const passOk = profile.role === 'admin' || validPass(request.headers.get('x-inkwell-pass'), profile.id);
  const kind = (asked === 'helper' || asked === 'check' || asked === 'review') && passOk ? asked : 'answer';
  const [quota, used] = await Promise.all([quotaFor(profile), usedToday(profile.id, kind)]);
  if (kind === 'answer' && used >= quota) throw new HttpError(429, quota === 0 ? 'Answers are paused for your account today. Please ask a grown-up or the Inkwell admin.' : quota === 1 ? "You've used today's answer. Come back tomorrow for more!" : `You've used all ${quota} answers for today. Come back tomorrow for more!`);
  if (kind !== 'answer' && used >= quota + 5) throw new HttpError(429, 'Too many requests today. Please try again tomorrow.');

  const body = await readJSON(request);
  if (!Array.isArray(body.messages) || !body.messages.length) throw new HttpError(400, 'No messages.');
  if (JSON.stringify(body).length > 6e6) throw new HttpError(413, 'That request is too large.');
  const hasImage = JSON.stringify(body.messages).includes('"image_url"');
  // Helper requests are small background jobs (a backup drawing, tidying notes): never a full lesson.
  if (kind === 'helper') {
    if (hasImage) throw new HttpError(400, 'Helper requests cannot include images.');
    body.max_tokens = Math.min(+body.max_tokens || 6000, 6000);   // room for models that think before answering
  }
  if (kind === 'check') body.max_tokens = Math.min(+body.max_tokens || 4000, 4000); // a short list of verdicts, plus room to think first
  if (kind === 'review') {
    if (hasImage) throw new HttpError(400, 'Review requests cannot include images.');
    body.max_tokens = Math.min(+body.max_tokens || 3000, 3000);  // a few corrections at most, plus room to think first
  }

  const role = kind === 'answer' ? (hasImage ? 'vision' : 'lesson') : kind === 'review' ? 'helper' : kind;   // lesson | vision | helper | check
  const needsVision = hasImage || kind === 'check';
  let candidates = await routeModels(role, needsVision);
  // A fact check is done by a different model from the one that wrote the lesson, when there is one.
  if (kind === 'review' && candidates.length) {
    const [last] = await db(`usage?user_id=eq.${q(profile.id)}&kind=eq.answer&provider_id=not.is.null&select=provider_id&order=at.desc&limit=1`).catch(() => []);
    if (last) {
      let others = candidates.filter(p => p.id !== last.provider_id);
      if (!others.length) others = (await routeModels('lesson', false)).filter(p => p.id !== last.provider_id);
      candidates = [...others, ...candidates.filter(p => p.id === last.provider_id)];
    }
  }
  if (!candidates.length) throw new HttpError(503, needsVision ? 'No model that can read handwriting is switched on yet. Please tell the Inkwell admin.' : 'No AI model is set up yet. Please tell the Inkwell admin.');

  // Try models in routing order. A model that is rate limited rests; one that is slow to start is skipped
  // (nothing has reached the learner yet, so switching is invisible).
  let lastError = '';
  const failed = p => db('usage', { method: 'POST', body: { user_id: profile.id, provider_id: p.id, model: p.model, ok: false, kind } }).catch(() => {});   // shows in the model's health
  for (const p of candidates) {
    const [load] = await db('provider_load', { method: 'POST', prefer: 'return=representation', body: { provider_id: p.id } }).catch(() => [null]);
    const done = () => load && db(`provider_load?id=eq.${q(load.id)}`, { method: 'DELETE' }).catch(() => {});
    const t0 = Date.now(), ctrl = new AbortController(), last = p === candidates.at(-1);
    // Covers connecting AND the first words. The last model left is never cut off for being slow: a slow
    // answer is better than none (it still has a generous limit).
    const slow = setTimeout(() => ctrl.abort(), last ? 55000 : FIRST_REPLY_MS);   // the app itself gives up at 60 s
    try {
      const upstream = await callProvider(p, body, ctrl.signal);
      if (!upstream.ok) {
        clearTimeout(slow);
        lastError = `${p.name}: ${upstream.status} ${(await upstream.text()).slice(0, 200)}`;
        if ([429, 503, 529].includes(upstream.status)) await rest(p, +upstream.headers.get('retry-after') || 60);
        failed(p); done(); console.warn('provider failed', lastError); continue;
      }
      // Wait for the first WORDS (or thinking), not just the first bytes: many engines send an empty
      // "role" message at once, which must not count as answering.
      const reader = upstream.body.getReader(), first = [], dec0 = new TextDecoder();
      let seen = '';
      for (;;) {
        const r = await reader.read();
        first.push(r);
        if (r.done) break;
        seen += dec0.decode(r.value, { stream: true });
        if (/"content":\s*"[^"]|"reasoning(_content)?":\s*"[^"]|"text_delta"|"thinking_delta"|"error"|\[DONE\]/.test(seen) || seen.length > 200000) break;
      }
      clearTimeout(slow);
      return streamBack(p, { reader, first }, profile, kind, { done, firstMs: Date.now() - t0, promptChars: JSON.stringify(body.messages || []).length });
    } catch (e) {
      clearTimeout(slow);
      if (ctrl.signal.aborted) { lastError = `${p.name}: no reply in time`; if (!last) await rest(p, 30); }
      else lastError = `${p.name}: ${e.message}`;
      failed(p); done(); console.warn('provider failed', lastError);
    }
  }
  await db('usage', { method: 'POST', body: { user_id: profile.id, model: 'none', ok: false, kind } });
  throw new HttpError(502, 'The AI model is not answering right now. Please try again in a minute.');
});

// ---------------------------------------------------------------- routing

const FIRST_REPLY_MS = 15000;
const rest = (p, secs) => db(`providers?id=eq.${q(p.id)}`, { method: 'PATCH', body: { cooldown_until: new Date(Date.now() + Math.min(600, Math.max(10, secs)) * 1000).toISOString() } }).catch(() => {});

// The models to try, in order: suited to this kind of request, not resting, under their limits; equally
// preferred models share the load by weight. Busy or resting models are kept at the end as a last resort.
async function routeModels(role, needsVision) {
  const minuteAgo = new Date(Date.now() - 60000).toISOString(), stale = new Date(Date.now() - 5 * 60000).toISOString();
  const [providers, load, recent] = await Promise.all([
    db('providers?active=eq.true&order=priority.asc,created_at.asc&select=*'),
    db(`provider_load?started_at=gte.${q(stale)}&select=provider_id`).catch(() => []),
    db(`usage?at=gte.${q(minuteAgo)}&provider_id=not.is.null&select=provider_id&limit=5000`).catch(() => []),
  ]);
  db(`provider_load?started_at=lt.${q(stale)}`, { method: 'DELETE' }).catch(() => {}); // forget crashed requests
  const count = (rows, id) => rows.reduce((n, r) => n + (r.provider_id === id), 0);
  const suited = providers.filter(p => (!needsVision || p.vision) && (!p.roles?.length || p.roles.includes(role)));
  const now = Date.now(), ready = [], later = [];
  for (const p of suited) {
    const resting = p.cooldown_until && new Date(p.cooldown_until).getTime() > now;
    const full = (p.max_concurrent && count(load, p.id) >= p.max_concurrent) || (p.rpm && count(recent, p.id) >= p.rpm);
    (resting || full ? later : ready).push(p);
  }
  // Within each priority level, a weighted random order spreads requests across equal models.
  const byPriority = new Map();
  for (const p of ready) (byPriority.get(p.priority) || byPriority.set(p.priority, []).get(p.priority)).push(p);
  const ordered = [];
  for (const prio of [...byPriority.keys()].sort((a, b) => a - b)) {
    const group = byPriority.get(prio).map(p => ({ p, key: Math.random() ** (1 / Math.max(1, +p.weight || 1)) }));
    group.sort((a, b) => b.key - a.key).forEach(g => ordered.push(g.p));
  }
  return [...ordered, ...later.filter(p => !(p.cooldown_until && new Date(p.cooldown_until).getTime() > now)), ...later.filter(p => p.cooldown_until && new Date(p.cooldown_until).getTime() > now)];
}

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

async function callProvider(p, body, signal) {
  const key = decrypt(p.api_key_enc);
  const extra = p.extra || {};
  if (p.type === 'anthropic') {
    const { system, messages } = toAnthropic(body.messages);
    return fetch(p.base_url.replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1/messages', {
      method: 'POST', signal,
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
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({
      messages: body.messages, model: p.model, stream: true, stream_options: { include_usage: true },
      ...(body.temperature != null ? { temperature: body.temperature } : {}),
      ...(body.max_tokens ? { max_tokens: body.max_tokens } : {}), ...extra,
    }),
  });
}

// ---------------------------------------------------------------- stream back + metering

function streamBack(p, { reader, first }, profile, kind = 'answer', { done = () => {}, firstMs = null, promptChars = 0 } = {}) {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const usage = { input: 0, output: 0 };
  let gone = false;   // the learner stopped (closed the connection)
  const send = (controller, obj) => { if (gone) return; try { controller.enqueue(enc.encode(`data: ${typeof obj === 'string' ? obj : JSON.stringify(obj)}\n\n`)); } catch { gone = true; } };

  const stream = new ReadableStream({
    cancel() { gone = true; },
    async start(controller) {
      let buf = '', ok = true, chars = 0;
      const queued = Array.isArray(first) ? [...first] : first ? [first] : [];
      const IDLE = 45000;   // a model that goes quiet mid-answer is stopped, never left hanging
      const next = () => queued.length ? Promise.resolve(queued.shift())
        : Promise.race([reader.read(), new Promise((_, no) => setTimeout(() => no(new Error('idle')), IDLE))]);
      try {
        for (;;) {
          if (gone) { reader.cancel().catch(() => {}); break; } // stop the model too: nobody is listening
          const { value, done: end } = await next();
          if (end) break;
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
              else if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') { send(controller, { choices: [{ index: 0, delta: { content: j.delta.text } }] }); if (!gone) chars += j.delta.text.length; }
              else if (j.type === 'error') { ok = false; send(controller, { error: { message: j.error?.message || 'Model error' } }); }
            } else {
              if (j.usage) { usage.input = j.usage.prompt_tokens || usage.input; usage.output = j.usage.completion_tokens || usage.output; }
              if (j.error) ok = false;
              if (j.choices?.length || j.error) send(controller, j);
              if (!gone) for (const c of j.choices || []) chars += (c.delta?.content || '').length;
            }
          }
        }
      } catch (e) {
        ok = false;
        send(controller, { error: { message: 'The answer was interrupted. Please try again.' } });
      }
      send(controller, '[DONE]');
      if (!chars) ok = false; // an empty reply, or one stopped before any words arrived, does not use up an answer
      // Some engines don't report tokens: estimate them from the text (about 4 characters a token).
      if (!usage.output && chars) usage.output = Math.ceil(chars / 4);
      if (!usage.input) usage.input = Math.ceil(promptChars / 4);
      // Record usage before the function finishes.
      const cost = (usage.input * (+p.price_in || 0) + usage.output * (+p.price_out || 0)) / 1e6;
      try {
        await db('usage', { method: 'POST', body: { user_id: profile.id, provider_id: p.id, model: p.model, input_tokens: usage.input, output_tokens: usage.output, cost_usd: cost, ok, kind, first_ms: firstMs } });
      } catch (e) { console.error('usage write failed', e.message); }
      await done(); // this model has one request fewer in flight
      try { controller.close(); } catch { /* already closed by the learner */ }
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no',
    ...(kind === 'answer' ? { 'x-inkwell-pass': mintPass(profile.id), 'access-control-expose-headers': 'x-inkwell-pass' } : {}) } });
}

// Lets the app's "Test connection" style checks see a model list.
export const GET = handle(async () => json({ data: [{ id: 'inkwell' }] }));
