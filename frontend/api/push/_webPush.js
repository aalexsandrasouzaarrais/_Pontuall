import * as webpushModule from 'web-push';
import { getSupabaseAdmin, isUuid } from '../auth/_security.js';

const webpush =
  typeof webpushModule.setVapidDetails === 'function'
    ? webpushModule
    : webpushModule.default;

const BASE64URL_KEY_RE = /^[A-Za-z0-9_-]+=*$/;
const DEFAULT_VAPID_SUBJECT = 'mailto:suporte@pontuall.com.br';
let configuredSignature = null;

function isPrivateIpv4Octets(a, b) {
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function isPrivateOrLocalHostname(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').trim().toLowerCase();
  if (!host) return true;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '0.0.0.0'
  ) {
    return true;
  }

  // IPv6 loopback / ULA (fc00::/7) / link-local (fe80::/10) / IPv4-mapped privado (decimal e hex normalizado pela URL API)
  if (host.includes(':')) {
    if (
      host === '::1' ||
      host === '::' ||
      /^f[cd][0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host)
    ) {
      return true;
    }

    const mappedDotted = /^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i.exec(host);
    if (mappedDotted && isPrivateIpv4Octets(Number(mappedDotted[1]), Number(mappedDotted[2]))) {
      return true;
    }

    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(host);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      if (isPrivateIpv4Octets((hi >> 8) & 0xff, hi & 0xff)) {
        return true;
      }
    }
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    return isPrivateIpv4Octets(Number(ipv4Match[1]), Number(ipv4Match[2]));
  }

  return false;
}

export function validatePushEndpoint(raw) {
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

export function validatePushSubscriptionPayload(raw) {
  const obj = raw && typeof raw === 'object' ? raw : null;
  if (!obj) {
    return { ok: false, error: 'Payload de inscrição Web Push inválido.' };
  }

  const candidate =
    obj.subscription && typeof obj.subscription === 'object' ? obj.subscription : obj;

  const endpoint = validatePushEndpoint(candidate.endpoint);
  if (!endpoint) {
    return { ok: false, error: 'Endpoint Web Push inválido ou inseguro (exige HTTPS público).' };
  }

  const keys = candidate.keys && typeof candidate.keys === 'object' ? candidate.keys : null;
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

export function sanitizeRelativePushPath(raw, fallback = '/') {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return fallback;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  return trimmed;
}

export function isExpiredPushError(err) {
  if (!err || typeof err !== 'object') return false;
  const status = Number(err.statusCode ?? err.status);
  return status === 404 || status === 410;
}

function isValidVapidSubject(subject) {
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

function isMissingPushTableError(error) {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

export function getVapidPublicConfig() {
  const publicKey = (
    process.env.VAPID_PUBLIC_KEY ||
    process.env.VITE_VAPID_PUBLIC_KEY ||
    process.env.VITE_WEB_PUSH_PUBLIC_KEY ||
    ''
  ).trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || DEFAULT_VAPID_SUBJECT).trim() || DEFAULT_VAPID_SUBJECT;

  if (!publicKey) {
    return {
      configured: false,
      publicKey: null,
      reason: 'VAPID_PUBLIC_KEY não configurada no servidor.',
    };
  }
  if (!privateKey) {
    return {
      configured: false,
      publicKey,
      reason: 'VAPID_PRIVATE_KEY não configurada no servidor.',
    };
  }
  if (!isValidVapidSubject(subject)) {
    return {
      configured: false,
      publicKey: null,
      reason: 'VAPID_SUBJECT inválido (utilize mailto:email@dominio ou URL https://).',
    };
  }

  const signature = `${subject}|${publicKey}|${privateKey}`;
  if (configuredSignature !== signature) {
    try {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      configuredSignature = signature;
    } catch (err) {
      configuredSignature = null;
      return {
        configured: false,
        publicKey: null,
        reason: `Chaves VAPID inválidas: ${String(err?.message || 'formato inválido').slice(0, 120)}`,
      };
    }
  }

  return { configured: true, publicKey };
}

export async function savePushSubscription({ employeeId, companyId, subscription }) {
  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return { ok: false, status: 503, error: 'Serviço indisponível no servidor.' };
  }
  if (!isUuid(employeeId)) {
    return { ok: false, status: 400, error: 'Identificador do colaborador inválido.' };
  }

  const { error } = await supabaseAdmin.from('TAB_Push_Subscription').upsert(
    {
      Idf_Empresa: companyId && isUuid(companyId) ? companyId : null,
      Idf_Colaborador: employeeId,
      Des_Endpoint: subscription.endpoint,
      Cod_P256dh: subscription.p256dh,
      Cod_Auth: subscription.auth,
      Des_User_Agent: subscription.userAgent,
      Dta_Atualizacao: new Date().toISOString(),
    },
    { onConflict: 'Des_Endpoint' }
  );

  if (error) {
    if (isMissingPushTableError(error)) {
      return {
        ok: false,
        status: 503,
        error:
          'Tabela TAB_Push_Subscription não encontrada. Execute backend/scripts/15_web_push_subscriptions.sql no Supabase.',
      };
    }
    return {
      ok: false,
      status: 500,
      error: 'Falha ao salvar inscrição Web Push no banco de dados.',
    };
  }

  return { ok: true };
}

export async function removePushSubscription({ employeeId, endpoint }) {
  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return { ok: false, status: 503, error: 'Serviço indisponível no servidor.' };
  }
  if (!isUuid(employeeId)) {
    return { ok: false, status: 400, error: 'Identificador do colaborador inválido.' };
  }

  const { error } = await supabaseAdmin
    .from('TAB_Push_Subscription')
    .delete()
    .eq('Des_Endpoint', endpoint)
    .eq('Idf_Colaborador', employeeId);

  if (error && !isMissingPushTableError(error)) {
    return { ok: false, status: 500, error: 'Falha ao remover inscrição Web Push.' };
  }

  return { ok: true };
}

export async function sendWebPushToEmployees({
  supabaseAdmin: providedAdmin,
  employeeIds,
  companyId = null,
  endpoint = null,
  payload,
}) {
  const vapid = getVapidPublicConfig();
  if (!vapid.configured) {
    return {
      ok: false,
      configured: false,
      attempted: 0,
      sent: 0,
      failed: 0,
      removedExpired: 0,
      reason: vapid.reason,
    };
  }

  const supabaseAdmin = providedAdmin || getSupabaseAdmin();
  if (!supabaseAdmin) {
    return {
      ok: false,
      configured: true,
      attempted: 0,
      sent: 0,
      failed: 0,
      removedExpired: 0,
      reason: 'Serviço indisponível no servidor.',
    };
  }

  const uniqueIds = Array.from(new Set((employeeIds || []).filter((id) => isUuid(id))));
  if (uniqueIds.length === 0) {
    return {
      ok: true,
      configured: true,
      attempted: 0,
      sent: 0,
      failed: 0,
      removedExpired: 0,
    };
  }

  let query = supabaseAdmin
    .from('TAB_Push_Subscription')
    .select('Idf_Colaborador, Des_Endpoint, Cod_P256dh, Cod_Auth')
    .in('Idf_Colaborador', uniqueIds);

  if (companyId && isUuid(companyId)) {
    query = query.eq('Idf_Empresa', companyId);
  }
  if (endpoint) {
    query = query.eq('Des_Endpoint', endpoint);
  }

  const { data: rows, error } = await query;
  if (error) {
    return {
      ok: false,
      configured: true,
      attempted: 0,
      sent: 0,
      failed: 0,
      removedExpired: 0,
      reason: isMissingPushTableError(error)
        ? 'Tabela TAB_Push_Subscription não encontrada. Execute backend/scripts/15_web_push_subscriptions.sql no Supabase.'
        : 'Erro ao consultar inscrições Web Push no banco.',
    };
  }

  const subscriptions = rows || [];
  if (subscriptions.length === 0) {
    return {
      ok: true,
      configured: true,
      attempted: 0,
      sent: 0,
      failed: 0,
      removedExpired: 0,
    };
  }

  const safeUrl = sanitizeRelativePushPath(payload?.url, '/');
  const normalizedPayload = JSON.stringify({
    title: String(payload?.title || 'Pontual — Atualização').slice(0, 140),
    body: String(payload?.body || 'Você possui uma nova notificação.').slice(0, 400),
    icon: sanitizeRelativePushPath(payload?.icon, '/icons/pwa-192x192.png'),
    badge: sanitizeRelativePushPath(payload?.badge, '/icons/push-badge-bell-96.png'),
    url: safeUrl,
    tag: String(payload?.tag || 'pontual-push').slice(0, 80),
    requireInteraction: Boolean(payload?.requireInteraction),
    data: {
      ...(payload?.data && typeof payload.data === 'object' ? payload.data : {}),
      url: safeUrl,
    },
  });

  const expiredEndpoints = [];
  let sent = 0;
  let failed = 0;

  await Promise.allSettled(
    subscriptions.map(async (row) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: row.Des_Endpoint,
            keys: {
              p256dh: row.Cod_P256dh,
              auth: row.Cod_Auth,
            },
          },
          normalizedPayload,
          { TTL: 86400 }
        );
        sent += 1;
      } catch (err) {
        failed += 1;
        if (isExpiredPushError(err) && row.Des_Endpoint) {
          expiredEndpoints.push(String(row.Des_Endpoint));
        }
      }
    })
  );

  let removedExpired = 0;
  if (expiredEndpoints.length > 0) {
    const uniqueExpired = Array.from(new Set(expiredEndpoints));
    const { error: delErr } = await supabaseAdmin
      .from('TAB_Push_Subscription')
      .delete()
      .in('Des_Endpoint', uniqueExpired);
    if (!delErr) {
      removedExpired = uniqueExpired.length;
    }
  }

  return {
    ok: sent > 0,
    configured: true,
    attempted: subscriptions.length,
    sent,
    failed,
    removedExpired,
  };
}
