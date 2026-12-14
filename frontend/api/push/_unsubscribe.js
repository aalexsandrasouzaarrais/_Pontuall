import {
  applyCorsHeaders,
  authenticateRequest,
  checkRateLimit,
  safeParseJsonBody,
} from '../auth/_security.js';
import { removePushSubscription, validatePushEndpoint } from './_webPush.js';

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'push-unsubscribe', 60)) {
    return res.status(429).json({ ok: false, error: 'Muitas requisições. Tente novamente em instantes.' });
  }

  const auth = await authenticateRequest(req);
  if (auth.status !== 200) {
    return res.status(auth.status).json({ ok: false, error: auth.error });
  }

  const parsedBody = safeParseJsonBody(req);
  if (!parsedBody.ok) {
    return res.status(400).json({ ok: false, error: parsedBody.error });
  }

  const endpoint = validatePushEndpoint(parsedBody.data?.endpoint);
  if (!endpoint) {
    return res.status(400).json({ ok: false, error: 'Endpoint Web Push inválido.' });
  }

  const result = await removePushSubscription({
    employeeId: auth.user.sub,
    endpoint,
  });

  if (!result.ok) {
    return res.status(result.status || 500).json({ ok: false, error: result.error });
  }

  return res.status(200).json({ ok: true, unsubscribed: true });
}
