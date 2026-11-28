self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  await Promise.all((await caches.keys()).filter((k) => k.startsWith('tracer-')).map((k) => caches.delete(k)));
  await self.registration.unregister();
  for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate('../wiggle-bonk/').catch(() => {});
})()));
