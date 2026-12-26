/* Push notifications, imported into the generated service worker (vite-plugin-pwa workbox.importScripts). */
const ALLOWED_EXTERNAL_PUSH_HOSTS = new Set([
  'discord.gg',
  'discord.com',
  'leekduck.com',
  'www.leekduck.com',
  'pvpoke.com',
]);

function safePushUrl(raw) {
  try {
    const target = new URL(typeof raw === 'string' && raw ? raw : '/', self.location.origin);
    if (target.origin === self.location.origin && (target.protocol === 'https:' || target.protocol === 'http:')) {
      return { url: target.href, sameOrigin: true };
    }
    if (target.protocol === 'https:' && ALLOWED_EXTERNAL_PUSH_HOSTS.has(target.hostname.toLowerCase())) {
      return { url: target.href, sameOrigin: false };
    }
  } catch {}
  return { url: new URL('/', self.location.origin).href, sameOrigin: true };
}

self.addEventListener('push', (event) => {
  let msg = { title: 'MyDexPoGo', body: '', url: '/', tag: 'mydexpogo' };
  try {
    const raw = event.data?.json();
    if (raw && typeof raw === 'object') {
      if (typeof raw.title === 'string') msg.title = raw.title.slice(0, 120);
      if (typeof raw.body === 'string') msg.body = raw.body.slice(0, 300);
      if (typeof raw.url === 'string') msg.url = raw.url.slice(0, 500);
      if (typeof raw.tag === 'string') msg.tag = raw.tag.slice(0, 64);
    }
  } catch {}
  event.waitUntil(
    self.registration.showNotification(msg.title, {
      body: msg.body,
      tag: msg.tag, // a newer notification with the same tag replaces the older one instead of stacking
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: msg.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url, sameOrigin } = safePushUrl(event.notification.data?.url);
  event.waitUntil(
    sameOrigin
      ? self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
          const open = wins.find((w) => {
            try {
              return new URL(w.url).origin === self.location.origin;
            } catch {
              return false;
            }
          });
          if (open) return open.focus().then((w) => w.navigate(url));
          return self.clients.openWindow(url);
        })
      : self.clients.openWindow(url),
  );
});
