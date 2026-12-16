import { describe, it, expect, vi, afterEach } from 'vitest';
import { safeStorage } from '@/shared/utils/safeStorage';
import {
  dispatchWebPushNotification,
  sanitizeNotificationTargetUrl,
  sendTestWebPush,
  showPwaNotificationOrFallback,
  subscribeToWebPush,
  syncExistingWebPushSubscription,
  unsubscribeFromWebPush,
  urlBase64ToUint8Array,
} from '@/shared/services/webPushService';

function makeFakeJwtWithExp(expSec: number): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
    sub: '11111111-1111-4111-8111-111111111111',
    exp: expSec,
  })}.sig`;
}

describe('Web Push PWA Service', () => {
  afterEach(() => {
    safeStorage.clearSession();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stubPushEnvironment() {
    const registrationMock = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue(null),
        subscribe: vi.fn(),
      },
    };
    vi.stubGlobal('window', { PushManager: function PushManager() {} });
    vi.stubGlobal('navigator', {
      userAgent: 'VitestBrowser/1.0',
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue(registrationMock),
        ready: Promise.resolve(registrationMock),
      },
    });
    vi.stubGlobal('Notification', {
      permission: 'granted',
      requestPermission: vi.fn().mockResolvedValue('granted'),
    });
  }

  it('sanitiza URL de destino das notificações bloqueando origens externas e esquemas perigosos', () => {
    expect(sanitizeNotificationTargetUrl('/treinamentos?tab=analytics')).toBe(
      '/treinamentos?tab=analytics'
    );
    expect(sanitizeNotificationTargetUrl('https://evil.example.com/phishing')).toBe('/');
    expect(sanitizeNotificationTargetUrl('//evil.example.com')).toBe('/');
    expect(sanitizeNotificationTargetUrl('javascript:alert(1)')).toBe('/');
    expect(sanitizeNotificationTargetUrl('')).toBe('/');
    expect(sanitizeNotificationTargetUrl(null)).toBe('/');
  });

  it('converte chave VAPID base64url em Uint8Array', () => {
    const bytes = urlBase64ToUint8Array('SGVsbG8');
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([72, 101, 108, 108, 111]);
    expect(urlBase64ToUint8Array('').length).toBe(0);
  });

  it('aciona fallback automático para TAB_Notificacao quando permissão não foi concedida', async () => {
    const onFallback = vi.fn();
    vi.stubGlobal('window', {});
    vi.stubGlobal('Notification', {
      permission: 'denied',
    });

    const mode = await showPwaNotificationOrFallback({
      title: 'Nova inscrição',
      body: 'Confirme sua ciência.',
      onFallback,
    });

    expect(mode).toBe('fallback_in_app');
    expect(onFallback).toHaveBeenCalledTimes(1);
  });

  it('aciona fallback quando Notification API não está disponível no ambiente', async () => {
    const onFallback = vi.fn();
    vi.stubGlobal('Notification', undefined);

    const mode = await showPwaNotificationOrFallback({
      title: 'Alerta',
      body: 'Teste sem suporte Notification',
      onFallback,
    });

    expect(mode).toBe('fallback_in_app');
    expect(onFallback).toHaveBeenCalledTimes(1);
  });

  it('retorna ios_requires_install no Safari iOS fora do modo standalone', async () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: false }),
    });
    vi.stubGlobal('document', { referrer: '' });
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1',
      standalone: false,
    });

    const res = await subscribeToWebPush({ vapidPublicKey: 'SGVsbG8' });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('ios_requires_install');
  });

  it('retorna unsupported quando PushManager ou Notification não existem no navegador', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0)' });
    vi.stubGlobal('Notification', undefined);

    const res = await subscribeToWebPush({ vapidPublicKey: 'SGVsbG8' });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('unsupported');
  });

  it('retorna permission_denied quando usuário ou navegador bloqueou notificações', async () => {
    vi.stubGlobal('window', { PushManager: function PushManager() {} });
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0)',
      serviceWorker: {},
    });
    vi.stubGlobal('Notification', {
      permission: 'denied',
      requestPermission: vi.fn().mockResolvedValue('denied'),
    });

    const res = await subscribeToWebPush({ vapidPublicKey: 'SGVsbG8' });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('permission_denied');
  });

  it('assina com PushManager usando userVisibleOnly e Uint8Array e salva no backend', async () => {
    const sampleSubJson = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/sample-token-123',
      keys: {
        p256dh: 'B'.repeat(80),
        auth: 'A'.repeat(22),
      },
    };
    const subscribeMock = vi.fn().mockResolvedValue({
      endpoint: sampleSubJson.endpoint,
      toJSON: () => sampleSubJson,
    });
    const registrationMock = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue(null),
        subscribe: subscribeMock,
      },
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, subscribed: true }),
    });

    vi.stubGlobal('window', { PushManager: function PushManager() {} });
    vi.stubGlobal('navigator', {
      userAgent: 'VitestBrowser/1.0',
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue(registrationMock),
        ready: Promise.resolve(registrationMock),
      },
    });
    vi.stubGlobal('Notification', {
      permission: 'default',
      requestPermission: vi.fn().mockResolvedValue('granted'),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await subscribeToWebPush({ vapidPublicKey: 'SGVsbG8' });

    expect(res.ok).toBe(true);
    expect(res.subscription).toEqual(sampleSubJson);
    expect(subscribeMock).toHaveBeenCalledTimes(1);
    const subscribeArg = subscribeMock.mock.calls[0][0];
    expect(subscribeArg.userVisibleOnly).toBe(true);
    expect(subscribeArg.applicationServerKey).toBeInstanceOf(Uint8Array);
    expect(Array.from(subscribeArg.applicationServerKey)).toEqual([72, 101, 108, 108, 111]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/push/subscribe');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      subscription: sampleSubJson,
      userAgent: 'VitestBrowser/1.0',
    });
  });

  it('remove inscrição do backend e cancela assinatura no navegador em unsubscribeFromWebPush', async () => {
    const unsubscribeMock = vi.fn().mockResolvedValue(true);
    const registrationMock = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://fcm.googleapis.com/fcm/send/sample-token-123',
          unsubscribe: unsubscribeMock,
        }),
      },
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, unsubscribed: true }),
    });

    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue(registrationMock),
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await unsubscribeFromWebPush();
    expect(res.ok).toBe(true);
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/push/unsubscribe');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      endpoint: 'https://fcm.googleapis.com/fcm/send/sample-token-123',
    });
  });

  it('retorna server_error com HTTP 500 quando /api/push/public-key falha no servidor', async () => {
    vi.stubEnv('VITE_VAPID_PUBLIC_KEY', '');
    vi.stubEnv('VITE_WEB_PUSH_PUBLIC_KEY', '');
    stubPushEnvironment();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => null,
      })
    );

    const res = await subscribeToWebPush();
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('server_error');
    expect(res.error).toContain('HTTP 500');
  });

  it('exibe o motivo detalhado retornado por /api/push/public-key quando a chave não é retornada', async () => {
    const serverReason = 'VAPID_SUBJECT inválido (utilize mailto:email@dominio ou URL https://).';
    vi.stubEnv('VITE_VAPID_PUBLIC_KEY', '');
    vi.stubEnv('VITE_WEB_PUSH_PUBLIC_KEY', '');
    stubPushEnvironment();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          configured: false,
          publicKey: null,
          reason: serverReason,
        }),
      })
    );

    const res = await subscribeToWebPush();
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('missing_vapid_key');
    expect(res.error).toBe(serverReason);
  });

  it('desfaz assinatura recém-criada no navegador quando POST /api/push/subscribe retorna 401', async () => {
    const sampleSubJson = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/sample-token-401',
      keys: {
        p256dh: 'B'.repeat(80),
        auth: 'A'.repeat(22),
      },
    };
    const unsubscribeMock = vi.fn().mockResolvedValue(true);
    const subscribeMock = vi.fn().mockResolvedValue({
      endpoint: sampleSubJson.endpoint,
      unsubscribe: unsubscribeMock,
      toJSON: () => sampleSubJson,
    });
    const registrationMock = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue(null),
        subscribe: subscribeMock,
      },
    };

    vi.stubGlobal('window', { PushManager: function PushManager() {} });
    vi.stubGlobal('navigator', {
      userAgent: 'VitestBrowser/1.0',
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue(registrationMock),
        ready: Promise.resolve(registrationMock),
      },
    });
    vi.stubGlobal('Notification', {
      permission: 'granted',
      requestPermission: vi.fn().mockResolvedValue('granted'),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ ok: false, error: 'Sessão inválida ou expirada.' }),
      })
    );

    const res = await subscribeToWebPush({ vapidPublicKey: 'SGVsbG8' });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('auth_required');
    expect(res.error).toContain('Saia da conta e entre novamente');
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });

  it('ignora token JWT local expirado ao enviar POST /api/push/subscribe', async () => {
    const sampleSubJson = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/sample-token-cookie',
      keys: {
        p256dh: 'B'.repeat(80),
        auth: 'A'.repeat(22),
      },
    };
    safeStorage.setItem(
      'pontual_auth_token',
      makeFakeJwtWithExp(Math.floor(Date.now() / 1000) - 3600)
    );

    const registrationMock = {
      pushManager: {
        getSubscription: vi.fn().mockResolvedValue(null),
        subscribe: vi.fn().mockResolvedValue({
          endpoint: sampleSubJson.endpoint,
          unsubscribe: vi.fn().mockResolvedValue(true),
          toJSON: () => sampleSubJson,
        }),
      },
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, subscribed: true }),
    });

    vi.stubGlobal('window', { PushManager: function PushManager() {} });
    vi.stubGlobal('navigator', {
      userAgent: 'VitestBrowser/1.0',
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue(registrationMock),
        ready: Promise.resolve(registrationMock),
      },
    });
    vi.stubGlobal('Notification', {
      permission: 'granted',
      requestPermission: vi.fn().mockResolvedValue('granted'),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await subscribeToWebPush({ vapidPublicKey: 'SGVsbG8' });
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  it('envia POST /api/push/send via dispatchWebPushNotification com destino e payload sanitizado', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, sent: 1 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const ok = await dispatchWebPushNotification({
      targetEmployeeId: '11111111-1111-4111-8111-111111111111',
      title: 'Nova Escala Publicada',
      body: 'Você foi escalado(a) para amanhã das 08:00 às 17:00.',
      url: '/',
      tag: 'pontual-shift-1',
    });

    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/push/send');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    expect(fetchMock.mock.calls[0][1].keepalive).toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      targetEmployeeId: '11111111-1111-4111-8111-111111111111',
      targetEmployeeIds: ['11111111-1111-4111-8111-111111111111'],
      title: 'Nova Escala Publicada',
      body: 'Você foi escalado(a) para amanhã das 08:00 às 17:00.',
      url: '/',
      tag: 'pontual-shift-1',
    });
  });

  it('retorna mensagem informativa em sendTestWebPush({ delaySeconds: 5 }) quando o navegador pausa a conexão ao minimizar', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network suspended')));

    const res = await sendTestWebPush({ delaySeconds: 5 });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('minimizado durante a contagem de 5s');
  });

  it('envia POST /api/push/send com broadcastCompany e excludeSelf em grupos abertos do chat', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, sent: 3 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const ok = await dispatchWebPushNotification({
      broadcastCompany: true,
      excludeSelf: true,
      title: 'Ana Silva em #plantao',
      body: 'Alguém disponível hoje?',
      url: '/?open=chat',
      tag: 'pontual-chat-grupo-123',
    });

    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/push/send');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      broadcastCompany: true,
      excludeSelf: true,
      title: 'Ana Silva em #plantao',
      body: 'Alguém disponível hoje?',
      url: '/?open=chat',
      tag: 'pontual-chat-grupo-123',
    });
  });

  it('sincroniza apenas assinatura Push já existente no navegador sem criar nova inscrição no opt-out', async () => {
    const subscribeSpy = vi.fn();
    const fetchNoneMock = vi.fn();
    vi.stubGlobal('window', { PushManager: function PushManager() {} });
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: vi.fn() });
    vi.stubGlobal('navigator', {
      userAgent: 'VitestBrowser/1.0',
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(null),
            subscribe: subscribeSpy,
          },
        }),
      },
    });
    vi.stubGlobal('fetch', fetchNoneMock);

    const noSubOk = await syncExistingWebPushSubscription();
    expect(noSubOk).toBe(false);
    expect(subscribeSpy).not.toHaveBeenCalled();
    expect(fetchNoneMock).not.toHaveBeenCalled();

    const sampleSubJson = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/existing-sub-1',
      keys: {
        p256dh: 'B'.repeat(80),
        auth: 'A'.repeat(22),
      },
    };
    const fetchSyncMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, subscribed: true }),
    });
    vi.stubGlobal('navigator', {
      userAgent: 'VitestBrowser/1.0',
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue({
              endpoint: sampleSubJson.endpoint,
              toJSON: () => sampleSubJson,
            }),
            subscribe: subscribeSpy,
          },
        }),
      },
    });
    vi.stubGlobal('fetch', fetchSyncMock);

    const syncedOk = await syncExistingWebPushSubscription();
    expect(syncedOk).toBe(true);
    expect(subscribeSpy).not.toHaveBeenCalled();
    expect(fetchSyncMock).toHaveBeenCalledTimes(1);
    expect(fetchSyncMock.mock.calls[0][0]).toBe('/api/push/subscribe');
    expect(JSON.parse(fetchSyncMock.mock.calls[0][1].body)).toEqual({
      endpoint: sampleSubJson.endpoint,
      keys: sampleSubJson.keys,
      userAgent: 'VitestBrowser/1.0',
    });
  });

  it('registra console.warn sem lançar erro quando POST /api/push/send retorna 401', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ ok: false, error: 'Sessão inválida ou expirada.' }),
      })
    );

    const ok = await dispatchWebPushNotification({
      targetEmployeeId: '11111111-1111-4111-8111-111111111111',
      title: 'Nova Escala Publicada',
      body: 'Você foi escalado(a).',
    });

    expect(ok).toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(
      '[Pontual WebPush] Falha ao enviar notificação:',
      expect.objectContaining({ status: 401 })
    );
  });
});
