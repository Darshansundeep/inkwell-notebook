// Renders a textbook scene exactly as a lesson draws it (handwriting labels, pointer lines), to a PNG.
//   node tests/scenes/preview.mjs <scene> '<json options incl. labels>' out.png
// Needs the dev server (npm run dev) and playwright-core (or PLAYWRIGHT_CORE=/path).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const loadPW = () => { try { return require('playwright-core'); } catch { return require(process.env.PLAYWRIGHT_CORE || `${process.env.HOME}/.npm/_npx/420ff84f11983ee5/node_modules/playwright-core`); } };
const { chromium } = loadPW();
const [scene, opts = '{}', out = `/tmp/scene-${scene}.png`] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1000, height: 900 } });
p.on('pageerror', e => console.log('PAGE ERROR', e.message));
await p.goto((process.env.E2E_BASE || 'http://localhost:3080') + '/icon.png'); // same origin, so /js and /fonts load (no app code runs)
const info = await p.evaluate(async ({ scene, opts }) => {
  const { loadHand } = await import('/js/handwriting.js');
  const { layoutDiagram } = await import('/js/diagram.js');
  const { sceneSketch, SCENES } = await import('/js/scenes.js');
  // A scene file that isn't registered yet is loaded straight from web/js/scenes/<name>.js.
  if (scene !== 'part' && !SCENES[scene]) SCENES[scene] = (await import(`/js/scenes/${scene}.js?t=${Date.now()}`)).default;
  const hand = await loadHand('school');
  // "part" renders any diagram part given as JSON (charts, sketches); otherwise a scene by name.
  const part = scene === 'part' ? JSON.parse(opts) : { type: 'diagram', kind: 'scene', scene, ...JSON.parse(opts) };
  const sk = scene === 'part' ? { labels: [] } : sceneSketch(part);
  const d = layoutDiagram(hand, part, 900);
  if (!d) return { error: 'did not render' };
  document.documentElement.innerHTML = '<body style="margin:0;background:#fbfaf6"></body>';
  const c = document.createElement('canvas'); c.width = 960; c.height = Math.ceil(d.h) + 60; document.body.append(c);
  const g = c.getContext('2d'); g.lineCap = g.lineJoin = 'round';
  for (const o of d.ops) { g.strokeStyle = o.text ? '#1f4fbf' : '#24221e'; g.lineWidth = o.thin ? 0.8 : o.text ? 1.6 : 1.4 * (o.weight || 1); g.beginPath(); for (let i = 0; i < o.pts.length; i += 2) (i ? g.lineTo(o.pts[i] + 30, o.pts[i + 1] + 30) : g.moveTo(o.pts[i] + 30, o.pts[i + 1] + 30)); g.stroke(); }
  for (const a of d.anchors) { g.fillStyle = 'rgba(220,40,40,.8)'; g.beginPath(); g.arc(a.x + 30, a.y + 30, 3, 0, 7); g.fill(); }
  return { labels: sk.labels.map(l => l.text), anchors: d.anchors.length, w: Math.round(d.w), h: Math.round(d.h) };
}, { scene, opts });
console.log(JSON.stringify(info));
await p.locator('canvas').screenshot({ path: out }).catch(e => console.log('no picture:', e.message));
await b.close();
