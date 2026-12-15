export const SESSION_DEFAULT_TTL_SECONDS = 8 * 3600;
export const SESSION_REMEMBER_TTL_SECONDS = 30 * 24 * 3600;
export const SESSION_RENEW_THRESHOLD_SECONDS = 15 * 24 * 3600;

export type ServerSessionCheckMode = 'none' | 'verify_existing' | 'restore_cookie';

/**
 * Resolve o estado inicial do checkbox "Manter conectado".
 * Respeita preferência explícita salva; caso contrário marca por padrão em PWA instalado.
 */
export function resolveInitialRememberMe(params: {
  isInstalledPwa: boolean;
  storedPreference: string | null;
}): boolean {
  if (params.storedPreference === 'true') return true;
  if (params.storedPreference === 'false') return false;
  return Boolean(params.isInstalledPwa);
}

/**
 * Determina se e como a aplicação deve consultar /api/auth/me na inicialização.
 */
export function shouldRestoreServerSession(params: {
  isResetOrFirstAccess: boolean;
  isFileProtocol: boolean;
  hasLocalUser: boolean;
}): { shouldCallMe: boolean; mode: ServerSessionCheckMode } {
  if (params.isResetOrFirstAccess || params.isFileProtocol) {
    return { shouldCallMe: false, mode: 'none' };
  }
  if (params.hasLocalUser) {
    return { shouldCallMe: true, mode: 'verify_existing' };
  }
  return { shouldCallMe: true, mode: 'restore_cookie' };
}

/**
 * Só restaura sessão automaticamente a partir de cookie quando o servidor confirma
 * que o login original foi realizado com "Manter conectado" habilitado.
 */
export function shouldAcceptCookieRestore(params: { serverRememberMe?: boolean }): boolean {
  return params.serverRememberMe === true;
}

/**
 * Invalida a sessão local apenas diante de rejeição explícita de autenticação (401/403)
 * quando havia credencial válida para validar (preserva uso offline em PWA).
 */
export function shouldInvalidateSessionOnMeResponse(params: {
  httpStatus: number;
  hasAuthCredential: boolean;
}): boolean {
  return (params.httpStatus === 401 || params.httpStatus === 403) && params.hasAuthCredential;
}
