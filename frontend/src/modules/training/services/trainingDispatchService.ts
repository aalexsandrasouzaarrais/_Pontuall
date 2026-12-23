import { supabase } from '@/shared/services/supabase';
import { safeStorage } from '@/shared/utils/safeStorage';
import {
  PUBLIC_CHANNEL_MEMBER_TOKEN,
  saveChannelMetaToSupabase,
  sendChatMessageToSupabase,
  getScopedChatChannel,
  getScopedDirectChannel,
} from '@/shared/utils/chatUtils';
import { showPwaNotificationOrFallback } from '@/shared/services/webPushService';
import { filterTrainingBroadcastRecipients } from '@/modules/notifications/domain/notificationRoutingDomain';
import type { Employee } from '@/types';
import type {
  Training,
  TrainingDispatch,
  TrainingDispatchChannel,
  TrainingEnrollment,
  TrainingPenalty,
} from '../types/training';
import type {
  ExecutiveSummaryEmailRequest,
  ManagerEmployeeLink,
  TrainingDispatchResponse,
  TrainingEmailStats,
  TrainingNotificationResponse,
} from '../types/trainingDispatchAnalytics';
import {
  buildTrainingDispatchCopy,
  evaluateDispatchEligibility,
  isPendingAcknowledgmentVisible,
  resolveTrainingAppUrl,
} from '../domain/dispatchRules';

function isUuid(value?: string | null): boolean {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

function isMissingRelationError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

async function resolveClientAuthToken(): Promise<string | null> {
  const localToken = safeStorage.getItem('pontual_auth_token');
  if (localToken) return localToken;

  try {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.access_token) {
      return data.session.access_token;
    }
  } catch {}

  return null;
}

function buildTrainingApiEndpoints(action: string): string[] {
  const backendBase = (
    import.meta.env.VITE_BACKEND_URL ||
    import.meta.env.VITE_API_URL ||
    ''
  ).replace(/\/+$/, '');
  const cleanAction = action.replace(/^\/+/, '');

  return [
    ...(backendBase ? [`${backendBase}/api/training/${cleanAction}`] : []),
    `/api/training/${cleanAction}`,
    ...(import.meta.env.DEV ? [`http://localhost:5000/api/training/${cleanAction}`] : []),
  ];
}

async function callTrainingApi<T extends { ok?: boolean; error?: string; locked?: boolean }>(
  action: string,
  body: Record<string, unknown>
): Promise<{ reached: boolean; status: number; data?: T }> {
  const token = await resolveClientAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  for (const endpoint of buildTrainingApiEndpoints(action)) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify(body),
      });

      const json = (await response.json().catch(() => null)) as T | null;

      if (response.ok && json) {
        return { reached: true, status: response.status, data: json };
      }

      // Erros de negocio / autorizacao / conflito (nao fazer fallback silencioso se servidor respondeu)
      if ([400, 401, 403, 404, 409, 429].includes(response.status) && json) {
        return { reached: true, status: response.status, data: json };
      }
    } catch {
      // Tenta proximo endpoint configurado
    }
  }

  return { reached: false, status: 0 };
}

function parseMandatoryRoles(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item || '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item || '').trim()).filter(Boolean);
      }
    } catch {
      return [];
    }
  }
  return [];
}

function parseChannels(raw: unknown): TrainingDispatchChannel[] {
  const valid = new Set<TrainingDispatchChannel>(['chat', 'email', 'push']);
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string' && raw.trim().startsWith('[')
    ? (() => {
        try {
          return JSON.parse(raw);
        } catch {
          return [];
        }
      })()
    : [];
  const filtered = (arr as unknown[])
    .map((c) => String(c || '').trim().toLowerCase() as TrainingDispatchChannel)
    .filter((c) => valid.has(c));
  return filtered.length > 0 ? filtered : ['chat', 'email'];
}

export function mapRowToTraining(row: any): Training {
  return {
    id: row.Idf_Treinamento,
    companyId: row.Idf_Empresa,
    createdById: row.Idf_Criado_Por ?? null,
    title: row.Nme_Titulo || 'Treinamento',
    description: row.Des_Descricao || '',
    program: row.Tpo_Programa || 'MoveOn',
    modality: row.Tpo_Modalidade || 'meet_ao_vivo',
    meetUrl: row.Url_Meet || undefined,
    meetRoomCode: row.Cod_Meet_Room ?? null,
    location: row.Des_Local || undefined,
    startAt: row.Dta_Inicio,
    endAt: row.Dta_Fim,
    enrollmentStartAt: row.Dta_Inicio_Inscricao,
    enrollmentEndAt: row.Dta_Fim_Inscricao,
    maxSeats: Number(row.Num_Max_Vagas || 0),
    minAttendancePercent: Number(row.Num_Percentual_Minimo_Presenca || 80),
    isMandatory: Boolean(row.Flg_Obrigatorio),
    mandatoryRoles: parseMandatoryRoles(row.Des_Cargos_Obrigatorios_Json),
    status: row.Tpo_Status || 'aberto',
    active: row.Flg_Ativo !== false,
    createdAt: row.Dta_Cadastro,
    updatedAt: row.Dta_Atualizacao,
  };
}

export function mapRowToEnrollment(row: any): TrainingEnrollment {
  return {
    id: row.Idf_Inscricao,
    companyId: row.Idf_Empresa,
    trainingId: row.Idf_Treinamento,
    employeeId: row.Idf_Colaborador,
    linkedShiftId: row.Idf_Turno_Vinculado ?? null,
    enrolledById: row.Idf_Inscrito_Por ?? null,
    leaderApproverId: row.Idf_Lider_Aprovador ?? null,
    status: row.Tpo_Status || 'pendente_lider',
    watchedMinutes: Number(row.Num_Minutos_Assistidos || 0),
    watchedPercent: Number(row.Num_Percentual_Assistido || 0),
    attendanceOrigin: row.Tpo_Origem_Presenca ?? null,
    leaderJustification: row.Des_Justificativa_Lider || undefined,
    absenceJustification: row.Des_Justificativa_Ausencia || undefined,
    employeeAcknowledged: Boolean(row.Flg_Ciente_Colaborador),
    enrolledAt: row.Dta_Inscricao,
    decidedAt: row.Dta_Decisao ?? null,
    attendanceEvaluatedAt: row.Dta_Presenca_Apurada ?? null,
  };
}

export function mapRowToPenalty(row: any): TrainingPenalty {
  return {
    id: row.Idf_Penalidade,
    companyId: row.Idf_Empresa,
    employeeId: row.Idf_Colaborador,
    originEnrollmentId: row.Idf_Inscricao_Origem ?? null,
    accumulatedNoShows: Number(row.Num_Faltas_Acumuladas || 0),
    remainingBlockedTrainings: Number(row.Num_Treinamentos_Suspensos_Restantes || 0),
    reason: row.Des_Motivo || undefined,
    recordedAt: row.Dta_Registro,
  };
}

export function mapRowToDispatch(row: any, senderName?: string): TrainingDispatch {
  return {
    id: row.Idf_Disparo,
    companyId: row.Idf_Empresa,
    trainingId: row.Idf_Treinamento,
    sentById: row.Idf_Enviado_Por ?? null,
    sentByName: senderName,
    channels: parseChannels(row.Tpo_Canais),
    remainingSeatsAtDispatch: Number(row.Num_Vagas_Restantes_No_Envio || 0),
    recipientCount: Number(row.Num_Destinatarios || 0),
    message: row.Des_Mensagem || undefined,
    sentAt: row.Dta_Envio,
  };
}

export interface TrainingAnalyticsDataset {
  tablesReady: boolean;
  trainings: Training[];
  enrollments: TrainingEnrollment[];
  penalties: TrainingPenalty[];
  dispatches: TrainingDispatch[];
  managerLinks: ManagerEmployeeLink[];
}

export async function getTrainingAnalyticsDatasetSupabase(
  companyId?: string | null
): Promise<TrainingAnalyticsDataset> {
  if (!companyId || !isUuid(companyId)) {
    return {
      tablesReady: false,
      trainings: [],
      enrollments: [],
      penalties: [],
      dispatches: [],
      managerLinks: [],
    };
  }

  try {
    const [trainingsRes, enrollmentsRes, penaltiesRes, dispatchesRes, linksRes] =
      await Promise.all([
        supabase
          .from('TAB_Treinamento')
          .select('*')
          .eq('Idf_Empresa', companyId)
          .eq('Flg_Ativo', true)
          .order('Dta_Inicio', { ascending: false }),
        supabase
          .from('TAB_Treinamento_Inscricao')
          .select('*')
          .eq('Idf_Empresa', companyId),
        supabase
          .from('TAB_Treinamento_Penalidade')
          .select('*')
          .eq('Idf_Empresa', companyId)
          .order('Dta_Registro', { ascending: false }),
        supabase
          .from('TAB_Treinamento_Disparo')
          .select('*')
          .eq('Idf_Empresa', companyId)
          .order('Dta_Envio', { ascending: false }),
        supabase
          .from('TAB_Gestor_Colaborador')
          .select('Idf_Gestor, Idf_Colaborador')
          .eq('Idf_Empresa', companyId),
      ]);

    if (
      isMissingRelationError(trainingsRes.error) ||
      isMissingRelationError(enrollmentsRes.error)
    ) {
      return {
        tablesReady: false,
        trainings: [],
        enrollments: [],
        penalties: [],
        dispatches: [],
        managerLinks: [],
      };
    }

    return {
      tablesReady: !trainingsRes.error,
      trainings: (trainingsRes.data || []).map(mapRowToTraining),
      enrollments: (enrollmentsRes.data || []).map(mapRowToEnrollment),
      penalties: (penaltiesRes.data || []).map(mapRowToPenalty),
      dispatches: (dispatchesRes.data || []).map((row: any) => mapRowToDispatch(row)),
      managerLinks: (linksRes.data || []).map((l: any) => ({
        managerId: l.Idf_Gestor,
        employeeId: l.Idf_Colaborador,
      })),
    };
  } catch {
    return {
      tablesReady: false,
      trainings: [],
      enrollments: [],
      penalties: [],
      dispatches: [],
      managerLinks: [],
    };
  }
}

export async function getTrainingDispatchesSupabase(
  trainingId: string,
  companyId?: string | null
): Promise<TrainingDispatch[]> {
  if (!isUuid(trainingId)) return [];
  try {
    let query = supabase
      .from('TAB_Treinamento_Disparo')
      .select('*')
      .eq('Idf_Treinamento', trainingId)
      .order('Dta_Envio', { ascending: false });

    if (companyId && isUuid(companyId)) {
      query = query.eq('Idf_Empresa', companyId);
    }

    const { data, error } = await query;
    if (error || !data) return [];
    return data.map((row: any) => mapRowToDispatch(row));
  } catch {
    return [];
  }
}

export interface PendingAcknowledgmentItem {
  enrollment: TrainingEnrollment;
  training: Training;
  enrolledByName?: string;
}

export async function getPendingAcknowledgmentsForEmployeeSupabase(
  employeeId?: string | null,
  companyId?: string | null,
  now: Date = new Date()
): Promise<{ tablesReady: boolean; items: PendingAcknowledgmentItem[] }> {
  if (!employeeId || !isUuid(employeeId)) {
    return { tablesReady: false, items: [] };
  }

  try {
    let query = supabase
      .from('TAB_Treinamento_Inscricao')
      .select('*')
      .eq('Idf_Colaborador', employeeId)
      .eq('Flg_Ciente_Colaborador', false)
      .eq('Tpo_Status', 'confirmado')
      .order('Dta_Inscricao', { ascending: false });

    if (companyId && isUuid(companyId)) {
      query = query.eq('Idf_Empresa', companyId);
    }

    const { data: enrollRows, error: enrollErr } = await query;
    if (enrollErr) {
      return { tablesReady: !isMissingRelationError(enrollErr), items: [] };
    }

    if (!enrollRows || enrollRows.length === 0) {
      return { tablesReady: true, items: [] };
    }

    const trainingIds = Array.from(
      new Set(enrollRows.map((r: any) => r.Idf_Treinamento).filter((id: unknown) => isUuid(String(id))))
    );
    const enrollerIds = Array.from(
      new Set(
        enrollRows
          .map((r: any) => r.Idf_Inscrito_Por)
          .filter((id: unknown) => isUuid(String(id)) && String(id) !== employeeId)
      )
    );

    const [trainingsRes, enrollersRes] = await Promise.all([
      trainingIds.length > 0
        ? supabase.from('TAB_Treinamento').select('*').in('Idf_Treinamento', trainingIds)
        : Promise.resolve({ data: [] as any[] }),
      enrollerIds.length > 0
        ? supabase
            .from('TAB_Colaborador')
            .select('Idf_Colaborador, Nme_Colaborador')
            .in('Idf_Colaborador', enrollerIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const trainingMap = new Map<string, Training>();
    for (const row of trainingsRes.data || []) {
      trainingMap.set(row.Idf_Treinamento, mapRowToTraining(row));
    }

    const enrollerNameMap = new Map<string, string>();
    for (const row of enrollersRes.data || []) {
      enrollerNameMap.set(row.Idf_Colaborador, row.Nme_Colaborador);
    }

    const items: PendingAcknowledgmentItem[] = [];
    for (const row of enrollRows) {
      const training = trainingMap.get(row.Idf_Treinamento);
      const enrollment = mapRowToEnrollment(row);
      if (!training || !isPendingAcknowledgmentVisible(training, enrollment, now)) continue;
      items.push({
        enrollment,
        training,
        enrolledByName: row.Idf_Inscrito_Por ? enrollerNameMap.get(row.Idf_Inscrito_Por) : undefined,
      });
    }

    return { tablesReady: true, items };
  } catch {
    return { tablesReady: false, items: [] };
  }
}

export async function dispatchTrainingAnnouncement(params: {
  training: Training;
  enrollments: TrainingEnrollment[];
  employees: Employee[];
  sender?: Employee | null;
  channels: TrainingDispatchChannel[];
  targetDepartment?: string;
  targetEmployeeIds?: string[];
  chatAudience?: 'public' | 'selected';
  chatChannelId?: string;
  chatChannelName?: string;
  chatMemberIds?: string[];
  customNote?: string;
  remainingSeatsOverride?: number;
  demoMode?: boolean;
}): Promise<TrainingDispatchResponse> {
  const {
    training,
    enrollments,
    employees,
    sender,
    channels,
    targetDepartment,
    targetEmployeeIds,
    chatAudience,
    chatChannelId,
    chatChannelName,
    chatMemberIds,
    customNote,
    remainingSeatsOverride,
    demoMode,
  } = params;

  const eligibility = evaluateDispatchEligibility(
    training,
    enrollments,
    new Date(),
    remainingSeatsOverride
  );

  if (!eligibility.canDispatch) {
    return {
      ok: false,
      locked: true,
      remainingSeats: eligibility.remainingSeats,
      recipientCount: 0,
      channelsSent: [],
      error: eligibility.lockReason || 'Turma lotada ou janela encerrada — botão Re-enviar travado.',
    };
  }

  const scopedRecipients = filterTrainingBroadcastRecipients(employees, {
    targetDepartment,
    targetEmployeeIds,
  });

  const appUrl = resolveTrainingAppUrl(
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : undefined
  );
  const copy = buildTrainingDispatchCopy(training, eligibility, appUrl);
  const fullMessage = customNote ? `${copy.chatCardText}\n\n${customNote}` : copy.chatCardText;

  // Modo demonstracao ou IDs sinteticos (antes da migracao SQL da Parte 1)
  if (demoMode || !isUuid(training.id) || !isUuid(training.companyId)) {
    const simulatedDispatch: TrainingDispatch = {
      id: `demo-disp-${Date.now()}`,
      companyId: training.companyId,
      trainingId: training.id,
      sentById: sender?.id || null,
      sentByName: sender?.name || 'Gestão / RH',
      channels,
      remainingSeatsAtDispatch: eligibility.remainingSeats,
      recipientCount: scopedRecipients.length,
      message: fullMessage,
      sentAt: new Date().toISOString(),
    };

    if (channels.includes('push')) {
      await showPwaNotificationOrFallback({
        title: copy.pushTitle,
        body: copy.pushBody,
        tag: `training-dispatch-${training.id}`,
      });
    }

    return {
      ok: true,
      demoMode: true,
      fromServer: false,
      remainingSeats: eligibility.remainingSeats,
      recipientCount: scopedRecipients.length,
      channelsSent: channels,
      dispatch: simulatedDispatch,
      message: `Divulgação simulada enviada (${copy.seatsSummary}).`,
    };
  }

  // 1. Tenta endpoint seguro no servidor (garante e-mail nodemailer + chat + push + auditoria)
  const apiRes = await callTrainingApi<TrainingDispatchResponse>('dispatch', {
    trainingId: training.id,
    channels,
    targetDepartment,
    targetEmployeeIds,
    chatAudience,
    chatChannelId,
    chatChannelName,
    chatMemberIds,
    customNote,
  });

  if (apiRes.reached && apiRes.data) {
    if (apiRes.data.ok && channels.includes('push')) {
      await showPwaNotificationOrFallback({
        title: copy.pushTitle,
        body: copy.pushBody,
        tag: `training-dispatch-${training.id}`,
      });
    }
    return apiRes.data;
  }

  // 2. Fallback direto via Supabase caso o servidor Express/Vercel nao esteja rodando no dev local
  const channelsSent: TrainingDispatchChannel[] = [];
  const companyKey = training.companyId;

  if (channels.includes('chat') && sender) {
    const isRestricted = chatAudience === 'selected';
    const rawGroup = isRestricted && chatChannelId ? chatChannelId : 'grupo_treinamentos';
    const resolvedName =
      isRestricted && chatChannelName ? chatChannelName : 'Treinamentos Ao Vivo';
    const membersToSave = isRestricted
      ? Array.from(new Set([...(chatMemberIds || []), sender.id].filter(Boolean)))
      : [PUBLIC_CHANNEL_MEMBER_TOKEN];
    const scopedGroup = getScopedChatChannel(companyKey, rawGroup);

    await saveChannelMetaToSupabase({
      companyId: companyKey,
      channel: {
        id: rawGroup,
        name: resolvedName,
        desc: isRestricted
          ? `Grupo restrito do treinamento ${training.title}`
          : 'Divulgação de turmas de treinamento',
        badge: 'Treinos',
        members: membersToSave,
      },
      sender: {
        id: sender.id,
        name: sender.name,
        role: sender.role || 'Gestor',
        avatar: sender.avatar || '',
      },
      isNew: isRestricted,
    });

    await sendChatMessageToSupabase({
      sender_id: sender.id,
      sender_name: sender.name,
      sender_role: sender.role || 'Gestor',
      sender_avatar: sender.avatar || '',
      text: fullMessage,
      channel: scopedGroup,
      recipient_id: null,
      push: { enabled: false },
    });
    if (isUuid(sender.id)) {
      await supabase
        .from('TAB_Mensagem_Chat')
        .insert({
          Idf_Colaborador_Remetente: sender.id,
          Idf_Colaborador_Destinatario: null,
          Des_Conteudo: fullMessage,
          Dta_Envio: new Date().toISOString(),
        })
        .then(() => undefined, () => undefined);
    }
    channelsSent.push('chat');
  }

  if (channels.includes('push')) {
    const validTargets = scopedRecipients.filter((e) => isUuid(e.id));
    if (validTargets.length > 0) {
      const nowIso = new Date().toISOString();
      await supabase.from('TAB_Notificacao').insert(
        validTargets.map((e) => ({
          Idf_Colaborador_Destino: e.id,
          Titulo_Notificacao: copy.pushTitle.slice(0, 150),
          Des_Mensagem: copy.pushBody,
          Tpo_Notificacao: 'training',
          Flg_Lida: false,
          Flg_Acao_Requerida: true,
          Dta_Envio: nowIso,
          Dta_Exclusao: null,
        }))
      );
    }
    await showPwaNotificationOrFallback({
      title: copy.pushTitle,
      body: copy.pushBody,
      tag: `training-dispatch-${training.id}`,
    });
    channelsSent.push('push');
  }

  const nowIso = new Date().toISOString();
  const { data: inserted } = await supabase
    .from('TAB_Treinamento_Disparo')
    .insert({
      Idf_Empresa: training.companyId,
      Idf_Treinamento: training.id,
      Idf_Enviado_Por: sender && isUuid(sender.id) ? sender.id : null,
      Tpo_Canais: channelsSent.length > 0 ? channelsSent : channels,
      Num_Vagas_Restantes_No_Envio: eligibility.remainingSeats,
      Num_Destinatarios: scopedRecipients.length,
      Des_Mensagem: fullMessage,
      Dta_Envio: nowIso,
    })
    .select('*')
    .maybeSingle();

  const dispatchObj: TrainingDispatch = inserted
    ? mapRowToDispatch(inserted, sender?.name)
    : {
        id: `local-disp-${Date.now()}`,
        companyId: training.companyId,
        trainingId: training.id,
        sentById: sender?.id || null,
        sentByName: sender?.name,
        channels: channelsSent.length > 0 ? channelsSent : channels,
        remainingSeatsAtDispatch: eligibility.remainingSeats,
        recipientCount: scopedRecipients.length,
        message: fullMessage,
        sentAt: nowIso,
      };

  const wantsEmail = channels.includes('email');
  const clientEmailStats: TrainingEmailStats | undefined = wantsEmail
    ? {
        attempted: scopedRecipients.filter((e) => Boolean(e.email)).length,
        sent: 0,
        failed: scopedRecipients.filter((e) => Boolean(e.email)).length,
        simulated: true,
        reason: 'Servidor de API/SMTP indisponível no ambiente atual (verifique backend/Vercel e EMAIL_USER / EMAIL_PASS).',
      }
    : undefined;

  return {
    ok: true,
    fromServer: false,
    remainingSeats: eligibility.remainingSeats,
    recipientCount: scopedRecipients.length,
    channelsSent,
    ...(clientEmailStats ? { emailStats: clientEmailStats } : {}),
    dispatch: dispatchObj,
    message:
      wantsEmail && clientEmailStats
        ? `Divulgação enviada no Chat/Push (${copy.seatsSummary}), mas o e-mail não foi disparado: ${clientEmailStats.reason}`
        : `Divulgação registrada via Supabase (${copy.seatsSummary}).`,
  };
}

export async function notifyEnrollmentRequested(params: {
  training: Training;
  employee: Employee;
  leaderIds?: string[];
  demoMode?: boolean;
}): Promise<TrainingNotificationResponse> {
  if (!params.demoMode && isUuid(params.training.id)) {
    const apiRes = await callTrainingApi<TrainingNotificationResponse>('notify', {
      eventType: 'enrollment_requested',
      trainingId: params.training.id,
      employeeId: params.employee.id,
    });
    if (apiRes.reached && apiRes.data) {
      return apiRes.data;
    }
  }

  let targetLeaders = (params.leaderIds || params.employee.managerIds || []).filter((id) =>
    isUuid(id)
  );

  // Fallback direto no Supabase caso managerIds nao tenha sido carregado no cliente
  if (!params.demoMode && targetLeaders.length === 0 && isUuid(params.employee.id)) {
    try {
      const { data: links } = await supabase
        .from('TAB_Gestor_Colaborador')
        .select('Idf_Gestor')
        .eq('Idf_Colaborador', params.employee.id);

      const linkIds = (links || []).map((l: any) => l.Idf_Gestor).filter((id: any) => isUuid(id));
      if (linkIds.length > 0) {
        const { data: linkedManagers } = await supabase
          .from('TAB_Colaborador')
          .select('Idf_Colaborador, Tpo_Perfil, Flg_Gestor_Master')
          .in('Idf_Colaborador', linkIds)
          .eq('Flg_Ativo', true);
        const nonRhLinkedIds = (linkedManagers || [])
          .filter((m: any) => {
            const perfil = String(m?.Tpo_Perfil || '').toLowerCase();
            return perfil !== 'rh' && perfil !== 'admin' && m?.Flg_Gestor_Master !== true;
          })
          .map((m: any) => m.Idf_Colaborador)
          .filter((id: any) => isUuid(id));
        targetLeaders = Array.from(new Set(nonRhLinkedIds));
      } else if (isUuid(params.employee.companyId)) {
        const { data: companyManagers } = await supabase
          .from('TAB_Colaborador')
          .select('Idf_Colaborador')
          .eq('Idf_Empresa', params.employee.companyId)
          .eq('Flg_Ativo', true)
          .eq('Tpo_Perfil', 'gestor')
          .eq('Flg_Gestor_Master', false)
          .limit(5);
        targetLeaders = (companyManagers || [])
          .map((m: any) => m.Idf_Colaborador)
          .filter((id: any) => isUuid(id));
      }
    } catch {}
  }

  if (!params.demoMode && targetLeaders.length > 0) {
    const nowIso = new Date().toISOString();
    await supabase.from('TAB_Notificacao').insert(
      targetLeaders.map((leaderId) => ({
        Idf_Colaborador_Destino: leaderId,
        Titulo_Notificacao: `📋 Aprovação de Treinamento: ${params.employee.name}`.slice(0, 150),
        Des_Mensagem: `${params.employee.name} solicitou inscrição em "${params.training.title}". Acesse para aprovar ou reprovar com justificativa.`,
        Tpo_Notificacao: 'training',
        Flg_Lida: false,
        Flg_Acao_Requerida: true,
        Dta_Envio: nowIso,
        Dta_Exclusao: null,
      }))
    );
  }

  await showPwaNotificationOrFallback({
    title: `📋 Pedido de inscrição enviado`,
    body: `Seu líder foi notificado para aprovar ou reprovar "${params.training.title}".`,
    tag: `enroll-req-${params.training.id}`,
  });

  const emailStats: TrainingEmailStats | undefined = params.demoMode
    ? undefined
    : {
        attempted: targetLeaders.length,
        sent: 0,
        failed: targetLeaders.length,
        simulated: true,
        reason: 'Servidor de API/SMTP indisponível no ambiente atual (e-mails exigem backend/Vercel com EMAIL_USER e EMAIL_PASS).',
      };

  return {
    ok: true,
    fromServer: false,
    notifiedRecipientIds: targetLeaders,
    channelsUsed: ['push'],
    ...(emailStats ? { emailStats } : {}),
    message: emailStats
      ? `Líder notificado no sistema. E-mail não enviado: ${emailStats.reason}`
      : 'Líder notificado para aprovação ou reprovação justificada.',
  };
}

export async function notifyEnrollmentDecision(params: {
  training: Training;
  employeeId: string;
  decision: 'approved' | 'rejected';
  justification?: string;
  demoMode?: boolean;
}): Promise<TrainingNotificationResponse> {
  if (params.decision === 'rejected' && !String(params.justification || '').trim()) {
    return {
      ok: false,
      notifiedRecipientIds: [],
      channelsUsed: [],
      error: 'Informe uma justificativa ao reprovar a inscrição.',
    };
  }

  if (!params.demoMode && isUuid(params.training.id)) {
    const apiRes = await callTrainingApi<TrainingNotificationResponse>('notify', {
      eventType: 'enrollment_decided',
      trainingId: params.training.id,
      employeeId: params.employeeId,
      decision: params.decision,
      justification: params.justification,
    });
    if (apiRes.reached && apiRes.data) {
      return apiRes.data;
    }
  }

  if (!params.demoMode && isUuid(params.employeeId)) {
    const isApproved = params.decision === 'approved';
    await supabase.from('TAB_Notificacao').insert({
      Idf_Colaborador_Destino: params.employeeId,
      Titulo_Notificacao: isApproved
        ? `✅ Inscrição aprovada: ${params.training.title}`.slice(0, 150)
        : `❌ Inscrição reprovada: ${params.training.title}`.slice(0, 150),
      Des_Mensagem: isApproved
        ? `Sua inscrição em "${params.training.title}" foi aprovada. ${
            params.training.modality === 'meet_ao_vivo'
              ? 'O link do Google Meet já está na sua escala do calendário.'
              : `Local: ${params.training.location || 'Presencial'}.`
          }`
        : `Sua solicitação em "${params.training.title}" foi reprovada. Justificativa: ${params.justification}`,
      Tpo_Notificacao: 'training',
      Flg_Lida: false,
      Flg_Acao_Requerida: isApproved,
      Dta_Envio: new Date().toISOString(),
      Dta_Exclusao: null,
    });
  }

  const emailStats: TrainingEmailStats | undefined = params.demoMode
    ? undefined
    : {
        attempted: 1,
        sent: 0,
        failed: 1,
        simulated: true,
        reason: 'Servidor de API/SMTP indisponível no ambiente atual (verifique backend/Vercel e EMAIL_USER / EMAIL_PASS).',
      };

  return {
    ok: true,
    fromServer: false,
    notifiedRecipientIds: [params.employeeId],
    channelsUsed: ['push'],
    ...(emailStats ? { emailStats } : {}),
    message: emailStats
      ? `Colaborador notificado no sistema. E-mail não enviado: ${emailStats.reason}`
      : 'Colaborador notificado sobre a decisão.',
  };
}

export async function notifyDirectEnrollment(params: {
  training: Training;
  targetEmployees: Employee[];
  actor?: Employee | null;
  enrollmentId?: string;
  resetAcknowledgment?: boolean;
  demoMode?: boolean;
}): Promise<TrainingNotificationResponse> {
  const employeeIds = params.targetEmployees.map((e) => e.id).filter(Boolean);

  if (!params.demoMode && isUuid(params.training.id)) {
    const apiRes = await callTrainingApi<TrainingNotificationResponse>('notify', {
      eventType: 'direct_enrollment',
      trainingId: params.training.id,
      enrollmentId: params.enrollmentId,
      employeeIds,
      resetAcknowledgment: params.resetAcknowledgment ?? true,
    });
    if (apiRes.reached && apiRes.data) {
      return apiRes.data;
    }
  }

  const actorName = params.actor?.name || 'Gestão / RH';
  const whereInfo =
    params.training.modality === 'meet_ao_vivo'
      ? `Google Meet${params.training.meetUrl ? `: ${params.training.meetUrl}` : ' (na escala)'}`
      : `Presencial: ${params.training.location || 'A confirmar'}`;

  if (!params.demoMode) {
    const validIds = employeeIds.filter((id) => isUuid(id));
    if (validIds.length > 0) {
      if (params.resetAcknowledgment !== false && isUuid(params.training.id)) {
        if (params.enrollmentId && isUuid(params.enrollmentId)) {
          await supabase
            .from('TAB_Treinamento_Inscricao')
            .update({ Flg_Ciente_Colaborador: false })
            .eq('Idf_Inscricao', params.enrollmentId);
        } else {
          await supabase
            .from('TAB_Treinamento_Inscricao')
            .update({ Flg_Ciente_Colaborador: false })
            .eq('Idf_Treinamento', params.training.id)
            .in('Idf_Colaborador', validIds)
            .eq('Tpo_Status', 'confirmado');
        }
      }

      const nowIso = new Date().toISOString();
      await supabase.from('TAB_Notificacao').insert(
        validIds.map((empId) => ({
          Idf_Colaborador_Destino: empId,
          Titulo_Notificacao: `📌 Você foi inscrito(a): ${params.training.title}`.slice(0, 150),
          Des_Mensagem: `${actorName} inscreveu você em "${params.training.title}". ${whereInfo}. Clique em "Confirmar ciência".`,
          Tpo_Notificacao: 'training',
          Flg_Lida: false,
          Flg_Acao_Requerida: true,
          Dta_Envio: nowIso,
          Dta_Exclusao: null,
        }))
      );

      if (params.actor) {
        await Promise.allSettled(
          params.targetEmployees
            .filter((t) => isUuid(t.id))
            .map((target) => {
              const directChannel = getScopedDirectChannel(
                params.training.companyId,
                params.actor!.id,
                target.id
              );
              return sendChatMessageToSupabase({
                sender_id: params.actor!.id,
                sender_name: actorName,
                sender_role: params.actor!.role || 'Gestor',
                sender_avatar: params.actor!.avatar || '',
                text: `📌 Olá, ${target.name}! ${actorName} inscreveu você em "${params.training.title}". ${whereInfo}. Acesse o Pontuall para confirmar ciência.`,
                channel: directChannel,
                recipient_id: target.id,
                push: { enabled: false },
              });
            })
        );
      }
    }
  }

  // Atualiza tambem fallback local quando o ambiente operar sem tabelas SQL aplicadas
  if (params.resetAcknowledgment !== false) {
    try {
      const safeCompany = (params.training.companyId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
      const storageKey = `pontual_training_workspace_${safeCompany}`;
      const raw = safeStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.enrollments)) {
          const targetSet = new Set(employeeIds);
          parsed.enrollments = parsed.enrollments.map((enr: any) => {
            if (
              (params.enrollmentId && enr.id === params.enrollmentId) ||
              (enr.trainingId === params.training.id && targetSet.has(enr.employeeId))
            ) {
              return { ...enr, employeeAcknowledged: false };
            }
            return enr;
          });
          safeStorage.setItem(storageKey, JSON.stringify(parsed));
        }
      }
    } catch {}
  }

  await showPwaNotificationOrFallback({
    title: `📌 Alerta de ciência enviado`,
    body: `${params.targetEmployees.length} colaborador(es) notificado(s) via Push e Chat no sistema.`,
    tag: `direct-enroll-${params.training.id}`,
  });

  const emailStats: TrainingEmailStats | undefined = params.demoMode
    ? undefined
    : {
        attempted: employeeIds.length,
        sent: 0,
        failed: employeeIds.length,
        simulated: true,
        reason: 'Servidor de API/SMTP indisponível no ambiente atual (verifique backend/Vercel e EMAIL_USER / EMAIL_PASS).',
      };

  return {
    ok: true,
    fromServer: false,
    notifiedRecipientIds: employeeIds,
    channelsUsed: ['push', 'chat'],
    ...(emailStats ? { emailStats } : {}),
    message: emailStats
      ? `${params.targetEmployees.length} colaborador(es) notificado(s) via Push/Chat. E-mail não enviado: ${emailStats.reason}`
      : `${params.targetEmployees.length} colaborador(es) notificado(s) com solicitação de ciência.`,
  };
}

export async function confirmEnrollmentAcknowledgment(params: {
  enrollmentId: string;
  employeeId: string;
  companyId?: string | null;
  demoMode?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  if (params.demoMode) {
    return { ok: true };
  }

  if (!isUuid(params.enrollmentId)) {
    try {
      const safeCompany = (params.companyId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
      const storageKey = `pontual_training_workspace_${safeCompany}`;
      const raw = safeStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.enrollments)) {
          parsed.enrollments = parsed.enrollments.map((enr: any) =>
            enr.id === params.enrollmentId && enr.employeeId === params.employeeId
              ? { ...enr, employeeAcknowledged: true }
              : enr
          );
          safeStorage.setItem(storageKey, JSON.stringify(parsed));
        }
      }
    } catch {}
    return { ok: true };
  }

  const apiRes = await callTrainingApi<{ ok?: boolean; error?: string }>('acknowledge', {
    enrollmentId: params.enrollmentId,
  });

  if (apiRes.reached && apiRes.data) {
    return { ok: Boolean(apiRes.data.ok), error: apiRes.data.error };
  }

  let query = supabase
    .from('TAB_Treinamento_Inscricao')
    .update({ Flg_Ciente_Colaborador: true })
    .eq('Idf_Inscricao', params.enrollmentId)
    .eq('Idf_Colaborador', params.employeeId);

  if (params.companyId && isUuid(params.companyId)) {
    query = query.eq('Idf_Empresa', params.companyId);
  }

  const { error } = await query;
  if (error) {
    return { ok: false, error: 'Não foi possível confirmar ciência no momento.' };
  }
  return { ok: true };
}

export async function sendExecutiveAnalyticsSummaryEmail(
  payload: ExecutiveSummaryEmailRequest
): Promise<{ ok: boolean; simulated?: boolean; message?: string; error?: string }> {
  const apiRes = await callTrainingApi<{
    ok?: boolean;
    simulated?: boolean;
    message?: string;
    error?: string;
  }>('executive-summary', payload as unknown as Record<string, unknown>);

  if (apiRes.reached && apiRes.data) {
    return {
      ok: Boolean(apiRes.data.ok),
      simulated: apiRes.data.simulated,
      message: apiRes.data.message,
      error: apiRes.data.error,
    };
  }

  return {
    ok: false,
    error: 'Não foi possível conectar ao servidor de envio de e-mail. Utilize Exportar CSV ou Imprimir PDF.',
  };
}
