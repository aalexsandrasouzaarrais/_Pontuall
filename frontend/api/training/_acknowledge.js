import {
  applyCorsHeaders,
  authenticateRequest,
  checkRateLimit,
  getSupabaseAdmin,
  isUuid,
  safeParseJsonBody,
} from '../auth/_security.js';
import { insertNotificationsBatch } from './_trainingMail.js';

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'training-acknowledge', 60)) {
    return res.status(429).json({ ok: false, error: 'Muitas requisições. Tente novamente em instantes.' });
  }

  const auth = await authenticateRequest(req);
  if (auth.status !== 200) {
    return res.status(auth.status).json({ ok: false, error: auth.error });
  }

  const companyId = auth.user?.companyId;
  if (!companyId || !isUuid(companyId)) {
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

  const enrollmentId = String(parsed.data?.enrollmentId || '').trim();
  if (!isUuid(enrollmentId)) {
    return res.status(400).json({ ok: false, error: 'Identificador da inscrição inválido.' });
  }

  try {
    const { data: enrollment, error: fetchErr } = await supabaseAdmin
      .from('TAB_Treinamento_Inscricao')
      .select('Idf_Inscricao, Idf_Empresa, Idf_Treinamento, Idf_Colaborador, Idf_Inscrito_Por')
      .eq('Idf_Inscricao', enrollmentId)
      .eq('Idf_Empresa', companyId)
      .maybeSingle();

    if (fetchErr || !enrollment) {
      return res.status(404).json({ ok: false, error: 'Inscrição não encontrada nesta organização.' });
    }

    if (enrollment.Idf_Colaborador !== auth.user.sub) {
      return res.status(403).json({ ok: false, error: 'Apenas o próprio colaborador inscrito pode confirmar ciência.' });
    }

    const { error: updateErr } = await supabaseAdmin
      .from('TAB_Treinamento_Inscricao')
      .update({ Flg_Ciente_Colaborador: true })
      .eq('Idf_Inscricao', enrollmentId)
      .eq('Idf_Empresa', companyId);

    if (updateErr) {
      return res.status(500).json({ ok: false, error: 'Falha ao registrar confirmação de ciência.' });
    }

    if (
      enrollment.Idf_Inscrito_Por &&
      isUuid(enrollment.Idf_Inscrito_Por) &&
      enrollment.Idf_Inscrito_Por !== auth.user.sub
    ) {
      const [{ data: empRow }, { data: trRow }] = await Promise.all([
        supabaseAdmin
          .from('TAB_Colaborador')
          .select('Nme_Colaborador')
          .eq('Idf_Colaborador', auth.user.sub)
          .maybeSingle(),
        supabaseAdmin
          .from('TAB_Treinamento')
          .select('Nme_Titulo')
          .eq('Idf_Treinamento', enrollment.Idf_Treinamento)
          .maybeSingle(),
      ]);

      await insertNotificationsBatch({
        supabaseAdmin,
        recipientIds: [enrollment.Idf_Inscrito_Por],
        title: `👍 Ciência confirmada: ${empRow?.Nme_Colaborador || 'Colaborador'}`,
        message: `${empRow?.Nme_Colaborador || 'O colaborador'} confirmou ciência da inscrição no treinamento "${trRow?.Nme_Titulo || 'Treinamento'}".`,
        actionRequired: false,
      });
    }

    return res.status(200).json({
      ok: true,
      fromServer: true,
      enrollmentId,
      employeeAcknowledged: true,
    });
  } catch (err) {
    console.error('[api/training/acknowledge] Erro:', String(err?.message || 'Erro').slice(0, 150));
    return res.status(500).json({ ok: false, error: 'Erro interno ao confirmar ciência.' });
  }
}
