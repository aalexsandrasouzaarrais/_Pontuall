import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  sanitizeNotificationTargetUrl,
  showPwaNotificationOrFallback,
  urlBase64ToUint8Array,
} from '@/shared/services/webPushService';

describe('Web Push PWA Service', () => {
  const originalNotification = globalThis.Notification;

  afterEach(() => {
    if (originalNotification === undefined) {
      delete (globalThis as any).Notification;
    } else {
      (globalThis as any).Notification = originalNotification;
    }
    vi.restoreAllMocks();
  });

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
    (globalThis as any).Notification = {
      permission: 'denied',
    };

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
    delete (globalThis as any).Notification;

    const mode = await showPwaNotificationOrFallback({
      title: 'Alerta',
      body: 'Teste sem suporte Notification',
      onFallback,
    });

    expect(mode).toBe('fallback_in_app');
    expect(onFallback).toHaveBeenCalledTimes(1);
  });
});
