import {
  applyCorsHeaders,
  authenticateRequest,
  checkRateLimit,
  getSupabaseAdmin,
  getTrustedAppUrl,
  isUuid,
  safeParseJsonBody,
} from '../auth/_security.js';
import {
  buildWorkflowNotificationEmailHtml,
  formatDateTimePtBr,
  insertChatMessageDual,
  insertNotificationsBatch,
  isManagerialUser,
  resolveCollaboratorEmail,
  resolveDirectLeaderIds,
  sanitizeHttpUrl,
  sendMailBatchTracked,
} from './_trainingMail.js';

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'training-notify', 60)) {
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

  const body = parsed.data;
  const eventType = String(body.eventType || '').trim();
  const trainingId = String(body.trainingId || '').trim();
  if (!isUuid(trainingId)) {
    return res.status(400).json({ ok: false, error: 'Identificador do treinamento inválido.' });
  }

  try {
    const { data: training, error: trainingErr } = await supabaseAdmin
      .from('TAB_Treinamento')
      .select('*')
      .eq('Idf_Treinamento', trainingId)
      .eq('Idf_Empresa', companyId)
      .maybeSingle();

    if (trainingErr || !training) {
      return res.status(404).json({ ok: false, error: 'Treinamento não encontrado nesta organização.' });
    }

    const appUrl = getTrustedAppUrl();
    const { data: actorRow } = await supabaseAdmin
      .from('TAB_Colaborador')
      .select('Idf_Colaborador, Nme_Colaborador, Tpo_Cargo, Des_Avatar_Url')
      .eq('Idf_Colaborador', auth.user.sub)
      .maybeSingle();

    if (eventType === 'enrollment_requested') {
      const targetEmployeeId = isUuid(body.employeeId)
        ? String(body.employeeId).trim()
        : auth.user.sub;

      if (targetEmployeeId !== auth.user.sub && !isManagerialUser(auth.user)) {
        return res.status(403).json({ ok: false, error: 'Sem permissão para solicitar em nome de outro colaborador.' });
      }

      const { data: empRow } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Idf_Colaborador, Nme_Colaborador, Tpo_Cargo, Des_Departamento')
        .eq('Idf_Colaborador', targetEmployeeId)
        .eq('Idf_Empresa', companyId)
        .maybeSingle();

      const leaders = await resolveDirectLeaderIds({
        supabaseAdmin,
        employeeId: targetEmployeeId,
        companyId,
      });

      const empName = empRow?.Nme_Colaborador || actorRow?.Nme_Colaborador || 'Colaborador(a)';
      const whenStr = formatDateTimePtBr(training.Dta_Inicio);

      await insertNotificationsBatch({
        supabaseAdmin,
        recipientIds: leaders.map((l) => l.Idf_Colaborador),
        title: `📋 Aprovação de Treinamento: ${empName}`,
        message: `${empName} solicitou inscrição em "${training.Nme_Titulo}" (${training.Tpo_Programa}) para ${whenStr}. Acesse para aprovar ou reprovar com justificativa.`,
        actionRequired: true,
      });

      const mailMessages = leaders
        .map((leader) => ({ leader, email: resolveCollaboratorEmail(leader) }))
        .filter((item) => Boolean(item.email))
        .map(({ leader, email }) => {
          const mail = buildWorkflowNotificationEmailHtml({
            recipientName: leader.Nme_Colaborador,
            headline: 'Solicitação de inscrição aguardando sua decisão',
            badge: 'Aprovação do Líder',
            bodyParagraphs: [
              `${empName} (${empRow?.Tpo_Cargo || 'Colaborador'} — ${empRow?.Des_Departamento || 'Equipe'}) solicitou participação no treinamento ao vivo "${training.Nme_Titulo}".`,
              'Como líder direto, acesse o Pontuall para aprovar a vaga ou reprovar informando uma justificativa obrigatória.',
            ],
            training,
            actionUrl: appUrl,
            actionLabel: 'Avaliar Solicitação no Pontuall',
          });
          return {
            to: email,
            subject: mail.subject,
            text: mail.text,
            html: mail.html,
          };
        });

      const emailStats = await sendMailBatchTracked(mailMessages);
      const channelsUsed = emailStats.sent > 0 ? ['push', 'email'] : ['push'];

      return res.status(200).json({
        ok: true,
        fromServer: true,
        notifiedRecipientIds: leaders.map((l) => l.Idf_Colaborador),
        channelsUsed,
        emailStats,
        message:
          emailStats.sent > 0
            ? 'Líder notificado no sino e por e-mail para aprovação ou reprovação justificada.'
            : `Líder notificado no sistema. E-mail não enviado: ${emailStats.reason || 'verifique SMTP.'}`,
      });
    }

    if (eventType === 'enrollment_decided') {
      if (!isManagerialUser(auth.user)) {
        return res.status(403).json({ ok: false, error: 'Apenas líderes ou RH podem decidir inscrições.' });
      }

      const decision = body.decision === 'rejected' ? 'rejected' : 'approved';
      const justification = String(body.justification || '').trim();
      const employeeId = String(body.employeeId || '').trim();

      if (!isUuid(employeeId)) {
        return res.status(400).json({ ok: false, error: 'Colaborador de destino inválido.' });
      }
      if (decision === 'rejected' && justification.length < 3) {
        return res.status(400).json({
          ok: false,
          error: 'A justificativa é obrigatória ao reprovar uma inscrição.',
        });
      }

      const { data: targetEmp } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Idf_Colaborador, Nme_Colaborador, Eml_Corporativo, Eml_Secundario')
        .eq('Idf_Colaborador', employeeId)
        .eq('Idf_Empresa', companyId)
        .maybeSingle();

      if (!targetEmp) {
        return res.status(404).json({ ok: false, error: 'Colaborador não encontrado nesta organização.' });
      }

      const whenStr = formatDateTimePtBr(training.Dta_Inicio);
      const meetSafe = sanitizeHttpUrl(training.Url_Meet);
      const isApproved = decision === 'approved';
      const leaderName = actorRow?.Nme_Colaborador || 'Seu líder';

      await insertNotificationsBatch({
        supabaseAdmin,
        recipientIds: [targetEmp.Idf_Colaborador],
        title: isApproved
          ? `✅ Inscrição aprovada: ${training.Nme_Titulo}`
          : `❌ Inscrição não aprovada: ${training.Nme_Titulo}`,
        message: isApproved
          ? `${leaderName} aprovou sua participação em "${training.Nme_Titulo}" (${whenStr}). ${
              training.Tpo_Modalidade === 'meet_ao_vivo'
                ? 'O link do Google Meet já foi adicionado à sua escala no calendário.'
                : `Local: ${training.Des_Local || 'Presencial'} (já incluído na sua escala).`
            }`
          : `${leaderName} reprovou sua solicitação para "${training.Nme_Titulo}". Justificativa: ${justification}`,
        actionRequired: isApproved,
      });

      const targetEmail = resolveCollaboratorEmail(targetEmp);
      const emailMessages = targetEmail
        ? [
            (() => {
              const mail = buildWorkflowNotificationEmailHtml({
                recipientName: targetEmp.Nme_Colaborador,
                headline: isApproved
                  ? 'Sua inscrição foi aprovada e adicionada à sua escala'
                  : 'Sua solicitação de inscrição foi reprovada pelo líder',
                badge: isApproved ? 'Inscrição Confirmada' : 'Decisão do Líder',
                bodyParagraphs: isApproved
                  ? [
                      `${leaderName} aprovou sua participação no treinamento ao vivo "${training.Nme_Titulo}" (${training.Tpo_Programa}).`,
                      training.Tpo_Modalidade === 'meet_ao_vivo'
                        ? `O turno de treinamento já aparece na sua escala do calendário com o link de acesso ao Google Meet${meetSafe ? ` (${meetSafe})` : ''}.`
                        : `O compromisso presencial já está na sua escala do calendário (${training.Des_Local || 'local a confirmar'}).`,
                    ]
                  : [
                      `${leaderName} não aprovou sua inscrição no treinamento "${training.Nme_Titulo}".`,
                      `Justificativa informada: ${justification}`,
                    ],
                training,
                actionUrl: isApproved && meetSafe ? meetSafe : appUrl,
                actionLabel: isApproved && meetSafe ? 'Link do Google Meet' : 'Abrir Pontuall',
              });
              return {
                to: targetEmail,
                subject: mail.subject,
                text: mail.text,
                html: mail.html,
              };
            })(),
          ]
        : [];

      const emailStats = await sendMailBatchTracked(emailMessages);
      const channelsUsed = emailStats.sent > 0 ? ['push', 'email'] : ['push'];

      return res.status(200).json({
        ok: true,
        fromServer: true,
        notifiedRecipientIds: [targetEmp.Idf_Colaborador],
        channelsUsed,
        emailStats,
        message: 'Colaborador notificado sobre a decisão.',
      });
    }

    if (eventType === 'direct_enrollment') {
      if (!isManagerialUser(auth.user)) {
        return res.status(403).json({ ok: false, error: 'Apenas líderes ou RH podem realizar inscrição direta.' });
      }

      const rawIds = [];
      if (isUuid(body.employeeId)) rawIds.push(String(body.employeeId).trim());
      if (Array.isArray(body.employeeIds)) {
        for (const id of body.employeeIds) {
          if (isUuid(id)) rawIds.push(String(id).trim());
        }
      }
      const targetIds = Array.from(new Set(rawIds));
      if (targetIds.length === 0) {
        return res.status(400).json({ ok: false, error: 'Informe ao menos um colaborador válido.' });
      }

      const enrollmentId = isUuid(body.enrollmentId) ? String(body.enrollmentId).trim() : '';
      if (enrollmentId && body.resetAcknowledgment !== false) {
        await supabaseAdmin
          .from('TAB_Treinamento_Inscricao')
          .update({ Flg_Ciente_Colaborador: false })
          .eq('Idf_Inscricao', enrollmentId)
          .eq('Idf_Empresa', companyId);
      } else if (body.resetAcknowledgment !== false) {
        await supabaseAdmin
          .from('TAB_Treinamento_Inscricao')
          .update({ Flg_Ciente_Colaborador: false })
          .eq('Idf_Treinamento', trainingId)
          .eq('Idf_Empresa', companyId)
          .in('Idf_Colaborador', targetIds)
          .eq('Tpo_Status', 'confirmado');
      }

      const { data: targetsData } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Idf_Colaborador, Nme_Colaborador, Eml_Corporativo, Eml_Secundario')
        .eq('Idf_Empresa', companyId)
        .eq('Flg_Ativo', true)
        .in('Idf_Colaborador', targetIds);

      const targets = targetsData || [];
      const actorName = actorRow?.Nme_Colaborador || 'Gestão / RH';
      const whenStr = formatDateTimePtBr(training.Dta_Inicio);
      const meetSafe = sanitizeHttpUrl(training.Url_Meet);
      const locationOrMeet =
        training.Tpo_Modalidade === 'meet_ao_vivo'
          ? `Google Meet${meetSafe ? `: ${meetSafe}` : ' (link disponível na sua escala)'}`
          : `Local presencial: ${training.Des_Local || 'A confirmar'}`;

      await insertNotificationsBatch({
        supabaseAdmin,
        recipientIds: targets.map((t) => t.Idf_Colaborador),
        title: `📌 Você foi inscrito(a): ${training.Nme_Titulo}`,
        message: `${actorName} inscreveu você no treinamento [${training.Tpo_Programa}] em ${whenStr}. ${locationOrMeet}. Acesse o Pontuall e clique em "Confirmar ciência".`,
        actionRequired: true,
      });

      const directMailMessages = [];
      await Promise.allSettled(
        targets.map(async (target) => {
          const directText = [
            `📌 Olá, ${target.Nme_Colaborador}! ${actorName} realizou sua inscrição no treinamento ao vivo "${training.Nme_Titulo}" (${training.Tpo_Programa}).`,
            `🗓️ Data/Hora: ${whenStr}`,
            `📍 ${locationOrMeet}`,
            '✅ Acesse o Pontuall e clique em "Confirmar ciência" (a turma já está no seu calendário de escalas).',
          ].join('\n');

          await insertChatMessageDual({
            supabaseAdmin,
            companyId,
            senderId: auth.user.sub,
            senderName: actorName,
            senderRole: actorRow?.Tpo_Cargo || 'Gestor',
            senderAvatar: actorRow?.Des_Avatar_Url || '',
            recipientId: target.Idf_Colaborador,
            text: directText,
          });

          const targetEmail = resolveCollaboratorEmail(target);
          if (targetEmail) {
            const mail = buildWorkflowNotificationEmailHtml({
              recipientName: target.Nme_Colaborador,
              headline: `${actorName} inscreveu você em um treinamento ao vivo`,
              badge: 'Inscrição Realizada • Confirmar Ciência',
              bodyParagraphs: [
                `Você foi inscrito(a) por ${actorName} na turma "${training.Nme_Titulo}" (${training.Tpo_Programa}).`,
                'O compromisso já foi adicionado à sua escala no calendário. Acesse o Pontuall e clique em "Confirmar ciência" para confirmar que recebeu o aviso.',
              ],
              training,
              actionUrl: appUrl,
              actionLabel: 'Confirmar Ciência no Pontuall',
            });
            directMailMessages.push({
              to: targetEmail,
              subject: mail.subject,
              text: mail.text,
              html: mail.html,
            });
          }
        })
      );

      const emailStats = await sendMailBatchTracked(directMailMessages);
      const channelsUsed = emailStats.sent > 0 ? ['push', 'chat', 'email'] : ['push', 'chat'];

      return res.status(200).json({
        ok: true,
        fromServer: true,
        notifiedRecipientIds: targets.map((t) => t.Idf_Colaborador),
        channelsUsed,
        emailStats,
        message:
          emailStats.sent > 0
            ? `${targets.length} colaborador(es) notificado(s) via Push, Chat direto e E-mail.`
            : `${targets.length} colaborador(es) notificado(s) via Push e Chat direto. E-mail não enviado: ${emailStats.reason || 'verifique SMTP.'}`,
      });
    }

    return res.status(400).json({ ok: false, error: 'Tipo de evento de notificação não suportado.' });
  } catch (err) {
    console.error('[api/training/notify] Erro:', String(err?.message || 'Erro').slice(0, 150));
    return res.status(500).json({ ok: false, error: 'Erro interno ao enviar notificações.' });
  }
}
