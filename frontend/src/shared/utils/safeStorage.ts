/**
 * Utilitário de armazenamento resiliente (SafeStorage)
 * Por padrão utiliza sessionStorage para sessões temporárias, e suporta persistência
 * explícita em localStorage quando o usuário opta por "Manter conectado".
 * Previne falhas de 'SecurityError: Access is denied for this document'.
 */

export const SESSION_PERSISTED_KEY = 'pontual_session_persisted';
export const REMEMBER_ME_PREF_KEY = 'pontual_remember_me_pref';

const memoryStorageFallback: Record<string, string> = {};

const SESSION_KEYS = new Set([
  'pontual_active_user',
  'pontual_role',
  'pontual_google_avatar',
  'pontual_auth_token',
]);

const isSupabaseAuthTokenKey = (key: string): boolean =>
  key.startsWith('sb-') && key.endsWith('-auth-token');

const isSessionKey = (key: string): boolean => {
  return SESSION_KEYS.has(key) || isSupabaseAuthTokenKey(key);
};

function readPersistenceFlag(): boolean {
  try {
    if (typeof window !== 'undefined' && 'localStorage' in window) {
      if (window.localStorage.getItem(SESSION_PERSISTED_KEY) === 'true') {
        return true;
      }
    }
  } catch {}
  return memoryStorageFallback[SESSION_PERSISTED_KEY] === 'true';
}

function collectStorageKeys(storage: Storage): string[] {
  const keys: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k) keys.push(k);
    }
    if (keys.length === 0) {
      for (const k of Object.keys(storage)) {
        keys.push(k);
      }
    }
  } catch {}
  return Array.from(new Set(keys));
}

// Limpa resquícios antigos de sessão no localStorage apenas quando não há persistência ativa
try {
  if (!readPersistenceFlag() && typeof window !== 'undefined' && 'localStorage' in window) {
    window.localStorage.removeItem('pontual_active_user');
    window.localStorage.removeItem('pontual_role');
    window.localStorage.removeItem('pontual_google_avatar');
    window.localStorage.removeItem('pontual_auth_token');
  }
} catch {}

export const safeStorage = {
  isSessionPersistent: (): boolean => readPersistenceFlag(),

  setSessionPersistence: (enabled: boolean): void => {
    if (enabled) {
      try {
        if (typeof window !== 'undefined' && 'localStorage' in window) {
          window.localStorage.setItem(SESSION_PERSISTED_KEY, 'true');
          if ('sessionStorage' in window) {
            for (const key of SESSION_KEYS) {
              const val = window.sessionStorage.getItem(key);
              if (val !== null) {
                window.localStorage.setItem(key, val);
              }
            }
            for (const key of collectStorageKeys(window.sessionStorage)) {
              if (isSupabaseAuthTokenKey(key)) {
                const val = window.sessionStorage.getItem(key);
                if (val !== null) {
                  window.localStorage.setItem(key, val);
                }
              }
            }
          }
        }
      } catch {}
      memoryStorageFallback[SESSION_PERSISTED_KEY] = 'true';
      return;
    }

    try {
      if (typeof window !== 'undefined' && 'localStorage' in window) {
        window.localStorage.removeItem(SESSION_PERSISTED_KEY);
        for (const key of SESSION_KEYS) {
          window.localStorage.removeItem(key);
        }
        for (const key of collectStorageKeys(window.localStorage)) {
          if (isSupabaseAuthTokenKey(key)) {
            window.localStorage.removeItem(key);
          }
        }
      }
    } catch {}
    delete memoryStorageFallback[SESSION_PERSISTED_KEY];
  },

  clearSession: (): void => {
    try {
      if (typeof window !== 'undefined') {
        if ('sessionStorage' in window) {
          window.sessionStorage.removeItem(SESSION_PERSISTED_KEY);
          for (const key of SESSION_KEYS) {
            window.sessionStorage.removeItem(key);
          }
          for (const key of collectStorageKeys(window.sessionStorage)) {
            if (isSupabaseAuthTokenKey(key)) {
              window.sessionStorage.removeItem(key);
            }
          }
        }
        if ('localStorage' in window) {
          window.localStorage.removeItem(SESSION_PERSISTED_KEY);
          for (const key of SESSION_KEYS) {
            window.localStorage.removeItem(key);
          }
          for (const key of collectStorageKeys(window.localStorage)) {
            if (isSupabaseAuthTokenKey(key)) {
              window.localStorage.removeItem(key);
            }
          }
        }
      }
    } catch {}

    delete memoryStorageFallback[SESSION_PERSISTED_KEY];
    for (const key of SESSION_KEYS) {
      delete memoryStorageFallback[key];
    }
    for (const key of Object.keys(memoryStorageFallback)) {
      if (isSupabaseAuthTokenKey(key)) {
        delete memoryStorageFallback[key];
      }
    }
  },

  getItem: (key: string): string | null => {
    // Chaves de sessão e tokens de autenticação vivem na sessão da aba e, se habilitado, persistem no localStorage
    if (isSessionKey(key)) {
      let storageAccessible = false;
      try {
        if (typeof window !== 'undefined' && 'sessionStorage' in window && window.sessionStorage) {
          storageAccessible = true;
          const val = window.sessionStorage.getItem(key);
          if (val !== null) return val;
        }
      } catch {
        storageAccessible = false;
      }

      if (readPersistenceFlag()) {
        try {
          if (typeof window !== 'undefined' && 'localStorage' in window && window.localStorage) {
            storageAccessible = true;
            const persistedVal = window.localStorage.getItem(key);
            if (persistedVal !== null) {
              try {
                if ('sessionStorage' in window && window.sessionStorage) {
                  window.sessionStorage.setItem(key, persistedVal);
                }
              } catch {}
              return persistedVal;
            }
          }
        } catch {}
      }

      if (storageAccessible) {
        return null;
      }
      return memoryStorageFallback[key] ?? null;
    }

    // Chaves persistentes (ex: cadastros offline, preferências de tema e lembrar login)
    try {
      if (typeof window !== 'undefined' && 'sessionStorage' in window) {
        const val = window.sessionStorage.getItem(key);
        if (val !== null) return val;
      }
    } catch {}
    try {
      if (typeof window !== 'undefined' && 'localStorage' in window) {
        const val = window.localStorage.getItem(key);
        if (val !== null) return val;
      }
    } catch {}
    return memoryStorageFallback[key] ?? null;
  },

  setItem: (key: string, value: string): void => {
    if (isSessionKey(key)) {
      const persisted = readPersistenceFlag();
      try {
        if (typeof window !== 'undefined' && 'sessionStorage' in window) {
          window.sessionStorage.setItem(key, value);
        }
        if (typeof window !== 'undefined' && 'localStorage' in window) {
          if (persisted) {
            window.localStorage.setItem(key, value);
          } else {
            window.localStorage.removeItem(key);
          }
        }
      } catch {}
      memoryStorageFallback[key] = String(value);
      return;
    }

    try {
      if (typeof window !== 'undefined' && 'sessionStorage' in window) {
        window.sessionStorage.setItem(key, value);
      }
      if (typeof window !== 'undefined' && 'localStorage' in window) {
        window.localStorage.setItem(key, value);
      }
    } catch {}
    memoryStorageFallback[key] = String(value);
  },

  removeItem: (key: string): void => {
    try {
      if (typeof window !== 'undefined' && 'sessionStorage' in window) {
        window.sessionStorage.removeItem(key);
      }
      if (typeof window !== 'undefined' && 'localStorage' in window) {
        window.localStorage.removeItem(key);
      }
    } catch {}
    delete memoryStorageFallback[key];
  },

  clear: (): void => {
    try {
      if (typeof window !== 'undefined' && 'sessionStorage' in window) {
        window.sessionStorage.clear();
      }
      if (typeof window !== 'undefined' && 'localStorage' in window) {
        window.localStorage.clear();
      }
    } catch {}
    Object.keys(memoryStorageFallback).forEach(k => delete memoryStorageFallback[k]);
  },
};
