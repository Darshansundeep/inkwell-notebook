// End-to-end checks of the learner app against a LOCAL copy, run before every release.
// Needs: local Supabase (npx supabase start), the dev server (npm run dev, port 3080), and a learner
// account. This script starts its own scripted AI model on :9911 (the local model the server uses).
//   E2E_USER=kid@example.com E2E_PASS=password123 npm run test:e2e
// Playwright: uses `playwright-core` if installed, else PLAYWRIGHT_CORE=/path/to/playwright-core.
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const loadPW = () => { try { return require('playwright-core'); } catch { return require(process.env.PLAYWRIGHT_CORE || `${process.env.HOME}/.npm/_npx/420ff84f11983ee5/node_modules/playwright-core`); } };
const { chromium } = loadPW();
const BASE = process.env.E2E_BASE || 'http://localhost:3080';
const USER = process.env.E2E_USER || 'kid@example.com', PASS = process.env.E2E_PASS || 'password123';

// ---------------------------------------------------------------- scripted AI model
const L = x => x.map(o => JSON.stringify(o)).join('\n');
const REPLIES = [
  [/You check labelled textbook diagrams/, () => L([{ type: 'dot', n: 1, sees: 'x', match: true }, { type: 'topic', ok: true }])],
  [/You review short lessons/, () => L([{ type: 'fix', find: 'three chambers', replace: 'four chambers', why: 'fact' }])],
  [/^(?=[\s\S]*Give the ONE diagram)(?=[\s\S]*layers of (the )?earth)/i, () => '```json\n' + JSON.stringify({ type: 'diagram', kind: 'sketch', w: 200, h: 200, shapes: [{ shape: 'circle', x: 100, y: 100, r: 90 }, { shape: 'circle', x: 100, y: 100, r: 40 }], labels: [{ text: 'Crust', x: 100, y: 12 }, { text: 'Core', x: 100, y: 100 }] }, null, 2) + '\n```'],
  [/Give the ONE diagram/, () => L([{ type: 'diagram', kind: 'flowchart', direction: 'LR', nodes: [{ id: 'a', label: 'Start' }, { id: 'b', label: 'End' }], edges: [{ from: 'a', to: 'b' }] }])],
  [/HINT REQUEST/, () => L([{ type: 'hint', text: 'Think about which side pumps blood to the body.' }])],
  [/INTERRUPTION/, () => L([{ type: 'question', text: 'why?' }, { type: 'text', text: 'ANSWERED the note.' }, { type: 'continue' }])],
  [/e2e-wrong/, () => L([{ type: 'feedback', result: 'wrong', mistake: 'mixed sides', text: 'Good try! Let us look again.' }, { type: 'text', text: 'The left ventricle pumps blood to the whole body through the aorta, while the right side sends blood to the lungs.' }, { type: 'check', text: 'Which side sends blood to the lungs?' }])],
  // No textbook picture, and the AI's drawing comes back pretty-printed in a code block.
  [/e2e-earth/, () => L([{ type: 'heading', text: 'Layers of the Earth', subject: 'Geography', topic: "Earth's layers" }, { type: 'diagram', kind: 'real', search: 'e2e no such diagram', labels: ['Crust'] },
    { type: 'text', text: 'Our planet has 4 layers.' }, { type: 'bullet', text: '1. Crust - thin rocky skin.' }, { type: 'bullet', text: '2. Mantle - hot rock.' }, { type: 'bullet', text: '3. Outer core - liquid iron.' }, { type: 'bullet', text: '4. Inner core - solid iron.' }])],
  [/e2e-draw/, () => L([{ type: 'text', text: "Let's draw!" }, { type: 'draw', subject: 'cat' }])],
  [/.*/, () => L([{ type: 'heading', text: 'The heart', subject: 'Biology', topic: 'The heart' },
    { type: 'diagram', kind: 'sketch', w: 200, h: 120, shapes: [{ kit: 'bulb', x: 60, y: 60, s: 40 }, { d: 'M 80 60 L 140 60' }, { kit: 'cell', x: 160, y: 60, s: 40 }], labels: [{ text: 'Left ventricle', x: 60, y: 60 }, { text: 'Aorta', x: 160, y: 60 }] },
    { type: 'text', text: 'The heart has three chambers on each side.' }, { type: 'text', text: 'The left ventricle pumps blood into the aorta.' },
    { type: 'check', text: 'Which chamber pumps blood to the body?' }, { type: 'deeper', text: 'the heart valves' }])],
];
const calls = [];
const mock = http.createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-headers', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    // Only the instructions and the newest message decide the reply (not earlier turns of the conversation).
    const body = JSON.parse(b || '{}'), msgs = body.messages || [];
    const text = JSON.stringify([msgs.find(m => m.role === 'system')?.content || '', msgs.filter(m => m.role === 'user').at(-1)?.content || '']);
    const [re, make] = REPLIES.find(([r]) => r.test(text));
    calls.push(re.source.slice(0, 24));
    if (process.env.E2E_DEBUG && /ONE diagram/.test(re.source)) console.log('  debug ask:', re.source.slice(0, 50), '|', String(msgs.filter(m => m.role === 'user').at(-1)?.content).slice(0, 160).replace(/\n/g, ' '));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const c of make().match(/[\s\S]{1,80}/g)) res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: c } }] }) + '\n\n');
    res.write('data: [DONE]\n\n'); res.end();
  });
});
await new Promise((ok, fail) => mock.listen(9911, ok).on('error', fail)).catch(e => { console.error(`Port 9911 is busy (${e.code}). Stop other test models first.`); process.exit(2); });

// ---------------------------------------------------------------- browser helpers
const results = [];
const check = (name, ok, note = '') => { results.push({ name, ok, note }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? '  · ' + note : ''}`); };
const browser = await chromium.launch();
async function signedIn(viewport = { width: 1180, height: 900 }) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 500, hasTouch: viewport.width < 500 });
  const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.errors = []; p.on('pageerror', e => p.errors.push(e.message)); p.on('dialog', d => d.accept());
  await p.route('**/js/main.js', async route => { const r = await route.fetch(); route.fulfill({ response: r, body: (await r.text()).replace('const draw = new DrawLesson(editor, app);', 'const draw = new DrawLesson(editor, app); window.__t = { editor, writer, draw, app, store };') }); });
  await p.goto(BASE + '/'); await p.waitForTimeout(800);
  await p.click('.ld-nav [data-auth=login]'); await p.fill('#au-email', USER); await p.fill('#au-pass', PASS); await p.click('#au-go'); await p.waitForTimeout(2500);
  if (await p.isVisible('#profile-dlg')) { await p.fill('#pf-name', 'Tester'); await p.fill('#pf-age', '12'); await p.click('#pf-go'); await p.waitForTimeout(300); if (await p.isVisible('#profile-dlg')) await p.click('#pf-go'); await p.waitForTimeout(500); }
  await p.evaluate(() => { localStorage.setItem('inkwell.tour', '1'); localStorage.setItem('inkwell.fbCount', '1'); const s = JSON.parse(localStorage.getItem('inkwell.settings') || '{}'); s.speed = 'instant'; localStorage.setItem('inkwell.settings', JSON.stringify(s)); });
  await p.reload(); await p.waitForTimeout(2500); await continueLesson(p);
  if (await p.isVisible('#library')) { await p.click('.home-card.primary').catch(() => {}); await p.waitForTimeout(1200); }
  return { ctx, p };
}
// A refresh starts on the home page; Continue goes back to the notebook.
const continueLesson = async p => { if (await p.isVisible('#library')) { await p.click('.home-card.primary'); await p.waitForTimeout(1200); } };
const idle = p => p.waitForFunction(() => document.querySelector('#ai-status').classList.contains('hidden'), null, { timeout: 60000 }).then(() => p.waitForTimeout(500));
async function ask(p, q) { await p.click('#more'); await p.click('#more-menu [data-act=type]'); await p.fill('#type-q', q); await p.click('#type-form button[type=submit]'); await p.waitForTimeout(800); await idle(p); }

try {
  // ---- lesson: visual, fact check, Your turn space, Go deeper
  const { ctx, p } = await signedIn();
  await p.click('#add-page'); await p.waitForTimeout(300);
  calls.length = 0;
  await ask(p, 'Teach me the heart');
  const info = await p.evaluate(() => ({ ai: window.__t.editor.page.strokes.filter(s => s.ai).length, fixes: (window.__t.writer.factFixed || []).length, lesson: window.__t.app.lesson() }));
  check('lesson is written with a diagram (kit parts)', info.ai > 200, `${info.ai} ink strokes`);
  check('fact check corrects a wrong statement before writing', info.fixes >= 1);
  check('Your turn question is waiting, button says Check answer', info.lesson?.awaiting === true && /Check answer/.test(await p.innerText('#start-btn')));
  check('Go deeper is offered', await p.isVisible('#deeper-btn'));
  // ---- hint card
  await p.click('#hint-btn'); await p.waitForTimeout(800); await idle(p);
  check('hint appears in a card, not on a new page', await p.isVisible('#hint-card'));
  await p.click('#hint-card-x');
  // ---- wrong answer is re-explained with a picture
  calls.length = 0;
  const inkBefore = await p.evaluate(() => window.__t.editor.page.strokes.filter(s => s.ai && s.color === '#24221e').length);
  await ask(p, 'e2e-wrong right side');
  // The re-explanation must have a picture: a textbook scene (here, the heart) or one the AI draws.
  const inkAfter = await p.evaluate(() => window.__t.editor.page.strokes.filter(s => s.ai && s.color === '#24221e').length);
  check('wrong answer re-explained with a diagram', inkAfter > inkBefore + 10 || calls.some(c => c.startsWith('Give the ONE')), `${inkAfter - inkBefore} new drawing strokes; ${calls.join(', ')}`);
  // ---- interruption: pause, read, continue (exactly one extra request)
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('inkwell.settings') || '{}'); s.speed = 'normal'; localStorage.setItem('inkwell.settings', JSON.stringify(s)); });
  await p.reload(); await p.waitForTimeout(2500); await continueLesson(p);
  await p.click('#add-page'); await p.waitForTimeout(300);
  await p.click('#more'); await p.click('#more-menu [data-act=type]'); await p.fill('#type-q', 'Teach me the heart'); await p.click('#type-form button[type=submit]');
  for (let i = 0; i < 40 && (await p.innerText('#ai-status-text').catch(() => '')) !== 'Writing'; i++) await p.waitForTimeout(250);
  await p.waitForTimeout(1500);
  calls.length = 0;
  await p.mouse.move(250, 760); await p.mouse.down(); for (let x = 250; x < 420; x += 8) await p.mouse.move(x, 760 + Math.sin(x / 9) * 12); await p.mouse.up();
  await p.waitForTimeout(400);
  const paused = await p.innerText('#ai-status-text');
  await idle(p);
  check('writing mid-answer pauses the AI', /Paused/.test(paused), paused);
  check('the note is read once and the answer continues (no extra request)', calls.filter(c => !/review|check|ONE/i.test(c)).length === 1, calls.join(', '));
  // ---- drawing: lesson starts from a request; careful vs scribble scores
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('inkwell.settings') || '{}'); s.speed = 'instant'; localStorage.setItem('inkwell.settings', JSON.stringify(s)); });
  await p.reload(); await p.waitForTimeout(2500); await continueLesson(p);
  // Real sequence: a lesson is left unfinished, then the learner opens Learn to draw. The drawing must go
  // into its own "My drawings" notebook (a new page), never into the lesson notebook.
  const lessonNb = await p.evaluate(() => ({ id: window.__t.app.nb.id, pages: window.__t.app.nb.pageIds.length }));
  await p.click('#more'); await p.click('#more-menu [data-act=draw]'); await p.waitForTimeout(500);
  await p.click('#draw-grid .draw-tile >> nth=0'); await p.click('#draw-go'); await p.waitForTimeout(1500);
  const where = await p.evaluate(async id => { const st = window.__t.store, nb = window.__t.app.nb, lesson = await st.getNotebook(id); return { title: nb.title, same: nb.id === id, lessonPages: lesson.pageIds.length }; }, lessonNb.id);
  check('Learn to draw opens "My drawings", not the lesson notebook', !where.same && where.title === 'My drawings' && where.lessonPages === lessonNb.pages, JSON.stringify(where));
  check('the drawing lesson starts at step 1', await p.isVisible('#draw-bar') && /step 1/i.test(await p.innerText('#db-step')));
  const trace = async random => p.evaluate(async random => {
    const { sample } = await import('/js/drawlib.js'); const { makeStroke } = await import('/js/ink.js');
    const L = window.__t.draw.L, k = L.box.size / 200, o = L.box.me, pts = [];
    if (random) for (let i = 0; i < 60; i++) pts.push(o[0] + Math.random() * L.box.size, o[1] + Math.random() * L.box.size, 0.5);
    else for (const pl of L.subject.steps[L.step].shape) { const s = sample(pl, 3); for (let i = 0; i < s.length; i += 2) pts.push(o[0] + s[i] * k, o[1] + s[i + 1] * k, 0.5); }
    window.__t.editor.appendStroke(makeStroke('pen', '#111', 3, pts, { t: Date.now() + 5 }));
  }, random);
  await trace(false); await p.click('#db-actions button:has-text("Done")'); await p.waitForTimeout(300);
  const careful = await p.innerText('#db-stars');
  await p.click('#db-actions button:has-text("Try again")'); await trace(true); await p.click('#db-actions button:has-text("Done")'); await p.waitForTimeout(300);
  const scribble = await p.innerText('#db-stars');
  check('careful tracing earns 3 stars, a scribble 1', careful === '★★★' && scribble === '★☆☆', `${careful} / ${scribble}`);
  await p.click('.db-x');
  check('no page errors in the learner app', p.errors.length === 0, p.errors.slice(0, 2).join(' | '));
  await ctx.close();
  // ---- phone: toolbar fits, no sideways scrolling
  const ph = await signedIn({ width: 390, height: 844 });
  const fit = await ph.p.evaluate(() => [document.querySelector('#editor .topbar').scrollWidth, innerWidth]);
  check('phone toolbar fits without sideways scrolling', fit[0] <= fit[1], fit.join(' / '));
  await ph.ctx.close();
  // ---- no textbook picture found: the lesson still gets one (AI drawing sent over several lines)
  const ea = await signedIn(); calls.length = 0;
  await ea.p.click('#add-page'); await ea.p.waitForTimeout(300);
  await ask(ea.p, 'e2e-earth what are the layers of earth');
  if (process.env.E2E_DEBUG) console.log('  debug earth:', calls.join(' | '), await ea.p.evaluate(() => JSON.stringify([...new Set(window.__t.editor.page.strokes.filter(s => s.ai).map(s => s.color))])));
  const drew = await ea.p.evaluate(() => window.__t.editor.page.strokes.filter(s => s.ai && s.color === '#24221e').length);
  check('no textbook picture: a diagram is still drawn', drew > 3, `${drew} drawing strokes`);
  // ---- the notebook follows the learner to another device
  const pageInk = p => p.evaluate(async id => (await window.__t.store.getPage(id))?.strokes?.length || 0, ea.pageId);
  ea.pageId = await ea.p.evaluate(() => window.__t.editor.page.id);
  const here = await pageInk(ea.p);
  await ea.p.waitForTimeout(6500);   // changes are sent a few seconds after writing
  const other = await signedIn();
  const there = await pageInk(other.p);
  check('a lesson written on one device appears on another', here > 0 && there === here, `${here} strokes here, ${there} on the other device`);
  await other.ctx.close();
  // ---- a refresh starts on the home page, and Continue goes back
  await ea.p.reload(); await ea.p.waitForTimeout(2500);
  const home = await ea.p.isVisible('#library');
  await continueLesson(ea.p);
  check('refresh opens the home page; Continue returns to the notebook', home && await ea.p.isVisible('#editor'));
  await ea.p.reload(); await ea.p.waitForTimeout(2500);
  const card = await ea.p.innerText('.home-card.primary').catch(() => '');
  check('the home page sums up the unfinished lesson', /Covered so far:.*Layers of the Earth/s.test(card), card.replace(/\s+/g, ' ').slice(0, 160));
  await continueLesson(ea.p);
  await ea.ctx.close();
  // ---- admin fits the screen on iPad and phone (no sideways scrolling, pop-ups inside the screen)
  if (process.env.E2E_ADMIN_USER) for (const [w, hgt] of [[1180, 820], [820, 1180], [390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt } }), a = await ctx.newPage(); a.setDefaultTimeout(15000);
    const errs = []; a.on('pageerror', e => errs.push(e.message));
    await a.goto(BASE + '/admin'); await a.fill('#a-email', process.env.E2E_ADMIN_USER); await a.fill('#a-pass', process.env.E2E_ADMIN_PASS || ''); await a.click('#a-login-form button[type=submit]'); await a.waitForTimeout(1500);
    const bad = [];
    for (const t of await a.$$eval('#a-tabs [data-tab]', b => b.map(x => x.dataset.tab))) {
      await a.evaluate(t => document.querySelector(`#a-tabs [data-tab=${t}]`).click(), t); await a.waitForTimeout(900);
      const over = await a.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('.a-table-wrap')].map(x => x.scrollWidth - x.clientWidth)));
      if (over > 2) bad.push(`${t} +${over}px`);
      for (const btn of await a.$$('#a-body button:is(:text("Edit"), :text("Learning"), :text("Usage"))')) {
        await btn.click().catch(() => {}); await a.waitForTimeout(700);
        const d = await a.evaluate(() => { const d = document.querySelector('dialog[open]'); if (!d) return null; const r = d.getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth, sw: d.scrollWidth - d.clientWidth }; });
        if (d && (d.l < -1 || d.r > d.w + 1 || d.sw > 2)) bad.push(`${t} pop-up off screen`);
        await a.keyboard.press('Escape'); await a.waitForTimeout(250);
        break;   // one pop-up of each kind per tab is enough
      }
    }
    check(`admin fits a ${w}px screen`, !bad.length && !errs.length, [...bad, ...errs].join(', '));
    await ctx.close();
  }
} catch (e) { check('suite ran to the end', false, e.message.split('\n')[0]); }

await browser.close(); mock.close();
const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
