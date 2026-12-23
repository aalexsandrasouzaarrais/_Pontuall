import {
  BrandFontId,
  BrandFontOption,
  BrandPalette,
  BrandingSource,
  BrandThemePreset,
  CompanyBrandingConfig,
  ContrastEvaluation,
  ContrastWarning,
  ManagedBrandingScope,
  ManagerLinkCandidate,
} from '../types/branding';

export const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
export const MAX_BRAND_APP_NAME_LENGTH = 40;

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
      background: '#FCF9FA',
      surface: '#FFFFFF',
    },
    darkBackground: '#151215',
    darkSurface: '#1E191D',
    gradient: { start: '#6B0230', mid: '#89023E', end: '#B83B5E' },
    titleGradientLight: ['#6B0230', '#89023E', '#CC7178'],
    titleGradientDark: ['#FFD9DA', '#CC7178', '#A81E56'],
    decorGradientStops: ['#89023E', '#CC7178', '#FFD9DA', '#FFF5F6', '#1B2021'],
    calendarHeaderStops: ['#89023E', '#CC7178', '#FFD9DA', '#FFF5F6', '#1B2021'],
    highlightLight: '#89023E',
    highlightDark: '#E66A8E',
    accentTextLight: '#A84252',
    accentTextDark: '#FFD9DA',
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
      background: '#FAF8EE',
      surface: '#FCFCFC',
    },
    darkBackground: '#19171C',
    darkSurface: '#26242B',
    gradient: { start: '#B51D4A', mid: '#D9335E', end: '#F7567C' },
    titleGradientLight: ['#2D2A32', '#D9335E', '#F7567C'],
    titleGradientDark: ['#FFFAE3', '#FFCAD4', '#F7567C'],
    decorGradientStops: ['#F7567C', '#FFCAD4', '#FFFAE3', '#FCFCFC', '#2D2A32'],
    calendarHeaderStops: ['#F7567C', '#FFCAD4', '#FFFAE3', '#FCFCFC', '#2D2A32'],
    highlightLight: '#D9335E',
    highlightDark: '#FF85A1',
    accentTextLight: '#2D2A32',
    accentTextDark: '#FFCAD4',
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
      background: '#F5F9FC',
      surface: '#FFFFFF',
    },
    darkBackground: '#0D151B',
    darkSurface: '#152029',
    gradient: { start: '#7E0C00', mid: '#BA1200', end: '#D94626' },
    titleGradientLight: ['#031927', '#BA1200', '#508AA8'],
    titleGradientDark: ['#9DD1F1', '#508AA8', '#EE5A3A'],
    decorGradientStops: ['#BA1200', '#508AA8', '#C8E0F4', '#9DD1F1', '#031927'],
    calendarHeaderStops: ['#BA1200', '#508AA8', '#C8E0F4', '#9DD1F1', '#031927'],
    highlightLight: '#BA1200',
    highlightDark: '#F26B4E',
    accentTextLight: '#2F6E8F',
    accentTextDark: '#9DD1F1',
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
      background: '#FAF8F4',
      surface: '#FFFFFF',
    },
    darkBackground: '#161218',
    darkSurface: '#201A23',
    gradient: { start: '#502D55', mid: '#76427C', end: '#935073' },
    titleGradientLight: ['#502D55', '#935073', '#B57B52'],
    titleGradientDark: ['#F6DBC0', '#C782A4', '#935073'],
    decorGradientStops: ['#502D55', '#F6DBC0', '#F8F4E9', '#935073'],
    calendarHeaderStops: ['#502D55', '#F6DBC0', '#F8F4E9', '#935073'],
    highlightLight: '#502D55',
    highlightDark: '#C98BB0',
    accentTextLight: '#935073',
    accentTextDark: '#F6DBC0',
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
      background: '#F4FAFC',
      surface: '#FFFFFF',
    },
    darkBackground: '#0C121B',
    darkSurface: '#141D2A',
    gradient: { start: '#03045E', mid: '#0077B6', end: '#009CC9' },
    titleGradientLight: ['#03045E', '#0077B6', '#0096C7'],
    titleGradientDark: ['#CAF0F8', '#90E0EF', '#0096C7'],
    decorGradientStops: ['#03045E', '#90E0EF', '#CAF0F8', '#0077B6'],
    calendarHeaderStops: ['#03045E', '#90E0EF', '#CAF0F8', '#0077B6'],
    highlightLight: '#0077B6',
    highlightDark: '#48CAE4',
    accentTextLight: '#03045E',
    accentTextDark: '#90E0EF',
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
      background: '#FAF8F4',
      surface: '#FFFFFF',
    },
    darkBackground: '#171213',
    darkSurface: '#221B1D',
    gradient: { start: '#5E1F25', mid: '#8D3A3C', end: '#9E7652' },
    titleGradientLight: ['#3B1319', '#8D3A3C', '#7B694E'],
    titleGradientDark: ['#E3D2BC', '#C6B39A', '#B85456'],
    decorGradientStops: ['#280B0F', '#3B1319', '#8D3A3C', '#C6B39A', '#7B694E'],
    calendarHeaderStops: ['#280B0F', '#3B1319', '#8D3A3C', '#C6B39A', '#7B694E'],
    highlightLight: '#8D3A3C',
    highlightDark: '#D48A7E',
    accentTextLight: '#7B694E',
    accentTextDark: '#C6B39A',
  },
  {
    id: 'matcha-lime',
    name: 'Matcha Lime',
    subtitle: 'Orgânico e vibrante',
    swatches: ['#1F2A05', '#648215', '#8FB61F', '#B4D944', '#F1FBD3'],
    palette: {
      primary: '#3D520B',
      secondary: '#648215',
      accent: '#B4D944',
      background: '#F7FAF0',
      surface: '#FFFFFF',
    },
    darkBackground: '#10140A',
    darkSurface: '#181F10',
    gradient: {
      start: '#1F2A05',
      mid: '#3D520B',
      end: '#8FB61F',
      stops: ['#1F2A05', '#3D520B', '#648215', '#8FB61F'],
    },
    titleGradientLight: ['#1F2A05', '#3D520B', '#648215'],
    titleGradientDark: ['#648215', '#8FB61F', '#B4D944', '#D6EE8D', '#F1FBD3'],
    decorGradientStops: ['#1F2A05', '#3D520B', '#648215', '#8FB61F', '#B4D944', '#D6EE8D', '#F1FBD3'],
    calendarHeaderStops: ['#1F2A05', '#3D520B', '#648215', '#B4D944', '#F1FBD3', '#8FB61F'],
    highlightLight: '#3D520B',
    highlightDark: '#8FB61F',
    accentTextLight: '#648215',
    accentTextDark: '#D6EE8D',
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
      background: '#F9FBF5',
      surface: '#FFFFFF',
    },
    darkBackground: '#161217',
    darkSurface: '#201922',
    gradient: { start: '#450C3F', mid: '#8E2D66', end: '#A33E79' },
    titleGradientLight: ['#450C3F', '#A33E79', '#5B7A29'],
    titleGradientDark: ['#D9EFBD', '#B9D175', '#D46FA6'],
    decorGradientStops: ['#450C3F', '#A33E79', '#F5FBDA', '#D9EFBD', '#B9D175'],
    calendarHeaderStops: ['#450C3F', '#A33E79', '#F5FBDA', '#D9EFBD', '#B9D175'],
    highlightLight: '#8E2D66',
    highlightDark: '#DF7CB3',
    accentTextLight: '#5B7A29',
    accentTextDark: '#B9D175',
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
      background: '#FBF7F8',
      surface: '#FFFFFF',
    },
    darkBackground: '#14121B',
    darkSurface: '#1D1A27',
    gradient: { start: '#27153D', mid: '#33737E', end: '#4E96A3' },
    titleGradientLight: ['#27153D', '#3E828E', '#B8545A'],
    titleGradientDark: ['#F6B6B7', '#A6C9B6', '#5BA6B2'],
    decorGradientStops: ['#27153D', '#F6B6B7', '#FFEBED', '#A6C9B6', '#3E828E'],
    calendarHeaderStops: ['#27153D', '#F6B6B7', '#FFEBED', '#A6C9B6', '#3E828E'],
    highlightLight: '#2E6B76',
    highlightDark: '#6EC2CE',
    accentTextLight: '#B8545A',
    accentTextDark: '#F6B6B7',
  },
  {
    id: 'latte-expresso',
    name: 'Latte & Expresso',
    subtitle: 'Terracota e acolhedor',
    swatches: ['#F4E3CC', '#D9925B', '#B5532E', '#6B2A16', '#2A120A'],
    palette: {
      primary: '#B5532E',
      secondary: '#6B2A16',
      accent: '#D9925B',
      background: '#FAF7F2',
      surface: '#FFFFFF',
    },
    darkBackground: '#15100E',
    darkSurface: '#201815',
    gradient: { start: '#6B2A16', mid: '#B5532E', end: '#D9925B' },
    titleGradientLight: ['#2A120A', '#6B2A16', '#B5532E'],
    titleGradientDark: ['#F4E3CC', '#D9925B', '#B5532E'],
    decorGradientStops: ['#2A120A', '#6B2A16', '#B5532E', '#D9925B', '#F4E3CC'],
    calendarHeaderStops: ['#2A120A', '#6B2A16', '#B5532E', '#F4E3CC', '#D9925B'],
    highlightLight: '#B5532E',
    highlightDark: '#D9925B',
    accentTextLight: '#6B2A16',
    accentTextDark: '#F4E3CC',
  },
  {
    id: 'coral-sky',
    name: 'Coral & Sky',
    subtitle: 'Solar e criativo',
    swatches: ['#F6FFEA', '#FFDE97', '#FA855A', '#CA3537', '#61C4DB'],
    palette: {
      primary: '#CA3537',
      secondary: '#61C4DB',
      accent: '#FA855A',
      background: '#FAFBF6',
      surface: '#FFFFFF',
    },
    darkBackground: '#171311',
    darkSurface: '#211C19',
    gradient: {
      start: '#CA3537',
      mid: '#FA855A',
      end: '#61C4DB',
      stops: ['#CA3537', '#FA855A', '#FFDE97', '#F6FFEA', '#61C4DB'],
    },
    titleGradientLight: ['#CA3537', '#DC5C34', '#B57C18', '#558F3E', '#1E7E96'],
    titleGradientDark: ['#CA3537', '#FA855A', '#FFDE97', '#F6FFEA', '#61C4DB'],
    decorGradientStops: ['#CA3537', '#FA855A', '#FFDE97', '#F6FFEA', '#61C4DB'],
    calendarHeaderStops: ['#CA3537', '#FA855A', '#FFDE97', '#F6FFEA', '#61C4DB'],
    highlightLight: '#CA3537',
    highlightDark: '#FA855A',
    accentTextLight: '#1E7E96',
    accentTextDark: '#61C4DB',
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

const LEGACY_PRESET_ALIASES: Record<string, string> = {
  'cha-musgo': 'matcha-lime',
  'verdigris-blush': 'matcha-lime',
  'matcha-blossom': 'matcha-lime',
};

export function getPresetById(presetId?: string | null): BrandThemePreset | null {
  if (!presetId) return null;
  const resolvedId = LEGACY_PRESET_ALIASES[presetId] || presetId;
  return BRAND_THEME_PRESETS.find((p) => p.id === resolvedId) || null;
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

export function ensureReadableForMode(
  hex: string,
  mode: 'light' | 'dark',
  bgHex: string,
  minRatio = 4.5
): string {
  const normalized = normalizeHexColor(hex, mode === 'dark' ? '#FFFFFF' : '#111827');
  const baseBg = normalizeHexColor(bgHex, mode === 'dark' ? '#0B0B0E' : '#FFFFFF');
  if (calculateContrastRatio(normalized, baseBg) >= minRatio) {
    return normalized;
  }

  const factors = [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85];
  let candidate = normalized;
  for (const factor of factors) {
    candidate = mode === 'dark' ? lightenHex(normalized, factor) : darkenHex(normalized, factor);
    if (calculateContrastRatio(candidate, baseBg) >= minRatio) {
      return candidate;
    }
  }
  return candidate;
}

export function resolveBrandIconForMode(
  branding:
    | {
        logoLightUrl?: string | null;
        logoDarkUrl?: string | null;
        faviconUrl?: string | null;
      }
    | null
    | undefined,
  mode: 'light' | 'dark'
): string | null {
  if (!branding) return null;
  if (mode === 'light') {
    return branding.logoLightUrl || branding.faviconUrl || branding.logoDarkUrl || null;
  }
  return branding.logoDarkUrl || branding.faviconUrl || branding.logoLightUrl || null;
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

export function normalizeBrandAppName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Pontual';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, MAX_BRAND_APP_NAME_LENGTH);
  return cleaned || 'Pontual';
}

export function getCustomBrandHeaderName(appName?: string | null): string | null {
  const normalized = normalizeBrandAppName(appName);
  return normalized.toLowerCase() === 'pontual' ? null : normalized;
}

export function hasCustomVisualTheme(config: CompanyBrandingConfig | null | undefined): boolean {
  if (!config) return false;
  return Boolean(
    config.presetId ||
      config.fontFamily !== 'default' ||
      config.palette.primary.toUpperCase() !== DEFAULT_PONTUAL_PALETTE.primary ||
      config.palette.secondary.toUpperCase() !== DEFAULT_PONTUAL_PALETTE.secondary ||
      config.palette.accent.toUpperCase() !== DEFAULT_PONTUAL_PALETTE.accent ||
      config.palette.background.toUpperCase() !== DEFAULT_PONTUAL_PALETTE.background ||
      (config.palette.darkBackground || '#0B0B0E').toUpperCase() !==
        (DEFAULT_PONTUAL_PALETTE.darkBackground || '#0B0B0E') ||
      config.palette.surface.toUpperCase() !== DEFAULT_PONTUAL_PALETTE.surface
  );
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

  const cleanAppName = normalizeBrandAppName(raw.appName);

  const fontOption = getFontOption(raw.fontFamily);

  const cleanManagerId =
    typeof raw.managerId === 'string' && raw.managerId.trim() ? raw.managerId.trim() : undefined;

  return {
    ...(companyId || raw.companyId ? { companyId: companyId || raw.companyId } : {}),
    ...(cleanManagerId ? { managerId: cleanManagerId } : {}),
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
    !hasCustomVisualTheme(config) &&
    config.appName === 'Pontual' &&
    !config.logoLightUrl &&
    !config.logoDarkUrl &&
    !config.faviconUrl
  );
}

function buildLinearGradient(angle: string, stops: string[], threeStopMidPct: number): string {
  if (stops.length === 0) return 'none';
  if (stops.length === 1) return stops[0];
  if (stops.length === 3) {
    return `linear-gradient(${angle}, ${stops[0]} 0%, ${stops[1]} ${threeStopMidPct}%, ${stops[2]} 100%)`;
  }
  const formatted = stops.map((color, idx) => {
    const pct = Math.round((idx / (stops.length - 1)) * 100);
    return `${color} ${pct}%`;
  });
  return `linear-gradient(${angle}, ${formatted.join(', ')})`;
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function buildNoteTokens(index: 1 | 2 | 3, baseHex: string): Record<string, string> {
  const onColor = pickReadableTextColor(baseHex);
  const isLightInk = onColor === '#FFFFFF';
  const baseContrast = calculateContrastRatio(baseHex, onColor);
  const prefix = `--brand-note-${index}`;

  // Camada fosca/opaca tingida com a própria cor da nota (paridade visual com as notas padrão Pontual)
  const veil = isLightInk
    ? baseContrast < 5.5
      ? `linear-gradient(135deg, ${hexToRgba(darkenHex(baseHex, 0.32), 0.56)}, ${hexToRgba(darkenHex(baseHex, 0.42), 0.48)})`
      : `linear-gradient(135deg, ${hexToRgba(darkenHex(baseHex, 0.22), 0.52)}, ${hexToRgba(darkenHex(baseHex, 0.32), 0.44)})`
    : baseContrast < 5.5
      ? `linear-gradient(135deg, ${hexToRgba(lightenHex(baseHex, 0.22), 0.56)}, ${hexToRgba(lightenHex(baseHex, 0.12), 0.48)})`
      : `linear-gradient(135deg, ${hexToRgba(baseHex, 0.52)}, ${hexToRgba(darkenHex(baseHex, 0.08), 0.44)})`;

  return {
    [`${prefix}-bg`]: baseHex,
    [`${prefix}-text`]: onColor,
    [`${prefix}-muted`]: isLightInk ? 'rgba(255, 255, 255, 0.86)' : 'rgba(17, 24, 39, 0.68)',
    [`${prefix}-border`]: isLightInk ? 'rgba(255, 255, 255, 0.30)' : 'rgba(17, 24, 39, 0.22)',
    [`${prefix}-control`]: isLightInk ? 'rgba(0, 0, 0, 0.18)' : 'rgba(255, 255, 255, 0.42)',
    [`${prefix}-control-hover`]: isLightInk ? 'rgba(0, 0, 0, 0.32)' : 'rgba(255, 255, 255, 0.64)',
    [`${prefix}-veil`]: veil,
    [`${prefix}-shadow`]: isLightInk ? '0 1px 2px rgba(0, 0, 0, 0.32)' : 'none',
  };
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
  const onSecondary = pickReadableTextColor(secondary);
  const onAccent = pickReadableTextColor(accent);

  const bg =
    mode === 'dark'
      ? safe.palette.darkBackground || preset?.darkBackground || '#0B0B0E'
      : safe.palette.background;
  const surface =
    mode === 'dark'
      ? preset?.darkSurface &&
        safe.palette.darkBackground?.toUpperCase() === (preset.darkBackground || '').toUpperCase()
        ? preset.darkSurface
        : !preset && relativeLuminance(safe.palette.surface) < 0.25
          ? safe.palette.surface
          : lightenHex(bg, 0.06)
      : safe.palette.surface;
  const primaryReadable = ensureReadableForMode(primary, mode, surface, 4.5);
  const secondaryReadable = ensureReadableForMode(secondary, mode, surface, 4.5);
  const accentReadable = ensureReadableForMode(accent, mode, surface, 4.5);
  const font = getFontOption(safe.fontFamily);
  const gradStart = preset?.gradient?.start || secondary;
  const gradMid = preset?.gradient?.mid || primary;
  const gradEnd = preset?.gradient?.end || accent;
  const gradOn = pickReadableTextColor(gradMid);
  const gradientStops = preset?.gradient?.stops?.length
    ? preset.gradient.stops
    : [gradStart, gradMid, gradEnd];
  const titleStops =
    mode === 'dark'
      ? preset?.titleGradientDark || [accentReadable, primaryReadable, secondaryReadable]
      : preset?.titleGradientLight || [secondaryReadable, primaryReadable, accentReadable];
  const highlightColor =
    mode === 'dark'
      ? preset?.highlightDark || primaryReadable
      : preset?.highlightLight || primaryReadable;
  const accentText =
    mode === 'dark'
      ? preset?.accentTextDark || accentReadable
      : preset?.accentTextLight || accentReadable;
  const decorStops = preset?.decorGradientStops?.length
    ? preset.decorGradientStops
    : preset
      ? [gradStart, gradMid, accentText]
      : [secondary, primary, accent];
  const calendarHeaderStops = preset?.calendarHeaderStops?.length
    ? preset.calendarHeaderStops
    : Array.from(
        new Set(
          [primaryDark, primary, accent, safe.palette.background, secondary].filter(Boolean)
        )
      );
  const presetBg = bg;
  const presetSurface = surface;

  return {
    '--brand-primary': primary,
    '--brand-primary-dark': primaryDark,
    '--brand-secondary': secondary,
    '--brand-accent': accent,
    '--brand-bg': bg,
    '--brand-surface': surface,
    '--brand-on-primary': onPrimary,
    '--brand-on-secondary': onSecondary,
    '--brand-on-accent': onAccent,
    '--brand-secondary-readable': secondaryReadable,
    '--brand-accent-readable': accentReadable,
    '--brand-font': font.stack,
    '--brand-grad-start': gradStart,
    '--brand-grad-mid': gradMid,
    '--brand-grad-end': gradEnd,
    '--brand-gradient': buildLinearGradient('90deg', gradientStops, 55),
    '--brand-gradient-135': buildLinearGradient('135deg', gradientStops, 55),
    '--brand-gradient-on': gradOn,
    '--brand-title-gradient': buildLinearGradient('90deg', titleStops, 52),
    '--brand-decor-gradient': buildLinearGradient('90deg', decorStops, 52),
    '--brand-calendar-header-gradient': buildLinearGradient('90deg', calendarHeaderStops, 50),
    '--brand-highlight': highlightColor,
    '--brand-accent-text': accentText,
    '--brand-preset-bg': presetBg,
    '--brand-preset-surface': presetSurface,
    // Tokens de cor e contraste para os 3 cards de notas (Temas Prontos e Minha Marca)
    ...buildNoteTokens(1, primary),
    ...buildNoteTokens(2, secondary),
    ...buildNoteTokens(3, accent),
    // Sincroniza os tokens globais Pontual para refletir em botões, gradientes e scrollbars
    '--pontual-vinho': primary,
    '--pontual-vinho-escuro': preset ? primaryDark : secondary,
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
 * Define se o usuário pode aplicar/alterar o tema padrão da empresa inteira.
 * Restrito ao perfil RH ou Gestor Master.
 */
export function canEditTeamBranding(
  user?: { id?: string; companyId?: string; isRh?: boolean; roleType?: string; isMasterManager?: boolean } | null
): boolean {
  if (!user) return false;
  return Boolean(user.isRh || user.roleType === 'rh' || user.isMasterManager);
}

/**
 * Define se o usuário pode aplicar/alterar o tema padrão da própria equipe (Gestor de Setor).
 * RH e Gestor Master gerenciam o tema corporativo inteiro (TAB_Empresa_Branding).
 */
export function canEditManagerTeamBranding(
  user?: { id?: string; companyId?: string; isRh?: boolean; roleType?: string; isMasterManager?: boolean } | null
): boolean {
  if (!user || canEditTeamBranding(user)) return false;
  return user.roleType === 'gestor';
}

export function getManagedBrandingScope(
  user?: { id?: string; companyId?: string; isRh?: boolean; roleType?: string; isMasterManager?: boolean } | null
): ManagedBrandingScope {
  if (canEditTeamBranding(user)) return 'company';
  if (canEditManagerTeamBranding(user)) return 'manager_team';
  return null;
}

/**
 * Seleciona de forma determinística qual tema de equipe (TAB_Equipe_Branding) prevalece
 * quando um colaborador possui vínculo M:N com múltiplos gestores.
 * Ordem de desempate:
 * 1) Vínculo principal (Flg_Gestor_Principal = true)
 * 2) Atualização mais recente (Dta_Atualizacao DESC)
 * 3) Vínculo mais antigo (Dat_Vinculo ASC)
 * 4) ID do gestor em ordem lexicográfica
 */
export function selectEffectiveManagerTeamBranding(params: {
  managerLinks: ManagerLinkCandidate[];
  managerBrandings: CompanyBrandingConfig[];
}): CompanyBrandingConfig | null {
  const brandingByManager = new Map<string, CompanyBrandingConfig>();
  for (const cfg of params.managerBrandings) {
    const cleanId = typeof cfg?.managerId === 'string' ? cfg.managerId.trim() : '';
    if (!cleanId) continue;
    brandingByManager.set(cleanId, cfg);
  }

  if (brandingByManager.size === 0) return null;

  const dedupedLinks = new Map<string, ManagerLinkCandidate>();
  for (const link of params.managerLinks) {
    const cleanId = typeof link?.managerId === 'string' ? link.managerId.trim() : '';
    if (!cleanId || !brandingByManager.has(cleanId)) continue;
    const existing = dedupedLinks.get(cleanId);
    if (!existing || (!existing.isPrimary && link.isPrimary)) {
      dedupedLinks.set(cleanId, {
        managerId: cleanId,
        isPrimary: Boolean(link.isPrimary),
        linkedAt: link.linkedAt || null,
      });
    }
  }

  const candidates = Array.from(dedupedLinks.values()).map((link) => ({
    link,
    config: brandingByManager.get(link.managerId)!,
  }));

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aPrimary = a.link.isPrimary ? 1 : 0;
    const bPrimary = b.link.isPrimary ? 1 : 0;
    if (aPrimary !== bPrimary) return bPrimary - aPrimary;

    const aUpdated = Date.parse(a.config.updatedAt || '') || 0;
    const bUpdated = Date.parse(b.config.updatedAt || '') || 0;
    if (aUpdated !== bUpdated) return bUpdated - aUpdated;

    const aLinked = Date.parse(a.link.linkedAt || '') || Number.MAX_SAFE_INTEGER;
    const bLinked = Date.parse(b.link.linkedAt || '') || Number.MAX_SAFE_INTEGER;
    if (aLinked !== bLinked) return aLinked - bLinked;

    return a.link.managerId.localeCompare(b.link.managerId);
  });

  return candidates[0].config;
}

/**
 * Resolve o tema efetivo do usuário respeitando a precedência em 4 níveis (Opção C):
 * 1) Preferência individual (TAB_Colaborador_Branding)
 * 2) Tema da equipe do gestor (TAB_Equipe_Branding)
 * 3) Tema da empresa definido pelo RH (TAB_Empresa_Branding)
 * 4) Tema padrão original da Pontual
 */
export function resolveEffectiveBranding(params: {
  individual?: CompanyBrandingConfig | null;
  managerTeam?: CompanyBrandingConfig | null;
  company?: CompanyBrandingConfig | null;
  userId?: string;
}): { config: CompanyBrandingConfig; source: BrandingSource } {
  if (params.individual) {
    return {
      config: sanitizeBrandingConfig(params.individual, params.userId),
      source: 'individual',
    };
  }

  if (params.managerTeam) {
    return {
      config: sanitizeBrandingConfig(params.managerTeam, params.userId || params.managerTeam.companyId),
      source: 'manager_team',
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
