import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  SESSION_DEFAULT_TTL_SECONDS,
  SESSION_REMEMBER_TTL_SECONDS,
  resolveInitialRememberMe,
  shouldRestoreServerSession,
  shouldAcceptCookieRestore,
  shouldInvalidateSessionOnMeResponse,
} from '../domain/sessionPersistence';
import {
  safeStorage,
  SESSION_PERSISTED_KEY,
  REMEMBER_ME_PREF_KEY,
} from '@/shared/utils/safeStorage';
import {
  signHs256Jwt,
  verifyHs256Jwt,
  setSessionCookie,
  SESSION_COOKIE_NAME,
} from '../../../../api/auth/_security.js';

function makeMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('sessionPersistence (Manter conectado)', () => {
  describe('resolveInitialRememberMe', () => {
    it('marca por padrão em PWA instalado e desmarca em navegador comum quando não há preferência salva', () => {
      expect(resolveInitialRememberMe({ isInstalledPwa: true, storedPreference: null })).toBe(true);
      expect(resolveInitialRememberMe({ isInstalledPwa: false, storedPreference: null })).toBe(false);
    });

    it('respeita preferência explícita salva pelo usuário acima do padrão de ambiente', () => {
      expect(resolveInitialRememberMe({ isInstalledPwa: true, storedPreference: 'false' })).toBe(false);
      expect(resolveInitialRememberMe({ isInstalledPwa: false, storedPreference: 'true' })).toBe(true);
    });
  });

  describe('shouldRestoreServerSession, shouldAcceptCookieRestore e shouldInvalidateSessionOnMeResponse', () => {
    it('decide corretamente quando chamar /api/auth/me na inicialização', () => {
      expect(
        shouldRestoreServerSession({ isResetOrFirstAccess: true, isFileProtocol: false, hasLocalUser: false })
      ).toEqual({ shouldCallMe: false, mode: 'none' });

      expect(
        shouldRestoreServerSession({ isResetOrFirstAccess: false, isFileProtocol: true, hasLocalUser: true })
      ).toEqual({ shouldCallMe: false, mode: 'none' });

      expect(
        shouldRestoreServerSession({ isResetOrFirstAccess: false, isFileProtocol: false, hasLocalUser: true })
      ).toEqual({ shouldCallMe: true, mode: 'verify_existing' });

      expect(
        shouldRestoreServerSession({ isResetOrFirstAccess: false, isFileProtocol: false, hasLocalUser: false })
      ).toEqual({ shouldCallMe: true, mode: 'restore_cookie' });
    });

    it('aceita restauração via cookie apenas quando serverRememberMe é explicitamente true', () => {
      expect(shouldAcceptCookieRestore({ serverRememberMe: true })).toBe(true);
      expect(shouldAcceptCookieRestore({ serverRememberMe: false })).toBe(false);
      expect(shouldAcceptCookieRestore({ serverRememberMe: undefined })).toBe(false);
    });

    it('invalida sessão apenas em 401/403 com credencial presente (preserva uso offline)', () => {
      expect(shouldInvalidateSessionOnMeResponse({ httpStatus: 401, hasAuthCredential: true })).toBe(true);
      expect(shouldInvalidateSessionOnMeResponse({ httpStatus: 403, hasAuthCredential: true })).toBe(true);
      expect(shouldInvalidateSessionOnMeResponse({ httpStatus: 401, hasAuthCredential: false })).toBe(false);
      expect(shouldInvalidateSessionOnMeResponse({ httpStatus: 500, hasAuthCredential: true })).toBe(false);
      expect(shouldInvalidateSessionOnMeResponse({ httpStatus: 404, hasAuthCredential: true })).toBe(false);
    });
  });

  describe('JWT e Cookie HttpOnly no servidor (api/auth/_security.js)', () => {
    it('emite token e cookie persistente de 30 dias quando persistent=true', () => {
      const token = signHs256Jwt(
        {
          sub: '11111111-1111-4111-8111-111111111111',
          email: 'colab@empresa.com',
          perfil: 'colaborador',
          isMasterManager: false,
          companyId: null,
          rememberMe: true,
        },
        SESSION_REMEMBER_TTL_SECONDS
      );

      expect(token).toBeTruthy();
      const decoded = verifyHs256Jwt(token!);
      expect(decoded).not.toBeNull();
      expect(decoded!.rememberMe).toBe(true);
      expect(decoded!.exp - decoded!.iat).toBe(SESSION_REMEMBER_TTL_SECONDS);

      const headers: Record<string, string | string[]> = {};
      const mockReq = { headers: { 'x-forwarded-proto': 'https' } };
      const mockRes = {
        getHeader: (name: string) => headers[name],
        setHeader: (name: string, val: string | string[]) => {
          headers[name] = val;
        },
      };

      setSessionCookie(mockReq, mockRes, token!, SESSION_REMEMBER_TTL_SECONDS, { persistent: true });
      const cookieHeader = String(headers['Set-Cookie']);
      expect(cookieHeader).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(cookieHeader).toContain('HttpOnly');
      expect(cookieHeader).toContain('SameSite=Lax');
      expect(cookieHeader).toContain(`Max-Age=${SESSION_REMEMBER_TTL_SECONDS}`);
      expect(cookieHeader).toContain('Expires=');
      expect(cookieHeader).toContain('Secure');
    });

    it('emite token de 8h e cookie de sessão (sem Max-Age/Expires) quando persistent=false', () => {
      const token = signHs256Jwt(
        {
          sub: '11111111-1111-4111-8111-111111111111',
          email: 'colab@empresa.com',
          perfil: 'colaborador',
          isMasterManager: false,
          companyId: null,
          rememberMe: false,
        },
        SESSION_DEFAULT_TTL_SECONDS
      );

      expect(token).toBeTruthy();
      const decoded = verifyHs256Jwt(token!);
      expect(decoded).not.toBeNull();
      expect(decoded!.rememberMe).toBe(false);
      expect(decoded!.exp - decoded!.iat).toBe(SESSION_DEFAULT_TTL_SECONDS);

      const headers: Record<string, string | string[]> = {};
      const mockReq = { headers: {} };
      const mockRes = {
        getHeader: (name: string) => headers[name],
        setHeader: (name: string, val: string | string[]) => {
          headers[name] = val;
        },
      };

      setSessionCookie(mockReq, mockRes, token!, SESSION_DEFAULT_TTL_SECONDS, { persistent: false });
      const cookieHeader = String(headers['Set-Cookie']);
      expect(cookieHeader).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(cookieHeader).toContain('HttpOnly');
      expect(cookieHeader).not.toContain('Max-Age=');
      expect(cookieHeader).not.toContain('Expires=');
    });
  });

  describe('safeStorage com persistência opt-in', () => {
    const originalWindow = (globalThis as any).window;
    let mockSession: Storage;
    let mockLocal: Storage;

    beforeEach(() => {
      mockSession = makeMemoryStorage();
      mockLocal = makeMemoryStorage();
      (globalThis as any).window = {
        sessionStorage: mockSession,
        localStorage: mockLocal,
      };
      safeStorage.clear();
    });

    afterEach(() => {
      safeStorage.clear();
      if (originalWindow === undefined) {
        delete (globalThis as any).window;
      } else {
        (globalThis as any).window = originalWindow;
      }
    });

    it('mantém sessão estritamente em sessionStorage quando persistência não está habilitada', () => {
      expect(safeStorage.isSessionPersistent()).toBe(false);

      safeStorage.setItem('pontual_active_user', '{"id":"u1"}');
      safeStorage.setItem('pontual_auth_token', 'tok-temp');
      safeStorage.setItem('sb-proj-auth-token', '{"access_token":"abc"}');

      expect(mockSession.getItem('pontual_active_user')).toBe('{"id":"u1"}');
      expect(mockLocal.getItem('pontual_active_user')).toBeNull();
      expect(mockLocal.getItem('pontual_auth_token')).toBeNull();
      expect(mockLocal.getItem('sb-proj-auth-token')).toBeNull();

      // Simula fechamento da aba/PWA
      mockSession.clear();
      expect(safeStorage.getItem('pontual_active_user')).toBeNull();
    });

    it('persiste e re-hidrata sessão no PWA após fechamento quando setSessionPersistence(true) está ativo', () => {
      safeStorage.setItem('sb-proj-auth-token', '{"access_token":"oauth"}');
      safeStorage.setSessionPersistence(true);
      safeStorage.setItem('pontual_active_user', '{"id":"u1","name":"Maria"}');
      safeStorage.setItem('pontual_role', 'employee');
      safeStorage.setItem('pontual_auth_token', 'jwt-30d');
      safeStorage.setItem(REMEMBER_ME_PREF_KEY, 'true');

      expect(safeStorage.isSessionPersistent()).toBe(true);
      expect(mockLocal.getItem(SESSION_PERSISTED_KEY)).toBe('true');
      expect(mockLocal.getItem('pontual_active_user')).toBe('{"id":"u1","name":"Maria"}');
      expect(mockLocal.getItem('pontual_auth_token')).toBe('jwt-30d');
      expect(mockLocal.getItem('sb-proj-auth-token')).toBe('{"access_token":"oauth"}');

      // Simula fechamento completo do PWA (sessionStorage limpo pelo SO)
      mockSession.clear();

      expect(safeStorage.getItem('pontual_active_user')).toBe('{"id":"u1","name":"Maria"}');
      expect(safeStorage.getItem('pontual_role')).toBe('employee');
      expect(safeStorage.getItem('pontual_auth_token')).toBe('jwt-30d');
      expect(safeStorage.getItem('sb-proj-auth-token')).toBe('{"access_token":"oauth"}');
      // Confirma re-hidratação em sessionStorage
      expect(mockSession.getItem('pontual_active_user')).toBe('{"id":"u1","name":"Maria"}');

      // clearSession limpa toda a sessão mas preserva preferência do usuário
      safeStorage.clearSession();
      expect(safeStorage.isSessionPersistent()).toBe(false);
      expect(safeStorage.getItem('pontual_active_user')).toBeNull();
      expect(safeStorage.getItem('pontual_auth_token')).toBeNull();
      expect(mockLocal.getItem('sb-proj-auth-token')).toBeNull();
      expect(safeStorage.getItem(REMEMBER_ME_PREF_KEY)).toBe('true');
    });
  });
});
