const CACHE_NAME = 'pontual-pwa-v7';
const PRECACHE_URLS = [
  '/manifest.webmanifest',
  '/icons/pwa-192x192.png',
  '/icons/push-badge-bell-96.png',
  '/icons/push-icon-transparent.png',
  '/icons/pwa-512x512.png',
  '/icons/apple-touch-icon.png',
];

const OFFLINE_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#0f1117" />
  <title>Pontual | Sem conexão</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background: #0f1117;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      max-width: 380px;
      width: 100%;
      background: #15161b;
      border: 1px solid #282a33;
      border-radius: 20px;
      padding: 28px 24px;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
    }
    img {
      width: 64px;
      height: 64px;
      border-radius: 16px;
      margin-bottom: 16px;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 20px;
      font-weight: 700;
    }
    p {
      margin: 0 0 20px;
      font-size: 14px;
      line-height: 1.5;
      color: #94a3b8;
    }
    button {
      border: 0;
      border-radius: 9999px;
      padding: 12px 24px;
      font-size: 14px;
      font-weight: 700;
      color: #ffffff;
      background: linear-gradient(90deg, #640C1E, #9F243C, #F59242);
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <img src="/icons/pwa-192x192.png" alt="Pontual" />
    <h1>Você está sem internet</h1>
    <p>Verifique sua conexão Wi-Fi ou dados móveis para acessar suas escalas e registrar o ponto.</p>
    <button type="button" onclick="window.location.reload()">Tentar novamente</button>
  </div>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('pontual-pwa-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function sanitizeNotificationTargetUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return '/';
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return '/';
  }
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }
  return trimmed;
}

function sanitizeNotificationAssetPath(rawPath, fallback = '/icons/pwa-192x192.png') {
  if (typeof rawPath !== 'string') return fallback;
  const trimmed = rawPath.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return fallback;
  }
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return fallback;
  }
  return trimmed;
}

function isAndroidNotificationHost() {
  try {
    return /Android/i.test(String(self.navigator?.userAgent || ''));
  } catch {
    return false;
  }
}

function resolveNotificationIcon(rawIcon) {
  const safeIcon = sanitizeNotificationAssetPath(rawIcon, '/icons/pwa-192x192.png');
  if (isAndroidNotificationHost() && safeIcon === '/icons/pwa-192x192.png') {
    return '/icons/push-icon-transparent.png';
  }
  return safeIcon;
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (event.data && event.data.type === 'SHOW_LOCAL_PUSH' && event.data.payload) {
    const payload = event.data.payload;
    const title = String(payload.title || 'Pontual — Notificação').slice(0, 140);
    const body = String(payload.body || '').slice(0, 400);
    const icon = resolveNotificationIcon(payload.icon);
    const badge = sanitizeNotificationAssetPath(payload.badge, '/icons/push-badge-bell-96.png');
    const safeUrl = sanitizeNotificationTargetUrl(payload.url);

    event.waitUntil(
      self.registration.showNotification(title, {
        body,
        icon,
        badge,
        tag: String(payload.tag || 'pontual-training-alert').slice(0, 80),
        requireInteraction: Boolean(payload.requireInteraction),
        data: {
          url: safeUrl,
          trainingId: payload.trainingId || null,
          enrollmentId: payload.enrollmentId || null,
        },
      })
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      try {
        payload = { body: event.data.text() };
      } catch {
        payload = {};
      }
    }
  }

  const title = String(payload.title || 'Pontual — Atualização').slice(0, 140);
  const body = String(payload.body || 'Você possui uma nova notificação no Pontual.').slice(0, 400);
  const icon = resolveNotificationIcon(payload.icon);
  const badge = sanitizeNotificationAssetPath(payload.badge, '/icons/push-badge-bell-96.png');
  const safeUrl = sanitizeNotificationTargetUrl(payload.url || payload.data?.url);

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge,
      tag: String(payload.tag || 'pontual-push').slice(0, 80),
      requireInteraction: Boolean(payload.requireInteraction),
      data: {
        ...(payload.data && typeof payload.data === 'object' ? payload.data : {}),
        url: safeUrl,
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const safeUrl = sanitizeNotificationTargetUrl(data.url);
  const targetUrl = new URL(safeUrl, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        const sameOriginClients = clientList.filter(
          (client) => client.url && client.url.startsWith(self.location.origin) && 'focus' in client
        );
        const exactClient = sameOriginClients.find((client) => client.url === targetUrl);
        const targetClient = exactClient || sameOriginClients[0];

        if (targetClient) {
          targetClient.postMessage({ type: 'PONTUAL_NOTIFICATION_CLICK', data });
          let targetPath = safeUrl;
          let clientPath = '/';
          try {
            targetPath = new URL(targetUrl).pathname;
            clientPath = new URL(targetClient.url).pathname;
          } catch {}
          if (safeUrl !== '/' && targetPath !== clientPath && 'navigate' in targetClient) {
            return targetClient
              .navigate(targetUrl)
              .then((navigated) => (navigated || targetClient).focus())
              .catch(() => targetClient.focus());
          }
          return targetClient.focus();
        }

        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});

function isViteDevRequest(url) {
  return (
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.searchParams.has('t')
  );
}

function isStaticCacheableAsset(url) {
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/logo_pontual_transparente.png'
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/lp/')) return;
  if (isViteDevRequest(url)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          if (cached) return cached;
          return new Response(OFFLINE_HTML, {
            status: 503,
            statusText: 'Service Unavailable',
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        })
    );
    return;
  }

  if (isStaticCacheableAsset(url)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              cache.put(request, response.clone()).catch(() => undefined);
            }
            return response;
          })
          .catch(() => undefined);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }

        const networkResponse = await networkPromise;
        if (networkResponse) return networkResponse;
        return Response.error();
      })
    );
  }
});
