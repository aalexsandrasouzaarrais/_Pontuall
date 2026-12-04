import https from 'https';
import {
  computeMergedDurationMs,
  extractMeetCodeFromUrl,
  normalizeParticipantText,
} from './_daily.js';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const MEET_API_BASE_URL = 'https://meet.googleapis.com/v2';
const MEET_CODE_STRICT_RE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i;
const CONFERENCE_RECORD_RE = /^conferenceRecords\/[a-zA-Z0-9._-]+$/;
const PARTICIPANT_RESOURCE_RE = /^conferenceRecords\/[a-zA-Z0-9._-]+\/participants\/[a-zA-Z0-9._-]+$/;

let cachedToken = null;

export function cleanEnvValue(raw) {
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

export function isGoogleMeetOAuthConfigured() {
  const { clientId, clientSecret, refreshToken } = getOAuthCredentials();
  return Boolean(clientId && clientSecret && refreshToken);
}

export function clearGoogleMeetTokenCache() {
  cachedToken = null;
}

function toFirstLastKey(normalizedName) {
  const words = normalizedName.split(/\s+/).filter(Boolean);
  if (words.length < 2) return '';
  return `${words[0]} ${words[words.length - 1]}`;
}

export function buildEnrollmentFirstLastCounts(employeeNames) {
  const counts = new Map();
  for (const rawName of employeeNames || []) {
    const firstLast = toFirstLastKey(normalizeParticipantText(rawName));
    if (!firstLast) continue;
    counts.set(firstLast, (counts.get(firstLast) || 0) + 1);
  }
  return counts;
}

export function resolveMatchedParticipantMinutes({
  employeeName,
  employeeEmail,
  minutesByNormalizedName,
  enrollmentFirstLastCounts,
}) {
  const normName = normalizeParticipantText(employeeName);
  if (normName && minutesByNormalizedName.has(normName)) {
    return minutesByNormalizedName.get(normName) || 0;
  }

  const emailLocal = String(employeeEmail || '').split('@')[0];
  const normEmailPrefix = normalizeParticipantText(emailLocal);
  if (normEmailPrefix && minutesByNormalizedName.has(normEmailPrefix)) {
    return minutesByNormalizedName.get(normEmailPrefix) || 0;
  }

  const empFirstLast = normName ? toFirstLastKey(normName) : '';
  if (!empFirstLast) return 0;

  if (enrollmentFirstLastCounts && (enrollmentFirstLastCounts.get(empFirstLast) || 0) > 1) {
    return 0;
  }

  if (minutesByNormalizedName.has(empFirstLast)) {
    return minutesByNormalizedName.get(empFirstLast) || 0;
  }

  const matches = [];
  for (const [participantKey, mins] of minutesByNormalizedName.entries()) {
    if (toFirstLastKey(participantKey) === empFirstLast) {
      matches.push(mins);
    }
  }

  return matches.length === 1 ? matches[0] : 0;
}

function httpsRequestJson(url, options = {}) {
  const payload = options.body ?? null;
  const headers = {
    Accept: 'application/json',
    ...(options.headers || {}),
  };
  if (payload !== null && headers['Content-Length'] === undefined) {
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
      url,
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
          console.warn(`[training/_googleMeet] Erro na resposta HTTPS Google${code}`);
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

    req.on('error', (err) => {
      const code = err?.code ? ` (${err.code})` : '';
      console.warn(`[training/_googleMeet] Erro de rede ao conectar no Google${code}`);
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

export async function getGoogleMeetAccessToken(explicitToken) {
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
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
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
            'Credenciais OAuth do Google Meet inválidas ou expiradas. Verifique GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REFRESH_TOKEN.',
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
      'Google Meet OAuth não configurado no servidor. Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REFRESH_TOKEN.',
  };
}

function callMeetApi(path, accessToken, method = 'GET', bodyObj) {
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

export async function createGoogleMeetSpace(explicitToken) {
  const tokenRes = await getGoogleMeetAccessToken(explicitToken);
  if (!tokenRes.ok) return tokenRes;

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

  if (!meetingUri || !MEET_CODE_STRICT_RE.test(meetingCode)) {
    return {
      ok: false,
      status: 502,
      error: 'A API do Google Meet retornou uma sala sem link ou código válido.',
    };
  }

  return { ok: true, meetingUri, meetingCode, spaceName };
}

export async function fetchGoogleMeetAttendance({
  meetCode,
  trainingStartIso,
  trainingEndIso,
  explicitToken,
}) {
  const cleanCode = String(meetCode || '').trim().toLowerCase();
  if (!MEET_CODE_STRICT_RE.test(cleanCode)) {
    return { ok: false, status: 400, error: 'Código da sala Google Meet inválido ou ausente.' };
  }

  const tokenRes = await getGoogleMeetAccessToken(explicitToken);
  if (!tokenRes.ok) return tokenRes;

  let activeToken = tokenRes.accessToken;
  const filterExpr = encodeURIComponent(`space.meeting_code="${cleanCode}"`);
  let confRes = await callMeetApi(`/conferenceRecords?filter=${filterExpr}`, activeToken);

  if (confRes.status === 401 && tokenRes.source === 'oauth_refresh') {
    clearGoogleMeetTokenCache();
    const refreshed = await getGoogleMeetAccessToken(explicitToken);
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
      error: confRes.error || 'Falha ao consultar conferência na Google Meet API v2.',
    };
  }

  const records = Array.isArray(confRes.data?.conferenceRecords) ? confRes.data.conferenceRecords : [];
  if (records.length === 0) {
    return {
      ok: false,
      status: 404,
      error: `Nenhuma conferência encerrada encontrada no Google Meet para a sala ${cleanCode}. Aguarde alguns minutos após o término da reunião.`,
    };
  }

  const startMs = new Date(trainingStartIso).getTime();
  const endMs = new Date(trainingEndIso).getTime();

  const sortedByStartDesc = [...records].sort(
    (a, b) => new Date(b?.startTime || 0).getTime() - new Date(a?.startTime || 0).getTime()
  );
  let chosen = sortedByStartDesc[0];

  if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
    const windowStart = startMs - 45 * 60 * 1000;
    const windowEnd = endMs + 90 * 60 * 1000;
    const overlap = sortedByStartDesc.find((r) => {
      const rStart = new Date(r.startTime || '').getTime();
      return Number.isFinite(rStart) && rStart >= windowStart && rStart <= windowEnd;
    });
    if (overlap) chosen = overlap;
  }

  if (!chosen?.name || !CONFERENCE_RECORD_RE.test(chosen.name)) {
    return { ok: false, status: 502, error: 'Recurso de conferência inválido retornado pela API do Meet.' };
  }

  const participantsRes = await callMeetApi(`/${chosen.name}/participants?pageSize=200`, activeToken);
  if (!participantsRes.ok) {
    return {
      ok: false,
      status: participantsRes.status || 502,
      error: participantsRes.error || 'Erro ao consultar participantes da conferência.',
    };
  }

  const minutesByNormalizedName = new Map();
  const participants = Array.isArray(participantsRes.data?.participants)
    ? participantsRes.data.participants
    : [];

  for (const participant of participants) {
    if (typeof participant?.name !== 'string' || !PARTICIPANT_RESOURCE_RE.test(participant.name)) continue;
    const displayName =
      participant?.signedinUser?.displayName ||
      participant?.anonymousUser?.displayName ||
      participant?.phoneUser?.displayName ||
      '';
    const normName = normalizeParticipantText(displayName);
    if (!normName) continue;

    const sessionsRes = await callMeetApi(`/${participant.name}/participantSessions?pageSize=200`, activeToken);
    if (!sessionsRes.ok) continue;

    const rawSessions = Array.isArray(sessionsRes.data?.participantSessions)
      ? sessionsRes.data.participantSessions
      : [];
    const mins = Math.round(
      computeMergedDurationMs(
        rawSessions.map((s) => ({
          startTime: String(s.startTime || ''),
          endTime: String(s.endTime || chosen.endTime || trainingEndIso),
        })),
        trainingStartIso,
        trainingEndIso
      ) / 60000
    );
    minutesByNormalizedName.set(normName, Math.max(minutesByNormalizedName.get(normName) || 0, mins));
  }

  return {
    ok: true,
    minutesByNormalizedName,
    matchedParticipantsCount: minutesByNormalizedName.size,
  };
}
