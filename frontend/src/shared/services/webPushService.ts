import { isIosDevice, isRunningAsInstalledPwa } from '@/lib/pwa';
import { safeStorage } from '../utils/safeStorage';
import { supabase } from './supabase';

export type WebPushPermissionStatus = 'granted' | 'denied' | 'default' | 'unsupported';

export type WebPushDeliveryMode = 'sw_push' | 'browser_notification' | 'fallback_in_app';

export type WebPushErrorCode =
  | 'unsupported'
  | 'ios_requires_install'
  | 'permission_denied'
  | 'permission_dismissed'
  | 'missing_vapid_key'
  | 'sw_unavailable'
  | 'auth_required'
  | 'server_error';

export interface WebPushEnvironmentState {
  supported: boolean;
  permission: WebPushPermissionStatus;
  isIos: boolean;
  isStandalone: boolean;
  iosRequiresInstall: boolean;
  hasActiveSubscription: boolean;
  activeEndpoint: string | null;
}

export interface WebPushSubscribeResult {
  ok: boolean;
  subscription?: PushSubscriptionJSON;
  errorCode?: WebPushErrorCode;
  error?: string;
}

export interface WebPushTestResult {
  ok: boolean;
  sent?: number;
  attempted?: number;
  removedExpired?: number;
  message?: string;
  error?: string;
}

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

export function getConfiguredVapidPublicKey(): string {
  return String(
    import.meta.env.VITE_VAPID_PUBLIC_KEY || import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY || ''
  ).trim();
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof Notification !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window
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

function buildApiPaths(relativePath: string): string[] {
  const normalized = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  const backendBase = String(
    import.meta.env.VITE_BACKEND_URL || import.meta.env.VITE_API_URL || ''
  ).replace(/\/+$/, '');
  const isDev = Boolean(import.meta.env.DEV);

  return [
    ...(backendBase ? [`${backendBase}${normalized}`] : []),
    normalized,
    ...(isDev ? [`http://localhost:5000${normalized}`] : []),
  ];
}

function buildPushApiEndpoints(action: string): string[] {
  const cleanAction = action.replace(/^\/+/, '');
  return buildApiPaths(`/api/push/${cleanAction}`);
}

function isJwtLikelyExpired(token: string, skewSeconds = 30): boolean {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3 || !parts[1]) return false;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '==='.slice((base64.length + 3) % 4);
    const jsonStr =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(jsonStr);
    return (
      typeof payload?.exp === 'number' &&
      payload.exp <= Math.floor(Date.now() / 1000) + skewSeconds
    );
  } catch {
    return false;
  }
}

async function resolveClientAuthToken(options?: {
  forceRefresh?: boolean;
}): Promise<string | null> {
  if (!options?.forceRefresh) {
    const localToken = safeStorage.getItem('pontual_auth_token');
    if (localToken && !isJwtLikelyExpired(localToken, 30)) {
      return localToken;
    }
  }

  try {
    const { data } = await supabase.auth.getSession();
    const sessionToken = data?.session?.access_token;
    if (sessionToken) {
      if (
        (options?.forceRefresh || isJwtLikelyExpired(sessionToken, 60)) &&
        typeof supabase.auth.refreshSession === 'function'
      ) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (refreshed?.session?.access_token) {
          return refreshed.session.access_token;
        }
      }
      if (!isJwtLikelyExpired(sessionToken, 30)) {
        return sessionToken;
      }
    }
  } catch {}

  if (options?.forceRefresh && typeof fetch !== 'undefined') {
    for (const endpoint of buildApiPaths('/api/auth/me')) {
      try {
        const res = await fetch(endpoint, {
          method: 'GET',
          credentials: 'include',
        });
        if (res.ok) {
          const json = await res.json().catch(() => null);
          if (json?.success) {
            const refreshed =
              typeof json.token === 'string' && json.token.trim() ? json.token.trim() : null;
            if (refreshed) {
              safeStorage.setItem('pontual_auth_token', refreshed);
            }
            return refreshed;
          }
        }
      } catch {
        // Tenta próximo endpoint /api/auth/me
      }
    }
  }

  return null;
}

function formatPushAuthError(serverError?: string): string {
  const serverMsg = String(serverError || '').trim();
  return serverMsg
    ? `${serverMsg} Saia da conta e entre novamente para renovar a sessão.`
    : 'Sessão inválida ou expirada. Saia da conta e entre novamente para vincular o Push.';
}

async function callPushApi<T extends { ok?: boolean; error?: string }>(
  action: string,
  method: 'GET' | 'POST',
  body?: Record<string, unknown>
): Promise<{ reached: boolean; status: number; data?: T }> {
  const cleanAction = action.replace(/^\/+/, '');
  const requiresAuth = cleanAction !== 'public-key';

  const executeRequest = async (
    token: string | null
  ): Promise<{ reached: boolean; status: number; data?: T }> => {
    const headers: Record<string, string> = {
      ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };

    let lastStatus = 0;

    for (const endpoint of buildPushApiEndpoints(cleanAction)) {
      try {
        const response = await fetch(endpoint, {
          method,
          credentials: 'include',
          headers,
          ...(method === 'POST' ? { keepalive: true, body: JSON.stringify(body || {}) } : {}),
        });

        lastStatus = response.status;
        const json = (await response.json().catch(() => null)) as T | null;

        if (response.ok && json) {
          return { reached: true, status: response.status, data: json };
        }

        if ([400, 401, 403, 404, 409, 429, 502, 503].includes(response.status) && json) {
          return { reached: true, status: response.status, data: json };
        }
      } catch {
        // Tenta proximo endpoint configurado
      }
    }

    return { reached: false, status: lastStatus };
  };

  const initialToken = requiresAuth ? await resolveClientAuthToken() : null;
  const firstRes = await executeRequest(initialToken);

  if (requiresAuth && firstRes.reached && firstRes.status === 401) {
    const refreshedToken = await resolveClientAuthToken({ forceRefresh: true });
    if ((refreshedToken && refreshedToken !== initialToken) || Boolean(initialToken)) {
      const nextToken =
        refreshedToken && refreshedToken !== initialToken ? refreshedToken : null;
      return executeRequest(nextToken);
    }
  }

  return firstRes;
}

async function resolveVapidPublicKeyDetailed(overrideKey?: string): Promise<{
  publicKey: string | null;
  error?: string;
  errorCode?: WebPushErrorCode;
}> {
  const cleanOverride = String(overrideKey || '').trim();
  if (cleanOverride) return { publicKey: cleanOverride };

  const envKey = getConfiguredVapidPublicKey();
  if (envKey) return { publicKey: envKey };

  const apiRes = await callPushApi<{
    ok?: boolean;
    configured?: boolean;
    publicKey?: string | null;
    reason?: string;
    error?: string;
  }>('public-key', 'GET');

  if (apiRes.reached && apiRes.data?.publicKey) {
    const key = String(apiRes.data.publicKey).trim();
    if (key) return { publicKey: key };
  }

  if (apiRes.reached && (apiRes.data?.reason || apiRes.data?.error)) {
    return {
      publicKey: null,
      errorCode: 'missing_vapid_key',
      error: String(apiRes.data.reason || apiRes.data.error),
    };
  }

  if (!apiRes.reached && apiRes.status >= 500) {
    return {
      publicKey: null,
      errorCode: 'server_error',
      error: `Erro interno no servidor ao consultar a chave pública VAPID (HTTP ${apiRes.status}). Verifique os logs da API.`,
    };
  }

  return {
    publicKey: null,
    errorCode: 'missing_vapid_key',
    error:
      'Chave pública VAPID não configurada. Defina VITE_VAPID_PUBLIC_KEY no frontend ou VAPID_PUBLIC_KEY no servidor.',
  };
}

export async function resolveVapidPublicKey(overrideKey?: string): Promise<string | null> {
  const resolved = await resolveVapidPublicKeyDetailed(overrideKey);
  return resolved.publicKey;
}

function uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

async function getActiveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  try {
    let registration = await navigator.serviceWorker.getRegistration();
    if (!registration) {
      registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      });
    }
    const readyRegistration = await navigator.serviceWorker.ready;
    return readyRegistration || registration || null;
  } catch {
    return null;
  }
}

export async function getWebPushEnvironmentState(): Promise<WebPushEnvironmentState> {
  const isIos = isIosDevice();
  const isStandalone = isRunningAsInstalledPwa();
  const iosRequiresInstall = isIos && !isStandalone;
  const supported = isWebPushSupported();
  const permission = getNotificationPermissionStatus();

  if (!supported || iosRequiresInstall) {
    return {
      supported,
      permission,
      isIos,
      isStandalone,
      iosRequiresInstall,
      hasActiveSubscription: false,
      activeEndpoint: null,
    };
  }

  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const sub = registration?.pushManager ? await registration.pushManager.getSubscription() : null;
    return {
      supported,
      permission,
      isIos,
      isStandalone,
      iosRequiresInstall,
      hasActiveSubscription: Boolean(sub),
      activeEndpoint: sub?.endpoint || null,
    };
  } catch {
    return {
      supported,
      permission,
      isIos,
      isStandalone,
      iosRequiresInstall,
      hasActiveSubscription: false,
      activeEndpoint: null,
    };
  }
}

/**
 * Solicita permissao, registra/obtem o Service Worker, cria ou reutiliza
 * a PushSubscription com VAPID e persiste a inscricao no backend.
 */
export async function subscribeToWebPush(options?: {
  vapidPublicKey?: string;
}): Promise<WebPushSubscribeResult> {
  const isIos = isIosDevice();
  const isStandalone = isRunningAsInstalledPwa();

  if (isIos && !isStandalone) {
    return {
      ok: false,
      errorCode: 'ios_requires_install',
      error:
        'No iPhone/iPad, adicione o Pontual à Tela de Início (Compartilhar -> Adicionar à Tela de Início) e abra pelo app instalado para ativar notificações Push.',
    };
  }

  if (!isWebPushSupported()) {
    return {
      ok: false,
      errorCode: 'unsupported',
      error: 'Este navegador não suporta notificações Web Push (PushManager/Service Worker).',
    };
  }

  const permission = await requestWebPushPermission();
  if (permission === 'denied') {
    return {
      ok: false,
      errorCode: 'permission_denied',
      error:
        'Permissão de notificações bloqueada no navegador. Libere as notificações nas configurações do site para continuar.',
    };
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      errorCode: 'permission_dismissed',
      error: 'Permissão de notificações não concedida.',
    };
  }

  const registration = await getActiveServiceWorkerRegistration();
  if (!registration?.pushManager) {
    return {
      ok: false,
      errorCode: 'sw_unavailable',
      error: 'Service Worker não está ativo para registrar notificações Push.',
    };
  }

  const vapidResolution = await resolveVapidPublicKeyDetailed(options?.vapidPublicKey);
  if (!vapidResolution.publicKey) {
    return {
      ok: false,
      errorCode: vapidResolution.errorCode || 'missing_vapid_key',
      error:
        vapidResolution.error ||
        'Chave pública VAPID não configurada. Defina VITE_VAPID_PUBLIC_KEY no frontend ou VAPID_PUBLIC_KEY no servidor.',
    };
  }
  const vapidPublicKey = vapidResolution.publicKey;

  const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
  if (applicationServerKey.length === 0) {
    return {
      ok: false,
      errorCode: 'missing_vapid_key',
      error: 'Chave pública VAPID inválida.',
    };
  }

  let subscription: PushSubscription | null = null;
  let createdNewSubscription = false;
  try {
    subscription = await registration.pushManager.getSubscription();
    if (subscription?.options?.applicationServerKey) {
      const existingKeyBytes = new Uint8Array(subscription.options.applicationServerKey);
      if (!uint8ArraysEqual(existingKeyBytes, applicationServerKey)) {
        await subscription.unsubscribe().catch(() => false);
        subscription = null;
      }
    }

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey as BufferSource,
      });
      createdNewSubscription = true;
    }
  } catch (err: any) {
    return {
      ok: false,
      errorCode: 'sw_unavailable',
      error:
        String(err?.message || '').trim() ||
        'Não foi possível criar a assinatura Push neste navegador.',
    };
  }

  const subscriptionJson = subscription.toJSON();
  const apiRes = await callPushApi<{ ok?: boolean; error?: string }>('subscribe', 'POST', {
    subscription: subscriptionJson,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  });

  if (!apiRes.reached) {
    if (createdNewSubscription) {
      await subscription.unsubscribe().catch(() => false);
    }
    return {
      ok: false,
      errorCode: 'server_error',
      error: 'Não foi possível conectar ao servidor para salvar sua inscrição Web Push.',
    };
  }

  if (apiRes.status === 401) {
    if (createdNewSubscription) {
      await subscription.unsubscribe().catch(() => false);
    }
    return {
      ok: false,
      errorCode: 'auth_required',
      error: formatPushAuthError(apiRes.data?.error),
    };
  }

  if (!apiRes.data?.ok) {
    if (createdNewSubscription) {
      await subscription.unsubscribe().catch(() => false);
    }
    return {
      ok: false,
      errorCode: 'server_error',
      error: apiRes.data?.error || 'Falha ao salvar a inscrição Web Push no servidor.',
    };
  }

  return {
    ok: true,
    subscription: subscriptionJson,
  };
}

export async function unsubscribeFromWebPush(): Promise<{ ok: boolean; error?: string }> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { ok: false, error: 'Service Worker indisponível neste navegador.' };
  }

  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = registration?.pushManager
      ? await registration.pushManager.getSubscription()
      : null;

    if (!subscription) {
      return { ok: true };
    }

    const endpoint = subscription.endpoint;
    const apiRes = await callPushApi<{ ok?: boolean; error?: string }>('unsubscribe', 'POST', {
      endpoint,
    });

    await subscription.unsubscribe().catch(() => false);

    if (apiRes.reached && apiRes.data && !apiRes.data.ok) {
      return { ok: false, error: apiRes.data.error || 'Erro ao remover inscrição do servidor.' };
    }

    return { ok: true };
  } catch {
    return { ok: false, error: 'Não foi possível desativar o Web Push no dispositivo.' };
  }
}

export async function sendTestWebPush(options?: {
  title?: string;
  body?: string;
  url?: string;
  delaySeconds?: number;
}): Promise<WebPushTestResult> {
  let activeEndpoint: string | undefined;
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      const sub = registration?.pushManager ? await registration.pushManager.getSubscription() : null;
      if (sub?.endpoint) {
        activeEndpoint = sub.endpoint;
      }
    }
  } catch {}

  const apiRes = await callPushApi<WebPushTestResult>('test', 'POST', {
    ...(activeEndpoint ? { endpoint: activeEndpoint } : {}),
    ...(options?.title ? { title: options.title } : {}),
    ...(options?.body ? { body: options.body } : {}),
    ...(options?.url ? { url: options.url } : {}),
    ...(typeof options?.delaySeconds === 'number' ? { delaySeconds: options.delaySeconds } : {}),
  });

  if (!apiRes.reached) {
    if (typeof options?.delaySeconds === 'number' && options.delaySeconds > 0) {
      return {
        ok: false,
        error:
          'A conexão foi pausada quando o app foi minimizado durante a contagem de 5s — se a notificação apareceu na barra do celular, o disparo funcionou normalmente!',
      };
    }
    return {
      ok: false,
      error: 'Servidor de API Push indisponível. Inicie o backend/Vercel para disparar Web Push real.',
    };
  }

  if (apiRes.status === 401) {
    return {
      ...apiRes.data,
      ok: false,
      error: formatPushAuthError(apiRes.data?.error),
    };
  }

  if (!apiRes.data?.ok) {
    return {
      ...apiRes.data,
      ok: false,
      error: apiRes.data?.error || 'Não foi possível enviar a notificação de teste.',
    };
  }

  return {
    ...apiRes.data,
    ok: true,
  };
}

export async function subscribeWebPushIfAvailable(
  vapidPublicKey?: string
): Promise<PushSubscriptionJSON | null> {
  if (!isWebPushSupported() || getNotificationPermissionStatus() !== 'granted') {
    return null;
  }

  const res = await subscribeToWebPush({ vapidPublicKey });
  return res.ok ? res.subscription || null : null;
}

/**
 * Re-vincula silenciosamente uma assinatura Push já existente neste navegador
 * à conta atualmente autenticada, sem criar assinatura se o usuário não ativou.
 */
export async function syncExistingWebPushSubscription(): Promise<boolean> {
  try {
    if (!isWebPushSupported() || getNotificationPermissionStatus() !== 'granted') {
      return false;
    }

    const registration = await navigator.serviceWorker.getRegistration();
    const existing = registration?.pushManager
      ? await registration.pushManager.getSubscription()
      : null;

    if (!existing) {
      return false;
    }

    const subscriptionJson = existing.toJSON();
    const endpoint =
      typeof subscriptionJson.endpoint === 'string' ? subscriptionJson.endpoint.trim() : '';
    const p256dh =
      typeof subscriptionJson.keys?.p256dh === 'string' ? subscriptionJson.keys.p256dh.trim() : '';
    const auth =
      typeof subscriptionJson.keys?.auth === 'string' ? subscriptionJson.keys.auth.trim() : '';

    if (!endpoint || !p256dh || !auth) {
      return false;
    }

    const res = await callPushApi<{ ok?: boolean; error?: string }>('subscribe', 'POST', {
      endpoint,
      keys: { p256dh, auth },
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    });

    return Boolean(res.reached && res.data?.ok);
  } catch {
    return false;
  }
}

/**
 * Envia uma notificacao Web Push real para um ou mais colaboradores via API (/api/push/send).
 * Nao lanca excecoes para nao interromper fluxos de escala ou aprovacoes.
 */
export async function dispatchWebPushNotification(params: {
  targetEmployeeId?: string;
  targetEmployeeIds?: string[];
  broadcastCompany?: boolean;
  excludeSelf?: boolean;
  title: string;
  body: string;
  url?: string;
  tag?: string;
  requireInteraction?: boolean;
}): Promise<boolean> {
  try {
    const ids = Array.from(
      new Set(
        [
          ...(params.targetEmployeeId ? [params.targetEmployeeId] : []),
          ...(Array.isArray(params.targetEmployeeIds) ? params.targetEmployeeIds : []),
        ]
          .map((id) => String(id || '').trim())
          .filter(Boolean)
      )
    );
    const title = String(params.title || '').trim();
    const body = String(params.body || '').trim();
    if ((ids.length === 0 && !params.broadcastCompany) || (!title && !body)) {
      return false;
    }

    const res = await callPushApi<{
      ok?: boolean;
      sent?: number;
      attempted?: number;
      failed?: number;
      error?: string;
      reason?: string;
    }>('send', 'POST', {
      ...(ids.length === 1 ? { targetEmployeeId: ids[0] } : {}),
      ...(ids.length > 0 ? { targetEmployeeIds: ids } : {}),
      ...(params.broadcastCompany && ids.length === 0 ? { broadcastCompany: true } : {}),
      ...(params.excludeSelf ? { excludeSelf: true } : {}),
      title,
      body,
      url: sanitizeNotificationTargetUrl(params.url),
      ...(params.tag ? { tag: params.tag } : {}),
      ...(params.requireInteraction ? { requireInteraction: true } : {}),
    });

    if (!res.reached) {
      console.warn('[Pontual WebPush] Servidor /api/push/send indisponível.', {
        status: res.status,
      });
      return false;
    }

    if (!res.data?.ok) {
      console.warn('[Pontual WebPush] Falha ao enviar notificação:', {
        status: res.status,
        error: res.data?.error || res.data?.reason,
      });
      return false;
    }

    if (res.data?.attempted === 0) {
      console.warn('[Pontual WebPush] Destinatário sem inscrição Web Push ativa neste momento.', {
        reason: res.data?.reason,
      });
    }

    return true;
  } catch {
    return false;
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
  const isAndroid =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');
  const notificationIcon = isAndroid ? '/icons/push-icon-transparent.png' : '/icons/pwa-192x192.png';

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration && typeof registration.showNotification === 'function') {
        await registration.showNotification(title, {
          body,
          icon: notificationIcon,
          badge: '/icons/push-badge-bell-96.png',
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
            icon: notificationIcon,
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
        icon: notificationIcon,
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
