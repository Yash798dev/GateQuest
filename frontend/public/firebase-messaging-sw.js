/* GateQuest push service worker. The server sends data-only FCM messages, drawn here. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    const payload = event.data.json();
    data = payload.data || payload;
  } catch (e) {
    /* an empty or unreadable push still has to show something */
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'GateQuest', {
      body: data.body || 'A new update is waiting for you.',
      icon: '/favicon.svg',
      tag: data.tag || 'gatequest',
      data: { url: data.url || '/app' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let target = new URL('/app', self.location.origin);
  try {
    const wanted = new URL(event.notification.data.url, self.location.origin);
    // only ever open our own site
    if (wanted.origin === self.location.origin) target = wanted;
  } catch (e) {
    /* keep the dashboard */
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // never navigate a tab away from a running mock exam
      const idle = windows.find((w) => !w.url.includes('/run'));
      if (idle) {
        await idle.focus();
        try {
          await idle.navigate(target.href);
          return;
        } catch (e) {
          /* uncontrolled tab: fall through and open a new one */
        }
      }
      await self.clients.openWindow(target.href);
    })()
  );
});
