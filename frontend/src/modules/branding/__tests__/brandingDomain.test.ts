import { describe, it, expect } from 'vitest';
import {
  BRAND_FONT_OPTIONS,
  BRAND_THEME_PRESETS,
  DEFAULT_PONTUAL_BRANDING,
  DEFAULT_PONTUAL_PALETTE,
  buildBrandingCssVariables,
  calculateContrastRatio,
  canEditCompanyBranding,
  canEditTeamBranding,
  evaluatePaletteContrast,
  isDefaultPontualBranding,
  isValidHexColor,
  normalizeHexColor,
  pickReadableTextColor,
  resolveEffectiveBranding,
  sanitizeBrandImageUrl,
  sanitizeBrandingConfig,
} from '@/modules/branding/domain/brandingDomain';
import {
  getBrandingStorageKey,
  getTeamBrandingStorageKey,
} from '@/modules/branding/services/brandingService';

describe('brandingDomain', () => {
  it('exposes exactly 10 valid pre-built theme presets with HEX colors and swatches', () => {
    expect(BRAND_THEME_PRESETS).toHaveLength(10);

    const expectedNames = [
      'Velvet Berry',
      'Sweet Sorbet',
      'Ember & Frost',
      'Violet Dusk',
      'Deep Ocean',
      'Outono Clássico',
      'Chá & Musgo',
      'Botânica Noturna',
      'Coral & Oceano',
      'Latte & Expresso',
    ];
    expect(BRAND_THEME_PRESETS.map((p) => p.name)).toEqual(expectedNames);

    for (const preset of BRAND_THEME_PRESETS) {
      expect(preset.swatches.length).toBeGreaterThanOrEqual(3);
      expect(preset.swatches.length).toBeLessThanOrEqual(5);
      for (const swatch of preset.swatches) {
        expect(isValidHexColor(swatch)).toBe(true);
      }
      expect(isValidHexColor(preset.palette.primary)).toBe(true);
      expect(isValidHexColor(preset.palette.secondary)).toBe(true);
      expect(isValidHexColor(preset.palette.accent)).toBe(true);
      expect(isValidHexColor(preset.palette.background)).toBe(true);
      expect(isValidHexColor(preset.palette.surface)).toBe(true);
    }
  });

  it('validates and normalizes HEX colors safely', () => {
    expect(isValidHexColor('#89023E')).toBe(true);
    expect(isValidHexColor('#fff')).toBe(false);
    expect(normalizeHexColor('89023e', '#000000')).toBe('#89023E');
    expect(normalizeHexColor('invalid', '#9F243C')).toBe('#9F243C');
  });

  it('computes WCAG contrast ratios and flags low-contrast palettes', () => {
    expect(calculateContrastRatio('#000000', '#FFFFFF')).toBe(21);
    expect(pickReadableTextColor('#89023E')).toBe('#FFFFFF');
    expect(pickReadableTextColor('#FFF5F6')).toBe('#111827');

    const goodContrast = evaluatePaletteContrast({
      primary: '#89023E',
      secondary: '#1B2021',
      accent: '#FFD9DA',
      background: '#FFF5F6',
      surface: '#FFFFFF',
    });
    expect(goodContrast.ok).toBe(true);
    expect(goodContrast.warnings).toHaveLength(0);

    // Mid-gray (#777777) has contrast < 4.5 against both #FFFFFF and #111827? Let's test a true mid-tone (#767676 vs #FFFFFF is 4.54, #808080 vs white is 3.95 and vs #111827 is 4.65; #777777 vs #FFFFFF is 4.48 and vs #111827 is 4.13!)
    const lowContrast = evaluatePaletteContrast({
      primary: '#777777',
      secondary: '#1B2021',
      accent: '#FFD9DA',
      background: '#FFFFFF',
      surface: '#FFFFFF',
    });
    expect(lowContrast.ok).toBe(false);
    expect(lowContrast.warnings.some((w) => w.field === 'primary')).toBe(true);
  });

  it('blocks SVG and javascript: URLs while allowing safe PNG/JPEG/WEBP data URLs and HTTPS images', () => {
    expect(sanitizeBrandImageUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(sanitizeBrandImageUrl('https://cdn.example.com/logo.svg')).toBeNull();
    expect(sanitizeBrandImageUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeBrandImageUrl('http://insecure.example.com/logo.png')).toBeNull();

    expect(sanitizeBrandImageUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(
      'data:image/png;base64,iVBORw0KGgo='
    );
    expect(sanitizeBrandImageUrl('https://cdn.example.com/logo.png')).toBe(
      'https://cdn.example.com/logo.png'
    );
  });

  it('sanitizes branding configs and detects default Pontual state', () => {
    expect(isDefaultPontualBranding(DEFAULT_PONTUAL_BRANDING)).toBe(true);

    const sanitized = sanitizeBrandingConfig(
      {
        presetId: 'velvet-berry',
        appName: '  Minha Empresa  ',
        palette: {
          primary: '#89023e',
          secondary: 'invalid',
          accent: '#ffd9da',
          background: '#fff5f6',
          surface: '#ffffff',
        },
        logoLightUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
        fontFamily: 'Inter',
      },
      'emp-123'
    );

    expect(sanitized.companyId).toBe('emp-123');
    expect(sanitized.appName).toBe('Minha Empresa');
    expect(sanitized.palette.primary).toBe('#89023E');
    expect(sanitized.palette.secondary).toBe('#CC7178'); // fallback from velvet-berry preset
    expect(sanitized.logoLightUrl).toBeNull(); // SVG rejected
    expect(sanitized.fontFamily).toBe('Inter');
    expect(isDefaultPontualBranding(sanitized)).toBe(false);
  });

  it('builds synchronized CSS variables for light and dark modes', () => {
    const varsLight = buildBrandingCssVariables(
      {
        ...DEFAULT_PONTUAL_BRANDING,
        presetId: 'deep-ocean',
        palette: {
          primary: '#0077B6',
          secondary: '#03045E',
          accent: '#90E0EF',
          background: '#CAF0F8',
          surface: '#FFFFFF',
        },
        fontFamily: 'Poppins',
      },
      'light'
    );

    expect(varsLight['--brand-primary']).toBe('#0077B6');
    expect(varsLight['--pontual-vinho']).toBe('#0077B6');
    expect(varsLight['--brand-bg']).toBe('#CAF0F8');
    expect(varsLight['--brand-font']).toContain('Poppins');

    const varsDark = buildBrandingCssVariables(
      {
        ...DEFAULT_PONTUAL_BRANDING,
        presetId: 'deep-ocean',
        palette: {
          primary: '#0077B6',
          secondary: '#03045E',
          accent: '#90E0EF',
          background: '#CAF0F8',
          surface: '#FFFFFF',
        },
      },
      'dark'
    );
    expect(varsDark['--brand-bg']).not.toBe('#CAF0F8');
    expect(DEFAULT_PONTUAL_PALETTE.primary).toBe('#9F243C');
    expect(BRAND_FONT_OPTIONS.length).toBeGreaterThanOrEqual(5);
  });

  it('allows individual appearance customization for all authenticated profiles and isolates storage per user', () => {
    expect(canEditCompanyBranding({ isRh: true })).toBe(true);
    expect(canEditCompanyBranding({ roleType: 'rh' })).toBe(true);
    expect(canEditCompanyBranding({ isMasterManager: true })).toBe(true);
    expect(canEditCompanyBranding({ roleType: 'gestor', isMasterManager: false })).toBe(true);
    expect(canEditCompanyBranding({ roleType: 'colaborador' })).toBe(true);
    expect(canEditCompanyBranding(null)).toBe(false);

    expect(getBrandingStorageKey('user-A')).toBe('pontual_branding_user_user-A');
    expect(getBrandingStorageKey('user-B')).toBe('pontual_branding_user_user-B');
    expect(getBrandingStorageKey('user-A')).not.toBe(getBrandingStorageKey('user-B'));
  });

  it('restricts team-wide branding to RH/Master and resolves precedence Individual > Company > Default', () => {
    expect(canEditTeamBranding({ isRh: true })).toBe(true);
    expect(canEditTeamBranding({ roleType: 'rh' })).toBe(true);
    expect(canEditTeamBranding({ isMasterManager: true })).toBe(true);
    expect(canEditTeamBranding({ roleType: 'gestor', isMasterManager: false })).toBe(false);
    expect(canEditTeamBranding({ roleType: 'colaborador' })).toBe(false);
    expect(canEditTeamBranding(null)).toBe(false);

    expect(getTeamBrandingStorageKey('cmp-1')).toBe('pontual_branding_company_cmp-1');
    expect(getTeamBrandingStorageKey('cmp-2')).toBe('pontual_branding_company_cmp-2');

    const companyCfg = sanitizeBrandingConfig(
      {
        ...DEFAULT_PONTUAL_BRANDING,
        presetId: 'deep-ocean',
        palette: {
          primary: '#0077B6',
          secondary: '#03045E',
          accent: '#90E0EF',
          background: '#CAF0F8',
          surface: '#FFFFFF',
        },
      },
      'cmp-1'
    );
    const individualCfg = sanitizeBrandingConfig(
      {
        ...DEFAULT_PONTUAL_BRANDING,
        presetId: 'velvet-berry',
        palette: {
          primary: '#89023E',
          secondary: '#1B2021',
          accent: '#FFD9DA',
          background: '#FFF5F6',
          surface: '#FFFFFF',
        },
      },
      'user-1'
    );

    // Sem individual nem empresa -> Padrão Pontual
    expect(
      resolveEffectiveBranding({ individual: null, company: null, userId: 'user-1' }).source
    ).toBe('default');

    // Sem individual, com empresa -> herda tema definido pelo RH
    const inherited = resolveEffectiveBranding({
      individual: null,
      company: companyCfg,
      userId: 'user-1',
    });
    expect(inherited.source).toBe('company');
    expect(inherited.config.palette.primary).toBe('#0077B6');

    // Com individual e empresa -> preferência individual sempre prevalece
    const overridden = resolveEffectiveBranding({
      individual: individualCfg,
      company: companyCfg,
      userId: 'user-1',
    });
    expect(overridden.source).toBe('individual');
    expect(overridden.config.palette.primary).toBe('#89023E');
  });
});
