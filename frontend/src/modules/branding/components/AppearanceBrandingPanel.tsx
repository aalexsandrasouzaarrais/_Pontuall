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
  AlertTriangle,
  Save,
  Type,
  Image as ImageIcon,
  ShieldCheck,
  Loader2,
  Lock,
} from 'lucide-react';
import { Employee } from '@/types';
import { useTheme } from '@/shared/context/ThemeContext';
import {
  BrandFontId,
  BrandPalette,
  CompanyBrandingConfig,
} from '@/modules/branding/types/branding';
import {
  BRAND_FONT_OPTIONS,
  BRAND_THEME_PRESETS,
  DEFAULT_PONTUAL_BRANDING,
  DEFAULT_PONTUAL_PALETTE,
  canEditCompanyBranding,
  evaluatePaletteContrast,
  getFontOption,
  isDefaultPontualBranding,
  isValidHexColor,
  normalizeHexColor,
  pickReadableTextColor,
  sanitizeBrandingConfig,
} from '@/modules/branding/domain/brandingDomain';
import {
  processBrandImageUpload,
  saveCompanyBrandingSupabase,
} from '@/modules/branding/services/brandingService';

interface AppearanceBrandingPanelProps {
  currentUser: Employee;
  initialConfig: CompanyBrandingConfig;
  onPreviewConfig: (config: CompanyBrandingConfig) => void;
  onSavedConfig: (config: CompanyBrandingConfig, warning?: string) => void;
  onResetConfig: () => Promise<void>;
}

const PALETTE_FIELDS: Array<{
  key: keyof BrandPalette;
  label: string;
  hint: string;
}> = [
  { key: 'primary', label: 'Cor Primária', hint: 'Botões principais e destaques' },
  { key: 'secondary', label: 'Cor Secundária', hint: 'Elementos de apoio e ícones' },
  { key: 'accent', label: 'Cor de Destaque (Accent)', hint: 'Notificações e badges' },
  { key: 'background', label: 'Cor de Fundo', hint: 'Background no modo claro' },
  { key: 'surface', label: 'Cor de Superfície / Cards', hint: 'Cartões e containers' },
];

export const AppearanceBrandingPanel: React.FC<AppearanceBrandingPanelProps> = ({
  currentUser,
  initialConfig,
  onPreviewConfig,
  onSavedConfig,
  onResetConfig,
}) => {
  const { theme, setTheme } = useTheme();
  const isDark = theme === 'dark';
  const canEditBrand = canEditCompanyBranding(currentUser);

  const [subTab, setSubTab] = useState<'presets' | 'custom'>('presets');
  const [draft, setDraft] = useState<CompanyBrandingConfig>(() =>
    sanitizeBrandingConfig(initialConfig, currentUser.companyId)
  );
  const [hexInputs, setHexInputs] = useState<Record<keyof BrandPalette, string>>(() => ({
    ...sanitizeBrandingConfig(initialConfig, currentUser.companyId).palette,
  }));
  const [isSaving, setIsSaving] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<'logoLightUrl' | 'logoDarkUrl' | 'faviconUrl' | null>(null);

  const logoLightRef = useRef<HTMLInputElement>(null);
  const logoDarkRef = useRef<HTMLInputElement>(null);
  const faviconRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const clean = sanitizeBrandingConfig(initialConfig, currentUser.companyId);
    setDraft(clean);
    setHexInputs({ ...clean.palette });
  }, [initialConfig, currentUser.companyId]);

  const contrast = useMemo(() => evaluatePaletteContrast(draft.palette), [draft.palette]);
  const activePrimary = draft.palette.primary || DEFAULT_PONTUAL_PALETTE.primary;
  const activeOnPrimary = pickReadableTextColor(activePrimary);
  const activeFont = getFontOption(draft.fontFamily);
  const isAlreadyDefault = useMemo(() => isDefaultPontualBranding(draft), [draft]);

  const updateDraft = (next: CompanyBrandingConfig) => {
    setDraft(next);
    setSaveError(null);
    onPreviewConfig(next);
  };

  const handleSelectPreset = (presetId: string) => {
    const preset = BRAND_THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const next: CompanyBrandingConfig = {
      ...draft,
      presetId: preset.id,
      palette: { ...preset.palette },
    };
    setHexInputs({ ...preset.palette });
    updateDraft(next);
  };

  const handleColorPickerChange = (key: keyof BrandPalette, value: string) => {
    const normalized = normalizeHexColor(value, draft.palette[key]);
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

  const handleHexTextChange = (key: keyof BrandPalette, raw: string) => {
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

  const handleHexBlur = (key: keyof BrandPalette) => {
    setHexInputs((prev) => ({ ...prev, [key]: draft.palette[key] }));
  };

  const handleImageUpload = async (
    slot: 'logoLightUrl' | 'logoDarkUrl' | 'faviconUrl',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError(null);
    setUploadingSlot(slot);
    try {
      const processed = await processBrandImageUpload(file, {
        maxDimension: slot === 'faviconUrl' ? 192 : 480,
        square: slot === 'faviconUrl',
      });
      if (!processed.ok || !('dataUrl' in processed)) {
        const msg = 'error' in processed ? processed.error : undefined;
        setUploadError(msg || 'Não foi possível processar a imagem enviada.');
        return;
      }
      updateDraft({
        ...draft,
        [slot]: processed.dataUrl,
      });
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleRemoveImage = (slot: 'logoLightUrl' | 'logoDarkUrl' | 'faviconUrl') => {
    setUploadError(null);
    updateDraft({
      ...draft,
      [slot]: null,
    });
  };

  const handleSaveBranding = async () => {
    if (!canEditBrand) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const result = await saveCompanyBrandingSupabase({
        companyId: currentUser.companyId || null,
        config: draft,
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
      const resetState = sanitizeBrandingConfig(DEFAULT_PONTUAL_BRANDING, currentUser.companyId);
      setDraft(resetState);
      setHexInputs({ ...resetState.palette });
      setShowResetConfirm(false);
    } catch {
      setSaveError('Não foi possível restaurar o tema padrão agora. Tente novamente.');
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Cabeçalho do Card Principal */}
      <div
        className={`rounded-2xl border p-4 sm:p-5 space-y-5 ${
          isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50/70 border-slate-200'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4" style={{ color: activePrimary }} />
            <span
              className={`text-[11px] font-black uppercase tracking-[0.14em] ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              APARÊNCIA E TEMA
            </span>
          </div>

          {canEditBrand && (
            <button
              type="button"
              onClick={() => setShowResetConfirm(true)}
              disabled={isResetting || isAlreadyDefault}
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

        {/* Conteúdo White Label (RH / Gestor Master) ou Aviso Somente Leitura (Colaborador) */}
        {!canEditBrand ? (
          <div
            className={`p-3.5 rounded-xl border flex items-start gap-3 ${
              isDark ? 'bg-white/[0.03] border-white/10' : 'bg-white border-slate-200'
            }`}
          >
            <Lock className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" />
            <div className="space-y-1">
              <p className={`text-xs font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>
                Identidade visual da empresa ({draft.appName || 'Pontual'})
              </p>
              <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Você pode alternar livremente entre Modo Claro e Modo Escuro acima. A paleta de cores, logotipo e marca White Label da empresa são gerenciados pelo RH ou Gestor Master.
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
                          {/* Swatches (3 a 5 bolinhas) */}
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

                          {/* Check circular apenas no selecionado */}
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
                </div>
              </div>
            )}

            {/* ABA 2: MINHA MARCA (WHITE LABEL CUSTOM) */}
            {subTab === 'custom' && (
              <div className="space-y-5">
                {/* Minha Paleta de Cores */}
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
                          value={draft.palette[key]}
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

                  {/* Alerta Automático de Contraste WCAG */}
                  {!contrast.ok && (
                    <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 flex items-start gap-2.5 text-xs text-amber-600 dark:text-amber-300">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-bold">Atenção ao contraste de leitura (WCAG AA)</p>
                        {contrast.warnings.map((w) => (
                          <p key={w.field} className="text-[11px] leading-relaxed">
                            {w.message}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Identidade da Marca (Branding) */}
                <div className="space-y-3">
                  <h4 className={`text-xs font-black uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                    Identidade da Marca
                  </h4>

                  {/* Nome da Empresa / App */}
                  <div className="space-y-1.5">
                    <label className={`text-xs font-bold block ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                      Nome da Empresa / Aplicativo
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      placeholder="Ex: Pontual ou Nome da sua Empresa"
                      value={draft.appName}
                      onChange={(e) =>
                        updateDraft({
                          ...draft,
                          appName: e.target.value.slice(0, 40),
                        })
                      }
                      className={`w-full px-3.5 py-2.5 rounded-xl text-xs border outline-none transition-all ${
                        isDark
                          ? 'bg-[#151722] border-white/10 text-white placeholder:text-slate-500 focus:border-white/30'
                          : 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-slate-400'
                      }`}
                    />
                  </div>

                  {/* Uploads: Logo Modo Claro, Logo Modo Escuro, Ícone / Favicon */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {(
                      [
                        {
                          slot: 'logoLightUrl' as const,
                          title: 'Logo (Modo Claro)',
                          hint: 'PNG/JPG/WEBP até 2 MB',
                          ref: logoLightRef,
                          previewBg: 'bg-white',
                        },
                        {
                          slot: 'logoDarkUrl' as const,
                          title: 'Logo (Modo Escuro)',
                          hint: 'PNG/JPG/WEBP até 2 MB',
                          ref: logoDarkRef,
                          previewBg: 'bg-[#0f1117]',
                        },
                        {
                          slot: 'faviconUrl' as const,
                          title: 'Ícone / Favicon (1:1)',
                          hint: 'Sidebar recolhida e aba',
                          ref: faviconRef,
                          previewBg: isDark ? 'bg-[#151722]' : 'bg-slate-100',
                        },
                      ] as const
                    ).map((item) => {
                      const currentUrl = draft[item.slot];
                      const isUploading = uploadingSlot === item.slot;
                      return (
                        <div
                          key={item.slot}
                          className={`p-3 rounded-xl border flex flex-col justify-between gap-2.5 ${
                            isDark ? 'bg-black/20 border-white/10' : 'bg-white border-slate-200'
                          }`}
                        >
                          <div>
                            <p className={`text-xs font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>
                              {item.title}
                            </p>
                            <p className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {item.hint}
                            </p>
                          </div>

                          <div
                            className={`h-14 rounded-lg border border-dashed flex items-center justify-center overflow-hidden p-1.5 ${
                              isDark ? 'border-white/15' : 'border-slate-300'
                            } ${item.previewBg}`}
                          >
                            {currentUrl ? (
                              <img
                                src={currentUrl}
                                alt={item.title}
                                className="max-h-full max-w-full object-contain"
                              />
                            ) : (
                              <ImageIcon className="w-5 h-5 text-slate-400 opacity-60" />
                            )}
                          </div>

                          <input
                            ref={item.ref}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={(e) => handleImageUpload(item.slot, e)}
                            className="hidden"
                          />

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isUploading}
                              onClick={() => item.ref.current?.click()}
                              className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 border transition-all cursor-pointer disabled:opacity-50 ${
                                isDark
                                  ? 'border-white/10 bg-white/5 hover:bg-white/10 text-white'
                                  : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                              }`}
                            >
                              {isUploading ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Upload className="w-3.5 h-3.5" />
                              )}
                              <span>{currentUrl ? 'Trocar' : 'Enviar'}</span>
                            </button>

                            {currentUrl && (
                              <button
                                type="button"
                                onClick={() => handleRemoveImage(item.slot)}
                                aria-label={`Remover ${item.title}`}
                                className="p-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {uploadError && (
                    <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">
                      {uploadError}
                    </div>
                  )}

                  {/* Tipografia */}
                  <div className="space-y-1.5">
                    <label className={`text-xs font-bold flex items-center gap-1.5 ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                      <Type className="w-3.5 h-3.5" />
                      <span>Tipografia</span>
                    </label>
                    <select
                      value={draft.fontFamily}
                      onChange={(e) =>
                        updateDraft({
                          ...draft,
                          fontFamily: e.target.value as BrandFontId,
                        })
                      }
                      className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold border outline-none cursor-pointer ${
                        isDark
                          ? 'bg-[#151722] border-white/10 text-white'
                          : 'bg-white border-slate-200 text-slate-900'
                      }`}
                    >
                      {BRAND_FONT_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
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
                  backgroundColor: isDark ? '#14161F' : draft.palette.surface,
                  borderColor: `${activePrimary}45`,
                  fontFamily: activeFont.stack,
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {(isDark ? draft.logoDarkUrl || draft.logoLightUrl : draft.logoLightUrl || draft.logoDarkUrl) ? (
                      <img
                        src={
                          (isDark
                            ? draft.logoDarkUrl || draft.logoLightUrl
                            : draft.logoLightUrl || draft.logoDarkUrl) || ''
                        }
                        alt={draft.appName || 'Pontual'}
                        className="h-7 max-w-[120px] object-contain"
                      />
                    ) : (
                      <span
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-xs font-black shrink-0"
                        style={{ backgroundColor: activePrimary, color: activeOnPrimary }}
                      >
                        {(draft.appName || 'P').slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p
                        className="text-sm font-black truncate"
                        style={{ color: isDark ? '#F8FAFC' : pickReadableTextColor(draft.palette.surface) }}
                      >
                        {draft.appName || 'Pontual'}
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

                <div className="flex flex-wrap items-center gap-2 pt-1">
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
                      borderColor: draft.palette.secondary,
                      color: isDark ? '#E2E8F0' : draft.palette.secondary,
                    }}
                  >
                    Ação Secundária
                  </span>
                  <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-500">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Status preservado
                  </span>
                </div>
              </div>
            </div>

            {saveError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">
                {saveError}
              </div>
            )}

            {/* Botão Salvar Personalização */}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleSaveBranding}
                disabled={isSaving}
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
                <span>{isSaving ? 'Salvando...' : 'Salvar Personalização'}</span>
              </button>
            </div>
          </>
        )}
      </div>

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
                  Isso removerá todas as customizações da empresa (cores, nome do app, logotipos, ícone e fonte) e reaplicará imediatamente a identidade visual original da Pontual.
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
