export interface NormalizedPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
}

const BASE64URL_KEY_RE = /^[A-Za-z0-9_-]+=*$/;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').trim().toLowerCase();
  if (!host) return true;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::'
  ) {
    return true;
  }

  // IPv6 local/link-local/ULA
  if (
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:') ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:192.168.')
  ) {
    return true;
  }

  // IPv4 privado / loopback / link-local
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }

  return false;
}

export function validatePushEndpoint(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (isPrivateOrLocalHostname(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function validatePushSubscriptionPayload(
  raw: unknown
): { ok: true; subscription: NormalizedPushSubscription } | { ok: false; error: string } {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!obj) {
    return { ok: false, error: 'Payload de inscrição Web Push inválido.' };
  }

  const candidate =
    obj.subscription && typeof obj.subscription === 'object'
      ? (obj.subscription as Record<string, unknown>)
      : obj;

  const endpoint = validatePushEndpoint(candidate.endpoint);
  if (!endpoint) {
    return { ok: false, error: 'Endpoint Web Push inválido ou inseguro (exige HTTPS público).' };
  }

  const keys =
    candidate.keys && typeof candidate.keys === 'object'
      ? (candidate.keys as Record<string, unknown>)
      : null;
  if (!keys) {
    return { ok: false, error: 'Chaves criptográficas da inscrição (p256dh/auth) ausentes.' };
  }

  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys.auth === 'string' ? keys.auth.trim() : '';

  if (p256dh.length < 40 || p256dh.length > 200 || !BASE64URL_KEY_RE.test(p256dh)) {
    return { ok: false, error: 'Chave pública p256dh da inscrição Web Push inválida.' };
  }

  if (auth.length < 12 || auth.length > 100 || !BASE64URL_KEY_RE.test(auth)) {
    return { ok: false, error: 'Segredo auth da inscrição Web Push inválido.' };
  }

  const rawUa =
    typeof obj.userAgent === 'string'
      ? obj.userAgent
      : typeof candidate.userAgent === 'string'
      ? candidate.userAgent
      : '';
  const cleanUa = rawUa.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 255) || null;

  return {
    ok: true,
    subscription: {
      endpoint,
      p256dh,
      auth,
      userAgent: cleanUa,
    },
  };
}

export function isExpiredPushError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = Number((err as any).statusCode ?? (err as any).status);
  return status === 404 || status === 410;
}

export function sanitizeRelativePushPath(raw?: string | null, fallback = '/'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return fallback;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  return trimmed;
}

export function isValidVapidSubject(subject?: string | null): boolean {
  if (typeof subject !== 'string') return false;
  const trimmed = subject.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('mailto:')) {
    return trimmed.length > 7 && trimmed.includes('@');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
