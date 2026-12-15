import {
  applyCorsHeaders,
  authenticateRequest,
  checkRateLimit,
  safeParseJsonBody,
} from '../auth/_security.js';
import {
  sanitizeRelativePushPath,
  sendWebPushToEmployees,
  validatePushEndpoint,
} from './_webPush.js';

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'push-test', 15)) {
    return res.status(429).json({ ok: false, error: 'Limite de testes atingido. Tente novamente em instantes.' });
  }

  const auth = await authenticateRequest(req);
  if (auth.status !== 200) {
    return res.status(auth.status).json({ ok: false, error: auth.error });
  }

  const parsedBody = safeParseJsonBody(req);
  if (!parsedBody.ok) {
    return res.status(400).json({ ok: false, error: parsedBody.error });
  }

  const rawEndpoint = parsedBody.data?.endpoint;
  let targetEndpoint = null;
  if (typeof rawEndpoint === 'string' && rawEndpoint.trim()) {
    targetEndpoint = validatePushEndpoint(rawEndpoint);
    if (!targetEndpoint) {
      return res.status(400).json({ ok: false, error: 'Endpoint Web Push de destino inválido.' });
    }
  }

  const rawDelay = Number(parsedBody.data?.delaySeconds ?? 0);
  const delaySeconds = Number.isFinite(rawDelay)
    ? Math.max(0, Math.min(5, Math.floor(rawDelay)))
    : 0;

  if (delaySeconds > 0) {
    await new Promise((resolve) => setTimeout(resolve, delaySeconds * 1000));
  }

  const title =
    typeof parsedBody.data?.title === 'string' && parsedBody.data.title.trim()
      ? parsedBody.data.title.trim().slice(0, 140)
      : 'Pontual — Web Push Real Ativo';
  const body =
    typeof parsedBody.data?.body === 'string' && parsedBody.data.body.trim()
      ? parsedBody.data.body.trim().slice(0, 400)
      : 'Teste ponta a ponta concluído! Esta notificação chegou via Push API + VAPID.';
  const url = sanitizeRelativePushPath(parsedBody.data?.url, '/');

  const stats = await sendWebPushToEmployees({
    employeeIds: [auth.user.sub],
    companyId: auth.user.companyId || null,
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
    return res.status(503).json({
      ok: false,
      ...stats,
      error: stats.reason || 'Chaves VAPID não configuradas no servidor.',
    });
  }

  if (stats.attempted === 0) {
    return res.status(404).json({
      ok: false,
      ...stats,
      error: 'Nenhuma inscrição Web Push ativa encontrada para este dispositivo. Clique em "Ativar Push PWA" primeiro.',
    });
  }

  if (stats.sent === 0) {
    return res.status(502).json({
      ok: false,
      ...stats,
      error:
        stats.removedExpired > 0
          ? 'A inscrição anterior havia expirado e foi removida automaticamente. Ative o Push novamente e tente de novo.'
          : stats.reason || 'Falha ao entregar a notificação ao serviço Push do navegador.',
    });
  }

  return res.status(200).json({
    ok: true,
    ...stats,
    message: `Push real enviado para ${stats.sent} inscrição(ões) ativa(s).`,
  });
}
