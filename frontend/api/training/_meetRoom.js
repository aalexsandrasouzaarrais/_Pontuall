import {
  applyCorsHeaders,
  authorizeManagerOrRh,
  checkRateLimit,
  getSupabaseAdmin,
  isUuid,
  safeParseJsonBody,
} from '../auth/_security.js';
import { createGoogleMeetSpace } from './_googleMeet.js';

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'training_meet_room', 30)) {
    return res.status(429).json({
      ok: false,
      error: 'Muitas requisições para criação de salas Google Meet. Aguarde alguns minutos.',
    });
  }

  const auth = await authorizeManagerOrRh(req);
  if (auth.status !== 200) {
    return res.status(auth.status).json({ ok: false, error: auth.error });
  }

  const authUser = auth.user;
  if (!authUser?.companyId || !isUuid(authUser.companyId)) {
    return res.status(403).json({ ok: false, error: 'Gestor sem organização vinculada.' });
  }

  const parsed = safeParseJsonBody(req);
  if (!parsed.ok) {
    return res.status(400).json({ ok: false, error: parsed.error });
  }

  try {
    const body = parsed.data;
    const explicitToken = typeof body.googleAccessToken === 'string' ? body.googleAccessToken : undefined;
    const spaceRes = await createGoogleMeetSpace(explicitToken);

    if (!spaceRes.ok) {
      return res.status(spaceRes.status).json({ ok: false, error: spaceRes.error });
    }

    const trainingId = typeof body.trainingId === 'string' ? body.trainingId.trim() : '';
    if (trainingId) {
      if (!isUuid(trainingId)) {
        return res.status(400).json({ ok: false, error: 'Identificador de treinamento inválido.' });
      }

      const supabaseAdmin = getSupabaseAdmin();
      if (!supabaseAdmin) {
        return res.status(503).json({ ok: false, error: 'Serviço indisponível no servidor.' });
      }

      const { error: updErr } = await supabaseAdmin
        .from('TAB_Treinamento')
        .update({
          Url_Meet: spaceRes.meetingUri,
          Cod_Meet_Room: spaceRes.meetingCode.slice(0, 32),
          Dta_Atualizacao: new Date().toISOString(),
        })
        .eq('Idf_Treinamento', trainingId)
        .eq('Idf_Empresa', authUser.companyId)
        .eq('Flg_Ativo', true);

      if (updErr) {
        return res.status(500).json({
          ok: false,
          error: 'Sala criada, mas não foi possível vincular ao treinamento.',
        });
      }
    }

    return res.status(200).json({
      ok: true,
      provider: 'google_meet',
      meetingCode: spaceRes.meetingCode,
      meetingUri: spaceRes.meetingUri,
      roomName: spaceRes.meetingCode,
      roomUrl: spaceRes.meetingUri,
    });
  } catch {
    return res.status(500).json({ ok: false, error: 'Erro interno ao criar sala no Google Meet.' });
  }
}
