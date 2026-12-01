const CACHE = 'wiggle-bonk-v18';
const ASSETS = ['./', 'index.html', 'src/main.js', 'src/logic.js', 'src/render.js', 'src/audio.js', 'src/tilt.js', 'src/terrain.js', 'src/rules.js', 'src/campaign.js', 'src/wardrobe.js', 'src/styles.css', 'manifest.webmanifest', 'icon.svg'];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Baloo+2:wght@600;800&family=Nunito:wght@700;800;900&display=swap';
const NETWORK_TIMEOUT_MS = 3000;
const cacheable = (request, response) => /^https?:/.test(request.url) && response && response.ok && (response.type === 'basic' || response.type === 'cors');
const store = async (request, response) => {
  if (!cacheable(request, response)) return;
  try { await (await caches.open(CACHE)).put(request, response); } catch {}
};
const precache = async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })));
  try {
    const css = await fetch(FONT_CSS, { mode: 'cors', cache: 'reload' });
    if (!css.ok) return;
    await cache.put(FONT_CSS, css.clone());
    const fonts = [...(await css.text()).matchAll(/url\((https:[^)]+)\)/g)].map((m) => m[1]);
    await Promise.all(fonts.map((f) => cache.add(new Request(f, { mode: 'cors' })).catch(() => {})));
  } catch {}
};
const fromCache = (request) => caches.match(request, { ignoreSearch: request.mode === 'navigate' });
const networkFirst = (request) => new Promise((resolve) => {
  let settled = false;
  const fallback = async () => {
    const hit = await fromCache(request);
    if (hit && !settled) { settled = true; resolve(hit); }
    return hit;
  };
  const timer = setTimeout(fallback, NETWORK_TIMEOUT_MS);
  fetch(request).then((response) => {
    clearTimeout(timer);
    store(request, response.clone());
    if (!settled) { settled = true; resolve(response); }
  }).catch(async () => {
    clearTimeout(timer);
    const hit = await fallback();
    if (!settled) { settled = true; resolve(hit ?? Response.error()); }
  });
});
self.addEventListener('install', (e) => e.waitUntil(precache().then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('wiggle-bonk-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
const PRECACHED = new Set(ASSETS.map((u) => new URL(u, self.registration.scope).href));
const isPrecached = (request) => request.mode === 'navigate' || PRECACHED.has(request.url.split(/[?#]/)[0]);
const cacheFirst = async (request) => {
  const hit = await (await caches.open(CACHE)).match(request, { ignoreSearch: true });
  return hit ?? networkFirst(request);
};
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !/^https?:/.test(e.request.url)) return;
  e.respondWith(isPrecached(e.request) ? cacheFirst(e.request) : networkFirst(e.request));
});
