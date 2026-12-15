import { Router, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { AuthenticatedRequest, requireAuth } from '../../shared/authSecurity.js';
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
        badge: '/icons/pwa-192x192.png',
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
