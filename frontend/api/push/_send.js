import {
  applyCorsHeaders,
  authenticateRequest,
  checkRateLimit,
  getSupabaseAdmin,
  isUuid,
  safeParseJsonBody,
} from '../auth/_security.js';
import { sanitizeRelativePushPath, sendWebPushToEmployees } from './_webPush.js';

function collectTargetIds(data) {
  const candidates = [];
  if (typeof data?.targetEmployeeId === 'string') {
    candidates.push(data.targetEmployeeId);
  }
  if (Array.isArray(data?.targetEmployeeIds)) {
    for (const id of data.targetEmployeeIds) {
      if (typeof id === 'string') candidates.push(id);
    }
  }
  return Array.from(new Set(candidates.map((id) => id.trim()).filter((id) => isUuid(id)))).slice(
    0,
    200
  );
}

const EMPTY_DELIVERY_RESPONSE = {
  ok: true,
  configured: true,
  attempted: 0,
  sent: 0,
  failed: 0,
  removedExpired: 0,
};

async function resolveAuthorizedRecipients({
  supabaseAdmin,
  rawIds,
  broadcastCompany,
  excludeSelf,
  callerSub,
  callerCompanyId,
}) {
  if (rawIds.length === 0) {
    if (!broadcastCompany) {
      return { status: 400, error: 'Destinatário(s) Web Push inválido(s).' };
    }
    if (!callerCompanyId) {
      return { status: 403, error: 'Empresa não identificada para envio em grupo.' };
    }
    if (!supabaseAdmin) {
      return { status: 503, error: 'Serviço indisponível no servidor.' };
    }

    let query = supabaseAdmin
      .from('TAB_Colaborador')
      .select('Idf_Colaborador')
      .eq('Idf_Empresa', callerCompanyId)
      .eq('Flg_Ativo', true);

    if (isUuid(callerSub)) {
      query = query.neq('Idf_Colaborador', callerSub);
    }

    const { data: colabs, error: dbErr } = await query.limit(200);
    if (dbErr) {
      return { status: 500, error: 'Erro ao validar destinatários da notificação.' };
    }

    const authorizedIds = (colabs || [])
      .map((row) => String(row.Idf_Colaborador))
      .filter((id) => id !== callerSub);

    return { authorizedIds };
  }

  const effectiveIds = excludeSelf ? rawIds.filter((id) => id !== callerSub) : rawIds;
  if (excludeSelf && effectiveIds.length === 0) {
    return { authorizedIds: [] };
  }

  if (!supabaseAdmin) {
    return { status: 503, error: 'Serviço indisponível no servidor.' };
  }

  const { data: colabs, error: dbErr } = await supabaseAdmin
    .from('TAB_Colaborador')
    .select('Idf_Colaborador, Idf_Empresa')
    .in('Idf_Colaborador', effectiveIds)
    .eq('Flg_Ativo', true);

  if (dbErr) {
    return { status: 500, error: 'Erro ao validar destinatários da notificação.' };
  }

  const authorizedIds = (colabs || [])
    .filter((row) =>
      excludeSelf
        ? row.Idf_Colaborador !== callerSub &&
          Boolean(callerCompanyId && row.Idf_Empresa === callerCompanyId)
        : row.Idf_Colaborador === callerSub ||
          Boolean(callerCompanyId && row.Idf_Empresa === callerCompanyId)
    )
    .map((row) => String(row.Idf_Colaborador));

  if (authorizedIds.length === 0) {
    return { status: 403, error: 'Destinatário não autorizado para esta empresa.' };
  }

  return { authorizedIds };
}

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'push-send', 120)) {
    return res
      .status(429)
      .json({ ok: false, error: 'Limite de envios Web Push atingido. Aguarde instantes.' });
  }

  const auth = await authenticateRequest(req);
  if (auth.status !== 200) {
    return res.status(auth.status).json({ ok: false, error: auth.error });
  }

  const parsedBody = safeParseJsonBody(req);
  if (!parsedBody.ok) {
    return res.status(400).json({ ok: false, error: parsedBody.error });
  }

  const data = parsedBody.data || {};
  const title = typeof data.title === 'string' ? data.title.trim().slice(0, 140) : '';
  const body = String(data.body ?? data.message ?? '').trim().slice(0, 400);
  if (!title && !body) {
    return res
      .status(400)
      .json({ ok: false, error: 'Informe o título ou a mensagem da notificação.' });
  }

  const url = sanitizeRelativePushPath(data.url, '/');
  const tag =
    String(data.tag || 'pontual-notification').trim().slice(0, 80) || 'pontual-notification';
  const requireInteraction = Boolean(data.requireInteraction);
  const rawIds = collectTargetIds(data);
  const excludeSelf = Boolean(data.excludeSelf);
  const broadcastCompany = Boolean(data.broadcastCompany);
  const callerCompanyId = auth.user.companyId || null;

  const supabaseAdmin = getSupabaseAdmin();
  const resolution = await resolveAuthorizedRecipients({
    supabaseAdmin,
    rawIds,
    broadcastCompany,
    excludeSelf,
    callerSub: auth.user.sub,
    callerCompanyId,
  });

  if (resolution.error) {
    return res.status(resolution.status).json({ ok: false, error: resolution.error });
  }

  if (resolution.authorizedIds.length === 0) {
    return res.status(200).json(EMPTY_DELIVERY_RESPONSE);
  }

  const stats = await sendWebPushToEmployees({
    supabaseAdmin,
    employeeIds: resolution.authorizedIds,
    companyId: callerCompanyId,
    payload: {
      title: title || 'Pontual — Atualização',
      body: body || title,
      icon: '/icons/pwa-192x192.png',
      badge: '/icons/push-badge-bell-96.png',
      url,
      tag,
      requireInteraction,
    },
  });

  return res.status(200).json({
    ok: Boolean(stats.configured),
    ...stats,
    ...(stats.configured && stats.attempted === 0
      ? {
          reason:
            stats.reason ||
            'Nenhuma inscrição Web Push ativa encontrada para o(s) destinatário(s).',
        }
      : {}),
  });
}
