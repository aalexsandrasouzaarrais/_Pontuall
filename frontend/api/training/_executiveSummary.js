import {
  applyCorsHeaders,
  authorizeManagerOrRh,
  checkRateLimit,
  getSupabaseAdmin,
  isUuid,
  isValidEmail,
  safeParseJsonBody,
} from '../auth/_security.js';
import { buildExecutiveSummaryEmailHtml, sendMailSafe } from './_trainingMail.js';

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'training-executive-summary', 20)) {
    return res.status(429).json({ ok: false, error: 'Muitas requisições. Tente novamente em instantes.' });
  }

  const auth = await authorizeManagerOrRh(req);
  if (auth.status !== 200) {
    return res.status(auth.status).json({ ok: false, error: auth.error });
  }

  const companyId = auth.user?.companyId;
  if (!companyId || !isUuid(companyId)) {
    return res.status(403).json({ ok: false, error: 'Gestor sem organização vinculada.' });
  }

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return res.status(503).json({ ok: false, error: 'Serviço indisponível no servidor.' });
  }

  const parsed = safeParseJsonBody(req);
  if (!parsed.ok) {
    return res.status(400).json({ ok: false, error: parsed.error });
  }

  const body = parsed.data;
  const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];
  const recipients = Array.from(
    new Set(
      rawRecipients
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => isValidEmail(e))
    )
  ).slice(0, 15);

  if (recipients.length === 0) {
    return res.status(400).json({ ok: false, error: 'Informe ao menos um e-mail válido da Diretoria.' });
  }

  try {
    const { data: senderRow } = await supabaseAdmin
      .from('TAB_Colaborador')
      .select('Nme_Colaborador')
      .eq('Idf_Colaborador', auth.user.sub)
      .maybeSingle();

    const kpis = body.kpis || {};
    const topDepartments = Array.isArray(body.topDepartments) ? body.topDepartments : [];

    const mail = buildExecutiveSummaryEmailHtml({
      senderName: senderRow?.Nme_Colaborador || 'RH / Gestão',
      periodLabel: String(body.periodLabel || 'Período Atual').slice(0, 120),
      departmentLabel: String(body.departmentLabel || 'Todas as Filiais').slice(0, 120),
      programLabel: String(body.programLabel || 'Todos').slice(0, 80),
      kpis: {
        totalTrainings: Number(kpis.totalTrainings || 0),
        occupancyRatePercent: Number(kpis.occupancyRatePercent || 0),
        totalSeatsFilled: Number(kpis.totalSeatsFilled || 0),
        totalSeatsOffered: Number(kpis.totalSeatsOffered || 0),
        mandatoryCompliancePercent: Number(kpis.mandatoryCompliancePercent || 0),
        avgMeetAttendancePercent: Number(kpis.avgMeetAttendancePercent || 0),
        noShowCount: Number(kpis.noShowCount || 0),
        noShowRatePercent: Number(kpis.noShowRatePercent || 0),
        avgResponseSlaHours:
          typeof kpis.avgResponseSlaHours === 'number' ? kpis.avgResponseSlaHours : null,
        totalDevelopmentHours: Number(kpis.totalDevelopmentHours || 0),
        suspendedEmployeesCount: Number(kpis.suspendedEmployeesCount || 0),
      },
      topDepartments,
    });

    const sendRes = await sendMailSafe({
      to: recipients,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });

    if (sendRes.simulated) {
      return res.status(200).json({
        ok: true,
        sent: false,
        simulated: true,
        recipientCount: recipients.length,
        message: 'SMTP não configurado neste servidor — resumo executivo validado em modo de simulação.',
      });
    }

    if (!sendRes.sent) {
      return res.status(200).json({
        ok: false,
        sent: false,
        simulated: false,
        recipientCount: recipients.length,
        errorCode: sendRes.errorCode,
        error:
          sendRes.errorMessage ||
          `Falha ao enviar e-mail pelo SMTP${sendRes.errorCode ? ` (${sendRes.errorCode})` : ''}.`,
      });
    }

    return res.status(200).json({
      ok: true,
      sent: true,
      simulated: false,
      recipientCount: recipients.length,
      message: `Relatório executivo enviado para ${recipients.length} destinatário(s).`,
    });
  } catch (err) {
    console.error('[api/training/executive-summary] Erro:', String(err?.message || 'Erro').slice(0, 150));
    return res.status(500).json({ ok: false, error: 'Erro interno ao enviar relatório executivo.' });
  }
}
