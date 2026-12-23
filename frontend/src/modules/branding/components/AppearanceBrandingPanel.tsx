import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Sun,
  Moon,
  RotateCcw,
  Check,
  Palette,
  Sparkles,
  Upload,
  Trash2,
  Save,
  Type,
  Image as ImageIcon,
  Loader2,
  Lock,
  Users,
  Building2,
} from 'lucide-react';
import { Employee } from '@/types';
import { useTheme } from '@/shared/context/ThemeContext';
import {
  BrandFontId,
  BrandingSource,
  BrandPalette,
  CompanyBrandingConfig,
} from '@/modules/branding/types/branding';
import {
  BRAND_FONT_OPTIONS,
  BRAND_THEME_PRESETS,
  DEFAULT_PONTUAL_BRANDING,
  DEFAULT_PONTUAL_PALETTE,
  MAX_BRAND_APP_NAME_LENGTH,
  buildBrandingCssVariables,
  canEditCompanyBranding,
  canEditManagerTeamBranding,
  canEditTeamBranding,
  getCustomBrandHeaderName,
  getFontOption,
  hasCustomVisualTheme,
  isDefaultPontualBranding,
  isValidHexColor,
  normalizeBrandAppName,
  normalizeHexColor,
  pickReadableTextColor,
  resolveBrandIconForMode,
  sanitizeBrandingConfig,
} from '@/modules/branding/domain/brandingDomain';
import {
  processBrandImageUpload,
  saveCompanyBrandingSupabase,
  saveManagerTeamBrandingSupabase,
  saveTeamBrandingSupabase,
} from '@/modules/branding/services/brandingService';

interface AppearanceBrandingPanelProps {
  currentUser: Employee;
  initialConfig: CompanyBrandingConfig;
  brandingSource?: BrandingSource;
  managerTeamBranding?: CompanyBrandingConfig | null;
  managedTeamMemberCount?: number;
  teamBranding?: CompanyBrandingConfig | null;
  teamMemberCount?: number;
  onPreviewConfig: (config: CompanyBrandingConfig) => void;
  onSavedConfig: (config: CompanyBrandingConfig, warning?: string) => void;
  onSavedManagerTeamConfig?: (
    config: CompanyBrandingConfig,
    options: { overwriteOverrides: boolean; overridesCleared?: number; warning?: string }
  ) => void;
  onSavedTeamConfig?: (
    config: CompanyBrandingConfig,
    options: { overwriteOverrides: boolean; overridesCleared?: number; warning?: string }
  ) => void;
  onUseManagerTeamConfig?: () => Promise<void>;
  onUseTeamConfig?: () => Promise<void>;
  onResetManagerTeamConfig?: () => Promise<void>;
  onResetTeamConfig?: () => Promise<void>;
  onResetConfig: () => Promise<void>;
}

type EditablePaletteKey =
  | 'primary'
  | 'secondary'
  | 'accent'
  | 'background'
  | 'darkBackground'
  | 'surface';

const PALETTE_FIELDS: Array<{
  key: EditablePaletteKey;
  label: string;
  hint: string;
}> = [
  { key: 'primary', label: 'Cor Primária', hint: 'Botões principais e destaques' },
  { key: 'secondary', label: 'Cor Secundária', hint: 'Degradês, títulos, faltas e elementos de apoio' },
  { key: 'accent', label: 'Cor de Destaque (Accent)', hint: 'Notificações, badges e degradê' },
  { key: 'background', label: 'Fundo (Modo Claro)', hint: 'Background no modo claro' },
  { key: 'darkBackground', label: 'Fundo (Modo Escuro)', hint: 'Background no modo escuro' },
  { key: 'surface', label: 'Superfície / Cards', hint: 'Cartões no modo claro (ou cor escura no escuro)' },
];

function normalizeDraftIcons(cfg: CompanyBrandingConfig): CompanyBrandingConfig {
  if (!cfg.logoLightUrl && !cfg.logoDarkUrl && cfg.faviconUrl) {
    return {
      ...cfg,
      logoLightUrl: cfg.faviconUrl,
      logoDarkUrl: cfg.faviconUrl,
    };
  }
  return cfg;
}

function extractHexMap(palette: BrandPalette): Record<EditablePaletteKey, string> {
  return {
    primary: palette.primary || DEFAULT_PONTUAL_PALETTE.primary,
    secondary: palette.secondary || DEFAULT_PONTUAL_PALETTE.secondary,
    accent: palette.accent || DEFAULT_PONTUAL_PALETTE.accent,
    background: palette.background || DEFAULT_PONTUAL_PALETTE.background,
    darkBackground: palette.darkBackground || DEFAULT_PONTUAL_PALETTE.darkBackground || '#0B0B0E',
    surface: palette.surface || DEFAULT_PONTUAL_PALETTE.surface,
  };
}

export const AppearanceBrandingPanel: React.FC<AppearanceBrandingPanelProps> = ({
  currentUser,
  initialConfig,
  brandingSource = 'default',
  managerTeamBranding = null,
  managedTeamMemberCount = 0,
  teamBranding = null,
  teamMemberCount = 0,
  onPreviewConfig,
  onSavedConfig,
  onSavedManagerTeamConfig,
  onSavedTeamConfig,
  onUseManagerTeamConfig,
  onUseTeamConfig,
  onResetManagerTeamConfig,
  onResetTeamConfig,
  onResetConfig,
}) => {
  const { theme, setTheme } = useTheme();
  const isDark = theme === 'dark';
  const canEditBrand = canEditCompanyBranding(currentUser);
  const canManageCompanyBrand = canEditTeamBranding(currentUser);
  const canManageSectorTeamBrand = canEditManagerTeamBranding(currentUser);

  const [subTab, setSubTab] = useState<'presets' | 'custom'>('presets');
  const [draft, setDraft] = useState<CompanyBrandingConfig>(() =>
    normalizeDraftIcons(sanitizeBrandingConfig(initialConfig, currentUser.id))
  );
  const [appNameInput, setAppNameInput] = useState<string>(
    () => sanitizeBrandingConfig(initialConfig, currentUser.id).appName
  );
  const [hexInputs, setHexInputs] = useState<Record<EditablePaletteKey, string>>(() =>
    extractHexMap(sanitizeBrandingConfig(initialConfig, currentUser.id).palette)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingTeam, setIsSavingTeam] = useState(false);
  const [isSavingManagerTeam, setIsSavingManagerTeam] = useState(false);
  const [isApplyingTeamFallback, setIsApplyingTeamFallback] = useState(false);
  const [isResettingTeam, setIsResettingTeam] = useState(false);
  const [isResettingManagerTeam, setIsResettingManagerTeam] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showTeamApplyConfirm, setShowTeamApplyConfirm] = useState(false);
  const [showTeamResetConfirm, setShowTeamResetConfirm] = useState(false);
  const [showManagerTeamApplyConfirm, setShowManagerTeamApplyConfirm] = useState(false);
  const [showManagerTeamResetConfirm, setShowManagerTeamResetConfirm] = useState(false);
  const [overwriteTeamOverrides, setOverwriteTeamOverrides] = useState(false);
  const [overwriteManagerTeamOverrides, setOverwriteManagerTeamOverrides] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isUploadingLightIcon, setIsUploadingLightIcon] = useState(false);
  const [isUploadingDarkIcon, setIsUploadingDarkIcon] = useState(false);

  const lightIconRef = useRef<HTMLInputElement>(null);
  const darkIconRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const clean = normalizeDraftIcons(sanitizeBrandingConfig(initialConfig, currentUser.id));
    setDraft(clean);
    setAppNameInput(clean.appName);
    setHexInputs(extractHexMap(clean.palette));
  }, [initialConfig, currentUser.id]);

  const activePrimary = draft.palette.primary || DEFAULT_PONTUAL_PALETTE.primary;
  const activeOnPrimary = pickReadableTextColor(activePrimary);
  const activeFont = getFontOption(draft.fontFamily);
  const previewBrandName = normalizeBrandAppName(draft.appName);
  const previewHeaderCustomName = getCustomBrandHeaderName(draft.appName);
  const previewMode = isDark ? 'dark' : 'light';
  const previewVars = useMemo(() => buildBrandingCssVariables(draft, previewMode), [draft, previewMode]);
  const previewActiveIcon = resolveBrandIconForMode(draft, previewMode);
  const isAlreadyDefault = useMemo(() => isDefaultPontualBranding(draft), [draft]);

  const customCompanyTheme = useMemo(() => {
    if (!teamBranding || teamBranding.presetId) return null;
    const clean = normalizeDraftIcons(sanitizeBrandingConfig(teamBranding, currentUser.id));
    const hasCustomName = clean.appName.trim().toLowerCase() !== 'pontual';
    const hasCustomIcon = Boolean(clean.logoLightUrl || clean.logoDarkUrl || clean.faviconUrl);
    if (!hasCustomVisualTheme(clean) && !hasCustomName && !hasCustomIcon) return null;
    return clean;
  }, [teamBranding, currentUser.id]);

  const customCompanySwatches = useMemo(() => {
    if (!customCompanyTheme) return [];
    const raw = [
      customCompanyTheme.palette.primary,
      customCompanyTheme.palette.secondary,
      customCompanyTheme.palette.accent,
      customCompanyTheme.palette.background,
      customCompanyTheme.palette.darkBackground || '#0B0B0E',
    ];
    return Array.from(new Set(raw.map((hex) => hex.toUpperCase()))).slice(0, 5);
  }, [customCompanyTheme]);

  const isCustomCompanyThemeSelected = useMemo(() => {
    if (!customCompanyTheme || draft.presetId) return false;
    return (
      draft.appName === customCompanyTheme.appName &&
      draft.fontFamily === customCompanyTheme.fontFamily &&
      draft.logoLightUrl === customCompanyTheme.logoLightUrl &&
      draft.logoDarkUrl === customCompanyTheme.logoDarkUrl &&
      draft.palette.primary.toUpperCase() === customCompanyTheme.palette.primary.toUpperCase() &&
      draft.palette.secondary.toUpperCase() === customCompanyTheme.palette.secondary.toUpperCase() &&
      draft.palette.accent.toUpperCase() === customCompanyTheme.palette.accent.toUpperCase() &&
      draft.palette.background.toUpperCase() === customCompanyTheme.palette.background.toUpperCase() &&
      (draft.palette.darkBackground || '#0B0B0E').toUpperCase() ===
        (customCompanyTheme.palette.darkBackground || '#0B0B0E').toUpperCase() &&
      draft.palette.surface.toUpperCase() === customCompanyTheme.palette.surface.toUpperCase()
    );
  }, [customCompanyTheme, draft]);

  const handleSelectCompanyTheme = () => {
    if (!customCompanyTheme) return;
    setAppNameInput(customCompanyTheme.appName);
    setHexInputs(extractHexMap(customCompanyTheme.palette));
    updateDraft(customCompanyTheme);
  };

  const updateDraft = (next: CompanyBrandingConfig) => {
    setDraft(next);
    setSaveError(null);
    onPreviewConfig(next);
  };

  const handleAppNameChange = (raw: string) => {
    const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').slice(0, MAX_BRAND_APP_NAME_LENGTH);
    setAppNameInput(cleaned);
    updateDraft({
      ...draft,
      appName: normalizeBrandAppName(cleaned),
    });
  };

  const handleAppNameBlur = () => {
    const normalized = normalizeBrandAppName(appNameInput);
    setAppNameInput(normalized);
    if (draft.appName !== normalized) {
      updateDraft({
        ...draft,
        appName: normalized,
      });
    }
  };

  const handleResetAppName = () => {
    setAppNameInput('Pontual');
    updateDraft({
      ...draft,
      appName: 'Pontual',
    });
  };

  const handleSelectPreset = (presetId: string) => {
    const preset = BRAND_THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const nextPalette: BrandPalette = {
      ...preset.palette,
      darkBackground: preset.darkBackground || '#0B0B0E',
    };
    const next: CompanyBrandingConfig = {
      ...draft,
      presetId: preset.id,
      palette: nextPalette,
    };
    setHexInputs(extractHexMap(nextPalette));
    updateDraft(next);
  };

  const handleColorPickerChange = (key: EditablePaletteKey, value: string) => {
    const fallback = draft.palette[key] || DEFAULT_PONTUAL_PALETTE[key] || '#0B0B0E';
    const normalized = normalizeHexColor(value, fallback);
    setHexInputs((prev) => ({ ...prev, [key]: normalized }));
    updateDraft({
      ...draft,
      presetId: null,
      palette: {
        ...draft.palette,
        [key]: normalized,
      },
    });
  };

  const handleHexTextChange = (key: EditablePaletteKey, raw: string) => {
    const cleaned = raw.toUpperCase().slice(0, 7);
    setHexInputs((prev) => ({ ...prev, [key]: cleaned }));
    const withHash = cleaned.startsWith('#') ? cleaned : `#${cleaned}`;
    if (isValidHexColor(withHash)) {
      updateDraft({
        ...draft,
        presetId: null,
        palette: {
          ...draft.palette,
          [key]: withHash,
        },
      });
    }
  };

  const handleHexBlur = (key: EditablePaletteKey) => {
    const current = draft.palette[key] || DEFAULT_PONTUAL_PALETTE[key] || '#0B0B0E';
    setHexInputs((prev) => ({ ...prev, [key]: current }));
  };

  const handleIconUpload = async (
    mode: 'light' | 'dark',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const setUploading = mode === 'light' ? setIsUploadingLightIcon : setIsUploadingDarkIcon;
    setUploadError(null);
    setUploading(true);
    try {
      const processed = await processBrandImageUpload(file, {
        maxDimension: 192,
        square: true,
      });
      if (!processed.ok || !('dataUrl' in processed)) {
        const msg = 'error' in processed ? processed.error : undefined;
        setUploadError(msg || 'Não foi possível processar o ícone enviado.');
        return;
      }
      const nextLight = mode === 'light' ? processed.dataUrl : draft.logoLightUrl;
      const nextDark = mode === 'dark' ? processed.dataUrl : draft.logoDarkUrl;
      updateDraft({
        ...draft,
        logoLightUrl: nextLight,
        logoDarkUrl: nextDark,
        faviconUrl: nextLight || nextDark || null,
      });
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveIcon = (mode: 'light' | 'dark') => {
    setUploadError(null);
    const nextLight = mode === 'light' ? null : draft.logoLightUrl;
    const nextDark = mode === 'dark' ? null : draft.logoDarkUrl;
    updateDraft({
      ...draft,
      logoLightUrl: nextLight,
      logoDarkUrl: nextDark,
      faviconUrl: nextLight || nextDark || null,
    });
  };

  const handleSaveBranding = async () => {
    if (!canEditBrand) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const result = await saveCompanyBrandingSupabase({
        companyId: currentUser.id || null,
        config: {
          ...draft,
          appName: normalizeBrandAppName(appNameInput),
          logoLightUrl: draft.logoLightUrl,
          logoDarkUrl: draft.logoDarkUrl,
          faviconUrl: draft.logoLightUrl || draft.logoDarkUrl || null,
        },
        updatedById: currentUser.id,
      });
      if (!result.ok) {
        setSaveError(result.warning || 'Erro ao salvar personalização.');
        return;
      }
      onSavedConfig(result.config, result.warning);
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    setIsResetting(true);
    setSaveError(null);
    setUploadError(null);
    try {
      await onResetConfig();
      const resetState = sanitizeBrandingConfig(DEFAULT_PONTUAL_BRANDING, currentUser.id);
      setDraft(resetState);
      setAppNameInput(resetState.appName);
      setHexInputs(extractHexMap(resetState.palette));
      setShowResetConfirm(false);
    } catch {
      setSaveError('Não foi possível restaurar o tema padrão agora. Tente novamente.');
    } finally {
      setIsResetting(false);
    }
  };

  const handleConfirmApplyToTeam = async () => {
    if (!canManageCompanyBrand) return;
    setIsSavingTeam(true);
    setSaveError(null);
    try {
      const targetCompanyId = currentUser.companyId || null;
      const result = await saveTeamBrandingSupabase({
        companyId: targetCompanyId,
        updatedByUserId: currentUser.id,
        overwriteIndividualOverrides: overwriteTeamOverrides,
        config: {
          ...draft,
          appName: normalizeBrandAppName(appNameInput),
          logoLightUrl: draft.logoLightUrl,
          logoDarkUrl: draft.logoDarkUrl,
          faviconUrl: draft.logoLightUrl || draft.logoDarkUrl || null,
        },
      });
      if (!result.ok) {
        setSaveError(result.warning || 'Erro ao aplicar o tema para a empresa.');
        return;
      }
      onSavedTeamConfig?.(result.config, {
        overwriteOverrides: overwriteTeamOverrides,
        overridesCleared: result.overridesCleared,
        warning: result.warning,
      });
      setOverwriteTeamOverrides(false);
      setShowTeamApplyConfirm(false);
    } finally {
      setIsSavingTeam(false);
    }
  };

  const handleConfirmApplyToManagerTeam = async () => {
    if (!canManageSectorTeamBrand) return;
    setIsSavingManagerTeam(true);
    setSaveError(null);
    try {
      const result = await saveManagerTeamBrandingSupabase({
        managerId: currentUser.id || null,
        companyId: currentUser.companyId || null,
        overwriteIndividualOverrides: overwriteManagerTeamOverrides,
        config: {
          ...draft,
          appName: normalizeBrandAppName(appNameInput),
          logoLightUrl: draft.logoLightUrl,
          logoDarkUrl: draft.logoDarkUrl,
          faviconUrl: draft.logoLightUrl || draft.logoDarkUrl || null,
        },
      });
      if (!result.ok) {
        setSaveError(result.warning || 'Erro ao aplicar o tema para a sua equipe.');
        return;
      }
      onSavedManagerTeamConfig?.(result.config, {
        overwriteOverrides: overwriteManagerTeamOverrides,
        overridesCleared: result.overridesCleared,
        warning: result.warning,
      });
      setOverwriteManagerTeamOverrides(false);
      setShowManagerTeamApplyConfirm(false);
    } finally {
      setIsSavingManagerTeam(false);
    }
  };

  const handleUseManagerTeamBranding = async () => {
    if (!onUseManagerTeamConfig) return;
    setIsApplyingTeamFallback(true);
    setSaveError(null);
    try {
      await onUseManagerTeamConfig();
    } catch {
      setSaveError('Não foi possível voltar ao tema da equipe agora.');
    } finally {
      setIsApplyingTeamFallback(false);
    }
  };

  const handleUseTeamBranding = async () => {
    if (!onUseTeamConfig) return;
    setIsApplyingTeamFallback(true);
    setSaveError(null);
    try {
      await onUseTeamConfig();
    } catch {
      setSaveError('Não foi possível voltar ao tema da empresa agora.');
    } finally {
      setIsApplyingTeamFallback(false);
    }
  };

  const handleConfirmResetManagerTeam = async () => {
    if (!onResetManagerTeamConfig) return;
    setIsResettingManagerTeam(true);
    setSaveError(null);
    try {
      await onResetManagerTeamConfig();
      setShowManagerTeamResetConfirm(false);
    } catch {
      setSaveError('Não foi possível remover o tema da sua equipe agora.');
    } finally {
      setIsResettingManagerTeam(false);
    }
  };

  const handleConfirmResetTeam = async () => {
    if (!onResetTeamConfig) return;
    setIsResettingTeam(true);
    setSaveError(null);
    try {
      await onResetTeamConfig();
      setShowTeamResetConfirm(false);
    } catch {
      setSaveError('Não foi possível remover o tema da empresa agora.');
    } finally {
      setIsResettingTeam(false);
    }
  };

  const sourceBadgeLabel =
    brandingSource === 'individual'
      ? 'Tema individual'
      : brandingSource === 'manager_team'
        ? 'Tema da equipe'
        : brandingSource === 'company'
          ? 'Tema da empresa'
          : 'Padrão Pontual';

  const previewBg = isDark
    ? draft.palette.darkBackground || '#0B0B0E'
    : draft.palette.surface || '#FFFFFF';

  return (
    <div className="space-y-5">
      {/* Cabeçalho do Card Principal */}
      <div
        className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${
          isDark ? 'bg-[#15161b] border-white/10' : 'bg-white border-slate-200 shadow-xs'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Palette className="w-4 h-4" style={{ color: activePrimary }} />
            <span
              className={`text-[11px] font-black uppercase tracking-[0.14em] ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              APARÊNCIA E TEMA
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                brandingSource === 'company'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
                  : brandingSource === 'manager_team'
                    ? 'border-sky-500/30 bg-sky-500/10 text-sky-500'
                    : brandingSource === 'individual'
                      ? isDark
                        ? 'border-white/15 bg-white/10 text-slate-200'
                        : 'border-slate-300 bg-slate-100 text-slate-700'
                      : isDark
                        ? 'border-white/10 bg-white/5 text-slate-400'
                        : 'border-slate-200 bg-slate-50 text-slate-500'
              }`}
            >
              {brandingSource === 'company' && <Building2 className="w-2.5 h-2.5" />}
              {brandingSource === 'manager_team' && <Users className="w-2.5 h-2.5" />}
              <span>{sourceBadgeLabel}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {brandingSource === 'individual' && managerTeamBranding && onUseManagerTeamConfig ? (
              <button
                type="button"
                onClick={handleUseManagerTeamBranding}
                disabled={isApplyingTeamFallback}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer disabled:opacity-40 ${
                  isDark
                    ? 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {isApplyingTeamFallback ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Users className="w-3.5 h-3.5" />
                )}
                <span>Usar tema da equipe</span>
              </button>
            ) : brandingSource === 'individual' && teamBranding && onUseTeamConfig ? (
              <button
                type="button"
                onClick={handleUseTeamBranding}
                disabled={isApplyingTeamFallback}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer disabled:opacity-40 ${
                  isDark
                    ? 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {isApplyingTeamFallback ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Building2 className="w-3.5 h-3.5" />
                )}
                <span>Usar tema da empresa</span>
              </button>
            ) : null}

            {canEditBrand && (
              <button
                type="button"
                onClick={() => setShowResetConfirm(true)}
                disabled={isResetting || (isAlreadyDefault && brandingSource === 'default')}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isDark
                    ? 'text-slate-300 hover:text-white hover:bg-white/10'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restaurar padrão Pontual</span>
              </button>
            )}
          </div>
        </div>

        {/* Seletor de Modo Claro / Escuro (Segmented Control Pill) */}
        <div
          className={`grid grid-cols-2 gap-2 p-1.5 rounded-full border ${
            isDark ? 'bg-black/30 border-white/10' : 'bg-white border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={() => setTheme('light')}
            aria-pressed={theme === 'light'}
            className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-full text-xs font-bold transition-all cursor-pointer"
            style={
              theme === 'light'
                ? { backgroundColor: activePrimary, color: activeOnPrimary }
                : undefined
            }
          >
            <Sun className="w-4 h-4" />
            <span className={theme === 'light' ? '' : isDark ? 'text-slate-300' : 'text-slate-600'}>
              Modo Claro
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTheme('dark')}
            aria-pressed={theme === 'dark'}
            className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-full text-xs font-bold transition-all cursor-pointer"
            style={
              theme === 'dark'
                ? { backgroundColor: activePrimary, color: activeOnPrimary }
                : undefined
            }
          >
            <Moon className="w-4 h-4" />
            <span className={theme === 'dark' ? '' : isDark ? 'text-slate-300' : 'text-slate-600'}>
              Modo Escuro
            </span>
          </button>
        </div>

        {!canEditBrand ? (
          <div
            className={`p-3.5 rounded-xl border flex items-start gap-3 ${
              isDark ? 'bg-white/[0.03] border-white/10' : 'bg-white border-slate-200'
            }`}
          >
            <Lock className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" />
            <div className="space-y-1">
              <p className={`text-xs font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>
                Personalização visual
              </p>
              <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Faça login para personalizar o nome, as cores e o ícone do seu perfil.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Sub-abas: Temas Prontos | Minha Marca */}
            <div
              className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border ${
                isDark ? 'bg-black/25 border-white/10' : 'bg-slate-200/60 border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => setSubTab('presets')}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  subTab === 'presets'
                    ? isDark
                      ? 'bg-white/12 text-white shadow-sm'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDark
                    ? 'text-slate-400 hover:text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Temas Prontos</span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('custom')}
                className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  subTab === 'custom'
                    ? isDark
                      ? 'bg-white/12 text-white shadow-sm'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDark
                    ? 'text-slate-400 hover:text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                <span>Minha Marca</span>
              </button>
            </div>

            {/* ABA 1: GRADE DE 10 TEMAS PRÉ-PRONTOS */}
            {subTab === 'presets' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {BRAND_THEME_PRESETS.map((preset) => {
                    const isSelected = draft.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectPreset(preset.id)}
                        className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer relative group ${
                          isSelected
                            ? 'shadow-sm'
                            : isDark
                            ? 'bg-white/[0.03] border-white/10 hover:border-white/25'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                        style={
                          isSelected
                            ? {
                                borderColor: preset.palette.primary,
                                backgroundColor: isDark
                                  ? `${preset.palette.primary}22`
                                  : `${preset.palette.primary}14`,
                              }
                            : undefined
                        }
                      >
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                          <div className="flex items-center gap-1.5">
                            {preset.swatches.map((hex, idx) => (
                              <span
                                key={`${preset.id}-${idx}`}
                                className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20 shadow-xs"
                                style={{ backgroundColor: hex }}
                                title={hex}
                              />
                            ))}
                          </div>

                          {isSelected && (
                            <span
                              className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 shadow-xs"
                              style={{
                                backgroundColor: preset.palette.primary,
                                color: pickReadableTextColor(preset.palette.primary),
                              }}
                            >
                              <Check className="w-3 h-3 stroke-[3]" />
                            </span>
                          )}
                        </div>

                        <p
                          className={`text-sm font-bold leading-tight ${
                            isDark ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          {preset.name}
                        </p>
                        <p
                          className={`text-[11px] mt-0.5 ${
                            isDark ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          {preset.subtitle}
                        </p>
                      </button>
                    );
                  })}

                  {customCompanyTheme && (
                    <button
                      type="button"
                      onClick={handleSelectCompanyTheme}
                      className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer relative group ${
                        isCustomCompanyThemeSelected
                          ? 'shadow-sm'
                          : isDark
                          ? 'bg-white/[0.03] border-white/10 hover:border-white/25'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                      style={
                        isCustomCompanyThemeSelected
                          ? {
                              borderColor: customCompanyTheme.palette.primary,
                              backgroundColor: isDark
                                ? `${customCompanyTheme.palette.primary}22`
                                : `${customCompanyTheme.palette.primary}14`,
                            }
                          : undefined
                      }
                    >
                      <div className="flex items-center justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-1.5">
                          {customCompanySwatches.map((hex, idx) => (
                            <span
                              key={`company-rh-${idx}`}
                              className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20 shadow-xs"
                              style={{ backgroundColor: hex }}
                              title={hex}
                            />
                          ))}
                        </div>

                        {isCustomCompanyThemeSelected && (
                          <span
                            className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 shadow-xs"
                            style={{
                              backgroundColor: customCompanyTheme.palette.primary,
                              color: pickReadableTextColor(customCompanyTheme.palette.primary),
                            }}
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        )}
                      </div>

                      <p
                        className={`text-sm font-bold leading-tight truncate ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {customCompanyTheme.appName.trim().toLowerCase() !== 'pontual'
                          ? customCompanyTheme.appName
                          : 'Tema da Empresa'}
                      </p>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        Tema da empresa • RH
                      </p>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* ABA 2: MINHA MARCA (NOME + PALETA CUSTOM + ÍCONE + TIPOGRAFIA) */}
            {subTab === 'custom' && (
              <div className="space-y-5">
                {/* Nome da Marca */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="brand-app-name-input"
                      className={`text-xs font-black uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-700'}`}
                    >
                      Nome da Marca
                    </label>
                    <span className={`text-[11px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      {appNameInput.length}/{MAX_BRAND_APP_NAME_LENGTH}
                    </span>
                  </div>

                  <div
                    className={`p-3.5 rounded-xl border space-y-2 ${
                      isDark ? 'bg-black/20 border-white/10' : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        id="brand-app-name-input"
                        type="text"
                        value={appNameInput}
                        maxLength={MAX_BRAND_APP_NAME_LENGTH}
                        onChange={(e) => handleAppNameChange(e.target.value)}
                        onBlur={handleAppNameBlur}
                        placeholder="Pontual"
                        aria-label="Nome exibido da marca"
                        className={`flex-1 min-w-0 px-3 py-2 rounded-xl text-xs font-semibold border outline-none transition-colors ${
                          isDark
                            ? 'bg-[#151722] border-white/10 text-white placeholder:text-slate-500 focus:border-white/30'
                            : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-slate-400'
                        }`}
                      />
                      {appNameInput.trim().toLowerCase() !== 'pontual' && (
                        <button
                          type="button"
                          onClick={handleResetAppName}
                          title='Voltar para "Pontual"'
                          className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-[11px] font-bold border shrink-0 transition-all cursor-pointer ${
                            isDark
                              ? 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Padrão</span>
                        </button>
                      )}
                    </div>
                    <p className={`text-[10px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Substitui "Pontual" no menu lateral e aparece no topo ao lado da logo Pontual. Deixe vazio para manter "Pontual".
                    </p>
                  </div>
                </div>

                {/* Minha Paleta de Cores (2x3 simétrico, incluindo Fundo Claro e Fundo Escuro) */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className={`text-xs font-black uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                      Minha Paleta de Cores
                    </h4>
                    <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Aplicação instantânea
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {PALETTE_FIELDS.map(({ key, label, hint }) => (
                      <div
                        key={key}
                        className={`p-3 rounded-xl border flex items-center gap-3 ${
                          isDark ? 'bg-black/20 border-white/10' : 'bg-white border-slate-200'
                        }`}
                      >
                        <input
                          type="color"
                          aria-label={label}
                          value={draft.palette[key] || DEFAULT_PONTUAL_PALETTE[key] || '#0B0B0E'}
                          onChange={(e) => handleColorPickerChange(key, e.target.value)}
                          className="w-9 h-9 rounded-lg border-0 bg-transparent cursor-pointer shrink-0 p-0"
                        />
                        <div className="flex-1 min-w-0">
                          <label className={`text-xs font-bold block ${isDark ? 'text-white' : 'text-slate-800'}`}>
                            {label}
                          </label>
                          <span className={`text-[10px] block truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {hint}
                          </span>
                        </div>
                        <input
                          type="text"
                          value={hexInputs[key]}
                          onChange={(e) => handleHexTextChange(key, e.target.value)}
                          onBlur={() => handleHexBlur(key)}
                          aria-label={`Código HEX de ${label}`}
                          className={`w-20 px-2 py-1.5 rounded-lg text-[11px] font-mono uppercase border outline-none ${
                            isDark
                              ? 'bg-[#151722] border-white/10 text-white focus:border-white/30'
                              : 'bg-slate-50 border-slate-200 text-slate-800 focus:border-slate-400'
                          }`}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Ícones da Marca (Modo Claro e Modo Escuro) + Tipografia */}
                <div className="space-y-3">
                  <h4 className={`text-xs font-black uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                    Ícones da Marca & Tipografia
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Ícone — Modo Claro */}
                    <div
                      className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2.5 ${
                        isDark ? 'bg-black/20 border-white/10' : 'bg-white border-slate-200'
                      }`}
                    >
                      <p className={`text-xs font-bold flex items-center gap-1.5 ${isDark ? 'text-white' : 'text-slate-800'}`}>
                        <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span>Ícone — Modo Claro (1:1)</span>
                      </p>

                      <div className="flex items-center gap-3">
                        <div
                          data-preserve-white="true"
                          className="w-12 h-12 rounded-xl border border-dashed border-slate-300 bg-white flex items-center justify-center overflow-hidden p-1 shrink-0"
                        >
                          {draft.logoLightUrl ? (
                            <img
                              src={draft.logoLightUrl}
                              alt="Ícone da marca para modo claro"
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <ImageIcon className="w-5 h-5 text-slate-400 opacity-60" />
                          )}
                        </div>

                        <input
                          ref={lightIconRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => handleIconUpload('light', e)}
                          className="hidden"
                        />

                        <div className="flex items-center gap-1.5 flex-1">
                          <button
                            type="button"
                            disabled={isUploadingLightIcon}
                            onClick={() => lightIconRef.current?.click()}
                            className={`flex-1 py-2 px-3 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer disabled:opacity-50 ${
                              isDark
                                ? 'border-white/10 bg-white/5 hover:bg-white/10 text-white'
                                : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                            }`}
                          >
                            {isUploadingLightIcon ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            <span>{draft.logoLightUrl ? 'Trocar' : 'Enviar'}</span>
                          </button>

                          {draft.logoLightUrl && (
                            <button
                              type="button"
                              onClick={() => handleRemoveIcon('light')}
                              aria-label="Remover ícone do modo claro"
                              className="p-2 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Ícone — Modo Escuro */}
                    <div
                      className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2.5 ${
                        isDark ? 'bg-black/20 border-white/10' : 'bg-white border-slate-200'
                      }`}
                    >
                      <p className={`text-xs font-bold flex items-center gap-1.5 ${isDark ? 'text-white' : 'text-slate-800'}`}>
                        <Moon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        <span>Ícone — Modo Escuro (1:1)</span>
                      </p>

                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-xl border border-dashed border-white/15 bg-[#0F1117] flex items-center justify-center overflow-hidden p-1 shrink-0">
                          {draft.logoDarkUrl ? (
                            <img
                              src={draft.logoDarkUrl}
                              alt="Ícone da marca para modo escuro"
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <ImageIcon className="w-5 h-5 text-slate-400 opacity-60" />
                          )}
                        </div>

                        <input
                          ref={darkIconRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => handleIconUpload('dark', e)}
                          className="hidden"
                        />

                        <div className="flex items-center gap-1.5 flex-1">
                          <button
                            type="button"
                            disabled={isUploadingDarkIcon}
                            onClick={() => darkIconRef.current?.click()}
                            className={`flex-1 py-2 px-3 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer disabled:opacity-50 ${
                              isDark
                                ? 'border-white/10 bg-white/5 hover:bg-white/10 text-white'
                                : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                            }`}
                          >
                            {isUploadingDarkIcon ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            <span>{draft.logoDarkUrl ? 'Trocar' : 'Enviar'}</span>
                          </button>

                          {draft.logoDarkUrl && (
                            <button
                              type="button"
                              onClick={() => handleRemoveIcon('dark')}
                              aria-label="Remover ícone do modo escuro"
                              className="p-2 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <p className={`text-[10px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Usados no menu lateral e na aba do navegador conforme o modo claro ou escuro (PNG/JPG/WEBP até 2 MB). Se enviar apenas um, ele será usado nos dois modos.
                  </p>

                  {/* Tipografia */}
                  <div
                    className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2.5 ${
                      isDark ? 'bg-black/20 border-white/10' : 'bg-white border-slate-200'
                    }`}
                  >
                    <div>
                      <label className={`text-xs font-bold flex items-center gap-1.5 ${isDark ? 'text-white' : 'text-slate-800'}`}>
                        <Type className="w-3.5 h-3.5" />
                        <span>Tipografia</span>
                      </label>
                      <p className={`text-[10px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Fonte aplicada em toda a interface
                      </p>
                    </div>

                    <select
                      value={draft.fontFamily}
                      onChange={(e) =>
                        updateDraft({
                          ...draft,
                          fontFamily: e.target.value as BrandFontId,
                        })
                      }
                      className={`w-full px-3 py-2 rounded-xl text-xs font-semibold border outline-none cursor-pointer ${
                        isDark
                          ? 'bg-[#151722] border-white/10 text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-900'
                      }`}
                    >
                      {BRAND_FONT_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {uploadError && (
                    <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">
                      {uploadError}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Pré-visualização em Tempo Real (Live Preview) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className={`text-[11px] font-black uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Pré-visualização em Tempo Real
                </span>
                <span className={`text-[10px] font-mono ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                  {activeFont.label}
                </span>
              </div>

              <div
                className="p-4 rounded-2xl border transition-all space-y-3"
                style={{
                  backgroundColor: previewBg,
                  borderColor: `${activePrimary}45`,
                  fontFamily: activeFont.stack,
                }}
              >
                {/* Faixa de pré-visualização do cabeçalho superior */}
                <div
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                    isDark ? 'bg-black/25 border-white/10' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="text-xs font-black tracking-tight shrink-0"
                      style={{ color: isDark ? '#F8FAFC' : '#0F172A' }}
                    >
                      Pontual
                    </span>
                    {previewHeaderCustomName && (
                      <>
                        <span
                          aria-hidden="true"
                          className={`h-3.5 w-px shrink-0 ${isDark ? 'bg-white/20' : 'bg-slate-300'}`}
                        />
                        <span
                          className="text-xs font-extrabold tracking-tight truncate"
                          style={{ color: isDark ? '#F8FAFC' : '#0F172A' }}
                          title={previewHeaderCustomName}
                        >
                          {previewHeaderCustomName}
                        </span>
                      </>
                    )}
                  </div>
                  <span className={`text-[10px] shrink-0 ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                    Topo
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {previewActiveIcon ? (
                      <img
                        src={previewActiveIcon}
                        alt="Ícone da marca"
                        className="w-8 h-8 rounded-lg object-contain shrink-0"
                      />
                    ) : (
                      <span
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-black shrink-0"
                        style={{ backgroundColor: activePrimary, color: activeOnPrimary }}
                      >
                        {previewBrandName.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p
                        className="text-sm font-black truncate"
                        style={{ color: isDark ? '#F8FAFC' : pickReadableTextColor(previewBg) }}
                        title={previewBrandName}
                      >
                        {previewBrandName}
                      </p>
                      <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Gestão de Escalas & Ponto
                      </p>
                    </div>
                  </div>

                  <span
                    className="px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0"
                    style={{
                      backgroundColor: draft.palette.accent,
                      color: pickReadableTextColor(draft.palette.accent),
                    }}
                  >
                    Nova Escala
                  </span>
                </div>

                {/* Faixa de pré-visualização do degradê completo do tema (secundária + primária + accent) */}
                <div className="space-y-1">
                  <div
                    className="h-2.5 w-full rounded-full"
                    style={{
                      backgroundImage: previewVars['--brand-decor-gradient'],
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span
                    className="px-3.5 py-1.5 rounded-xl text-xs font-bold shadow-xs"
                    style={{
                      backgroundColor: activePrimary,
                      color: activeOnPrimary,
                    }}
                  >
                    Botão Principal
                  </span>
                  <span
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold border"
                    style={{
                      borderColor: previewVars['--brand-secondary'],
                      backgroundColor: `${draft.palette.secondary}22`,
                      color: previewVars['--brand-secondary-readable'],
                    }}
                  >
                    Ação Secundária
                  </span>
                </div>
              </div>
            </div>

            {saveError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">
                {saveError}
              </div>
            )}

            {/* Botões Salvar Personalização (Individual, Equipe do Gestor e Empresa para RH) */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                {canManageCompanyBrand && teamBranding && onResetTeamConfig ? (
                  <button
                    type="button"
                    onClick={() => setShowTeamResetConfirm(true)}
                    disabled={isResettingTeam}
                    className={`px-3 py-2 rounded-xl text-[11px] font-bold border inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 ${
                      isDark
                        ? 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Remover tema da empresa</span>
                  </button>
                ) : canManageSectorTeamBrand && managerTeamBranding && onResetManagerTeamConfig ? (
                  <button
                    type="button"
                    onClick={() => setShowManagerTeamResetConfirm(true)}
                    disabled={isResettingManagerTeam}
                    className={`px-3 py-2 rounded-xl text-[11px] font-bold border inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 ${
                      isDark
                        ? 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Remover tema da minha equipe</span>
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
                {canManageCompanyBrand ? (
                  <button
                    type="button"
                    onClick={() => {
                      setOverwriteTeamOverrides(false);
                      setShowTeamApplyConfirm(true);
                    }}
                    disabled={isSaving || isSavingTeam}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold border inline-flex items-center gap-2 transition-all hover:opacity-95 active:scale-95 disabled:opacity-50 cursor-pointer ${
                      isDark
                        ? 'border-white/15 bg-white/10 text-white hover:bg-white/15'
                        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <Building2 className="w-4 h-4" />
                    <span>Aplicar para toda a empresa</span>
                  </button>
                ) : canManageSectorTeamBrand ? (
                  <button
                    type="button"
                    onClick={() => {
                      setOverwriteManagerTeamOverrides(false);
                      setShowManagerTeamApplyConfirm(true);
                    }}
                    disabled={isSaving || isSavingManagerTeam}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold border inline-flex items-center gap-2 transition-all hover:opacity-95 active:scale-95 disabled:opacity-50 cursor-pointer ${
                      isDark
                        ? 'border-white/15 bg-white/10 text-white hover:bg-white/15'
                        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                    <span>Aplicar para minha equipe</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={handleSaveBranding}
                  disabled={isSaving || isSavingTeam || isSavingManagerTeam}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold shadow-md inline-flex items-center gap-2 transition-all hover:opacity-95 active:scale-95 disabled:opacity-50 cursor-pointer"
                  style={{
                    backgroundColor: activePrimary,
                    color: activeOnPrimary,
                  }}
                >
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>
                    {isSaving
                      ? 'Salvando...'
                      : canManageCompanyBrand || canManageSectorTeamBrand
                        ? 'Salvar só para mim'
                        : 'Salvar Personalização'}
                  </span>
                </button>
              </div>
            </div>

            {canManageCompanyBrand && (
              <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Ao aplicar para toda a empresa, o tema se torna o padrão corporativo. Gestores podem personalizar o tema da própria equipe e cada colaborador continua livre para personalizar o próprio perfil.
              </p>
            )}

            {canManageSectorTeamBrand && (
              <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Ao aplicar para minha equipe, o tema se torna o padrão apenas dos colaboradores vinculados a você (sem alterar outros setores). Cada colaborador continua livre para personalizar o próprio tema individualmente.
              </p>
            )}
          </>
        )}
      </div>

      {/* Modal de Confirmação para Aplicar Tema na Empresa Inteira (RH) */}
      {showTeamApplyConfirm && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${
              isDark ? 'bg-[#12141c] border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: `${activePrimary}22`, color: activePrimary }}
              >
                <Building2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-black">Aplicar tema para toda a empresa?</h4>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  Este tema será definido como padrão oficial da sua empresa
                  {teamMemberCount > 0 ? ` (${teamMemberCount} colaborador(es))` : ''} e aplicado ao seu perfil de RH.
                  Gestores podem definir o tema da própria equipe e qualquer pessoa continua livre para escolher o próprio tema individualmente depois.
                </p>
              </div>
            </div>

            <label
              className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer ${
                isDark ? 'border-white/10 bg-white/5 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <input
                type="checkbox"
                checked={overwriteTeamOverrides}
                onChange={(e) => setOverwriteTeamOverrides(e.target.checked)}
                className="mt-0.5 rounded w-4 h-4 cursor-pointer"
              />
              <span>
                Substituir também temas de equipes e temas individuais personalizados anteriormente
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isSavingTeam}
                onClick={() => setShowTeamApplyConfirm(false)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark
                    ? 'bg-white/10 hover:bg-white/15 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSavingTeam}
                onClick={handleConfirmApplyToTeam}
                className="px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: activePrimary, color: activeOnPrimary }}
              >
                {isSavingTeam ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Building2 className="w-3.5 h-3.5" />
                )}
                <span>{isSavingTeam ? 'Aplicando...' : 'Aplicar para a empresa'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação para Aplicar Tema na Equipe do Gestor */}
      {showManagerTeamApplyConfirm && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${
              isDark ? 'bg-[#12141c] border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: `${activePrimary}22`, color: activePrimary }}
              >
                <Users className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-black">Aplicar tema para a minha equipe?</h4>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  Este tema será definido como padrão apenas para os colaboradores vinculados a você
                  {managedTeamMemberCount > 0 ? ` (${managedTeamMemberCount} liderado(s))` : ''} e aplicado ao seu perfil de gestor, sem alterar outros setores nem o padrão da empresa.
                </p>
              </div>
            </div>

            <label
              className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer ${
                isDark ? 'border-white/10 bg-white/5 text-slate-200' : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <input
                type="checkbox"
                checked={overwriteManagerTeamOverrides}
                onChange={(e) => setOverwriteManagerTeamOverrides(e.target.checked)}
                className="mt-0.5 rounded w-4 h-4 cursor-pointer"
              />
              <span>
                Substituir também o tema individual dos colaboradores da minha equipe que já personalizaram
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isSavingManagerTeam}
                onClick={() => setShowManagerTeamApplyConfirm(false)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark
                    ? 'bg-white/10 hover:bg-white/15 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSavingManagerTeam}
                onClick={handleConfirmApplyToManagerTeam}
                className="px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: activePrimary, color: activeOnPrimary }}
              >
                {isSavingManagerTeam ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Users className="w-3.5 h-3.5" />
                )}
                <span>{isSavingManagerTeam ? 'Aplicando...' : 'Aplicar para minha equipe'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação para Remover Tema da Equipe do Gestor */}
      {showManagerTeamResetConfirm && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${
              isDark ? 'bg-[#12141c] border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-black">Remover tema da sua equipe?</h4>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  Quem estava herdando o tema da sua equipe voltará ao tema padrão da empresa (definido pelo RH) ou ao padrão original da Pontual. Os temas individuais salvos por cada colaborador serão preservados.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isResettingManagerTeam}
                onClick={() => setShowManagerTeamResetConfirm(false)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark
                    ? 'bg-white/10 hover:bg-white/15 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isResettingManagerTeam}
                onClick={handleConfirmResetManagerTeam}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#9F243C] hover:bg-[#821b2f] text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isResettingManagerTeam ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>Confirmar remoção</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação para Remover Tema da Empresa (RH) */}
      {showTeamResetConfirm && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${
              isDark ? 'bg-[#12141c] border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-black">Remover tema padrão da empresa?</h4>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  Quem estava herdando o tema da empresa voltará ao padrão original da Pontual. Os temas individuais salvos por cada colaborador serão preservados.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isResettingTeam}
                onClick={() => setShowTeamResetConfirm(false)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark
                    ? 'bg-white/10 hover:bg-white/15 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isResettingTeam}
                onClick={handleConfirmResetTeam}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#9F243C] hover:bg-[#821b2f] text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isResettingTeam ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>Confirmar remoção</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação para Restaurar Padrão Pontual */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${
              isDark ? 'bg-[#12141c] border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-black">Restaurar padrão Pontual?</h4>
                <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  Isso removerá todas as suas customizações pessoais (nome, cores, ícone e fonte) e reaplicará imediatamente a identidade visual original da Pontual no seu perfil.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isResetting}
                onClick={() => setShowResetConfirm(false)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark
                    ? 'bg-white/10 hover:bg-white/15 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isResetting}
                onClick={handleConfirmReset}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#9F243C] hover:bg-[#821b2f] text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isResetting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                <span>Confirmar restauração</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
