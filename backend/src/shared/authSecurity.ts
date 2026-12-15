import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Request, Response, NextFunction } from 'express';
import { supabaseAdmin } from './supabase.js';

export interface AuthTokenPayload {
  sub: string;
  email: string;
  perfil: string;
  isMasterManager: boolean;
  companyId: string | null;
  rememberMe?: boolean;
  authSource?: 'bearer' | 'cookie' | 'supabase';
  iat?: number;
  exp?: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthTokenPayload;
}

interface PasswordResetEntry {
  colaboradorId: string;
  matricula: string;
  expiresAt: number;
  used: boolean;
}

let cachedDevJwtSecret: string | null = null;
const passwordResetTokens = new Map<string, PasswordResetEntry>();

const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const EMAIL_STRICT_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const FORBIDDEN_EMAIL_CHARS_RE = /[\r\n,;<>()\s]/;
const UUID_STRICT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SESSION_COOKIE_NAME = 'pontual_session';
export const SESSION_DEFAULT_TTL_SECONDS = 8 * 3600;
export const SESSION_REMEMBER_TTL_SECONDS = 30 * 24 * 3600;
export const SESSION_RENEW_THRESHOLD_SECONDS = 15 * 24 * 3600;

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return process.env.NODE_ENV === 'production' || req.secure || xfProto.split(',').some(p => p.trim() === 'https');
}

export function setSessionCookie(
  req: Request,
  res: Response,
  token: string,
  ttlSeconds = SESSION_DEFAULT_TTL_SECONDS,
  options?: { persistent?: boolean }
): void {
  const persistent = Boolean(options?.persistent);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
  ];
  if (persistent) {
    const safeTtl = Math.max(1, Math.floor(ttlSeconds));
    parts.push(`Max-Age=${safeTtl}`);
    parts.push(`Expires=${new Date(Date.now() + safeTtl * 1000).toUTCString()}`);
  }
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function getSaoPauloTimeHHMM(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const h = parts.find((p) => p.type === 'hour')?.value || '00';
    const m = parts.find((p) => p.type === 'minute')?.value || '00';
    return `${h === '24' ? '00' : h}:${m}`;
  } catch {
    return `${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}`;
  }
}

export function evaluateServerEntryTolerance(
  scheduledStart?: string | null,
  serverTimeHHMM?: string,
  toleranceMinutes = 10
): 'present' | 'late' {
  if (!scheduledStart || !serverTimeHHMM) return 'present';
  const parseMins = (hhmm: string): number | null => {
    const m = String(hhmm).trim().match(/^(\d{1,2}):(\d{2})/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  };
  const schedMins = parseMins(scheduledStart);
  const actualMins = parseMins(serverTimeHHMM);
  if (schedMins === null || actualMins === null) return 'present';
  let diff = actualMins - schedMins;
  if (diff > 720) diff -= 1440;
  else if (diff < -720) diff += 1440;
  return diff > toleranceMinutes ? 'late' : 'present';
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_STRICT_RE.test(value.trim());
}

export function quotePostgrestValue(value: string): string {
  const cleaned = String(value ?? '').replace(/[\r\n\0]/g, '');
  const escaped = cleaned.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

export function escapeLikePattern(value: string): string {
  return String(value ?? '').replace(/[\\%_]/g, '\\$&');
}

export function generateSecureMatricula(prefix: 'PNT' | 'GST' | 'COL' | 'PJ' = 'PNT'): string {
  const num = crypto.randomInt(100000, 999999);
  return `${prefix}-${num}`;
}

export function calculateHaversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Raio da Terra em metros
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function safeTimingEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const hashB = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function getJwtSecret(): string {
  const envSecret = process.env.JWT_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET é obrigatório em produção.');
  }
  if (!cachedDevJwtSecret) {
    cachedDevJwtSecret = crypto.randomBytes(32).toString('hex');
    console.warn('[authSecurity] JWT_SECRET não definido no ambiente. Utilizando segredo efêmero em memória apenas para desenvolvimento.');
  }
  return cachedDevJwtSecret;
}

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

export function signAuthToken(payload: AuthTokenPayload, ttlSeconds = SESSION_DEFAULT_TTL_SECONDS): string {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: AuthTokenPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };
  const headerB64 = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = toBase64Url(JSON.stringify(fullPayload));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = crypto.createHmac('sha256', getJwtSecret()).update(signingInput).digest();
  return `${signingInput}.${toBase64Url(sig)}`;
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;

    const header = JSON.parse(fromBase64Url(headerB64).toString('utf8'));
    if (!header || header.alg !== 'HS256') return null;

    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto.createHmac('sha256', getJwtSecret()).update(signingInput).digest();
    const receivedSig = fromBase64Url(sigB64);

    if (expectedSig.length !== receivedSig.length || !crypto.timingSafeEqual(expectedSig, receivedSig)) {
      return null;
    }

    const payload = JSON.parse(fromBase64Url(payloadB64).toString('utf8')) as AuthTokenPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!payload || typeof payload.sub !== 'string' || typeof payload.exp !== 'number' || payload.exp < now) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

async function resolveAuthenticatedUser(
  req: Request
): Promise<{ ok: true; user: AuthTokenPayload } | { ok: false; status: number; error: string }> {
  try {
    const authHeader = req.headers.authorization;
    const match = typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
    const bearerToken = match?.[1]?.trim();
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME]?.trim();

    const candidates: Array<{ token: string; source: 'bearer' | 'cookie' }> = [];
    if (bearerToken) candidates.push({ token: bearerToken, source: 'bearer' });
    if (cookieToken && cookieToken !== bearerToken) {
      candidates.push({ token: cookieToken, source: 'cookie' });
    }

    if (candidates.length === 0) {
      return { ok: false, status: 401, error: 'Autenticação obrigatória.' };
    }

    let lastFailure: { ok: false; status: number; error: string } | null = null;

    for (const candidate of candidates) {
      // 1. Tenta validar JWT assinado pelo próprio backend e confirma usuário ativo no banco
      const decoded = verifyAuthToken(candidate.token);
      if (decoded && isUuid(decoded.sub)) {
        const { data: activeColab, error: dbErr } = await supabaseAdmin
          .from('TAB_Colaborador')
          .select('Idf_Colaborador, Eml_Corporativo, Tpo_Perfil, Flg_Gestor_Master, Idf_Empresa, Flg_Ativo')
          .eq('Idf_Colaborador', decoded.sub)
          .eq('Flg_Ativo', true)
          .maybeSingle();

        if (dbErr) {
          return { ok: false, status: 500, error: 'Erro interno ao validar sessão.' };
        }

        if (!activeColab) {
          lastFailure = { ok: false, status: 401, error: 'Usuário não autorizado ou inativo.' };
          continue;
        }

        return {
          ok: true,
          user: {
            sub: activeColab.Idf_Colaborador,
            email: activeColab.Eml_Corporativo || decoded.email,
            perfil: activeColab.Tpo_Perfil,
            isMasterManager: Boolean(activeColab.Flg_Gestor_Master),
            companyId: activeColab.Idf_Empresa || null,
            rememberMe: decoded.rememberMe === true,
            exp: decoded.exp,
            authSource: candidate.source,
          },
        };
      }

      // 2. Fallback: valida token de sessão do Supabase Auth (ex.: Google OAuth)
      const { data, error } = await supabaseAdmin.auth.getUser(candidate.token);
      const userEmail = data?.user?.email?.trim().toLowerCase();
      if (error || !userEmail || !isValidEmail(userEmail)) {
        lastFailure = { ok: false, status: 401, error: 'Sessão inválida ou expirada.' };
        continue;
      }

      const quotedEscapedEmail = quotePostgrestValue(escapeLikePattern(userEmail));
      const { data: colabRows, error: colabErr } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Idf_Colaborador, Eml_Corporativo, Eml_Secundario, Tpo_Perfil, Flg_Gestor_Master, Idf_Empresa')
        .or(`Eml_Corporativo.ilike.${quotedEscapedEmail},Eml_Secundario.ilike.${quotedEscapedEmail}`)
        .eq('Flg_Ativo', true)
        .limit(5);

      if (colabErr) {
        return { ok: false, status: 500, error: 'Erro interno ao validar sessão.' };
      }

      const colab = (colabRows || []).find(
        (c: any) =>
          String(c.Eml_Corporativo || '').trim().toLowerCase() === userEmail ||
          String(c.Eml_Secundario || '').trim().toLowerCase() === userEmail
      );

      if (!colab) {
        lastFailure = { ok: false, status: 401, error: 'Usuário não autorizado ou inativo.' };
        continue;
      }

      return {
        ok: true,
        user: {
          sub: colab.Idf_Colaborador,
          email: colab.Eml_Corporativo || userEmail,
          perfil: colab.Tpo_Perfil,
          isMasterManager: Boolean(colab.Flg_Gestor_Master),
          companyId: colab.Idf_Empresa || null,
          rememberMe: false,
          authSource: 'supabase',
        },
      };
    }

    return lastFailure || { ok: false, status: 401, error: 'Sessão inválida ou expirada.' };
  } catch {
    return { ok: false, status: 401, error: 'Falha ao validar sessão.' };
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await resolveAuthenticatedUser(req);
    if (!result.ok) {
      res.status(result.status).json({ success: false, error: result.error });
      return;
    }
    (req as AuthenticatedRequest).authUser = result.user;
    next();
  } catch {
    res.status(500).json({ success: false, error: 'Falha ao validar sessão.' });
  }
}

export function requireRole(...allowedRoles: string[]) {
  const normalizedAllowed = new Set(
    allowedRoles.map((r) => String(r || '').trim().toLowerCase()).filter(Boolean)
  );

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await resolveAuthenticatedUser(req);
      if (!result.ok) {
        res.status(result.status).json({ success: false, error: result.error });
        return;
      }

      const perfilLower = String(result.user.perfil || '').toLowerCase();
      const allowsManagerial =
        normalizedAllowed.has('gestor') ||
        normalizedAllowed.has('rh') ||
        normalizedAllowed.has('admin');

      const hasRole =
        normalizedAllowed.has(perfilLower) ||
        (allowsManagerial && result.user.isMasterManager === true);

      if (!hasRole) {
        res.status(403).json({ success: false, error: 'Permissão insuficiente para executar esta ação.' });
        return;
      }

      (req as AuthenticatedRequest).authUser = result.user;
      next();
    } catch {
      res.status(500).json({ success: false, error: 'Falha ao validar permissões.' });
    }
  };
}

export const requireManagerOrRhAuth = requireRole('gestor', 'rh', 'admin');

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isValidEmail(email: unknown): email is string {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  if (FORBIDDEN_EMAIL_CHARS_RE.test(trimmed)) return false;
  return EMAIL_STRICT_RE.test(trimmed);
}

export function maskEmail(email: string): string {
  const trimmed = String(email || '').trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export function getTrustedAppUrl(): string | null {
  const raw =
    process.env.APP_URL ||
    process.env.FRONTEND_URL ||
    process.env.VITE_APP_URL ||
    (process.env.NODE_ENV !== 'production' ? 'http://localhost:3000' : '');

  if (!raw) return null;

  try {
    const parsed = new URL(raw.trim());
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function createPasswordResetToken(colaboradorId: string, matricula = ''): Promise<string> {
  const now = Date.now();
  for (const [key, entry] of passwordResetTokens.entries()) {
    if (entry.used || entry.expiresAt <= now) {
      passwordResetTokens.delete(key);
    }
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const cleanMatricula = String(matricula || '').trim().slice(0, 60);
  const expiresAtIso = new Date(now + PASSWORD_RESET_TTL_MS).toISOString();

  // Persiste preferencialmente em TAB_Password_Reset_Token para compatibilidade serverless/multi-instância
  try {
    const { error } = await supabaseAdmin
      .from('TAB_Password_Reset_Token')
      .insert({
        Idf_Colaborador: colaboradorId,
        Cod_Matricula: cleanMatricula || null,
        Cod_Token_Hash: tokenHash,
        Dta_Expira_Em: expiresAtIso,
        Flg_Utilizado: false,
      });

    if (!error) {
      return rawToken;
    }
  } catch {
    // Fallback em memória caso a tabela ainda não tenha sido criada no banco
  }

  passwordResetTokens.set(tokenHash, {
    colaboradorId,
    matricula: cleanMatricula,
    expiresAt: now + PASSWORD_RESET_TTL_MS,
    used: false,
  });

  return rawToken;
}

export async function peekPasswordResetToken(
  rawToken: string
): Promise<{ colaboradorId: string; matricula: string } | null> {
  if (typeof rawToken !== 'string' || !/^[a-f0-9]{64}$/i.test(rawToken.trim())) {
    return null;
  }

  const tokenHash = hashToken(rawToken.trim().toLowerCase());
  const nowIso = new Date().toISOString();

  try {
    const { data, error } = await supabaseAdmin
      .from('TAB_Password_Reset_Token')
      .select('Idf_Colaborador, Cod_Matricula')
      .eq('Cod_Token_Hash', tokenHash)
      .eq('Flg_Utilizado', false)
      .gt('Dta_Expira_Em', nowIso)
      .maybeSingle();

    if (!error && data) {
      return {
        colaboradorId: data.Idf_Colaborador,
        matricula: data.Cod_Matricula || '',
      };
    }
  } catch {
    // Fallback para cache em memória
  }

  const entry = passwordResetTokens.get(tokenHash);
  if (!entry) return null;

  if (entry.used || Date.now() > entry.expiresAt) {
    passwordResetTokens.delete(tokenHash);
    return null;
  }

  return {
    colaboradorId: entry.colaboradorId,
    matricula: entry.matricula,
  };
}

export async function consumePasswordResetToken(
  rawToken: string
): Promise<{ colaboradorId: string; matricula: string } | null> {
  if (typeof rawToken !== 'string' || !/^[a-f0-9]{64}$/i.test(rawToken.trim())) {
    return null;
  }

  const tokenHash = hashToken(rawToken.trim().toLowerCase());
  const nowIso = new Date().toISOString();

  // 1. Tenta consumir atomicamente do banco de dados
  try {
    const { data, error } = await supabaseAdmin
      .from('TAB_Password_Reset_Token')
      .update({
        Flg_Utilizado: true,
        Dta_Utilizado_Em: nowIso,
      })
      .eq('Cod_Token_Hash', tokenHash)
      .eq('Flg_Utilizado', false)
      .gt('Dta_Expira_Em', nowIso)
      .select('Idf_Colaborador, Cod_Matricula')
      .maybeSingle();

    if (!error && data) {
      return {
        colaboradorId: data.Idf_Colaborador,
        matricula: data.Cod_Matricula || '',
      };
    }
  } catch {
    // Fallback para cache em memória se tabela não existir
  }

  // 2. Fallback em memória (desenvolvimento local sem tabela)
  const entry = passwordResetTokens.get(tokenHash);
  if (!entry) return null;

  if (entry.used || Date.now() > entry.expiresAt) {
    passwordResetTokens.delete(tokenHash);
    return null;
  }

  entry.used = true;
  passwordResetTokens.delete(tokenHash);

  return {
    colaboradorId: entry.colaboradorId,
    matricula: entry.matricula,
  };
}

export const LEGACY_DEFAULT_PASSWORD_CUTOFF = '2026-11-18';

export interface PasswordVerificationInput {
  storedHash?: string | null;
  matricula?: string | null;
  createdAt?: string | null;
  inputPassword: string;
}

export interface PasswordVerificationResult {
  valid: boolean;
  shouldRehashToBcrypt: boolean;
  passwordToHash: string;
  migratedLegacyDefault: boolean;
}

function isBcryptHash(hash: string): boolean {
  return (
    hash.startsWith('$2a$') ||
    hash.startsWith('$2b$') ||
    hash.startsWith('$2y$')
  );
}

/**
 * Valida credencial de login com suporte seguro a contas antigas (< 2026-11-18)
 * que ainda não definiram senha própria e usam '123456', migrando-as para bcrypt(12).
 */
export async function verifyLoginPassword(
  input: PasswordVerificationInput
): Promise<PasswordVerificationResult> {
  const emptyResult: PasswordVerificationResult = {
    valid: false,
    shouldRehashToBcrypt: false,
    passwordToHash: '',
    migratedLegacyDefault: false,
  };

  const rawPass = typeof input.inputPassword === 'string'
    ? input.inputPassword
    : String(input.inputPassword ?? '');
  const pass = rawPass.trim();
  if (!pass || pass === 'google_oauth_authenticated') return emptyResult;

  const hash = typeof input.storedHash === 'string' ? input.storedHash.trim() : '';
  const matTrim = typeof input.matricula === 'string' ? input.matricula.trim() : '';
  const isBcrypt = isBcryptHash(hash);

  const matchesMatriculaHash = async (): Promise<boolean> => {
    if (!matTrim || !hash) return false;
    if (!isBcrypt) {
      return hash.toLowerCase() === matTrim.toLowerCase();
    }
    try {
      return (
        (await bcrypt.compare(matTrim, hash)) ||
        (await bcrypt.compare(matTrim.toUpperCase(), hash)) ||
        (await bcrypt.compare(matTrim.toLowerCase(), hash))
      );
    } catch {
      return false;
    }
  };

  const isGooglePlaceholderHash = async (): Promise<boolean> => {
    if (!hash) return false;
    if (!isBcrypt) return hash === 'google_oauth_authenticated';
    try {
      return await bcrypt.compare('google_oauth_authenticated', hash);
    } catch {
      return false;
    }
  };

  if (isBcrypt) {
    try {
      let ok = await bcrypt.compare(pass, hash);
      if (!ok && rawPass !== pass) {
        ok = await bcrypt.compare(rawPass, hash);
      }
      if (!ok && matTrim && pass.toLowerCase() === matTrim.toLowerCase()) {
        ok = await matchesMatriculaHash();
      }
      if (ok) {
        return {
          valid: true,
          shouldRehashToBcrypt: false,
          passwordToHash: '',
          migratedLegacyDefault: false,
        };
      }
    } catch {
      // prossegue para fallback de conta legada se aplicável
    }
  } else if (hash.length > 0 && hash !== 'google_oauth_authenticated') {
    const ok =
      safeTimingEqual(hash, pass) ||
      (rawPass !== pass && safeTimingEqual(hash, rawPass)) ||
      (Boolean(matTrim) &&
        hash.toLowerCase() === matTrim.toLowerCase() &&
        pass.toLowerCase() === matTrim.toLowerCase());
    if (ok) {
      return {
        valid: true,
        shouldRehashToBcrypt: true,
        passwordToHash: pass,
        migratedLegacyDefault: false,
      };
    }
  }

  if (pass === '123456') {
    const isPreLegacyCutoff =
      !input.createdAt || String(input.createdAt).trim() < LEGACY_DEFAULT_PASSWORD_CUTOFF;
    if (isPreLegacyCutoff) {
      const hasNoCustomPassword =
        !hash ||
        (await isGooglePlaceholderHash()) ||
        (await matchesMatriculaHash());
      if (hasNoCustomPassword) {
        return {
          valid: true,
          shouldRehashToBcrypt: true,
          passwordToHash: '123456',
          migratedLegacyDefault: true,
        };
      }
    }
  }

  return emptyResult;
}
