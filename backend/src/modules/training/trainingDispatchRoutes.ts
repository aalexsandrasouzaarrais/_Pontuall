import { Router, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { supabaseAdmin } from '../../shared/supabase.js';
import {
  AuthenticatedRequest,
  getTrustedAppUrl,
  isUuid,
  isValidEmail,
  requireAuth,
  requireRole,
} from '../../shared/authSecurity.js';
import {
  buildDispatchCopy,
  buildDispatchEmailHtml,
  buildExecutiveSummaryEmailHtml,
  buildWorkflowNotificationEmailHtml,
  CollaboratorContactRow,
  DispatchChannel,
  EmailBatchStats,
  formatDateTimePtBr,
  insertChatMessageDual,
  insertNotificationsBatch,
  resolveCollaboratorEmail,
  resolveDirectLeaderIds,
  resolveTrainingAppUrl,
  sanitizeHttpUrl,
  sendMailBatchTracked,
  sendMailSafe,
  TrainingRowDto,
} from './services/trainingCommunicationService.js';

export const trainingDispatchRoutes = Router();

const trainingCommLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Muitas solicitações de comunicação de treinamento. Aguarde alguns minutos.' },
});

const SEAT_OCCUPYING_STATUSES = new Set([
  'pendente_lider',
  'confirmado',
  'presente',
  'noshow',
]);

function normalizeChannels(raw: unknown): DispatchChannel[] {
  const allowed = new Set<DispatchChannel>(['chat', 'email', 'push']);
  if (!Array.isArray(raw)) return ['chat', 'email', 'push'];
  const filtered = raw
    .map((c) => String(c || '').trim().toLowerCase() as DispatchChannel)
    .filter((c) => allowed.has(c));
  return filtered.length > 0 ? Array.from(new Set(filtered)) : ['chat', 'email', 'push'];
}

function isManagerialUser(user?: AuthenticatedRequest['authUser']): boolean {
  if (!user) return false;
  const perfil = String(user.perfil || '').toLowerCase();
  return (
    perfil === 'gestor' ||
    perfil === 'rh' ||
    perfil === 'admin' ||
    user.isMasterManager === true
  );
}

/**
 * POST /api/training/dispatch
 * Divulgacao multicanal (Chat + E-mail + Push) com recalculo de vagas em tempo real
 * e trava automatica ao zerar vagas ou encerrar janela de 15 dias.
 */
trainingDispatchRoutes.post(
  '/dispatch',
  trainingCommLimiter,
  requireRole('gestor', 'rh', 'admin'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const authUser = req.authUser;
      const companyId = authUser?.companyId;
      if (!authUser || !companyId || !isUuid(companyId)) {
        res.status(403).json({ ok: false, error: 'Usuário sem organização vinculada.' });
        return;
      }

      const perfilLower = String(authUser.perfil || '').toLowerCase();
      if (perfilLower === 'rh' || authUser.isMasterManager === true) {
        res.status(403).json({
          ok: false,
          error: 'Perfil RH possui acesso somente consulta e People Analytics em Treinamentos.',
        });
        return;
      }

      const trainingId = String(req.body?.trainingId || '').trim();
      if (!isUuid(trainingId)) {
        res.status(400).json({ ok: false, error: 'Identificador do treinamento inválido.' });
        return;
      }

      const channels = normalizeChannels(req.body?.channels);
      const targetDepartment =
        typeof req.body?.targetDepartment === 'string' ? req.body.targetDepartment.trim() : '';
      const targetEmployeeIds: string[] = Array.isArray(req.body?.targetEmployeeIds)
        ? req.body.targetEmployeeIds.filter((id: unknown) => isUuid(id))
        : [];
      const customNote =
        typeof req.body?.customNote === 'string' ? req.body.customNote.trim().slice(0, 300) : '';
      const chatAudience: 'public' | 'selected' =
        req.body?.chatAudience === 'selected' ? 'selected' : 'public';
      const rawChatChannelId =
        typeof req.body?.chatChannelId === 'string' ? req.body.chatChannelId.trim() : '';
      const safeChatChannelId = /^grupo_[a-zA-Z0-9_-]{3,64}$/.test(rawChatChannelId)
        ? rawChatChannelId
        : '';
      const safeChatChannelName =
        typeof req.body?.chatChannelName === 'string'
          ? req.body.chatChannelName.trim().slice(0, 80)
          : '';
      const safeChatMemberIds: string[] = Array.isArray(req.body?.chatMemberIds)
        ? req.body.chatMemberIds.filter((id: unknown): id is string => isUuid(id))
        : [];

      const { data: trainingData, error: trainingErr } = await supabaseAdmin
        .from('TAB_Treinamento')
        .select('*')
        .eq('Idf_Treinamento', trainingId)
        .eq('Idf_Empresa', companyId)
        .eq('Flg_Ativo', true)
        .maybeSingle();

      if (trainingErr) {
        res.status(500).json({ ok: false, error: 'Erro ao consultar treinamento.' });
        return;
      }
      if (!trainingData) {
        res.status(404).json({ ok: false, error: 'Treinamento não encontrado nesta organização.' });
        return;
      }

      const training = trainingData as TrainingRowDto;

      const { data: enrollmentsData, error: enrollErr } = await supabaseAdmin
        .from('TAB_Treinamento_Inscricao')
        .select('Idf_Inscricao, Tpo_Status')
        .eq('Idf_Treinamento', trainingId)
        .eq('Idf_Empresa', companyId);

      if (enrollErr) {
        res.status(500).json({ ok: false, error: 'Erro ao apurar vagas ocupadas da turma.' });
        return;
      }

      const occupiedSeats = (enrollmentsData || []).filter((item: any) =>
        SEAT_OCCUPYING_STATUSES.has(String(item.Tpo_Status || ''))
      ).length;

      const maxSeats = Math.max(0, Number(training.Num_Max_Vagas || 0));
      const remainingSeats = Math.max(0, maxSeats - occupiedSeats);
      const nowMs = Date.now();
      const startMs = new Date(training.Dta_Inicio).getTime();
      const regStartMs = new Date(training.Dta_Inicio_Inscricao).getTime();
      const regEndMs = new Date(training.Dta_Fim_Inscricao).getTime();

      if (training.Tpo_Status === 'cancelado' || training.Tpo_Status === 'encerrado') {
        res.status(409).json({
          ok: false,
          locked: true,
          remainingSeats,
          error: 'Turma encerrada ou cancelada. Divulgação travada.',
        });
        return;
      }

      if (remainingSeats <= 0 || training.Tpo_Status === 'lotado') {
        if (training.Tpo_Status === 'aberto') {
          await supabaseAdmin
            .from('TAB_Treinamento')
            .update({ Tpo_Status: 'lotado', Dta_Atualizacao: new Date().toISOString() })
            .eq('Idf_Treinamento', trainingId)
            .eq('Idf_Empresa', companyId);
        }

        res.status(409).json({
          ok: false,
          locked: true,
          remainingSeats: 0,
          error: 'Turma lotada (sem lista de espera). O botão Re-enviar foi travado automaticamente.',
        });
        return;
      }

      if (
        (Number.isFinite(startMs) && nowMs >= startMs) ||
        (Number.isFinite(regEndMs) && nowMs > regEndMs) ||
        (Number.isFinite(regStartMs) && nowMs < regStartMs)
      ) {
        res.status(409).json({
          ok: false,
          locked: true,
          remainingSeats,
          error: 'Janela de inscrição (15 dias) fora do prazo ou treinamento já iniciado.',
        });
        return;
      }

      // Carrega remetente e colaboradores ativos da mesma empresa
      const { data: senderRow } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Idf_Colaborador, Nme_Colaborador, Tpo_Cargo, Des_Avatar_Url')
        .eq('Idf_Colaborador', authUser.sub)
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
      const rawRecipients = (recipientsData || []) as CollaboratorContactRow[];
      const recipients =
        targetEmployeeIds.length > 0
          ? rawRecipients
          : rawRecipients.filter((r) => {
              const perfil = String(r.Tpo_Perfil || '').toLowerCase();
              return perfil !== 'rh' && perfil !== 'admin' && r.Flg_Gestor_Master !== true;
            });

      const appUrl = resolveTrainingAppUrl(getTrustedAppUrl());
      const copy = buildDispatchCopy({
        training,
        remainingSeats,
        appUrl,
        customNote,
      });

      const channelsSent: DispatchChannel[] = [];
      let emailStats: EmailBatchStats | undefined;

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
          ? Array.from(new Set([...safeChatMemberIds, authUser.sub].filter((id) => isUuid(id))))
          : ['__PUBLIC__'];

        const chatOk = await insertChatMessageDual({
          companyId,
          senderId: authUser.sub,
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
          .filter((item): item is { row: CollaboratorContactRow; email: string } => Boolean(item.email));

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
          Idf_Enviado_Por: authUser.sub,
          Tpo_Canais: channelsSent,
          Num_Vagas_Restantes_No_Envio: remainingSeats,
          Num_Destinatarios: recipients.length,
          Des_Mensagem: copy.chatCardText,
          Dta_Envio: nowIso,
        })
        .select('*')
        .maybeSingle();

      res.status(200).json({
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
    } catch (err: any) {
      console.error('[trainingDispatchRoutes] Erro em /dispatch:', err?.message || err);
      res.status(500).json({ ok: false, error: 'Erro interno ao divulgar treinamento.' });
    }
  }
);

/**
 * POST /api/training/notify
 * Dispara notificacoes (Push/Sino + Chat direto + E-mail) nos eventos:
 * - enrollment_requested (liderado pede inscricao -> lider)
 * - enrollment_decided (lider aprova ou reprova com justificativa -> liderado)
 * - direct_enrollment (lider/RH inscreve liderado -> Push + Chat direto + E-mail + Confirmar ciencia)
 */
trainingDispatchRoutes.post(
  '/notify',
  trainingCommLimiter,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const authUser = req.authUser;
      const companyId = authUser?.companyId;
      if (!authUser || !companyId || !isUuid(companyId)) {
        res.status(403).json({ ok: false, error: 'Usuário sem organização vinculada.' });
        return;
      }

      const eventType = String(req.body?.eventType || '').trim();
      const trainingId = String(req.body?.trainingId || '').trim();
      if (!isUuid(trainingId)) {
        res.status(400).json({ ok: false, error: 'Identificador do treinamento inválido.' });
        return;
      }

      const { data: trainingData, error: trainingErr } = await supabaseAdmin
        .from('TAB_Treinamento')
        .select('*')
        .eq('Idf_Treinamento', trainingId)
        .eq('Idf_Empresa', companyId)
        .maybeSingle();

      if (trainingErr || !trainingData) {
        res.status(404).json({ ok: false, error: 'Treinamento não encontrado nesta organização.' });
        return;
      }
      const training = trainingData as TrainingRowDto;
      const appUrl = getTrustedAppUrl();

      const { data: actorRow } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Idf_Colaborador, Nme_Colaborador, Tpo_Cargo, Des_Avatar_Url')
        .eq('Idf_Colaborador', authUser.sub)
        .maybeSingle();

      // 1. Liderado solicitou inscricao -> Notifica lider direto
      if (eventType === 'enrollment_requested') {
        const targetEmployeeId = isUuid(req.body?.employeeId)
          ? String(req.body.employeeId).trim()
          : authUser.sub;

        if (targetEmployeeId !== authUser.sub && !isManagerialUser(authUser)) {
          res.status(403).json({ ok: false, error: 'Sem permissão para solicitar em nome de outro colaborador.' });
          return;
        }

        const { data: empRow } = await supabaseAdmin
          .from('TAB_Colaborador')
          .select('Idf_Colaborador, Nme_Colaborador, Tpo_Cargo, Des_Departamento')
          .eq('Idf_Colaborador', targetEmployeeId)
          .eq('Idf_Empresa', companyId)
          .maybeSingle();

        const leaders = await resolveDirectLeaderIds(targetEmployeeId, companyId);
        const empName = empRow?.Nme_Colaborador || actorRow?.Nme_Colaborador || 'Colaborador(a)';
        const whenStr = formatDateTimePtBr(training.Dta_Inicio);
        const title = `📋 Aprovação de Treinamento: ${empName}`;
        const message = `${empName} solicitou inscrição em "${training.Nme_Titulo}" para ${whenStr}. Acesse para aprovar ou reprovar com justificativa.`;

        await insertNotificationsBatch({
          recipientIds: leaders.map((l) => l.Idf_Colaborador),
          title,
          message,
          actionRequired: true,
        });

        const leaderMailMessages = leaders
          .map((leader) => ({ leader, email: resolveCollaboratorEmail(leader) }))
          .filter((item): item is { leader: CollaboratorContactRow; email: string } => Boolean(item.email))
          .map(({ leader, email }) => {
            const mail = buildWorkflowNotificationEmailHtml({
              recipientName: leader.Nme_Colaborador,
              headline: `Solicitação de inscrição aguardando sua decisão`,
              badge: 'Aprovação do Líder',
              bodyParagraphs: [
                `${empName} (${empRow?.Tpo_Cargo || 'Colaborador'} — ${empRow?.Des_Departamento || 'Equipe'}) solicitou participação no treinamento ao vivo "${training.Nme_Titulo}".`,
                `Como líder direto, acesse o Pontuall para aprovar a vaga ou reprovar informando uma justificativa obrigatória.`,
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

        const emailStats = await sendMailBatchTracked(leaderMailMessages);
        const channelsUsed: DispatchChannel[] = emailStats.sent > 0 ? ['push', 'email'] : ['push'];

        res.status(200).json({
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
        return;
      }

      // 2. Lider aprovou ou reprovou com justificativa -> Notifica liderado
      if (eventType === 'enrollment_decided') {
        if (!isManagerialUser(authUser)) {
          res.status(403).json({ ok: false, error: 'Apenas líderes ou RH podem decidir inscrições.' });
          return;
        }

        const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
        const justification = String(req.body?.justification || '').trim();
        const employeeId = String(req.body?.employeeId || '').trim();

        if (!isUuid(employeeId)) {
          res.status(400).json({ ok: false, error: 'Colaborador de destino inválido.' });
          return;
        }
        if (decision === 'rejected' && justification.length < 3) {
          res.status(400).json({
            ok: false,
            error: 'A justificativa é obrigatória ao reprovar uma inscrição.',
          });
          return;
        }

        const { data: targetEmp } = await supabaseAdmin
          .from('TAB_Colaborador')
          .select('Idf_Colaborador, Nme_Colaborador, Eml_Corporativo, Eml_Secundario')
          .eq('Idf_Colaborador', employeeId)
          .eq('Idf_Empresa', companyId)
          .maybeSingle();

        if (!targetEmp) {
          res.status(404).json({ ok: false, error: 'Colaborador não encontrado nesta organização.' });
          return;
        }

        const whenStr = formatDateTimePtBr(training.Dta_Inicio);
        const meetSafe = sanitizeHttpUrl(training.Url_Meet);
        const isApproved = decision === 'approved';
        const leaderName = actorRow?.Nme_Colaborador || 'Seu líder';

        const title = isApproved
          ? `✅ Inscrição aprovada: ${training.Nme_Titulo}`
          : `❌ Inscrição não aprovada: ${training.Nme_Titulo}`;

        const message = isApproved
          ? `${leaderName} aprovou sua participação em "${training.Nme_Titulo}" (${whenStr}). ${
              training.Tpo_Modalidade === 'meet_ao_vivo'
                ? 'O link do Google Meet já foi adicionado à sua escala no calendário.'
                : `Local: ${training.Des_Local || 'Presencial'} (já incluído na sua escala).`
            }`
          : `${leaderName} reprovou sua solicitação para "${training.Nme_Titulo}". Justificativa: ${justification}`;

        await insertNotificationsBatch({
          recipientIds: [targetEmp.Idf_Colaborador],
          title,
          message,
          actionRequired: isApproved,
        });

        const targetEmail = resolveCollaboratorEmail(targetEmp as CollaboratorContactRow);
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
                        `${leaderName} aprovou sua participação no treinamento "${training.Nme_Titulo}".`,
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
        const channelsUsed: DispatchChannel[] = emailStats.sent > 0 ? ['push', 'email'] : ['push'];

        res.status(200).json({
          ok: true,
          fromServer: true,
          notifiedRecipientIds: [targetEmp.Idf_Colaborador],
          channelsUsed,
          emailStats,
          message: 'Colaborador notificado sobre a decisão.',
        });
        return;
      }

      // 3. Lider/RH inscreve liderado diretamente -> Push + Chat direto + E-mail + Confirmar ciencia
      if (eventType === 'direct_enrollment') {
        if (!isManagerialUser(authUser)) {
          res.status(403).json({ ok: false, error: 'Apenas líderes ou RH podem realizar inscrição direta.' });
          return;
        }

        const rawIds: string[] = [];
        if (isUuid(req.body?.employeeId)) rawIds.push(String(req.body.employeeId).trim());
        if (Array.isArray(req.body?.employeeIds)) {
          for (const id of req.body.employeeIds) {
            if (isUuid(id)) rawIds.push(String(id).trim());
          }
        }
        const targetIds = Array.from(new Set(rawIds));
        if (targetIds.length === 0) {
          res.status(400).json({ ok: false, error: 'Informe ao menos um colaborador válido.' });
          return;
        }

        // Garante Flg_Ciente_Colaborador = false quando solicitado para exigir o clique em "Confirmar ciencia"
        const enrollmentId = isUuid(req.body?.enrollmentId) ? String(req.body.enrollmentId).trim() : '';
        if (enrollmentId && req.body?.resetAcknowledgment !== false) {
          await supabaseAdmin
            .from('TAB_Treinamento_Inscricao')
            .update({ Flg_Ciente_Colaborador: false })
            .eq('Idf_Inscricao', enrollmentId)
            .eq('Idf_Empresa', companyId);
        } else if (req.body?.resetAcknowledgment !== false) {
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

        const targets = (targetsData || []) as CollaboratorContactRow[];
        const actorName = actorRow?.Nme_Colaborador || 'Gestão / RH';
        const whenStr = formatDateTimePtBr(training.Dta_Inicio);
        const meetSafe = sanitizeHttpUrl(training.Url_Meet);
        const locationOrMeet =
          training.Tpo_Modalidade === 'meet_ao_vivo'
            ? `Google Meet${meetSafe ? `: ${meetSafe}` : ' (link disponível na sua escala)'}`
            : `Local presencial: ${training.Des_Local || 'A confirmar'}`;

        const pushTitle = `📌 Você foi inscrito(a): ${training.Nme_Titulo}`;
        const pushMessage = `${actorName} inscreveu você no treinamento "${training.Nme_Titulo}" em ${whenStr}. ${locationOrMeet}. Acesse o Pontuall e clique em "Confirmar ciência".`;

        await insertNotificationsBatch({
          recipientIds: targets.map((t) => t.Idf_Colaborador),
          title: pushTitle,
          message: pushMessage,
          actionRequired: true,
        });

        const directMailMessages: Array<{
          to: string;
          subject: string;
          text: string;
          html: string;
        }> = [];

        await Promise.allSettled(
          targets.map(async (target) => {
            const directText = [
              `📌 Olá, ${target.Nme_Colaborador}! ${actorName} realizou sua inscrição no treinamento "${training.Nme_Titulo}".`,
              `🗓️ Data/Hora: ${whenStr}`,
              `📍 ${locationOrMeet}`,
              `✅ Acesse o Pontuall e clique em "Confirmar ciência" (a turma já está no seu calendário de escalas).`,
            ].join('\n');

            await insertChatMessageDual({
              companyId,
              senderId: authUser.sub,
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
                  `Você foi inscrito(a) por ${actorName} na turma "${training.Nme_Titulo}".`,
                  `O compromisso já foi adicionado à sua escala no calendário. Acesse o Pontuall e clique em "Confirmar ciência" para confirmar que recebeu o aviso.`,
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
        const channelsUsed: DispatchChannel[] = emailStats.sent > 0 ? ['push', 'chat', 'email'] : ['push', 'chat'];

        res.status(200).json({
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
        return;
      }

      res.status(400).json({ ok: false, error: 'Tipo de evento de notificação não suportado.' });
    } catch (err: any) {
      console.error('[trainingDispatchRoutes] Erro em /notify:', err?.message || err);
      res.status(500).json({ ok: false, error: 'Erro interno ao enviar notificações.' });
    }
  }
);

/**
 * POST /api/training/acknowledge
 * Colaborador confirma ciencia de inscricao realizada pelo lider/RH.
 */
trainingDispatchRoutes.post(
  '/acknowledge',
  trainingCommLimiter,
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const authUser = req.authUser;
      const companyId = authUser?.companyId;
      if (!authUser || !companyId || !isUuid(companyId)) {
        res.status(403).json({ ok: false, error: 'Usuário sem organização vinculada.' });
        return;
      }

      const enrollmentId = String(req.body?.enrollmentId || '').trim();
      if (!isUuid(enrollmentId)) {
        res.status(400).json({ ok: false, error: 'Identificador da inscrição inválido.' });
        return;
      }

      const { data: enrollment, error: fetchErr } = await supabaseAdmin
        .from('TAB_Treinamento_Inscricao')
        .select('Idf_Inscricao, Idf_Empresa, Idf_Treinamento, Idf_Colaborador, Idf_Inscrito_Por, Flg_Ciente_Colaborador')
        .eq('Idf_Inscricao', enrollmentId)
        .eq('Idf_Empresa', companyId)
        .maybeSingle();

      if (fetchErr || !enrollment) {
        res.status(404).json({ ok: false, error: 'Inscrição não encontrada nesta organização.' });
        return;
      }

      if (enrollment.Idf_Colaborador !== authUser.sub) {
        res.status(403).json({ ok: false, error: 'Apenas o próprio colaborador inscrito pode confirmar ciência.' });
        return;
      }

      const { error: updateErr } = await supabaseAdmin
        .from('TAB_Treinamento_Inscricao')
        .update({ Flg_Ciente_Colaborador: true })
        .eq('Idf_Inscricao', enrollmentId)
        .eq('Idf_Empresa', companyId);

      if (updateErr) {
        res.status(500).json({ ok: false, error: 'Falha ao registrar confirmação de ciência.' });
        return;
      }

      if (
        enrollment.Idf_Inscrito_Por &&
        isUuid(enrollment.Idf_Inscrito_Por) &&
        enrollment.Idf_Inscrito_Por !== authUser.sub
      ) {
        const [{ data: empRow }, { data: trRow }] = await Promise.all([
          supabaseAdmin
            .from('TAB_Colaborador')
            .select('Nme_Colaborador')
            .eq('Idf_Colaborador', authUser.sub)
            .maybeSingle(),
          supabaseAdmin
            .from('TAB_Treinamento')
            .select('Nme_Titulo')
            .eq('Idf_Treinamento', enrollment.Idf_Treinamento)
            .maybeSingle(),
        ]);

        await insertNotificationsBatch({
          recipientIds: [enrollment.Idf_Inscrito_Por],
          title: `👍 Ciência confirmada: ${empRow?.Nme_Colaborador || 'Colaborador'}`,
          message: `${empRow?.Nme_Colaborador || 'O colaborador'} confirmou ciência da inscrição no treinamento "${trRow?.Nme_Titulo || 'Treinamento'}".`,
          actionRequired: false,
        });
      }

      res.status(200).json({
        ok: true,
        fromServer: true,
        enrollmentId,
        employeeAcknowledged: true,
      });
    } catch (err: any) {
      console.error('[trainingDispatchRoutes] Erro em /acknowledge:', err?.message || err);
      res.status(500).json({ ok: false, error: 'Erro interno ao confirmar ciência.' });
    }
  }
);

/**
 * POST /api/training/executive-summary
 * Envia o resumo executivo de People Analytics por e-mail para destinatarios da Diretoria.
 */
trainingDispatchRoutes.post(
  '/executive-summary',
  trainingCommLimiter,
  requireRole('gestor', 'rh', 'admin'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const authUser = req.authUser;
      const companyId = authUser?.companyId;
      if (!authUser || !companyId || !isUuid(companyId)) {
        res.status(403).json({ ok: false, error: 'Usuário sem organização vinculada.' });
        return;
      }

      const rawRecipients = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
      const recipients: string[] = Array.from(
        new Set<string>(
          rawRecipients
            .map((e: unknown) => String(e || '').trim().toLowerCase())
            .filter((e: string) => isValidEmail(e))
        )
      ).slice(0, 15);

      if (recipients.length === 0) {
        res.status(400).json({ ok: false, error: 'Informe ao menos um e-mail válido da Diretoria.' });
        return;
      }

      const { data: senderRow } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Nme_Colaborador')
        .eq('Idf_Colaborador', authUser.sub)
        .maybeSingle();

      const kpis = req.body?.kpis || {};
      const topDepartments = Array.isArray(req.body?.topDepartments) ? req.body.topDepartments : [];

      const mail = buildExecutiveSummaryEmailHtml({
        senderName: senderRow?.Nme_Colaborador || 'RH / Gestão',
        periodLabel: String(req.body?.periodLabel || 'Período Atual').slice(0, 120),
        departmentLabel: String(req.body?.departmentLabel || 'Todas as Filiais').slice(0, 120),
        programLabel: String(req.body?.programLabel || 'Todos').slice(0, 80),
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
        res.status(200).json({
          ok: true,
          sent: false,
          simulated: true,
          recipientCount: recipients.length,
          message: 'SMTP não configurado neste servidor — resumo executivo validado em modo de simulação.',
        });
        return;
      }

      if (!sendRes.sent) {
        res.status(200).json({
          ok: false,
          sent: false,
          simulated: false,
          recipientCount: recipients.length,
          errorCode: sendRes.errorCode,
          error:
            sendRes.errorMessage ||
            `Falha ao enviar e-mail pelo SMTP${sendRes.errorCode ? ` (${sendRes.errorCode})` : ''}.`,
        });
        return;
      }

      res.status(200).json({
        ok: true,
        sent: true,
        simulated: false,
        recipientCount: recipients.length,
        message: `Relatório executivo enviado para ${recipients.length} destinatário(s).`,
      });
    } catch (err: any) {
      console.error('[trainingDispatchRoutes] Erro em /executive-summary:', err?.message || err);
      res.status(500).json({ ok: false, error: 'Erro interno ao enviar relatório executivo.' });
    }
  }
);
