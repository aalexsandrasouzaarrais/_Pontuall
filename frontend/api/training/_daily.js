import crypto from 'crypto';
import https from 'https';

const DAILY_API_BASE_URL = 'https://api.daily.co/v1';

const MEET_CODE_STRICT_RE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i;
const DAILY_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.daily\.co$/i;
const DAILY_ROOM_PATH_RE = /^\/([a-zA-Z0-9_-]{2,128})(?:\/|$)/;
const DAILY_ROOM_NAME_RE = /^[a-zA-Z0-9_-]{2,128}$/;
const DAILY_AUTO_ROOM_CODE_RE = /^trn-[a-z0-9_-]+$/i;

export function normalizeParticipantText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9@._-]+/g, ' ')
    .trim();
}

export function extractMeetCodeFromUrl(url) {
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

export function extractDailyRoomNameFromUrl(url) {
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

export function isValidDailyRoomName(name) {
  if (typeof name !== 'string') return false;
  return DAILY_ROOM_NAME_RE.test(name.trim());
}

export function detectVideoProviderFromTraining(url, roomCode) {
  if (extractDailyRoomNameFromUrl(url)) return 'daily';
  if (extractMeetCodeFromUrl(url)) return 'google_meet';

  const cleanCode = typeof roomCode === 'string' ? roomCode.trim() : '';
  if (MEET_CODE_STRICT_RE.test(cleanCode)) return 'google_meet';
  if (DAILY_AUTO_ROOM_CODE_RE.test(cleanCode)) return 'daily';
  return 'none';
}

export function computeMergedDurationMs(sessions, windowStartIso, windowEndIso) {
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

  return merged.reduce((sum, item) => sum + (item.endMs - item.startMs), 0);
}

export function aggregateDailyParticipantMinutes(participants) {
  const intervalsByUserId = new Map();
  const intervalsByName = new Map();
  let matchedSessionsCount = 0;

  for (const record of participants || []) {
    const joinTime = Number(record?.join_time);
    const duration = Number(record?.duration);
    if (!Number.isFinite(joinTime) || joinTime <= 0 || !Number.isFinite(duration) || duration <= 0) {
      continue;
    }

    const interval = {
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

  const toMinutes = (sessions) => {
    const totalMs = computeMergedDurationMs(sessions);
    return totalMs > 0 ? Math.max(1, Math.round(totalMs / 60000)) : 0;
  };

  const minutesByUserId = new Map();
  for (const [uid, sessions] of intervalsByUserId.entries()) {
    minutesByUserId.set(uid, toMinutes(sessions));
  }

  const minutesByNormalizedName = new Map();
  for (const [name, sessions] of intervalsByName.entries()) {
    minutesByNormalizedName.set(name, toMinutes(sessions));
  }

  return {
    minutesByUserId,
    minutesByNormalizedName,
    matchedSessionsCount,
  };
}

export function getDailyApiKey() {
  return String(process.env.DAILY_API_KEY || '').trim();
}

function generateDailyRoomName() {
  return `trn-${crypto.randomBytes(6).toString('hex')}`;
}

async function fetchDailyJson(path, options = {}) {
  const apiKey = getDailyApiKey();
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: 'DAILY_API_KEY não configurada no servidor.',
    };
  }

  const payload = options.body !== undefined ? JSON.stringify(options.body) : null;
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };
  if (payload !== null) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = Buffer.byteLength(payload, 'utf8');
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const req = https.request(
      `${DAILY_API_BASE_URL}${path}`,
      {
        method: options.method || 'GET',
        headers,
        timeout: 12000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const status = res.statusCode || 502;
          const raw = Buffer.concat(chunks).toString('utf8');
          let data = null;
          if (raw) {
            try {
              data = JSON.parse(raw);
            } catch {
              data = null;
            }
          }
          finish({ ok: status >= 200 && status < 300, status, data });
        });
        res.on('error', (err) => {
          const code = err?.code ? ` (${err.code})` : '';
          console.warn(`[training/_daily] Erro na resposta HTTPS Daily.co${code}`);
          finish({
            ok: false,
            status: 502,
            data: null,
            error: `Falha de rede ao comunicar com a API do Daily.co${code}.`,
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      finish({
        ok: false,
        status: 502,
        data: null,
        error: 'Tempo limite excedido ao comunicar com a API do Daily.co.',
      });
    });

    req.on('error', (err) => {
      const code = err?.code ? ` (${err.code})` : '';
      console.warn(`[training/_daily] Erro de rede ao conectar no Daily.co${code}`);
      finish({
        ok: false,
        status: 502,
        data: null,
        error: `Falha de rede ao comunicar com a API do Daily.co${code}.`,
      });
    });

    if (payload !== null) {
      req.write(payload);
    }
    req.end();
  });
}

export async function createDailyRoom(params = {}) {
  const nowUnix = Math.floor(Date.now() / 1000);
  const endMs = params.endAt ? new Date(params.endAt).getTime() : NaN;
  const endUnix = Number.isFinite(endMs) ? Math.floor(endMs / 1000) : nowUnix + 4 * 3600;
  const exp = Math.max(nowUnix + 4 * 3600, endUnix + 24 * 3600);
  const name = generateDailyRoomName();

  const res = await fetchDailyJson('/rooms', {
    method: 'POST',
    body: {
      name,
      privacy: 'public',
      properties: {
        exp,
        lang: 'pt-BR',
        enable_chat: true,
        enable_screenshare: true,
        enable_knocking: false,
      },
    },
  });

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: 401,
        error: 'DAILY_API_KEY inválida ou sem permissão no Daily.co.',
      };
    }
    return {
      ok: false,
      status: res.status || 502,
      error: res.error || res.data?.info || res.data?.error || 'Não foi possível criar a sala no Daily.co.',
    };
  }

  const roomName = String(res.data?.name || name).trim();
  const roomUrl = String(res.data?.url || '').trim();
  if (!roomName || !roomUrl) {
    return {
      ok: false,
      status: 502,
      error: 'O Daily.co retornou uma sala inválida sem URL.',
    };
  }

  return {
    ok: true,
    roomName,
    roomUrl,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export async function createDailyMeetingToken({
  roomName,
  userId,
  userName,
  isOwner,
  ttlSeconds = 6 * 3600,
}) {
  const cleanRoom = String(roomName || '').trim();
  if (!isValidDailyRoomName(cleanRoom)) {
    return { ok: false, status: 400, error: 'Nome de sala Daily.co inválido.' };
  }

  const ttl = Math.max(300, Math.floor(ttlSeconds));
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const cleanUserName = String(userName || 'Participante').trim().slice(0, 120) || 'Participante';

  const res = await fetchDailyJson('/meeting-tokens', {
    method: 'POST',
    body: {
      properties: {
        room_name: cleanRoom,
        user_id: String(userId || '').trim(),
        user_name: cleanUserName,
        is_owner: Boolean(isOwner),
        exp,
      },
    },
  });

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: 401,
        error: 'DAILY_API_KEY inválida ou sem permissão para gerar acesso à sala.',
      };
    }
    return {
      ok: false,
      status: res.status || 502,
      error: res.error || res.data?.info || res.data?.error || 'Não foi possível gerar token de entrada no Daily.co.',
    };
  }

  const token = String(res.data?.token || '').trim();
  if (!token) {
    return { ok: false, status: 502, error: 'Token vazio retornado pelo Daily.co.' };
  }

  return { ok: true, token };
}

export async function fetchDailyRoomAttendance({ roomName, trainingStartIso, trainingEndIso }) {
  const cleanRoom = String(roomName || '').trim();
  if (!isValidDailyRoomName(cleanRoom)) {
    return { ok: false, status: 400, error: 'Identificador da sala Daily.co inválido.' };
  }

  const meetingsRes = await fetchDailyJson(`/meetings?room=${encodeURIComponent(cleanRoom)}&limit=20`);
  if (!meetingsRes.ok) {
    if (meetingsRes.status === 401 || meetingsRes.status === 403) {
      return {
        ok: false,
        status: 401,
        error: 'DAILY_API_KEY inválida ou sem permissão no Daily.co.',
      };
    }
    return {
      ok: false,
      status: meetingsRes.status || 502,
      error: meetingsRes.error || 'Falha ao consultar sessões do treinamento no Daily.co.',
    };
  }

  const allMeetings = Array.isArray(meetingsRes.data?.data) ? meetingsRes.data.data : [];
  if (allMeetings.length === 0) {
    return {
      ok: false,
      status: 404,
      error: `Nenhuma sessão registrada no Daily.co para a sala ${cleanRoom}. Aguarde alguns instantes após o encerramento ou confirme se houve participantes na chamada.`,
    };
  }

  const startMs = trainingStartIso ? new Date(trainingStartIso).getTime() : NaN;
  const endMs = trainingEndIso ? new Date(trainingEndIso).getTime() : NaN;

  let candidates = allMeetings;
  if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
    const winStart = startMs - 24 * 3600 * 1000;
    const winEnd = endMs + 24 * 3600 * 1000;
    const overlapping = allMeetings.filter((m) => {
      const mStartMs = Number(m?.start_time) * 1000;
      return Number.isFinite(mStartMs) && mStartMs >= winStart && mStartMs <= winEnd;
    });
    if (overlapping.length > 0) {
      candidates = overlapping;
    }
  }

  const selectedMeetings = [...candidates]
    .sort((a, b) => Number(b?.start_time || 0) - Number(a?.start_time || 0))
    .slice(0, 5);

  const allParticipants = [];
  for (const meeting of selectedMeetings) {
    const meetingId = typeof meeting?.id === 'string' ? meeting.id.trim() : '';
    if (meetingId) {
      const partRes = await fetchDailyJson(`/meetings/${encodeURIComponent(meetingId)}/participants?limit=200`);
      if (partRes.ok && Array.isArray(partRes.data?.data)) {
        allParticipants.push(...partRes.data.data);
        continue;
      }
    }
    if (Array.isArray(meeting?.participants)) {
      allParticipants.push(...meeting.participants);
    }
  }

  const aggregated = aggregateDailyParticipantMinutes(allParticipants);
  return {
    ok: true,
    minutesByUserId: aggregated.minutesByUserId,
    minutesByNormalizedName: aggregated.minutesByNormalizedName,
    matchedSessionsCount: aggregated.matchedSessionsCount,
    meetingsCount: selectedMeetings.length,
  };
}
