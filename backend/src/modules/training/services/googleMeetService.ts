import https from 'https';
import {
  extractMeetCodeFromUrl,
  isValidGoogleMeetCode,
  isValidMeetConferenceRecordName,
  mergeMeetSessions,
  normalizeParticipantText,
} from '../domain/meetSyncDomain.js';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const MEET_API_BASE_URL = 'https://meet.googleapis.com/v2';
const PARTICIPANT_RESOURCE_RE = /^conferenceRecords\/[a-zA-Z0-9._-]+\/participants\/[a-zA-Z0-9._-]+$/;

interface TokenCacheEntry {
  accessToken: string;
  expiresAtMs: number;
  credentialFingerprint: string;
}

let cachedToken: TokenCacheEntry | null = null;

/**
 * Normaliza variáveis de ambiente removendo espaços e aspas externas acidentais.
 */
export function cleanEnvValue(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getOAuthCredentials() {
  return {
    clientId: cleanEnvValue(process.env.GOOGLE_CLIENT_ID),
    clientSecret: cleanEnvValue(process.env.GOOGLE_CLIENT_SECRET),
    refreshToken: cleanEnvValue(process.env.GOOGLE_REFRESH_TOKEN),
    staticAccessToken: cleanEnvValue(process.env.GOOGLE_MEET_ACCESS_TOKEN)
      .replace(/^Bearer\s+/i, '')
      .trim(),
  };
}

export function isGoogleMeetOAuthConfigured(): boolean {
  const { clientId, clientSecret, refreshToken } = getOAuthCredentials();
  return Boolean(clientId && clientSecret && refreshToken);
}

export function clearGoogleMeetTokenCache(): void {
  cachedToken = null;
}

function httpsRequestJson(
  url: string,
  options: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string | number>;
    body?: string | null;
  } = {}
): Promise<{ ok: boolean; status: number; data: any; error?: string }> {
  const payload = options.body ?? null;
  const headers: Record<string, string | number> = {
    Accept: 'application/json',
    ...(options.headers || {}),
  };
  if (payload !== null && headers['Content-Length'] === undefined) {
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
      url,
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
          console.warn(`[googleMeetService] Erro na resposta HTTPS Google${code}`);
          finish({
            ok: false,
            status: 502,
            data: null,
            error: `Falha de rede ao comunicar com a API do Google${code}.`,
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
        error: 'Tempo limite excedido ao comunicar com a API do Google.',
      });
    });

    req.on('error', (err: NodeJS.ErrnoException) => {
      const code = err?.code ? ` (${err.code})` : '';
      console.warn(`[googleMeetService] Erro de rede ao conectar no Google${code}`);
      finish({
        ok: false,
        status: 502,
        data: null,
        error: `Falha de rede ao comunicar com a API do Google${code}.`,
      });
    });

    if (payload !== null) {
      req.write(payload);
    }
    req.end();
  });
}

export async function getGoogleMeetAccessToken(
  explicitToken?: string
): Promise<
  | { ok: true; accessToken: string; source: 'explicit' | 'oauth_refresh' | 'static_env' }
  | { ok: false; status: number; error: string }
> {
  const cleanExplicit = String(explicitToken || '')
    .trim()
    .replace(/^Bearer\s+/i, '')
    .trim();
  if (cleanExplicit) {
    return { ok: true, accessToken: cleanExplicit, source: 'explicit' };
  }

  const { clientId, clientSecret, refreshToken, staticAccessToken } = getOAuthCredentials();
  const fingerprint = `${clientId}:${refreshToken}`;

  if (
    cachedToken &&
    cachedToken.credentialFingerprint === fingerprint &&
    cachedToken.expiresAtMs > Date.now() + 60_000
  ) {
    return { ok: true, accessToken: cachedToken.accessToken, source: 'oauth_refresh' };
  }

  if (clientId && clientSecret && refreshToken) {
    const formBody = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }).toString();

    const tokenRes = await httpsRequestJson(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody,
    });

    if (!tokenRes.ok) {
      const oauthErr = String(tokenRes.data?.error || '').trim();
      if (
        oauthErr === 'invalid_grant' ||
        oauthErr === 'invalid_client' ||
        tokenRes.status === 400 ||
        tokenRes.status === 401
      ) {
        clearGoogleMeetTokenCache();
        return {
          ok: false,
          status: 401,
          error:
            'Credenciais OAuth do Google Meet inválidas ou expiradas. Verifique GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REFRESH_TOKEN no backend/.env.',
        };
      }
      return {
        ok: false,
        status: tokenRes.status || 502,
        error: tokenRes.error || 'Falha ao renovar o token OAuth do Google Meet.',
      };
    }

    const accessToken = String(tokenRes.data?.access_token || '').trim();
    if (!accessToken) {
      return {
        ok: false,
        status: 502,
        error: 'Resposta OAuth do Google sem access_token válido.',
      };
    }

    const expiresInSec = Math.max(120, Math.floor(Number(tokenRes.data?.expires_in) || 3500));
    cachedToken = {
      accessToken,
      expiresAtMs: Date.now() + expiresInSec * 1000,
      credentialFingerprint: fingerprint,
    };

    return { ok: true, accessToken, source: 'oauth_refresh' };
  }

  if (staticAccessToken) {
    return { ok: true, accessToken: staticAccessToken, source: 'static_env' };
  }

  return {
    ok: false,
    status: 503,
    error:
      'Google Meet OAuth não configurado no servidor. Adicione GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REFRESH_TOKEN no backend/.env.',
  };
}

function callMeetApi(path: string, accessToken: string, method: 'GET' | 'POST' = 'GET', bodyObj?: unknown) {
  const payload = bodyObj !== undefined ? JSON.stringify(bodyObj) : null;
  return httpsRequestJson(`${MEET_API_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(payload !== null ? { 'Content-Type': 'application/json' } : {}),
    },
    body: payload,
  });
}

export async function createGoogleMeetSpace(
  explicitToken?: string
): Promise<
  | { ok: true; meetingUri: string; meetingCode: string; spaceName: string }
  | { ok: false; status: number; error: string }
> {
  const tokenRes = await getGoogleMeetAccessToken(explicitToken);
  if (!tokenRes.ok) {
    return tokenRes;
  }

  let activeToken = tokenRes.accessToken;
  let res = await callMeetApi('/spaces', activeToken, 'POST', {
    config: { accessType: 'OPEN' },
  });

  if (res.status === 401 && tokenRes.source === 'oauth_refresh') {
    clearGoogleMeetTokenCache();
    const refreshed = await getGoogleMeetAccessToken(explicitToken);
    if (!refreshed.ok) return refreshed;
    activeToken = refreshed.accessToken;
    res = await callMeetApi('/spaces', activeToken, 'POST', {
      config: { accessType: 'OPEN' },
    });
  }

  // Algumas políticas do Workspace restringem accessType=OPEN; tenta padrão da organização
  if (res.status === 400 || res.status === 403) {
    res = await callMeetApi('/spaces', activeToken, 'POST', {});
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status: 401,
        error:
          'Conta Google sem permissão para criar reuniões na API do Google Meet (escopo necessário: https://www.googleapis.com/auth/meetings.space.created).',
      };
    }
    return {
      ok: false,
      status: res.status || 502,
      error: res.error || res.data?.error?.message || 'Não foi possível criar a sala no Google Meet.',
    };
  }

  const meetingUri = String(res.data?.meetingUri || '').trim();
  const meetingCode = String(res.data?.meetingCode || extractMeetCodeFromUrl(meetingUri) || '')
    .trim()
    .toLowerCase();
  const spaceName = String(res.data?.name || '').trim();

  if (!meetingUri || !isValidGoogleMeetCode(meetingCode)) {
    return {
      ok: false,
      status: 502,
      error: 'A API do Google Meet retornou uma sala sem link ou código válido.',
    };
  }

  return {
    ok: true,
    meetingUri,
    meetingCode,
    spaceName,
  };
}

export async function fetchGoogleMeetAttendance(params: {
  meetCode: string;
  trainingStartIso: string;
  trainingEndIso: string;
  explicitToken?: string;
}): Promise<
  | { ok: true; minutesByNormalizedName: Map<string, number>; matchedParticipantsCount: number }
  | { ok: false; status: number; error: string }
> {
  const cleanCode = String(params.meetCode || '').trim().toLowerCase();
  if (!isValidGoogleMeetCode(cleanCode)) {
    return { ok: false, status: 400, error: 'Código de sala do Google Meet inválido (esperado xxx-yyyy-zzz).' };
  }

  const tokenRes = await getGoogleMeetAccessToken(params.explicitToken);
  if (!tokenRes.ok) {
    return tokenRes;
  }

  let activeToken = tokenRes.accessToken;
  const filterExpr = encodeURIComponent(`space.meeting_code="${cleanCode}"`);
  let confRes = await callMeetApi(`/conferenceRecords?filter=${filterExpr}`, activeToken);

  if (confRes.status === 401 && tokenRes.source === 'oauth_refresh') {
    clearGoogleMeetTokenCache();
    const refreshed = await getGoogleMeetAccessToken(params.explicitToken);
    if (!refreshed.ok) return refreshed;
    activeToken = refreshed.accessToken;
    confRes = await callMeetApi(`/conferenceRecords?filter=${filterExpr}`, activeToken);
  }

  if (!confRes.ok) {
    if (confRes.status === 401 || confRes.status === 403) {
      return {
        ok: false,
        status: 401,
        error:
          'Token Google Workspace sem autorização ou expirado (escopo necessário: https://www.googleapis.com/auth/meetings.space.readonly).',
      };
    }
    return {
      ok: false,
      status: confRes.status || 502,
      error: confRes.error || 'Não foi possível consultar conferências na API do Google Meet.',
    };
  }

  const records: any[] = Array.isArray(confRes.data?.conferenceRecords)
    ? confRes.data.conferenceRecords
    : [];
  if (records.length === 0) {
    return {
      ok: false,
      status: 404,
      error: `Nenhuma conferência encerrada encontrada no Google Meet para a sala ${cleanCode}. Aguarde alguns minutos após o término da reunião.`,
    };
  }

  const startMs = new Date(params.trainingStartIso).getTime();
  const endMs = new Date(params.trainingEndIso).getTime();

  const sortedByStartDesc = [...records].sort(
    (a, b) => new Date(b?.startTime || 0).getTime() - new Date(a?.startTime || 0).getTime()
  );
  let chosenRecord = sortedByStartDesc[0];

  if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
    const windowStart = startMs - 45 * 60 * 1000;
    const windowEnd = endMs + 90 * 60 * 1000;
    const overlapping = sortedByStartDesc.find((r) => {
      const rStart = new Date(r.startTime || '').getTime();
      return Number.isFinite(rStart) && rStart >= windowStart && rStart <= windowEnd;
    });
    if (overlapping) {
      chosenRecord = overlapping;
    }
  }

  if (!isValidMeetConferenceRecordName(chosenRecord?.name)) {
    return {
      ok: false,
      status: 502,
      error: 'Identificador de conferência retornado pela API do Meet é inválido.',
    };
  }

  const participantsRes = await callMeetApi(`/${chosenRecord.name}/participants?pageSize=200`, activeToken);
  if (!participantsRes.ok) {
    return {
      ok: false,
      status: participantsRes.status || 502,
      error: participantsRes.error || 'Falha ao consultar participantes da conferência no Google Meet.',
    };
  }

  const participants: any[] = Array.isArray(participantsRes.data?.participants)
    ? participantsRes.data.participants
    : [];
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

    const sessionsRes = await callMeetApi(`/${pName}/participantSessions?pageSize=200`, activeToken);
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
