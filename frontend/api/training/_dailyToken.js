import {
  applyCorsHeaders,
  authenticateRequest,
  checkRateLimit,
  getSupabaseAdmin,
  isUuid,
  safeParseJsonBody,
} from '../auth/_security.js';
import {
  createDailyMeetingToken,
  extractDailyRoomNameFromUrl,
  isValidDailyRoomName,
} from './_daily.js';

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'training_daily_token', 60)) {
    return res.status(429).json({ ok: false, error: 'Muitas tentativas de acesso à sala. Aguarde instantes.' });
  }

  const auth = await authenticateRequest(req);
  if (auth.status !== 200) {
    return res.status(auth.status).json({ ok: false, error: auth.error });
  }

  const authUser = auth.user;
  if (!authUser?.companyId || !isUuid(authUser.companyId)) {
    return res.status(403).json({ ok: false, error: 'Usuário sem organização vinculada.' });
  }

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return res.status(503).json({ ok: false, error: 'Serviço indisponível no servidor.' });
  }

  const parsed = safeParseJsonBody(req);
  if (!parsed.ok) {
    return res.status(400).json({ ok: false, error: parsed.error });
  }

  const trainingId = String(parsed.data?.trainingId || '').trim();
  if (!isUuid(trainingId)) {
    return res.status(400).json({ ok: false, error: 'Identificador de treinamento inválido.' });
  }

  try {
    const { data: training, error: trainingErr } = await supabaseAdmin
      .from('TAB_Treinamento')
      .select('Idf_Treinamento, Idf_Empresa, Tpo_Modalidade, Url_Meet, Cod_Meet_Room, Flg_Ativo')
      .eq('Idf_Treinamento', trainingId)
      .eq('Idf_Empresa', authUser.companyId)
      .eq('Flg_Ativo', true)
      .maybeSingle();

    if (trainingErr) {
      return res.status(500).json({ ok: false, error: 'Erro ao consultar treinamento.' });
    }
    if (!training) {
      return res.status(404).json({ ok: false, error: 'Treinamento não encontrado para a sua organização.' });
    }
    if (training.Tpo_Modalidade !== 'meet_ao_vivo') {
      return res.status(400).json({ ok: false, error: 'Este treinamento não possui sala de vídeo online.' });
    }

    const roomName =
      extractDailyRoomNameFromUrl(training.Url_Meet) ||
      (isValidDailyRoomName(training.Cod_Meet_Room) ? String(training.Cod_Meet_Room).trim() : null);

    if (!roomName || !training.Url_Meet) {
      return res.status(400).json({ ok: false, error: 'Este treinamento não possui uma sala Daily.co configurada.' });
    }

    const perfilLower = String(authUser.perfil || '').toLowerCase();
    const isOwner = ['gestor', 'rh', 'admin'].includes(perfilLower) || authUser.isMasterManager === true;

    const { data: colab } = await supabaseAdmin
      .from('TAB_Colaborador')
      .select('Nme_Colaborador')
      .eq('Idf_Colaborador', authUser.sub)
      .eq('Idf_Empresa', authUser.companyId)
      .maybeSingle();

    if (!isOwner) {
      const { data: enrollment, error: enrErr } = await supabaseAdmin
        .from('TAB_Treinamento_Inscricao')
        .select('Idf_Inscricao')
        .eq('Idf_Treinamento', trainingId)
        .eq('Idf_Colaborador', authUser.sub)
        .eq('Idf_Empresa', authUser.companyId)
        .in('Tpo_Status', ['confirmado', 'pendente_lider', 'presente'])
        .maybeSingle();

      if (enrErr) {
        return res.status(500).json({ ok: false, error: 'Erro ao validar inscrição no treinamento.' });
      }
      if (!enrollment) {
        return res.status(403).json({ ok: false, error: 'Você precisa estar inscrito neste treinamento para entrar na sala.' });
      }
    }

    const userName = String(colab?.Nme_Colaborador || authUser.email || 'Colaborador').trim();
    const tokenRes = await createDailyMeetingToken({
      roomName,
      userId: authUser.sub,
      userName,
      isOwner,
    });

    if (!tokenRes.ok) {
      return res.status(tokenRes.status).json({ ok: false, error: tokenRes.error });
    }

    let joinUrl = String(training.Url_Meet);
    try {
      const parsedUrl = new URL(joinUrl);
      parsedUrl.searchParams.set('t', tokenRes.token);
      joinUrl = parsedUrl.toString();
    } catch {
      joinUrl = String(training.Url_Meet);
    }

    return res.status(200).json({
      ok: true,
      roomName,
      roomUrl: String(training.Url_Meet),
      token: tokenRes.token,
      joinUrl,
      isOwner,
    });
  } catch {
    return res.status(500).json({ ok: false, error: 'Erro interno ao gerar acesso para a sala Daily.co.' });
  }
}
