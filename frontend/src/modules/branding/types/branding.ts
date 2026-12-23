export type BrandFontId =
  | 'default'
  | 'Inter'
  | 'Plus Jakarta Sans'
  | 'Poppins'
  | 'Roboto'
  | 'Merriweather';

export type BrandingSource = 'individual' | 'manager_team' | 'company' | 'default';

export type ManagedBrandingScope = 'company' | 'manager_team' | null;

export interface ManagerLinkCandidate {
  managerId: string;
  isPrimary?: boolean | null;
  linkedAt?: string | null;
}

export interface BrandPalette {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  darkBackground?: string;
  surface: string;
}

export interface BrandThemeGradient {
  start: string;
  mid: string;
  end: string;
  stops?: string[];
}

export interface BrandThemePreset {
  id: string;
  name: string;
  subtitle: string;
  swatches: string[];
  palette: BrandPalette;
  darkSurface?: string;
  darkBackground?: string;
  gradient?: BrandThemeGradient;
  titleGradientLight?: string[];
  titleGradientDark?: string[];
  decorGradientStops?: string[];
  calendarHeaderStops?: string[];
  highlightLight?: string;
  highlightDark?: string;
  accentTextLight?: string;
  accentTextDark?: string;
}

export interface CompanyBrandingConfig {
  companyId?: string;
  managerId?: string;
  presetId: string | null;
  appName: string;
  palette: BrandPalette;
  logoLightUrl: string | null;
  logoDarkUrl: string | null;
  faviconUrl: string | null;
  fontFamily: BrandFontId;
  updatedAt?: string;
}

export interface ContrastWarning {
  field: 'primary' | 'surface';
  ratio: number;
  message: string;
}

export interface ContrastEvaluation {
  ok: boolean;
  primaryOnTextRatio: number;
  textOnSurfaceRatio: number;
  recommendedOnPrimary: '#FFFFFF' | '#111827';
  warnings: ContrastWarning[];
}

export interface BrandFontOption {
  id: BrandFontId;
  label: string;
  stack: string;
  googleFontQuery?: string;
}
