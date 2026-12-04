import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../../shared/supabase.js';
import {
  AuthenticatedRequest,
  isUuid,
  requireAuth,
  requireManagerOrRhAuth,
} from '../../shared/authSecurity.js';
import {
  BackendAttendanceMode,
  buildEnrollmentFirstLastCounts,
  calculateProgressiveNoShowPenalty,
  detectVideoProviderFromTraining,
  evaluateWatchedPercent,
  extractDailyRoomNameFromUrl,
  extractMeetCodeFromUrl,
  isValidDailyRoomName,
  isValidGoogleMeetCode,
  normalizeParticipantText,
  parseMeetAttendanceCsv,
  resolveMatchedParticipantMinutes,
} from './domain/meetSyncDomain.js';
import {
  createDailyMeetingToken,
  createDailyRoom,
  fetchDailyRoomAttendance,
} from './services/dailyService.js';
import {
  createGoogleMeetSpace,
  fetchGoogleMeetAttendance,
} from './services/googleMeetService.js';

export const trainingRoutes = Router();

const MAX_CSV_CHARS = 45000;

interface SyncManualItem {
  enrollmentId?: string;
  status?: 'presente' | 'noshow' | 'cancelado_antecipado';
  watchedMinutes?: number;
  absenceJustification?: string;
}

// Listar treinamentos ativos da organização autenticada
trainingRoutes.get('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser?.companyId || !isUuid(authUser.companyId)) {
      res.status(403).json({ error: 'Usuário sem organização vinculada.' });
      return;
    }

    const { data, error } = await supabaseAdmin
      .from('TAB_Treinamento')
      .select('*, TAB_Treinamento_Inscricao(*)')
      .eq('Idf_Empresa', authUser.companyId)
      .eq('Flg_Ativo', true)
      .order('Dta_Inicio', { ascending: true });

    if (error) {
      res.status(500).json({ error: 'Erro ao consultar treinamentos da empresa.' });
      return;
    }

    res.json(data || []);
  } catch {
    res.status(500).json({ error: 'Erro interno ao listar treinamentos.' });
  }
});

async function handleSyncAttendance(trainingId: string, req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser?.companyId || !isUuid(authUser.companyId)) {
      res.status(403).json({ error: 'Gestor sem organização vinculada.' });
      return;
    }

    if (!isUuid(trainingId)) {
      res.status(400).json({ error: 'Identificador de treinamento inválido.' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const requestedMode = String(body.mode || 'manual').trim() as BackendAttendanceMode;
    if (!['daily_api', 'meet_api', 'meet_csv', 'manual'].includes(requestedMode)) {
      res.status(400).json({ error: 'Modo de apuração inválido (use daily_api, meet_api, meet_csv ou manual).' });
      return;
    }

    const { data: training, error: trainingErr } = await supabaseAdmin
      .from('TAB_Treinamento')
      .select('*')
      .eq('Idf_Treinamento', trainingId)
      .eq('Idf_Empresa', authUser.companyId)
      .eq('Flg_Ativo', true)
      .maybeSingle();

    if (trainingErr) {
      res.status(500).json({ error: 'Erro ao consultar treinamento.' });
      return;
    }

    if (!training) {
      res.status(404).json({ error: 'Treinamento não encontrado para a sua organização.' });
      return;
    }

    const provider = detectVideoProviderFromTraining(training.Url_Meet, training.Cod_Meet_Room);
    const hasGoogleToken = Boolean(String(body.googleAccessToken || '').trim());
    const mode: BackendAttendanceMode =
      requestedMode === 'meet_api' && !hasGoogleToken && provider === 'daily'
        ? 'daily_api'
        : requestedMode;

    const { data: enrollments, error: enrollErr } = await supabaseAdmin
      .from('TAB_Treinamento_Inscricao')
      .select('*, TAB_Colaborador(Idf_Colaborador, Nme_Colaborador, Eml_Corporativo, Tpo_Cargo)')
      .eq('Idf_Treinamento', trainingId)
      .eq('Idf_Empresa', authUser.companyId)
      .in('Tpo_Status', ['confirmado', 'presente', 'noshow']);

    if (enrollErr) {
      res.status(500).json({ error: 'Erro ao consultar inscritos do treinamento.' });
      return;
    }

    const activeEnrollments = Array.isArray(enrollments) ? enrollments : [];
    const scheduledStartMs = new Date(training.Dta_Inicio).getTime();
    const scheduledEndMs = new Date(training.Dta_Fim).getTime();
    const scheduledMinutes =
      Number.isFinite(scheduledStartMs) && Number.isFinite(scheduledEndMs) && scheduledEndMs > scheduledStartMs
        ? Math.max(1, Math.round((scheduledEndMs - scheduledStartMs) / 60000))
        : 60;

    type EvaluationDecision = {
      enrollment: any;
      status: 'presente' | 'noshow' | 'cancelado_antecipado';
      watchedMinutes: number;
      watchedPercent: number;
      absenceJustification?: string | null;
    };

    const decisions: EvaluationDecision[] = [];

    if (mode === 'daily_api') {
      const roomName =
        extractDailyRoomNameFromUrl(training.Url_Meet) ||
        (isValidDailyRoomName(training.Cod_Meet_Room) ? String(training.Cod_Meet_Room).trim() : null);

      if (!roomName) {
        res.status(400).json({
          error: 'Este treinamento não possui uma sala Daily.co válida configurada.',
        });
        return;
      }

      const apiResult = await fetchDailyRoomAttendance({
        roomName,
        trainingStartIso: training.Dta_Inicio,
        trainingEndIso: training.Dta_Fim,
      });

      if (!apiResult.ok) {
        res.status(apiResult.status).json({ error: apiResult.error });
        return;
      }

      for (const enrollment of activeEnrollments) {
        const byUserId = apiResult.minutesByUserId.get(enrollment.Idf_Colaborador);
        const empName = normalizeParticipantText(enrollment?.TAB_Colaborador?.Nme_Colaborador);
        const empEmailPrefix = normalizeParticipantText(
          String(enrollment?.TAB_Colaborador?.Eml_Corporativo || '').split('@')[0]
        );
        const watchedMins =
          byUserId !== undefined
            ? byUserId
            : (empName && apiResult.minutesByNormalizedName.get(empName)) ||
              (empEmailPrefix && apiResult.minutesByNormalizedName.get(empEmailPrefix)) ||
              0;

        const evaluated = evaluateWatchedPercent(
          watchedMins,
          training.Dta_Inicio,
          training.Dta_Fim,
          training.Num_Percentual_Minimo_Presenca
        );

        decisions.push({
          enrollment,
          status: evaluated.status,
          watchedMinutes: evaluated.watchedMinutes,
          watchedPercent: evaluated.watchedPercent,
        });
      }
    } else if (mode === 'meet_api') {
      const explicitToken = typeof body.googleAccessToken === 'string' ? body.googleAccessToken : undefined;
      const meetCode = training.Cod_Meet_Room || extractMeetCodeFromUrl(training.Url_Meet);
      if (!meetCode || !isValidGoogleMeetCode(meetCode)) {
        res.status(400).json({
          error: 'Este treinamento não possui um código de sala Google Meet válido (ex.: abc-defg-hij).',
        });
        return;
      }

      const apiResult = await fetchGoogleMeetAttendance({
        meetCode,
        trainingStartIso: training.Dta_Inicio,
        trainingEndIso: training.Dta_Fim,
        explicitToken,
      });

      if (!apiResult.ok) {
        res.status(apiResult.status).json({ error: apiResult.error });
        return;
      }

      const enrollmentFirstLastCounts = buildEnrollmentFirstLastCounts(
        activeEnrollments.map((e) => e?.TAB_Colaborador?.Nme_Colaborador)
      );

      for (const enrollment of activeEnrollments) {
        const watchedMins = resolveMatchedParticipantMinutes({
          employeeName: enrollment?.TAB_Colaborador?.Nme_Colaborador,
          employeeEmail: enrollment?.TAB_Colaborador?.Eml_Corporativo,
          minutesByNormalizedName: apiResult.minutesByNormalizedName,
          enrollmentFirstLastCounts,
        });

        const evaluated = evaluateWatchedPercent(
          watchedMins,
          training.Dta_Inicio,
          training.Dta_Fim,
          training.Num_Percentual_Minimo_Presenca
        );

        decisions.push({
          enrollment,
          status: evaluated.status,
          watchedMinutes: evaluated.watchedMinutes,
          watchedPercent: evaluated.watchedPercent,
        });
      }
    } else if (mode === 'meet_csv') {
      const csvContent = typeof body.csvContent === 'string' ? body.csvContent : '';
      if (!csvContent.trim() || csvContent.length > MAX_CSV_CHARS) {
        res.status(400).json({ error: 'Arquivo CSV ausente ou excede o limite de 45KB.' });
        return;
      }

      const csvRows = parseMeetAttendanceCsv(csvContent);
      if (csvRows.length === 0) {
        res.status(400).json({ error: 'Não foi possível ler participantes válidos no CSV do Google Meet.' });
        return;
      }

      const byEmail = new Map<string, number>();
      const byName = new Map<string, number>();
      for (const row of csvRows) {
        if (row.email) byEmail.set(row.email.trim().toLowerCase(), row.durationMinutes);
        if (row.displayName) byName.set(normalizeParticipantText(row.displayName), row.durationMinutes);
      }

      for (const enrollment of activeEnrollments) {
        const email = String(enrollment?.TAB_Colaborador?.Eml_Corporativo || '').trim().toLowerCase();
        const name = normalizeParticipantText(enrollment?.TAB_Colaborador?.Nme_Colaborador);
        const watchedMins =
          (email ? byEmail.get(email) : undefined) ??
          (name ? byName.get(name) : undefined) ??
          0;

        const evaluated = evaluateWatchedPercent(
          watchedMins,
          training.Dta_Inicio,
          training.Dta_Fim,
          training.Num_Percentual_Minimo_Presenca
        );

        decisions.push({
          enrollment,
          status: evaluated.status,
          watchedMinutes: evaluated.watchedMinutes,
          watchedPercent: evaluated.watchedPercent,
        });
      }
    } else {
      const items: SyncManualItem[] = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) {
        res.status(400).json({ error: 'Informe a lista de presenças para apuração manual.' });
        return;
      }

      const enrollmentMap = new Map(activeEnrollments.map((e) => [e.Idf_Inscricao, e]));
      for (const item of items) {
        if (!item?.enrollmentId || !isUuid(item.enrollmentId)) continue;
        const enrollment = enrollmentMap.get(item.enrollmentId);
        if (!enrollment) continue;

        const targetStatus =
          item.status === 'presente' || item.status === 'cancelado_antecipado' ? item.status : 'noshow';
        const mins =
          targetStatus === 'presente'
            ? Math.max(0, Math.round(Number(item.watchedMinutes ?? scheduledMinutes)))
            : Math.max(0, Math.round(Number(item.watchedMinutes ?? 0)));
        const pct =
          targetStatus === 'presente'
            ? Number(Math.min(100, Math.max(0, (mins / scheduledMinutes) * 100)).toFixed(2))
            : 0;

        decisions.push({
          enrollment,
          status: targetStatus,
          watchedMinutes: mins,
          watchedPercent: pct,
          absenceJustification: item.absenceJustification ? String(item.absenceJustification).trim().slice(0, 500) : null,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const dbOrigin = mode === 'daily_api' ? 'meet_api' : mode;
    const processedItems: any[] = [];
    let presentCount = 0;
    let noShowCount = 0;

    for (const d of decisions) {
      const { error: updErr } = await supabaseAdmin
        .from('TAB_Treinamento_Inscricao')
        .update({
          Tpo_Status: d.status,
          Num_Minutos_Assistidos: d.watchedMinutes,
          Num_Percentual_Assistido: d.watchedPercent,
          Tpo_Origem_Presenca: dbOrigin,
          Des_Justificativa_Ausencia: d.absenceJustification ?? d.enrollment.Des_Justificativa_Ausencia ?? null,
          Dta_Presenca_Apurada: nowIso,
        })
        .eq('Idf_Inscricao', d.enrollment.Idf_Inscricao)
        .eq('Idf_Empresa', authUser.companyId);

      if (updErr) continue;

      if (d.enrollment.Idf_Turno_Vinculado && isUuid(d.enrollment.Idf_Turno_Vinculado)) {
        const shiftPresence =
          d.status === 'presente' ? 'present' : d.status === 'cancelado_antecipado' ? 'justified' : 'absent';
        await supabaseAdmin
          .from('TAB_Escala_Turno')
          .update({ Tpo_Status_Presenca: shiftPresence, Dta_Atualizacao: nowIso })
          .eq('Idf_Turno', d.enrollment.Idf_Turno_Vinculado);
      }

      let penaltyApplied = null;
      if (d.status === 'noshow' && !d.absenceJustification) {
        const { data: existingOriginPenalty } = await supabaseAdmin
          .from('TAB_Treinamento_Penalidade')
          .select('Idf_Penalidade')
          .eq('Idf_Inscricao_Origem', d.enrollment.Idf_Inscricao)
          .maybeSingle();

        if (!existingOriginPenalty) {
          const { data: latestPenalty } = await supabaseAdmin
            .from('TAB_Treinamento_Penalidade')
            .select('Num_Faltas_Acumuladas, Num_Treinamentos_Suspensos_Restantes')
            .eq('Idf_Colaborador', d.enrollment.Idf_Colaborador)
            .eq('Idf_Empresa', authUser.companyId)
            .order('Dta_Registro', { ascending: false })
            .limit(1)
            .maybeSingle();

          const calc = calculateProgressiveNoShowPenalty(
            latestPenalty?.Num_Faltas_Acumuladas || 0,
            latestPenalty?.Num_Treinamentos_Suspensos_Restantes || 0
          );

          const { data: insertedPen } = await supabaseAdmin
            .from('TAB_Treinamento_Penalidade')
            .insert({
              Idf_Empresa: authUser.companyId,
              Idf_Colaborador: d.enrollment.Idf_Colaborador,
              Idf_Inscricao_Origem: d.enrollment.Idf_Inscricao,
              Num_Faltas_Acumuladas: calc.newTotalNoShows,
              Num_Treinamentos_Suspensos_Restantes: calc.newRemainingSuspended,
              Des_Motivo: `No-Show em "${training.Nme_Titulo}" (suspensão de ${calc.addedSuspensions} treinamento(s)).`,
              Dta_Registro: nowIso,
            })
            .select()
            .maybeSingle();

          penaltyApplied = insertedPen || null;
        }
      }

      if (d.status === 'presente') presentCount++;
      if (d.status === 'noshow') noShowCount++;

      processedItems.push({
        enrollmentId: d.enrollment.Idf_Inscricao,
        employeeId: d.enrollment.Idf_Colaborador,
        employeeName: d.enrollment?.TAB_Colaborador?.Nme_Colaborador || '',
        status: d.status,
        watchedMinutes: d.watchedMinutes,
        watchedPercent: d.watchedPercent,
        origin: mode,
        penaltyApplied,
      });
    }

    await supabaseAdmin
      .from('TAB_Treinamento')
      .update({ Tpo_Status: 'encerrado', Dta_Atualizacao: nowIso })
      .eq('Idf_Treinamento', trainingId)
      .eq('Idf_Empresa', authUser.companyId);

    res.json({
      ok: true,
      mode,
      processedCount: processedItems.length,
      presentCount,
      noShowCount,
      items: processedItems,
    });
  } catch {
    res.status(500).json({ error: 'Erro interno ao apurar presença do treinamento.' });
  }
}

async function linkVideoRoomToTraining(params: {
  trainingId: string;
  companyId: string;
  roomUrl: string;
  roomCode: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!isUuid(params.trainingId)) {
    return { ok: false, status: 400, error: 'Identificador de treinamento inválido.' };
  }

  const { error: updErr } = await supabaseAdmin
    .from('TAB_Treinamento')
    .update({
      Url_Meet: params.roomUrl,
      Cod_Meet_Room: params.roomCode.slice(0, 32),
      Dta_Atualizacao: new Date().toISOString(),
    })
    .eq('Idf_Treinamento', params.trainingId)
    .eq('Idf_Empresa', params.companyId)
    .eq('Flg_Ativo', true);

  if (updErr) {
    return { ok: false, status: 500, error: 'Sala criada, mas não foi possível vincular ao treinamento.' };
  }
  return { ok: true };
}

trainingRoutes.post('/meet-room', requireManagerOrRhAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser?.companyId || !isUuid(authUser.companyId)) {
      res.status(403).json({ ok: false, error: 'Gestor sem organização vinculada.' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const explicitToken = typeof body.googleAccessToken === 'string' ? body.googleAccessToken : undefined;
    const spaceRes = await createGoogleMeetSpace(explicitToken);

    if (!spaceRes.ok) {
      res.status(spaceRes.status).json({ ok: false, error: spaceRes.error });
      return;
    }

    const trainingId = typeof body.trainingId === 'string' ? body.trainingId.trim() : '';
    if (trainingId) {
      const linkRes = await linkVideoRoomToTraining({
        trainingId,
        companyId: authUser.companyId,
        roomUrl: spaceRes.meetingUri,
        roomCode: spaceRes.meetingCode,
      });
      if (!linkRes.ok) {
        res.status(linkRes.status).json({ ok: false, error: linkRes.error });
        return;
      }
    }

    res.json({
      ok: true,
      provider: 'google_meet',
      meetingCode: spaceRes.meetingCode,
      meetingUri: spaceRes.meetingUri,
      roomName: spaceRes.meetingCode,
      roomUrl: spaceRes.meetingUri,
    });
  } catch {
    res.status(500).json({ ok: false, error: 'Erro interno ao criar sala no Google Meet.' });
  }
});

trainingRoutes.post('/daily-room', requireManagerOrRhAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser?.companyId || !isUuid(authUser.companyId)) {
      res.status(403).json({ ok: false, error: 'Gestor sem organização vinculada.' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const roomRes = await createDailyRoom({
      title: typeof body.title === 'string' ? body.title : undefined,
      startAt: typeof body.startAt === 'string' ? body.startAt : undefined,
      endAt: typeof body.endAt === 'string' ? body.endAt : undefined,
      maxSeats: Number(body.maxSeats) || 20,
    });

    if (!roomRes.ok) {
      res.status(roomRes.status).json({ ok: false, error: roomRes.error });
      return;
    }

    const trainingId = typeof body.trainingId === 'string' ? body.trainingId.trim() : '';
    if (trainingId) {
      const linkRes = await linkVideoRoomToTraining({
        trainingId,
        companyId: authUser.companyId,
        roomUrl: roomRes.roomUrl,
        roomCode: roomRes.roomName,
      });
      if (!linkRes.ok) {
        res.status(linkRes.status).json({ ok: false, error: linkRes.error });
        return;
      }
    }

    res.json({
      ok: true,
      provider: 'daily',
      roomName: roomRes.roomName,
      roomUrl: roomRes.roomUrl,
      expiresAt: roomRes.expiresAt,
    });
  } catch {
    res.status(500).json({ ok: false, error: 'Erro interno ao criar sala Daily.co.' });
  }
});

trainingRoutes.post('/daily-token', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser?.companyId || !isUuid(authUser.companyId)) {
      res.status(403).json({ ok: false, error: 'Usuário sem organização vinculada.' });
      return;
    }

    const trainingId = String(req.body?.trainingId || '').trim();
    if (!isUuid(trainingId)) {
      res.status(400).json({ ok: false, error: 'Identificador de treinamento inválido.' });
      return;
    }

    const { data: training, error: trainingErr } = await supabaseAdmin
      .from('TAB_Treinamento')
      .select('Idf_Treinamento, Idf_Empresa, Tpo_Modalidade, Url_Meet, Cod_Meet_Room, Flg_Ativo')
      .eq('Idf_Treinamento', trainingId)
      .eq('Idf_Empresa', authUser.companyId)
      .eq('Flg_Ativo', true)
      .maybeSingle();

    if (trainingErr) {
      res.status(500).json({ ok: false, error: 'Erro ao consultar treinamento.' });
      return;
    }
    if (!training) {
      res.status(404).json({ ok: false, error: 'Treinamento não encontrado para a sua organização.' });
      return;
    }
    if (training.Tpo_Modalidade !== 'meet_ao_vivo') {
      res.status(400).json({ ok: false, error: 'Este treinamento não possui sala de vídeo online.' });
      return;
    }

    const roomName =
      extractDailyRoomNameFromUrl(training.Url_Meet) ||
      (isValidDailyRoomName(training.Cod_Meet_Room) ? String(training.Cod_Meet_Room).trim() : null);

    if (!roomName || !training.Url_Meet) {
      res.status(400).json({ ok: false, error: 'Este treinamento não possui uma sala Daily.co configurada.' });
      return;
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
        res.status(500).json({ ok: false, error: 'Erro ao validar inscrição no treinamento.' });
        return;
      }
      if (!enrollment) {
        res.status(403).json({ ok: false, error: 'Você precisa estar inscrito neste treinamento para entrar na sala.' });
        return;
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
      res.status(tokenRes.status).json({ ok: false, error: tokenRes.error });
      return;
    }

    let joinUrl = String(training.Url_Meet);
    try {
      const parsed = new URL(joinUrl);
      parsed.searchParams.set('t', tokenRes.token);
      joinUrl = parsed.toString();
    } catch {
      joinUrl = String(training.Url_Meet);
    }

    res.json({
      ok: true,
      roomName,
      roomUrl: String(training.Url_Meet),
      token: tokenRes.token,
      joinUrl,
      isOwner,
    });
  } catch {
    res.status(500).json({ ok: false, error: 'Erro interno ao gerar acesso para a sala Daily.co.' });
  }
});

trainingRoutes.post('/sync-meet-attendance', requireManagerOrRhAuth, async (req: Request, res: Response): Promise<void> => {
  const trainingId = String(req.body?.trainingId || '').trim();
  await handleSyncAttendance(trainingId, req, res);
});

trainingRoutes.post('/:id/sync-meet-attendance', requireManagerOrRhAuth, async (req: Request, res: Response): Promise<void> => {
  const trainingId = String(req.params?.id || '').trim();
  await handleSyncAttendance(trainingId, req, res);
});
