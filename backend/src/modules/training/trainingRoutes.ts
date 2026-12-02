import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../../shared/supabase.js';
import {
  AuthenticatedRequest,
  isUuid,
  requireAuth,
  requireManagerOrRhAuth,
} from '../../shared/authSecurity.js';
import {
  calculateProgressiveNoShowPenalty,
  evaluateWatchedPercent,
  extractMeetCodeFromUrl,
  isValidGoogleMeetCode,
  isValidMeetConferenceRecordName,
  mergeMeetSessions,
  normalizeParticipantText,
  parseMeetAttendanceCsv,
} from './domain/meetSyncDomain.js';

export const trainingRoutes = Router();

const PARTICIPANT_RESOURCE_RE = /^conferenceRecords\/[a-zA-Z0-9._-]+\/participants\/[a-zA-Z0-9._-]+$/;
const MAX_CSV_CHARS = 45000;

interface SyncManualItem {
  enrollmentId?: string;
  status?: 'presente' | 'noshow' | 'cancelado_antecipado';
  watchedMinutes?: number;
  absenceJustification?: string;
}

async function fetchMeetJson(url: string, accessToken: string): Promise<{ ok: boolean; status: number; data: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSessionsFromGoogleMeetApi(params: {
  meetCode: string;
  accessToken: string;
  trainingStartIso: string;
  trainingEndIso: string;
}): Promise<
  | { ok: true; minutesByNormalizedName: Map<string, number>; matchedParticipantsCount: number }
  | { ok: false; status: number; error: string }
> {
  const cleanCode = params.meetCode.trim().toLowerCase();
  if (!isValidGoogleMeetCode(cleanCode)) {
    return { ok: false, status: 400, error: 'Código de sala do Google Meet inválido (esperado xxx-yyyy-zzz).' };
  }

  const filterExpr = encodeURIComponent(`space.meeting_code="${cleanCode}"`);
  const confRes = await fetchMeetJson(
    `https://meet.googleapis.com/v2/conferenceRecords?filter=${filterExpr}`,
    params.accessToken
  );

  if (!confRes.ok) {
    if (confRes.status === 401 || confRes.status === 403) {
      return {
        ok: false,
        status: 401,
        error:
          'Token Google Workspace sem autorização ou expirado (escopo necessário: https://www.googleapis.com/auth/meetings.space.readonly).',
      };
    }
    return { ok: false, status: 502, error: 'Não foi possível consultar conferências na API do Google Meet.' };
  }

  const records: any[] = Array.isArray(confRes.data?.conferenceRecords) ? confRes.data.conferenceRecords : [];
  if (records.length === 0) {
    return {
      ok: false,
      status: 404,
      error: `Nenhuma conferência encerrada encontrada no Google Meet para a sala ${cleanCode}.`,
    };
  }

  const startMs = new Date(params.trainingStartIso).getTime();
  const endMs = new Date(params.trainingEndIso).getTime();

  // Seleciona a conferência que melhor sobrepõe o horário agendado
  let chosenRecord = records[0];
  if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
    const windowStart = startMs - 45 * 60 * 1000;
    const windowEnd = endMs + 90 * 60 * 1000;
    const overlapping = records.find((r) => {
      const rStart = new Date(r.startTime || '').getTime();
      return Number.isFinite(rStart) && rStart >= windowStart && rStart <= windowEnd;
    });
    if (overlapping) {
      chosenRecord = overlapping;
    }
  }

  if (!isValidMeetConferenceRecordName(chosenRecord?.name)) {
    return { ok: false, status: 502, error: 'Identificador de conferência retornado pela API do Meet é inválido.' };
  }

  const participantsRes = await fetchMeetJson(
    `https://meet.googleapis.com/v2/${chosenRecord.name}/participants?pageSize=200`,
    params.accessToken
  );

  if (!participantsRes.ok) {
    return { ok: false, status: 502, error: 'Falha ao consultar participantes da conferência no Google Meet.' };
  }

  const participants: any[] = Array.isArray(participantsRes.data?.participants) ? participantsRes.data.participants : [];
  const minutesByNormalizedName = new Map<string, number>();

  for (const participant of participants) {
    const pName = participant?.name;
    if (typeof pName !== 'string' || !PARTICIPANT_RESOURCE_RE.test(pName)) {
      continue;
    }

    const displayName =
      participant?.signedinUser?.displayName ||
      participant?.anonymousUser?.displayName ||
      participant?.phoneUser?.displayName ||
      '';
    const normName = normalizeParticipantText(displayName);
    if (!normName) continue;

    const sessionsRes = await fetchMeetJson(
      `https://meet.googleapis.com/v2/${pName}/participantSessions?pageSize=200`,
      params.accessToken
    );
    if (!sessionsRes.ok) continue;

    const rawSessions: any[] = Array.isArray(sessionsRes.data?.participantSessions)
      ? sessionsRes.data.participantSessions
      : [];

    const mins = mergeMeetSessions(
      rawSessions.map((s) => ({
        startTime: String(s.startTime || ''),
        endTime: String(s.endTime || chosenRecord.endTime || params.trainingEndIso),
      })),
      params.trainingStartIso,
      params.trainingEndIso
    );

    minutesByNormalizedName.set(normName, Math.max(minutesByNormalizedName.get(normName) || 0, mins));
  }

  return {
    ok: true,
    minutesByNormalizedName,
    matchedParticipantsCount: minutesByNormalizedName.size,
  };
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
    const mode = String(body.mode || 'manual').trim() as 'meet_api' | 'meet_csv' | 'manual';
    if (!['meet_api', 'meet_csv', 'manual'].includes(mode)) {
      res.status(400).json({ error: 'Modo de apuração inválido (use meet_api, meet_csv ou manual).' });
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

    if (mode === 'meet_api') {
      const rawToken = String(body.googleAccessToken || process.env.GOOGLE_MEET_ACCESS_TOKEN || '')
        .replace(/^Bearer\s+/i, '')
        .trim();

      if (!rawToken) {
        res.status(400).json({
          error:
            'Nenhum token OAuth do Google Workspace (meetings.space.readonly) foi configurado. Informe o token ou utilize a importação de CSV do Google Meet.',
        });
        return;
      }

      const meetCode = training.Cod_Meet_Room || extractMeetCodeFromUrl(training.Url_Meet);
      if (!meetCode || !isValidGoogleMeetCode(meetCode)) {
        res.status(400).json({
          error: 'Este treinamento não possui um código de sala Google Meet válido (ex.: abc-defg-hij).',
        });
        return;
      }

      const apiResult = await fetchSessionsFromGoogleMeetApi({
        meetCode,
        accessToken: rawToken,
        trainingStartIso: training.Dta_Inicio,
        trainingEndIso: training.Dta_Fim,
      });

      if (!apiResult.ok) {
        res.status(apiResult.status).json({ error: apiResult.error });
        return;
      }

      for (const enrollment of activeEnrollments) {
        const empName = normalizeParticipantText(enrollment?.TAB_Colaborador?.Nme_Colaborador);
        const empEmailPrefix = normalizeParticipantText(
          String(enrollment?.TAB_Colaborador?.Eml_Corporativo || '').split('@')[0]
        );
        const watchedMins =
          (empName && apiResult.minutesByNormalizedName.get(empName)) ||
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
          Tpo_Origem_Presenca: mode,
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

trainingRoutes.post('/sync-meet-attendance', requireManagerOrRhAuth, async (req: Request, res: Response): Promise<void> => {
  const trainingId = String(req.body?.trainingId || '').trim();
  await handleSyncAttendance(trainingId, req, res);
});

trainingRoutes.post('/:id/sync-meet-attendance', requireManagerOrRhAuth, async (req: Request, res: Response): Promise<void> => {
  const trainingId = String(req.params?.id || '').trim();
  await handleSyncAttendance(trainingId, req, res);
});
