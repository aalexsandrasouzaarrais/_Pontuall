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
  getPresetById,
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
  it('exposes exactly 11 valid pre-built theme presets with HEX colors and swatches', () => {
    expect(BRAND_THEME_PRESETS).toHaveLength(11);

    const expectedNames = [
      'Velvet Berry',
      'Sweet Sorbet',
      'Ember & Frost',
      'Violet Dusk',
      'Deep Ocean',
      'Outono Clássico',
      'Matcha Lime',
      'Botânica Noturna',
      'Coral & Oceano',
      'Latte & Expresso',
      'Coral & Sky',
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

  it('defines multi-color tokens, micro-tinted backgrounds, Matcha Lime (with legacy aliases), Terracota Latte & Expresso, Coral & Sky, and WCAG-readable gradients for all 11 presets', () => {
    const multiColorIds = new Set([
      'matcha-lime',
      'ember-frost',
      'botanica-noturna',
      'coral-oceano',
      'violet-dusk',
      'latte-expresso',
      'coral-sky',
    ]);

    for (const preset of BRAND_THEME_PRESETS) {
      expect(preset.gradient).toBeDefined();
      expect(isValidHexColor(preset.gradient!.start)).toBe(true);
      expect(isValidHexColor(preset.gradient!.mid)).toBe(true);
      expect(isValidHexColor(preset.gradient!.end)).toBe(true);
      expect(preset.titleGradientLight!.length).toBeGreaterThanOrEqual(3);
      expect(preset.titleGradientDark!.length).toBeGreaterThanOrEqual(3);
      expect(isValidHexColor(preset.highlightLight)).toBe(true);
      expect(isValidHexColor(preset.highlightDark)).toBe(true);
      expect(isValidHexColor(preset.accentTextLight)).toBe(true);
      expect(isValidHexColor(preset.accentTextDark)).toBe(true);
      for (const stop of [
        ...preset.titleGradientLight!,
        ...preset.titleGradientDark!,
        ...(preset.gradient!.stops || []),
        ...(preset.decorGradientStops || []),
      ]) {
        expect(isValidHexColor(stop)).toBe(true);
      }
      const onMid = pickReadableTextColor(preset.gradient!.mid);
      expect(calculateContrastRatio(preset.gradient!.mid, onMid)).toBeGreaterThanOrEqual(4.5);

      const lightVars = buildBrandingCssVariables(
        {
          ...DEFAULT_PONTUAL_BRANDING,
          presetId: preset.id,
          palette: { ...preset.palette },
        },
        'light'
      );
      const darkVars = buildBrandingCssVariables(
        {
          ...DEFAULT_PONTUAL_BRANDING,
          presetId: preset.id,
          palette: { ...preset.palette },
        },
        'dark'
      );

      expect(lightVars['--brand-gradient']).toContain('linear-gradient(90deg,');
      expect(lightVars['--brand-title-gradient']).toContain('linear-gradient(90deg,');
      expect(lightVars['--brand-decor-gradient']).toContain('linear-gradient(90deg,');
      expect(darkVars['--brand-decor-gradient']).toContain('linear-gradient(90deg,');
      expect(darkVars['--brand-title-gradient']).not.toBe(lightVars['--brand-title-gradient']);
      expect(darkVars['--brand-highlight']).toBe(preset.highlightDark);
      expect(lightVars['--brand-highlight']).toBe(preset.highlightLight);
      expect(darkVars['--brand-accent-text']).toBe(preset.accentTextDark);
      expect(lightVars['--brand-accent-text']).toBe(preset.accentTextLight);
      expect(lightVars['--brand-preset-bg']).toBe(preset.palette.background);
      expect(lightVars['--brand-preset-surface']).toBe(preset.palette.surface);
      expect(darkVars['--brand-preset-bg']).toBe(preset.darkBackground);
      expect(darkVars['--brand-preset-surface']).toBe(preset.darkSurface);

      if (multiColorIds.has(preset.id)) {
        expect(darkVars['--brand-accent-text']).not.toBe(darkVars['--brand-highlight']);
        expect(lightVars['--brand-accent-text']).not.toBe(lightVars['--brand-highlight']);
      }
    }

    // Sweet Sorbet preserves its subtle warm/neutral backgrounds
    const sweet = getPresetById('sweet-sorbet')!;
    expect(sweet.palette.background).toBe('#FAF8EE');
    expect(sweet.palette.surface).toBe('#FCFCFC');
    expect(sweet.darkBackground).toBe('#19171C');
    expect(sweet.darkSurface).toBe('#26242B');

    // Botânica Noturna uses subtle micro-tinted dark surface, never the old saturated #2D0D29
    const botanica = getPresetById('botanica-noturna')!;
    expect(botanica.darkBackground).toBe('#161217');
    expect(botanica.darkSurface).toBe('#201922');
    expect(botanica.darkSurface).not.toBe('#2D0D29');

    // Matcha Lime replaces Matcha & Blossom / Verdigris & Blush / Chá & Musgo with the 7-shade lime palette and legacy aliases
    const matchaLime = getPresetById('matcha-lime')!;
    expect(matchaLime.name).toBe('Matcha Lime');
    expect(matchaLime.palette.primary).toBe('#3D520B');
    expect(matchaLime.swatches).toEqual(['#1F2A05', '#648215', '#8FB61F', '#B4D944', '#F1FBD3']);
    expect(matchaLime.darkBackground).toBe('#10140A');
    expect(matchaLime.darkSurface).toBe('#181F10');
    expect(getPresetById('cha-musgo')?.id).toBe('matcha-lime');
    expect(getPresetById('verdigris-blush')?.id).toBe('matcha-lime');
    expect(getPresetById('matcha-blossom')?.id).toBe('matcha-lime');
    const matchaLimeConfig = {
      ...DEFAULT_PONTUAL_BRANDING,
      presetId: 'matcha-lime',
      palette: { ...matchaLime.palette },
    };
    const matchaLimeLightVars = buildBrandingCssVariables(matchaLimeConfig, 'light');
    const matchaLimeDarkVars = buildBrandingCssVariables(matchaLimeConfig, 'dark');
    for (const vars of [matchaLimeLightVars, matchaLimeDarkVars]) {
      expect(vars['--brand-gradient-on']).toBe('#FFFFFF');
      for (const hex of ['#1F2A05', '#3D520B', '#648215', '#8FB61F']) {
        expect(vars['--brand-gradient']).toContain(hex);
        expect(vars['--brand-gradient-135']).toContain(hex);
      }
      for (const hex of ['#1F2A05', '#3D520B', '#648215', '#8FB61F', '#B4D944', '#D6EE8D', '#F1FBD3']) {
        expect(vars['--brand-decor-gradient']).toContain(hex);
      }
    }

    // Indigo & Moss was removed
    expect(getPresetById('indigo-moss')).toBeNull();

    // Latte & Expresso uses the 5 Terracota palette colors
    const latte = getPresetById('latte-expresso')!;
    expect(latte.swatches).toEqual(['#F4E3CC', '#D9925B', '#B5532E', '#6B2A16', '#2A120A']);
    expect(latte.palette.primary).toBe('#B5532E');
    expect(latte.darkBackground).toBe('#15100E');
    expect(latte.darkSurface).toBe('#201815');
    const latteDarkVars = buildBrandingCssVariables(
      {
        ...DEFAULT_PONTUAL_BRANDING,
        presetId: 'latte-expresso',
        palette: { ...latte.palette },
      },
      'dark'
    );
    const latteLightVars = buildBrandingCssVariables(
      {
        ...DEFAULT_PONTUAL_BRANDING,
        presetId: 'latte-expresso',
        palette: { ...latte.palette },
      },
      'light'
    );
    for (const vars of [latteLightVars, latteDarkVars]) {
      for (const hex of ['#F4E3CC', '#D9925B', '#B5532E', '#6B2A16', '#2A120A']) {
        expect(vars['--brand-decor-gradient']).toContain(hex);
      }
    }

    // Preview preset Coral & Sky preserves the exact uploaded palette swatches
    const coralSky = getPresetById('coral-sky')!;
    expect(coralSky.swatches).toEqual(['#F6FFEA', '#FFDE97', '#FA855A', '#CA3537', '#61C4DB']);
    const coralSkyFullStops = ['#CA3537', '#FA855A', '#FFDE97', '#F6FFEA', '#61C4DB'];
    expect(coralSky.gradient?.stops).toEqual(coralSkyFullStops);

    const coralSkyConfig = {
      ...DEFAULT_PONTUAL_BRANDING,
      presetId: 'coral-sky',
      palette: { ...coralSky.palette },
    };
    const coralSkyLightVars = buildBrandingCssVariables(coralSkyConfig, 'light');
    const coralSkyDarkVars = buildBrandingCssVariables(coralSkyConfig, 'dark');

    for (const vars of [coralSkyLightVars, coralSkyDarkVars]) {
      expect(vars['--brand-gradient-on']).toBe('#111827');
      for (const hex of coralSkyFullStops) {
        expect(vars['--brand-gradient']).toContain(hex);
        expect(vars['--brand-gradient-135']).toContain(hex);
        expect(vars['--brand-decor-gradient']).toContain(hex);
      }
    }
    for (const hex of coralSkyFullStops) {
      expect(coralSkyDarkVars['--brand-title-gradient']).toContain(hex);
    }
    for (const hex of ['#CA3537', '#DC5C34', '#B57C18', '#558F3E', '#1E7E96']) {
      expect(coralSkyLightVars['--brand-title-gradient']).toContain(hex);
    }
  });
});
