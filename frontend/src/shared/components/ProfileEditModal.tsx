import React, { useState, useRef, useMemo } from 'react';
import {
  Camera,
  Upload,
  Check,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Mail,
  Building2,
  Briefcase,
  LogOut,
  ArrowLeft,
} from 'lucide-react';
import { validateUploadFile, validateUploadMagicBytes } from '@/shared/utils/security';
import { Employee } from '@/types';
import { updateColaboradorAvatarSupabase } from '@/modules/auth/services/colaboradorService';
import { safeStorage } from '@/shared/utils/safeStorage';
import { formatDateBR } from '@/shared/utils/dateUtils';

interface ProfileEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: Employee;
  employees?: Employee[];
  onUpdateAvatar: (newAvatarUrl: string) => void;
  onLogout?: () => void;
  theme?: 'light' | 'dark';
  appearancePanel?: React.ReactNode;
}

export const ProfileEditModal: React.FC<ProfileEditModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  employees = [],
  onUpdateAvatar,
  onLogout,
  theme = 'dark',
  appearancePanel,
}) => {
  const isDark = theme !== 'light';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [previewUrl, setPreviewUrl] = useState<string>(currentUser.avatar);
  const [customUrl, setCustomUrl] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [showPhotoOptions, setShowPhotoOptions] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Procura o gestor responsável do colaborador
  const manager = useMemo(() => {
    if (!employees || employees.length === 0) return null;

    if (currentUser.managerIds && currentUser.managerIds.length > 0) {
      const found = employees.find((e) => currentUser.managerIds?.includes(e.id));
      if (found) return found;
    }

    if ((currentUser as any).managerId) {
      const found = employees.find((e) => e.id === (currentUser as any).managerId);
      if (found) return found;
    }

    const deptManager = employees.find(
      (e) =>
        e.id !== currentUser.id &&
        e.department?.toLowerCase() === currentUser.department?.toLowerCase() &&
        (e.roleType === 'gestor' ||
          e.role.toLowerCase().includes('gestor') ||
          e.role.toLowerCase().includes('gerente'))
    );
    if (deptManager) return deptManager;

    if (currentUser.roleType === 'colaborador') {
      const genericManager = employees.find(
        (e) =>
          e.id !== currentUser.id &&
          (e.roleType === 'gestor' ||
            e.isMasterManager ||
            e.isRh ||
            e.role.toLowerCase().includes('gestor') ||
            e.role.toLowerCase().includes('gerente'))
      );
      if (genericManager) return genericManager;
    }

    return null;
  }, [currentUser, employees]);

  const isUserLideranca =
    currentUser.roleType === 'gestor' ||
    currentUser.isRh ||
    currentUser.roleType === 'rh' ||
    currentUser.isMasterManager;

  // Sincroniza quando abrir
  React.useEffect(() => {
    if (isOpen) {
      setPreviewUrl(currentUser.avatar);
      setCustomUrl('');
      setSuccessMessage(null);
      setErrorMessage(null);
      setIsSaving(false);
      setShowPhotoOptions(false);
    }
  }, [isOpen, currentUser.avatar]);

  if (!isOpen) return null;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateUploadFile(file, { mode: 'image', maxSizeBytes: 5 * 1024 * 1024 });
    if (!validation.valid) {
      setErrorMessage(
        validation.error || 'Formato de imagem inválido (use PNG, JPG, WEBP ou GIF até 5 MB).'
      );
      e.target.value = '';
      return;
    }

    const magicCheck = await validateUploadMagicBytes(file, { mode: 'image' });
    if (!magicCheck.valid) {
      setErrorMessage(magicCheck.error || 'Assinatura de imagem inválida.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        setPreviewUrl(result);
        setErrorMessage(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    setIsSaving(true);
    setErrorMessage(null);

    const finalUrl = previewUrl.trim() || currentUser.avatar;

    try {
      await updateColaboradorAvatarSupabase(currentUser.id, currentUser.email, finalUrl);

      try {
        const storedUser = safeStorage.getItem('pontual_active_user');
        if (storedUser) {
          const parsed = JSON.parse(storedUser);
          parsed.Des_Avatar_Url = finalUrl;
          parsed.avatar = finalUrl;
          safeStorage.setItem('pontual_active_user', JSON.stringify(parsed));
        }
      } catch {}

      onUpdateAvatar(finalUrl);

      setSuccessMessage('Foto de perfil atualizada com sucesso!');
      setTimeout(() => {
        setShowPhotoOptions(false);
        setSuccessMessage(null);
      }, 1500);
    } catch {
      setErrorMessage('Erro ao salvar a foto de perfil. Tente novamente.');
    } finally {
      setIsSaving(false);
    }
  };

  const cardClass = isDark
    ? 'bg-[#15161b] border-white/10 text-slate-100'
    : 'bg-white border-slate-200 text-slate-800 shadow-xs';
  const fieldBoxClass = isDark
    ? 'bg-black/25 border-white/10 text-white'
    : 'bg-slate-50 border-slate-200 text-slate-900';

  return (
    <div
      className={`fixed inset-0 z-[120] overflow-y-auto animate-in fade-in duration-150 ${
        isDark ? 'bg-[#0B0B0E] text-slate-100' : 'bg-[#f8fafc] text-slate-900'
      }`}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
        {/* Topo da Página em Tela Cheia */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className={`text-2xl sm:text-3xl font-black tracking-tight ${isDark ? 'text-white' : 'text-slate-900'}`}>
              Perfil
            </h1>
            <p className={`text-xs sm:text-sm mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Gerencie seus dados cadastrais, jornada, foto e cores do tema.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
              isDark
                ? 'border-white/15 bg-white/5 hover:bg-white/10 text-white'
                : 'border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
            }`}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar ao painel</span>
          </button>
        </div>

        {/* Feedback Banners */}
        {errorMessage && (
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-2.5 text-xs text-rose-500">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center gap-2.5 text-xs text-emerald-500 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* Faixa Superior: 2 Cards Lado a Lado (Identificação + Resumo Rápido) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Card Esquerdo: Avatar + Nome + Ações */}
          <div className={`lg:col-span-7 p-5 rounded-2xl border flex flex-col sm:flex-row items-center justify-between gap-4 ${cardClass}`}>
            <div className="flex items-center gap-4 min-w-0 w-full sm:w-auto">
              <div className="relative shrink-0">
                <div
                  className="w-16 h-16 sm:w-18 sm:h-18 rounded-full overflow-hidden ring-2 shadow-md flex items-center justify-center"
                  style={{ borderColor: 'var(--brand-primary)' }}
                >
                  <img
                    src={previewUrl}
                    alt={currentUser.name}
                    className="w-full h-full object-cover"
                    onError={() => {
                      setPreviewUrl('https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80');
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowPhotoOptions(!showPhotoOptions)}
                  title="Alterar foto de perfil"
                  className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full flex items-center justify-center shadow-md hover:scale-105 active:scale-95 transition-all cursor-pointer"
                  style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--brand-on-primary)' }}
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="min-w-0">
                <h2 className={`text-base sm:text-lg font-black truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  {currentUser.name}
                </h2>
                <p className={`text-xs truncate ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  {currentUser.role} • {currentUser.department}
                </p>
                <div className="flex items-center gap-2 mt-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span className={`text-[11px] font-semibold ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                    {currentUser.roleType === 'rh'
                      ? 'RH Admin'
                      : currentUser.roleType === 'gestor'
                      ? 'Gestor'
                      : currentUser.contractType === 'PJ'
                      ? 'Colaborador PJ'
                      : 'Colaborador'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={() => setShowPhotoOptions(!showPhotoOptions)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  isDark
                    ? 'border-white/15 bg-white/5 hover:bg-white/10 text-white'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                }`}
              >
                {showPhotoOptions ? 'Fechar foto' : 'Trocar foto'}
              </button>

              {onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onLogout();
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
                  style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--brand-on-primary)' }}
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sair</span>
                </button>
              )}
            </div>
          </div>

          {/* Card Direito: 3 Métricas Rápidas do Perfil */}
          <div className={`lg:col-span-5 p-5 rounded-2xl border grid grid-cols-3 divide-x ${
            isDark ? 'bg-[#15161b] border-white/10 divide-white/10' : 'bg-white border-slate-200 divide-slate-200 shadow-xs'
          }`}>
            <div className="px-2 sm:px-3 flex flex-col items-center justify-center text-center">
              <span className={`text-lg sm:text-xl font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>
                {currentUser.contractType === 'PJ'
                  ? `${currentUser.pjMonthlyHoursQuota || currentUser.monthlyHoursQuota || 160}h`
                  : `${currentUser.standardHoursPerWeek || 44}h`}
              </span>
              <span className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {currentUser.contractType === 'PJ' ? 'Franquia mensal' : 'Carga semanal'}
              </span>
            </div>

            <div className="px-2 sm:px-3 flex flex-col items-center justify-center text-center">
              <span className={`text-lg sm:text-xl font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>
                {currentUser.contractType || (currentUser.isRh ? 'RH' : 'CLT')}
              </span>
              <span className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Regime
              </span>
            </div>

            <div className="px-2 sm:px-3 flex flex-col items-center justify-center text-center">
              <span className={`text-sm sm:text-base font-black truncate max-w-full ${isDark ? 'text-white' : 'text-slate-900'}`}>
                {currentUser.registrationId || 'Ativo'}
              </span>
              <span className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Matrícula
              </span>
            </div>
          </div>
        </div>

        {/* Grid Principal: 2 Colunas (Esquerda: Dados do Perfil | Direita: Aparência e Tema) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* COLUNA ESQUERDA: Dados Pessoais, Foto, Jornada e Liderança */}
          <div className={`lg:col-span-6 p-5 sm:p-6 rounded-2xl border space-y-6 ${cardClass}`}>
            {/* Opções Expansíveis de Foto */}
            {showPhotoOptions && (
              <div className={`p-4 rounded-2xl border space-y-3.5 ${
                isDark ? 'bg-black/30 border-white/10' : 'bg-slate-50 border-slate-200'
              }`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>
                    Escolher Nova Foto de Perfil
                  </span>
                  <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    JPG, PNG ou WebP (máx 5MB)
                  </span>
                </div>

                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept="image/png,image/jpeg,image/webp,image/jpg"
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`w-full py-2.5 px-3.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                    isDark
                      ? 'border-white/10 bg-white/5 hover:bg-white/10 text-white'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <Upload className="w-4 h-4" />
                  <span>Enviar do Computador</span>
                </button>

                <div className="flex gap-2">
                  <input
                    type="url"
                    placeholder="Ou cole o link direto de uma imagem..."
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    className={`flex-1 px-3 py-2 rounded-xl text-xs outline-none border transition-all ${
                      isDark
                        ? 'bg-[#15161b] border-white/10 text-white placeholder:text-slate-500'
                        : 'bg-white border-slate-200 text-slate-800 placeholder:text-slate-400'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (customUrl.trim()) {
                        setPreviewUrl(customUrl.trim());
                        setErrorMessage(null);
                      }
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                      isDark ? 'bg-white/10 hover:bg-white/20 text-white' : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                    }`}
                  >
                    Aplicar
                  </button>
                </div>

                {previewUrl !== currentUser.avatar && (
                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={isSaving}
                      className="px-4 py-2 rounded-xl text-xs font-bold shadow-md flex items-center gap-2 cursor-pointer transition-all hover:opacity-95 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--brand-on-primary)' }}
                    >
                      <Check className="w-4 h-4" />
                      <span>{isSaving ? 'Salvando Foto...' : 'Confirmar e Salvar Foto'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Seção: DADOS PESSOAIS */}
            <div className="space-y-3.5">
              <h3 className={`text-[11px] font-black uppercase tracking-[0.14em] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                DADOS PESSOAIS
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Nome</span>
                  <div className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold truncate ${fieldBoxClass}`}>
                    {currentUser.name}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Cargo / Função</span>
                  <div className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold truncate ${fieldBoxClass}`}>
                    {currentUser.role || 'Não informado'}
                  </div>
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>E-mail corporativo</span>
                  <div className={`px-3.5 py-2.5 rounded-xl border text-xs font-mono truncate flex items-center gap-2 ${fieldBoxClass}`}>
                    <Mail className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{currentUser.email || 'Não informado'}</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Departamento</span>
                  <div className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold truncate ${fieldBoxClass}`}>
                    {currentUser.department || 'Geral'}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Telefone</span>
                  <div className={`px-3.5 py-2.5 rounded-xl border text-xs font-mono truncate ${fieldBoxClass}`}>
                    {currentUser.phone || 'Não informado'}
                  </div>
                </div>
              </div>
            </div>

            {/* Seção: JORNADA E CONTRATO */}
            <div className="space-y-3.5 pt-2 border-t border-white/10">
              <h3 className={`text-[11px] font-black uppercase tracking-[0.14em] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                JORNADA E CONTRATO
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Regime</span>
                  <div className={`px-3 py-2.5 rounded-xl border text-xs font-bold ${fieldBoxClass}`}>
                    {currentUser.contractType || 'CLT'}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Carga horária</span>
                  <div className={`px-3 py-2.5 rounded-xl border text-xs font-bold ${fieldBoxClass}`}>
                    {currentUser.contractType === 'PJ'
                      ? `${currentUser.pjMonthlyHoursQuota || currentUser.monthlyHoursQuota || 160}h/mês`
                      : `${currentUser.standardHoursPerWeek || 44}h/sem`}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className={`text-[11px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Posto / Sede</span>
                  <div className={`px-3 py-2.5 rounded-xl border text-xs font-bold truncate ${fieldBoxClass}`}>
                    {currentUser.workplace || 'Central'}
                  </div>
                </div>
              </div>

              {currentUser.contractType === 'PJ' && (
                <div className={`p-3.5 rounded-xl border space-y-1 ${
                  isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
                }`}>
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5" />
                      Regime PJ
                    </span>
                    <span className="font-mono text-emerald-500">
                      R$ {Number(currentUser.hourlyRate || 0).toFixed(2).replace('.', ',')} / hora
                    </span>
                  </div>
                  <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Envio de relatórios e comprovação de entregas pela aba de Entregas PJ.
                  </p>
                </div>
              )}

              {(String(currentUser.contractType || '').toLowerCase().startsWith('tempor')) && (
                <div className={`p-3.5 rounded-xl border grid grid-cols-2 gap-3 text-xs ${
                  isDark ? 'bg-amber-500/10 border-amber-500/20' : 'bg-amber-50 border-amber-200'
                }`}>
                  <div>
                    <span className="text-[10px] block opacity-70">Início do Contrato</span>
                    <strong>{formatDateBR(currentUser.contractStartDate) || 'Não informado'}</strong>
                  </div>
                  <div>
                    <span className="text-[10px] block opacity-70">Término do Contrato</span>
                    <strong>{formatDateBR(currentUser.contractEndDate) || 'Sem data final'}</strong>
                  </div>
                </div>
              )}
            </div>

            {/* Seção: LIDERANÇA RESPONSÁVEL */}
            <div className="space-y-3 pt-2 border-t border-white/10">
              <h3 className={`text-[11px] font-black uppercase tracking-[0.14em] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                LIDERANÇA RESPONSÁVEL
              </h3>

              {isUserLideranca ? (
                <div className={`p-4 rounded-xl border space-y-1 ${fieldBoxClass}`}>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="text-xs font-bold">
                      {currentUser.roleType === 'rh' ? 'Perfil RH Administrador' : 'Perfil de Gestão / Liderança'}
                    </span>
                  </div>
                  <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    Você é responsável pela aprovação de escalas, pontos e solicitações da sua equipe.
                  </p>
                </div>
              ) : manager ? (
                <div className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${fieldBoxClass}`}>
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={manager.avatar}
                      alt={manager.name}
                      className="w-11 h-11 rounded-full object-cover shrink-0"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1560250097-0b93528c311a?w=150&auto=format&fit=crop&q=80';
                      }}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{manager.name}</p>
                      <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        {manager.role || 'Gestor Responsável'} • {manager.department || currentUser.department}
                      </p>
                    </div>
                  </div>
                  {manager.email && (
                    <span className={`text-[11px] font-mono truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      {manager.email}
                    </span>
                  )}
                </div>
              ) : (
                <div className={`p-4 rounded-xl border flex items-center gap-3 ${fieldBoxClass}`}>
                  <Building2 className="w-5 h-5 opacity-70 shrink-0" />
                  <div>
                    <p className="text-xs font-bold">Recursos Humanos / Gestão Geral</p>
                    <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Suas solicitações são direcionadas automaticamente à coordenação de RH.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* COLUNA DIREITA: Aparência e Tema (White Label Individual) */}
          <div className="lg:col-span-6">
            {appearancePanel}
          </div>
        </div>
      </div>
    </div>
  );
};
