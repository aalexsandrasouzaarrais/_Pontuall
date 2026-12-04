import crypto from 'crypto';
import https from 'https';
import {
  aggregateDailyParticipantMinutes,
  DailyParticipantRecord,
  isValidDailyRoomName,
} from '../domain/meetSyncDomain.js';

const DAILY_API_BASE_URL = 'https://api.daily.co/v1';

export function getDailyApiKey(): string {
  return String(process.env.DAILY_API_KEY || '').trim();
}

export function generateDailyRoomName(): string {
  // Mantem <= 32 caracteres para caber com folga em TAB_Treinamento."Cod_Meet_Room" (VARCHAR(32))
  return `trn-${crypto.randomBytes(6).toString('hex')}`;
}

async function fetchDailyJson(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<{ ok: boolean; status: number; data: any; error?: string }> {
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
  const headers: Record<string, string | number> = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };
  if (payload !== null) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = Buffer.byteLength(payload, 'utf8');
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { ok: boolean; status: number; data: any; error?: string }) => {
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
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const status = res.statusCode || 502;
          const raw = Buffer.concat(chunks).toString('utf8');
          let data: any = null;
          if (raw) {
            try {
              data = JSON.parse(raw);
            } catch {
              data = null;
            }
          }
          finish({ ok: status >= 200 && status < 300, status, data });
        });
        res.on('error', (err: NodeJS.ErrnoException) => {
          const code = err?.code ? ` (${err.code})` : '';
          console.warn(`[dailyService] Erro na resposta HTTPS Daily.co${code}`);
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

    req.on('error', (err: NodeJS.ErrnoException) => {
      const code = err?.code ? ` (${err.code})` : '';
      console.warn(`[dailyService] Erro de rede ao conectar no Daily.co${code}`);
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

export async function createDailyRoom(params: {
  title?: string;
  startAt?: string;
  endAt?: string;
  maxSeats?: number;
}): Promise<
  | { ok: true; roomName: string; roomUrl: string; expiresAt: string }
  | { ok: false; status: number; error: string }
> {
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

export async function createDailyMeetingToken(params: {
  roomName: string;
  userId: string;
  userName: string;
  isOwner: boolean;
  ttlSeconds?: number;
}): Promise<{ ok: true; token: string } | { ok: false; status: number; error: string }> {
  const cleanRoom = String(params.roomName || '').trim();
  if (!isValidDailyRoomName(cleanRoom)) {
    return { ok: false, status: 400, error: 'Nome de sala Daily.co inválido.' };
  }

  const ttl = Math.max(300, Math.floor(params.ttlSeconds ?? 6 * 3600));
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const cleanUserName = String(params.userName || 'Participante').trim().slice(0, 120) || 'Participante';

  const res = await fetchDailyJson('/meeting-tokens', {
    method: 'POST',
    body: {
      properties: {
        room_name: cleanRoom,
        user_id: String(params.userId || '').trim(),
        user_name: cleanUserName,
        is_owner: Boolean(params.isOwner),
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

export async function fetchDailyRoomAttendance(params: {
  roomName: string;
  trainingStartIso?: string;
  trainingEndIso?: string;
}): Promise<
  | {
      ok: true;
      minutesByUserId: Map<string, number>;
      minutesByNormalizedName: Map<string, number>;
      matchedSessionsCount: number;
      meetingsCount: number;
    }
  | { ok: false; status: number; error: string }
> {
  const cleanRoom = String(params.roomName || '').trim();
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

  const allMeetings: any[] = Array.isArray(meetingsRes.data?.data) ? meetingsRes.data.data : [];
  if (allMeetings.length === 0) {
    return {
      ok: false,
      status: 404,
      error: `Nenhuma sessão registrada no Daily.co para a sala ${cleanRoom}. Aguarde alguns instantes após o encerramento ou confirme se houve participantes na chamada.`,
    };
  }

  const startMs = params.trainingStartIso ? new Date(params.trainingStartIso).getTime() : NaN;
  const endMs = params.trainingEndIso ? new Date(params.trainingEndIso).getTime() : NaN;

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

  const allParticipants: DailyParticipantRecord[] = [];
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
