import { getTodayDateString, evaluatePunchTolerance, formatDateBR, formatMinutesToHoursString, normalizeDateToISO } from '@/shared/utils/dateUtils';
import React, { useState, useEffect, useLayoutEffect } from 'react';
import { 
  EmployeeSidebar 
} from '@/shared/components/EmployeeSidebar';
import { 
  EmployeeMainView 
} from '@/modules/attendance/components/EmployeeMainView';
import { 
  EmployeeCalendarView 
} from '@/modules/shifts/components/EmployeeCalendarView';
import { 
  ManagerView 
} from '@/modules/manager/components/ManagerView';
import { 
  ManagerRequestsModal 
} from '@/modules/requests/components/ManagerRequestsModal';
import { 
  ShiftDetailModal,
  ShiftTrainingInfo
} from '@/modules/shifts/components/ShiftDetailModal';
import { EmployeeTrainingView } from '@/modules/training/components/EmployeeTrainingView';
import { fetchTrainingInfoForShift } from '@/modules/training/services/trainingService';
import { logAuditEvent } from '@/modules/audit/services/auditService';
import {
  buildBulkShiftsSummary,
  buildEmployeeUpdateDiff,
  buildShiftUpdateDiff,
} from '@/modules/audit/domain/auditDomain';
import { ErrorBoundary } from '@/shared/components/ErrorBoundary';
import { 
  ShiftSwapModal 
} from '@/modules/requests/components/ShiftSwapModal';
import { 
  JustificationModal 
} from '@/modules/justifications/components/JustificationModal';
import { 
  NotificationsModal 
} from '@/modules/notifications/components/NotificationsModal';
import { 
  ChatModal 
} from '@/modules/chat/components/ChatModal';
import { useUnreadChatCount } from '@/shared/hooks/useUnreadChatCount';
import { 
  LoginView 
} from '@/modules/auth/components/LoginView';
import {
  shouldRestoreServerSession,
  shouldAcceptCookieRestore,
  shouldInvalidateSessionOnMeResponse,
} from '@/modules/auth/domain/sessionPersistence';
import {
  fetchCurrentSessionFromServer,
  mapServerColaboradorToSession,
} from '@/modules/auth/services/authSessionService';
import { LandingView } from '@/modules/auth/components/LandingView';
import { 
  ProfileEditModal 
} from '@/shared/components/ProfileEditModal';
import { 
  PjDeliverablesView 
} from '@/modules/attendance/components/PjDeliverablesView';
import { 
  getPjReportsSupabase, 
  updatePjReportStatusSupabase 
} from '@/modules/attendance/services/pjReportService';
import { supabase } from '@/shared/services/supabase';

import { 
  getColaboradoresSupabase, 
  getColaboradorByIdSupabase,
  createColaboradorSupabase,
  deactivateColaboradorSupabase,
  updateColaboradorSupabase,
  syncGoogleUserWithSupabase,
  isUuid
} from '@/modules/auth/services/colaboradorService';
import { 
  getShiftsSupabase, 
  createShiftSupabase, 
  updateShiftSupabase,
  updateShiftAttendanceStatusSupabase,
  registerPunchSupabase,
  deleteShiftSupabase,
  deleteBulkShiftsSupabase
} from '@/modules/shifts/services/shiftService';
import { getRemindersSupabase } from '@/modules/shifts/services/reminderService';
import {
  getJustificativasSupabase,
  createJustificativaSupabase,
  updateJustificativaStatusSupabase,
  deleteJustificativaSupabase,
  updateJustificativaSupabase,
  getSolicitacoesSupabase,
  createSolicitacaoSupabase,
  createDirectTimeOffSupabase,
  updateSolicitacaoStatusSupabase,
  updateSolicitacaoPeerStatusSupabase,
  deleteSolicitacaoSupabase,
  updateSolicitacaoSupabase
} from '@/modules/requests/services/requestService';
import { getTimeOffTypeMeta, resolveTimeOffCategory } from '@/shared/utils/timeOffTypes';
import { calculateInclusiveDays, findConflictingShiftsInPeriod, formatTimeOffPeriodBR } from '@/modules/requests/domain/timeOffDomain';
import { findShiftOverlapConflict } from '@/shared/utils/shiftValidation';
import { classifyShiftAttendance } from '@/shared/utils/attendanceAnalytics';
import {
  getTimeBankMovementsSupabase,
  createTimeBankMovementSupabase,
} from '@/modules/attendance/services/timeBankService';
import {
  addMonthsToIsoDate,
  buildOvertimeHomologationTag,
  calculateTimeOffDebitMinutes,
  DEFAULT_TIME_BANK_EXPIRY_MONTHS,
  formatOvertimeDestinationLabel,
  resolveDefaultOvertimeDestination,
  stripOvertimeDecisionTags,
} from '@/modules/attendance/domain/overtimeTimeBankDomain';
import {
  getNotificationsSupabase,
  createNotificationSupabase,
  markAllNotificationsAsReadSupabase,
  subscribeNotificationsRealtime,
  deleteNotificationSupabase,
  clearAllNotificationsSupabase
} from '@/modules/notifications/services/notificationService';
import { resolveOperationalManagerRecipients } from '@/modules/notifications/domain/notificationRoutingDomain';
import {
  showPwaNotificationOrFallback,
  syncExistingWebPushSubscription,
} from '@/shared/services/webPushService';
import { EmployeePendingAcknowledgmentsBanner } from '@/modules/training/components/TrainingAcknowledgmentPanel';
import { openDocumentSafe } from '@/shared/services/storageService';
import { 
  Employee, 
  Shift, 
  TimeOffRequest, 
  AbsenceJustification, 
  NotificationItem,
  ManagerReminder,
  PjDeliverableReport,
  OvertimeDestination,
  TimeBankMovement,
  TimeBankMovementType
} from './types';
import { 
  CheckCircle2, 
  Clock, 
  Calendar,
  CalendarDays, 
  FileText, 
  ArrowLeftRight, 
  Sparkles, 
  AlertCircle, 
  Plus, 
  SlidersHorizontal, 
  LayoutGrid, 
  MessageSquare, 
  Send, 
  Sun, 
  Moon, 
  LogOut,
  X,
  Edit2,
  Trash2
} from 'lucide-react';
import { ThemeProvider, useTheme, type BrandRuntimeState } from '@/shared/context/ThemeContext';
import { AppearanceBrandingPanel } from '@/modules/branding/components/AppearanceBrandingPanel';
import { type BrandingSource, type CompanyBrandingConfig } from '@/modules/branding/types/branding';
import {
  DEFAULT_PONTUAL_BRANDING,
  buildBrandingCssVariables,
  canEditManagerTeamBranding,
  canEditTeamBranding,
  getCustomBrandHeaderName,
  getFontOption,
  hasCustomVisualTheme,
  resolveEffectiveBranding,
  sanitizeBrandingConfig,
} from '@/modules/branding/domain/brandingDomain';
import {
  loadCachedCompanyBranding,
  loadCachedManagerTeamBranding,
  loadCachedTeamBranding,
  loadCachedUserInheritedManagerBranding,
  resetCompanyBrandingSupabase,
  resetManagerTeamBrandingSupabase,
  resetTeamBrandingSupabase,
  resolveUserBrandingSupabase,
  saveCompanyBrandingSupabase,
} from '@/modules/branding/services/brandingService';
import { showPolishedToast, PolishedToaster, type RimVariant } from '@/components/ui/halo-toast';
import { safeStorage } from '@/shared/utils/safeStorage';
import { isRunningAsInstalledPwa } from '@/lib/pwa';
import { PwaInstallBanner } from '@/shared/components/PwaInstallBanner';
import logoWideDark from './assets/logo-pontual-wide-dark.png';
import logoWideLight from './assets/logo-pontual-wide.png';

function toBrandRuntimeState(config: CompanyBrandingConfig): BrandRuntimeState {
  const safe = sanitizeBrandingConfig(config);
  const font = getFontOption(safe.fontFamily);
  return {
    presetId: safe.presetId,
    appName: safe.appName,
    logoLightUrl: safe.logoLightUrl,
    logoDarkUrl: safe.logoDarkUrl,
    faviconUrl: safe.faviconUrl,
    fontFamily: font.stack,
    googleFontQuery: font.googleFontQuery,
    cssVariablesLight: buildBrandingCssVariables(safe, 'light'),
    cssVariablesDark: buildBrandingCssVariables(safe, 'dark'),
    isCustom: hasCustomVisualTheme(safe),
  };
}

function AppContent() {
  const { theme, isDark, toggleTheme, branding, setBranding, clearBranding } = useTheme();
  const [headerLogoError, setHeaderLogoError] = useState(false);
  
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        const isResetOrFirstAccess = 
          urlParams.get('primeiro_acesso') === 'true' || 
          urlParams.get('reset') === 'true' || 
          urlParams.get('type') === 'recovery' || 
          Boolean(urlParams.get('token')) ||
          window.location.pathname.includes('/redefinir-senha');

        if (isResetOrFirstAccess) {
          // Limpa sessão residual para forçar a abertura da tela de definição/redefinição de senha
          safeStorage.clearSession();
          safeStorage.removeItem('pontual_active_user');
          safeStorage.removeItem('pontual_role');
          safeStorage.removeItem('pontual_google_avatar');
          safeStorage.removeItem('pontual_auth_token');
          try {
            window.sessionStorage.removeItem('pontual_active_user');
            window.sessionStorage.removeItem('pontual_role');
            window.sessionStorage.removeItem('pontual_auth_token');
            window.localStorage.removeItem('pontual_active_user');
            window.localStorage.removeItem('pontual_role');
            window.localStorage.removeItem('pontual_auth_token');
          } catch {}
          return false;
        }
      }
      return !!safeStorage.getItem('pontual_active_user');
    } catch {
      return false;
    }
  });

  // Garante que, se a página carregar com os parâmetros de redefinição/primeiro acesso, a tela de reset seja exibida
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const isResetOrFirstAccess = 
        urlParams.get('primeiro_acesso') === 'true' || 
        urlParams.get('reset') === 'true' || 
        urlParams.get('type') === 'recovery' || 
        Boolean(urlParams.get('token')) ||
        window.location.pathname.includes('/redefinir-senha');

      if (isResetOrFirstAccess) {
        safeStorage.clearSession();
        safeStorage.removeItem('pontual_active_user');
        safeStorage.removeItem('pontual_role');
        safeStorage.removeItem('pontual_google_avatar');
        safeStorage.removeItem('pontual_auth_token');
        try {
          window.sessionStorage.removeItem('pontual_active_user');
          window.sessionStorage.removeItem('pontual_role');
          window.sessionStorage.removeItem('pontual_auth_token');
          window.localStorage.removeItem('pontual_active_user');
          window.localStorage.removeItem('pontual_role');
          window.localStorage.removeItem('pontual_auth_token');
        } catch {}
        setIsAuthenticated(false);
      }
    }
  }, []);

  const [authFeedback, setAuthFeedback] = useState<{ message: string; type: 'error' | 'warning' | 'success' } | null>(null);

  const [showLogin, setShowLogin] = useState<boolean>(() => {
    try {
      if (isRunningAsInstalledPwa()) {
        return true;
      }
      if (typeof window !== 'undefined') {
        const search = window.location.search.toLowerCase();
        const hash = window.location.hash.toLowerCase();
        const pathname = window.location.pathname.toLowerCase();
        if (
          search.includes('login=true') ||
          search.includes('reset=true') ||
          search.includes('type=recovery') ||
          search.includes('primeiro_acesso=true') ||
          search.includes('token=') ||
          search.includes('matricula=') ||
          search.includes('code=') ||
          hash.includes('access_token=') ||
          pathname.includes('/login') ||
          pathname.includes('/colaborador') ||
          pathname.includes('/gestor') ||
          pathname.includes('/redefinir-senha')
        ) {
          return true;
        }
      }
    } catch {}
    return false;
  });

  useEffect(() => {
    if (authFeedback) {
      setShowLogin(true);
    }
  }, [authFeedback]);

  useEffect(() => {
    const handlePopState = () => {
      try {
        const search = window.location.search.toLowerCase();
        const pathname = window.location.pathname.toLowerCase();
        const isLoginUrl =
          search.includes('login=true') ||
          pathname.includes('/login') ||
          pathname.includes('/colaborador') ||
          pathname.includes('/gestor') ||
          pathname.includes('/redefinir-senha');
        setShowLogin(isLoginUrl);
      } catch {}
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Global Role Mode: 'manager' (Visual requested in photo) vs 'employee'
  const [currentRole, setCurrentRole] = useState<'manager' | 'employee'>(() => {
    try {
      const saved = safeStorage.getItem('pontual_role');
      if (saved === 'manager' || saved === 'employee') return saved;
    } catch {}
    return 'manager';
  });

  const lastAppliedBrandSigRef = React.useRef<string>('');

  const applyCachedBrandingSync = (user: Employee) => {
    const userId = user?.id;
    if (!userId) return;
    const companyId = user.companyId || null;
    const isRhOrMaster = canEditTeamBranding(user);
    const isSectorManager = canEditManagerTeamBranding(user);
    const cachedIndividual = loadCachedCompanyBranding(userId);
    const cachedManagerTeam = isRhOrMaster
      ? null
      : isSectorManager
        ? loadCachedManagerTeamBranding(userId)
        : loadCachedUserInheritedManagerBranding(userId);
    const cachedCompany = companyId ? loadCachedTeamBranding(companyId) : null;
    const effective = resolveEffectiveBranding({
      individual: cachedIndividual,
      managerTeam: cachedManagerTeam,
      company: cachedCompany,
      userId,
    });
    const runtimeState = toBrandRuntimeState(effective.config);
    lastAppliedBrandSigRef.current = `${userId}:${effective.source}:${JSON.stringify(effective.config)}`;
    setManagerTeamBranding(cachedManagerTeam);
    setTeamBranding(cachedCompany);
    setCompanyBranding(effective.config);
    setBrandingSource(effective.source);
    setBranding(runtimeState, userId);
  };

  const handleLoginSuccess = (user: Employee, role: 'manager' | 'employee') => {
    applyCachedBrandingSync(user);
    setActiveEmployee(user);
    setCurrentRole(role);
    setEmployeeTab('overview');
    setIsAuthenticated(true);
  };

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [activeEmployee, setActiveEmployee] = useState<Employee>(() => {
    try {
      const savedUserStr = safeStorage.getItem('pontual_active_user');
      if (savedUserStr) {
        const parsed = JSON.parse(savedUserStr);
        const isRhParsed = parsed.isRh !== undefined ? parsed.isRh : (parsed.roleType === 'rh' || parsed.perfil === 'rh');
        const isColaborador = parsed.roleType === 'colaborador' || parsed.Tpo_Perfil === 'colaborador';
        const fullName = parsed.Nme_Colaborador || parsed.nome || parsed.name || (isColaborador ? 'Colaborador' : 'Gestor');
        return {
          id: parsed.Idf_Colaborador || parsed.id || `emp-${Date.now()}`,
          name: fullName,
          role: parsed.Tpo_Cargo || parsed.cargo || parsed.role || (isColaborador ? 'Colaborador' : 'Gestor Geral'),
          department: parsed.Des_Departamento || parsed.departamento || parsed.department || 'Geral',
          avatar: parsed.Des_Avatar_Url || parsed.avatar || (parsed.Eml_Corporativo || parsed.email ? `https://ui-avatars.com/api/?name=${encodeURIComponent(fullName)}&background=96183c&color=fff&size=150` : ''),
          email: parsed.Eml_Corporativo || parsed.email || '',
          phone: parsed.Num_Telefone || parsed.phone || '',
          standardHoursPerWeek: parsed.Num_Horas_Semanais || parsed.standardHoursPerWeek || 44,
          registrationId: parsed.Cod_Matricula || parsed.registrationId || (isRhParsed ? 'GST-0001' : 'COL-0001'),
          companyId: parsed.Idf_Empresa || parsed.companyId || undefined,
          isMasterManager: parsed.Flg_Gestor_Master !== undefined ? parsed.Flg_Gestor_Master : (parsed.isMasterManager || false),
          isRh: isRhParsed,
          roleType: parsed.roleType || (isRhParsed ? 'rh' : (parsed.Flg_Gestor_Master || parsed.perfil === 'gestor' || parsed.Tpo_Perfil === 'gestor' ? 'gestor' : 'colaborador')),
          companyCnpj: parsed.companyCnpj || undefined,
          managerIds: parsed.managerIds || [],
          contractType: parsed.contractType || parsed.Tpo_Regime_Contrato || parsed.Tpo_Contrato || undefined,
          contractStartDate: parsed.contractStartDate || parsed.Dta_Inicio_Contrato || undefined,
          contractEndDate: parsed.contractEndDate || parsed.Dta_Fim_Contrato || undefined,
          pjMonthlyHoursQuota: parsed.pjMonthlyHoursQuota || parsed.Num_Cota_Horas_Mensal || undefined,
          hourlyRate: parsed.hourlyRate !== undefined ? Number(parsed.hourlyRate) : (parsed.Vlr_Hora_Pj !== undefined ? Number(parsed.Vlr_Hora_Pj) : undefined)
        };
      }
    } catch {}
    return {
      id: '',
      name: 'Usuário',
      role: 'Colaborador',
      department: 'Geral',
      avatar: '',
      email: '',
      phone: '',
      standardHoursPerWeek: 44,
      roleType: 'colaborador'
    };
  });
  const [shifts, setShifts] = useState<Shift[]>([]);
  const activeManagerIdsKey = (activeEmployee?.managerIds || []).join(',');
  const [managerTeamBranding, setManagerTeamBranding] = useState<CompanyBrandingConfig | null>(() => {
    if (canEditTeamBranding(activeEmployee)) return null;
    if (canEditManagerTeamBranding(activeEmployee)) {
      return loadCachedManagerTeamBranding(activeEmployee?.id);
    }
    return loadCachedUserInheritedManagerBranding(activeEmployee?.id);
  });
  const [teamBranding, setTeamBranding] = useState<CompanyBrandingConfig | null>(() =>
    loadCachedTeamBranding(activeEmployee?.companyId)
  );
  const [companyBranding, setCompanyBranding] = useState<CompanyBrandingConfig>(() => {
    const cachedManagerTeam = canEditTeamBranding(activeEmployee)
      ? null
      : canEditManagerTeamBranding(activeEmployee)
        ? loadCachedManagerTeamBranding(activeEmployee?.id)
        : loadCachedUserInheritedManagerBranding(activeEmployee?.id);
    const effective = resolveEffectiveBranding({
      individual: loadCachedCompanyBranding(activeEmployee?.id),
      managerTeam: cachedManagerTeam,
      company: loadCachedTeamBranding(activeEmployee?.companyId),
      userId: activeEmployee?.id,
    });
    return effective.config;
  });
  const [brandingSource, setBrandingSource] = useState<BrandingSource>(() => {
    const cachedManagerTeam = canEditTeamBranding(activeEmployee)
      ? null
      : canEditManagerTeamBranding(activeEmployee)
        ? loadCachedManagerTeamBranding(activeEmployee?.id)
        : loadCachedUserInheritedManagerBranding(activeEmployee?.id);
    const effective = resolveEffectiveBranding({
      individual: loadCachedCompanyBranding(activeEmployee?.id),
      managerTeam: cachedManagerTeam,
      company: loadCachedTeamBranding(activeEmployee?.companyId),
      userId: activeEmployee?.id,
    });
    return effective.source;
  });

  // Hidratação síncrona do cache White Label antes da pintura (evita flash do Padrão Pontual)
  useLayoutEffect(() => {
    if (!isAuthenticated || !activeEmployee?.id) {
      lastAppliedBrandSigRef.current = '';
      clearBranding();
      setManagerTeamBranding(null);
      setTeamBranding(null);
      setBrandingSource('default');
      return;
    }

    const userId = activeEmployee.id;
    const companyId = activeEmployee.companyId || null;
    const isRhOrMaster = canEditTeamBranding(activeEmployee);
    const isSectorManager = canEditManagerTeamBranding(activeEmployee);
    const cachedIndividual = loadCachedCompanyBranding(userId);
    const cachedManagerTeam = isRhOrMaster
      ? null
      : isSectorManager
        ? loadCachedManagerTeamBranding(userId)
        : loadCachedUserInheritedManagerBranding(userId);
    const cachedCompany = companyId ? loadCachedTeamBranding(companyId) : null;
    const initialEffective = resolveEffectiveBranding({
      individual: cachedIndividual,
      managerTeam: cachedManagerTeam,
      company: cachedCompany,
      userId,
    });
    const initialSig = `${userId}:${initialEffective.source}:${JSON.stringify(initialEffective.config)}`;

    setManagerTeamBranding(cachedManagerTeam);
    setTeamBranding(cachedCompany);
    if (lastAppliedBrandSigRef.current !== initialSig) {
      lastAppliedBrandSigRef.current = initialSig;
      setCompanyBranding(initialEffective.config);
      setBrandingSource(initialEffective.source);
      setBranding(toBrandRuntimeState(initialEffective.config), userId);
    }
  }, [
    isAuthenticated,
    activeEmployee?.id,
    activeEmployee?.companyId,
    activeEmployee?.roleType,
    activeEmployee?.isRh,
    activeEmployee?.isMasterManager,
    activeManagerIdsKey,
    setBranding,
    clearBranding,
  ]);

  // Sincronização silenciosa em segundo plano com o Supabase (Opção C: Individual > Equipe > Empresa > Padrão)
  useEffect(() => {
    if (!isAuthenticated || !activeEmployee?.id) return;

    const userId = activeEmployee.id;
    const companyId = activeEmployee.companyId || null;
    const isRhOrMaster = canEditTeamBranding(activeEmployee);
    const isSectorManager = canEditManagerTeamBranding(activeEmployee);

    let cancelled = false;
    resolveUserBrandingSupabase({
      userId,
      companyId,
      isSectorManager,
      isRhOrMaster,
      managerIds: activeEmployee.managerIds,
    }).then((remote) => {
      if (cancelled) return;
      setManagerTeamBranding(remote.managerTeam);
      setTeamBranding(remote.company);
      const remoteSig = `${userId}:${remote.source}:${JSON.stringify(remote.config)}`;
      if (lastAppliedBrandSigRef.current !== remoteSig) {
        lastAppliedBrandSigRef.current = remoteSig;
        setCompanyBranding(remote.config);
        setBrandingSource(remote.source);
        setBranding(toBrandRuntimeState(remote.config), userId);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    isAuthenticated,
    activeEmployee?.id,
    activeEmployee?.companyId,
    activeEmployee?.roleType,
    activeEmployee?.isRh,
    activeEmployee?.isMasterManager,
    activeManagerIdsKey,
    setBranding,
  ]);

  const customHeaderBrandName = getCustomBrandHeaderName(branding?.appName);

  useEffect(() => {
    setHeaderLogoError(false);
  }, [isDark]);
  const [requests, setRequests] = useState<TimeOffRequest[]>([]);
  const [justifications, setJustifications] = useState<AbsenceJustification[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [reminders, setReminders] = useState<ManagerReminder[]>([]);
  const [pjReports, setPjReports] = useState<PjDeliverableReport[]>([]);
  const [timeBankMovements, setTimeBankMovements] = useState<TimeBankMovement[]>([]);
  const isRhUser = Boolean(activeEmployee?.isRh || activeEmployee?.roleType === 'rh' || activeEmployee?.isMasterManager);
  
  // Employee Tabs
  const [managerActiveTab, setManagerActiveTab] = useState<any>('orbit');
  const [employeeTab, setEmployeeTab] = useState<'overview' | 'pj_reports' | 'calendar' | 'trainings' | 'requests' | 'justifications' | 'chat'>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Sincronização e filtragem por empresa/gestor com o Supabase
  React.useEffect(() => {
    async function loadDataFromSupabase() {
      if (!isAuthenticated || !activeEmployee?.id) return;

      let currentEmp = activeEmployee;
      if (isUuid(activeEmployee.id) && !activeEmployee.companyId) {
        const fresh = await getColaboradorByIdSupabase(activeEmployee.id);
        if (fresh && fresh.companyId) {
          currentEmp = { ...activeEmployee, ...fresh };
          setActiveEmployee(currentEmp);
        }
      }

      try {
        const isRhUser = currentEmp.isRh || currentEmp.roleType === 'rh' || currentEmp.isMasterManager;
        const isSectorManager = (currentRole === 'manager' || currentEmp.roleType === 'gestor') && !isRhUser && currentRole !== 'employee';
        const filter = {
          companyId: currentEmp.companyId || undefined,
          gestorId: (isSectorManager && currentEmp.companyId) ? currentEmp.id : undefined
        };

        const dbEmployees = await getColaboradoresSupabase(filter);
        
        let finalEmployees: Employee[] = (dbEmployees && dbEmployees.length > 0) ? dbEmployees : [];
        if (currentRole === 'employee' && currentEmp && !isRhUser) {
          if (!finalEmployees.some(e => e.id === currentEmp.id || (e.email && currentEmp.email && e.email.toLowerCase() === currentEmp.email.toLowerCase()))) {
            finalEmployees = [currentEmp, ...finalEmployees];
          }
        }

        const meInDb = finalEmployees.find(e => e.id === currentEmp.id);
        if (meInDb) {
          currentEmp = { ...currentEmp, ...meInDb };
          setActiveEmployee(prev => ({
            ...prev,
            ...meInDb,
            managerIds: meInDb.managerIds?.length ? meInDb.managerIds : prev.managerIds,
            contractType: meInDb.contractType || prev.contractType,
            contractStartDate: meInDb.contractStartDate || prev.contractStartDate,
            contractEndDate: meInDb.contractEndDate || prev.contractEndDate,
            pjMonthlyHoursQuota: meInDb.monthlyHoursQuota || meInDb.pjMonthlyHoursQuota || prev.pjMonthlyHoursQuota,
            hourlyRate: meInDb.hourlyRate !== undefined ? meInDb.hourlyRate : prev.hourlyRate,
          }));
        }

        setEmployees(finalEmployees);

        // Busca turnos, lembretes, solicitações e justificativas em paralelo para evitar flash de estado intermediário
        const empIds = finalEmployees.map(e => e.id);
        const validScopeIds = empIds.filter(isUuid);

        const [dbShifts, dbReminders, dbRequests, dbJustifications, dbTimeBank] = await Promise.all([
          getShiftsSupabase(empIds),
          isRhUser && currentRole === 'manager'
            ? Promise.resolve([])
            : getRemindersSupabase({
                companyId: currentEmp.companyId,
                creatorId: currentEmp.id,
                visibleEmployeeIds: empIds
              }),
          validScopeIds.length > 0 ? getSolicitacoesSupabase(validScopeIds) : Promise.resolve([]),
          validScopeIds.length > 0 ? getJustificativasSupabase(validScopeIds) : Promise.resolve([]),
          validScopeIds.length > 0 ? getTimeBankMovementsSupabase(validScopeIds, currentEmp.companyId) : Promise.resolve([]),
        ]);

        const enrichedRequests = (dbRequests || []).map(r => {
          const emp = finalEmployees.find(e => e.id === r.employeeId)
            || (r.employeeId === currentEmp.id ? currentEmp : undefined);
          const targetEmp = finalEmployees.find(e => e.id === r.targetEmployeeId);
          return {
            ...r,
            employeeName: emp?.name || r.employeeName || 'Colaborador',
            employeeAvatar: emp?.avatar || r.employeeAvatar || '',
            targetEmployeeName: targetEmp?.name || r.targetEmployeeName || ''
          };
        });

        const enrichedJustifications = (dbJustifications || []).map(j => {
          const emp = finalEmployees.find(e => e.id === j.employeeId)
            || (j.employeeId === currentEmp.id ? currentEmp : undefined);
          return {
            ...j,
            employeeName: emp?.name || j.employeeName || 'Colaborador',
            employeeAvatar: emp?.avatar || j.employeeAvatar || ''
          };
        });

        setShifts(dbShifts || []);
        setReminders(dbReminders || []);
        setRequests(enrichedRequests);
        setJustifications(enrichedJustifications);
        setTimeBankMovements(dbTimeBank || []);

        const dbNotifications = await getNotificationsSupabase(currentEmp.id);
        setNotifications(dbNotifications || []);

        const dbPjReports = validScopeIds.length > 0
          ? await getPjReportsSupabase(validScopeIds)
          : [];
        const scopedPjReports = (dbPjReports || []).filter(r => empIds.includes(r.employeeId));
        setPjReports(scopedPjReports);

      } catch (err) {
        console.warn('Erro ao carregar dados do Supabase:', err);
      }
    }

    loadDataFromSupabase();
  }, [activeEmployee?.id, activeEmployee?.companyId, isAuthenticated]);

    // WebSocket Realtime para notificações em tempo real
    useEffect(() => {
      if (!activeEmployee?.id) return;
      const unsubscribe = subscribeNotificationsRealtime(activeEmployee.id, (newNotif) => {
        setNotifications(prev => {
          if (prev.some(n => n.id === newNotif.id)) return prev;
          return [newNotif, ...prev];
        });
        showToast(newNotif.title, newNotif.message, 'info');
        showPwaNotificationOrFallback({
          title: newNotif.title,
          body: newNotif.message,
          tag: newNotif.id,
        }).catch(() => undefined);
      });
      return () => unsubscribe();
    }, [activeEmployee?.id]);

    // Lembrete de Fechamento da Folha Mensal no Sino de Notificações para Gestores e RH
    useEffect(() => {
      if (!isAuthenticated || !activeEmployee) return;
      const isManagerOrRh = currentRole === 'manager' || activeEmployee.roleType === 'gestor' || activeEmployee.isRh || activeEmployee.role === 'Gestor' || activeEmployee.isMasterManager;
      if (!isManagerOrRh) return;

      const now = new Date();
      const currentDay = now.getDate();
      // Ativa na janela de fechamento (dia 25 em diante até o fim do mês, ou primeiros 3 dias do mês seguinte)
      if (currentDay < 25 && currentDay > 3) return;

      const monthNames = [
        'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
        'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
      ];
      const targetClosingDate = currentDay <= 3 ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : now;
      const monthName = monthNames[targetClosingDate.getMonth()];
      const targetYear = targetClosingDate.getFullYear();
      const closingNotifId = `monthly-closing-${targetYear}-${String(targetClosingDate.getMonth() + 1).padStart(2, '0')}`;

      setNotifications(prev => {
        if (prev.some(n => n.id === closingNotifId || n.title?.includes('Fechamento da Folha'))) {
          return prev;
        }
        const closingNotif: NotificationItem = {
          id: closingNotifId,
          title: `🗓️ Fechamento da Folha (${monthName}/${targetYear})`,
          message: `O mês de ${monthName} está no período de fechamento contábil. Acesse a aba de Relatórios no Painel de Gestão para exportar a planilha mensal consolidada em CSV.`,
          type: 'system',
          timestamp: 'Agora',
          read: false,
          actionRequired: true,
        };
        return [closingNotif, ...prev];
      });
    }, [currentRole, activeEmployee?.id, isAuthenticated]);

  // Modals state
  const [selectedShiftForDetail, setSelectedShiftForDetail] = useState<Shift | null>(null);
  const [selectedShiftTrainingInfo, setSelectedShiftTrainingInfo] = useState<ShiftTrainingInfo | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isSwapModalOpen, setIsSwapModalOpen] = useState(false);
  const [isJustificationModalOpen, setIsJustificationModalOpen] = useState(false);
  const [justificationPrefill, setJustificationPrefill] = useState<{ 
    shiftId?: string; 
    date?: string; 
    reason?: string; 
    type?: 'absence' | 'delay' | 'early_entry' | 'early_leave' | 'overtime' | 'forgetfulness';
    delayMinutes?: number;
  } | null>(null);
  const [editingRequest, setEditingRequest] = useState<TimeOffRequest | null>(null);
  const [editingJustification, setEditingJustification] = useState<AbsenceJustification | null>(null);

  const handleDeleteRequest = async (id: string) => {
    if (!window.confirm('Deseja realmente cancelar e excluir esta solicitação? Esta ação é definitiva.')) {
      return;
    }
    const target = requests.find(r => r.id === id);
    setRequests(prev => prev.filter(r => r.id !== id));
    await deleteSolicitacaoSupabase(id);
    if (target) {
      const label = target.type === 'swap' ? 'troca de turno' : getTimeOffTypeMeta(target.timeOffType).label;
      void logAuditEvent({
        actor: activeEmployee,
        module: 'aprovacoes',
        action: 'excluir',
        entityName: 'solicitacao',
        entityId: id,
        targetName: target.employeeName || 'Colaborador',
        summary: `Excluiu solicitação de ${label} (${target.type === 'swap' ? target.date : formatTimeOffPeriodBR(target.date, target.endDate)}) de ${target.employeeName || 'colaborador'}.`,
        before: {
          tipo: label,
          data: target.date,
          endDate: target.endDate || null,
          status: target.status,
          motivo: target.reason || null,
        },
      });
    }
    showToast('Solicitação excluída', 'A sua solicitação foi removida com sucesso.', 'info');
  };

  const handleUpdateRequest = async (id: string, updates: Partial<TimeOffRequest>) => {
    if (updates.type === 'swap' && updates.targetEmployeeId) {
      const targetColab = employees.find(e => e.id === updates.targetEmployeeId);
      const myDept = (activeEmployee.department || '').trim().toLowerCase();
      const theirDept = (targetColab?.department || '').trim().toLowerCase();
      if (!targetColab || !myDept || !theirDept || myDept !== theirDept) {
        showToast('Setor Diferente', 'Só é permitido solicitar troca de turno com colegas do mesmo setor.', 'error');
        return;
      }
    }
    const existing = requests.find(r => r.id === id);
    setRequests(prev => prev.map(r => r.id === id ? { ...r, ...updates } : r));
    await updateSolicitacaoSupabase(id, updates);
    if (existing) {
      void logAuditEvent({
        actor: activeEmployee,
        module: 'aprovacoes',
        action: 'editar',
        entityName: 'solicitacao',
        entityId: id,
        targetName: existing.employeeName || activeEmployee.name,
        summary: `Editou solicitação de ${existing.type === 'swap' ? 'troca de turno' : getTimeOffTypeMeta(updates.timeOffType || existing.timeOffType).label} (${formatTimeOffPeriodBR(updates.date || existing.date, updates.endDate || existing.endDate)}).`,
        before: {
          data: existing.date,
          endDate: existing.endDate || null,
          timeOffType: existing.timeOffType || null,
          reason: existing.reason || null,
        },
        after: {
          data: updates.date ?? existing.date,
          endDate: updates.endDate ?? existing.endDate ?? null,
          timeOffType: updates.timeOffType ?? existing.timeOffType ?? null,
          reason: updates.reason ?? existing.reason ?? null,
        },
      });
    }
    setEditingRequest(null);
    setIsSwapModalOpen(false);
    showToast('Solicitação atualizada', 'As alterações foram salvas com sucesso.', 'success');
  };

  const handleDeleteJustification = async (id: string) => {
    if (!window.confirm('Deseja realmente excluir este atestado/justificativa? Esta ação é definitiva.')) {
      return;
    }
    const target = justifications.find(j => j.id === id);
    setJustifications(prev => prev.filter(j => j.id !== id));
    await deleteJustificativaSupabase(id);
    if (target) {
      void logAuditEvent({
        actor: activeEmployee,
        module: 'aprovacoes',
        action: 'excluir',
        entityName: 'justificativa',
        entityId: id,
        targetName: target.employeeName || 'Colaborador',
        summary: `Excluiu justificativa/atestado de ${target.employeeName || 'colaborador'} referente a ${target.date}.`,
        before: {
          data: target.date,
          status: target.status,
          reason: target.reason || null,
        },
      });
    }
    showToast('Atestado excluído', 'O atestado foi removido com sucesso.', 'info');
  };

  const handleUpdateJustification = async (id: string, updates: Partial<AbsenceJustification>) => {
    setJustifications(prev => prev.map(j => j.id === id ? { ...j, ...updates } : j));
    await updateJustificativaSupabase(id, updates);
    setEditingJustification(null);
    setIsJustificationModalOpen(false);
    showToast('Atestado atualizado', 'As alterações do atestado foram salvas.', 'success');
  };

  const handleOpenJustificationModal = (
    shiftId?: string, 
    date?: string, 
    type: 'absence' | 'delay' | 'early_entry' | 'early_leave' | 'overtime' | 'forgetfulness' = 'absence', 
    delayMinutes?: number,
    reason?: string
  ) => {
    setJustificationPrefill({ shiftId, date, reason, type, delayMinutes });
    setIsJustificationModalOpen(true);
  };
  const [isNotificationsModalOpen, setIsNotificationsModalOpen] = useState(false);
  const [isChatModalOpen, setIsChatModalOpen] = useState(false);
  const [isManagerRequestsModalOpen, setIsManagerRequestsModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isChatViewActive, setIsChatViewActive] = useState(false);

  const { unreadCount: unreadChatCount, resetUnreadCount: resetUnreadChatCount } = useUnreadChatCount({
    activeEmployee,
    isChatOpen: isChatModalOpen || isChatViewActive || (currentRole === 'employee' && employeeTab === 'chat'),
  });

  // Abre o Chat ou Treinamentos automaticamente ao acessar deep link (?open=chat / ?open=trainings) ou clicar em notificação Web Push
  React.useEffect(() => {
    if (typeof window === 'undefined' || !isAuthenticated) return;

    const openChatScreen = () => {
      if (currentRole === 'manager') {
        setManagerActiveTab('chat');
      } else {
        setEmployeeTab('chat');
      }
      resetUnreadChatCount();
    };

    const openTrainingsScreen = () => {
      if (currentRole === 'manager') {
        setManagerActiveTab('treinamentos');
      } else {
        setEmployeeTab('trainings');
      }
    };

    try {
      const currentUrl = new URL(window.location.href);
      const openParam = currentUrl.searchParams.get('open');
      if (openParam === 'chat' || openParam === 'trainings') {
        if (openParam === 'chat') {
          openChatScreen();
        } else {
          openTrainingsScreen();
        }
        currentUrl.searchParams.delete('open');
        const cleanSearch = currentUrl.searchParams.toString();
        const cleanUrl = `${currentUrl.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${currentUrl.hash}`;
        window.history.replaceState({}, '', cleanUrl);
      }
    } catch {}

    if (!('serviceWorker' in navigator)) return;

    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'PONTUAL_NOTIFICATION_CLICK') return;
      const targetUrl = String(event.data?.data?.url || '');
      if (targetUrl.includes('open=chat')) {
        openChatScreen();
      } else if (targetUrl.includes('open=trainings')) {
        openTrainingsScreen();
      }
    };

    navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
    };
  }, [isAuthenticated, currentRole, resetUnreadChatCount]);

  const lastSyncedPushEmployeeRef = React.useRef<string>('');

  // Mantém a inscrição Web Push já existente sincronizada com o usuário autenticado
  React.useEffect(() => {
    if (!isAuthenticated || !activeEmployee?.id || !isUuid(activeEmployee.id)) {
      if (!isAuthenticated) {
        lastSyncedPushEmployeeRef.current = '';
      }
      return;
    }

    if (lastSyncedPushEmployeeRef.current === activeEmployee.id) {
      return;
    }

    lastSyncedPushEmployeeRef.current = activeEmployee.id;
    void syncExistingWebPushSubscription();
  }, [isAuthenticated, activeEmployee?.id]);

  // Restaura sessão persistida via cookie HttpOnly ("Manter conectado") ou valida sessão ativa no servidor
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;

    const urlParams = new URLSearchParams(window.location.search);
    const isResetOrFirstAccess =
      urlParams.get('primeiro_acesso') === 'true' ||
      urlParams.get('reset') === 'true' ||
      urlParams.get('type') === 'recovery' ||
      Boolean(urlParams.get('token')) ||
      window.location.pathname.includes('/redefinir-senha');
    const isFileProtocol =
      window.location.protocol === 'file:' ||
      !window.location.origin ||
      window.location.origin === 'null';
    const hasLocalUser = Boolean(safeStorage.getItem('pontual_active_user'));

    const plan = shouldRestoreServerSession({
      isResetOrFirstAccess,
      isFileProtocol,
      hasLocalUser,
    });

    if (!plan.shouldCallMe) return;

    (async () => {
      let bearerToken = safeStorage.getItem('pontual_auth_token');
      if (!bearerToken) {
        try {
          const { data } = await supabase.auth.getSession();
          bearerToken = data?.session?.access_token || null;
        } catch {}
      }

      const result = await fetchCurrentSessionFromServer(bearerToken);
      if (cancelled) return;

      if (result.status === 'ok') {
        if (plan.mode === 'restore_cookie') {
          if (!shouldAcceptCookieRestore({ serverRememberMe: result.rememberMe })) {
            return;
          }
          safeStorage.setSessionPersistence(true);
          const { employee, systemRole, storageRecord } = mapServerColaboradorToSession(
            result.colaborador
          );

          let enrichedEmployee = employee;
          try {
            const detailed = await getColaboradorByIdSupabase(employee.id);
            if (detailed) {
              enrichedEmployee = {
                ...employee,
                ...detailed,
                companyCnpj: detailed.companyCnpj || employee.companyCnpj,
              };
            }
          } catch {}
          if (cancelled) return;

          if (result.token) {
            safeStorage.setItem('pontual_auth_token', result.token);
          }
          safeStorage.setItem('pontual_role', systemRole);
          safeStorage.setItem(
            'pontual_active_user',
            JSON.stringify({ ...storageRecord, ...enrichedEmployee })
          );

          setActiveEmployee(enrichedEmployee);
          setCurrentRole(systemRole);
          setIsAuthenticated(true);
        } else if (plan.mode === 'verify_existing') {
          if (result.rememberMe) {
            safeStorage.setSessionPersistence(true);
          }
          if (result.token) {
            safeStorage.setItem('pontual_auth_token', result.token);
          }
        }
        return;
      }

      if (
        result.status === 'unauthorized' &&
        plan.mode === 'verify_existing' &&
        shouldInvalidateSessionOnMeResponse({
          httpStatus: result.httpStatus,
          hasAuthCredential: Boolean(bearerToken),
        })
      ) {
        safeStorage.clearSession();
        supabase.auth.signOut().catch(() => {});
        setIsAuthenticated(false);
        setShowLogin(true);
        setAuthFeedback({
          message: 'Sua sessão expirou. Faça login novamente.',
          type: 'warning',
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Monitora autenticação via Google Workspace (OAuth redirect)
  React.useEffect(() => {
    const handleGoogleSession = async (session: any, isExplicitOAuthLogin: boolean = false) => {
      if (!session?.user?.email) return;

      const isOAuthRedirect = isExplicitOAuthLogin || (
        typeof window !== 'undefined' && (
          window.location.hash.includes('access_token') ||
          window.location.hash.includes('id_token') ||
          window.location.search.includes('code=') ||
          safeStorage.getItem('pontual_oauth_in_progress') === 'true'
        )
      );

      // Limpa a flag temporária de oauth em progresso
      safeStorage.removeItem('pontual_oauth_in_progress');

      const hasActiveSession = !!safeStorage.getItem('pontual_active_user');

      // Se NÃO for retorno explícito de login OAuth e o usuário NÃO estiver previamente autenticado:
      // NÃO efetua auto-login no F5 ou ao abrir o link! Permanece na tela de login.
      if (!isOAuthRedirect && !hasActiveSession) {
        return;
      }

      // Se já houver usuário ativo no storage e não for retorno explícito de login OAuth:
      // não sobrescreve a sessão ativa após F5 com conta de sessão antiga do Supabase
      if (hasActiveSession && !isOAuthRedirect) {
        try {
          const savedUserStr = safeStorage.getItem('pontual_active_user');
          if (savedUserStr) {
            const parsed = JSON.parse(savedUserStr);
            const currentEmail = parsed.email || parsed.Eml_Corporativo;
            if (currentEmail && currentEmail.toLowerCase() !== session.user.email.toLowerCase()) {
              return;
            }
          }
        } catch {}
      }

      const googleMeta = session.user.user_metadata || {};
      const googlePicture = googleMeta.avatar_url || googleMeta.picture;
      const googleName = googleMeta.full_name || googleMeta.name || session.user.email.split('@')[0];

      if (googlePicture) {
        safeStorage.setItem('pontual_google_avatar', googlePicture);
      }

      const emp = await syncGoogleUserWithSupabase({
        email: session.user.email,
        name: googleName,
        picture: googlePicture,
        roleHint: currentRole
      });

      // Se a conta Google NÃO estiver previamente cadastrada no sistema:
      if (!emp) {
        await supabase.auth.signOut();
        safeStorage.removeItem('pontual_active_user');
        safeStorage.removeItem('pontual_role');
        setIsAuthenticated(false);

        const unauthorizedMsg = `A conta Google (${session.user.email}) não possui cadastro no sistema Pontual. Solicite ao gestor o seu cadastro prévio.`;
        setAuthFeedback({
          message: unauthorizedMsg,
          type: 'error'
        });

        showToast(
          'Acesso Não Autorizado',
          unauthorizedMsg,
          'error'
        );

        if (typeof window !== 'undefined' && window.location.hash && window.location.hash.includes('access_token')) {
          window.history.replaceState(null, '', window.location.pathname);
        }
        return;
      }

      const isManager = Boolean(
        emp.isMasterManager || emp.isRh || emp.roleType === 'gestor' || emp.roleType === 'rh'
      );
      const systemRole: 'manager' | 'employee' = isManager ? 'manager' : 'employee';

      safeStorage.setItem('pontual_role', systemRole);
      safeStorage.setItem('pontual_active_user', JSON.stringify({
        Idf_Colaborador: emp.id,
        Nme_Colaborador: emp.name,
        Eml_Corporativo: emp.email,
        Tpo_Perfil: emp.roleType || (isManager ? 'gestor' : 'colaborador'),
        Tpo_Cargo: emp.role,
        Des_Departamento: emp.department,
        Des_Avatar_Url: emp.avatar,
        Cod_Matricula: emp.registrationId,
        Flg_Gestor_Master: emp.isMasterManager,
        Flg_Ativo: true,
        Idf_Empresa: emp.companyId,
        companyId: emp.companyId,
        isRh: emp.isRh,
        roleType: emp.roleType,
        contractType: emp.contractType,
        contractStartDate: emp.contractStartDate,
        contractEndDate: emp.contractEndDate,
        pjMonthlyHoursQuota: emp.monthlyHoursQuota,
        hourlyRate: emp.hourlyRate
      }));

      setActiveEmployee(emp);
      setCurrentRole(systemRole);
      setIsAuthenticated(true);
      // Toast de bem-vindo removido

      // Limpa a URL caso contenha hash de autenticação do Supabase
      if (typeof window !== 'undefined' && window.location.hash && window.location.hash.includes('access_token')) {
        window.history.replaceState(null, '', window.location.pathname);
      }
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      const isOAuthRedirect = typeof window !== 'undefined' && (
        window.location.hash.includes('access_token') || 
        window.location.hash.includes('id_token') ||
        window.location.search.includes('code=') ||
        safeStorage.getItem('pontual_oauth_in_progress') === 'true'
      );
      const hasActiveSession = !!safeStorage.getItem('pontual_active_user');

      if (session && (isOAuthRedirect || hasActiveSession)) {
        handleGoogleSession(session, isOAuthRedirect);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if ((event === 'SIGNED_IN' || event === 'USER_UPDATED') && session?.user?.email) {
        await handleGoogleSession(session, true);
      }
    });

    return () => {
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  // Atualiza foto de perfil em todo o sistema
  const handleUpdateAvatar = (newAvatarUrl: string) => {
    setActiveEmployee(prev => ({
      ...prev,
      avatar: newAvatarUrl
    }));
    setEmployees(prev => prev.map(e => e.id === activeEmployee.id ? { ...e, avatar: newAvatarUrl } : e));
    showToast('Foto Atualizada', 'Sua foto de perfil foi alterada com sucesso.', 'success');
  };

  // Apaga uma notificação específica
  const handleDeleteNotification = async (notifId: string) => {
    setNotifications(prev => prev.filter(n => n.id !== notifId));
    await deleteNotificationSupabase(notifId);
  };

  // Apaga todas as notificações do usuário ativo
  const handleClearAllNotifications = async () => {
    if (notifications.length === 0) return;
    setNotifications([]);
    if (activeEmployee?.id) {
      await clearAllNotificationsSupabase(activeEmployee.id);
    }
    showToast('Notificações Apagadas', 'Todas as notificações foram removidas com sucesso.', 'info');
  };

  // Retorna à tela inicial / painel ao clicar no logotipo Pontual
  const handleNavigateHome = () => {
    setIsProfileModalOpen(false);
    setIsChatModalOpen(false);
    setIsNotificationsModalOpen(false);
    setIsManagerRequestsModalOpen(false);
    setIsSwapModalOpen(false);
    setIsDetailModalOpen(false);
    setEmployeeTab('overview');
    setManagerActiveTab('orbit');
  };

  // Floating Halo Toast Notification
  const showToast = (title: string, message: string, type: 'success' | 'info' | 'error' = 'success') => {
    const rimVariant: RimVariant = type === 'error' ? 'destructive' : type === 'success' ? 'success' : 'default';
    showPolishedToast({
      id: 'pontual-toast',
      title,
      description: message,
      rimVariant,
      politeness: type === 'error' ? 'alert' : 'status',
      closeButton: true,
      duration: 5000,
    });
  };



  // Check-In / Check-Out handler for employee (server-first para timestamp e geofence oficiais)
  const handleCheckIn = async (
    shiftId: string,
    locationData: {
      address: string;
      gpsValidated: boolean;
      latitude?: number;
      longitude?: number;
      accuracy?: number;
      distanceMeters?: number;
      reportedWorkplace?: string;
    },
    punchType: 'entrada' | 'saida' = 'entrada',
    notesOrReason?: string,
    simulatedTime?: string
  ): Promise<string> => {
    const now = new Date();
    const targetShift = shifts.find(s => s.id === shiftId);

    // Envia ponto primeiro para o backend calcular timestamp, Haversine geofence e status oficial (ou obtém timestamp oficial do banco no fallback)
    const serverRes = await registerPunchSupabase(shiftId, activeEmployee.id, locationData, punchType);
    if (serverRes.fromServer && !serverRes.ok) {
      showToast('Erro ao registrar ponto', serverRes.error || 'Não foi possível validar o registro no servidor.', 'error');
      return '';
    }

    const officialTimestamp = (!simulatedTime && serverRes.serverTimestamp) ? serverRes.serverTimestamp : now.toISOString();
    const timeStr = simulatedTime || serverRes.serverTimeHHMM || `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const officialGpsValidated = typeof serverRes.gpsValidated === 'boolean' ? serverRes.gpsValidated : locationData.gpsValidated;
    const officialDistanceMeters = serverRes.distanceMeters ?? locationData.distanceMeters;

    // Avaliação de tolerância conforme Art. 58 § 1º CLT (usando horário oficial retornado pelo servidor)
    let punchAttendanceStatus: 'present' | 'late' = serverRes.attendanceStatus || 'present';
    let lateDiffMinutes = 0;
    let earlyEntryDiffMinutes = 0;
    let overtimeDiffMinutes = 0;
    let earlyLeaveDiffMinutes = 0;

    if (punchType === 'entrada' && targetShift?.startTime) {
      const tol = evaluatePunchTolerance(targetShift.startTime, timeStr, 'entrada', 10);
      if (serverRes.attendanceStatus === 'late' || tol.isLate) {
        punchAttendanceStatus = 'late';
        lateDiffMinutes = tol.diffMinutes;
      } else if (tol.isEarly) {
        earlyEntryDiffMinutes = tol.diffMinutes;
      }
    } else if (punchType === 'saida' && targetShift?.endTime) {
      const tol = evaluatePunchTolerance(targetShift.endTime, timeStr, 'saida', 10);
      if (tol.isOvertime) {
        overtimeDiffMinutes = tol.diffMinutes;
      } else if (tol.isEarlyLeave) {
        earlyLeaveDiffMinutes = tol.diffMinutes;
      }
    }

    if (punchType === 'entrada' && !serverRes.fromServer) {
      updateShiftAttendanceStatusSupabase(shiftId, punchAttendanceStatus);
    }

    const isForgetfulness = notesOrReason?.toLowerCase().includes('esqueci') || notesOrReason?.toLowerCase().includes('esquecimento');

    if (targetShift) {
      if (punchType === 'saida') {
        let updatedNotes = (targetShift.notes || '')
          .replace(/\|?\s*\[(HE|Esquecimento de Sa[íi]da|Sa[íi]da Antecipada|Justificativa Sa[íi]da Antecipada)[^\]]*\]/gi, '')
          .replace(/^\s*\|\s*|\s*\|\s*$/g, '')
          .trim();
        if (overtimeDiffMinutes > 0) {
          const heTag = isForgetfulness
            ? `[Esquecimento de Saída: Saída real no horário previsto (${targetShift.endTime || '15:20'}) - Batida às ${timeStr}]`
            : `[HE +${overtimeDiffMinutes}m: ${notesOrReason || 'Aguardando justificativa'}]`;
          updatedNotes = updatedNotes ? `${updatedNotes} | ${heTag}` : heTag;
        } else if (earlyLeaveDiffMinutes > 0) {
          const earlyLeaveTag = `[Saída Antecipada ${earlyLeaveDiffMinutes}m: ${notesOrReason || 'Aguardando justificativa'}]`;
          updatedNotes = updatedNotes ? `${updatedNotes} | ${earlyLeaveTag}` : earlyLeaveTag;
        }
        const updatedShift = {
          ...targetShift,
          checkOutTime: timeStr,
          notes: updatedNotes,
          checkOutLocation: {
            latitude: locationData.latitude,
            longitude: locationData.longitude,
            address: locationData.address,
            gpsValidated: officialGpsValidated,
            accuracy: locationData.accuracy,
            distanceMeters: officialDistanceMeters,
            reportedWorkplace: locationData.reportedWorkplace,
            timestamp: officialTimestamp,
          }
        };
        setShifts(prev => prev.map(s => s.id === shiftId ? updatedShift : s));
        if (updatedNotes !== (targetShift.notes || '')) {
          updateShiftSupabase(updatedShift);
        }
      } else {
        let updatedNotes = (targetShift.notes || '')
          .replace(/\|?\s*\[(Atraso|Entrada Antecipada|Justificativa Atraso|Justificativa Entrada Antecipada)[^\]]*\]/gi, '')
          .replace(/^\s*\|\s*|\s*\|\s*$/g, '')
          .trim();
        if (lateDiffMinutes > 0) {
          const lateTag = isForgetfulness
            ? `[Esquecimento de Entrada: Chegada real no horário previsto (${targetShift.startTime || '08:00'}) - Batida às ${timeStr}]`
            : `[Atraso ${lateDiffMinutes}m: ${notesOrReason || 'Aguardando justificativa'}]`;
          updatedNotes = updatedNotes ? `${updatedNotes} | ${lateTag}` : lateTag;
        } else if (earlyEntryDiffMinutes > 0) {
          const earlyEntryTag = `[Entrada Antecipada ${earlyEntryDiffMinutes}m: ${notesOrReason || 'Aguardando justificativa'}]`;
          updatedNotes = updatedNotes ? `${updatedNotes} | ${earlyEntryTag}` : earlyEntryTag;
        }
        const updatedShift = {
          ...targetShift,
          attendanceStatus: punchAttendanceStatus,
          checkInTime: timeStr,
          notes: updatedNotes,
          checkInLocation: {
            latitude: locationData.latitude,
            longitude: locationData.longitude,
            address: locationData.address,
            gpsValidated: officialGpsValidated,
            accuracy: locationData.accuracy,
            distanceMeters: officialDistanceMeters,
            reportedWorkplace: locationData.reportedWorkplace,
            timestamp: officialTimestamp,
          }
        };
        setShifts(prev => prev.map(s => s.id === shiftId ? updatedShift : s));
        if (updatedNotes !== (targetShift.notes || '')) {
          updateShiftSupabase(updatedShift);
        }
      }
    }

    // Mensagem contextual para o colaborador
    let statusMsg = 'GPS Validado no Posto';
    if (locationData.reportedWorkplace) {
      statusMsg = `Posto declarado: ${locationData.reportedWorkplace}`;
    } else if (!officialGpsValidated && officialDistanceMeters) {
      statusMsg = `Aviso: Ponto registrado a ${officialDistanceMeters}m do posto alocado`;
    } else if (!officialGpsValidated) {
      statusMsg = 'Aviso: Localização GPS não validada';
    }

    const isExit = punchType === 'saida';
    let notifTitle = isExit
      ? (officialGpsValidated ? 'Saída Registrada com Sucesso!' : 'Saída Registrada (Aviso de Perímetro)')
      : (officialGpsValidated ? 'Entrada Registrada com Sucesso!' : 'Entrada Registrada (Aviso de Perímetro)');
    
    if (punchType === 'entrada' && lateDiffMinutes > 0) {
      notifTitle = `Entrada Registrada (Atraso de ${lateDiffMinutes} min)`;
    } else if (punchType === 'entrada' && earlyEntryDiffMinutes > 0) {
      notifTitle = `Entrada Antecipada (-${earlyEntryDiffMinutes} min)`;
    } else if (punchType === 'saida' && overtimeDiffMinutes > 0) {
      notifTitle = isForgetfulness
        ? `Saída Registrada (Ajuste de Esquecimento de Ponto)`
        : `Saída Registrada (Hora Extra: +${overtimeDiffMinutes} min)`;
    } else if (punchType === 'saida' && earlyLeaveDiffMinutes > 0) {
      notifTitle = `Saída Antecipada (-${earlyLeaveDiffMinutes} min)`;
    }

    const newNotif: NotificationItem = {
      id: `notif-${Date.now()}`,
      title: notifTitle,
      message: `${isExit ? 'Saída' : 'Presença'} confirmada às ${timeStr} (${statusMsg}). Local: ${locationData.address}`,
      type: 'system',
      timestamp: 'Agora',
      read: false,
    };
    setNotifications(prev => [newNotif, ...prev]);

    // Localiza somente os gestores operacionais do colaborador (exclui RH/Master)
    const managers = resolveOperationalManagerRecipients(activeEmployee, employees);

    // Alerta gestor em caso de atraso
    if (punchType === 'entrada' && lateDiffMinutes > 0) {
      managers.forEach(mgr => {
        createNotificationSupabase({
          targetEmployeeId: mgr.id,
          title: 'Alerta de Atraso de Ponto',
          message: `${activeEmployee.name} iniciou o turno com ${lateDiffMinutes} min de atraso às ${timeStr} (previsto: ${targetShift?.startTime || '08:00'}).${notesOrReason ? ` Motivo: "${notesOrReason}".` : ''}`,
          type: 'system',
          actionRequired: true,
        });
      });
    }

    // Alerta gestor em caso de entrada antecipada (> 10 min)
    if (punchType === 'entrada' && earlyEntryDiffMinutes > 0) {
      managers.forEach(mgr => {
        createNotificationSupabase({
          targetEmployeeId: mgr.id,
          title: 'Alerta de Entrada Antecipada',
          message: `${activeEmployee.name} registrou entrada ${earlyEntryDiffMinutes} min antes do horário às ${timeStr} (previsto: ${targetShift?.startTime || '08:00'}).${notesOrReason ? ` Motivo: "${notesOrReason}".` : ''}`,
          type: 'system',
          actionRequired: true,
        });
      });
    }

    // Alerta gestor em caso de saída após o horário (hora extra ou esquecimento)
    if (punchType === 'saida' && overtimeDiffMinutes > 0) {
      managers.forEach(mgr => {
        createNotificationSupabase({
          targetEmployeeId: mgr.id,
          title: isForgetfulness ? 'Registro de Ponto: Ajuste de Esquecimento' : 'Alerta de Hora Extra / Saída Fora do Horário',
          message: isForgetfulness
            ? `${activeEmployee.name} registrou a saída às ${timeStr} informando esquecimento de batida e encerramento efetivo no horário previsto (${targetShift?.endTime || '15:20'}). Ponto gravado para auditoria (Portaria 671 MTE).`
            : `${activeEmployee.name} registrou saída às ${timeStr} (+${overtimeDiffMinutes} min após o término previsto às ${targetShift?.endTime || '17:00'}). Motivo informado: "${notesOrReason || 'Permanência após o expediente'}". Requer homologação do gestor em Aprovações & Faltas (Banco de Horas ou Folha).`,
          type: isForgetfulness ? 'system' : 'approval',
          actionRequired: !isForgetfulness,
        });
      });
    }

    // Alerta gestor em caso de saída antecipada (> 10 min antes do término)
    if (punchType === 'saida' && earlyLeaveDiffMinutes > 0) {
      managers.forEach(mgr => {
        createNotificationSupabase({
          targetEmployeeId: mgr.id,
          title: 'Alerta de Saída Antecipada',
          message: `${activeEmployee.name} registrou saída antecipada às ${timeStr} (-${earlyLeaveDiffMinutes} min antes do término previsto às ${targetShift?.endTime || '17:00'}).${notesOrReason ? ` Motivo: "${notesOrReason}".` : ''}`,
          type: 'approval',
          actionRequired: true,
        });
      });
    }

    return timeStr;
  };

  const handleUpdateEmployee = async (updated: Employee) => {
    const prevEmp = employees.find(e => e.id === updated.id);
    setEmployees(prev => prev.map(e => e.id === updated.id ? updated : e));
    if (activeEmployee?.id === updated.id) {
      setActiveEmployee(updated);
    }
    try {
      await updateColaboradorSupabase(updated);
    } catch (err) {
      console.warn('Erro ao atualizar no Supabase:', err);
    }
    if (prevEmp) {
      const diff = buildEmployeeUpdateDiff(prevEmp, updated, employees);
      if (diff.changed) {
        void logAuditEvent({
          actor: activeEmployee,
          module: 'equipe',
          action: 'editar',
          entityName: 'colaborador',
          entityId: updated.id,
          targetName: updated.name || prevEmp.name,
          summary: diff.summary,
          before: diff.before,
          after: diff.after,
        });
      }
    }
    showToast('Cadastro Atualizado', `Informações de ${updated.name} foram salvas.`, 'success');
  };

  const handleUpdateEmployeesBatch = async (
    updates: Employee[],
    toastInfo?: { title: string; description: string }
  ) => {
    if (!updates || updates.length === 0) return;
    const updatesById = new Map(updates.map(u => [u.id, u]));
    setEmployees(prev => prev.map(e => updatesById.get(e.id) || e));
    if (activeEmployee?.id && updatesById.has(activeEmployee.id)) {
      setActiveEmployee(updatesById.get(activeEmployee.id)!);
    }
    try {
      await Promise.all(updates.map(u => updateColaboradorSupabase(u)));
    } catch (err) {
      console.warn('Erro ao atualizar colaboradores em lote no Supabase:', err);
    }
    if (toastInfo) {
      showToast(toastInfo.title, toastInfo.description, 'success');
    } else {
      showToast('Equipes Atualizadas', `${updates.length} colaborador(es) atualizado(s) com sucesso.`, 'success');
    }
  };

  const handleDeactivateEmployee = async (employeeId: string) => {
    const target = employees.find(e => e.id === employeeId);
    const isGlobalInactivation = Boolean(activeEmployee?.isMasterManager);
    setEmployees(prev => prev.filter(e => e.id !== employeeId));
    setShifts(prev => prev.filter(s => s.employeeId !== employeeId));
    try {
      await deactivateColaboradorSupabase(employeeId, activeEmployee?.id, activeEmployee?.isMasterManager);
    } catch (err) {
      console.warn('Erro ao inativar no Supabase:', err);
    }
    void logAuditEvent({
      actor: activeEmployee,
      module: 'equipe',
      action: isGlobalInactivation ? 'inativar' : 'desvincular',
      entityName: 'colaborador',
      entityId: employeeId,
      targetName: target?.name || 'Colaborador',
      summary: isGlobalInactivation
        ? `Inativou o colaborador ${target?.name || employeeId} na empresa.`
        : `Desvinculou ${target?.name || employeeId} da própria equipe.`,
      before: target
        ? {
            nome: target.name,
            cargo: target.role,
            departamento: target.department,
            contrato: target.contractType || 'CLT',
            perfil: target.roleType || 'colaborador',
          }
        : null,
    });
    showToast('Colaborador Desativado', `${target?.name || 'O colaborador'} foi inativado e removido das escalas ativas.`, 'info');
  };

  // Submit swap or time-off request
  const handleSubmitRequest = async (req: Partial<TimeOffRequest>) => {
    if ((req.type || 'swap') === 'swap' && req.targetEmployeeId) {
      const targetColab = employees.find(e => e.id === req.targetEmployeeId);
      const myDept = (activeEmployee.department || '').trim().toLowerCase();
      const theirDept = (targetColab?.department || '').trim().toLowerCase();
      if (!targetColab || !myDept || !theirDept || myDept !== theirDept) {
        showToast('Setor Diferente', 'Só é permitido solicitar troca de turno com colegas do mesmo setor.', 'error');
        return;
      }
    }
    const tempId = `req-${Date.now()}`;
    const timeOffCategory = req.type === 'time_off' ? resolveTimeOffCategory(req.timeOffType) : undefined;
    const finalEndDate = req.type === 'time_off' ? (req.endDate || req.date || getTodayDateString()) : undefined;
    const daysCount = req.type === 'time_off'
      ? Math.max(1, req.daysCount || calculateInclusiveDays(req.date || getTodayDateString(), finalEndDate))
      : undefined;

    const newRequest: TimeOffRequest = {
      id: tempId,
      employeeId: activeEmployee.id,
      employeeName: activeEmployee.name,
      employeeAvatar: activeEmployee.avatar,
      type: req.type || 'time_off',
      date: req.date || getTodayDateString(),
      endDate: finalEndDate,
      timeOffType: timeOffCategory,
      daysCount,
      documentName: req.documentName,
      documentType: req.documentType,
      documentUrl: req.documentUrl,
      shiftId: req.shiftId,
      shiftStartTime: req.shiftStartTime,
      shiftEndTime: req.shiftEndTime,
      targetEmployeeId: req.targetEmployeeId,
      targetEmployeeName: req.targetEmployeeName,
      reason: req.reason || '',
      status: 'pending',
      createdAt: 'Hoje às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    };

    setRequests(prev => [newRequest, ...prev]);
    setEmployeeTab('requests');

    try {
      const saved = await createSolicitacaoSupabase(req, activeEmployee);
      if (saved) {
        setRequests(prev => prev.map(r => r.id === tempId ? { ...saved, employeeName: activeEmployee.name, employeeAvatar: activeEmployee.avatar } : r));
      }

      if (req.type === 'swap' && req.targetEmployeeId) {
        // Notifica o colega substituto para que ele aceite ou recuse a proposta
        await createNotificationSupabase({
          targetEmployeeId: req.targetEmployeeId,
          title: 'Proposta de Troca de Turno Recebida',
          message: `${activeEmployee.name} enviou uma proposta para você assumir a escala do dia ${req.date || ''}. Abra a aba 'Solicitações' para aceitar ou recusar.`,
          type: 'swap',
          actionRequired: true,
        });
        showToast('Proposta Enviada', `Proposta enviada para ${req.targetEmployeeName || 'o colega'}. Assim que ele aceitar, o pedido seguirá para homologação do gestor.`, 'info');
      } else {
        const meta = getTimeOffTypeMeta(timeOffCategory);
        const periodText = formatTimeOffPeriodBR(newRequest.date, finalEndDate);
        // Notifica somente os gestores operacionais do colaborador (sem RH)
        const managers = resolveOperationalManagerRecipients(activeEmployee, employees);
        managers.forEach(mgr => {
          createNotificationSupabase({
            targetEmployeeId: mgr.id,
            title: `Nova Solicitação: ${meta.shortLabel}`,
            message: `${activeEmployee.name} solicitou ${meta.label} (${periodText}).`,
            type: 'swap',
            actionRequired: true,
          });
        });
        showToast('Solicitação Enviada', `Seu pedido de ${meta.shortLabel} (${periodText}) foi enviado para o seu Gestor.`, 'success');
      }
    } catch (err) {
      console.warn('Erro ao salvar solicitação no Supabase:', err);
    }
  };

  // Submit absence or delay justification
  const handleSubmitJustification = async (just: Partial<AbsenceJustification> & { justificationType?: 'absence' | 'delay' | 'early_entry' | 'early_leave' | 'overtime' | 'forgetfulness' }) => {
    const jType = just.justificationType || 'absence';
    const isDelayJustification = jType === 'delay';
    const isEarlyEntryJustification = jType === 'early_entry';
    const isEarlyLeaveJustification = jType === 'early_leave';
    const isOvertimeJustification = jType === 'overtime';
    const isForgetfulnessJustification = jType === 'forgetfulness';
    const isTimeDeviation = isDelayJustification || isEarlyEntryJustification || isEarlyLeaveJustification || isOvertimeJustification || isForgetfulnessJustification;

    const rawReason = (just.reason || '').trim();
    const lowerReason = rawReason.toLowerCase();
    let finalReason = rawReason;
    if (isEarlyEntryJustification && !lowerReason.includes('entrada antecipada')) {
      finalReason = `[Entrada Antecipada] ${rawReason}`;
    } else if (isEarlyLeaveJustification && !lowerReason.includes('saída antecipada') && !lowerReason.includes('saida antecipada')) {
      finalReason = `[Saída Antecipada] ${rawReason}`;
    } else if (isDelayJustification && !lowerReason.includes('atraso')) {
      finalReason = `[Atraso] ${rawReason}`;
    } else if (isOvertimeJustification && !lowerReason.includes('hora extra')) {
      finalReason = `[Hora Extra] ${rawReason}`;
    } else if (isForgetfulnessJustification && !lowerReason.includes('esquecimento') && !lowerReason.includes('esqueci')) {
      finalReason = `[Esquecimento de Ponto] ${rawReason}`;
    }

    const tempId = `just-${Date.now()}`;
    const newJust: AbsenceJustification = {
      id: tempId,
      employeeId: activeEmployee.id,
      employeeName: activeEmployee.name,
      employeeAvatar: activeEmployee.avatar,
      shiftId: just.shiftId || '',
      date: just.date || getTodayDateString(),
      reason: finalReason,
      documentName: just.documentName,
      documentType: just.documentType,
      status: 'pending',
      submittedAt: 'Hoje às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    };

    setJustifications(prev => [newJust, ...prev]);
    
    if (just.shiftId && isTimeDeviation) {
      const notePrefix = isEarlyEntryJustification
        ? 'Justificativa Entrada Antecipada'
        : isEarlyLeaveJustification
          ? 'Justificativa Saída Antecipada'
          : isDelayJustification
            ? 'Justificativa Atraso'
            : isOvertimeJustification
              ? 'Justificativa Hora Extra'
              : 'Justificativa Esquecimento';
      const targetShift = shifts.find(s => s.id === just.shiftId);
      if (targetShift) {
        const updatedNotes = targetShift.notes
          ? `${targetShift.notes} | [${notePrefix}: ${rawReason}]`
          : `[${notePrefix}: ${rawReason}]`;
        const updatedShift = { ...targetShift, notes: updatedNotes };
        setShifts(prev => prev.map(s => s.id === just.shiftId ? updatedShift : s));
        updateShiftSupabase(updatedShift);
      }
    }

    if (!isTimeDeviation) {
      setEmployeeTab('justifications');
      showToast('Atestado Enviado', 'Seu atestado/comprovante foi enviado para o seu Gestor.', 'success');
    } else {
      const labelToast = isEarlyEntryJustification
        ? 'entrada antecipada'
        : isEarlyLeaveJustification
          ? 'saída antecipada'
          : isDelayJustification
            ? 'atraso'
            : isOvertimeJustification
              ? 'hora extra'
              : 'esquecimento de ponto';
      showToast('Justificativa Enviada', `Sua justificativa de ${labelToast} foi registrada e enviada para o Gestor.`, 'success');
    }

    try {
      const saved = await createJustificativaSupabase({ ...just, reason: finalReason }, activeEmployee);
      if (saved) {
        setJustifications(prev => prev.map(j => j.id === tempId ? { ...saved, employeeName: activeEmployee.name, employeeAvatar: activeEmployee.avatar } : j));
        // Notifica somente os gestores operacionais do colaborador (sem RH)
        const managers = resolveOperationalManagerRecipients(activeEmployee, employees);
        const notifTitle = isEarlyEntryJustification
          ? 'Nova Justificativa de Entrada Antecipada'
          : isEarlyLeaveJustification
            ? 'Nova Justificativa de Saída Antecipada'
            : isDelayJustification
              ? 'Nova Justificativa de Atraso'
              : isOvertimeJustification
                ? 'Nova Justificativa de Hora Extra'
                : isForgetfulnessJustification
                  ? 'Nova Justificativa de Esquecimento de Ponto'
                  : 'Novo Atestado / Justificativa';
        const notifMsg = isTimeDeviation
          ? `${activeEmployee.name} enviou justificativa (${notifTitle.replace('Nova Justificativa de ', '')}) no dia ${just.date || ''}: "${rawReason}".`
          : `${activeEmployee.name} enviou atestado/comprovante para ${just.date || 'data de ausência'}.`;

        managers.forEach(mgr => {
          createNotificationSupabase({
            targetEmployeeId: mgr.id,
            title: notifTitle,
            message: notifMsg,
            type: 'justification',
            actionRequired: true,
          });
        });
      }
    } catch (err) {
      console.warn('Erro ao salvar justificativa no Supabase:', err);
    }
  };

  // Manager Actions
  const handleAddShift = async (newShiftData: Partial<Shift>, options?: { skipAudit?: boolean }) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. A criação de escalas é exclusiva do Gestor.', 'error');
      return;
    }
    const created: Shift = {
      id: `shift-${Date.now()}`,
      employeeId: newShiftData.employeeId || employees[0]?.id || 'emp-1',
      date: newShiftData.date || getTodayDateString(),
      startTime: newShiftData.startTime || '08:00',
      endTime: newShiftData.endTime || '17:00',
      breakMinutes: newShiftData.breakMinutes !== undefined ? newShiftData.breakMinutes : 60,
      status: newShiftData.status || 'published',
      attendanceStatus: newShiftData.attendanceStatus || 'pending',
      type: newShiftData.type || 'regular',
      title: newShiftData.title || 'Turno de Trabalho',
      notes: newShiftData.notes,
      meetingLink: newShiftData.meetingLink,
      projectTag: newShiftData.projectTag,
      color: newShiftData.color,
      workplace: newShiftData.workplace,
      ...newShiftData,
    };

    // Bloqueia sobreposição de horários do colaborador
    const overlapConflict = findShiftOverlapConflict(created, shifts, employees);
    if (overlapConflict) {
      showToast('Conflito de Escala', overlapConflict.message, 'error');
      return;
    }

    try {
      const saved = await createShiftSupabase(created);
      const finalShift = saved || created;
      setShifts(prev => [...prev, finalShift]);

      if (!options?.skipAudit) {
        const targetEmp = employees.find(e => e.id === finalShift.employeeId);
        void logAuditEvent({
          actor: activeEmployee,
          module: 'escalas',
          action: 'criar',
          entityName: 'turno',
          entityId: finalShift.id,
          targetName: targetEmp?.name || 'Colaborador',
          summary: `Criou turno para ${targetEmp?.name || 'colaborador'} em ${finalShift.date} (${finalShift.startTime} às ${finalShift.endTime} — ${finalShift.title || 'Turno'}).`,
          after: {
            data: finalShift.date,
            inicio: finalShift.startTime,
            fim: finalShift.endTime,
            titulo: finalShift.title || null,
            local: finalShift.workplace || null,
          },
        });
      }

      if (finalShift.employeeId) {
        await createNotificationSupabase({
          targetEmployeeId: finalShift.employeeId,
          title: 'Nova Escala Publicada',
          message: `Você foi escalado(a) para o dia ${finalShift.date} das ${finalShift.startTime} às ${finalShift.endTime} (${finalShift.title || 'Turno'}).`,
          type: 'shift_change',
          actionRequired: false,
        });
      }
      showToast('Escala Salva', `Turno adicionado para ${finalShift.date}.`, 'success');
    } catch {
      setShifts(prev => [...prev, created]);
    }
  };

  const handleUpdateShift = async (updated: Shift, notifyEmployee: boolean = true, changeReason?: string) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. A edição de escalas é exclusiva do Gestor.', 'error');
      return;
    }
    // Bloqueia sobreposição de horários do colaborador (ignorando o próprio turno em edição)
    const overlapConflict = findShiftOverlapConflict(updated, shifts, employees);
    if (overlapConflict) {
      showToast('Conflito de Escala', overlapConflict.message, 'error');
      return;
    }

    const prevShift = shifts.find(s => s.id === updated.id);
    setShifts(prev => prev.map(s => s.id === updated.id ? updated : s));

    try {
      await updateShiftSupabase(updated);
    } catch (err) {
      console.warn('Erro ao atualizar escala no Supabase:', err);
    }

    if (prevShift) {
      const targetEmp = employees.find(e => e.id === updated.employeeId);
      const diff = buildShiftUpdateDiff(prevShift, updated, targetEmp?.name, changeReason);
      if (diff.changed) {
        void logAuditEvent({
          actor: activeEmployee,
          module: 'escalas',
          action: 'editar',
          entityName: 'turno',
          entityId: updated.id,
          targetName: targetEmp?.name || 'Colaborador',
          summary: diff.summary,
          before: diff.before,
          after: diff.after,
          metadata: changeReason?.trim() ? { motivo: changeReason.trim() } : null,
        });
      }
    }

    if ((notifyEmployee || (prevShift && prevShift.status === 'published')) && updated.status === 'published') {
      const emp = employees.find(e => e.id === updated.employeeId);
      const empName = emp?.name || 'Colaborador';
      const reasonMsg = changeReason?.trim() ? ` Motivo: "${changeReason.trim()}".` : '';
      
      const newNotif: NotificationItem = {
        id: `notif-${Date.now()}`,
        title: 'Escala Alterada pelo Gestor',
        message: `Atenção: A escala de ${empName} no dia ${updated.date} foi alterada para ${updated.startTime} às ${updated.endTime} (${updated.title || 'Turno'}).${reasonMsg} Por favor, verifique seus novos horários.`,
        type: 'shift_change',
        timestamp: 'Agora',
        read: false,
        actionRequired: true,
      };
      setNotifications(prev => [newNotif, ...prev]);

      if (updated.employeeId) {
        await createNotificationSupabase({
          targetEmployeeId: updated.employeeId,
          title: 'Escala Alterada pelo Gestor',
          message: `Sua escala no dia ${updated.date} foi alterada para ${updated.startTime} às ${updated.endTime} (${updated.title || 'Turno'}).${reasonMsg}`,
          type: 'shift_change',
          actionRequired: true,
        });
      }
    }
  };

  const handleDeleteShift = async (shiftId: string) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. A exclusão de escalas é exclusiva do Gestor.', 'error');
      return;
    }
    const deletedShift = shifts.find(s => s.id === shiftId);
    setShifts(prev => prev.filter(s => s.id !== shiftId));
    try {
      await deleteShiftSupabase(shiftId);
    } catch (err) {
      console.warn('Erro ao excluir no Supabase:', err);
    }
    if (deletedShift) {
      const targetEmp = employees.find(e => e.id === deletedShift.employeeId);
      void logAuditEvent({
        actor: activeEmployee,
        module: 'escalas',
        action: 'excluir',
        entityName: 'turno',
        entityId: shiftId,
        targetName: targetEmp?.name || 'Colaborador',
        summary: `Excluiu turno de ${targetEmp?.name || 'colaborador'} em ${deletedShift.date} (${deletedShift.startTime} às ${deletedShift.endTime} — ${deletedShift.title || 'Turno'}).`,
        before: {
          colaborador: targetEmp?.name || deletedShift.employeeId,
          data: deletedShift.date,
          inicio: deletedShift.startTime,
          fim: deletedShift.endTime,
          titulo: deletedShift.title || null,
          local: deletedShift.workplace || null,
          presenca: deletedShift.attendanceStatus,
        },
      });
    }
  };

  const handleDeleteShiftsBulk = async (shiftIdsToDelete: string[], options?: { skipAudit?: boolean }) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. A exclusão de escalas é exclusiva do Gestor.', 'error');
      return;
    }
    const targetShifts = shifts.filter(s => shiftIdsToDelete.includes(s.id));
    setShifts(prev => prev.filter(s => !shiftIdsToDelete.includes(s.id)));
    try {
      await deleteBulkShiftsSupabase(shiftIdsToDelete);
    } catch (err) {
      console.warn('Erro ao excluir lote no Supabase:', err);
    }
    if (!options?.skipAudit && targetShifts.length > 0) {
      const bulkAudit = buildBulkShiftsSummary({
        operation: 'excluir',
        shifts: targetShifts,
        employeesList: employees,
      });
      void logAuditEvent({
        actor: activeEmployee,
        module: 'escalas',
        action: 'excluir',
        entityName: 'lote_turnos',
        targetName: bulkAudit.targetName,
        summary: bulkAudit.summary,
        metadata: bulkAudit.metadata,
      });
    }
    showToast(
      'Escalas Excluídas',
      `${shiftIdsToDelete.length} escala(s) foram removidas da grade com sucesso.`,
      'info'
    );
  };

  const handleAcceptPeerSwap = async (requestId: string) => {
    const target = requests.find(r => r.id === requestId);
    if (!target) return;

    setRequests(prev => prev.map(r => r.id === requestId ? { ...r, peerStatus: 'accepted' } : r));
    try {
      await updateSolicitacaoPeerStatusSupabase(requestId, 'accepted');
    } catch (err) {
      console.warn('Erro ao atualizar status do aceite:', err);
    }

    // 1. Notifica o solicitante (Colaborador A)
    if (target.employeeId) {
      await createNotificationSupabase({
        targetEmployeeId: target.employeeId,
        title: 'Troca Aceita pelo Colega!',
        message: `${activeEmployee.name} aceitou sua proposta de troca para ${target.date}! O pedido foi encaminhado para homologação final do gestor.`,
        type: 'swap',
        actionRequired: false,
      });
    }

    // 2. Notifica somente os gestores operacionais do solicitante (sem RH)
    const requesterEmp = employees.find(e => e.id === target.employeeId);
    const managers = resolveOperationalManagerRecipients(requesterEmp || activeEmployee, employees);
    managers.forEach(mgr => {
      createNotificationSupabase({
        targetEmployeeId: mgr.id,
        title: 'Troca de Turno Pronta para Homologação',
        message: `${target.employeeName} e ${activeEmployee.name} concordaram com a troca de escala do dia ${target.date}. Homologação necessária na Central de Aprovações.`,
        type: 'swap',
        actionRequired: true,
      });
    });

    showToast('Proposta Aceita', `Você aceitou assumir a escala de ${target.employeeName}. O pedido foi encaminhado ao gestor para homologação.`, 'success');
  };

  const handleRejectPeerSwap = async (requestId: string) => {
    const target = requests.find(r => r.id === requestId);
    if (!target) return;

    setRequests(prev => prev.map(r => r.id === requestId ? { ...r, peerStatus: 'rejected', status: 'rejected' } : r));
    try {
      await updateSolicitacaoPeerStatusSupabase(requestId, 'rejected', 'Recusado pelo colega substituto');
    } catch (err) {
      console.warn('Erro ao atualizar status do aceite:', err);
    }

    // Notifica o solicitante (Colaborador A)
    if (target.employeeId) {
      await createNotificationSupabase({
        targetEmployeeId: target.employeeId,
        title: 'Troca Recusada pelo Colega',
        message: `${activeEmployee.name} não pôde aceitar sua proposta de troca de turno para ${target.date}. A solicitação foi cancelada.`,
        type: 'swap',
        actionRequired: false,
      });
    }

    showToast('Proposta Recusada', `Você recusou a proposta de troca de ${target.employeeName}.`, 'info');
  };

  const appendTimeBankMovement = (mov: TimeBankMovement | null) => {
    if (!mov) return;
    setTimeBankMovements(prev => {
      const filtered = prev.filter(m => {
        if (m.id === mov.id) return false;
        if (mov.shiftId && m.shiftId === mov.shiftId && m.type === mov.type) return false;
        if (mov.requestId && m.requestId === mov.requestId && m.type === mov.type) return false;
        return true;
      });
      return [mov, ...filtered];
    });
  };

  const handleApproveRequest = async (id: string, customFeedback?: string, shiftIdsToRemove?: string[]) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. Esta homologação é exclusiva do Gestor.', 'error');
      return;
    }
    const feedback = customFeedback || 'Aprovado pelo gestor';
    const target = requests.find(r => r.id === id);
    if (!target) return;

    const isFolgaCompensatoria =
      target.type === 'time_off' &&
      resolveTimeOffCategory(target.timeOffType) === 'folga_compensatoria';
    const conflictingShiftsForDebit = isFolgaCompensatoria
      ? (shiftIdsToRemove && shiftIdsToRemove.length > 0
          ? shifts.filter(s => shiftIdsToRemove.includes(s.id))
          : findConflictingShiftsInPeriod(target.employeeId, target.date, target.endDate, shifts))
      : [];

    setRequests(prev => prev.map(r => r.id === id ? { ...r, status: 'approved', managerNotes: feedback } : r));
    await updateSolicitacaoStatusSupabase(id, 'approved', feedback);

    if (shiftIdsToRemove && shiftIdsToRemove.length > 0) {
      await handleDeleteShiftsBulk(shiftIdsToRemove, { skipAudit: true });
    }

    // Se for troca de turno com colega substituto definido
    if (target.type === 'swap' && target.targetEmployeeId) {
      // Localiza a escala correspondente a ser transferida
      const targetShift = shifts.find(s => s.id === target.shiftId) ||
                          shifts.find(s => s.employeeId === target.employeeId && s.date === target.date);

      if (targetShift) {
        const auditNote = `[Troca Homologada] Assumido de ${target.employeeName || 'colega'} em ${new Date().toLocaleDateString('pt-BR')} pelo gestor`;
        const updatedShift: Shift = {
          ...targetShift,
          employeeId: target.targetEmployeeId,
          notes: targetShift.notes ? `${targetShift.notes}\n${auditNote}` : auditNote,
        };

        // Atualiza escala na grade e calendário imediatamente
        setShifts(prev => prev.map(s => s.id === targetShift.id ? updatedShift : s));

        // Atualiza escala no Supabase
        try {
          await updateShiftSupabase(updatedShift);
        } catch (err) {
          console.warn('Erro ao transferir escala no Supabase:', err);
        }
      }

      // 1. Notifica o Solicitante (Colaborador A)
      if (target.employeeId) {
        await createNotificationSupabase({
          targetEmployeeId: target.employeeId,
          title: 'Troca de Turno Homologada',
          message: `Sua troca de turno para o dia ${target.date} com ${target.targetEmployeeName || 'seu colega'} foi homologada pelo gestor. A escala foi transferida com sucesso.`,
          type: 'approval',
          actionRequired: false,
        });
      }

      // 2. Notifica o Substituto (Colega B)
      if (target.targetEmployeeId) {
        await createNotificationSupabase({
          targetEmployeeId: target.targetEmployeeId,
          title: 'Nova Escala Assumida (Troca Homologada)',
          message: `A troca de turno foi homologada pelo gestor! Você assumiu oficialmente a escala do dia ${target.date}${targetShift ? ` (${targetShift.startTime} às ${targetShift.endTime})` : ''} de ${target.employeeName}.`,
          type: 'shift_change',
          actionRequired: true,
        });
      }

      void logAuditEvent({
        actor: activeEmployee,
        module: 'aprovacoes',
        action: 'aprovar',
        entityName: 'solicitacao',
        entityId: id,
        targetName: target.employeeName || 'Colaborador',
        summary: `Aprovou troca de turno de ${target.employeeName || 'colaborador'} com ${target.targetEmployeeName || 'colega'} em ${target.date}. Parecer: "${feedback}".`,
        metadata: {
          tipo: 'Troca de Turno',
          data: target.date,
          colegaSubstituto: target.targetEmployeeName || target.targetEmployeeId,
          parecer: feedback,
        },
      });

      showToast('Troca Homologada', `A escala do dia ${target.date} foi transferida para ${target.targetEmployeeName || 'o colega'} e ambos foram notificados.`, 'success');
      return;
    }

    const timeOffMeta = getTimeOffTypeMeta(target.timeOffType);
    const periodText = formatTimeOffPeriodBR(target.date, target.endDate);
    let debitedTimeBankMsg = '';

    if (isFolgaCompensatoria && target.employeeId) {
      const targetEmp = employees.find(e => e.id === target.employeeId);
      const debitMin = calculateTimeOffDebitMinutes(target, targetEmp, conflictingShiftsForDebit);
      if (debitMin > 0) {
        const savedMov = await createTimeBankMovementSupabase({
          companyId: targetEmp?.companyId || activeEmployee?.companyId,
          employeeId: target.employeeId,
          requestId: target.id,
          referenceDate: normalizeDateToISO(target.date) || getTodayDateString(),
          type: 'compensacao_folga',
          minutes: -debitMin,
          multiplier: 1,
          reason: `Compensação automática: Folga Compensatória (${periodText})`,
          createdById: activeEmployee?.id,
        });
        appendTimeBankMovement(savedMov);
        debitedTimeBankMsg = ` (-${formatMinutesToHoursString(debitMin)} debitadas do Banco de Horas)`;
      }
    }

    void logAuditEvent({
      actor: activeEmployee,
      module: 'aprovacoes',
      action: 'aprovar',
      entityName: 'solicitacao',
      entityId: id,
      targetName: target.employeeName || 'Colaborador',
      summary: `Aprovou solicitação de ${timeOffMeta.label} (${periodText}) de ${target.employeeName || 'colaborador'}${debitedTimeBankMsg}. Parecer: "${feedback}".`,
      metadata: {
        tipo: timeOffMeta.label,
        periodo: periodText,
        parecer: feedback,
        ...(shiftIdsToRemove && shiftIdsToRemove.length > 0 ? { turnosRemovidos: shiftIdsToRemove.length } : {}),
      },
    });

    if (target?.employeeId) {
      await createNotificationSupabase({
        targetEmployeeId: target.employeeId,
        title: `${timeOffMeta.shortLabel} Aprovada`,
        message: `Sua solicitação de ${timeOffMeta.label} (${periodText}) foi aprovada${debitedTimeBankMsg}. Parecer: "${feedback}".`,
        type: 'approval',
      });
    }
    showToast(
      'Solicitação Aprovada',
      shiftIdsToRemove && shiftIdsToRemove.length > 0
        ? `${timeOffMeta.shortLabel} aprovada e ${shiftIdsToRemove.length} turno(s) desescalados no período${debitedTimeBankMsg}.`
        : `A solicitação foi aprovada e salva no Supabase${debitedTimeBankMsg}.`,
      'success'
    );
  };

  const handleRejectRequest = async (id: string, customFeedback?: string) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. Esta homologação é exclusiva do Gestor.', 'error');
      return;
    }
    const feedback = customFeedback || 'Recusado pelo gestor';
    const target = requests.find(r => r.id === id);
    setRequests(prev => prev.map(r => r.id === id ? { ...r, status: 'rejected', managerNotes: feedback } : r));
    await updateSolicitacaoStatusSupabase(id, 'rejected', feedback);
    if (target) {
      const label = target.type === 'swap' ? 'troca de turno' : getTimeOffTypeMeta(target.timeOffType).label;
      const periodText = target.type === 'swap' ? target.date : formatTimeOffPeriodBR(target.date, target.endDate);
      void logAuditEvent({
        actor: activeEmployee,
        module: 'aprovacoes',
        action: 'recusar',
        entityName: 'solicitacao',
        entityId: id,
        targetName: target.employeeName || 'Colaborador',
        summary: `Recusou solicitação de ${label} (${periodText}) de ${target.employeeName || 'colaborador'}. Motivo: "${feedback}".`,
        metadata: { tipo: label, periodo: periodText, parecer: feedback },
      });
    }
    if (target?.employeeId) {
      const label = target.type === 'swap' ? 'troca de turno' : getTimeOffTypeMeta(target.timeOffType).label;
      const periodText = target.type === 'swap' ? target.date : formatTimeOffPeriodBR(target.date, target.endDate);
      await createNotificationSupabase({
        targetEmployeeId: target.employeeId,
        title: 'Solicitação Recusada',
        message: `Sua solicitação de ${label} (${periodText}) foi recusada. Motivo: "${feedback}".`,
        type: 'approval',
      });
    }
    showToast('Solicitação Recusada', 'A solicitação foi recusada no Supabase.', 'info');
  };

  const handleCreateDirectTimeOff = async (
    payload: Partial<TimeOffRequest>,
    shiftIdsToRemove: string[] = []
  ) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. O lançamento de folgas/afastamentos é exclusivo do Gestor.', 'error');
      return;
    }
    const targetEmp = employees.find(e => e.id === payload.employeeId);
    const category = resolveTimeOffCategory(payload.timeOffType);
    const conflictingShiftsForDebit =
      category === 'folga_compensatoria' && payload.employeeId
        ? (shiftIdsToRemove.length > 0
            ? shifts.filter(s => shiftIdsToRemove.includes(s.id))
            : findConflictingShiftsInPeriod(
                payload.employeeId,
                payload.date || getTodayDateString(),
                payload.endDate,
                shifts
              ))
        : [];

    const saved = await createDirectTimeOffSupabase(payload, activeEmployee, targetEmp);
    const meta = getTimeOffTypeMeta(category);
    const periodText = formatTimeOffPeriodBR(payload.date, payload.endDate);

    const fallbackItem: TimeOffRequest = {
      id: `req-${Date.now()}`,
      employeeId: payload.employeeId || '',
      employeeName: targetEmp?.name || payload.employeeName || 'Colaborador',
      employeeAvatar: targetEmp?.avatar || payload.employeeAvatar || '',
      type: 'time_off',
      date: payload.date || getTodayDateString(),
      endDate: payload.endDate || payload.date || getTodayDateString(),
      timeOffType: category,
      daysCount: Math.max(1, payload.daysCount || calculateInclusiveDays(payload.date, payload.endDate)),
      documentName: payload.documentName,
      documentType: payload.documentType,
      documentUrl: payload.documentUrl,
      reason: payload.reason || '',
      status: 'approved',
      createdAt: new Date().toLocaleDateString('pt-BR'),
      managerNotes: payload.managerNotes || 'Lançado e aprovado pelo gestor',
    };

    const effectiveReq = saved || fallbackItem;
    if (saved) {
      setRequests(prev => [saved, ...prev.filter(r => r.id !== saved.id)]);
    } else {
      setRequests(prev => [fallbackItem, ...prev]);
    }

    if (shiftIdsToRemove.length > 0) {
      await handleDeleteShiftsBulk(shiftIdsToRemove, { skipAudit: true });
    }

    let debitedTimeBankMsg = '';
    if (category === 'folga_compensatoria' && targetEmp?.id) {
      const debitMin = calculateTimeOffDebitMinutes(effectiveReq, targetEmp, conflictingShiftsForDebit);
      if (debitMin > 0) {
        const savedMov = await createTimeBankMovementSupabase({
          companyId: targetEmp.companyId || activeEmployee?.companyId,
          employeeId: targetEmp.id,
          requestId: effectiveReq.id,
          referenceDate: normalizeDateToISO(effectiveReq.date) || getTodayDateString(),
          type: 'compensacao_folga',
          minutes: -debitMin,
          multiplier: 1,
          reason: `Compensação automática: Folga Compensatória lançada pela gestão (${periodText})`,
          createdById: activeEmployee?.id,
        });
        appendTimeBankMovement(savedMov);
        debitedTimeBankMsg = ` (-${formatMinutesToHoursString(debitMin)} debitadas do Banco de Horas)`;
      }
    }

    void logAuditEvent({
      actor: activeEmployee,
      module: 'aprovacoes',
      action: 'lancar',
      entityName: 'solicitacao',
      entityId: effectiveReq.id,
      targetName: targetEmp?.name || payload.employeeName || 'Colaborador',
      summary: `Lançou ${meta.label} (${periodText}, ${effectiveReq.daysCount} dia(s)) para ${targetEmp?.name || payload.employeeName || 'colaborador'}${debitedTimeBankMsg}.`,
      after: {
        tipo: meta.label,
        periodo: periodText,
        daysCount: effectiveReq.daysCount,
        ...(shiftIdsToRemove.length > 0 ? { turnosRemovidos: shiftIdsToRemove.length } : {}),
      },
    });

    if (targetEmp?.id) {
      await createNotificationSupabase({
        targetEmployeeId: targetEmp.id,
        title: `${meta.shortLabel} Registrada`,
        message: `A gestão registrou ${meta.label} (${periodText}) no seu calendário${debitedTimeBankMsg}.`,
        type: 'approval',
      });
    }

    showToast(
      `${meta.shortLabel} Registrada`,
      shiftIdsToRemove.length > 0
        ? `Período ${periodText} salvo e ${shiftIdsToRemove.length} turno(s) desescalados${debitedTimeBankMsg}.`
        : `Período ${periodText} homologado para ${targetEmp?.name || 'colaborador'}${debitedTimeBankMsg}.`,
      'success'
    );
  };

  const handleManagerUpdateRequest = async (
    id: string,
    updates: Partial<TimeOffRequest>,
    shiftIdsToRemove: string[] = []
  ) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. O ajuste de períodos é exclusivo do Gestor.', 'error');
      return;
    }
    const existing = requests.find(r => r.id === id);
    const nextStart = updates.date || existing?.date || getTodayDateString();
    const nextEnd = updates.endDate || existing?.endDate || nextStart;
    const nextDays = Math.max(1, updates.daysCount || calculateInclusiveDays(nextStart, nextEnd));
    const nextCategory = updates.timeOffType || existing?.timeOffType;
    const mergedUpdates: Partial<TimeOffRequest> = {
      ...updates,
      date: nextStart,
      endDate: nextEnd,
      daysCount: nextDays,
      timeOffType: nextCategory,
    };

    setRequests(prev => prev.map(r => r.id === id ? { ...r, ...mergedUpdates } : r));
    await updateSolicitacaoSupabase(id, mergedUpdates);

    if (shiftIdsToRemove.length > 0) {
      await handleDeleteShiftsBulk(shiftIdsToRemove, { skipAudit: true });
    }

    const meta = getTimeOffTypeMeta(nextCategory);
    const periodText = formatTimeOffPeriodBR(nextStart, nextEnd);
    void logAuditEvent({
      actor: activeEmployee,
      module: 'aprovacoes',
      action: 'editar',
      entityName: 'solicitacao',
      entityId: id,
      targetName: existing?.employeeName || 'Colaborador',
      summary: `Atualizou período de ${meta.label} de ${existing?.employeeName || 'colaborador'} para ${periodText}.`,
      before: existing
        ? { data: existing.date, endDate: existing.endDate || null, timeOffType: existing.timeOffType || null }
        : null,
      after: {
        data: nextStart,
        endDate: nextEnd,
        timeOffType: nextCategory || null,
        daysCount: nextDays,
        ...(shiftIdsToRemove.length > 0 ? { turnosRemovidos: shiftIdsToRemove.length } : {}),
      },
    });
    if (existing?.employeeId) {
      await createNotificationSupabase({
        targetEmployeeId: existing.employeeId,
        title: `Período de ${meta.shortLabel} Atualizado`,
        message: `O período da sua solicitação de ${meta.label} foi atualizado para ${periodText}.`,
        type: 'approval',
      });
    }

    showToast(
      'Período Atualizado',
      shiftIdsToRemove.length > 0
        ? `Período ajustado para ${periodText} e ${shiftIdsToRemove.length} turno(s) desescalados.`
        : `Período atualizado para ${periodText}.`,
      'success'
    );
  };

  const handleApproveJustification = async (
    id: string,
    customFeedback?: string,
    silentToast: boolean = false,
    overtimeDestination?: OvertimeDestination
  ) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. Esta homologação é exclusiva do Gestor.', 'error');
      return;
    }
    const feedback = customFeedback || 'Homologado pelo RH';
    const target = justifications.find(j => j.id === id);
    setJustifications(prev => prev.map(j => j.id === id ? { ...j, status: 'approved', managerNotes: feedback } : j));
    await updateJustificativaStatusSupabase(id, 'approved', feedback);

    const lowerReason = (target?.reason || '').toLowerCase();
    const isEarlyLeaveTarget = lowerReason.includes('saída antecipada') || lowerReason.includes('saida antecipada');
    const isEarlyEntryTarget = lowerReason.includes('entrada antecipada');
    const isForgetfulnessTarget = lowerReason.includes('[esquecimento') || (target as any)?.justificationType === 'forgetfulness';
    const isForgetExitTarget = isForgetfulnessTarget && (lowerReason.includes('esquecimento de saída') || lowerReason.includes('esquecimento de saida'));
    const isOvertimeTarget = !isForgetfulnessTarget && (lowerReason.includes('hora extra') || (target as any)?.justificationType === 'overtime');
    let isTimeDeviationTarget = lowerReason.includes('atraso') || isEarlyLeaveTarget || isEarlyEntryTarget || isForgetfulnessTarget || isOvertimeTarget;
    let resolvedOvertimeDest: OvertimeDestination | undefined;

    if (target) {
      let targetShift = target.shiftId ? shifts.find(s => s.id === target.shiftId) : undefined;
      if (!targetShift && target.employeeId && target.date) {
        targetShift = shifts.find(s => s.employeeId === target.employeeId && s.date === target.date);
      }

      if (targetShift) {
        const hasWorkedPunch = Boolean(targetShift.checkInTime) || targetShift.attendanceStatus === 'late';
        isTimeDeviationTarget = isTimeDeviationTarget || hasWorkedPunch;

        if (hasWorkedPunch) {
          const targetEmp = employees.find(e => e.id === targetShift!.employeeId);
          if (isOvertimeTarget) {
            resolvedOvertimeDest = overtimeDestination || resolveDefaultOvertimeDestination(targetShift.date, targetEmp?.overtimePolicy);
          }

          const abonoLabel = isForgetfulnessTarget
            ? (isForgetExitTarget
                ? '[HOMOLOGADO GESTOR: Esquecimento de Saída Homologado / Horário Normal Ajustado]'
                : '[HOMOLOGADO GESTOR: Esquecimento de Entrada Homologado / Horário Normal Ajustado]')
            : isOvertimeTarget
              ? buildOvertimeHomologationTag(resolvedOvertimeDest || 'banco_horas')
              : isEarlyLeaveTarget
                ? '[ABONO GESTOR: Saída Antecipada Abonada]'
                : isEarlyEntryTarget
                  ? '[ABONO GESTOR: Entrada Antecipada Abonada]'
                  : '[ABONO GESTOR: Atraso Abonado]';

          const baseNotes = isOvertimeTarget
            ? stripOvertimeDecisionTags(targetShift.notes)
            : (targetShift.notes || '');
          const updatedNotes = baseNotes.includes(abonoLabel)
            ? baseNotes
            : `${baseNotes ? `${baseNotes} | ` : ''}${abonoLabel}`;
          const updatedShift = { ...targetShift, notes: updatedNotes };
          setShifts(prev => prev.map(s => s.id === targetShift!.id ? updatedShift : s));
          await updateShiftSupabase(updatedShift);

          if (isOvertimeTarget && resolvedOvertimeDest === 'banco_horas') {
            const classified = classifyShiftAttendance({
              shift: updatedShift,
              employee: targetEmp,
              justifications,
            });
            if (classified.overtimeMinutes > 0) {
              const refIso = classified.dateIso || normalizeDateToISO(targetShift.date) || getTodayDateString();
              const expiryMonths = Math.max(1, Math.min(12, Number(targetEmp?.timeBankExpiryMonths) || DEFAULT_TIME_BANK_EXPIRY_MONTHS));
              const savedMov = await createTimeBankMovementSupabase({
                companyId: targetEmp?.companyId || activeEmployee?.companyId,
                employeeId: targetShift.employeeId,
                shiftId: targetShift.id,
                referenceDate: refIso,
                type: 'credito_he',
                minutes: classified.overtimeMinutes,
                destination: 'banco_horas',
                multiplier: 1,
                expiresAt: addMonthsToIsoDate(refIso, expiryMonths),
                reason: customFeedback || 'Hora extra homologada para crédito no Banco de Horas',
                createdById: activeEmployee?.id,
              });
              appendTimeBankMovement(savedMov);
            }
          }
        } else {
          const updatedShift = { ...targetShift, attendanceStatus: 'justified' as const };
          setShifts(prev => prev.map(s => s.id === targetShift!.id ? updatedShift : s));
          await updateShiftAttendanceStatusSupabase(targetShift.id, 'justified');
        }
      }
    }

    if (target?.employeeId) {
      const justificationLabel = isOvertimeTarget
        ? 'hora extra'
        : isForgetfulnessTarget
          ? 'esquecimento de ponto'
          : isTimeDeviationTarget
            ? 'justificativa de horário'
            : 'atestado/ausência';
      void logAuditEvent({
        actor: activeEmployee,
        module: 'aprovacoes',
        action: 'aprovar',
        entityName: 'justificativa',
        entityId: id,
        targetName: target.employeeName || 'Colaborador',
        summary: `Aprovou ${justificationLabel} de ${target.employeeName || 'colaborador'} (${target.date})${resolvedOvertimeDest ? ` com destino ${formatOvertimeDestinationLabel(resolvedOvertimeDest)}` : ''}. Parecer: "${feedback}".`,
        metadata: {
          tipo: justificationLabel,
          data: target.date,
          parecer: feedback,
          ...(resolvedOvertimeDest ? { destinoHe: formatOvertimeDestinationLabel(resolvedOvertimeDest) } : {}),
        },
      });
      await createNotificationSupabase({
        targetEmployeeId: target.employeeId,
        title: isOvertimeTarget
          ? 'Hora Extra Homologada'
          : isTimeDeviationTarget
            ? 'Justificativa Homologada'
            : 'Atestado Homologado',
        message: isOvertimeTarget && resolvedOvertimeDest
          ? `Sua hora extra do dia ${target.date} foi homologada (${formatOvertimeDestinationLabel(resolvedOvertimeDest)}). Parecer: "${feedback}".`
          : isTimeDeviationTarget
            ? `Sua justificativa de horário para ${target.date} foi homologada. Parecer: "${feedback}".`
            : `Seu atestado médico para ${target.date} foi homologado. Parecer: "${feedback}". As horas do dia foram abonadas.`,
        type: 'justification',
      });
    }
    if (!silentToast) {
      showToast(
        isOvertimeTarget ? 'Hora Extra Homologada' : isTimeDeviationTarget ? 'Ocorrência Abonada' : 'Atestado Homologado',
        isOvertimeTarget && resolvedOvertimeDest
          ? `Hora extra homologada com destino: ${formatOvertimeDestinationLabel(resolvedOvertimeDest)}.`
          : isTimeDeviationTarget
            ? 'A justificativa de horário foi homologada pelo gestor.'
            : 'O atestado/justificativa foi homologado e o turno atualizado no sistema.',
        'success'
      );
    }
  };

  const handleHomologateShiftOvertime = async (
    shiftId: string,
    destination: OvertimeDestination,
    customFeedback?: string
  ) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. A homologação de hora extra é exclusiva do Gestor.', 'error');
      return;
    }
    const targetShift = shifts.find(s => s.id === shiftId);
    if (!targetShift) return;

    const targetEmp = employees.find(e => e.id === targetShift.employeeId);
    const tag = buildOvertimeHomologationTag(destination);
    const baseNotes = stripOvertimeDecisionTags(targetShift.notes);
    const updatedNotes = baseNotes ? `${baseNotes} | ${tag}` : tag;
    const updatedShift: Shift = { ...targetShift, notes: updatedNotes };

    setShifts(prev => prev.map(s => s.id === shiftId ? updatedShift : s));
    await updateShiftSupabase(updatedShift);

    const classified = classifyShiftAttendance({
      shift: updatedShift,
      employee: targetEmp,
      justifications,
    });

    if (destination === 'banco_horas' && classified.overtimeMinutes > 0) {
      const refIso = classified.dateIso || normalizeDateToISO(targetShift.date) || getTodayDateString();
      const expiryMonths = Math.max(1, Math.min(12, Number(targetEmp?.timeBankExpiryMonths) || DEFAULT_TIME_BANK_EXPIRY_MONTHS));
      const savedMov = await createTimeBankMovementSupabase({
        companyId: targetEmp?.companyId || activeEmployee?.companyId,
        employeeId: targetShift.employeeId,
        shiftId: targetShift.id,
        referenceDate: refIso,
        type: 'credito_he',
        minutes: classified.overtimeMinutes,
        destination: 'banco_horas',
        multiplier: 1,
        expiresAt: addMonthsToIsoDate(refIso, expiryMonths),
        reason: customFeedback || 'Hora extra homologada para crédito no Banco de Horas',
        createdById: activeEmployee?.id,
      });
      appendTimeBankMovement(savedMov);
    }

    const destLabel = formatOvertimeDestinationLabel(destination);
    void logAuditEvent({
      actor: activeEmployee,
      module: 'banco_horas',
      action: 'aprovar',
      entityName: 'hora_extra',
      entityId: shiftId,
      targetName: targetEmp?.name || 'Colaborador',
      summary: `Homologou hora extra de ${targetEmp?.name || 'colaborador'} em ${formatDateBR(targetShift.date)} (+${classified.overtimeMinutes} min) para ${destLabel}.`,
      metadata: {
        data: targetShift.date,
        minutos: classified.overtimeMinutes,
        destinoHe: destLabel,
        ...(customFeedback ? { parecer: customFeedback } : {}),
      },
    });
    await createNotificationSupabase({
      targetEmployeeId: targetShift.employeeId,
      title: 'Hora Extra Homologada',
      message: `Sua hora extra do dia ${formatDateBR(targetShift.date)} (+${classified.overtimeMinutes} min) foi homologada para ${destLabel}.${customFeedback ? ` Parecer: "${customFeedback}".` : ''}`,
      type: 'approval',
    });
  };

  const handleRejectJustification = async (id: string, customFeedback?: string, silentToast: boolean = false) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. Esta homologação é exclusiva do Gestor.', 'error');
      return;
    }
    const feedback = customFeedback || 'Não homologado';
    const target = justifications.find(j => j.id === id);
    setJustifications(prev => prev.map(j => j.id === id ? { ...j, status: 'rejected', managerNotes: feedback } : j));
    await updateJustificativaStatusSupabase(id, 'rejected', feedback);

    const lowerReason = (target?.reason || '').toLowerCase();
    const isEarlyLeaveTarget = lowerReason.includes('saída antecipada') || lowerReason.includes('saida antecipada');
    const isEarlyEntryTarget = lowerReason.includes('entrada antecipada');
    const isForgetfulnessTarget = lowerReason.includes('[esquecimento') || (target as any)?.justificationType === 'forgetfulness';
    const isForgetExitTarget = isForgetfulnessTarget && (lowerReason.includes('esquecimento de saída') || lowerReason.includes('esquecimento de saida'));
    const isOvertimeTarget = !isForgetfulnessTarget && (lowerReason.includes('hora extra') || (target as any)?.justificationType === 'overtime');
    let isTimeDeviationTarget = lowerReason.includes('atraso') || isEarlyLeaveTarget || isEarlyEntryTarget || isForgetfulnessTarget || isOvertimeTarget;

    if (target) {
      let targetShift = target.shiftId ? shifts.find(s => s.id === target.shiftId) : undefined;
      if (!targetShift && target.employeeId && target.date) {
        targetShift = shifts.find(s => s.employeeId === target.employeeId && s.date === target.date);
      }

      if (targetShift) {
        const hasWorkedPunch = Boolean(targetShift.checkInTime) || targetShift.attendanceStatus === 'late';
        isTimeDeviationTarget = isTimeDeviationTarget || hasWorkedPunch;

        if (hasWorkedPunch) {
          // Colaborador trabalhou no dia: mantém status trabalhado (não transforma dia trabalhado em falta)
          const rejectLabel = isForgetfulnessTarget
            ? (isForgetExitTarget
                ? '[AJUSTE GESTOR: Esquecimento de Saída Não Aceito]'
                : '[AJUSTE GESTOR: Esquecimento de Entrada Não Aceito]')
            : isOvertimeTarget
              ? '[AJUSTE GESTOR: Hora Extra Não Homologada]'
              : isEarlyLeaveTarget
                ? '[AJUSTE GESTOR: Saída Antecipada Não Abonada]'
                : isEarlyEntryTarget
                  ? '[AJUSTE GESTOR: Entrada Antecipada Não Homologada]'
                  : '[AJUSTE GESTOR: Débito de Atraso Confirmado]';
          const baseNotes = isOvertimeTarget
            ? stripOvertimeDecisionTags(targetShift.notes)
            : (targetShift.notes || '');
          const updatedNotes = baseNotes.includes(rejectLabel)
            ? baseNotes
            : `${baseNotes ? `${baseNotes} | ` : ''}${rejectLabel}`;
          const preservedStatus: Shift['attendanceStatus'] = targetShift.attendanceStatus === 'late' ? 'late' : (targetShift.attendanceStatus || 'present');
          const updatedShift: Shift = { ...targetShift, attendanceStatus: preservedStatus, notes: updatedNotes };
          setShifts(prev => prev.map(s => s.id === targetShift!.id ? updatedShift : s));
          await updateShiftSupabase(updatedShift);

          if (!isOvertimeTarget && !isForgetfulnessTarget && !isEarlyEntryTarget && (isEarlyLeaveTarget || lowerReason.includes('atraso'))) {
            const targetEmp = employees.find(e => e.id === targetShift!.employeeId);
            const classified = classifyShiftAttendance({
              shift: updatedShift,
              employee: targetEmp,
              justifications,
            });
            const debitMin = isEarlyLeaveTarget ? classified.earlyLeaveMinutes : classified.lateMinutes;
            if (debitMin > 0) {
              const savedMov = await createTimeBankMovementSupabase({
                companyId: targetEmp?.companyId || activeEmployee?.companyId,
                employeeId: targetShift.employeeId,
                shiftId: targetShift.id,
                referenceDate: classified.dateIso || normalizeDateToISO(targetShift.date) || getTodayDateString(),
                type: isEarlyLeaveTarget ? 'debito_saida_antecipada' : 'debito_atraso',
                minutes: -debitMin,
                multiplier: 1,
                reason: feedback,
                createdById: activeEmployee?.id,
              });
              appendTimeBankMovement(savedMov);
            }
          }
        } else {
          setShifts(prev => prev.map(s => s.id === targetShift!.id ? { ...s, attendanceStatus: 'absent' } : s));
          await updateShiftAttendanceStatusSupabase(targetShift.id, 'absent');
        }
      }
    }

    if (target?.employeeId) {
      const justificationLabel = isOvertimeTarget
        ? 'hora extra'
        : isForgetfulnessTarget
          ? 'esquecimento de ponto'
          : isTimeDeviationTarget
            ? 'justificativa de horário'
            : 'atestado/ausência';
      void logAuditEvent({
        actor: activeEmployee,
        module: 'aprovacoes',
        action: 'recusar',
        entityName: 'justificativa',
        entityId: id,
        targetName: target.employeeName || 'Colaborador',
        summary: `Recusou ${justificationLabel} de ${target.employeeName || 'colaborador'} (${target.date}). Motivo: "${feedback}".`,
        metadata: { tipo: justificationLabel, data: target.date, parecer: feedback },
      });
      await createNotificationSupabase({
        targetEmployeeId: target.employeeId,
        title: isTimeDeviationTarget ? 'Justificativa Recusada' : 'Atestado Recusado',
        message: isTimeDeviationTarget
          ? `Sua justificativa de horário para ${target.date} não foi homologada. Motivo: "${feedback}".`
          : `Seu atestado médico para ${target.date} não foi homologado. Motivo: "${feedback}".`,
        type: 'justification',
      });
    }
    if (!silentToast) {
      showToast(
        isTimeDeviationTarget ? 'Justificativa Recusada' : 'Atestado Recusado',
        'A justificativa foi marcada como não homologada no Supabase.',
        'info'
      );
    }
  };

  const handleConfirmTimeBankDebit = async (
    shiftId: string,
    kind: 'delay' | 'early_leave',
    customFeedback?: string
  ) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta e auditoria. O débito no Banco de Horas é exclusivo do Gestor.', 'error');
      return;
    }
    const targetShift = shifts.find(s => s.id === shiftId);
    if (!targetShift) return;

    const targetEmp = employees.find(e => e.id === targetShift.employeeId);
    const tag =
      kind === 'early_leave'
        ? '[AJUSTE GESTOR: Saída Antecipada Não Abonada]'
        : '[AJUSTE GESTOR: Débito de Atraso Confirmado]';

    const updatedNotes = targetShift.notes?.includes(tag)
      ? targetShift.notes
      : `${targetShift.notes ? `${targetShift.notes} | ` : ''}${tag}`;
    const updatedShift: Shift = { ...targetShift, notes: updatedNotes };
    setShifts(prev => prev.map(s => s.id === shiftId ? updatedShift : s));
    await updateShiftSupabase(updatedShift);

    const classified = classifyShiftAttendance({
      shift: updatedShift,
      employee: targetEmp,
      justifications,
    });
    const debitMin = kind === 'early_leave' ? classified.earlyLeaveMinutes : classified.lateMinutes;
    if (debitMin > 0) {
      const refIso = classified.dateIso || normalizeDateToISO(targetShift.date) || getTodayDateString();
      const savedMov = await createTimeBankMovementSupabase({
        companyId: targetEmp?.companyId || activeEmployee?.companyId,
        employeeId: targetShift.employeeId,
        shiftId: targetShift.id,
        referenceDate: refIso,
        type: kind === 'early_leave' ? 'debito_saida_antecipada' : 'debito_atraso',
        minutes: -debitMin,
        multiplier: 1,
        reason:
          customFeedback ||
          (kind === 'early_leave'
            ? `Débito de saída antecipada (${debitMin} min)`
            : `Débito de atraso confirmado (${debitMin} min)`),
        createdById: activeEmployee?.id,
      });
      appendTimeBankMovement(savedMov);
      void logAuditEvent({
        actor: activeEmployee,
        module: 'banco_horas',
        action: 'lancar',
        entityName: 'banco_horas',
        entityId: savedMov?.id || shiftId,
        targetName: targetEmp?.name || 'Colaborador',
        summary: `Confirmou débito no Banco de Horas de ${targetEmp?.name || 'colaborador'} (-${debitMin} min) referente a ${kind === 'early_leave' ? 'saída antecipada' : 'atraso'} em ${formatDateBR(targetShift.date)}.`,
        metadata: {
          movimento: kind === 'early_leave' ? 'debito_saida_antecipada' : 'debito_atraso',
          minutos: -debitMin,
          dataReferencia: refIso,
          ...(customFeedback ? { motivo: customFeedback } : {}),
        },
      });
    }
  };

  const handleCreateTimeBankManualMovement = async (payload: {
    employeeId: string;
    type: TimeBankMovementType;
    minutes: number;
    referenceDate: string;
    reason: string;
    destination?: OvertimeDestination;
  }) => {
    if (isRhUser) {
      showToast('Acesso Restrito', 'O perfil RH atua em modo consulta no Banco de Horas. Ajustes manuais e baixas são exclusivos do Gestor.', 'error');
      return;
    }
    const targetEmp = employees.find(e => e.id === payload.employeeId);
    const refIso = normalizeDateToISO(payload.referenceDate) || getTodayDateString();
    const expiryMonths = Math.max(1, Math.min(12, Number(targetEmp?.timeBankExpiryMonths) || DEFAULT_TIME_BANK_EXPIRY_MONTHS));

    const saved = await createTimeBankMovementSupabase({
      companyId: targetEmp?.companyId || activeEmployee?.companyId,
      employeeId: payload.employeeId,
      referenceDate: refIso,
      type: payload.type,
      minutes: Math.trunc(payload.minutes),
      destination: payload.destination,
      multiplier: 1,
      expiresAt: payload.minutes > 0 ? addMonthsToIsoDate(refIso, expiryMonths) : undefined,
      reason: payload.reason,
      createdById: activeEmployee?.id,
    });
    appendTimeBankMovement(saved);

    const signedStrAudit = `${payload.minutes >= 0 ? '+' : '-'}${formatMinutesToHoursString(Math.abs(payload.minutes))}`;
    void logAuditEvent({
      actor: activeEmployee,
      module: 'banco_horas',
      action: 'lancar',
      entityName: 'banco_horas',
      entityId: saved?.id || payload.employeeId,
      targetName: targetEmp?.name || 'Colaborador',
      summary: `Lançou ${payload.type === 'pagamento_folha' ? 'baixa para folha' : 'movimento manual'} (${signedStrAudit}) no Banco de Horas de ${targetEmp?.name || 'colaborador'} em ${formatDateBR(refIso)}. Motivo: "${payload.reason}".`,
      metadata: {
        movimento: payload.type,
        minutos: Math.trunc(payload.minutes),
        dataReferencia: refIso,
        motivo: payload.reason,
      },
    });

    if (targetEmp?.id) {
      const signedStr = `${payload.minutes >= 0 ? '+' : '-'}${formatMinutesToHoursString(Math.abs(payload.minutes))}`;
      await createNotificationSupabase({
        targetEmployeeId: targetEmp.id,
        title: payload.type === 'pagamento_folha' ? 'Fechamento de Banco de Horas p/ Folha' : 'Movimentação no Banco de Horas',
        message: `Registro no seu Banco de Horas (${signedStr}) em ${formatDateBR(refIso)}. Motivo: "${payload.reason}".`,
        type: 'approval',
      });
    }

    showToast(
      payload.type === 'pagamento_folha' ? 'Baixa p/ Folha Registrada' : 'Lançamento Registrado',
      `Movimento de ${payload.minutes >= 0 ? '+' : '-'}${formatMinutesToHoursString(Math.abs(payload.minutes))} salvo para ${targetEmp?.name || 'colaborador'}.`,
      'success'
    );
  };

  const handleApprovePjReport = async (id: string) => {
    // Restrição: homologação de entregas PJ é exclusiva do perfil Gestor (RH não homologa PJ)
    const isRh = activeEmployee?.isRh || activeEmployee?.roleType === 'rh' || activeEmployee?.isMasterManager;
    if (isRh) {
      showToast('Acesso Restrito', 'A homologação de entregas PJ cabe exclusivamente ao Gestor de Setor.', 'error');
      return;
    }
    const feedback = 'Entregas e horas homologadas pelo gestor.';
    const target = pjReports.find(p => p.id === id);
    setPjReports(prev => prev.map(p => p.id === id ? { ...p, status: 'approved', managerFeedback: feedback } : p));
    await updatePjReportStatusSupabase(id, 'approved', feedback);
    const targetEmpPj = employees.find(e => e.id === target?.employeeId);
    void logAuditEvent({
      actor: activeEmployee,
      module: 'pj',
      action: 'aprovar',
      entityName: 'relatorio_pj',
      entityId: id,
      targetName: targetEmpPj?.name || target?.employeeName || 'Prestador PJ',
      summary: `Homologou relatório PJ de ${targetEmpPj?.name || target?.employeeName || 'prestador PJ'} (período "${target?.period || '—'}", ${target?.hoursWorked ?? 0}h).`,
      metadata: {
        periodo: target?.period || null,
        horas: target?.hoursWorked ?? 0,
        parecer: feedback,
      },
    });
    if (target?.employeeId) {
      await createNotificationSupabase({
        targetEmployeeId: target.employeeId,
        title: 'Entregas PJ Aprovadas',
        message: `Seu relatório de entregas e horas do período "${target.period}" (${target.hoursWorked}h) foi aprovado pelo gestor.`,
        type: 'approval',
      });
    }
    showToast('Relatório PJ Aprovado', 'Horas e entregas homologadas com sucesso.', 'success');
  };

  const handleRejectPjReport = async (id: string, reason?: string) => {
    // Restrição: solicitação de ajustes em entregas PJ é exclusiva do perfil Gestor (RH não homologa PJ)
    const isRh = activeEmployee?.isRh || activeEmployee?.roleType === 'rh' || activeEmployee?.isMasterManager;
    if (isRh) {
      showToast('Acesso Restrito', 'A solicitação de ajustes em entregas PJ cabe exclusivamente ao Gestor de Setor.', 'error');
      return;
    }
    const feedback = reason || 'Ajustes solicitados pelo gestor.';
    const target = pjReports.find(p => p.id === id);
    setPjReports(prev => prev.map(p => p.id === id ? { ...p, status: 'rejected', managerFeedback: feedback } : p));
    await updatePjReportStatusSupabase(id, 'rejected', feedback);
    const targetEmpPj = employees.find(e => e.id === target?.employeeId);
    void logAuditEvent({
      actor: activeEmployee,
      module: 'pj',
      action: 'recusar',
      entityName: 'relatorio_pj',
      entityId: id,
      targetName: targetEmpPj?.name || target?.employeeName || 'Prestador PJ',
      summary: `Solicitou ajustes no relatório PJ de ${targetEmpPj?.name || target?.employeeName || 'prestador PJ'} (período "${target?.period || '—'}"). Motivo: "${feedback}".`,
      metadata: {
        periodo: target?.period || null,
        horas: target?.hoursWorked ?? 0,
        parecer: feedback,
      },
    });
    if (target?.employeeId) {
      await createNotificationSupabase({
        targetEmployeeId: target.employeeId,
        title: 'Ajustes Solicitados em Entregas PJ',
        message: `O gestor solicitou ajustes no relatório do período "${target.period}". Motivo: "${feedback}".`,
        type: 'approval',
      });
    }
    showToast('Relatório PJ Recusado', 'Status atualizado com solicitação de ajustes.', 'info');
  };

  const handleLogout = async () => {
    try {
      const backendBase = (import.meta.env.VITE_BACKEND_URL || import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
      const logoutEndpoints = [
        ...(backendBase ? [`${backendBase}/api/auth/logout`] : []),
        '/api/auth/logout',
        ...(import.meta.env.DEV ? ['http://localhost:5000/api/auth/logout'] : []),
      ];
      for (const endpoint of logoutEndpoints) {
        try {
          const res = await fetch(endpoint, { method: 'POST', credentials: 'include' });
          if (res.ok) break;
        } catch {}
      }
    } catch {}
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('Erro ao deslogar do Supabase:', err);
    }
    try {
      safeStorage.clearSession();
      safeStorage.removeItem('pontual_active_user');
      safeStorage.removeItem('pontual_role');
      safeStorage.removeItem('pontual_google_avatar');
      safeStorage.removeItem('pontual_auth_token');

      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem('pontual_active_user');
        window.sessionStorage.removeItem('pontual_role');
        window.sessionStorage.removeItem('pontual_google_avatar');
        window.sessionStorage.removeItem('pontual_auth_token');
        window.localStorage.removeItem('pontual_active_user');
        window.localStorage.removeItem('pontual_role');
        window.localStorage.removeItem('pontual_google_avatar');
        window.localStorage.removeItem('pontual_auth_token');

        // Limpa tokens de autenticação do Supabase residuais no storage
        try {
          Object.keys(window.localStorage || {}).forEach(k => {
            if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
              window.localStorage.removeItem(k);
            }
          });
          Object.keys(window.sessionStorage || {}).forEach(k => {
            if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
              window.sessionStorage.removeItem(k);
            }
          });
        } catch {}
      }
    } catch {}
    setEmployees([]);
    setShifts([]);
    setRequests([]);
    setJustifications([]);
    setNotifications([]);
    setReminders([]);
    setPjReports([]);
    setTimeBankMovements([]);
    setIsAuthenticated(false);
    setShowLogin(true);
  };

  const handleAddEmployee = async (newEmp: Employee) => {
    const cleanEmail = (newEmp.email || '').trim().toLowerCase();

    // Verificação preventiva local na equipe carregada
    if (cleanEmail && employees.some(e => (e.email || '').trim().toLowerCase() === cleanEmail)) {
      showToast(
        'E-mail já cadastrado',
        `O e-mail "${newEmp.email}" já está cadastrado no sistema. Não é possível cadastrar novamente.`,
        'error'
      );
      throw new Error(`O e-mail "${newEmp.email}" já está cadastrado no sistema.`);
    }

    try {
      // Salva diretamente na tabela TAB_Colaborador do Supabase e vincula ao gestor ativo (M:N)
      const saved = await createColaboradorSupabase(newEmp, activeEmployee?.id);
      setEmployees(prev => [...prev, saved]);
      void logAuditEvent({
        actor: activeEmployee,
        module: 'equipe',
        action: 'criar',
        entityName: 'colaborador',
        entityId: saved.id,
        targetName: saved.name,
        summary: `Cadastrou ${saved.name} (${saved.role} • ${saved.department} • ${saved.contractType || 'CLT'}).`,
        after: {
          cargo: saved.role,
          departamento: saved.department,
          contrato: saved.contractType || 'CLT',
          perfil: saved.roleType || 'colaborador',
          ...(saved.contractType === 'PJ'
            ? {
                valorHoraPj: saved.hourlyRate ?? null,
                cotaMensalPj: saved.monthlyHoursQuota ?? null,
              }
            : {}),
        },
      });
    } catch (err: any) {
      console.warn('Erro ao salvar colaborador:', err);
      // Se for erro de duplicidade de e-mail, NÃO salva localmente e propaga o erro!
      if (err?.message?.includes('já está cadastrado') || err?.message?.includes('DUPLICATE_EMAIL')) {
        showToast(
          'E-mail já cadastrado',
          `O e-mail informado já pertence a outro usuário. Cadastro não permitido.`,
          'error'
        );
        throw err;
      }
      // Fallback offline apenas para falha de conexão com banco
      setEmployees(prev => [...prev, newEmp]);
    }
    const newNotif: NotificationItem = {
      id: `notif-${Date.now()}`,
      title: 'Novo Colaborador Cadastrado',
      message: `${newEmp.name} foi adicionado(a) à equipe e salvo no Supabase (${newEmp.role} - ${newEmp.contractType || 'CLT'}).`,
      type: 'system',
      timestamp: 'Agora',
      read: false,
    };
    setNotifications(prev => [newNotif, ...prev]);

    // Mensagem indicando que o colaborador foi salvo com sucesso!
    showToast(
      'Colaborador salvo com sucesso!',
      `${newEmp.name} foi adicionado(a) à equipe como ${newEmp.role || 'Colaborador'}.`,
      'success'
    );
  };

  const handleOpenShiftDetails = (shift: Shift) => {
    setSelectedShiftForDetail(shift);
    setSelectedShiftTrainingInfo(null);
    setIsDetailModalOpen(true);
    if (shift.type === 'training') {
      void fetchTrainingInfoForShift(shift, activeEmployee?.companyId, employees)
        .then((info) => setSelectedShiftTrainingInfo(info))
        .catch(() => setSelectedShiftTrainingInfo(null));
    }
  };

  const visibleEmployees = React.useMemo(() => {
    const isRhUser = activeEmployee?.isRh || activeEmployee?.roleType === 'rh' || activeEmployee?.isMasterManager;
    if (isRhUser) {
      return employees;
    }
    return employees.filter(e => e.id === activeEmployee?.id || (e.managerIds && e.managerIds.includes(activeEmployee?.id)));
  }, [employees, activeEmployee]);

  const pendingRequestsCount =
    requests.filter(r => r.status === 'pending' && !(r.type === 'swap' && r.peerStatus === 'pending')).length +
    justifications.filter(j => j.status === 'pending').length;
  const myRequests = requests.filter(r => r.employeeId === activeEmployee.id);
  const incomingSwapRequests = requests.filter(r => r.type === 'swap' && r.targetEmployeeId === activeEmployee.id && r.peerStatus === 'pending');
  const myJustifications = justifications.filter(j => j.employeeId === activeEmployee.id);

  const isManagerLight = currentRole === 'manager' && !isDark;

  // Se o usuário não estiver autenticado, exibe a tela de Login oficial integrada ao Supabase
  if (!isAuthenticated) {
    if (!showLogin) {
      return (
        <LandingView
          onGoToLogin={() => {
            try {
              window.history.pushState({ page: 'login' }, '', '/?login=true');
            } catch {}
            setShowLogin(true);
          }}
        />
      );
    }

    return (
      <LoginView
        onLoginSuccess={handleLoginSuccess}
        externalFeedback={authFeedback}
        onBackToLanding={() => {
          try {
            window.history.pushState({ page: 'landing' }, '', '/');
          } catch {}
          setShowLogin(false);
        }}
      />
    );
  }

  const managedTeamMemberCount = (() => {
    const directCount = employees.filter(
      (e) => e.id !== activeEmployee?.id && (e.managerIds || []).includes(activeEmployee?.id)
    ).length;
    if (directCount === 0 && canEditManagerTeamBranding(activeEmployee)) {
      return Math.max(0, employees.length - 1);
    }
    return directCount;
  })();

  return (
    <div className={`min-h-screen flex flex-col font-sans transition-colors duration-200 selection:bg-[#BBF7D0] selection:text-[#166534] ${
      isManagerLight ? 'bg-[#f8fafc] text-slate-900' : 'bg-[#0B0B0E] text-slate-100'
    }`}>
      
      {/* Top Global Header Bar — Design moderno com suporte para Gestor e Colaborador */}
      <header className={`backdrop-blur-xl border-b px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-xs sticky top-0 z-50 shadow-md transition-colors ${
        !isDark ? 'bg-white/95 border-slate-200 text-slate-800' : 'bg-[#0D0F15]/95 border-[#222634]/80 text-white'
      }`}>
        {/* Left: Logo (Clicável: retorna ao painel inicial) */}
        <button
          type="button"
          onClick={handleNavigateHome}
          className="flex items-center gap-2.5 sm:gap-3 min-w-0 cursor-pointer hover:opacity-80 active:scale-95 transition-all text-left bg-transparent border-0 p-0 focus:outline-none"
          title={customHeaderBrandName ? `Pontual — ${customHeaderBrandName} (Ir para o Painel Inicial)` : 'Ir para o Painel Inicial'}
          aria-label={customHeaderBrandName ? `Pontual ${customHeaderBrandName} — Ir para o Painel Inicial` : 'Ir para o Painel Inicial'}
        >
          {!headerLogoError ? (
            <img
              src={!isDark ? logoWideDark : logoWideLight}
              alt="Pontual"
              className="h-6 sm:h-7 w-auto object-contain select-none shrink-0"
              onError={() => setHeaderLogoError(true)}
            />
          ) : (
            <span className={`${!isDark ? 'text-slate-900' : 'text-white'} font-extrabold text-sm tracking-tight shrink-0`}>
              Pontual
            </span>
          )}
          {customHeaderBrandName && (
            <>
              <span
                aria-hidden="true"
                className={`h-5 sm:h-6 w-px shrink-0 ${!isDark ? 'bg-slate-300' : 'bg-white/20'}`}
              />
              <span
                className={`font-extrabold text-sm sm:text-base tracking-tight truncate max-w-[140px] sm:max-w-[260px] md:max-w-[380px] ${!isDark ? 'text-slate-900' : 'text-white'}`}
                title={customHeaderBrandName}
              >
                {customHeaderBrandName}
              </span>
            </>
          )}
        </button>

        {/* Right: Perfil (mobile) + Tema + Sair (desktop) */}
        <div className="flex items-center gap-2 sm:gap-2.5 ml-auto shrink-0">
          {/* Foto de Perfil — Apenas no Mobile (no desktop já fica na barra lateral) */}
          <button
            type="button"
            onClick={() => setIsProfileModalOpen(true)}
            aria-label="Meu Perfil"
            title="Meu Perfil"
            className="md:hidden relative cursor-pointer shrink-0 group"
          >
            <img
              src={activeEmployee.avatar}
              alt={activeEmployee.name}
              className="w-7 h-7 rounded-full object-cover ring-2 ring-[#F89847]/70 group-hover:ring-[#F89847] active:scale-95 transition-all shadow-xs"
            />
            <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 border border-white dark:border-[#0D0F15]" />
          </button>

          {/* Botão de Tema Moderno (Claro / Escuro) ativo tanto para Gestor quanto para Colaborador */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={!isDark ? 'Ativar tema escuro' : 'Ativar tema claro'}
            title={!isDark ? 'Ativar tema escuro' : 'Ativar tema claro'}
            className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl border transition-all cursor-pointer ${
              !isDark
                ? 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200/80 hover:text-slate-900'
                : 'border-[#252A3A] bg-[#151822] text-slate-300 hover:text-white hover:bg-[#96183c] hover:border-[#96183c]'
            }`}
          >
            {!isDark ? (
              <Moon className="w-4 h-4 text-slate-700" />
            ) : (
              <Sun className="w-4 h-4 text-amber-400" />
            )}
            <span className="hidden sm:inline font-semibold">
              {!isDark ? 'Escuro' : 'Claro'}
            </span>
          </button>

          {/* Botão Sair / Logout — Apenas no Desktop */}
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sair da conta"
            title="Sair da conta e voltar ao Login"
            className={`hidden md:flex items-center gap-1.5 px-3 py-2 rounded-xl border transition-all cursor-pointer ${
              !isDark
                ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:border-rose-300'
                : 'border-rose-900/40 bg-rose-950/20 text-rose-300 hover:bg-rose-900/40 hover:text-white'
            }`}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="font-semibold">Sair</span>
          </button>
        </div>
      </header>

      {/* RENDER VIEW ACCORDING TO ROLE */}
      {currentRole === 'manager' ? (
        /* MANAGER VIEW (Full screen width) */
        <div className={`flex-1 w-full flex flex-col min-h-0 manager-scope ${theme}`}>
          <ManagerView
            activeTab={managerActiveTab}
            onTabChange={setManagerActiveTab}
            employees={visibleEmployees}
            shifts={shifts}
            activeEmployee={activeEmployee}
            notificationsCount={notifications.filter(n => !n.read).length}
            onAddShift={handleAddShift}
            onTrainingShiftCreated={(createdShift) => {
              setShifts(prev => [createdShift, ...prev.filter(s => s.id !== createdShift.id)]);
            }}
            onUpdateShift={handleUpdateShift}
            onDeleteShift={handleDeleteShift}
            onDeleteShiftsBulk={handleDeleteShiftsBulk}
            onAddEmployee={handleAddEmployee}
            onUpdateEmployee={handleUpdateEmployee}
            onUpdateEmployeesBatch={handleUpdateEmployeesBatch}
            onDeactivateEmployee={handleDeactivateEmployee}
            onOpenRequests={() => setIsManagerRequestsModalOpen(true)}
            onOpenChat={() => setIsChatModalOpen(true)}
            onOpenNotifications={() => setIsNotificationsModalOpen(true)}
            pendingRequestsCount={pendingRequestsCount}
            unreadChatCount={unreadChatCount}
            onResetUnreadChat={resetUnreadChatCount}
            onChatViewActive={setIsChatViewActive}
            onOpenProfile={() => setIsProfileModalOpen(true)}
            justifications={justifications}
            requests={requests}
            pjReports={pjReports}
            timeBankMovements={timeBankMovements}
            onApproveRequest={handleApproveRequest}
            onRejectRequest={handleRejectRequest}
            onCreateDirectTimeOff={handleCreateDirectTimeOff}
            onUpdateRequest={handleManagerUpdateRequest}
            onApproveJustification={handleApproveJustification}
            onRejectJustification={handleRejectJustification}
            onHomologateShiftOvertime={handleHomologateShiftOvertime}
            onConfirmTimeBankDebit={handleConfirmTimeBankDebit}
            onCreateTimeBankMovement={handleCreateTimeBankManualMovement}
            onApprovePjReport={handleApprovePjReport}
            onRejectPjReport={handleRejectPjReport}
          />
        </div>
      ) : (
        /* EMPLOYEE VIEW */
        <div className={`flex-1 flex flex-col md:flex-row overflow-hidden ${employeeTab === 'requests' || (employeeTab === 'justifications' && activeEmployee.contractType !== 'PJ') ? (!isDark ? 'bg-[#f4f5f8]' : 'colaborador-page-container') : (!isDark ? 'bg-[#f4f5f8]' : (employeeTab === 'chat' ? 'bg-[#0F1117]' : 'bg-[#050104]'))}`}>
          {/* Full-height Collapsible Sidebar on Desktop / Horizontal Sub-Header Bar on Mobile */}
          <EmployeeSidebar
            activeTab={
              activeEmployee.contractType === 'PJ'
                ? (employeeTab === 'chat' || employeeTab === 'pj_reports' || employeeTab === 'trainings' || employeeTab === 'requests' ? employeeTab : 'overview')
                : (employeeTab === 'pj_reports' ? 'overview' : employeeTab)
            }
            onTabChange={(tab) => {
              setEmployeeTab(tab);
              if (tab === 'chat') {
                resetUnreadChatCount();
              }
            }}
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed(prev => !prev)}
            activeEmployee={activeEmployee}
            employees={employees}
            onSelectEmployee={(emp) => {
              setActiveEmployee(emp);
              setEmployeeTab('overview');
              safeStorage.setItem('pontual_active_user', JSON.stringify({
                ...emp,
                Idf_Colaborador: emp.id,
                Nme_Colaborador: emp.name,
                Eml_Corporativo: emp.email,
                Tpo_Perfil: emp.roleType || 'colaborador',
                Tpo_Cargo: emp.role,
                Des_Departamento: emp.department,
                Des_Avatar_Url: emp.avatar,
                Cod_Matricula: emp.registrationId,
                Flg_Gestor_Master: emp.isMasterManager,
                Flg_Ativo: true,
                Idf_Empresa: emp.companyId,
                companyId: emp.companyId,
                isRh: emp.isRh,
                roleType: emp.roleType,
                contractType: emp.contractType,
                contractStartDate: emp.contractStartDate,
                contractEndDate: emp.contractEndDate,
                monthlyHoursQuota: emp.monthlyHoursQuota,
                hourlyRate: emp.hourlyRate
              }));
            }}
            notifications={notifications}
            onOpenNotifications={() => setIsNotificationsModalOpen(true)}
            unreadChatCount={unreadChatCount}
            incomingSwapCount={incomingSwapRequests.length}
            isLightTheme={!isDark}
            onOpenProfile={() => setIsProfileModalOpen(true)}
          />

          {/* Main Content */}
          <main className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 relative">
            <EmployeePendingAcknowledgmentsBanner employee={activeEmployee} isDark={isDark} />
            {/* Tab 1: Overview & Digital Punch Clock (Apenas CLT / Temporário) */}
            {activeEmployee.contractType !== 'PJ' && (employeeTab === 'overview' || employeeTab === 'pj_reports') && (() => {
              const todayIso = getTodayDateString();
              const filteredReminders = (reminders || []).filter(rem => {
                if (rem.completed) return false;
                if (rem.date && normalizeDateToISO(rem.date) < todayIso) return false;
                if (!rem.assignedEmployeeIds || rem.assignedEmployeeIds.length === 0) return true;
                return rem.assignedEmployeeIds.includes(activeEmployee.id);
              });

              return (
                <EmployeeMainView
                  employee={activeEmployee}
                  shifts={shifts}
                  reminders={filteredReminders}
                  onCheckIn={handleCheckIn}
                  onNavigateToCalendar={() => setEmployeeTab('calendar')}
                  onNavigateToRequests={() => setEmployeeTab('requests')}
                  onNavigateToJustifications={() => setEmployeeTab('justifications')}
                  onNavigateToPjReports={() => setEmployeeTab('pj_reports')}
                  onShiftClick={handleOpenShiftDetails}
                  isLightTheme={!isDark}
                  employees={employees}
                  justifications={justifications}
                  requests={requests}
                  timeBankMovements={timeBankMovements}
                  onOpenJustificationModal={handleOpenJustificationModal}
                />
              );
            })()}

            {/* Tab PJ: Painel & Notas PJ (overview) OU Timesheet & Entregas PJ (pj_reports) */}
            {activeEmployee.contractType === 'PJ' && (employeeTab === 'pj_reports' || employeeTab === 'overview' || employeeTab === 'calendar' || employeeTab === 'justifications') && (() => {
              const todayIso = getTodayDateString();
              const pjReminders = (reminders || []).filter(rem => {
                if (rem.completed) return false;
                if (rem.date && normalizeDateToISO(rem.date) < todayIso) return false;
                if (!rem.assignedEmployeeIds || rem.assignedEmployeeIds.length === 0) return true;
                return rem.assignedEmployeeIds.includes(activeEmployee.id);
              });

              return (
                <PjDeliverablesView
                  employee={activeEmployee}
                  isDark={isDark}
                  activeSubView={employeeTab === 'pj_reports' ? 'timesheet' : 'overview'}
                  reminders={pjReminders}
                  employees={employees}
                  onNavigateToCalendar={() => setEmployeeTab('calendar')}
                  onNavigateToTimesheet={() => setEmployeeTab('pj_reports')}
                  onReportCreated={(created) => {
                    setPjReports(prev => [created, ...prev.filter(p => p.id !== created.id)]);
                  }}
                />
              );
            })()}

            {/* Tab 2: Monthly / Weekly Calendar */}
            {employeeTab === 'calendar' && (
              <EmployeeCalendarView
                employee={activeEmployee}
                shifts={shifts}
                timeOffRequests={requests}
                onShiftClick={handleOpenShiftDetails}
                onRequestTimeOff={() => { setEditingRequest(null); setIsSwapModalOpen(true); }}
                onSendJustification={() => { setEditingJustification(null); setJustificationPrefill(null); setIsJustificationModalOpen(true); }}
                isLightTheme={!isDark}
              />
            )}

            {/* Tab Treinamentos Ao Vivo & Presencial (CLT e PJ) */}
            {employeeTab === 'trainings' && (
              <ErrorBoundary fallbackTitle="Treinamentos" fallbackMessage="Não foi possível carregar o módulo de treinamentos.">
                <EmployeeTrainingView
                  activeEmployee={activeEmployee}
                  employees={employees}
                  isDark={isDark}
                  onShiftCreated={(createdShift) => {
                    setShifts(prev => [createdShift, ...prev.filter(s => s.id !== createdShift.id)]);
                  }}
                  onOpenCalendar={() => setEmployeeTab('calendar')}
                />
              </ErrorBoundary>
            )}

            {/* Tab 3: Folgas, Férias & Licenças (CLT, Temporário e PJ) */}
            {employeeTab === 'requests' && (
              <div
                className={`relative z-10 space-y-4 transition-colors duration-300 ${
                  !isDark ? 'text-slate-800' : 'text-white'
                }`}
              >
                {/* Modern Dashboard Banner */}
                <div
                  className={`relative overflow-hidden rounded-2xl sm:rounded-3xl border p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-xl transition-all duration-300 ${
                    !isDark
                      ? 'border-slate-200 bg-white shadow-slate-200/60'
                      : 'border-white/10 bg-[#0b0b0e]'
                  }`}
                  style={
                    !isDark
                      ? {
                          background:
                            'radial-gradient(ellipse 95% 130% at 95% 50%, rgba(150, 24, 60, 0.35) 0%, rgba(248, 150, 66, 0.23) 40%, rgba(255, 240, 172, 0.14) 65%, rgba(255, 255, 255, 0) 90%), #ffffff',
                        }
                      : {
                          background:
                            'radial-gradient(ellipse 75% 100% at 95% 50%, rgba(150, 24, 60, 0.40) 0%, rgba(248, 150, 66, 0.16) 45%, rgba(11, 11, 14, 0) 75%), #0b0b0e',
                        }
                  }
                >
                  <div className="relative z-10 space-y-2">
                    {/* Tag Superior */}
                    <div
                      className={`inline-flex items-center gap-2 px-3 py-1 rounded-full backdrop-blur-md transition-colors duration-300 ${
                        !isDark
                          ? 'bg-slate-100 border border-slate-200'
                          : 'bg-white/[0.05] border border-white/10'
                      }`}
                    >
                      <ArrowLeftRight
                        className={`w-3.5 h-3.5 ${
                          !isDark ? 'text-[#96183c]' : 'text-[#f89642]'
                        }`}
                      />
                      <span
                        className={`text-[11px] font-bold tracking-wider uppercase ${
                          !isDark ? 'text-slate-600' : 'text-slate-300'
                        }`}
                      >
                        Solicitações & Escalas
                      </span>
                    </div>

                    {/* Título */}
                    <h2 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight">
                      <span className={`block ${!isDark ? 'text-slate-900' : 'text-white'}`}>
                        Minhas Solicitações
                      </span>
                      <span className="block bg-gradient-to-r from-[#96183c] via-[#f89642] to-[#c98200] bg-clip-text text-transparent">
                        {activeEmployee.contractType === 'PJ' ? 'de Folgas e Licenças' : 'de Folga, Licença e Troca'}
                      </span>
                    </h2>

                    {/* Subtítulo */}
                    <p
                      className={`text-xs sm:text-sm font-normal max-w-xl leading-relaxed ${
                        !isDark ? 'text-slate-500' : 'text-slate-400'
                      }`}
                    >
                      Acompanhe o status dos seus pedidos enviados para a gestão
                    </p>
                  </div>

                  {/* Botão Nova Solicitação */}
                  <button
                    type="button"
                    onClick={() => { setEditingRequest(null); setIsSwapModalOpen(true); }}
                    className="relative z-10 shrink-0 self-start md:self-center px-6 py-3 rounded-full bg-gradient-to-r from-[#96183c] via-[#f89642] to-[#faf0ac] hover:brightness-110 active:scale-[0.98] text-white font-bold text-xs sm:text-sm shadow-lg shadow-[#96183c]/25 hover:shadow-[#96183c]/40 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                    <span>Nova Solicitação</span>
                  </button>
                </div>

                {/* 1. Propostas de Troca Recebidas (Aguardando Meu Aceite) */}
                {incomingSwapRequests.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
                      <h3 className={`text-xs font-bold tracking-wider uppercase font-mono flex items-center gap-2 ${
                        !isDark ? 'text-amber-800' : 'text-amber-300'
                      }`}>
                        <ArrowLeftRight className="w-4 h-4 text-amber-500" />
                        <span>Propostas de Troca Recebidas ({incomingSwapRequests.length})</span>
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {incomingSwapRequests.map(req => {
                        const shiftOnDate = shifts.find(s => s.employeeId === activeEmployee.id && s.date === req.date);

                        return (
                          <div
                            key={req.id}
                            className={`rounded-2xl border p-4 shadow-xl flex flex-col justify-between transition-all ${
                              !isDark
                                ? 'bg-gradient-to-br from-amber-50/90 to-orange-50/40 border-amber-300 text-slate-800 shadow-amber-900/5'
                                : 'bg-gradient-to-br from-amber-950/25 to-black/60 border-amber-500/40 text-white shadow-black/50'
                            }`}
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                  <img
                                    src={req.employeeAvatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100'}
                                    alt={req.employeeName}
                                    className="w-9 h-9 rounded-full object-cover border border-amber-500/40 shrink-0"
                                  />
                                  <div>
                                    <p className="text-xs font-bold leading-tight flex items-center gap-1.5 flex-wrap">
                                      <span>{req.employeeName}</span>
                                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 font-semibold border border-amber-500/30">
                                        Deseja trocar com você
                                      </span>
                                    </p>
                                    <p className="text-[11px] opacity-80 mt-0.5">
                                      Turno do dia <strong className="font-mono text-amber-600 dark:text-amber-300">{formatDateBR(req.date)}</strong>
                                      {req.shiftStartTime && req.shiftEndTime && (
                                        <span> ({req.shiftStartTime} às {req.shiftEndTime})</span>
                                      )}
                                    </p>
                                  </div>
                                </div>
                              </div>

                              <div className={`p-2.5 rounded-xl text-xs italic ${
                                !isDark ? 'bg-white/80 border border-amber-200 text-slate-700' : 'bg-black/30 border border-white/5 text-slate-300'
                              }`}>
                                "{req.reason}"
                              </div>

                              {shiftOnDate && (
                                <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300 text-[11px] font-medium flex items-center gap-1.5">
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                  <span>Aviso: Você já possui a escala "{shiftOnDate.title || 'Turno'}" ({shiftOnDate.startTime} - {shiftOnDate.endTime}) nesta mesma data!</span>
                                </div>
                              )}
                            </div>

                            <div className="mt-3.5 pt-2.5 border-t border-amber-500/20 flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => handleRejectPeerSwap(req.id)}
                                className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-all cursor-pointer"
                              >
                                Recusar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAcceptPeerSwap(req.id)}
                                className="px-4 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-600 to-teal-500 hover:brightness-110 text-white shadow-md shadow-emerald-900/20 transition-all cursor-pointer flex items-center gap-1.5"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Aceitar Troca</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 2. Minhas Solicitações Enviadas */}
                <div className="space-y-3">
                  <h3 className={`text-xs font-bold tracking-wider uppercase font-mono ${
                    !isDark ? 'text-slate-600' : 'text-slate-400'
                  }`}>
                    Minhas Solicitações Enviadas ({myRequests.length})
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {myRequests.length === 0 ? (
                    <div
                      className={`md:col-span-2 p-8 rounded-xl border text-center text-xs transition-all duration-300 ${
                        !isDark
                          ? 'bg-white border-slate-200 text-slate-500 shadow-sm'
                          : 'bg-[#0d0d10] border-white/10 text-slate-400'
                      }`}
                    >
                      Você ainda não possui solicitações de folga, licença ou troca enviadas.
                    </div>
                  ) : (
                    myRequests.map(req => {
                      const isCustomBrand = Boolean(branding?.isCustom);
                      const isPendingPeer = req.type === 'swap' && req.peerStatus === 'pending';
                      const isAcceptedPeer = req.type === 'swap' && req.peerStatus === 'accepted';
                      const isRejectedPeer = req.type === 'swap' && req.peerStatus === 'rejected';
                      const accentColor = isCustomBrand
                        ? req.type === 'swap'
                          ? 'var(--brand-accent-text)'
                          : 'var(--brand-highlight)'
                        : req.type === 'swap'
                        ? '#F59242'
                        : '#96183c';

                      const statusLabel =
                        req.status === 'approved'
                          ? 'Homologado'
                          : isRejectedPeer
                          ? 'Recusado pelo Colega'
                          : req.status === 'rejected'
                          ? 'Recusado'
                          : isAcceptedPeer
                          ? 'Aguardando Gestor'
                          : isPendingPeer
                          ? 'Aguardando Colega'
                          : 'Em Análise';

                      return (
                      <div
                        key={req.id}
                        className={`group relative rounded-2xl p-5 border transition-all duration-200 flex flex-col justify-between overflow-hidden ${
                          !isDark
                            ? 'bg-white border-slate-200 shadow-sm hover:border-slate-300 hover:shadow-md'
                            : 'bg-[#15161b] border-[#282a33] hover:border-white/20'
                        }`}
                        style={{
                          boxShadow: !isDark ? '0 2px 10px rgba(0,0,0,0.04)' : '0 4px 16px rgba(0,0,0,0.35)',
                          borderLeft: `3px solid ${accentColor}`,
                        }}
                      >
                        {/* Top Header: Badge, Status Tag & Actions */}
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className="inline-flex items-center gap-1.5 text-[10px] font-bold font-mono px-2.5 py-0.5 rounded-full uppercase tracking-wider"
                              style={
                                isCustomBrand
                                  ? req.type === 'swap'
                                    ? {
                                        background: `color-mix(in srgb, var(--brand-accent) ${!isDark ? '16%' : '18%'}, transparent)`,
                                        color: 'var(--brand-accent-text)',
                                        border: `1px solid color-mix(in srgb, var(--brand-accent-text) ${!isDark ? '38%' : '42%'}, transparent)`,
                                      }
                                    : {
                                        background: `color-mix(in srgb, var(--brand-primary) ${!isDark ? '12%' : '22%'}, transparent)`,
                                        color: 'var(--brand-highlight)',
                                        border: `1px solid color-mix(in srgb, var(--brand-highlight) ${!isDark ? '35%' : '45%'}, transparent)`,
                                      }
                                  : req.type === 'swap'
                                  ? {
                                      background: !isDark ? '#fff7ed' : 'rgba(245, 146, 66, 0.14)',
                                      color: !isDark ? '#c2410c' : '#F59242',
                                      border: !isDark ? '1px solid #fed7aa' : '1px solid rgba(245, 146, 66, 0.3)',
                                    }
                                  : {
                                      background: !isDark ? '#fff1f2' : 'rgba(150, 24, 60, 0.22)',
                                      color: !isDark ? '#96183c' : '#F9DE97',
                                      border: !isDark ? '1px solid #fecdd3' : '1px solid rgba(150, 24, 60, 0.4)',
                                    }
                              }
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ background: accentColor }}
                              />
                              {req.type === 'swap' ? 'Troca de Turno' : getTimeOffTypeMeta(req.timeOffType).shortLabel}
                            </span>

                            <span
                              className={`text-[11px] font-mono px-2.5 py-0.5 rounded-lg border ${
                                req.status === 'approved'
                                  ? !isDark
                                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                    : 'text-emerald-400 bg-[#0e0f12] border-emerald-500/30'
                                  : req.status === 'rejected' || isRejectedPeer
                                  ? !isDark
                                    ? 'text-rose-700 bg-rose-50 border-rose-200'
                                    : 'text-rose-400 bg-[#0e0f12] border-rose-500/30'
                                  : !isDark
                                  ? 'text-slate-600 bg-slate-100 border-slate-200'
                                  : 'text-slate-400 bg-[#0e0f12] border-[#282a33]'
                              }`}
                            >
                              {statusLabel}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRequest(req);
                                setIsSwapModalOpen(true);
                              }}
                              className={`p-1.5 rounded-lg transition-colors cursor-pointer border ${
                                !isDark
                                  ? 'text-slate-400 hover:text-[#9F243C] hover:bg-slate-100 border-transparent hover:border-slate-300'
                                  : 'text-slate-400 hover:text-[#F59242] hover:bg-white/5 border-transparent hover:border-[#F59242]/20'
                              }`}
                              title="Editar solicitação"
                              aria-label="Editar solicitação"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRequest(req.id)}
                              className={`p-1.5 rounded-lg transition-colors cursor-pointer border ${
                                !isDark
                                  ? 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 border-transparent hover:border-rose-300'
                                  : 'text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 border-transparent hover:border-rose-500/25'
                              }`}
                              title="Excluir solicitação"
                              aria-label="Excluir solicitação"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Content: Title & Description */}
                        <div className="space-y-1.5 mb-2">
                          <h3 className={`font-bold text-sm tracking-tight leading-snug ${
                            !isDark ? 'text-slate-900' : 'text-white'
                          }`}>
                            {req.type === 'swap' && req.targetEmployeeName
                              ? `Troca com ${req.targetEmployeeName}`
                              : req.type === 'swap'
                              ? 'Solicitação de Troca de Turno'
                              : getTimeOffTypeMeta(req.timeOffType).label}
                          </h3>
                          <p className={`text-xs leading-relaxed line-clamp-2 ${
                            !isDark ? 'text-slate-600' : 'text-slate-400'
                          }`}>
                            {req.reason}
                          </p>
                        </div>

                        {/* Inner Box (Baseado no card de lembretes, sem foto) */}
                        <div className={`my-2.5 p-2.5 rounded-xl border flex items-center justify-between gap-2.5 ${
                          !isDark ? 'bg-slate-50 border-slate-200' : 'bg-[#0e0f12] border-[#282a33]'
                        }`}>
                          <div className="min-w-0 flex-1">
                            <span className={`text-[9px] uppercase font-bold tracking-wider block font-mono ${
                              !isDark ? 'text-slate-500' : 'text-slate-400'
                            }`}>
                              {req.managerNotes ? 'Parecer da Gestão' : 'Status do Pedido'}
                            </span>
                            <span className={`font-medium truncate block text-xs ${
                              !isDark ? 'text-slate-900' : 'text-white'
                            }`}>
                              {req.managerNotes || statusLabel}
                            </span>
                          </div>

                          <span
                            className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-md font-mono border ${
                              !isDark
                                ? 'text-amber-800 bg-amber-50 border-amber-200'
                                : 'text-[#F9DE97] bg-[#F59242]/10 border-[#F59242]/20'
                            }`}
                            style={
                              isCustomBrand && !isDark
                                ? {
                                    color: 'var(--brand-accent-text)',
                                    backgroundColor: 'color-mix(in srgb, var(--brand-accent) 16%, transparent)',
                                    borderColor: 'color-mix(in srgb, var(--brand-accent-text) 35%, transparent)',
                                  }
                                : undefined
                            }
                          >
                            {req.type === 'swap' ? 'Troca' : getTimeOffTypeMeta(req.timeOffType).groupLabel}
                          </span>
                        </div>

                        {req.documentUrl && (
                          <div className="mb-2">
                            <button
                              type="button"
                              onClick={() => openDocumentSafe(req.documentUrl, req.documentName)}
                              className={`inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-lg border cursor-pointer transition-colors ${
                                !isDark
                                  ? 'text-[#96183c] bg-[#96183c]/10 border-[#96183c]/25 hover:bg-[#96183c]/15'
                                  : 'text-[#F9DE97] bg-[#F59242]/10 border-[#F59242]/30 hover:bg-[#F59242]/20'
                              }`}
                            >
                              <span>📎</span>
                              <span className="truncate max-w-[220px]">{req.documentName || 'Ver comprovante'}</span>
                            </button>
                          </div>
                        )}

                        {/* Footer Row: Date Pill & CreatedAt */}
                        <div className={`pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs ${
                          !isDark ? 'border-slate-100' : 'border-white/5'
                        }`}>
                          <div className={`flex items-center gap-2 font-mono ${!isDark ? 'text-slate-600' : 'text-slate-400'}`}>
                            <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${
                              !isDark ? 'bg-slate-100 border-slate-200 text-slate-700' : 'bg-[#0e0f12] border-[#282a33] text-slate-300'
                            }`}>
                              <Calendar className={`w-3.5 h-3.5 ${!isDark ? 'text-slate-500' : 'text-slate-400'}`} />
                              <span>
                                {req.type === 'time_off'
                                  ? formatTimeOffPeriodBR(req.date, req.endDate)
                                  : formatDateBR(req.date)}
                              </span>
                            </div>
                          </div>

                          <span className={`text-[11px] font-mono ${!isDark ? 'text-slate-400' : 'text-slate-400'}`}>
                            Enviado: {req.createdAt}
                          </span>
                        </div>
                      </div>
                    );
                  })
                  )}
                </div>
              </div>
            </div>
          )}

            {/* Tab 4: Justifications & Medical Notes (Apenas CLT / Temporário) */}
            {activeEmployee.contractType !== 'PJ' && employeeTab === 'justifications' && (
              <div
                className={`relative z-10 space-y-4 transition-colors duration-300 ${
                  !isDark ? 'text-slate-800' : 'text-white'
                }`}
              >
                {/* Modern Dashboard Banner */}
                <div
                  className={`relative overflow-hidden rounded-2xl sm:rounded-3xl border p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-xl transition-all duration-300 ${
                    !isDark
                      ? 'border-slate-200 bg-white shadow-slate-200/60'
                      : 'border-white/10 bg-[#0b0b0e]'
                  }`}
                  style={
                    !isDark
                      ? {
                          background:
                            'radial-gradient(ellipse 95% 130% at 95% 50%, rgba(150, 24, 60, 0.35) 0%, rgba(248, 150, 66, 0.23) 40%, rgba(255, 240, 172, 0.14) 65%, rgba(255, 255, 255, 0) 90%), #ffffff',
                        }
                      : {
                          background:
                            'radial-gradient(ellipse 75% 100% at 95% 50%, rgba(150, 24, 60, 0.40) 0%, rgba(248, 150, 66, 0.16) 45%, rgba(11, 11, 14, 0) 75%), #0b0b0e',
                        }
                  }
                >
                  <div className="relative z-10 space-y-2">
                    {/* Tag Superior */}
                    <div
                      className={`inline-flex items-center gap-2 px-3 py-1 rounded-full backdrop-blur-md transition-colors duration-300 ${
                        !isDark
                          ? 'bg-slate-100 border border-slate-200'
                          : 'bg-white/[0.05] border border-white/10'
                      }`}
                    >
                      <FileText
                        className={`w-3.5 h-3.5 ${
                          !isDark ? 'text-[#96183c]' : 'text-[#f89642]'
                        }`}
                      />
                      <span
                        className={`text-[11px] font-bold tracking-wider uppercase ${
                          !isDark ? 'text-slate-600' : 'text-slate-300'
                        }`}
                      >
                        Atestados & Abonos
                      </span>
                    </div>

                    {/* Título */}
                    <h2 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight">
                      <span className={`block ${!isDark ? 'text-slate-900' : 'text-white'}`}>
                        Atestados Médicos
                      </span>
                      <span className="block bg-gradient-to-r from-[#96183c] via-[#f89642] to-[#c98200] bg-clip-text text-transparent">
                        & Justificativas de Ausência
                      </span>
                    </h2>

                    {/* Subtítulo */}
                    <p
                      className={`text-xs sm:text-sm font-normal max-w-xl leading-relaxed ${
                        !isDark ? 'text-slate-500' : 'text-slate-400'
                      }`}
                    >
                      Comprovantes enviados para abono e auditoria de ponto
                    </p>
                  </div>

                  {/* Botão Enviar Novo Atestado */}
                  <button
                    type="button"
                    onClick={() => { setEditingJustification(null); setJustificationPrefill(null); setIsJustificationModalOpen(true); }}
                    className="relative z-10 shrink-0 self-start md:self-center px-6 py-3 rounded-full bg-gradient-to-r from-[#96183c] via-[#f89642] to-[#faf0ac] hover:brightness-110 active:scale-[0.98] text-white font-bold text-xs sm:text-sm shadow-lg shadow-[#96183c]/25 hover:shadow-[#96183c]/40 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                    <span>Enviar Novo Atestado</span>
                  </button>
                </div>

                {/* Lista */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {myJustifications.length === 0 ? (
                    <div
                      className={`md:col-span-2 p-8 rounded-xl border text-center text-xs transition-all duration-300 ${
                        !isDark
                          ? 'bg-white border-slate-200 text-slate-500 shadow-sm'
                          : 'bg-[#0d0d10] border-white/10 text-slate-400'
                      }`}
                    >
                      Nenhuma justificativa ou atestado registrado para este perfil.
                    </div>
                  ) : (
                    myJustifications.map(just => {
                      const isCustomBrand = Boolean(branding?.isCustom);
                      const justAccentColor = isCustomBrand ? 'var(--brand-highlight)' : '#96183c';
                      const statusLabel =
                        just.status === 'approved'
                          ? 'Homologado'
                          : just.status === 'rejected'
                          ? 'Recusado'
                          : 'Em Análise';

                      return (
                      <div
                        key={just.id}
                        className={`group relative rounded-2xl p-5 border transition-all duration-200 flex flex-col justify-between overflow-hidden ${
                          !isDark
                            ? 'bg-white border-slate-200 shadow-sm hover:border-slate-300 hover:shadow-md'
                            : 'bg-[#15161b] border-[#282a33] hover:border-white/20'
                        }`}
                        style={{
                          boxShadow: !isDark ? '0 2px 10px rgba(0,0,0,0.04)' : '0 4px 16px rgba(0,0,0,0.35)',
                          borderLeft: `3px solid ${justAccentColor}`,
                        }}
                      >
                        {/* Top Header: Badge, Status Tag & Actions */}
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className="inline-flex items-center gap-1.5 text-[10px] font-bold font-mono px-2.5 py-0.5 rounded-full uppercase tracking-wider"
                              style={
                                isCustomBrand
                                  ? {
                                      background: `color-mix(in srgb, var(--brand-primary) ${!isDark ? '12%' : '22%'}, transparent)`,
                                      color: 'var(--brand-highlight)',
                                      border: `1px solid color-mix(in srgb, var(--brand-highlight) ${!isDark ? '35%' : '45%'}, transparent)`,
                                    }
                                  : {
                                      background: !isDark ? '#fff1f2' : 'rgba(150, 24, 60, 0.22)',
                                      color: !isDark ? '#96183c' : '#F9DE97',
                                      border: !isDark ? '1px solid #fecdd3' : '1px solid rgba(150, 24, 60, 0.4)',
                                    }
                              }
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ background: justAccentColor }}
                              />
                              Atestado
                            </span>

                            <span
                              className={`text-[11px] font-mono px-2.5 py-0.5 rounded-lg border ${
                                just.status === 'approved'
                                  ? !isDark
                                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                    : 'text-emerald-400 bg-[#0e0f12] border-emerald-500/30'
                                  : just.status === 'rejected'
                                  ? !isDark
                                    ? 'text-rose-700 bg-rose-50 border-rose-200'
                                    : 'text-rose-400 bg-[#0e0f12] border-rose-500/30'
                                  : !isDark
                                  ? 'text-slate-600 bg-slate-100 border-slate-200'
                                  : 'text-slate-400 bg-[#0e0f12] border-[#282a33]'
                              }`}
                            >
                              {statusLabel}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingJustification(just);
                                setIsJustificationModalOpen(true);
                              }}
                              className={`p-1.5 rounded-lg transition-colors cursor-pointer border ${
                                !isDark
                                  ? 'text-slate-400 hover:text-[#9F243C] hover:bg-slate-100 border-transparent hover:border-slate-300'
                                  : 'text-slate-400 hover:text-[#F59242] hover:bg-white/5 border-transparent hover:border-[#F59242]/20'
                              }`}
                              title="Editar atestado"
                              aria-label="Editar atestado"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteJustification(just.id)}
                              className={`p-1.5 rounded-lg transition-colors cursor-pointer border ${
                                !isDark
                                  ? 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 border-transparent hover:border-rose-300'
                                  : 'text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 border-transparent hover:border-rose-500/25'
                              }`}
                              title="Excluir atestado"
                              aria-label="Excluir atestado"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Content: Title & Description */}
                        <div className="space-y-1.5 mb-2">
                          <h3 className={`font-bold text-sm tracking-tight leading-snug ${
                            !isDark ? 'text-slate-900' : 'text-white'
                          }`}>
                            Atestado / Declaração de Ausência
                          </h3>
                          <p className={`text-xs leading-relaxed line-clamp-2 ${
                            !isDark ? 'text-slate-600' : 'text-slate-400'
                          }`}>
                            {just.reason}
                          </p>
                        </div>

                        {/* Inner Box (Baseado no card de lembretes, sem foto) */}
                        <div className={`my-2.5 p-2.5 rounded-xl border flex items-center justify-between gap-2.5 ${
                          !isDark ? 'bg-slate-50 border-slate-200' : 'bg-[#0e0f12] border-[#282a33]'
                        }`}>
                          {(() => {
                            const hasValidDoc = Boolean(just.documentUrl && just.documentUrl.trim() !== '' && just.documentUrl !== 'null' && just.documentUrl !== 'undefined');
                            return (
                              <>
                                <div className="min-w-0 flex-1">
                                  <span className={`text-[9px] uppercase font-bold tracking-wider block font-mono ${
                                    !isDark ? 'text-slate-500' : 'text-slate-400'
                                  }`}>
                                    {hasValidDoc ? 'Comprovante Anexado' : 'Parecer da Gestão'}
                                  </span>
                                  <span className={`font-medium truncate block text-xs ${
                                    !isDark ? 'text-slate-900' : 'text-white'
                                  }`}>
                                    {hasValidDoc ? (just.documentName || 'Comprovante') : (just.managerNotes || statusLabel)}
                                  </span>
                                </div>

                                {hasValidDoc ? (
                                  <button
                                    type="button"
                                    onClick={() => openDocumentSafe(just.documentUrl, just.documentName)}
                                    className={`shrink-0 text-[10px] font-semibold px-2.5 py-1 rounded-md font-mono border cursor-pointer transition-opacity hover:opacity-80 ${
                                      !isDark
                                        ? 'text-amber-800 bg-amber-50 border-amber-200'
                                        : 'text-[#F9DE97] bg-[#F59242]/10 border-[#F59242]/20'
                                    }`}
                                    style={
                                      isCustomBrand && !isDark
                                        ? {
                                            color: 'var(--brand-accent-text)',
                                            backgroundColor: 'color-mix(in srgb, var(--brand-accent) 16%, transparent)',
                                            borderColor: 'color-mix(in srgb, var(--brand-accent-text) 35%, transparent)',
                                          }
                                        : undefined
                                    }
                                  >
                                    Visualizar
                                  </button>
                                ) : (
                                  <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-md font-mono border ${
                                    !isDark
                                      ? 'text-slate-600 bg-slate-200 border-slate-300'
                                      : 'text-slate-400 bg-white/5 border-white/10'
                                  }`}>
                                    {statusLabel}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                        </div>

                        {/* Footer Row: Date Pill & SubmittedAt */}
                        <div className={`pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs ${
                          !isDark ? 'border-slate-100' : 'border-white/5'
                        }`}>
                          <div className={`flex items-center gap-2 font-mono ${!isDark ? 'text-slate-600' : 'text-slate-400'}`}>
                            <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${
                              !isDark ? 'bg-slate-100 border-slate-200 text-slate-700' : 'bg-[#0e0f12] border-[#282a33] text-slate-300'
                            }`}>
                              <Calendar className={`w-3.5 h-3.5 ${!isDark ? 'text-slate-500' : 'text-slate-400'}`} />
                              <span>{formatDateBR(just.date)}</span>
                            </div>
                          </div>

                          <span className={`text-[11px] font-mono ${!isDark ? 'text-slate-400' : 'text-slate-400'}`}>
                            Enviado: {just.submittedAt}
                          </span>
                        </div>
                      </div>
                    );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Tab 5: Chat da Equipe (Versão Grande igual ao do Gestor) */}
            {employeeTab === 'chat' && (
              <div className={`w-full font-sans space-y-4 select-none manager-scope ${theme}`}>
                <ChatModal
                  isOpen={true}
                  embedded={true}
                  onClose={() => setEmployeeTab('overview')}
                  currentEmployee={activeEmployee}
                  employees={employees}
                  isLightTheme={!isDark}
                />
              </div>
            )}

          </main>
        </div>
      )}

      {/* Modals */}
      <ManagerRequestsModal
        isOpen={isManagerRequestsModalOpen}
        onClose={() => setIsManagerRequestsModalOpen(false)}
        requests={requests}
        justifications={justifications}
        shifts={shifts}
        pjReports={pjReports}
        onApproveRequest={handleApproveRequest}
        onRejectRequest={handleRejectRequest}
        onApproveJustification={handleApproveJustification}
        onRejectJustification={handleRejectJustification}
        onApprovePjReport={handleApprovePjReport}
        onRejectPjReport={handleRejectPjReport}
        isRh={isRhUser}
      />

      <ErrorBoundary fallbackTitle="Detalhes da Escala" fallbackMessage="Não foi possível exibir os detalhes desta escala.">
        <ShiftDetailModal
        shift={selectedShiftForDetail}
        employees={employees}
        isOpen={isDetailModalOpen}
        trainingInfo={selectedShiftTrainingInfo}
        onClose={() => {
          setIsDetailModalOpen(false);
          setSelectedShiftForDetail(null);
          setSelectedShiftTrainingInfo(null);
        }}
        isLightTheme={!isDark}
      />
      </ErrorBoundary>

      <ShiftSwapModal
        isOpen={isSwapModalOpen}
        onClose={() => {
          setIsSwapModalOpen(false);
          setEditingRequest(null);
        }}
        currentEmployee={activeEmployee}
        employees={employees}
        myShifts={shifts.filter(s => s.employeeId === activeEmployee.id)}
        allShifts={shifts}
        onSubmitRequest={handleSubmitRequest}
        onUpdateRequest={handleUpdateRequest}
        editingRequest={editingRequest}
        isLightTheme={!isDark}
      />

      <JustificationModal
        isOpen={isJustificationModalOpen}
        onClose={() => {
          setIsJustificationModalOpen(false);
          setEditingJustification(null);
          setJustificationPrefill(null);
        }}
        currentEmployee={activeEmployee}
        shifts={shifts.filter(s => s.employeeId === activeEmployee.id)}
        onSubmitJustification={handleSubmitJustification}
        onUpdateJustification={handleUpdateJustification}
        editingJustification={editingJustification}
        isLightTheme={!isDark}
        initialShiftId={justificationPrefill?.shiftId}
        initialDate={justificationPrefill?.date}
        initialReason={justificationPrefill?.reason}
        justificationType={justificationPrefill?.type || 'absence'}
        delayMinutes={justificationPrefill?.delayMinutes}
      />

      <NotificationsModal
        isOpen={isNotificationsModalOpen}
        onClose={() => setIsNotificationsModalOpen(false)}
        notifications={notifications}
        onMarkAllAsRead={() => {
          setNotifications(prev => prev.map(n => ({ ...n, read: true })));
          if (activeEmployee?.id) {
            markAllNotificationsAsReadSupabase(activeEmployee.id);
          }
        }}
        onClearAll={handleClearAllNotifications}
        onDeleteNotification={handleDeleteNotification}
        isLightTheme={!isDark}
      />

      <ChatModal
        isOpen={isChatModalOpen}
        onClose={() => {
          setIsChatModalOpen(false);
          resetUnreadChatCount();
        }}
        currentEmployee={activeEmployee}
        employees={employees}
        isLightTheme={!isDark}
      />

      <ProfileEditModal
        isOpen={isProfileModalOpen}
        onClose={() => {
          setIsProfileModalOpen(false);
          // Reverte qualquer pré-visualização não salva para a configuração persistida da empresa
          setBranding(toBrandRuntimeState(companyBranding));
        }}
        currentUser={activeEmployee}
        employees={employees}
        onUpdateAvatar={handleUpdateAvatar}
        onLogout={handleLogout}
        theme={theme}
        appearancePanel={
          <AppearanceBrandingPanel
            currentUser={activeEmployee}
            initialConfig={companyBranding}
            brandingSource={brandingSource}
            managerTeamBranding={managerTeamBranding}
            managedTeamMemberCount={managedTeamMemberCount}
            teamBranding={teamBranding}
            teamMemberCount={employees.length}
            onPreviewConfig={(previewCfg) => {
              setBranding(toBrandRuntimeState(previewCfg));
            }}
            onSavedConfig={(savedCfg, warning) => {
              setCompanyBranding(savedCfg);
              setBrandingSource('individual');
              setBranding(toBrandRuntimeState(savedCfg));
              showPolishedToast({
                title: 'Personalização salva com sucesso!',
                description:
                  warning ||
                  'Identidade visual aplicada somente ao seu perfil individual.',
                rimVariant: warning ? 'default' : 'success',
              });
            }}
            onSavedManagerTeamConfig={(savedManagerTeamCfg, options) => {
              setManagerTeamBranding(savedManagerTeamCfg);
              setCompanyBranding(savedManagerTeamCfg);
              setBrandingSource('manager_team');
              setBranding(toBrandRuntimeState(savedManagerTeamCfg));
              showPolishedToast({
                title: 'Tema aplicado para a sua equipe!',
                description:
                  options.warning ||
                  (options.overwriteOverrides
                    ? 'O novo tema virou padrão da sua equipe e substituiu os temas individuais dos seus liderados.'
                    : 'Definido como padrão apenas para os colaboradores vinculados a você. Outros setores e personalizações individuais foram preservados.'),
                rimVariant: options.warning ? 'default' : 'success',
              });
            }}
            onSavedTeamConfig={(savedTeamCfg, options) => {
              setTeamBranding(savedTeamCfg);
              setCompanyBranding(savedTeamCfg);
              setBrandingSource('company');
              setBranding(toBrandRuntimeState(savedTeamCfg));
              showPolishedToast({
                title: 'Tema aplicado para toda a empresa!',
                description:
                  options.warning ||
                  (options.overwriteOverrides
                    ? 'O novo tema substituiu o padrão da empresa, temas de equipes e temas individuais anteriores.'
                    : 'Definido como padrão da sua empresa. Equipes e perfis que já personalizaram mantêm seus próprios temas e qualquer pessoa pode trocar quando quiser.'),
                rimVariant: options.warning ? 'default' : 'success',
              });
            }}
            onUseManagerTeamConfig={async () => {
              const userId = activeEmployee?.id || 'default';
              await resetCompanyBrandingSupabase(userId);
              const effective = resolveEffectiveBranding({
                individual: null,
                managerTeam: managerTeamBranding,
                company: teamBranding,
                userId,
              });
              setCompanyBranding(effective.config);
              setBrandingSource(effective.source);
              setBranding(toBrandRuntimeState(effective.config));
              showPolishedToast({
                title: 'Tema da equipe aplicado',
                description: 'Seu perfil voltou a usar a identidade visual definida pelo gestor da sua equipe.',
                rimVariant: 'success',
              });
            }}
            onUseTeamConfig={async () => {
              const userId = activeEmployee?.id || 'default';
              await resetCompanyBrandingSupabase(userId);
              const effective = resolveEffectiveBranding({
                individual: null,
                managerTeam: managerTeamBranding,
                company: teamBranding,
                userId,
              });
              setCompanyBranding(effective.config);
              setBrandingSource(effective.source);
              setBranding(toBrandRuntimeState(effective.config));
              showPolishedToast({
                title: 'Tema da empresa aplicado',
                description: 'Seu perfil voltou a usar a identidade visual definida pelo RH.',
                rimVariant: 'success',
              });
            }}
            onResetManagerTeamConfig={async () => {
              const userId = activeEmployee?.id || 'default';
              await resetManagerTeamBrandingSupabase(activeEmployee?.id);
              setManagerTeamBranding(null);
              if (brandingSource === 'manager_team') {
                const effective = resolveEffectiveBranding({
                  individual: null,
                  managerTeam: null,
                  company: teamBranding,
                  userId,
                });
                setCompanyBranding(effective.config);
                setBrandingSource(effective.source);
                setBranding(toBrandRuntimeState(effective.config));
              }
              showPolishedToast({
                title: 'Tema da equipe removido',
                description: teamBranding
                  ? 'Sua equipe voltou a herdar o tema padrão da empresa (definido pelo RH).'
                  : 'Sua equipe voltou ao padrão original da Pontual.',
                rimVariant: 'success',
              });
            }}
            onResetTeamConfig={async () => {
              const companyId = activeEmployee?.companyId || null;
              await resetTeamBrandingSupabase(companyId);
              setTeamBranding(null);
              if (brandingSource === 'company') {
                const defaultCfg = sanitizeBrandingConfig(DEFAULT_PONTUAL_BRANDING, activeEmployee?.id);
                setCompanyBranding(defaultCfg);
                setBrandingSource('default');
                setBranding(toBrandRuntimeState(defaultCfg));
              }
              showPolishedToast({
                title: 'Tema da empresa removido',
                description: 'A equipe que herdava o tema corporativo voltará ao padrão original da Pontual.',
                rimVariant: 'success',
              });
            }}
            onResetConfig={async () => {
              const userId = activeEmployee?.id || 'default';
              if (managerTeamBranding || teamBranding) {
                // Salva o padrão Pontual como escolha individual para não reverter ao tema da equipe ou da empresa
                const defaultIndividual = sanitizeBrandingConfig(DEFAULT_PONTUAL_BRANDING, userId);
                await saveCompanyBrandingSupabase({
                  companyId: userId,
                  updatedById: userId,
                  config: defaultIndividual,
                });
                setCompanyBranding(defaultIndividual);
                setBrandingSource('individual');
                setBranding(toBrandRuntimeState(defaultIndividual));
              } else {
                const resetRes = await resetCompanyBrandingSupabase(userId);
                setCompanyBranding(resetRes.config);
                setBrandingSource('default');
                setBranding(toBrandRuntimeState(resetRes.config));
              }
              showPolishedToast({
                title: 'Tema padrão da Pontual restaurado com sucesso',
                description: 'Nome, cores, ícone e tipografia voltaram ao padrão original no seu perfil.',
                rimVariant: 'success',
              });
            }}
          />
        }
      />

      {/* Halo Toaster */}
      <PolishedToaster position="top-right" />
    </div>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <AppContent />
      <PwaInstallBanner />
    </ThemeProvider>
  );
}

export default App;
