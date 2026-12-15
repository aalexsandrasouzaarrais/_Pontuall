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
    100
  );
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
  const rawIds = collectTargetIds(data);
  if (rawIds.length === 0) {
    return res.status(400).json({ ok: false, error: 'Destinatário(s) Web Push inválido(s).' });
  }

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

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return res.status(503).json({ ok: false, error: 'Serviço indisponível no servidor.' });
  }

  const { data: colabs, error: dbErr } = await supabaseAdmin
    .from('TAB_Colaborador')
    .select('Idf_Colaborador, Idf_Empresa')
    .in('Idf_Colaborador', rawIds)
    .eq('Flg_Ativo', true);

  if (dbErr) {
    return res
      .status(500)
      .json({ ok: false, error: 'Erro ao validar destinatários da notificação.' });
  }

  const callerCompanyId = auth.user.companyId || null;
  const authorizedIds = (colabs || [])
    .filter(
      (row) =>
        row.Idf_Colaborador === auth.user.sub ||
        (callerCompanyId && row.Idf_Empresa === callerCompanyId)
    )
    .map((row) => row.Idf_Colaborador);

  if (authorizedIds.length === 0) {
    return res.status(403).json({
      ok: false,
      error: 'Destinatário não autorizado para esta empresa.',
    });
  }

  const stats = await sendWebPushToEmployees({
    supabaseAdmin,
    employeeIds: authorizedIds,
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
  });
}
