// Shows booking notifications while the app is closed. It deliberately caches nothing and has no `fetch`
// handler, so it can never keep an old version of the app alive.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data.json();
  } catch {
    // iPhones require a notification for every push, so fall through and show a general one.
  }
  e.waitUntil(
    self.registration.showNotification(d.title || 'Booking Pasien', {
      body: d.body || '',
      tag: d.tag || 'booking', // a later change to the same booking replaces the earlier notification
      renotify: true,
      icon: 'icons/icon-192.png',
      data: { url: d.url || 'booking' },
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const scope = self.registration.scope;
  const target = new URL(e.notification.data?.url || 'booking', scope).href;
  if (!target.startsWith(scope)) return;
  e.waitUntil(
    (async () => {
      const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find((c) => c.url.startsWith(scope));
      if (!open) return self.clients.openWindow(target);
      // Already open: bring it forward and let the app move there without reloading.
      open.postMessage({ type: 'open', path: `/${target.slice(scope.length)}` });
      return open.focus();
    })()
  );
});
