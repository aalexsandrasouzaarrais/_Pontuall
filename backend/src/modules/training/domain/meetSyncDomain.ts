export type BackendAttendanceMode = 'daily_api' | 'meet_api' | 'meet_csv' | 'manual';

export interface BackendMeetSession {
  startTime: string;
  endTime: string;
}

export interface DailyParticipantRecord {
  user_id?: string | null;
  user_name?: string | null;
  join_time?: number;
  duration?: number;
}

export interface BackendCsvRow {
  displayName: string;
  email: string;
  durationMinutes: number;
}

const MEET_CODE_STRICT_RE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i;
const MEET_CONFERENCE_RECORD_RE = /^conferenceRecords\/[a-zA-Z0-9._-]+$/;
const DAILY_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.daily\.co$/i;
const DAILY_ROOM_PATH_RE = /^\/([a-zA-Z0-9_-]{2,128})(?:\/|$)/;
const DAILY_ROOM_NAME_RE = /^[a-zA-Z0-9_-]{2,128}$/;
const DAILY_AUTO_ROOM_CODE_RE = /^trn-[a-z0-9_-]+$/i;

export function isValidGoogleMeetCode(code?: string | null): boolean {
  if (typeof code !== 'string') return false;
  return MEET_CODE_STRICT_RE.test(code.trim());
}

export function extractMeetCodeFromUrl(url?: string | null): string | null {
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

export function extractDailyRoomNameFromUrl(url?: string | null): string | null {
  if (typeof url !== 'string') return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'https:' || !DAILY_HOST_RE.test(parsed.hostname)) {
      return null;
    }
    const m = DAILY_ROOM_PATH_RE.exec(parsed.pathname);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export function isValidDailyRoomName(name?: string | null): boolean {
  if (typeof name !== 'string') return false;
  return DAILY_ROOM_NAME_RE.test(name.trim());
}

export function detectVideoProviderFromTraining(
  url?: string | null,
  roomCode?: string | null
): 'daily' | 'google_meet' | 'none' {
  if (extractDailyRoomNameFromUrl(url)) return 'daily';
  if (extractMeetCodeFromUrl(url)) return 'google_meet';

  const cleanCode = typeof roomCode === 'string' ? roomCode.trim() : '';
  if (MEET_CODE_STRICT_RE.test(cleanCode)) return 'google_meet';
  if (DAILY_AUTO_ROOM_CODE_RE.test(cleanCode)) return 'daily';
  return 'none';
}

export function isValidMeetConferenceRecordName(name?: string | null): boolean {
  if (typeof name !== 'string') return false;
  return MEET_CONFERENCE_RECORD_RE.test(name.trim());
}

export function normalizeParticipantText(value?: string | null): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9@._-]+/g, ' ')
    .trim();
}

function toFirstLastKey(normalizedName: string): string {
  const words = normalizedName.split(/\s+/).filter(Boolean);
  if (words.length < 2) return '';
  return `${words[0]} ${words[words.length - 1]}`;
}

export function resolveMatchedParticipantMinutes(params: {
  employeeName?: string | null;
  employeeEmail?: string | null;
  minutesByNormalizedName: Map<string, number>;
  enrollmentFirstLastCounts?: Map<string, number>;
}): number {
  const normName = normalizeParticipantText(params.employeeName);
  if (normName && params.minutesByNormalizedName.has(normName)) {
    return params.minutesByNormalizedName.get(normName) || 0;
  }

  const emailLocal = String(params.employeeEmail || '').split('@')[0];
  const normEmailPrefix = normalizeParticipantText(emailLocal);
  if (normEmailPrefix && params.minutesByNormalizedName.has(normEmailPrefix)) {
    return params.minutesByNormalizedName.get(normEmailPrefix) || 0;
  }

  const empFirstLast = normName ? toFirstLastKey(normName) : '';
  if (!empFirstLast) return 0;

  if (params.enrollmentFirstLastCounts && (params.enrollmentFirstLastCounts.get(empFirstLast) || 0) > 1) {
    return 0;
  }

  if (params.minutesByNormalizedName.has(empFirstLast)) {
    return params.minutesByNormalizedName.get(empFirstLast) || 0;
  }

  const matchingEntries: number[] = [];
  for (const [participantKey, mins] of params.minutesByNormalizedName.entries()) {
    if (toFirstLastKey(participantKey) === empFirstLast) {
      matchingEntries.push(mins);
    }
  }

  return matchingEntries.length === 1 ? matchingEntries[0] : 0;
}

export function buildEnrollmentFirstLastCounts(
  employeeNames: Array<string | null | undefined>
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const rawName of employeeNames) {
    const firstLast = toFirstLastKey(normalizeParticipantText(rawName));
    if (!firstLast) continue;
    counts.set(firstLast, (counts.get(firstLast) || 0) + 1);
  }
  return counts;
}

function computeMergedDurationMs(
  sessions: BackendMeetSession[],
  windowStartIso?: string,
  windowEndIso?: string
): number {
  const winStartMs = windowStartIso ? new Date(windowStartIso).getTime() : NaN;
  const winEndMs = windowEndIso ? new Date(windowEndIso).getTime() : NaN;
  const hasStart = Number.isFinite(winStartMs);
  const hasEnd = Number.isFinite(winEndMs);

  const intervals: { startMs: number; endMs: number }[] = [];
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

  return merged.reduce((sum, item) => sum + (item.endMs - item.startMs), 0);
}

export function mergeMeetSessions(
  sessions: BackendMeetSession[],
  windowStartIso?: string,
  windowEndIso?: string
): number {
  return Math.round(computeMergedDurationMs(sessions, windowStartIso, windowEndIso) / 60000);
}

export function aggregateDailyParticipantMinutes(
  participants: DailyParticipantRecord[]
): {
  minutesByUserId: Map<string, number>;
  minutesByNormalizedName: Map<string, number>;
  matchedSessionsCount: number;
} {
  const intervalsByUserId = new Map<string, BackendMeetSession[]>();
  const intervalsByName = new Map<string, BackendMeetSession[]>();
  let matchedSessionsCount = 0;

  for (const record of participants || []) {
    const joinTime = Number(record?.join_time);
    const duration = Number(record?.duration);
    if (!Number.isFinite(joinTime) || joinTime <= 0 || !Number.isFinite(duration) || duration <= 0) {
      continue;
    }

    const interval: BackendMeetSession = {
      startTime: new Date(joinTime * 1000).toISOString(),
      endTime: new Date((joinTime + duration) * 1000).toISOString(),
    };
    matchedSessionsCount += 1;

    const userId = typeof record?.user_id === 'string' ? record.user_id.trim() : '';
    if (userId) {
      const list = intervalsByUserId.get(userId) || [];
      list.push(interval);
      intervalsByUserId.set(userId, list);
    }

    const normName = normalizeParticipantText(record?.user_name);
    if (normName) {
      const list = intervalsByName.get(normName) || [];
      list.push(interval);
      intervalsByName.set(normName, list);
    }
  }

  const toMinutes = (sessions: BackendMeetSession[]): number => {
    const totalMs = computeMergedDurationMs(sessions);
    return totalMs > 0 ? Math.max(1, Math.round(totalMs / 60000)) : 0;
  };

  const minutesByUserId = new Map<string, number>();
  for (const [uid, sessions] of intervalsByUserId.entries()) {
    minutesByUserId.set(uid, toMinutes(sessions));
  }

  const minutesByNormalizedName = new Map<string, number>();
  for (const [name, sessions] of intervalsByName.entries()) {
    minutesByNormalizedName.set(name, toMinutes(sessions));
  }

  return {
    minutesByUserId,
    minutesByNormalizedName,
    matchedSessionsCount,
  };
}

export function evaluateWatchedPercent(
  watchedMinutes: number,
  startIso: string,
  endIso: string,
  minAttendancePercent = 80
): { watchedMinutes: number; watchedPercent: number; status: 'presente' | 'noshow' } {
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

export function parseMeetDurationMinutes(raw: string): number {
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

function splitCsvRow(line: string, delimiter: ',' | ';' | '\t'): string[] {
  const out: string[] = [];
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

export function parseMeetAttendanceCsv(csvText: string): BackendCsvRow[] {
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
  const delimiter: ',' | ';' | '\t' =
    tabCount >= semiCount && tabCount >= commaCount && tabCount > 0
      ? '\t'
      : semiCount >= commaCount && semiCount > 0
      ? ';'
      : ',';

  const headers = splitCsvRow(hLine, delimiter).map(normalizeParticipantText);
  const findCol = (cands: string[]) => headers.findIndex((h) => cands.some((c) => h === c || h.includes(c)));

  const firstIdx = findCol(['first name', 'primeiro nome', 'nome']);
  const lastIdx = findCol(['last name', 'sobrenome', 'apelido']);
  const fullIdx = findCol(['full name', 'nome completo', 'participante', 'participant']);
  const emailIdx = findCol(['e mail', 'email']);
  const durIdx = findCol(['duracao', 'duration', 'tempo na reuniao']);
  const inIdx = findCol(['hora de entrada', 'time joined', 'entrada']);
  const outIdx = findCol(['hora de saida', 'time exited', 'saida']);

  if (durIdx === -1 && (inIdx === -1 || outIdx === -1)) return [];

  const aggregated = new Map<string, BackendCsvRow>();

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

export function calculateProgressiveNoShowPenalty(
  previousTotalNoShows: number,
  previousRemainingSuspended: number
): {
  newTotalNoShows: number;
  addedSuspensions: number;
  newRemainingSuspended: number;
} {
  const prevTotal = Math.max(0, Math.floor(Number(previousTotalNoShows) || 0));
  const prevRem = Math.max(0, Math.floor(Number(previousRemainingSuspended) || 0));
  const newTotalNoShows = prevTotal + 1;
  return {
    newTotalNoShows,
    addedSuspensions: newTotalNoShows,
    newRemainingSuspended: prevRem + newTotalNoShows,
  };
}
