import * as webpush from 'web-push';
import { supabaseAdmin } from '../../../shared/supabase.js';
import { isUuid } from '../../../shared/authSecurity.js';
import {
  isExpiredPushError,
  isValidVapidSubject,
  NormalizedPushSubscription,
  sanitizeRelativePushPath,
} from '../domain/pushValidation.js';

export interface WebPushPayloadInput {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  url?: string;
  tag?: string;
  requireInteraction?: boolean;
  data?: Record<string, unknown>;
}

export interface WebPushDeliveryStats {
  ok: boolean;
  configured: boolean;
  attempted: number;
  sent: number;
  failed: number;
  removedExpired: number;
  reason?: string;
}

const DEFAULT_VAPID_SUBJECT = 'mailto:suporte@pontuall.com.br';
let configuredSignature: string | null = null;

function isMissingPushTableError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

function readVapidCredentials(): {
  publicKey: string;
  privateKey: string;
  subject: string;
} {
  const publicKey = (
    process.env.VAPID_PUBLIC_KEY ||
    process.env.VITE_VAPID_PUBLIC_KEY ||
    process.env.VITE_WEB_PUSH_PUBLIC_KEY ||
    ''
  ).trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const rawSubject = (process.env.VAPID_SUBJECT || DEFAULT_VAPID_SUBJECT).trim();
  const subject = rawSubject || DEFAULT_VAPID_SUBJECT;

  return { publicKey, privateKey, subject };
}

function ensureVapidConfigured(): {
  configured: boolean;
  publicKey: string | null;
  reason?: string;
} {
  const { publicKey, privateKey, subject } = readVapidCredentials();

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
    } catch (err: any) {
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

export function getVapidPublicConfig(): {
  configured: boolean;
  publicKey: string | null;
  reason?: string;
} {
  return ensureVapidConfigured();
}

export async function savePushSubscription(params: {
  employeeId: string;
  companyId: string | null;
  subscription: NormalizedPushSubscription;
}): Promise<{ ok: boolean; error?: string; status?: number }> {
  if (!isUuid(params.employeeId)) {
    return { ok: false, status: 400, error: 'Identificador do colaborador inválido.' };
  }

  const nowIso = new Date().toISOString();
  const { error } = await supabaseAdmin.from('TAB_Push_Subscription').upsert(
    {
      Idf_Empresa: params.companyId && isUuid(params.companyId) ? params.companyId : null,
      Idf_Colaborador: params.employeeId,
      Des_Endpoint: params.subscription.endpoint,
      Cod_P256dh: params.subscription.p256dh,
      Cod_Auth: params.subscription.auth,
      Des_User_Agent: params.subscription.userAgent,
      Dta_Atualizacao: nowIso,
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

export async function removePushSubscription(params: {
  employeeId: string;
  endpoint: string;
}): Promise<{ ok: boolean; error?: string; status?: number }> {
  if (!isUuid(params.employeeId)) {
    return { ok: false, status: 400, error: 'Identificador do colaborador inválido.' };
  }

  const { error } = await supabaseAdmin
    .from('TAB_Push_Subscription')
    .delete()
    .eq('Des_Endpoint', params.endpoint)
    .eq('Idf_Colaborador', params.employeeId);

  if (error && !isMissingPushTableError(error)) {
    return {
      ok: false,
      status: 500,
      error: 'Falha ao remover inscrição Web Push.',
    };
  }

  return { ok: true };
}

export async function sendWebPushToEmployees(params: {
  employeeIds: string[];
  companyId?: string | null;
  endpoint?: string | null;
  payload: WebPushPayloadInput;
}): Promise<WebPushDeliveryStats> {
  const vapid = ensureVapidConfigured();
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

  const uniqueIds = Array.from(new Set(params.employeeIds.filter((id) => isUuid(id))));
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

  if (params.companyId && isUuid(params.companyId)) {
    query = query.eq('Idf_Empresa', params.companyId);
  }
  if (params.endpoint) {
    query = query.eq('Des_Endpoint', params.endpoint);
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

  const safeUrl = sanitizeRelativePushPath(params.payload.url, '/');
  const normalizedPayload = JSON.stringify({
    title: String(params.payload.title || 'Pontual — Atualização').slice(0, 140),
    body: String(params.payload.body || 'Você possui uma nova notificação.').slice(0, 400),
    icon: sanitizeRelativePushPath(params.payload.icon, '/icons/pwa-192x192.png'),
    badge: sanitizeRelativePushPath(params.payload.badge, '/icons/push-badge-bell-96.png'),
    url: safeUrl,
    tag: String(params.payload.tag || 'pontual-push').slice(0, 80),
    requireInteraction: Boolean(params.payload.requireInteraction),
    data: {
      ...(params.payload.data || {}),
      url: safeUrl,
    },
  });

  const expiredEndpoints: string[] = [];
  let sent = 0;
  let failed = 0;

  await Promise.allSettled(
    subscriptions.map(async (row: any) => {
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
      } catch (err: any) {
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
