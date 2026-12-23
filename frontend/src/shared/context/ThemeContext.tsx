import React, { createContext, useContext, useState, useLayoutEffect, useCallback, useRef } from 'react';
import { safeStorage } from '../utils/safeStorage';

export type ThemeMode = 'light' | 'dark';

export interface BrandRuntimeState {
  presetId?: string | null;
  appName: string;
  logoLightUrl: string | null;
  logoDarkUrl: string | null;
  faviconUrl: string | null;
  fontFamily: string;
  googleFontQuery?: string;
  cssVariablesLight: Record<string, string>;
  cssVariablesDark: Record<string, string>;
  isCustom: boolean;
}

interface StoredBrandRuntimeSnapshot {
  userId?: string | null;
  state: BrandRuntimeState;
}

interface ThemeContextType {
  theme: ThemeMode;
  isDark: boolean;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  branding: BrandRuntimeState | null;
  setBranding: (next: BrandRuntimeState | null, ownerUserId?: string | null) => void;
  clearBranding: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const THEME_STORAGE_KEY = 'pontual_theme_preference';
const ACTIVE_BRAND_RUNTIME_KEY = 'pontual_active_brand_runtime_v1';
const DEFAULT_FAVICON_HREF = '/logo_pontual_transparente.png';
const DEFAULT_DOCUMENT_TITLE = 'Pontual | Gestão de Escalas & Ponto';
const BRAND_FONT_LINK_ID = 'pontual-brand-font';

function readActiveSessionUserId(): string | null {
  try {
    const rawUser = safeStorage.getItem('pontual_active_user');
    if (!rawUser) return null;
    const parsed = JSON.parse(rawUser);
    const id = parsed?.Idf_Colaborador || parsed?.id;
    return typeof id === 'string' && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

function loadCachedRuntimeBranding(): BrandRuntimeState | null {
  if (typeof window === 'undefined') return null;
  try {
    const activeUserId = readActiveSessionUserId();
    if (!activeUserId) return null;
    const raw = window.localStorage.getItem(ACTIVE_BRAND_RUNTIME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredBrandRuntimeSnapshot | BrandRuntimeState;
    if (!parsed || typeof parsed !== 'object') return null;
    if ('state' in parsed && parsed.state && typeof parsed.state === 'object') {
      if (parsed.userId && parsed.userId !== activeUserId) return null;
      return parsed.state;
    }
    return parsed as BrandRuntimeState;
  } catch {
    return null;
  }
}

function persistRuntimeBranding(next: BrandRuntimeState | null, ownerUserId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!next) {
      window.localStorage.removeItem(ACTIVE_BRAND_RUNTIME_KEY);
      return;
    }
    const resolvedUserId =
      typeof ownerUserId === 'string' && ownerUserId.trim()
        ? ownerUserId.trim()
        : readActiveSessionUserId();
    const payload: StoredBrandRuntimeSnapshot = {
      userId: resolvedUserId,
      state: next,
    };
    try {
      window.localStorage.setItem(ACTIVE_BRAND_RUNTIME_KEY, JSON.stringify(payload));
    } catch {
      // Caso ícones base64 excedam a quota do localStorage, salva snapshot leve para evitar flash de cores
      const lightPayload: StoredBrandRuntimeSnapshot = {
        userId: resolvedUserId,
        state: {
          ...next,
          logoLightUrl: null,
          logoDarkUrl: null,
          faviconUrl: null,
        },
      };
      window.localStorage.setItem(ACTIVE_BRAND_RUNTIME_KEY, JSON.stringify(lightPayload));
    }
  } catch {
    // Ignora falhas de storage
  }
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    try {
      const saved = safeStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') {
        return saved;
      }
    } catch {
      // Ignore storage read errors
    }
    return 'dark'; // Dark como padrão oficial do sistema
  });

  const [branding, setBrandingState] = useState<BrandRuntimeState | null>(() =>
    loadCachedRuntimeBranding()
  );
  const appliedCssKeysRef = useRef<string[]>(
    typeof window !== 'undefined' && Array.isArray((window as any).__pontualPreAppliedBrandVars)
      ? ([...(window as any).__pontualPreAppliedBrandVars] as string[])
      : []
  );

  const setTheme = useCallback((newTheme: ThemeMode) => {
    setThemeState(newTheme);
    try {
      safeStorage.setItem(THEME_STORAGE_KEY, newTheme);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      try {
        safeStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

  const setBranding = useCallback(
    (next: BrandRuntimeState | null, ownerUserId?: string | null) => {
      setBrandingState(next);
      persistRuntimeBranding(next, ownerUserId);
    },
    []
  );

  const clearBranding = useCallback(() => {
    setBrandingState(null);
    persistRuntimeBranding(null);
  }, []);

  useLayoutEffect(() => {
    if (typeof window !== 'undefined' && '__pontualPreAppliedBrandVars' in window) {
      delete (window as any).__pontualPreAppliedBrandVars;
    }
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.add('light');
      root.classList.remove('dark');
    }

    // Limpa variáveis CSS aplicadas anteriormente antes de reaplicar
    for (const key of appliedCssKeysRef.current) {
      root.style.removeProperty(key);
    }
    appliedCssKeysRef.current = [];

    const existingFontLink = document.getElementById(BRAND_FONT_LINK_ID);
    const faviconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');

    if (branding?.isCustom) {
      const vars = theme === 'dark' ? branding.cssVariablesDark : branding.cssVariablesLight;
      const keys = Object.keys(vars);
      for (const key of keys) {
        root.style.setProperty(key, vars[key]);
      }
      appliedCssKeysRef.current = keys;
      root.setAttribute('data-brand-custom', 'true');
      if (branding.presetId) {
        root.setAttribute('data-brand-source', 'preset');
        root.setAttribute('data-brand-preset', branding.presetId);
      } else {
        root.setAttribute('data-brand-source', 'custom');
        root.removeAttribute('data-brand-preset');
      }

      if (branding.googleFontQuery) {
        const fontHref = `https://fonts.googleapis.com/css2?family=${branding.googleFontQuery}&display=swap`;
        if (existingFontLink instanceof HTMLLinkElement) {
          if (existingFontLink.href !== fontHref) {
            existingFontLink.href = fontHref;
          }
        } else {
          const link = document.createElement('link');
          link.id = BRAND_FONT_LINK_ID;
          link.rel = 'stylesheet';
          link.href = fontHref;
          document.head.appendChild(link);
        }
      } else if (existingFontLink) {
        existingFontLink.remove();
      }

      if (themeColorMeta) {
        const bgColor = vars['--brand-bg'] || (theme === 'dark' ? '#0f1117' : '#f8fafc');
        themeColorMeta.setAttribute('content', bgColor);
      }
    } else {
      root.removeAttribute('data-brand-custom');
      root.removeAttribute('data-brand-source');
      root.removeAttribute('data-brand-preset');
      if (existingFontLink) {
        existingFontLink.remove();
      }
      if (themeColorMeta) {
        themeColorMeta.setAttribute('content', theme === 'dark' ? '#0f1117' : '#f8fafc');
      }
    }

    const safeAppName = branding?.appName?.trim() || 'Pontual';
    document.title =
      safeAppName.toLowerCase() === 'pontual'
        ? DEFAULT_DOCUMENT_TITLE
        : `${safeAppName} | Gestão de Escalas & Ponto`;

    const activeIconUrl =
      theme === 'light'
        ? branding?.logoLightUrl || branding?.faviconUrl || branding?.logoDarkUrl || null
        : branding?.logoDarkUrl || branding?.faviconUrl || branding?.logoLightUrl || null;

    if (faviconLink) {
      faviconLink.href = activeIconUrl || DEFAULT_FAVICON_HREF;
    }
  }, [theme, branding]);

  const value: ThemeContextType = {
    theme,
    isDark: theme === 'dark',
    toggleTheme,
    setTheme,
    branding,
    setBranding,
    clearBranding,
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
