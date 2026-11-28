const CACHE = 'tracer-v3';
const ASSETS = ['./', 'index.html', 'src/main.js', 'src/logic.js', 'src/render.js', 'src/audio.js', 'src/tilt.js', 'src/styles.css', 'manifest.webmanifest', 'icon.svg'];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Baloo+2:wght@600;800&family=Nunito:wght@700;800;900&display=swap';
const precache = async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(ASSETS);
  try {
    const css = await fetch(FONT_CSS, { mode: 'cors' });
    await cache.put(FONT_CSS, css.clone());
    const fonts = [...(await css.text()).matchAll(/url\((https:[^)]+)\)/g)].map((m) => m[1]);
    await Promise.all(fonts.map((f) => cache.add(new Request(f, { mode: 'cors' })).catch(() => {})));
  } catch {}
};
self.addEventListener('install', (e) => e.waitUntil(precache().then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: e.request.mode === 'navigate' })));
});
