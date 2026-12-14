import {
  AttendanceReconciliationItem,
  MeetAttendanceEvaluation,
  MeetParticipantSession,
  ParsedMeetCsvRow,
  Training,
  TrainingEnrollment,
} from '../types/training';

export const DEFAULT_MIN_ATTENDANCE_PERCENT = 80;

interface TimestampInterval {
  startMs: number;
  endMs: number;
}

/**
 * Normaliza, recorta pela janela oficial da aula e mescla intervalos sobrepostos
 * (quedas/reconexoes ou multiplas abas) sem contabilizar minutos duplicados.
 */
export function mergeParticipantSessions(
  sessions: MeetParticipantSession[],
  windowStartIso?: string,
  windowEndIso?: string
): { mergedIntervals: TimestampInterval[]; totalMinutes: number } {
  const winStartMs = windowStartIso ? new Date(windowStartIso).getTime() : NaN;
  const winEndMs = windowEndIso ? new Date(windowEndIso).getTime() : NaN;
  const hasWinStart = Number.isFinite(winStartMs);
  const hasWinEnd = Number.isFinite(winEndMs);

  const normalized: TimestampInterval[] = [];

  for (const session of sessions || []) {
    const rawStart = new Date(session.startTime).getTime();
    const rawEnd = new Date(session.endTime).getTime();
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || rawEnd <= rawStart) {
      continue;
    }

    const startMs = hasWinStart ? Math.max(rawStart, winStartMs) : rawStart;
    const endMs = hasWinEnd ? Math.min(rawEnd, winEndMs) : rawEnd;
    if (endMs > startMs) {
      normalized.push({ startMs, endMs });
    }
  }

  if (normalized.length === 0) {
    return { mergedIntervals: [], totalMinutes: 0 };
  }

  normalized.sort((a, b) => a.startMs - b.startMs);

  const merged: TimestampInterval[] = [{ ...normalized[0] }];
  for (let i = 1; i < normalized.length; i++) {
    const current = normalized[i];
    const last = merged[merged.length - 1];
    if (current.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, current.endMs);
    } else {
      merged.push({ ...current });
    }
  }

  const totalMs = merged.reduce((acc, interval) => acc + (interval.endMs - interval.startMs), 0);
  const totalMinutes = Math.round(totalMs / 60000);

  return { mergedIntervals: merged, totalMinutes };
}

/**
 * Avalia se o participante atingiu o percentual minimo de presenca exigido (padrao 80%).
 */
export function evaluateMeetAttendance(params: {
  sessions: MeetParticipantSession[];
  trainingStartIso: string;
  trainingEndIso: string;
  minAttendancePercent?: number;
}): MeetAttendanceEvaluation {
  const threshold = Math.min(
    100,
    Math.max(1, Number(params.minAttendancePercent ?? DEFAULT_MIN_ATTENDANCE_PERCENT))
  );
  const startMs = new Date(params.trainingStartIso).getTime();
  const endMs = new Date(params.trainingEndIso).getTime();
  const scheduledMinutes =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? Math.max(1, Math.round((endMs - startMs) / 60000))
      : 1;

  const { totalMinutes } = mergeParticipantSessions(
    params.sessions,
    params.trainingStartIso,
    params.trainingEndIso
  );

  const watchedMinutes = Math.min(scheduledMinutes, totalMinutes);
  const watchedPercent = Number(Math.min(100, (watchedMinutes / scheduledMinutes) * 100).toFixed(2));
  const meetsThreshold = watchedPercent >= threshold;

  return {
    watchedMinutes,
    scheduledMinutes,
    watchedPercent,
    status: meetsThreshold ? 'presente' : 'noshow',
    meetsThreshold,
  };
}

/**
 * Converte textos de duracao exportados pelo relatorio do Google Meet para minutos inteiros.
 * Exemplos suportados: "1 h 15 min", "45 min", "50 min 30 s", "01:15:00", "45".
 */
export function parseMeetDurationToMinutes(raw: string): number {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return 0;

  // Formato HH:MM:SS ou MM:SS
  const colonMatch = clean.match(/^(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (colonMatch) {
    if (colonMatch[3] !== undefined) {
      const h = Number(colonMatch[1]);
      const m = Number(colonMatch[2]);
      const s = Number(colonMatch[3]);
      return Math.round(h * 60 + m + s / 60);
    }
    const m = Number(colonMatch[1]);
    const s = Number(colonMatch[2]);
    return Math.round(m + s / 60);
  }

  let totalMinutes = 0;
  let matchedUnit = false;

  const hourMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hora|horas)\b/);
  if (hourMatch) {
    totalMinutes += Number(hourMatch[1].replace(',', '.')) * 60;
    matchedUnit = true;
  }

  const minMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:m|min|mins|minuto|minutos)\b/);
  if (minMatch) {
    totalMinutes += Number(minMatch[1].replace(',', '.'));
    matchedUnit = true;
  }

  const secMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(?:s|sec|seg|segundo|segundos)\b/);
  if (secMatch) {
    totalMinutes += Number(secMatch[1].replace(',', '.')) / 60;
    matchedUnit = true;
  }

  if (matchedUnit) {
    return Math.round(totalMinutes);
  }

  const numericOnly = Number(clean.replace(',', '.'));
  return Number.isFinite(numericOnly) && numericOnly > 0 ? Math.round(numericOnly) : 0;
}

function normalizeHeaderName(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function detectCsvDelimiter(headerLine: string): ',' | ';' | '\t' {
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  let inQuotes = false;

  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semis++;
      else if (ch === '\t') tabs++;
    }
  }

  if (tabs >= semis && tabs >= commas && tabs > 0) return '\t';
  if (semis >= commas && semis > 0) return ';';
  return ',';
}

function splitCsvRow(line: string, delimiter: ',' | ';' | '\t'): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

/**
 * Parser puro do CSV oficial de presenca do Google Meet (PT-BR e EN),
 * agregando reconexoes do mesmo participante por e-mail (ou nome quando ausente).
 */
export function parseGoogleMeetAttendanceCsv(csvText: string): ParsedMeetCsvRow[] {
  const cleanText = String(csvText || '').replace(/^\uFEFF/, '').trim();
  if (!cleanText) return [];

  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return [];

  // Localiza linha de cabecalho (alguns CSVs do Meet trazem metadados antes do cabecalho)
  let headerIdx = 0;
  for (let i = 0; i < Math.min(5, lines.length); i++) {
    const normalized = normalizeHeaderName(lines[i]);
    if (
      (normalized.includes('email') || normalized.includes('e mail') || normalized.includes('nome') || normalized.includes('first name')) &&
      (normalized.includes('duracao') || normalized.includes('duration') || normalized.includes('hora de entrada') || normalized.includes('time joined'))
    ) {
      headerIdx = i;
      break;
    }
  }

  const delimiter = detectCsvDelimiter(lines[headerIdx]);
  const headers = splitCsvRow(lines[headerIdx], delimiter).map(normalizeHeaderName);

  const findCol = (candidates: string[]): number =>
    headers.findIndex((h) => candidates.some((cand) => h === cand || h.includes(cand)));

  const firstNameIdx = findCol(['first name', 'primeiro nome', 'nome']);
  const lastNameIdx = findCol(['last name', 'sobrenome', 'apelido']);
  const fullNameIdx = findCol(['full name', 'nome completo', 'participante', 'participant']);
  const emailIdx = findCol(['e mail', 'email']);
  const durationIdx = findCol(['duracao', 'duration', 'tempo na reuniao']);
  const joinedIdx = findCol(['hora de entrada', 'time joined', 'entrada']);
  const exitedIdx = findCol(['hora de saida', 'time exited', 'saida']);

  if (durationIdx === -1 && (joinedIdx === -1 || exitedIdx === -1)) {
    return [];
  }

  const byKey = new Map<string, ParsedMeetCsvRow>();

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i], delimiter);
    const rawEmail = emailIdx >= 0 ? String(cols[emailIdx] || '').trim().toLowerCase() : '';
    const first = firstNameIdx >= 0 ? String(cols[firstNameIdx] || '').trim() : '';
    const last = lastNameIdx >= 0 ? String(cols[lastNameIdx] || '').trim() : '';
    const full = fullNameIdx >= 0 ? String(cols[fullNameIdx] || '').trim() : '';
    const displayName = (full || `${first} ${last}`.trim()).trim();

    if (!rawEmail && !displayName) continue;

    let minutes = durationIdx >= 0 ? parseMeetDurationToMinutes(cols[durationIdx] || '') : 0;
    const joinedAt = joinedIdx >= 0 ? String(cols[joinedIdx] || '').trim() : undefined;
    const exitedAt = exitedIdx >= 0 ? String(cols[exitedIdx] || '').trim() : undefined;

    if (minutes === 0 && joinedAt && exitedAt) {
      const { totalMinutes } = mergeParticipantSessions([{ startTime: joinedAt, endTime: exitedAt }]);
      minutes = totalMinutes;
    }

    const key = rawEmail || normalizeHeaderName(displayName);
    const existing = byKey.get(key);
    if (existing) {
      existing.durationMinutes += minutes;
      existing.rawLinesCount += 1;
      if (!existing.displayName && displayName) existing.displayName = displayName;
      if (joinedAt && (!existing.joinedAt || joinedAt < existing.joinedAt)) existing.joinedAt = joinedAt;
      if (exitedAt && (!existing.exitedAt || exitedAt > existing.exitedAt)) existing.exitedAt = exitedAt;
    } else {
      byKey.set(key, {
        displayName: displayName || rawEmail,
        email: rawEmail,
        durationMinutes: minutes,
        joinedAt,
        exitedAt,
        rawLinesCount: 1,
      });
    }
  }

  return Array.from(byKey.values());
}

/**
 * Concilia os inscritos confirmados com as linhas agregadas do CSV do Google Meet.
 */
export function reconcileMeetCsvWithEnrollments(params: {
  training: Pick<Training, 'startAt' | 'endAt' | 'minAttendancePercent'>;
  enrollments: TrainingEnrollment[];
  csvRows: ParsedMeetCsvRow[];
}): AttendanceReconciliationItem[] {
  const startMs = new Date(params.training.startAt).getTime();
  const endMs = new Date(params.training.endAt).getTime();
  const scheduledMinutes =
    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? Math.max(1, Math.round((endMs - startMs) / 60000))
      : 1;

  const threshold = Math.min(
    100,
    Math.max(1, Number(params.training.minAttendancePercent ?? DEFAULT_MIN_ATTENDANCE_PERCENT))
  );

  const rowByEmail = new Map<string, ParsedMeetCsvRow>();
  const rowByName = new Map<string, ParsedMeetCsvRow>();

  for (const row of params.csvRows) {
    if (row.email) rowByEmail.set(row.email.trim().toLowerCase(), row);
    if (row.displayName) rowByName.set(normalizeHeaderName(row.displayName), row);
  }

  return params.enrollments
    .filter((e) => e.status === 'confirmado' || e.status === 'presente' || e.status === 'noshow')
    .map((enrollment) => {
      const emailKey = String(enrollment.employeeEmail || '').trim().toLowerCase();
      const nameKey = normalizeHeaderName(enrollment.employeeName || '');
      const matched = (emailKey && rowByEmail.get(emailKey)) || (nameKey && rowByName.get(nameKey)) || null;

      const watchedMinutes = matched ? Math.min(scheduledMinutes, matched.durationMinutes) : 0;
      const watchedPercent = Number(Math.min(100, (watchedMinutes / scheduledMinutes) * 100).toFixed(2));
      const status: 'presente' | 'noshow' = watchedPercent >= threshold ? 'presente' : 'noshow';

      return {
        enrollmentId: enrollment.id,
        employeeId: enrollment.employeeId,
        employeeName: enrollment.employeeName,
        status,
        watchedMinutes,
        watchedPercent,
        origin: 'meet_csv',
      };
    });
}
