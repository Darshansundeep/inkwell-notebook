// Offline cache for the installed app. The release workflow stamps the version below,
// so each GitHub release produces a new service worker and the app offers "Update now".
const VERSION = '__VERSION__';
const CACHE = 'inkwell-' + VERSION;
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'icon.png', 'css/app.css',
  'js/main.js', 'js/util.js', 'js/store.js', 'js/ink.js', 'js/editor.js', 'js/handwriting.js',
  'js/diagram.js', 'js/ai.js', 'js/providers.js', 'js/version.js', 'js/profile.js', 'js/learnlog.js', 'js/account.js', 'js/realdiagram.js', 'js/sync.js', 'js/drawlib.js', 'js/drawlesson.js', 'js/verify.js', 'js/drawdesign.js', 'js/kit.js', 'js/curriculum.js', 'img/landing/hero-heart.webp', 'js/svgpath.js', 'js/scenes.js',
  'js/scenes/volcano.js', 'js/scenes/circuit.js', 'js/scenes/light.js', 'js/scenes/lab.js', 'js/scenes/forces.js', 'js/scenes/plant.js', 'js/scenes/cell.js',
  'js/scenes/heart.js', 'js/scenes/layers.js', 'js/scenes/water_cycle.js', 'js/scenes/solar_system.js', 'js/scenes/food_chain.js',
  'fonts/felix.json', 'fonts/elfin.json', 'fonts/allure.json', 'fonts/school.json', 'fonts/slanted.json',
  'fonts/rounded.json', 'fonts/cursive.json', 'fonts/engineer.json',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(a => new Request(a, { cache: 'reload' })))));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return; // API and model calls go straight out
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match('index.html')) || Response.error();
    }
  })());
});
