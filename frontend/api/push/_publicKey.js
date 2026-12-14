import { applyCorsHeaders, checkRateLimit } from '../auth/_security.js';
import { getVapidPublicConfig } from './_webPush.js';

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'GET,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'push-public-key', 60)) {
    return res.status(429).json({ ok: false, error: 'Muitas requisições. Tente novamente em instantes.' });
  }

  const cfg = getVapidPublicConfig();
  return res.status(200).json({
    ok: true,
    configured: cfg.configured,
    publicKey: cfg.publicKey,
    ...(cfg.reason ? { reason: cfg.reason } : {}),
  });
}
