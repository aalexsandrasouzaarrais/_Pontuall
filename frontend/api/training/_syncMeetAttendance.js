import {
  applyCorsHeaders,
  authorizeManagerOrRh,
  checkRateLimit,
  getSupabaseAdmin,
  isUuid,
  safeParseJsonBody,
} from '../auth/_security.js';

const MEET_CODE_STRICT_RE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i;
const CONFERENCE_RECORD_RE = /^conferenceRecords\/[a-zA-Z0-9._-]+$/;
const PARTICIPANT_RESOURCE_RE = /^conferenceRecords\/[a-zA-Z0-9._-]+\/participants\/[a-zA-Z0-9._-]+$/;
const MAX_CSV_CHARS = 45000;

function normalizeParticipantText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9@._-]+/g, ' ')
    .trim();
}

function extractMeetCodeFromUrl(url) {
  if (typeof url !== 'string') return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'meet.google.com') {
      return null;
    }
    const m = /^\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?:\/|$)/i.exec(parsed.pathname);
    return m ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

function mergeMeetSessions(sessions, windowStartIso, windowEndIso) {
  const winStartMs = windowStartIso ? new Date(windowStartIso).getTime() : NaN;
  const winEndMs = windowEndIso ? new Date(windowEndIso).getTime() : NaN;
  const hasStart = Number.isFinite(winStartMs);
  const hasEnd = Number.isFinite(winEndMs);

  const intervals = [];
  for (const s of sessions || []) {
    const rawStart = new Date(s.startTime).getTime();
    const rawEnd = new Date(s.endTime).getTime();
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || rawEnd <= rawStart) continue;
    const startMs = hasStart ? Math.max(rawStart, winStartMs) : rawStart;
    const endMs = hasEnd ? Math.min(rawEnd, winEndMs) : rawEnd;
    if (endMs > startMs) intervals.push({ startMs, endMs });
  }

  if (intervals.length === 0) return 0;
  intervals.sort((a, b) => a.startMs - b.startMs);

  const merged = [{ ...intervals[0] }];
  for (let i = 1; i < intervals.length; i++) {
    const cur = intervals[i];
    const last = merged[merged.length - 1];
    if (cur.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, cur.endMs);
    } else {
      merged.push({ ...cur });
    }
  }

  const totalMs = merged.reduce((sum, item) => sum + (item.endMs - item.startMs), 0);
  return Math.round(totalMs / 60000);
}

function evaluateWatchedPercent(watchedMinutes, startIso, endIso, minAttendancePercent = 80) {
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  const scheduledMinutes =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? Math.max(1, Math.round((endMs - startMs) / 60000))
      : 1;

  const clampedWatched = Math.max(0, Math.min(scheduledMinutes, Math.round(watchedMinutes)));
  const watchedPercent = Number(Math.min(100, (clampedWatched / scheduledMinutes) * 100).toFixed(2));
  const threshold = Math.min(100, Math.max(1, Number(minAttendancePercent || 80)));

  return {
    watchedMinutes: clampedWatched,
    watchedPercent,
    status: watchedPercent >= threshold ? 'presente' : 'noshow',
  };
}

function parseMeetDurationMinutes(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return 0;

  const colonMatch = clean.match(/^(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (colonMatch) {
    if (colonMatch[3] !== undefined) {
      return Math.round(Number(colonMatch[1]) * 60 + Number(colonMatch[2]) + Number(colonMatch[3]) / 60);
    }
    return Math.round(Number(colonMatch[1]) + Number(colonMatch[2]) / 60);
  }

  let total = 0;
  let matched = false;
  const h = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hora|horas)\b/);
  if (h) {
    total += Number(h[1].replace(',', '.')) * 60;
    matched = true;
  }
  const m = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:m|min|mins|minuto|minutos)\b/);
  if (m) {
    total += Number(m[1].replace(',', '.'));
    matched = true;
  }
  const s = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:s|sec|seg|segundo|segundos)\b/);
  if (s) {
    total += Number(s[1].replace(',', '.')) / 60;
    matched = true;
  }
  if (matched) return Math.round(total);

  const num = Number(clean.replace(',', '.'));
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

function splitCsvRow(line, delimiter) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseMeetAttendanceCsv(csvText) {
  const clean = String(csvText || '').replace(/^\uFEFF/, '').trim();
  if (!clean) return [];

  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  let headerIdx = 0;
  for (let i = 0; i < Math.min(5, lines.length); i++) {
    const norm = normalizeParticipantText(lines[i]);
    if (
      (norm.includes('email') || norm.includes('e mail') || norm.includes('nome') || norm.includes('first name')) &&
      (norm.includes('duracao') || norm.includes('duration') || norm.includes('entrada') || norm.includes('joined'))
    ) {
      headerIdx = i;
      break;
    }
  }

  const hLine = lines[headerIdx];
  const commaCount = (hLine.match(/,/g) || []).length;
  const semiCount = (hLine.match(/;/g) || []).length;
  const tabCount = (hLine.match(/\t/g) || []).length;
  const delimiter =
    tabCount >= semiCount && tabCount >= commaCount && tabCount > 0
      ? '\t'
      : semiCount >= commaCount && semiCount > 0
      ? ';'
      : ',';

  const headers = splitCsvRow(hLine, delimiter).map(normalizeParticipantText);
  const findCol = (cands) => headers.findIndex((h) => cands.some((c) => h === c || h.includes(c)));

  const firstIdx = findCol(['first name', 'primeiro nome', 'nome']);
  const lastIdx = findCol(['last name', 'sobrenome', 'apelido']);
  const fullIdx = findCol(['full name', 'nome completo', 'participante', 'participant']);
  const emailIdx = findCol(['e mail', 'email']);
  const durIdx = findCol(['duracao', 'duration', 'tempo na reuniao']);
  const inIdx = findCol(['hora de entrada', 'time joined', 'entrada']);
  const outIdx = findCol(['hora de saida', 'time exited', 'saida']);

  if (durIdx === -1 && (inIdx === -1 || outIdx === -1)) return [];

  const aggregated = new Map();
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i], delimiter);
    const email = emailIdx >= 0 ? String(cols[emailIdx] || '').trim().toLowerCase() : '';
    const first = firstIdx >= 0 ? String(cols[firstIdx] || '').trim() : '';
    const last = lastIdx >= 0 ? String(cols[lastIdx] || '').trim() : '';
    const full = fullIdx >= 0 ? String(cols[fullIdx] || '').trim() : '';
    const displayName = (full || `${first} ${last}`.trim()).trim();

    if (!email && !displayName) continue;

    let mins = durIdx >= 0 ? parseMeetDurationMinutes(cols[durIdx] || '') : 0;
    if (mins === 0 && inIdx >= 0 && outIdx >= 0) {
      mins = mergeMeetSessions([{ startTime: cols[inIdx] || '', endTime: cols[outIdx] || '' }]);
    }

    const key = email || normalizeParticipantText(displayName);
    const prev = aggregated.get(key);
    if (prev) {
      prev.durationMinutes += mins;
    } else {
      aggregated.set(key, {
        displayName: displayName || email,
        email,
        durationMinutes: mins,
      });
    }
  }

  return Array.from(aggregated.values());
}

async function fetchMeetJson(url, accessToken) {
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

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'POST,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'training_sync_meet', 20)) {
    return res.status(429).json({ error: 'Muitas tentativas de sincronização. Aguarde alguns minutos.' });
  }

  const auth = await authorizeManagerOrRh(req);
  if (auth.status !== 200) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const authUser = auth.user;
  if (!authUser?.companyId || !isUuid(authUser.companyId)) {
    return res.status(403).json({ error: 'Gestor sem organização vinculada.' });
  }

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Serviço indisponível no servidor.' });
  }

  const parsed = safeParseJsonBody(req);
  if (!parsed.ok) {
    return res.status(400).json({ error: parsed.error });
  }

  try {
    const body = parsed.data;
    const trainingId = String(body.trainingId || req.query?.id || '').trim();
    if (!isUuid(trainingId)) {
      return res.status(400).json({ error: 'Identificador de treinamento inválido.' });
    }

    const mode = String(body.mode || 'manual').trim();
    if (!['meet_api', 'meet_csv', 'manual'].includes(mode)) {
      return res.status(400).json({ error: 'Modo de apuração inválido.' });
    }

    const { data: training, error: trainingErr } = await supabaseAdmin
      .from('TAB_Treinamento')
      .select('*')
      .eq('Idf_Treinamento', trainingId)
      .eq('Idf_Empresa', authUser.companyId)
      .eq('Flg_Ativo', true)
      .maybeSingle();

    if (trainingErr) {
      return res.status(500).json({ error: 'Erro ao consultar treinamento.' });
    }
    if (!training) {
      return res.status(404).json({ error: 'Treinamento não encontrado para a sua organização.' });
    }

    const { data: enrollments, error: enrollErr } = await supabaseAdmin
      .from('TAB_Treinamento_Inscricao')
      .select('*, TAB_Colaborador(Idf_Colaborador, Nme_Colaborador, Eml_Corporativo, Tpo_Cargo)')
      .eq('Idf_Treinamento', trainingId)
      .eq('Idf_Empresa', authUser.companyId)
      .in('Tpo_Status', ['confirmado', 'presente', 'noshow']);

    if (enrollErr) {
      return res.status(500).json({ error: 'Erro ao consultar inscritos do treinamento.' });
    }

    const activeEnrollments = Array.isArray(enrollments) ? enrollments : [];
    const startMs = new Date(training.Dta_Inicio).getTime();
    const endMs = new Date(training.Dta_Fim).getTime();
    const scheduledMinutes =
      Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
        ? Math.max(1, Math.round((endMs - startMs) / 60000))
        : 60;

    const decisions = [];

    if (mode === 'meet_api') {
      const accessToken = String(body.googleAccessToken || process.env.GOOGLE_MEET_ACCESS_TOKEN || '')
        .replace(/^Bearer\s+/i, '')
        .trim();
      if (!accessToken) {
        return res.status(400).json({
          error:
            'Token Google Workspace OAuth ausente (escopo meetings.space.readonly). Informe o token ou importe o CSV de presença do Google Meet.',
        });
      }

      const meetCode = String(training.Cod_Meet_Room || extractMeetCodeFromUrl(training.Url_Meet) || '')
        .trim()
        .toLowerCase();
      if (!MEET_CODE_STRICT_RE.test(meetCode)) {
        return res.status(400).json({ error: 'Código da sala Google Meet inválido ou ausente.' });
      }

      const confRes = await fetchMeetJson(
        `https://meet.googleapis.com/v2/conferenceRecords?filter=${encodeURIComponent(`space.meeting_code="${meetCode}"`)}`,
        accessToken
      );

      if (!confRes.ok) {
        return res.status(confRes.status === 401 || confRes.status === 403 ? 401 : 502).json({
          error: 'Falha ao consultar conferência na Google Meet API v2. Verifique permissões OAuth.',
        });
      }

      const records = Array.isArray(confRes.data?.conferenceRecords) ? confRes.data.conferenceRecords : [];
      if (records.length === 0) {
        return res.status(404).json({ error: `Nenhuma conferência encontrada no Google Meet para ${meetCode}.` });
      }

      let chosen = records[0];
      const windowOverlap = records.find((r) => {
        const rStart = new Date(r.startTime || '').getTime();
        return Number.isFinite(rStart) && rStart >= startMs - 45 * 60 * 1000 && rStart <= endMs + 90 * 60 * 1000;
      });
      if (windowOverlap) chosen = windowOverlap;

      if (!chosen?.name || !CONFERENCE_RECORD_RE.test(chosen.name)) {
        return res.status(502).json({ error: 'Recurso de conferência inválido retornado pela API do Meet.' });
      }

      const participantsRes = await fetchMeetJson(
        `https://meet.googleapis.com/v2/${chosen.name}/participants?pageSize=200`,
        accessToken
      );
      if (!participantsRes.ok) {
        return res.status(502).json({ error: 'Erro ao consultar participantes da conferência.' });
      }

      const minutesByName = new Map();
      const participants = Array.isArray(participantsRes.data?.participants) ? participantsRes.data.participants : [];
      for (const participant of participants) {
        if (typeof participant?.name !== 'string' || !PARTICIPANT_RESOURCE_RE.test(participant.name)) continue;
        const displayName =
          participant?.signedinUser?.displayName ||
          participant?.anonymousUser?.displayName ||
          participant?.phoneUser?.displayName ||
          '';
        const normName = normalizeParticipantText(displayName);
        if (!normName) continue;

        const sessionsRes = await fetchMeetJson(
          `https://meet.googleapis.com/v2/${participant.name}/participantSessions?pageSize=200`,
          accessToken
        );
        if (!sessionsRes.ok) continue;

        const rawSessions = Array.isArray(sessionsRes.data?.participantSessions)
          ? sessionsRes.data.participantSessions
          : [];
        const mins = mergeMeetSessions(
          rawSessions.map((s) => ({
            startTime: String(s.startTime || ''),
            endTime: String(s.endTime || chosen.endTime || training.Dta_Fim),
          })),
          training.Dta_Inicio,
          training.Dta_Fim
        );
        minutesByName.set(normName, Math.max(minutesByName.get(normName) || 0, mins));
      }

      for (const enrollment of activeEnrollments) {
        const empName = normalizeParticipantText(enrollment?.TAB_Colaborador?.Nme_Colaborador);
        const mins = (empName && minutesByName.get(empName)) || 0;
        const evalRes = evaluateWatchedPercent(
          mins,
          training.Dta_Inicio,
          training.Dta_Fim,
          training.Num_Percentual_Minimo_Presenca
        );
        decisions.push({ enrollment, ...evalRes, absenceJustification: null });
      }
    } else if (mode === 'meet_csv') {
      const csvContent = typeof body.csvContent === 'string' ? body.csvContent : '';
      if (!csvContent.trim() || csvContent.length > MAX_CSV_CHARS) {
        return res.status(400).json({ error: 'Arquivo CSV ausente ou acima do limite de 45KB.' });
      }

      const rows = parseMeetAttendanceCsv(csvContent);
      if (rows.length === 0) {
        return res.status(400).json({ error: 'Nenhum participante válido localizado no CSV do Google Meet.' });
      }

      const byEmail = new Map();
      const byName = new Map();
      for (const row of rows) {
        if (row.email) byEmail.set(row.email.trim().toLowerCase(), row.durationMinutes);
        if (row.displayName) byName.set(normalizeParticipantText(row.displayName), row.durationMinutes);
      }

      for (const enrollment of activeEnrollments) {
        const email = String(enrollment?.TAB_Colaborador?.Eml_Corporativo || '').trim().toLowerCase();
        const name = normalizeParticipantText(enrollment?.TAB_Colaborador?.Nme_Colaborador);
        const mins =
          (email ? byEmail.get(email) : undefined) ??
          (name ? byName.get(name) : undefined) ??
          0;
        const evalRes = evaluateWatchedPercent(
          mins,
          training.Dta_Inicio,
          training.Dta_Fim,
          training.Num_Percentual_Minimo_Presenca
        );
        decisions.push({ enrollment, ...evalRes, absenceJustification: null });
      }
    } else {
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) {
        return res.status(400).json({ error: 'Informe a lista de presenças para apuração manual.' });
      }

      const mapById = new Map(activeEnrollments.map((e) => [e.Idf_Inscricao, e]));
      for (const item of items) {
        if (!item?.enrollmentId || !isUuid(item.enrollmentId)) continue;
        const enrollment = mapById.get(item.enrollmentId);
        if (!enrollment) continue;

        const status =
          item.status === 'presente' || item.status === 'cancelado_antecipado' ? item.status : 'noshow';
        const mins =
          status === 'presente'
            ? Math.max(0, Math.round(Number(item.watchedMinutes ?? scheduledMinutes)))
            : Math.max(0, Math.round(Number(item.watchedMinutes ?? 0)));
        const pct =
          status === 'presente'
            ? Number(Math.min(100, Math.max(0, (mins / scheduledMinutes) * 100)).toFixed(2))
            : 0;

        decisions.push({
          enrollment,
          status,
          watchedMinutes: mins,
          watchedPercent: pct,
          absenceJustification: item.absenceJustification
            ? String(item.absenceJustification).trim().slice(0, 500)
            : null,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const processedItems = [];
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
        const { data: existingOrigin } = await supabaseAdmin
          .from('TAB_Treinamento_Penalidade')
          .select('Idf_Penalidade')
          .eq('Idf_Inscricao_Origem', d.enrollment.Idf_Inscricao)
          .maybeSingle();

        if (!existingOrigin) {
          const { data: latestPenalty } = await supabaseAdmin
            .from('TAB_Treinamento_Penalidade')
            .select('Num_Faltas_Acumuladas, Num_Treinamentos_Suspensos_Restantes')
            .eq('Idf_Colaborador', d.enrollment.Idf_Colaborador)
            .eq('Idf_Empresa', authUser.companyId)
            .order('Dta_Registro', { ascending: false })
            .limit(1)
            .maybeSingle();

          const nextTotal = Math.max(0, Number(latestPenalty?.Num_Faltas_Acumuladas || 0)) + 1;
          const nextRem =
            Math.max(0, Number(latestPenalty?.Num_Treinamentos_Suspensos_Restantes || 0)) + nextTotal;

          const { data: insertedPen } = await supabaseAdmin
            .from('TAB_Treinamento_Penalidade')
            .insert({
              Idf_Empresa: authUser.companyId,
              Idf_Colaborador: d.enrollment.Idf_Colaborador,
              Idf_Inscricao_Origem: d.enrollment.Idf_Inscricao,
              Num_Faltas_Acumuladas: nextTotal,
              Num_Treinamentos_Suspensos_Restantes: nextRem,
              Des_Motivo: `No-Show em "${training.Nme_Titulo}" (suspensão de ${nextTotal} treinamento(s)).`,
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

    return res.status(200).json({
      ok: true,
      mode,
      processedCount: processedItems.length,
      presentCount,
      noShowCount,
      items: processedItems,
    });
  } catch {
    return res.status(500).json({ error: 'Erro interno ao sincronizar presença do treinamento.' });
  }
}
