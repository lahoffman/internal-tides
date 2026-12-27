// Offline support. Everything the app needs is cached on first visit;
// afterwards pages load from the cache and quietly refresh in the background
// (stale-while-revalidate), so updates arrive on the next open.
// Only the app's own public files are cached. Personal data lives in
// IndexedDB and never passes through here.
const VERSION = 'internal-tides-v8';
const PRECACHE = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/breath.js', 'js/breath-engine.js', 'js/mood.js', 'js/trends.js', 'js/goals.js', 'js/goal-model.js', 'js/goal-viz.js', 'js/anatomy.js', 'js/astro.js', 'js/art.js', 'js/content.js', 'js/dates.js', 'js/natal.js', 'js/store.js', 'js/tracker.js', 'js/interpret.js',
  'vendor/astronomy.js',
  'fonts/cormorant.woff2', 'fonts/cormorant-italic.woff2', 'fonts/ebgaramond.woff2', 'fonts/ebgaramond-italic.woff2', 'fonts/jost.woff2',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'content/library/phases.json', 'content/library/signs.json', 'content/library/seasons.json', 'content/library/themes.json',
  'content/library/prompts.json', 'content/library/practices.json', 'content/library/quotes.json', 'content/library/affirmations.json',
  'content/library/rituals-moons.json', 'content/library/rituals-seasonal.json', 'content/library/interpretations.json',
  'content/breath/techniques.json', 'content/mood/feelings.json', 'audio/soundscapes.json',
  'content/years/index.json', 'content/years/2026.json', 'content/years/2027.json',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('internal-tides-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // Leave byte-range requests (audio streaming) to the network. The Breath Center
  // fetches soundscapes whole, so those are still cached for offline use.
  if (req.headers.has('range')) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const cached = await cache.match(req, { ignoreSearch: true })
      || (req.mode === 'navigate' ? await cache.match('index.html') : undefined);
    const network = fetch(req).then((res) => {
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => cached);
    return cached || network;
  }));
});
