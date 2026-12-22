import {
  BrandFontId,
  BrandFontOption,
  BrandPalette,
  BrandingSource,
  BrandThemePreset,
  CompanyBrandingConfig,
  ContrastEvaluation,
  ContrastWarning,
} from '../types/branding';

export const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

export const DEFAULT_PONTUAL_PALETTE: BrandPalette = {
  primary: '#9F243C',
  secondary: '#640C1E',
  accent: '#F59242',
  background: '#F8FAFC',
  darkBackground: '#0B0B0E',
  surface: '#FFFFFF',
};

export const DEFAULT_PONTUAL_BRANDING: CompanyBrandingConfig = {
  presetId: null,
  appName: 'Pontual',
  palette: { ...DEFAULT_PONTUAL_PALETTE },
  logoLightUrl: null,
  logoDarkUrl: null,
  faviconUrl: null,
  fontFamily: 'default',
};

export const BRAND_FONT_OPTIONS: BrandFontOption[] = [
  {
    id: 'default',
    label: 'Padrão Pontual',
    stack: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },
  {
    id: 'Inter',
    label: 'Inter',
    stack: '"Inter", ui-sans-serif, system-ui, sans-serif',
    googleFontQuery: 'Inter:wght@400;500;600;700;800',
  },
  {
    id: 'Plus Jakarta Sans',
    label: 'Plus Jakarta Sans',
    stack: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
    googleFontQuery: 'Plus+Jakarta+Sans:wght@400;500;600;700;800',
  },
  {
    id: 'Poppins',
    label: 'Poppins',
    stack: '"Poppins", ui-sans-serif, system-ui, sans-serif',
    googleFontQuery: 'Poppins:wght@400;500;600;700;800',
  },
  {
    id: 'Roboto',
    label: 'Roboto',
    stack: '"Roboto", ui-sans-serif, system-ui, sans-serif',
    googleFontQuery: 'Roboto:wght@400;500;700',
  },
  {
    id: 'Merriweather',
    label: 'Merriweather',
    stack: '"Merriweather", Georgia, serif',
    googleFontQuery: 'Merriweather:wght@400;700',
  },
];

export const BRAND_THEME_PRESETS: BrandThemePreset[] = [
  {
    id: 'velvet-berry',
    name: 'Velvet Berry',
    subtitle: 'Intenso e sofisticado',
    swatches: ['#89023E', '#1B2021', '#FFD9DA', '#CC7178', '#FFF5F6'],
    palette: {
      primary: '#89023E',
      secondary: '#CC7178',
      accent: '#FFD9DA',
      background: '#FFF5F6',
      surface: '#FFFFFF',
    },
    darkBackground: '#121516',
    darkSurface: '#1B2021',
  },
  {
    id: 'sweet-sorbet',
    name: 'Sweet Sorbet',
    subtitle: 'Doce e luminoso',
    swatches: ['#FCFCFC', '#FFFAE3', '#F7567C', '#2D2A32', '#FFCAD4'],
    palette: {
      primary: '#F7567C',
      secondary: '#2D2A32',
      accent: '#FFCAD4',
      background: '#FFFAE3',
      surface: '#FCFCFC',
    },
    darkBackground: '#19171C',
    darkSurface: '#2D2A32',
  },
  {
    id: 'ember-frost',
    name: 'Ember & Frost',
    subtitle: 'Contraste vibrante',
    swatches: ['#BA1200', '#031927', '#508AA8', '#9DD1F1', '#C8E0F4'],
    palette: {
      primary: '#BA1200',
      secondary: '#508AA8',
      accent: '#9DD1F1',
      background: '#C8E0F4',
      surface: '#F4F9FD',
    },
    darkBackground: '#031927',
    darkSurface: '#0A2538',
  },
  {
    id: 'violet-dusk',
    name: 'Violet Dusk',
    subtitle: 'Elegante e acolhedor',
    swatches: ['#502D55', '#935073', '#F6DBC0', '#F8F4E9'],
    palette: {
      primary: '#502D55',
      secondary: '#935073',
      accent: '#F6DBC0',
      background: '#F8F4E9',
      surface: '#FFFFFF',
    },
    darkBackground: '#180E1A',
    darkSurface: '#261729',
  },
  {
    id: 'deep-ocean',
    name: 'Deep Ocean',
    subtitle: 'Azul sereno e foco',
    swatches: ['#03045E', '#0077B6', '#90E0EF', '#CAF0F8'],
    palette: {
      primary: '#0077B6',
      secondary: '#03045E',
      accent: '#90E0EF',
      background: '#CAF0F8',
      surface: '#F5FCFE',
    },
    darkBackground: '#03071E',
    darkSurface: '#071133',
  },
  {
    id: 'outono-classico',
    name: 'Outono Clássico',
    subtitle: 'Terroso e refinado',
    swatches: ['#C6B39A', '#7B694E', '#8D3A3C', '#3B1319', '#280B0F'],
    palette: {
      primary: '#8D3A3C',
      secondary: '#7B694E',
      accent: '#C6B39A',
      background: '#F7F3ED',
      surface: '#FFFFFF',
    },
    darkBackground: '#280B0F',
    darkSurface: '#3B1319',
  },
  {
    id: 'cha-musgo',
    name: 'Chá & Musgo',
    subtitle: 'Verde calmo e orgânico',
    swatches: ['#6F8F72', '#A7B88A', '#765548', '#F2E6C9'],
    palette: {
      primary: '#6F8F72',
      secondary: '#765548',
      accent: '#A7B88A',
      background: '#F2E6C9',
      surface: '#FCF9F0',
    },
    darkBackground: '#141B15',
    darkSurface: '#1D261F',
  },
  {
    id: 'botanica-noturna',
    name: 'Botânica Noturna',
    subtitle: 'Fresco e criativo',
    swatches: ['#F5FBDA', '#D9EFBD', '#B9D175', '#A33E79', '#450C3F'],
    palette: {
      primary: '#A33E79',
      secondary: '#450C3F',
      accent: '#B9D175',
      background: '#F5FBDA',
      surface: '#FFFFFF',
    },
    darkBackground: '#1E081C',
    darkSurface: '#2D0D29',
  },
  {
    id: 'coral-oceano',
    name: 'Coral & Oceano',
    subtitle: 'Equilibrado e moderno',
    swatches: ['#FFEBED', '#F6B6B7', '#A6C9B6', '#3E828E', '#27153D'],
    palette: {
      primary: '#3E828E',
      secondary: '#27153D',
      accent: '#F6B6B7',
      background: '#FFEBED',
      surface: '#FFFFFF',
    },
    darkBackground: '#150C22',
    darkSurface: '#211433',
  },
  {
    id: 'latte-expresso',
    name: 'Latte & Expresso',
    subtitle: 'Neutro minimalista',
    swatches: ['#FFFBFF', '#F1DABF', '#92817A', '#362417', '#000500'],
    palette: {
      primary: '#362417',
      secondary: '#92817A',
      accent: '#F1DABF',
      background: '#FFFBFF',
      surface: '#FBF6F0',
    },
    darkBackground: '#0E0A08',
    darkSurface: '#1E1510',
  },
];

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_REGEX.test(value.trim());
}

export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback.toUpperCase();
  const trimmed = value.trim();
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (HEX_COLOR_REGEX.test(withHash)) {
    return withHash.toUpperCase();
  }
  return fallback.toUpperCase();
}

export function getPresetById(presetId?: string | null): BrandThemePreset | null {
  if (!presetId) return null;
  return BRAND_THEME_PRESETS.find((p) => p.id === presetId) || null;
}

export function getFontOption(fontId?: BrandFontId | string | null): BrandFontOption {
  const found = BRAND_FONT_OPTIONS.find((f) => f.id === fontId);
  return found || BRAND_FONT_OPTIONS[0];
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHexColor(hex, '#000000').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const sRGB = channel / 255;
    return sRGB <= 0.03928 ? sRGB / 12.92 : Math.pow((sRGB + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function calculateContrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function pickReadableTextColor(bgHex: string): '#FFFFFF' | '#111827' {
  const whiteContrast = calculateContrastRatio(bgHex, '#FFFFFF');
  const darkContrast = calculateContrastRatio(bgHex, '#111827');
  return whiteContrast >= darkContrast ? '#FFFFFF' : '#111827';
}

export function darkenHex(hex: string, factor = 0.28): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r * (1 - factor))}${toHex(g * (1 - factor))}${toHex(b * (1 - factor))}`;
}

export function lightenHex(hex: string, factor = 0.08): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r + (255 - r) * factor)}${toHex(g + (255 - g) * factor)}${toHex(b + (255 - b) * factor)}`;
}

export function evaluatePaletteContrast(palette: BrandPalette): ContrastEvaluation {
  const primary = normalizeHexColor(palette.primary, DEFAULT_PONTUAL_PALETTE.primary);
  const surface = normalizeHexColor(palette.surface, DEFAULT_PONTUAL_PALETTE.surface);

  const recommendedOnPrimary = pickReadableTextColor(primary);
  const primaryOnTextRatio = calculateContrastRatio(primary, recommendedOnPrimary);

  const surfaceText = pickReadableTextColor(surface);
  const textOnSurfaceRatio = calculateContrastRatio(surface, surfaceText);

  const warnings: ContrastWarning[] = [];
  if (primaryOnTextRatio < 4.5) {
    warnings.push({
      field: 'primary',
      ratio: primaryOnTextRatio,
      message: `A cor primária tem contraste ${primaryOnTextRatio}:1 (recomendado ≥ 4.5:1 para leitura em botões).`,
    });
  }
  if (textOnSurfaceRatio < 4.5) {
    warnings.push({
      field: 'surface',
      ratio: textOnSurfaceRatio,
      message: `A cor de superfície/cards tem contraste ${textOnSurfaceRatio}:1 (recomendado ≥ 4.5:1).`,
    });
  }

  return {
    ok: warnings.length === 0,
    primaryOnTextRatio,
    textOnSurfaceRatio,
    recommendedOnPrimary,
    warnings,
  };
}

export function sanitizeBrandImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2_800_000) return null;

  // Permite apenas imagens raster seguras (PNG, JPEG, WEBP) em data URL (bloqueia SVG/XSS)
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  // Permite caminhos relativos seguros ou URLs HTTPS válidas (exceto .svg)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !/\.svg(\?|$)/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && !/\.svg$/i.test(parsed.pathname)) {
      return parsed.toString();
    }
  } catch {
    return null;
  }

  return null;
}

export function sanitizeBrandingConfig(
  raw: Partial<CompanyBrandingConfig> | null | undefined,
  companyId?: string
): CompanyBrandingConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_PONTUAL_BRANDING,
      ...(companyId ? { companyId } : {}),
      palette: { ...DEFAULT_PONTUAL_PALETTE },
    };
  }

  const preset = getPresetById(raw.presetId);
  const basePalette = preset ? preset.palette : DEFAULT_PONTUAL_PALETTE;
  const rawPalette = raw.palette || ({} as Partial<BrandPalette>);

  const palette: BrandPalette = {
    primary: normalizeHexColor(rawPalette.primary, basePalette.primary),
    secondary: normalizeHexColor(rawPalette.secondary, basePalette.secondary),
    accent: normalizeHexColor(rawPalette.accent, basePalette.accent),
    background: normalizeHexColor(rawPalette.background, basePalette.background),
    darkBackground: normalizeHexColor(
      rawPalette.darkBackground,
      preset?.darkBackground || DEFAULT_PONTUAL_PALETTE.darkBackground || '#0B0B0E'
    ),
    surface: normalizeHexColor(rawPalette.surface, basePalette.surface),
  };

  const cleanAppName =
    typeof raw.appName === 'string' && raw.appName.trim()
      ? raw.appName.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 40)
      : 'Pontual';

  const fontOption = getFontOption(raw.fontFamily);

  return {
    ...(companyId || raw.companyId ? { companyId: companyId || raw.companyId } : {}),
    presetId: preset ? preset.id : null,
    appName: cleanAppName,
    palette,
    logoLightUrl: sanitizeBrandImageUrl(raw.logoLightUrl),
    logoDarkUrl: sanitizeBrandImageUrl(raw.logoDarkUrl),
    faviconUrl: sanitizeBrandImageUrl(raw.faviconUrl),
    fontFamily: fontOption.id,
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

export function isDefaultPontualBranding(config: CompanyBrandingConfig | null | undefined): boolean {
  if (!config) return true;
  return (
    !config.presetId &&
    config.appName === 'Pontual' &&
    !config.logoLightUrl &&
    !config.logoDarkUrl &&
    !config.faviconUrl &&
    config.fontFamily === 'default' &&
    config.palette.primary.toUpperCase() === DEFAULT_PONTUAL_PALETTE.primary &&
    config.palette.secondary.toUpperCase() === DEFAULT_PONTUAL_PALETTE.secondary &&
    config.palette.accent.toUpperCase() === DEFAULT_PONTUAL_PALETTE.accent &&
    config.palette.background.toUpperCase() === DEFAULT_PONTUAL_PALETTE.background &&
    (config.palette.darkBackground || '#0B0B0E').toUpperCase() ===
      (DEFAULT_PONTUAL_PALETTE.darkBackground || '#0B0B0E') &&
    config.palette.surface.toUpperCase() === DEFAULT_PONTUAL_PALETTE.surface
  );
}

export function buildBrandingCssVariables(
  config: CompanyBrandingConfig,
  mode: 'light' | 'dark'
): Record<string, string> {
  const safe = sanitizeBrandingConfig(config);
  const preset = getPresetById(safe.presetId);
  const primary = safe.palette.primary;
  const primaryDark = darkenHex(primary, 0.32);
  const secondary = safe.palette.secondary;
  const accent = safe.palette.accent;
  const onPrimary = pickReadableTextColor(primary);

  const bg =
    mode === 'dark'
      ? safe.palette.darkBackground || preset?.darkBackground || '#0B0B0E'
      : safe.palette.background;
  const surface =
    mode === 'dark'
      ? preset?.darkSurface &&
        safe.palette.darkBackground?.toUpperCase() === (preset.darkBackground || '').toUpperCase()
        ? preset.darkSurface
        : lightenHex(bg, 0.06)
      : safe.palette.surface;
  const font = getFontOption(safe.fontFamily);

  return {
    '--brand-primary': primary,
    '--brand-primary-dark': primaryDark,
    '--brand-secondary': secondary,
    '--brand-accent': accent,
    '--brand-bg': bg,
    '--brand-surface': surface,
    '--brand-on-primary': onPrimary,
    '--brand-font': font.stack,
    // Sincroniza os tokens globais Pontual para refletir em botões, gradientes e scrollbars
    '--pontual-vinho': primary,
    '--pontual-vinho-escuro': primaryDark,
    '--pontual-laranja': accent,
    '--pontual-creme': onPrimary,
  };
}

export function canEditCompanyBranding(
  user?: { id?: string; isRh?: boolean; roleType?: string; isMasterManager?: boolean } | null
): boolean {
  // Personalização visual individual liberada para todos os perfis (RH, Gestor, Colaborador, PJ, etc.)
  return Boolean(user);
}

/**
 * Define se o usuário pode aplicar/alterar o tema padrão da equipe inteira da empresa.
 * Restrito ao perfil RH ou Gestor Master.
 */
export function canEditTeamBranding(
  user?: { id?: string; companyId?: string; isRh?: boolean; roleType?: string; isMasterManager?: boolean } | null
): boolean {
  if (!user) return false;
  return Boolean(user.isRh || user.roleType === 'rh' || user.isMasterManager);
}

/**
 * Resolve o tema efetivo do usuário respeitando a precedência:
 * 1) Preferência individual (TAB_Colaborador_Branding)
 * 2) Tema da empresa definido pelo RH (TAB_Empresa_Branding)
 * 3) Tema padrão original da Pontual
 */
export function resolveEffectiveBranding(params: {
  individual?: CompanyBrandingConfig | null;
  company?: CompanyBrandingConfig | null;
  userId?: string;
}): { config: CompanyBrandingConfig; source: BrandingSource } {
  if (params.individual) {
    return {
      config: sanitizeBrandingConfig(params.individual, params.userId),
      source: 'individual',
    };
  }

  if (params.company) {
    return {
      config: sanitizeBrandingConfig(params.company, params.userId || params.company.companyId),
      source: 'company',
    };
  }

  return {
    config: sanitizeBrandingConfig(DEFAULT_PONTUAL_BRANDING, params.userId),
    source: 'default',
  };
}
