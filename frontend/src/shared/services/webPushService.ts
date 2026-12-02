export type WebPushPermissionStatus = 'granted' | 'denied' | 'default' | 'unsupported';

export type WebPushDeliveryMode = 'sw_push' | 'browser_notification' | 'fallback_in_app';

export interface PwaPushPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  requireInteraction?: boolean;
  trainingId?: string;
  enrollmentId?: string;
  onFallback?: () => void;
}

/**
 * Garante que a URL de destino aberta ao clicar em uma notificacao Push
 * seja estritamente um caminho relativo seguro dentro da propria aplicacao.
 */
export function sanitizeNotificationTargetUrl(rawUrl?: string | null): string {
  if (typeof rawUrl !== 'string') return '/';
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return '/';
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/';
  return trimmed;
}

/**
 * Converte chave VAPID base64url para Uint8Array exigido por PushManager.subscribe().
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const clean = String(base64String || '').trim();
  if (!clean) return new Uint8Array(0);

  const padding = '='.repeat((4 - (clean.length % 4)) % 4);
  const base64 = (clean + padding).replace(/-/g, '+').replace(/_/g, '/');

  const rawData =
    typeof atob === 'function'
      ? atob(base64)
      : Buffer.from(base64, 'base64').toString('binary');

  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof Notification !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator
  );
}

export function getNotificationPermissionStatus(): WebPushPermissionStatus {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission as WebPushPermissionStatus;
}

export async function requestWebPushPermission(): Promise<WebPushPermissionStatus> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }

  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }

  try {
    const result = await Notification.requestPermission();
    return result as WebPushPermissionStatus;
  } catch {
    return 'denied';
  }
}

export async function subscribeWebPushIfAvailable(
  vapidPublicKey?: string
): Promise<PushSubscriptionJSON | null> {
  if (!isWebPushSupported() || getNotificationPermissionStatus() !== 'granted') {
    return null;
  }

  try {
    const registration = await navigator.serviceWorker.ready;
    if (!registration?.pushManager) return null;

    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      return existing.toJSON();
    }

    const cleanKey = (
      vapidPublicKey ??
      (typeof import.meta !== 'undefined' ? (import.meta as any)?.env?.VITE_WEB_PUSH_PUBLIC_KEY : '') ??
      ''
    ).trim();

    if (!cleanKey) {
      return null;
    }

    const applicationServerKey = urlBase64ToUint8Array(cleanKey);
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey as BufferSource,
    });
    return subscription.toJSON();
  } catch {
    return null;
  }
}

/**
 * Dispara notificacao Web Push via Service Worker do PWA quando autorizado,
 * ou aciona fallback automatico para TAB_Notificacao / Sino in-app.
 */
export async function showPwaNotificationOrFallback(
  params: PwaPushPayload
): Promise<WebPushDeliveryMode> {
  const permission = getNotificationPermissionStatus();
  if (permission !== 'granted') {
    params.onFallback?.();
    return 'fallback_in_app';
  }

  const safeUrl = sanitizeNotificationTargetUrl(params.url);
  const title = String(params.title || 'Pontual — Notificação').slice(0, 140);
  const body = String(params.body || '').slice(0, 400);
  const tag = String(params.tag || 'pontual-training').slice(0, 80);

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(title, {
          body,
          icon: '/icons/pwa-192x192.png',
          badge: '/icons/pwa-192x192.png',
          tag,
          requireInteraction: Boolean(params.requireInteraction),
          data: {
            url: safeUrl,
            trainingId: params.trainingId || null,
            enrollmentId: params.enrollmentId || null,
          },
        });
        return 'sw_push';
      }

      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'SHOW_LOCAL_PUSH',
          payload: {
            title,
            body,
            tag,
            url: safeUrl,
            requireInteraction: Boolean(params.requireInteraction),
            trainingId: params.trainingId,
            enrollmentId: params.enrollmentId,
          },
        });
        return 'sw_push';
      }
    } catch {
      // Fallback para Notification API direta do navegador
    }
  }

  try {
    if (typeof Notification !== 'undefined') {
      new Notification(title, {
        body,
        icon: '/icons/pwa-192x192.png',
        tag,
        requireInteraction: Boolean(params.requireInteraction),
      });
      return 'browser_notification';
    }
  } catch {
    // Fallback para notificacao in-app (TAB_Notificacao)
  }

  params.onFallback?.();
  return 'fallback_in_app';
}
