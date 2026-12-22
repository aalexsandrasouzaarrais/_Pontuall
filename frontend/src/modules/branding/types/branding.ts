export type BrandFontId =
  | 'default'
  | 'Inter'
  | 'Plus Jakarta Sans'
  | 'Poppins'
  | 'Roboto'
  | 'Merriweather';

export type BrandingSource = 'individual' | 'company' | 'default';

export interface BrandPalette {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  darkBackground?: string;
  surface: string;
}

export interface BrandThemePreset {
  id: string;
  name: string;
  subtitle: string;
  swatches: string[];
  palette: BrandPalette;
  darkSurface?: string;
  darkBackground?: string;
}

export interface CompanyBrandingConfig {
  companyId?: string;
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
