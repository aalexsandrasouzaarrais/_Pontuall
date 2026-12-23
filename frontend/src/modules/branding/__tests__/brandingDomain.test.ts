import { describe, it, expect } from 'vitest';
import {
  BRAND_FONT_OPTIONS,
  BRAND_THEME_PRESETS,
  DEFAULT_PONTUAL_BRANDING,
  DEFAULT_PONTUAL_PALETTE,
  MAX_BRAND_APP_NAME_LENGTH,
  buildBrandingCssVariables,
  calculateContrastRatio,
  canEditCompanyBranding,
  canEditManagerTeamBranding,
  canEditTeamBranding,
  evaluatePaletteContrast,
  getCustomBrandHeaderName,
  getManagedBrandingScope,
  getPresetById,
  hasCustomVisualTheme,
  isDefaultPontualBranding,
  isValidHexColor,
  normalizeBrandAppName,
  normalizeHexColor,
  pickReadableTextColor,
  resolveBrandIconForMode,
  resolveEffectiveBranding,
  sanitizeBrandImageUrl,
  sanitizeBrandingConfig,
  selectEffectiveManagerTeamBranding,
} from '@/modules/branding/domain/brandingDomain';
import {
  getBrandingStorageKey,
  getManagerTeamBrandingStorageKey,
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

  it('normalizes custom brand app names, derives header display names, and isolates name/icon-only changes from visual theme overrides', () => {
    expect(MAX_BRAND_APP_NAME_LENGTH).toBe(40);
    expect(normalizeBrandAppName('  Minha Empresa  ')).toBe('Minha Empresa');
    expect(normalizeBrandAppName('Acme\u0000\u001F\u007F Corp')).toBe('Acme Corp');
    expect(normalizeBrandAppName('A'.repeat(60))).toBe('A'.repeat(40));
    expect(normalizeBrandAppName('')).toBe('Pontual');
    expect(normalizeBrandAppName('   ')).toBe('Pontual');
    expect(normalizeBrandAppName(null)).toBe('Pontual');
    expect(normalizeBrandAppName(undefined)).toBe('Pontual');

    expect(getCustomBrandHeaderName('Pontual')).toBeNull();
    expect(getCustomBrandHeaderName('pontual')).toBeNull();
    expect(getCustomBrandHeaderName('  PONTUAL  ')).toBeNull();
    expect(getCustomBrandHeaderName('')).toBeNull();
    expect(getCustomBrandHeaderName(null)).toBeNull();
    expect(getCustomBrandHeaderName(undefined)).toBeNull();
    expect(getCustomBrandHeaderName('Minha Empresa')).toBe('Minha Empresa');
    expect(getCustomBrandHeaderName('Pontual RH')).toBe('Pontual RH');

    expect(hasCustomVisualTheme(null)).toBe(false);
    expect(hasCustomVisualTheme(DEFAULT_PONTUAL_BRANDING)).toBe(false);

    const nameOnlyConfig = sanitizeBrandingConfig({
      ...DEFAULT_PONTUAL_BRANDING,
      appName: 'Minha Empresa',
    });
    expect(hasCustomVisualTheme(nameOnlyConfig)).toBe(false);
    expect(isDefaultPontualBranding(nameOnlyConfig)).toBe(false);

    const faviconOnlyConfig = sanitizeBrandingConfig({
      ...DEFAULT_PONTUAL_BRANDING,
      faviconUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    expect(hasCustomVisualTheme(faviconOnlyConfig)).toBe(false);
    expect(isDefaultPontualBranding(faviconOnlyConfig)).toBe(false);

    expect(
      hasCustomVisualTheme({
        ...DEFAULT_PONTUAL_BRANDING,
        presetId: 'deep-ocean',
      })
    ).toBe(true);
    expect(
      hasCustomVisualTheme({
        ...DEFAULT_PONTUAL_BRANDING,
        fontFamily: 'Inter',
      })
    ).toBe(true);
    expect(
      hasCustomVisualTheme({
        ...DEFAULT_PONTUAL_BRANDING,
        palette: { ...DEFAULT_PONTUAL_PALETTE, primary: '#0077B6' },
      })
    ).toBe(true);
  });

  it('supports Option C 3-level management scopes, deterministic M:N manager tie-breaking, and 4-level precedence', () => {
    expect(canEditManagerTeamBranding({ isRh: true, roleType: 'gestor' })).toBe(false);
    expect(canEditManagerTeamBranding({ isMasterManager: true, roleType: 'gestor' })).toBe(false);
    expect(canEditManagerTeamBranding({ roleType: 'rh' })).toBe(false);
    expect(canEditManagerTeamBranding({ roleType: 'gestor', isMasterManager: false, isRh: false })).toBe(true);
    expect(canEditManagerTeamBranding({ roleType: 'colaborador' })).toBe(false);
    expect(canEditManagerTeamBranding(null)).toBe(false);

    expect(getManagedBrandingScope({ isRh: true })).toBe('company');
    expect(getManagedBrandingScope({ isMasterManager: true })).toBe('company');
    expect(getManagedBrandingScope({ roleType: 'gestor' })).toBe('manager_team');
    expect(getManagedBrandingScope({ roleType: 'colaborador' })).toBeNull();
    expect(getManagedBrandingScope(null)).toBeNull();

    expect(getManagerTeamBrandingStorageKey('mgr-1')).toBe('pontual_branding_manager_team_mgr-1');
    expect(getManagerTeamBrandingStorageKey('mgr-2')).toBe('pontual_branding_manager_team_mgr-2');
    expect(getManagerTeamBrandingStorageKey('mgr-1')).not.toBe(
      getManagerTeamBrandingStorageKey('mgr-2')
    );

    const mgrABranding = sanitizeBrandingConfig({
      ...DEFAULT_PONTUAL_BRANDING,
      managerId: 'mgr-a',
      appName: 'Equipe A',
      presetId: 'matcha-lime',
      updatedAt: '2026-01-10T10:00:00.000Z',
    });
    const mgrBBranding = sanitizeBrandingConfig({
      ...DEFAULT_PONTUAL_BRANDING,
      managerId: 'mgr-b',
      appName: 'Equipe B',
      presetId: 'deep-ocean',
      updatedAt: '2026-01-20T10:00:00.000Z',
    });
    const mgrCBrandingSameDate = sanitizeBrandingConfig({
      ...DEFAULT_PONTUAL_BRANDING,
      managerId: 'mgr-c',
      appName: 'Equipe C',
      presetId: 'ember-frost',
      updatedAt: '2026-01-20T10:00:00.000Z',
    });

    // Sem correspondência -> null
    expect(
      selectEffectiveManagerTeamBranding({
        managerLinks: [{ managerId: 'mgr-x', isPrimary: true }],
        managerBrandings: [mgrABranding],
      })
    ).toBeNull();

    // Único gestor com tema dentre vários vínculos
    expect(
      selectEffectiveManagerTeamBranding({
        managerLinks: [
          { managerId: 'mgr-sem-tema', isPrimary: true },
          { managerId: 'mgr-a', isPrimary: false },
        ],
        managerBrandings: [mgrABranding],
      })?.managerId
    ).toBe('mgr-a');

    // Vínculo principal (isPrimary) vence mesmo sendo mais antigo
    expect(
      selectEffectiveManagerTeamBranding({
        managerLinks: [
          { managerId: 'mgr-a', isPrimary: true, linkedAt: '2026-01-05T00:00:00.000Z' },
          { managerId: 'mgr-b', isPrimary: false, linkedAt: '2026-01-01T00:00:00.000Z' },
        ],
        managerBrandings: [mgrABranding, mgrBBranding],
      })?.managerId
    ).toBe('mgr-a');

    // Mesmo status isPrimary -> updatedAt mais recente vence
    expect(
      selectEffectiveManagerTeamBranding({
        managerLinks: [
          { managerId: 'mgr-a', isPrimary: false, linkedAt: '2026-01-01T00:00:00.000Z' },
          { managerId: 'mgr-b', isPrimary: false, linkedAt: '2026-01-02T00:00:00.000Z' },
        ],
        managerBrandings: [mgrABranding, mgrBBranding],
      })?.managerId
    ).toBe('mgr-b');

    // Mesmo isPrimary e updatedAt -> linkedAt mais antigo vence
    expect(
      selectEffectiveManagerTeamBranding({
        managerLinks: [
          { managerId: 'mgr-b', isPrimary: false, linkedAt: '2026-01-12T00:00:00.000Z' },
          { managerId: 'mgr-c', isPrimary: false, linkedAt: '2026-01-03T00:00:00.000Z' },
        ],
        managerBrandings: [mgrBBranding, mgrCBrandingSameDate],
      })?.managerId
    ).toBe('mgr-c');

    // Mesmo isPrimary, updatedAt e linkedAt -> ordem lexicográfica de managerId
    expect(
      selectEffectiveManagerTeamBranding({
        managerLinks: [
          { managerId: 'mgr-c', isPrimary: false, linkedAt: '2026-01-03T00:00:00.000Z' },
          { managerId: 'mgr-b', isPrimary: false, linkedAt: '2026-01-03T00:00:00.000Z' },
        ],
        managerBrandings: [mgrCBrandingSameDate, mgrBBranding],
      })?.managerId
    ).toBe('mgr-b');

    // Precedência em 4 níveis: Individual > Equipe do Gestor > Empresa (RH) > Padrão Pontual
    const companyCfg = sanitizeBrandingConfig({
      ...DEFAULT_PONTUAL_BRANDING,
      appName: 'Empresa RH',
      presetId: 'violet-dusk',
    });
    const individualCfg = sanitizeBrandingConfig({
      ...DEFAULT_PONTUAL_BRANDING,
      appName: 'Meu App',
      presetId: 'velvet-berry',
    });

    expect(
      resolveEffectiveBranding({ individual: null, managerTeam: null, company: null, userId: 'u1' })
        .source
    ).toBe('default');

    const fromCompany = resolveEffectiveBranding({
      individual: null,
      managerTeam: null,
      company: companyCfg,
      userId: 'u1',
    });
    expect(fromCompany.source).toBe('company');
    expect(fromCompany.config.appName).toBe('Empresa RH');

    const fromManagerTeam = resolveEffectiveBranding({
      individual: null,
      managerTeam: mgrABranding,
      company: companyCfg,
      userId: 'u1',
    });
    expect(fromManagerTeam.source).toBe('manager_team');
    expect(fromManagerTeam.config.appName).toBe('Equipe A');

    const fromIndividual = resolveEffectiveBranding({
      individual: individualCfg,
      managerTeam: mgrABranding,
      company: companyCfg,
      userId: 'u1',
    });
    expect(fromIndividual.source).toBe('individual');
    expect(fromIndividual.config.appName).toBe('Meu App');
  });

  it('builds full multi-color light calendar header gradients containing every swatch for all 11 presets and custom palettes', () => {
    for (const preset of BRAND_THEME_PRESETS) {
      expect(preset.calendarHeaderStops).toBeDefined();
      expect(preset.calendarHeaderStops!.length).toBeGreaterThanOrEqual(preset.swatches.length);

      for (const stop of preset.calendarHeaderStops!) {
        expect(isValidHexColor(stop)).toBe(true);
      }

      const upperStops = preset.calendarHeaderStops!.map((hex) => hex.toUpperCase());
      for (const swatch of preset.swatches) {
        expect(upperStops).toContain(swatch.toUpperCase());
      }

      const lightVars = buildBrandingCssVariables(
        {
          ...DEFAULT_PONTUAL_BRANDING,
          presetId: preset.id,
          palette: { ...preset.palette },
        },
        'light'
      );
      const headerGrad = lightVars['--brand-calendar-header-gradient'];
      expect(headerGrad).toContain('linear-gradient(90deg,');
      for (const swatch of preset.swatches) {
        expect(headerGrad.toUpperCase()).toContain(swatch.toUpperCase());
      }
    }

    const customLightVars = buildBrandingCssVariables(
      {
        ...DEFAULT_PONTUAL_BRANDING,
        presetId: null,
        palette: {
          primary: '#1E40AF',
          secondary: '#0F172A',
          accent: '#38BDF8',
          background: '#F0F9FF',
          surface: '#FFFFFF',
        },
      },
      'light'
    );
    const customGrad = customLightVars['--brand-calendar-header-gradient'];
    expect(customGrad).toContain('linear-gradient(90deg,');
    for (const hex of ['#1E40AF', '#0F172A', '#38BDF8', '#F0F9FF']) {
      expect(customGrad.toUpperCase()).toContain(hex);
    }
  });

  it('resolves mode-specific light/dark icons with legacy favicon fallback and achieves preset-level CSS parity with readable secondary colors in Minha Marca', () => {
    const lightUrl = 'data:image/png;base64,LIGHTICON=';
    const darkUrl = 'data:image/png;base64,DARKICON=';
    const legacyFavicon = 'data:image/png;base64,LEGACYICON=';

    // Ícones distintos por modo
    expect(resolveBrandIconForMode({ logoLightUrl: lightUrl, logoDarkUrl: darkUrl }, 'light')).toBe(
      lightUrl
    );
    expect(resolveBrandIconForMode({ logoLightUrl: lightUrl, logoDarkUrl: darkUrl }, 'dark')).toBe(
      darkUrl
    );

    // Fallback quando apenas um modo foi enviado
    expect(resolveBrandIconForMode({ logoLightUrl: lightUrl, logoDarkUrl: null }, 'dark')).toBe(
      lightUrl
    );
    expect(resolveBrandIconForMode({ logoLightUrl: null, logoDarkUrl: darkUrl }, 'light')).toBe(
      darkUrl
    );

    // Compatibilidade com ícone legado salvo apenas em faviconUrl
    expect(
      resolveBrandIconForMode(
        { logoLightUrl: null, logoDarkUrl: null, faviconUrl: legacyFavicon },
        'light'
      )
    ).toBe(legacyFavicon);
    expect(
      resolveBrandIconForMode(
        { logoLightUrl: null, logoDarkUrl: null, faviconUrl: legacyFavicon },
        'dark'
      )
    ).toBe(legacyFavicon);
    expect(resolveBrandIconForMode({ logoLightUrl: null, logoDarkUrl: null, faviconUrl: null }, 'light')).toBeNull();
    expect(resolveBrandIconForMode(null, 'dark')).toBeNull();

    // Alterar apenas ícones claro/escuro não ativa data-brand-custom, mas sai do estado padrão Pontual
    const iconOnlyConfig = sanitizeBrandingConfig({
      ...DEFAULT_PONTUAL_BRANDING,
      logoLightUrl: lightUrl,
      logoDarkUrl: darkUrl,
    });
    expect(hasCustomVisualTheme(iconOnlyConfig)).toBe(false);
    expect(isDefaultPontualBranding(iconOnlyConfig)).toBe(false);

    // Paridade visual e contraste de "Minha Marca" (presetId: null) com cores extremas
    const customConfig = sanitizeBrandingConfig({
      ...DEFAULT_PONTUAL_BRANDING,
      presetId: null,
      palette: {
        primary: '#0077B6',
        secondary: '#03045E',
        accent: '#CAF0F8',
        background: '#F4FAFC',
        darkBackground: '#0C121B',
        surface: '#FFFFFF',
      },
    });
    const customLight = buildBrandingCssVariables(customConfig, 'light');
    const customDark = buildBrandingCssVariables(customConfig, 'dark');

    expect(customLight['--brand-grad-start']).toBe('#03045E');
    expect(customDark['--brand-grad-start']).toBe('#03045E');
    expect(customLight['--pontual-vinho-escuro']).toBe('#03045E');
    expect(customDark['--pontual-vinho-escuro']).toBe('#03045E');
    for (const hex of ['#03045E', '#0077B6', '#CAF0F8']) {
      expect(customLight['--brand-gradient']).toContain(hex);
      expect(customLight['--brand-decor-gradient']).toContain(hex);
      expect(customDark['--brand-gradient']).toContain(hex);
      expect(customDark['--brand-decor-gradient']).toContain(hex);
    }
    expect(customDark['--brand-title-gradient']).not.toBe(customLight['--brand-title-gradient']);

    // Garante contraste legível >= 4.5 contra a superfície de cada modo
    expect(
      calculateContrastRatio(customDark['--brand-secondary-readable'], customDark['--brand-surface'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      calculateContrastRatio(customDark['--brand-highlight'], customDark['--brand-surface'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      calculateContrastRatio(customDark['--brand-accent-text'], customDark['--brand-surface'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      calculateContrastRatio(customLight['--brand-secondary-readable'], customLight['--brand-surface'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      calculateContrastRatio(customLight['--brand-highlight'], customLight['--brand-surface'])
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      calculateContrastRatio(customLight['--brand-accent-text'], customLight['--brand-surface'])
    ).toBeGreaterThanOrEqual(4.5);

    // Superfície e fundo espelhados em --brand-preset-bg/surface e respeito a surface escura customizada
    expect(customLight['--brand-preset-bg']).toBe('#F4FAFC');
    expect(customLight['--brand-preset-surface']).toBe('#FFFFFF');
    expect(customDark['--brand-preset-bg']).toBe('#0C121B');
    expect(customDark['--brand-surface']).not.toBe('#FFFFFF');
    expect(customDark['--brand-preset-surface']).toBe(customDark['--brand-surface']);

    const customDarkSurfaceConfig = sanitizeBrandingConfig({
      ...DEFAULT_PONTUAL_BRANDING,
      presetId: null,
      palette: {
        primary: '#0077B6',
        secondary: '#38BDF8',
        accent: '#F59E0B',
        background: '#F4FAFC',
        darkBackground: '#0C121B',
        surface: '#16202E',
      },
    });
    const customDarkSurfaceVars = buildBrandingCssVariables(customDarkSurfaceConfig, 'dark');
    expect(customDarkSurfaceVars['--brand-surface']).toBe('#16202E');
    expect(customDarkSurfaceVars['--brand-preset-surface']).toBe('#16202E');
  });

  it('emits per-note color, veil, and readable ink tokens for all 11 presets and custom Minha Marca themes', () => {
    const noteKeys = (index: 1 | 2 | 3) => [
      `--brand-note-${index}-bg`,
      `--brand-note-${index}-text`,
      `--brand-note-${index}-muted`,
      `--brand-note-${index}-border`,
      `--brand-note-${index}-control`,
      `--brand-note-${index}-control-hover`,
      `--brand-note-${index}-veil`,
      `--brand-note-${index}-shadow`,
    ];

    for (const preset of BRAND_THEME_PRESETS) {
      const cfg = {
        ...DEFAULT_PONTUAL_BRANDING,
        presetId: preset.id,
        palette: { ...preset.palette },
      };
      for (const mode of ['light', 'dark'] as const) {
        const vars = buildBrandingCssVariables(cfg, mode);
        const expectedColors: Array<[1 | 2 | 3, string]> = [
          [1, preset.palette.primary],
          [2, preset.palette.secondary],
          [3, preset.palette.accent],
        ];
        for (const [index, hex] of expectedColors) {
          for (const key of noteKeys(index)) {
            expect(vars[key]).toBeTruthy();
          }
          expect(vars[`--brand-note-${index}-bg`]).toBe(hex);
          expect(vars[`--brand-note-${index}-text`]).toBe(pickReadableTextColor(hex));
          expect(vars[`--brand-note-${index}-veil`]).toMatch(
            /^linear-gradient\(135deg, rgba\(\d+, \d+, \d+, 0\.\d+\), rgba\(\d+, \d+, \d+, 0\.\d+\)\)$/
          );
        }
      }
    }

    const velvetLight = buildBrandingCssVariables(
      {
        ...DEFAULT_PONTUAL_BRANDING,
        presetId: 'velvet-berry',
        palette: { ...getPresetById('velvet-berry')!.palette },
      },
      'light'
    );
    expect(velvetLight['--brand-note-1-text']).toBe('#FFFFFF');
    expect(velvetLight['--brand-note-3-text']).toBe('#111827');

    const customVars = buildBrandingCssVariables(
      sanitizeBrandingConfig({
        ...DEFAULT_PONTUAL_BRANDING,
        presetId: null,
        palette: {
          primary: '#0077B6',
          secondary: '#03045E',
          accent: '#90E0EF',
          background: '#F4FAFC',
          darkBackground: '#0C121B',
          surface: '#FFFFFF',
        },
      }),
      'dark'
    );
    expect(customVars['--brand-note-1-bg']).toBe('#0077B6');
    expect(customVars['--brand-note-2-bg']).toBe('#03045E');
    expect(customVars['--brand-note-2-text']).toBe('#FFFFFF');
    expect(customVars['--brand-note-3-bg']).toBe('#90E0EF');
    expect(customVars['--brand-note-3-text']).toBe('#111827');
  });
});
