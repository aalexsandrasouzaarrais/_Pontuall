import {
  applyCorsHeaders,
  authorizeManagerOrRh,
  checkRateLimit,
  getSupabaseAdmin,
  getTrustedAppUrl,
  isUuid,
  safeParseJsonBody,
} from '../auth/_security.js';
import {
  buildDispatchCopy,
  buildDispatchEmailHtml,
  insertChatMessageDual,
  insertNotificationsBatch,
  normalizeChannels,
  resolveCollaboratorEmail,
  resolveTrainingAppUrl,
  SEAT_OCCUPYING_STATUSES,
  sendMailBatchTracked,
  sendMailSafe,
} from './_trainingMail.js';

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'training-dispatch', 60)) {
    return res.status(429).json({ ok: false, error: 'Muitas requisições. Tente novamente em instantes.' });
  }

  const auth = await authorizeManagerOrRh(req);
  if (auth.status !== 200) {
    return res.status(auth.status).json({ ok: false, error: auth.error });
  }

  const perfilLower = String(auth.user?.perfil || '').toLowerCase();
  if (perfilLower === 'rh' || auth.user?.isMasterManager === true) {
    return res.status(403).json({
      ok: false,
      error: 'Perfil RH possui acesso somente consulta e People Analytics em Treinamentos.',
    });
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
  const trainingId = String(body.trainingId || '').trim();
  if (!isUuid(trainingId)) {
    return res.status(400).json({ ok: false, error: 'Identificador do treinamento inválido.' });
  }

  try {
    const channels = normalizeChannels(body.channels);
    const targetDepartment =
      typeof body.targetDepartment === 'string' ? body.targetDepartment.trim() : '';
    const targetEmployeeIds = Array.isArray(body.targetEmployeeIds)
      ? body.targetEmployeeIds.filter((id) => isUuid(id))
      : [];
    const customNote =
      typeof body.customNote === 'string' ? body.customNote.trim().slice(0, 300) : '';
    const chatAudience = body.chatAudience === 'selected' ? 'selected' : 'public';
    const rawChatChannelId =
      typeof body.chatChannelId === 'string' ? body.chatChannelId.trim() : '';
    const safeChatChannelId = /^grupo_[a-zA-Z0-9_-]{3,64}$/.test(rawChatChannelId)
      ? rawChatChannelId
      : '';
    const safeChatChannelName =
      typeof body.chatChannelName === 'string' ? body.chatChannelName.trim().slice(0, 80) : '';
    const safeChatMemberIds = Array.isArray(body.chatMemberIds)
      ? body.chatMemberIds.filter((id) => isUuid(id))
      : [];

    const { data: training, error: trainingErr } = await supabaseAdmin
      .from('TAB_Treinamento')
      .select('*')
      .eq('Idf_Treinamento', trainingId)
      .eq('Idf_Empresa', companyId)
      .eq('Flg_Ativo', true)
      .maybeSingle();

    if (trainingErr) {
      return res.status(500).json({ ok: false, error: 'Erro ao consultar treinamento.' });
    }
    if (!training) {
      return res.status(404).json({ ok: false, error: 'Treinamento não encontrado nesta organização.' });
    }

    const { data: enrollmentsData, error: enrollErr } = await supabaseAdmin
      .from('TAB_Treinamento_Inscricao')
      .select('Idf_Inscricao, Tpo_Status')
      .eq('Idf_Treinamento', trainingId)
      .eq('Idf_Empresa', companyId);

    if (enrollErr) {
      return res.status(500).json({ ok: false, error: 'Erro ao apurar vagas ocupadas da turma.' });
    }

    const occupiedSeats = (enrollmentsData || []).filter((item) =>
      SEAT_OCCUPYING_STATUSES.has(String(item.Tpo_Status || ''))
    ).length;

    const maxSeats = Math.max(0, Number(training.Num_Max_Vagas || 0));
    const remainingSeats = Math.max(0, maxSeats - occupiedSeats);
    const nowMs = Date.now();
    const startMs = new Date(training.Dta_Inicio).getTime();
    const regStartMs = new Date(training.Dta_Inicio_Inscricao).getTime();
    const regEndMs = new Date(training.Dta_Fim_Inscricao).getTime();

    if (training.Tpo_Status === 'cancelado' || training.Tpo_Status === 'encerrado') {
      return res.status(409).json({
        ok: false,
        locked: true,
        remainingSeats,
        error: 'Turma encerrada ou cancelada. Divulgação travada.',
      });
    }

    if (remainingSeats <= 0 || training.Tpo_Status === 'lotado') {
      if (training.Tpo_Status === 'aberto') {
        await supabaseAdmin
          .from('TAB_Treinamento')
          .update({ Tpo_Status: 'lotado', Dta_Atualizacao: new Date().toISOString() })
          .eq('Idf_Treinamento', trainingId)
          .eq('Idf_Empresa', companyId);
      }
      return res.status(409).json({
        ok: false,
        locked: true,
        remainingSeats: 0,
        error: 'Turma lotada (sem lista de espera). O botão Re-enviar foi travado automaticamente.',
      });
    }

    if (
      (Number.isFinite(startMs) && nowMs >= startMs) ||
      (Number.isFinite(regEndMs) && nowMs > regEndMs) ||
      (Number.isFinite(regStartMs) && nowMs < regStartMs)
    ) {
      return res.status(409).json({
        ok: false,
        locked: true,
        remainingSeats,
        error: 'Janela de inscrição (15 dias) fora do prazo ou treinamento já iniciado.',
      });
    }

    const { data: senderRow } = await supabaseAdmin
      .from('TAB_Colaborador')
      .select('Idf_Colaborador, Nme_Colaborador, Tpo_Cargo, Des_Avatar_Url')
      .eq('Idf_Colaborador', auth.user.sub)
      .maybeSingle();

    let colabQuery = supabaseAdmin
      .from('TAB_Colaborador')
      .select('Idf_Colaborador, Nme_Colaborador, Eml_Corporativo, Eml_Secundario, Tpo_Cargo, Des_Departamento, Tpo_Perfil, Flg_Gestor_Master')
      .eq('Idf_Empresa', companyId)
      .eq('Flg_Ativo', true);

    if (targetEmployeeIds.length > 0) {
      colabQuery = colabQuery.in('Idf_Colaborador', targetEmployeeIds);
    } else if (targetDepartment && targetDepartment !== 'all') {
      colabQuery = colabQuery.eq('Des_Departamento', targetDepartment);
    }

    const { data: recipientsData } = await colabQuery;
    const rawRecipients = recipientsData || [];
    const recipients =
      targetEmployeeIds.length > 0
        ? rawRecipients
        : rawRecipients.filter((r) => {
            const perfil = String(r?.Tpo_Perfil || '').toLowerCase();
            return perfil !== 'rh' && perfil !== 'admin' && r?.Flg_Gestor_Master !== true;
          });

    const appUrl = resolveTrainingAppUrl(getTrustedAppUrl());
    const copy = buildDispatchCopy({ training, remainingSeats, appUrl, customNote });
    const channelsSent = [];
    let emailStats;

    if (channels.includes('chat')) {
      const isRestrictedChat = chatAudience === 'selected';
      const fallbackGroupId = `grupo_treino_${trainingId.replace(/-/g, '').slice(0, 12)}`;
      const resolvedChannelId = isRestrictedChat
        ? safeChatChannelId || fallbackGroupId
        : 'grupo_treinamentos';
      const resolvedChannelName = isRestrictedChat
        ? safeChatChannelName || `Treino: ${String(training.Nme_Titulo || 'Turma')}`.slice(0, 60)
        : 'Treinamentos Ao Vivo';
      const resolvedChannelDesc = isRestrictedChat
        ? `Grupo restrito do treinamento ${String(training.Nme_Titulo || '')}`.trim().slice(0, 140)
        : 'Divulgação de turmas de treinamento';
      const resolvedChannelMembers = isRestrictedChat
        ? Array.from(new Set([...safeChatMemberIds, auth.user.sub].filter((id) => isUuid(id))))
        : ['__PUBLIC__'];

      const chatOk = await insertChatMessageDual({
        supabaseAdmin,
        companyId,
        senderId: auth.user.sub,
        senderName: senderRow?.Nme_Colaborador || 'Gestão / RH',
        senderRole: senderRow?.Tpo_Cargo || 'RH',
        senderAvatar: senderRow?.Des_Avatar_Url || '',
        recipientId: null,
        text: copy.chatCardText,
        channelId: resolvedChannelId,
        channelName: resolvedChannelName,
        channelDesc: resolvedChannelDesc,
        channelMembers: resolvedChannelMembers,
      });
      if (chatOk) channelsSent.push('chat');
    }

    if (channels.includes('push')) {
      await insertNotificationsBatch({
        supabaseAdmin,
        recipientIds: recipients.map((r) => r.Idf_Colaborador),
        title: copy.pushTitle,
        message: copy.pushBody,
        actionRequired: true,
      });
      channelsSent.push('push');
    }

    if (channels.includes('email')) {
      const emailTargets = recipients
        .map((r) => ({ row: r, email: resolveCollaboratorEmail(r) }))
        .filter((item) => Boolean(item.email));

      if (emailTargets.length <= 10) {
        emailStats = await sendMailBatchTracked(
          emailTargets.map(({ row, email }) => {
            const mail = buildDispatchEmailHtml({
              recipientName: row.Nme_Colaborador,
              training,
              remainingSeats,
              appUrl,
              customNote,
            });
            return {
              to: email,
              subject: mail.subject,
              text: mail.text,
              html: mail.html,
            };
          })
        );
      } else {
        const sampleMail = buildDispatchEmailHtml({
          recipientName: 'Equipe',
          training,
          remainingSeats,
          appUrl,
          customNote,
        });
        const bccRes = await sendMailSafe({
          to: [],
          bcc: emailTargets.map((item) => item.email),
          subject: sampleMail.subject,
          text: sampleMail.text,
          html: sampleMail.html,
        });
        emailStats = bccRes.sent
          ? { attempted: emailTargets.length, sent: emailTargets.length, failed: 0, simulated: false }
          : {
              attempted: emailTargets.length,
              sent: 0,
              failed: emailTargets.length,
              simulated: Boolean(bccRes.simulated),
              reason: bccRes.simulated
                ? 'Variáveis SMTP (EMAIL_USER / EMAIL_PASS) não configuradas no servidor.'
                : bccRes.errorMessage ||
                  `Falha ao enviar e-mail pelo SMTP${bccRes.errorCode ? ` (${bccRes.errorCode})` : ''}.`,
            };
      }

      if (emailStats.sent > 0) {
        channelsSent.push('email');
      }
    }

    const nowIso = new Date().toISOString();
    const { data: dispatchInserted } = await supabaseAdmin
      .from('TAB_Treinamento_Disparo')
      .insert({
        Idf_Empresa: companyId,
        Idf_Treinamento: trainingId,
        Idf_Enviado_Por: auth.user.sub,
        Tpo_Canais: channelsSent,
        Num_Vagas_Restantes_No_Envio: remainingSeats,
        Num_Destinatarios: recipients.length,
        Des_Mensagem: copy.chatCardText,
        Dta_Envio: nowIso,
      })
      .select('*')
      .maybeSingle();

    return res.status(200).json({
      ok: true,
      fromServer: true,
      remainingSeats,
      recipientCount: recipients.length,
      channelsSent,
      ...(emailStats ? { emailStats } : {}),
      dispatch: dispatchInserted
        ? {
            id: dispatchInserted.Idf_Disparo,
            companyId: dispatchInserted.Idf_Empresa,
            trainingId: dispatchInserted.Idf_Treinamento,
            sentById: dispatchInserted.Idf_Enviado_Por,
            sentByName: senderRow?.Nme_Colaborador || 'Gestão / RH',
            channels: Array.isArray(dispatchInserted.Tpo_Canais)
              ? dispatchInserted.Tpo_Canais
              : channelsSent,
            remainingSeatsAtDispatch: dispatchInserted.Num_Vagas_Restantes_No_Envio,
            recipientCount: dispatchInserted.Num_Destinatarios,
            message: dispatchInserted.Des_Mensagem,
            sentAt: dispatchInserted.Dta_Envio,
          }
        : undefined,
      message:
        emailStats && emailStats.sent === 0 && emailStats.reason
          ? `Divulgação enviada (${copy.seatsSummary}), mas o e-mail não foi disparado: ${emailStats.reason}`
          : emailStats && emailStats.failed > 0 && emailStats.reason
          ? `Divulgação enviada (${copy.seatsSummary}), mas com aviso no e-mail: ${emailStats.reason}`
          : `Divulgação enviada (${copy.seatsSummary}).`,
    });
  } catch (err) {
    console.error('[api/training/dispatch] Erro:', String(err?.message || 'Erro').slice(0, 150));
    return res.status(500).json({ ok: false, error: 'Erro interno ao divulgar treinamento.' });
  }
}
