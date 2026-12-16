import { Router, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { AuthenticatedRequest, isUuid, requireAuth } from '../../shared/authSecurity.js';
import { supabaseAdmin } from '../../shared/supabase.js';
import {
  sanitizeRelativePushPath,
  validatePushEndpoint,
  validatePushSubscriptionPayload,
} from './domain/pushValidation.js';
import {
  getVapidPublicConfig,
  removePushSubscription,
  savePushSubscription,
  sendWebPushToEmployees,
} from './services/webPushDeliveryService.js';

export const pushRoutes = Router();

const pushLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Muitas solicitações de Web Push. Aguarde alguns minutos.' },
});

const pushTestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Limite de envios de teste Web Push atingido. Tente novamente em instantes.' },
});

const pushSendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Limite de envios Web Push atingido. Aguarde instantes.' },
});

/**
 * GET /api/push/public-key
 * Retorna a chave publica VAPID configurada no servidor (sem expor a chave privada).
 */
pushRoutes.get('/public-key', pushLimiter, (_req, res: Response) => {
  const cfg = getVapidPublicConfig();
  res.status(200).json({
    ok: true,
    configured: cfg.configured,
    publicKey: cfg.publicKey,
    ...(cfg.reason ? { reason: cfg.reason } : {}),
  });
});

/**
 * POST /api/push/subscribe
 * Salva ou atualiza a inscricao PushSubscription do dispositivo autenticado.
 */
pushRoutes.post(
  '/subscribe',
  pushLimiter,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
      return;
    }

    const parsed = validatePushSubscriptionPayload(req.body);
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error });
      return;
    }

    const result = await savePushSubscription({
      employeeId: authUser.sub,
      companyId: authUser.companyId,
      subscription: parsed.subscription,
    });

    if (!result.ok) {
      res.status(result.status || 500).json({ ok: false, error: result.error });
      return;
    }

    res.status(200).json({
      ok: true,
      subscribed: true,
      endpoint: parsed.subscription.endpoint,
    });
  }
);

/**
 * POST /api/push/unsubscribe
 * Remove a inscricao PushSubscription do dispositivo autenticado.
 */
pushRoutes.post(
  '/unsubscribe',
  pushLimiter,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
      return;
    }

    const endpoint = validatePushEndpoint(req.body?.endpoint);
    if (!endpoint) {
      res.status(400).json({ ok: false, error: 'Endpoint Web Push inválido.' });
      return;
    }

    const result = await removePushSubscription({
      employeeId: authUser.sub,
      endpoint,
    });

    if (!result.ok) {
      res.status(result.status || 500).json({ ok: false, error: result.error });
      return;
    }

    res.status(200).json({ ok: true, unsubscribed: true });
  }
);

/**
 * POST /api/push/test
 * Dispara uma notificacao Web Push real de ponta a ponta para o usuario autenticado.
 */
pushRoutes.post(
  '/test',
  pushTestLimiter,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
      return;
    }

    const rawEndpoint = req.body?.endpoint;
    let targetEndpoint: string | null = null;
    if (typeof rawEndpoint === 'string' && rawEndpoint.trim()) {
      targetEndpoint = validatePushEndpoint(rawEndpoint);
      if (!targetEndpoint) {
        res.status(400).json({ ok: false, error: 'Endpoint Web Push de destino inválido.' });
        return;
      }
    }

    const rawDelay = Number(req.body?.delaySeconds ?? 0);
    const delaySeconds = Number.isFinite(rawDelay)
      ? Math.max(0, Math.min(5, Math.floor(rawDelay)))
      : 0;

    if (delaySeconds > 0) {
      await new Promise((resolve) => setTimeout(resolve, delaySeconds * 1000));
    }

    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 140)
        : 'Pontual — Web Push Real Ativo';
    const body =
      typeof req.body?.body === 'string' && req.body.body.trim()
        ? req.body.body.trim().slice(0, 400)
        : 'Teste ponta a ponta concluído! Esta notificação chegou via Push API + VAPID.';
    const url = sanitizeRelativePushPath(req.body?.url, '/');

    const stats = await sendWebPushToEmployees({
      employeeIds: [authUser.sub],
      companyId: authUser.companyId,
      endpoint: targetEndpoint,
      payload: {
        title,
        body,
        icon: '/icons/pwa-192x192.png',
        badge: '/icons/push-badge-bell-96.png',
        url,
        tag: `pontual-push-test-${Date.now()}`,
      },
    });

    if (!stats.configured) {
      res.status(503).json({
        ...stats,
        ok: false,
        error: stats.reason || 'Chaves VAPID não configuradas no servidor.',
      });
      return;
    }

    if (stats.attempted === 0) {
      res.status(404).json({
        ...stats,
        ok: false,
        error: 'Nenhuma inscrição Web Push ativa encontrada para este dispositivo. Clique em "Ativar Push PWA" primeiro.',
      });
      return;
    }

    if (stats.sent === 0) {
      res.status(502).json({
        ...stats,
        ok: false,
        error:
          stats.removedExpired > 0
            ? 'A inscrição anterior havia expirado e foi removida automaticamente. Ative o Push novamente e tente de novo.'
            : stats.reason || 'Falha ao entregar a notificação ao serviço Push do navegador.',
      });
      return;
    }

    res.status(200).json({
      ...stats,
      ok: true,
      message: `Push real enviado para ${stats.sent} inscrição(ões) ativa(s).`,
    });
  }
);

function collectTargetPushIds(body: Record<string, unknown>): string[] {
  const candidates: string[] = [];
  if (typeof body.targetEmployeeId === 'string') {
    candidates.push(body.targetEmployeeId);
  }
  if (Array.isArray(body.targetEmployeeIds)) {
    for (const id of body.targetEmployeeIds) {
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

async function resolveAuthorizedPushRecipients(params: {
  rawIds: string[];
  broadcastCompany: boolean;
  excludeSelf: boolean;
  callerSub: string;
  callerCompanyId: string | null;
}): Promise<{ ok: true; authorizedIds: string[] } | { ok: false; status: number; error: string }> {
  const { rawIds, broadcastCompany, excludeSelf, callerSub, callerCompanyId } = params;

  if (rawIds.length === 0) {
    if (!broadcastCompany) {
      return { ok: false, status: 400, error: 'Destinatário(s) Web Push inválido(s).' };
    }
    if (!callerCompanyId) {
      return { ok: false, status: 403, error: 'Empresa não identificada para envio em grupo.' };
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
      return { ok: false, status: 500, error: 'Erro ao validar destinatários da notificação.' };
    }

    const authorizedIds = (colabs || [])
      .map((row: any) => String(row.Idf_Colaborador))
      .filter((id) => id !== callerSub);

    return { ok: true, authorizedIds };
  }

  const effectiveIds = excludeSelf ? rawIds.filter((id) => id !== callerSub) : rawIds;
  if (excludeSelf && effectiveIds.length === 0) {
    return { ok: true, authorizedIds: [] };
  }

  const { data: colabs, error: dbErr } = await supabaseAdmin
    .from('TAB_Colaborador')
    .select('Idf_Colaborador, Idf_Empresa')
    .in('Idf_Colaborador', effectiveIds)
    .eq('Flg_Ativo', true);

  if (dbErr) {
    return { ok: false, status: 500, error: 'Erro ao validar destinatários da notificação.' };
  }

  const authorizedIds = (colabs || [])
    .filter((row: any) =>
      excludeSelf
        ? row.Idf_Colaborador !== callerSub &&
          Boolean(callerCompanyId && row.Idf_Empresa === callerCompanyId)
        : row.Idf_Colaborador === callerSub ||
          Boolean(callerCompanyId && row.Idf_Empresa === callerCompanyId)
    )
    .map((row: any) => String(row.Idf_Colaborador));

  if (authorizedIds.length === 0) {
    return { ok: false, status: 403, error: 'Destinatário não autorizado para esta empresa.' };
  }

  return { ok: true, authorizedIds };
}

/**
 * POST /api/push/send
 * Dispara notificacao Web Push multi-tenant para colaboradores da mesma empresa.
 */
pushRoutes.post(
  '/send',
  pushSendLimiter,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
      return;
    }

    const bodyObj =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const title = typeof bodyObj.title === 'string' ? bodyObj.title.trim().slice(0, 140) : '';
    const body = String(bodyObj.body ?? bodyObj.message ?? '')
      .trim()
      .slice(0, 400);
    if (!title && !body) {
      res
        .status(400)
        .json({ ok: false, error: 'Informe o título ou a mensagem da notificação.' });
      return;
    }

    const url = sanitizeRelativePushPath(typeof bodyObj.url === 'string' ? bodyObj.url : undefined, '/');
    const tag =
      String(bodyObj.tag || 'pontual-notification')
        .trim()
        .slice(0, 80) || 'pontual-notification';
    const requireInteraction = Boolean(bodyObj.requireInteraction);
    const rawIds = collectTargetPushIds(bodyObj);
    const excludeSelf = Boolean(bodyObj.excludeSelf);
    const broadcastCompany = Boolean(bodyObj.broadcastCompany);
    const callerCompanyId = authUser.companyId || null;

    const resolution = await resolveAuthorizedPushRecipients({
      rawIds,
      broadcastCompany,
      excludeSelf,
      callerSub: authUser.sub,
      callerCompanyId,
    });

    if (!resolution.ok) {
      res.status(resolution.status).json({ ok: false, error: resolution.error });
      return;
    }

    if (resolution.authorizedIds.length === 0) {
      res.status(200).json(EMPTY_DELIVERY_RESPONSE);
      return;
    }

    const stats = await sendWebPushToEmployees({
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

    res.status(200).json({
      ...stats,
      ok: Boolean(stats.configured),
      ...(stats.configured && stats.attempted === 0
        ? {
            reason:
              stats.reason ||
              'Nenhuma inscrição Web Push ativa encontrada para o(s) destinatário(s).',
          }
        : {}),
    });
  }
);
