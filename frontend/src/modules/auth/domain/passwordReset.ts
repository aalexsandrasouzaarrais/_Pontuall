/**
 * Regras puras do fluxo de redefinição de senha (sem efeitos colaterais de rede, DOM ou ambiente).
 */

/**
 * Normaliza URLs de aplicação vindas de variáveis de ambiente (removendo aspas extras,
 * adicionando esquema HTTP/HTTPS para hostnames crus e validando o formato final).
 */
export function normalizeTrustedAppUrlCandidate(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;

  const cleaned = raw.trim().replace(/^["']+|["']+$/g, '').trim();
  if (!cleaned) return null;

  // Rejeita espaços internos, caracteres de controle, credenciais (@) ou URLs protocol-relative (//)
  if (/[\s\u0000-\u001f\u007f@]/.test(cleaned) || cleaned.startsWith('//')) {
    return null;
  }

  let candidate = cleaned;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    if (candidate.includes('://')) return null;

    const isLocalHost = /^(localhost|127\.0\.0\.1)(:\d+)?([/?#].*)?$/i.test(candidate);
    const isBareDomain = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(:\d+)?([/?#].*)?$/i.test(
      candidate
    );

    if (isLocalHost) {
      candidate = `http://${candidate}`;
    } else if (isBareDomain) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password || !parsed.hostname) {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export interface ResolveResetTargetEmailParams {
  requestedEmail: string;
  corporateEmail?: string | null;
  secondaryEmail?: string | null;
  isValidEmail: (email: string) => boolean;
}

/**
 * Resolve o endereço de destino do link de redefinição.
 * Se o colaborador solicitou usando seu e-mail secundário válido, entrega nele;
 * caso contrário, prioriza o e-mail corporativo válido, depois o secundário válido.
 */
export function resolveResetTargetEmail({
  requestedEmail,
  corporateEmail,
  secondaryEmail,
  isValidEmail,
}: ResolveResetTargetEmailParams): string | null {
  const cleanRequested = String(requestedEmail || '').trim().toLowerCase();
  const cleanCorporate = String(corporateEmail || '').trim().toLowerCase();
  const cleanSecondary = String(secondaryEmail || '').trim().toLowerCase();

  if (cleanSecondary && cleanSecondary === cleanRequested && isValidEmail(cleanSecondary)) {
    return cleanSecondary;
  }
  if (cleanCorporate && isValidEmail(cleanCorporate)) {
    return cleanCorporate;
  }
  if (cleanSecondary && isValidEmail(cleanSecondary)) {
    return cleanSecondary;
  }
  if (cleanRequested && isValidEmail(cleanRequested)) {
    return cleanRequested;
  }

  return null;
}

/**
 * Garante que uma resposta HTTP 2xx representa uma resposta JSON real da API
 * (evitando falsos positivos quando o dev server ou proxy devolve HTML 200 OK).
 */
export function isValidJsonApiSuccess(responseOk: boolean, parsedJson: unknown): boolean {
  return Boolean(
    responseOk &&
      parsedJson &&
      typeof parsedJson === 'object' &&
      (parsedJson as { success?: unknown }).success === true
  );
}

export interface ResolvePasswordResetEndpointsParams {
  path: string;
  backendBase?: string;
  isDev: boolean;
  isLocalHost: boolean;
}

/**
 * Ordena os endpoints de autenticação tentando o backend explícito (ou Express local em dev
 * no localhost) antes do endpoint relativo `/api/auth/...`.
 */
export function resolvePasswordResetEndpoints({
  path,
  backendBase,
  isDev,
  isLocalHost,
}: ResolvePasswordResetEndpointsParams): string[] {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const cleanBase = String(backendBase || '').trim().replace(/\/+$/, '');
  const endpoints: string[] = [];

  if (cleanBase) {
    endpoints.push(`${cleanBase}/api/auth${normalizedPath}`);
  }
  if (isDev && isLocalHost) {
    endpoints.push(`http://localhost:5000/api/auth${normalizedPath}`);
  }
  endpoints.push(`/api/auth${normalizedPath}`);

  return Array.from(new Set(endpoints));
}
