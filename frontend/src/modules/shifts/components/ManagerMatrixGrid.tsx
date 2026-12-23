import React, { useEffect, useState, useMemo, useRef } from 'react';
import { sanitizeSafeUrl, sanitizeCsvCell, quotePostgrestValue } from '@/shared/utils/security';
import { isUuid } from '@/modules/auth/services/colaboradorService';
import { 
  ChevronLeft, 
  ChevronRight, 
  Search, 
  FileText, 
  Zap, 
  Bell, 
  Download, 
  Plus, 
  Video, 
  CheckCircle2, 
  XCircle, 
  AlertCircle, 
  Sparkles,
  MessageSquare,
  BarChart3,
  CheckSquare,
  CalendarDays,
  Send,
  UserCheck,
  Building2,
  Clock,
  ArrowRightLeft,
  ExternalLink,
  Trash2,
  Calendar,
  Tag,
  Filter,
  X,
  Paperclip,
  Users,
  User,
  Check,
  Edit2,
  Layers,
  Eye,
  Maximize2,
  Lock,
  Hash,
  Briefcase,
  MapPin,
  Image as ImageIcon,
  Smile,
  Reply,
  ArrowUp,
  ArrowDown
} from 'lucide-react';
import { Employee, OvertimeDestination, Shift, TimeBankMovement, TimeBankMovementType, TimeOffCategory, TimeOffRequest, AbsenceJustification } from '@/types';
import { supabase } from '@/shared/services/supabase';
import { DEFAULT_TEAM_CHANNELS, ChatChannelItem, ChatMessage } from '@/modules/chat/components/ChatModal';
import { 
  ChatAttachment, 
  ChatReplyInfo,
  CHAT_COMMON_EMOJIS,
  compressImageFile, 
  parseChatMessage, 
  serializeChatMessage,
  sendChatMessageToSupabase,
  updateChatMessageInSupabase,
  deleteChatMessageFromSupabase,
  saveChannelMetaToSupabase,
  extractGroupMetaFromMessage,
  isSystemControlMessage,
  getScopedChatChannel,
  getScopedDirectChannel,
  getDisplayChatChannel,
  canUserAccessGroupChannel,
  isPublicCompanyChannel,
  normalizeChannelMembers
} from '@/shared/utils/chatUtils';
import { EmployeesManagementView } from '@/modules/manager/components/EmployeesManagementView';
import { buildTeamChatChannelSlug } from '@/modules/manager/domain/managerGroupsDomain';
import { TeamGroupFilterSelect } from '@/shared/components/TeamGroupFilterSelect';
import {
  ManagerGroupMetaMap,
  TeamSubGroup,
  buildGroupFilenameSlug,
  buildTeamGroupFilterOptions,
  matchesTeamGroupFilter,
  resolveEmployeeGroupLabels,
  resolveFilteredGroupMemberIds,
} from '@/shared/utils/teamGroupUtils';
import { ErrorBoundary } from '@/shared/components/ErrorBoundary';
import { DeleteShiftsModal } from './DeleteShiftsModal';
import { addDaysLocal, startOfWeekMonday, toLocalDateString, getTodayDateString, formatDateBR, formatMinutesToHoursString, normalizeDateToISO, isShiftPast24hWithoutPunch, evaluatePunchTolerance, parseDateSortTimestamp, matchesDateSearchQuery } from '@/shared/utils/dateUtils';
import { resolveAttendanceReportStatusAndObs } from '@/shared/utils/attendanceUtils';
import { calculateSafeDurationMinutes, classifyShiftAttendance } from '@/shared/utils/attendanceAnalytics';
import {
  buildOvertimeHomologationTag,
  formatOvertimeDestinationLabel,
  formatOvertimeDestinationShort,
  parseOvertimeStatusFromNotes,
  resolveDefaultOvertimeDestination,
  stripOvertimeDecisionTags,
} from '@/shared/utils/overtimeUtils';
import {
  buildEffectiveTimeBankLedger,
  buildTimeBankCsv,
} from '@/modules/attendance/domain/overtimeTimeBankDomain';
import { ManagerTimeBankPanel } from '@/modules/attendance/components/ManagerTimeBankPanel';
import { showPolishedToast } from '@/components/ui/halo-toast';
import {
  ReminderItem,
  getRemindersSupabase,
  createReminderSupabase,
  updateReminderSupabase,
  toggleCompletedSupabase,
  deleteReminderSupabase
} from '@/modules/shifts/services/reminderService';
import { updateJustificativaStatusSupabase, updateSolicitacaoStatusSupabase } from '@/modules/requests/services/requestService';
import { openDocumentSafe } from '@/shared/services/storageService';
import { createNotificationSupabase } from '@/modules/notifications/services/notificationService';
import { ManagerTimeOffModal } from '@/modules/requests/components/ManagerTimeOffModal';
import { SearchableEmployeeFilter } from '@/shared/components/SearchableEmployeeFilter';
import { TIME_OFF_TYPE_LIST, getTimeOffTypeMeta, normalizeIsoDatePart } from '@/shared/utils/timeOffTypes';
import {
  buildEmployeeFilenameSlug,
  buildTimeOffCsv,
  calculateInclusiveDays,
  countDaysInMonth,
  doesPeriodOverlapMonth,
  filterTimeOffRequestsForExport,
  findConflictingShiftsInPeriod,
  findDepartmentTimeOffConflicts,
  formatTimeOffPeriodBR,
  listCoveredYearMonths,
  type DepartmentTimeOffConflict,
} from '@/modules/requests/domain/timeOffDomain';

interface ManagerMatrixGridProps {
  employees: Employee[];
  shifts: Shift[];
  pendingRequestsCount: number;
  onOpenCreateShift: (dateStr?: string, employeeId?: string) => void;
  onOpenEditShift: (shift: Shift) => void;
  onOpenRequests: () => void;
  onOpenPjModal: () => void;
  onExportCsv: (
    targetMonth?: string,
    targetDept?: string,
    targetEmployeeId?: string,
    targetContractType?: 'all' | 'CLT' | 'PJ' | 'TEMPORARIO',
    targetGroupFilter?: string
  ) => void;
  onAddEmployee: () => void;
  onSwitchToEmployee?: () => void;
  onOpenChat?: () => void;
  onOpenNotifications?: () => void;
  unreadChatCount?: number;
  onNavigateToOrbit?: () => void;
  activeTab?: 'escala' | 'aprovacoes' | 'relatorios' | 'tarefas' | 'chat' | 'colaboradores';
  theme?: 'light' | 'dark';
  activeEmployee?: Employee;
  isRh?: boolean;
  groupMetaByManagerId?: ManagerGroupMetaMap;
  subTeams?: TeamSubGroup[];
  usingLocalGroupsFallback?: boolean;
  onSaveGroupMeta?: (payload: { managerId: string; name: string; description?: string }) => Promise<void> | void;
  onSaveSubTeam?: (payload: {
    id?: string;
    managerId: string;
    name: string;
    description?: string;
    color?: string;
    memberIds: string[];
  }) => Promise<void> | void;
  onDeleteSubTeam?: (subTeamId: string) => Promise<void> | void;
  onUpdateEmployee?: (updated: Employee) => void;
  onUpdateEmployeesBatch?: (
    updates: Employee[],
    toastInfo?: { title: string; description: string }
  ) => Promise<void> | void;
  onDeactivateEmployee?: (employeeId: string) => void;
  onDeleteShift?: (id: string) => void;
  onDeleteShiftsBulk?: (ids: string[]) => void;
  justifications?: AbsenceJustification[];
  requests?: TimeOffRequest[];
  timeBankMovements?: TimeBankMovement[];
  onApproveRequest?: (id: string, customFeedback?: string, shiftIdsToRemove?: string[]) => void;
  onRejectRequest?: (id: string, customFeedback?: string) => void;
  onCreateDirectTimeOff?: (payload: Partial<TimeOffRequest>, shiftIdsToRemove?: string[]) => void | Promise<void>;
  onUpdateRequest?: (id: string, updates: Partial<TimeOffRequest>, shiftIdsToRemove?: string[]) => void | Promise<void>;
  onApproveJustification?: (id: string, customFeedback?: string, silentToast?: boolean, overtimeDestination?: OvertimeDestination) => void | Promise<void>;
  onRejectJustification?: (id: string, customFeedback?: string, silentToast?: boolean) => void | Promise<void>;
  onHomologateShiftOvertime?: (shiftId: string, destination: OvertimeDestination, customFeedback?: string) => void | Promise<void>;
  onConfirmTimeBankDebit?: (shiftId: string, kind: 'delay' | 'early_leave', customFeedback?: string) => void | Promise<void>;
  onCreateTimeBankMovement?: (payload: {
    employeeId: string;
    type: TimeBankMovementType;
    minutes: number;
    referenceDate: string;
    reason: string;
    destination?: OvertimeDestination;
  }) => void | Promise<void>;
  onNavigateToApprovals?: () => void;
  onNavigateToChat?: () => void;
}

export const formatDateToDDMMAAAA = (val?: string): string => {
  return formatDateBR(val);
};

export const ManagerMatrixGrid: React.FC<ManagerMatrixGridProps> = ({
  employees,
  shifts,
  pendingRequestsCount,
  onOpenCreateShift,
  onOpenEditShift,
  onOpenRequests,
  onOpenPjModal,
  onExportCsv,
  onAddEmployee,
  onSwitchToEmployee,
  onOpenChat,
  onOpenNotifications,
  unreadChatCount,
  onNavigateToOrbit,
  activeTab: sidebarTab,
  theme = 'dark',
  activeEmployee,
  isRh: propsIsRh,
  groupMetaByManagerId = {},
  subTeams = [],
  usingLocalGroupsFallback = false,
  onSaveGroupMeta,
  onSaveSubTeam,
  onDeleteSubTeam,
  onUpdateEmployee,
  onUpdateEmployeesBatch,
  onDeactivateEmployee,
  onDeleteShift,
  onDeleteShiftsBulk,
  justifications = [],
  requests = [],
  timeBankMovements = [],
  onApproveRequest,
  onRejectRequest,
  onCreateDirectTimeOff,
  onUpdateRequest,
  onApproveJustification,
  onRejectJustification,
  onHomologateShiftOvertime,
  onConfirmTimeBankDebit,
  onCreateTimeBankMovement,
  onNavigateToApprovals,
  onNavigateToChat,
}) => {
  // Active top tab state: 'escala' | 'aprovacoes' | 'relatorios' | 'tarefas' | 'chat' | 'colaboradores'
  const [internalActiveTab, setInternalActiveTab] = useState<'escala' | 'aprovacoes' | 'relatorios' | 'tarefas' | 'chat' | 'colaboradores'>(sidebarTab || 'aprovacoes');
  const activeTab = sidebarTab || internalActiveTab;
  const setActiveTab = setInternalActiveTab;
  const isDark = theme !== 'light';
  const isRh = propsIsRh || activeEmployee?.isRh || activeEmployee?.roleType === 'rh' || activeEmployee?.isMasterManager;
  const attendanceRetentionDays = isRh ? 365 : 60;

  const groupFilterOptions = useMemo(
    () =>
      buildTeamGroupFilterOptions({
        employees,
        groupMetaMap: groupMetaByManagerId,
        subTeams,
        includeManagerGroups: Boolean(isRh),
        includeUnassigned: Boolean(isRh),
        scopedManagerId: !isRh ? activeEmployee?.id : undefined,
      }),
    [employees, groupMetaByManagerId, subTeams, isRh, activeEmployee?.id]
  );

  const [relatorioGroupFilter, setRelatorioGroupFilter] = useState<string>('all');
  const [approvalsGroupFilter, setApprovalsGroupFilter] = useState<string>('all');

  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isManagerTimeOffModalOpen, setIsManagerTimeOffModalOpen] = useState(false);
  const [editingTimeOffRequest, setEditingTimeOffRequest] = useState<TimeOffRequest | null>(null);
  const [pendingTimeOffApproval, setPendingTimeOffApproval] = useState<{
    request: TimeOffRequest;
    conflictingShifts: Shift[];
    departmentConflicts: DepartmentTimeOffConflict[];
    feedback?: string;
  } | null>(null);

  useEffect(() => {
    if (sidebarTab) setInternalActiveTab(sidebarTab);
  }, [sidebarTab]);
  
  // Tab 1 (Escala) States
  const [selectedDepartment, setSelectedDepartment] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [currentWeekOffset, setCurrentWeekOffset] = useState<number>(0);
  const [draftCount, setDraftCount] = useState<number>(27);
  const [isDraftPublished, setIsDraftPublished] = useState<boolean>(false);

  // Tab 2 (Aprovações & Faltas) - Atestados, Folgas e Trocas
  const [approvalsFilterTab, setApprovalsFilterTab] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [approvalsSearch, setApprovalsSearch] = useState('');
  const [approvalsDept, setApprovalsDept] = useState('all');
  const [approvalsTypeFilter, setApprovalsTypeFilter] = useState<'all' | 'swap' | 'medical' | 'delay' | 'overtime' | 'absent' | 'justified' | 'time_off'>('all');
  const [approvalsDateSort, setApprovalsDateSort] = useState<'desc' | 'asc'>('desc');
  const [isNewOccurrenceModalOpen, setIsNewOccurrenceModalOpen] = useState(false);
  const [expandedReasons, setExpandedReasons] = useState<Record<string, boolean>>({});
  const [selectedDetailOccurrence, setSelectedDetailOccurrence] = useState<{
    id: string;
    shiftId?: string;
    employeeId?: string;
    employeeName: string;
    employeeRole: string;
    employeeDept: string;
    employeeAvatar: string;
    type: string;
    diffMinutes?: number;
    overtimeRatePercent?: 50 | 100;
    overtimeDestination?: OvertimeDestination;
    exceedsDailyCltCap?: boolean;
    reason: string;
    date: string;
    endDate?: string;
    documentName: string;
    documentUrl?: string;
    status: 'Aprovado' | 'Recusado / Falta' | 'Falta Lançada' | 'Pendente';
    actionText?: string;
    feedback: string;
  } | null>(null);

  const toggleExpandReason = (id: string) => {
    setExpandedReasons(prev => ({ ...prev, [id]: !prev[id] }));
  };
  
  const [newOccurrenceForm, setNewOccurrenceForm] = useState({
    employeeId: 'emp-1',
    type: 'Atestado Médico',
    date: new Date().toLocaleDateString('pt-BR'),
    reason: '',
    documentName: '',
    status: 'Pendente' as 'Aprovado' | 'Recusado / Falta' | 'Falta Lançada' | 'Pendente',
    feedback: '',
  });

  const [overtimeDestinationByRowId, setOvertimeDestinationByRowId] = useState<
    Record<string, OvertimeDestination>
  >({});

  const getSelectedOvertimeDestination = (row?: {
    id: string;
    employeeId?: string;
    date: string;
    overtimeDestination?: OvertimeDestination;
  }): OvertimeDestination => {
    if (!row) return 'banco_horas';
    const override = overtimeDestinationByRowId[row.id];
    if (override) return override;
    if (row.overtimeDestination) return row.overtimeDestination;
    const emp = row.employeeId ? employees.find(e => e.id === row.employeeId) : undefined;
    return resolveDefaultOvertimeDestination(row.date, emp?.overtimePolicy);
  };

  const [approvalsData, setApprovalsData] = useState<Array<{
    id: string;
    shiftId?: string;
    employeeId?: string;
    employeeName: string;
    employeeRole: string;
    employeeDept: string;
    employeeAvatar: string;
    type: string;
    isTimeOffRequest?: boolean;
    timeOffType?: TimeOffCategory;
    endDate?: string;
    daysCount?: number;
    rawRequest?: TimeOffRequest;
    reason: string;
    date: string;
    diffMinutes?: number;
    overtimeRatePercent?: 50 | 100;
    overtimeDestination?: OvertimeDestination;
    exceedsDailyCltCap?: boolean;
    documentName: string;
    documentUrl?: string;
    status: 'Aprovado' | 'Recusado / Falta' | 'Falta Lançada' | 'Pendente';
    actionText?: string;
    feedback: string;
  }>>([]);

  useEffect(() => {
    setSelectedDetailOccurrence(prev => {
      if (!prev) return null;
      const exactMatch = approvalsData.find(a => a.id === prev.id);
      const fallbackMatch = !exactMatch && prev.id.startsWith('shift-occ-')
        ? approvalsData.find(a =>
            !a.id.startsWith('shift-occ-') &&
            a.employeeId === prev.employeeId &&
            a.date === prev.date &&
            a.type === prev.type
          )
        : undefined;
      const latest = exactMatch || fallbackMatch;
      if (!latest) return prev;
      if (
        latest.id === prev.id &&
        latest.status === prev.status &&
        latest.reason === prev.reason &&
        latest.actionText === prev.actionText &&
        latest.documentUrl === prev.documentUrl
      ) {
        return prev;
      }
      return {
        ...prev,
        ...latest,
        feedback: prev.feedback || latest.feedback,
      };
    });
  }, [approvalsData]);

  // Tab 3 (Relatórios) & Banco de Horas States
  const [approvalsSubTab, setApprovalsSubTab] = useState<'aprovacoes' | 'presencas'>('aprovacoes');

  // Estados e cálculos para exportação mensal de presenças, banco de horas, aprovações e folgas
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportModalContext, setExportModalContext] = useState<'attendance' | 'approvals' | 'time_off' | 'time_bank'>('attendance');
  const [exportReportFormat, setExportReportFormat] = useState<'detailed' | 'consolidated_employees_dept' | 'consolidated_dept'>('consolidated_employees_dept');
  const [timeBankExportFormat, setTimeBankExportFormat] = useState<'summary' | 'statement'>('summary');
  const [selectedExportDept, setSelectedExportDept] = useState<string>('all');
  const [selectedExportGroup, setSelectedExportGroup] = useState<string>('all');
  const [selectedExportEmployeeId, setSelectedExportEmployeeId] = useState<string>('all');
  const [selectedTimeOffTypeFilter, setSelectedTimeOffTypeFilter] = useState<'all' | TimeOffCategory>('all');
  const [selectedExportContractFilter, setSelectedExportContractFilter] = useState<'all' | 'CLT' | 'PJ' | 'TEMPORARIO'>('all');
  const [selectedTimeOffStatusFilter, setSelectedTimeOffStatusFilter] = useState<'all' | 'approved' | 'pending' | 'rejected'>('all');
  const [selectedExportMonth, setSelectedExportMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });

  const availableExportMonths = useMemo(() => {
    const monthsMap = new Map<string, { label: string; count: number }>();
    const monthNames = [
      'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
      'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
    ];
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const curKey = `${curYear}-${String(curMonth + 1).padStart(2, '0')}`;

    const prevDate = new Date(curYear, curMonth - 1, 1);
    const prevYear = prevDate.getFullYear();
    const prevMonth = prevDate.getMonth();
    const prevKey = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}`;

    monthsMap.set(curKey, {
      label: `${monthNames[curMonth]}/${curYear} (Mês Atual)`,
      count: 0
    });

    monthsMap.set(prevKey, {
      label: `${monthNames[prevMonth]}/${prevYear} (Mês Anterior)`,
      count: 0
    });

    (shifts || []).forEach(s => {
      if (!s.date) return;
      const iso = normalizeDateToISO(s.date);
      const key = iso.substring(0, 7);
      if (monthsMap.has(key)) {
        monthsMap.get(key)!.count++;
      } else {
        const [y, m] = key.split('-').map(Number);
        if (y && m && m >= 1 && m <= 12) {
          monthsMap.set(key, {
            label: `${monthNames[m - 1]}/${y}`,
            count: 1
          });
        }
      }
    });

    const list = Array.from(monthsMap.entries()).map(([key, val]) => ({
      key,
      label: val.label,
      count: val.count
    }));

    list.push({
      key: 'all',
      label: `Todo o Histórico Disponível (Últimos ${attendanceRetentionDays} dias)`,
      count: shifts?.length || 0
    });

    return list;
  }, [shifts, attendanceRetentionDays]);

  const availableApprovalsExportMonths = useMemo(() => {
    const monthsMap = new Map<string, { label: string; count: number }>();
    const monthNames = [
      'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
      'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
    ];
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const curKey = `${curYear}-${String(curMonth + 1).padStart(2, '0')}`;

    const prevDate = new Date(curYear, curMonth - 1, 1);
    const prevYear = prevDate.getFullYear();
    const prevMonth = prevDate.getMonth();
    const prevKey = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}`;

    monthsMap.set(curKey, {
      label: `${monthNames[curMonth]}/${curYear} (Mês Atual)`,
      count: 0
    });

    monthsMap.set(prevKey, {
      label: `${monthNames[prevMonth]}/${prevYear} (Mês Anterior)`,
      count: 0
    });

    (approvalsData || []).forEach(item => {
      if (!item.date) return;
      const startIso = normalizeIsoDatePart(item.date) || normalizeDateToISO(item.date);
      const coveredMonths = item.isTimeOffRequest
        ? listCoveredYearMonths(startIso, item.endDate)
        : [startIso.substring(0, 7)];

      coveredMonths.forEach(key => {
        if (!key) return;
        if (monthsMap.has(key)) {
          monthsMap.get(key)!.count++;
        } else {
          const [y, m] = key.split('-').map(Number);
          if (y && m && m >= 1 && m <= 12) {
            monthsMap.set(key, {
              label: `${monthNames[m - 1]}/${y}`,
              count: 1
            });
          }
        }
      });
    });

    const list = Array.from(monthsMap.entries()).map(([key, val]) => ({
      key,
      label: val.label,
      count: val.count
    }));

    list.push({
      key: 'all',
      label: 'Todo o Histórico Disponível',
      count: approvalsData?.length || 0
    });

    return list;
  }, [approvalsData]);

  const availableTimeOffExportMonths = useMemo(() => {
    const monthsMap = new Map<string, { label: string; count: number }>();
    const monthNames = [
      'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
      'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
    ];
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const curKey = `${curYear}-${String(curMonth + 1).padStart(2, '0')}`;

    const prevDate = new Date(curYear, curMonth - 1, 1);
    const prevKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    monthsMap.set(curKey, { label: `${monthNames[curMonth]}/${curYear} (Mês Atual)`, count: 0 });
    monthsMap.set(prevKey, { label: `${monthNames[prevDate.getMonth()]}/${prevDate.getFullYear()} (Mês Anterior)`, count: 0 });

    const timeOffRequests = (requests || []).filter((r) => r.type === 'time_off');
    timeOffRequests.forEach((r) => {
      const covered = listCoveredYearMonths(r.date, r.endDate);
      covered.forEach((key) => {
        if (monthsMap.has(key)) {
          monthsMap.get(key)!.count++;
        } else {
          const [y, m] = key.split('-').map(Number);
          if (y && m && m >= 1 && m <= 12) {
            monthsMap.set(key, { label: `${monthNames[m - 1]}/${y}`, count: 1 });
          }
        }
      });
    });

    const list = Array.from(monthsMap.entries()).map(([key, val]) => ({
      key,
      label: val.label,
      count: val.count,
    }));

    list.push({
      key: 'all',
      label: 'Todos os Períodos / Histórico Completo',
      count: timeOffRequests.length,
    });

    return list;
  }, [requests]);

  const timeBankLedger = useMemo(
    () =>
      buildEffectiveTimeBankLedger({
        employees,
        shifts,
        requests,
        justifications,
        persistedMovements: timeBankMovements,
      }),
    [employees, shifts, requests, justifications, timeBankMovements]
  );

  const availableTimeBankExportMonths = useMemo(() => {
    const monthsMap = new Map<string, { label: string; count: number }>();
    const monthNames = [
      'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
      'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
    ];
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const curKey = `${curYear}-${String(curMonth + 1).padStart(2, '0')}`;
    const prevDate = new Date(curYear, curMonth - 1, 1);
    const prevKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

    monthsMap.set(curKey, { label: `${monthNames[curMonth]}/${curYear} (Mês Atual)`, count: 0 });
    monthsMap.set(prevKey, { label: `${monthNames[prevDate.getMonth()]}/${prevDate.getFullYear()} (Mês Anterior)`, count: 0 });

    const addToMonth = (key: string, delta: number) => {
      if (!key || delta <= 0) return;
      if (monthsMap.has(key)) {
        monthsMap.get(key)!.count += delta;
      } else {
        const [y, mo] = key.split('-').map(Number);
        if (y && mo && mo >= 1 && mo <= 12) {
          monthsMap.set(key, { label: `${monthNames[mo - 1]}/${y}`, count: delta });
        }
      }
    };

    timeBankLedger.allMovements.forEach((m) => {
      addToMonth((m.referenceDate || '').substring(0, 7), 1);
    });

    let nonBankShiftsTotal = 0;
    timeBankLedger.summaries.forEach((s) => {
      Object.entries(s.monthlyOvertime || {}).forEach(([key, bucket]) => {
        if (bucket.nonBankShiftCount > 0) {
          addToMonth(key, bucket.nonBankShiftCount);
          nonBankShiftsTotal += bucket.nonBankShiftCount;
        }
      });
    });

    const list = Array.from(monthsMap.entries()).map(([key, val]) => ({
      key,
      label: val.label,
      count: val.count,
    }));

    list.unshift({
      key: 'all',
      label: 'Saldo Acumulado Completo (Todos os Lançamentos)',
      count: timeBankLedger.allMovements.length + nonBankShiftsTotal,
    });

    return list;
  }, [timeBankLedger.allMovements, timeBankLedger.summaries]);

  const handleOpenExportModal = (context: 'attendance' | 'approvals' | 'time_off' | 'time_bank') => {
    setExportModalContext(context);
    setSelectedExportEmployeeId('all');
    setSelectedExportContractFilter('all');
    if (context === 'time_off') {
      setSelectedTimeOffTypeFilter('all');
      setSelectedTimeOffStatusFilter('all');
    }
    const targetList =
      context === 'time_off'
        ? availableTimeOffExportMonths
        : context === 'approvals'
          ? availableApprovalsExportMonths
          : context === 'time_bank'
            ? availableTimeBankExportMonths
            : availableExportMonths;
    const now = new Date();
    const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (context === 'time_bank') {
      setSelectedExportMonth('all');
    } else if (context === 'time_off' && targetList.some(m => m.key === 'all')) {
      const curItem = targetList.find(m => m.key === curKey);
      setSelectedExportMonth(curItem && curItem.count > 0 ? curKey : 'all');
    } else if (targetList.some(m => m.key === curKey)) {
      setSelectedExportMonth(curKey);
    } else if (targetList.length > 0) {
      setSelectedExportMonth(targetList[0].key);
    }
    setIsExportModalOpen(true);
  };

  // Identifica se estamos perto do final do mês (dia >= 25) ou no início (dias 1 a 3)
  const monthClosingInfo = useMemo(() => {
    const now = new Date();
    const day = now.getDate();
    if (day < 25 && day > 3) return null;

    const monthNames = [
      'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
      'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
    ];
    const targetDate = day <= 3 ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : now;
    const targetMonthName = monthNames[targetDate.getMonth()];
    const targetKey = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}`;

    return {
      isStartOfNextMonth: day <= 3,
      monthName: targetMonthName,
      monthKey: targetKey
    };
  }, []);

  // Estado para dismiss do aviso sutil de retenção de presenças
  const [isRetentionNoticeDismissed, setIsRetentionNoticeDismissed] = useState<boolean>(() => {
    try {
      const dismissedUntil = localStorage.getItem('pontuall_retention_dismissed_until');
      if (dismissedUntil && Number(dismissedUntil) > Date.now()) {
        return true;
      }
    } catch {
      // Ignora erro de acesso a localStorage
    }
    return false;
  });

  const handleDismissRetentionNotice = () => {
    setIsRetentionNoticeDismissed(true);
    try {
      localStorage.setItem('pontuall_retention_dismissed_until', String(Date.now() + 7 * 24 * 60 * 60 * 1000));
    } catch {
      // Ignora erro de acesso a localStorage
    }
  };

  useEffect(() => {
    const today = getTodayDateString();
    const emp1 = employees[0] || {
      id: 'emp-1',
      name: 'Alexsandra Arrais',
      role: 'Analista de Operações',
      department: 'Operações',
      avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150',
    };
    const emp2 = employees[1] || emp1;
    const emp3 = employees[2] || emp1;

    const mappedJustifications = (justifications || []).map(j => {
      const emp = employees.find(e => e.id === j.employeeId);
      const rLower = (j.reason || '').toLowerCase();
      const isOvertimeJust = rLower.includes('hora extra') || (j as any).justificationType === 'overtime';
      const isForgetfulnessJust = rLower.includes('esquecimento') || rLower.includes('esqueci') || (j as any).justificationType === 'forgetfulness';
      const isEntryForgetfulness = isForgetfulnessJust && (rLower.includes('entrada') || (j as any).initialPunchType === 'entrada');
      const isExitForgetfulness = isForgetfulnessJust && !isEntryForgetfulness;
      const isEarlyLeaveJust = rLower.includes('saída antecipada') || rLower.includes('saida antecipada') || (j as any).justificationType === 'early_leave';
      const isEarlyEntryJust = rLower.includes('entrada antecipada') || (j as any).justificationType === 'early_entry';
      const isDelayJust = rLower.includes('atraso') || (j as any).justificationType === 'delay';
      const isAbsenceJust = (j as any).justificationType === 'absence' || rLower.includes('ausência') || rLower.includes('ausencia') || rLower.includes('falta');
      const resolvedShift = j.shiftId
        ? (shifts || []).find(s => s.id === j.shiftId)
        : (shifts || []).find(s => s.employeeId === j.employeeId && s.date === j.date);
      const resolvedShiftId = resolvedShift?.id || j.shiftId;
      const classifiedForJust = isOvertimeJust && resolvedShift
        ? classifyShiftAttendance({ shift: resolvedShift, employee: emp, justifications })
        : undefined;
      const typeLabel = isOvertimeJust
        ? 'Hora Extra'
        : isEntryForgetfulness
          ? 'Esquecimento de Entrada'
          : isExitForgetfulness
            ? 'Esquecimento de Saída'
            : isEarlyLeaveJust
              ? 'Saída Antecipada'
              : isEarlyEntryJust
                ? 'Entrada Antecipada'
                : isDelayJust
                  ? 'Atraso de Entrada'
                  : isAbsenceJust
                    ? (j.status === 'approved' ? 'Falta Justificada' : 'Justificativa de Ausência')
                    : 'Atestado Médico';
      const parsedDiff = isOvertimeJust && classifiedForJust && classifiedForJust.overtimeMinutes > 0
        ? classifiedForJust.overtimeMinutes
        : ((j as any).delayMinutes || (j.reason?.match(/(\d+)\s*min/)?.[1] ? Number(j.reason?.match(/(\d+)\s*min/)?.[1]) : undefined));
      const hasDocUrl = Boolean(j.documentUrl && j.documentUrl.trim() !== '' && j.documentUrl !== 'null' && j.documentUrl !== 'undefined');
      return {
        id: j.id,
        shiftId: resolvedShiftId,
        employeeId: j.employeeId,
        employeeName: emp?.name || j.employeeName || 'Colaborador',
        employeeRole: emp?.role || 'Colaborador',
        employeeDept: emp?.department || 'Geral',
        employeeAvatar: emp?.avatar || j.employeeAvatar || '',
        type: typeLabel,
        diffMinutes: parsedDiff,
        overtimeRatePercent: isOvertimeJust ? (classifiedForJust?.overtimeRatePercent) : undefined,
        overtimeDestination: isOvertimeJust ? (classifiedForJust?.overtimeDestination) : undefined,
        exceedsDailyCltCap: isOvertimeJust && parsedDiff ? parsedDiff > 120 : false,
        reason: j.reason,
        date: j.date,
        documentName: hasDocUrl ? (j.documentName || 'Comprovante.pdf') : undefined,
        documentUrl: hasDocUrl ? j.documentUrl : undefined,
        status: (j.status === 'approved' ? 'Aprovado' : j.status === 'rejected' ? 'Recusado / Falta' : 'Pendente') as 'Aprovado' | 'Recusado / Falta' | 'Falta Lançada' | 'Pendente',
        actionText: j.status === 'approved'
          ? (isOvertimeJust && classifiedForJust?.overtimeDestination
              ? formatOvertimeDestinationShort(classifiedForJust.overtimeDestination)
              : 'Homologado')
          : j.status === 'rejected'
            ? 'Não homologado'
            : undefined,
        feedback: j.managerNotes || '',
      };
    });

    const mappedRequests = (requests || []).map(r => {
      const emp = employees.find(e => e.id === r.employeeId);
      const targetEmp = employees.find(e => e.id === r.targetEmployeeId);
      const peerBadge = r.peerStatus === 'accepted' ? 'Acordo aceito pelo colega' : r.peerStatus === 'rejected' ? 'Recusado pelo colega' : 'Aguardando aceite do colega';
      const formattedReason = r.type === 'swap' && (r.targetEmployeeName || targetEmp?.name)
        ? `${r.reason} (Com: ${r.targetEmployeeName || targetEmp?.name} • ${peerBadge})`
        : r.reason;

      const timeOffMeta = getTimeOffTypeMeta(r.timeOffType);
      const hasDocUrl = Boolean(r.documentUrl && r.documentUrl.trim() !== '' && r.documentUrl !== 'null' && r.documentUrl !== 'undefined');
      const typeLabel = r.type === 'swap'
        ? 'Troca de Turno'
        : r.type === 'time_off'
        ? timeOffMeta.label
        : 'Alteração de Escala';

      return {
        id: r.id,
        employeeId: r.employeeId,
        employeeName: emp?.name || r.employeeName || 'Colaborador',
        employeeRole: emp?.role || 'Colaborador',
        employeeDept: emp?.department || 'Geral',
        employeeAvatar: emp?.avatar || r.employeeAvatar || '',
        type: typeLabel,
        isTimeOffRequest: r.type === 'time_off',
        timeOffType: r.timeOffType,
        endDate: r.endDate,
        daysCount: r.daysCount,
        rawRequest: r,
        reason: formattedReason,
        date: r.date,
        documentName: r.type === 'time_off'
          ? (hasDocUrl ? (r.documentName || 'Comprovante.pdf') : 'Sem anexo')
          : 'Não se aplica',
        documentUrl: r.type === 'time_off' && hasDocUrl ? r.documentUrl : undefined,
        status: (r.status === 'approved' ? 'Aprovado' : r.status === 'rejected' ? 'Recusado / Falta' : 'Pendente') as 'Aprovado' | 'Recusado / Falta' | 'Falta Lançada' | 'Pendente',
        actionText: r.status === 'approved' ? 'Aprovado' : r.status === 'rejected' ? 'Recusado' : undefined,
        feedback: r.managerNotes || '',
      };
    });

    // Mapeamento de Faltas Não Justificadas e Faltas Justificadas
    const mappedAbsences = (shifts || []).filter(s => {
      const isPast24h = isShiftPast24hWithoutPunch(s) || s.attendanceStatus === 'absent';
      const hasJustification = (justifications || []).some(j => 
        (j.shiftId && j.shiftId === s.id) || (j.employeeId === s.employeeId && j.date === s.date)
      );
      // Se o colaborador já submeteu uma justificativa/atestado formal, ele é exibido via mappedJustifications
      // preservando fielmente a justificativa original e anexos do colaborador sem duplicar ou sobrescrever
      if (hasJustification) return false;

      const isJustified = s.attendanceStatus === 'justified';
      return (isPast24h && !s.checkInTime) || isJustified;
    }).map(s => {
      const emp = employees.find(e => e.id === s.employeeId);
      const isJustified = s.attendanceStatus === 'justified' || s.notes?.includes('ABONO GESTOR') || s.notes?.includes('Ausência Justificada');
      
      const matchingReq = (requests || []).find(r => 
        r.employeeId === s.employeeId && r.date === s.date
      );

      const cleanNotes = (s.notes || '')
        .replace(/\[ABONO GESTOR:[^\]]*\]/gi, '')
        .replace(/\[HOMOLOGADO GESTOR:[^\]]*\]/gi, '')
        .replace(/\[FALTA GESTOR:[^\]]*\]/gi, '')
        .trim();

      const reason = cleanNotes
        || matchingReq?.reason
        || (isJustified
          ? 'Ausência abonada pelo gestor.'
          : 'Colaborador escalado não registrou ponto de entrada/saída após 24h e não apresentou atestado/justificativa.');

      return {
        id: `absence-${s.id}`,
        shiftId: s.id,
        employeeId: s.employeeId,
        employeeName: emp?.name || 'Colaborador',
        employeeRole: emp?.role || 'Colaborador',
        employeeDept: emp?.department || 'Geral',
        employeeAvatar: emp?.avatar || '',
        type: isJustified ? 'Falta Justificada' : 'Falta Não Justificada',
        reason,
        date: s.date,
        documentName: 'Sem anexo',
        documentUrl: undefined,
        status: (isJustified ? 'Aprovado' : 'Pendente') as 'Aprovado' | 'Recusado / Falta' | 'Falta Lançada' | 'Pendente',
        actionText: isJustified ? 'Abonada' : undefined,
        feedback: isJustified ? 'Ausência abonada pelo gestor' : '',
      };
    });

    const demoAbsenceItem = mappedAbsences.filter(a => a.type === 'Falta Não Justificada').length > 0 ? [] : [{
      id: 'demo-absence-1',
      employeeId: emp2.id,
      employeeName: emp2.name || 'Carlos Silveira',
      employeeRole: emp2.role || 'Supervisor',
      employeeDept: emp2.department || 'Logística',
      employeeAvatar: emp2.avatar || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
      type: 'Falta Não Justificada',
      reason: 'Colaborador escalado não registrou ponto na escala e não apresentou atestado médico.',
      date: today,
      documentName: 'Sem anexo',
      documentUrl: undefined,
      status: 'Pendente' as const,
      feedback: '',
    }];

    const demoJustifiedItem = [{
      id: 'demo-justified-1',
      employeeId: emp3.id,
      employeeName: emp3.name || 'Mariana Rios',
      employeeRole: emp3.role || 'Assistente de DP',
      employeeDept: emp3.department || 'RH',
      employeeAvatar: emp3.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
      type: 'Falta Justificada',
      reason: 'Ausência abonada com declaração / atestado médico apresentado dentro do prazo.',
      date: today,
      documentName: 'Atestado_Medico_Homologado.pdf',
      documentUrl: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
      status: 'Aprovado' as const,
      actionText: 'Abonada',
      feedback: 'Atestado válido homologado pelo gestor.',
    }];

    // Ocorrências de Atraso, Antecipação e Horas Extras apuradas imediatamente pelas batidas e notas para a Central Única de Aprovações
    const mappedDelaysAndOvertimeFromShifts = (shifts || []).flatMap(s => {
      const realEmployee = employees.find(e => e.id === s.employeeId);
      const emp = realEmployee || emp1;
      const results: Array<{
        id: string;
        shiftId: string;
        employeeId: string;
        employeeName: string;
        employeeRole: string;
        employeeDept: string;
        employeeAvatar: string;
        type: string;
        diffMinutes?: number;
        overtimeRatePercent?: 50 | 100;
        overtimeDestination?: OvertimeDestination;
        exceedsDailyCltCap?: boolean;
        reason: string;
        date: string;
        documentName: string;
        documentUrl?: string;
        status: 'Aprovado' | 'Recusado / Falta' | 'Falta Lançada' | 'Pendente';
        actionText?: string;
        feedback: string;
      }> = [];

      const findJustForKind = (kind: 'delay' | 'early_entry' | 'early_leave' | 'overtime') =>
        (justifications || []).find(j => {
          const matchesShift = (j.shiftId && j.shiftId === s.id) || (j.employeeId === s.employeeId && j.date === s.date);
          if (!matchesShift) return false;
          const rLower = (j.reason || '').toLowerCase();
          const jType = (j as any).justificationType;
          if (kind === 'early_entry') return rLower.includes('entrada antecipada') || jType === 'early_entry';
          if (kind === 'early_leave') return rLower.includes('saída antecipada') || rLower.includes('saida antecipada') || jType === 'early_leave';
          if (kind === 'delay') return rLower.includes('atraso') || jType === 'delay' || (rLower.includes('esquecimento') && rLower.includes('entrada'));
          if (kind === 'overtime') return rLower.includes('hora extra') || jType === 'overtime' || (rLower.includes('esquecimento') && !rLower.includes('entrada'));
          return false;
        });

      // 1. Avaliar Entrada (Atraso, Entrada Antecipada ou Esquecimento)
      const inTol = (s.startTime && s.checkInTime)
        ? evaluatePunchTolerance(s.startTime, s.checkInTime, 'entrada', 10)
        : null;
      const hasLate = Boolean(s.notes?.includes('[Atraso')) || s.attendanceStatus === 'late' || Boolean(inTol?.isLate);
      const hasEarlyEntry = !hasLate && (Boolean(s.notes?.includes('[Entrada Antecipada')) || Boolean(inTol?.isEarly));
      const isForgetfulnessEntry = Boolean(s.notes?.includes('Esquecimento de Entrada'));

      if (hasLate || hasEarlyEntry || isForgetfulnessEntry) {
        const entryKind = hasLate ? 'delay' : 'early_entry';
        const existingJust = findJustForKind(entryKind);
        // Se já foi mapeada em mappedJustifications, evita duplicar na lista
        if (!existingJust) {
          const lateMatch = s.notes?.match(/\[Atraso (\d+)m/);
          const earlyMatch = s.notes?.match(/\[Entrada Antecipada (\d+)m/);
          const diffMins = hasLate
            ? (lateMatch ? Number(lateMatch[1]) : (inTol?.isLate ? inTol.diffMinutes : 0))
            : (earlyMatch ? Number(earlyMatch[1]) : (inTol?.isEarly ? inTol.diffMinutes : 0));

          const isHomologated = Boolean(
            (isForgetfulnessEntry && (s.notes?.includes('Esquecimento de Entrada Homologado') || (s.notes?.includes('Esquecimento Homologado') && !s.notes?.includes('Esquecimento de Saída') && !s.notes?.includes('Esquecimento de Saida')))) ||
            (hasLate && s.notes?.includes('[ABONO GESTOR: Atraso')) ||
            (hasEarlyEntry && s.notes?.includes('[ABONO GESTOR: Entrada Antecipada')) ||
            s.attendanceStatus === 'justified'
          );
          const isAdjusted = Boolean(
            (isForgetfulnessEntry && (s.notes?.includes('Esquecimento de Entrada Não Aceito') || (s.notes?.includes('Esquecimento Não Aceito') && !s.notes?.includes('Esquecimento de Saída') && !s.notes?.includes('Esquecimento de Saida')))) ||
            (hasLate && s.notes?.includes('Débito de Atraso Confirmado')) ||
            (hasEarlyEntry && s.notes?.includes('Entrada Antecipada Não Homologada'))
          );

          results.push({
            id: `shift-occ-in-${s.id}`,
            shiftId: s.id,
            employeeId: s.employeeId,
            employeeName: emp.name,
            employeeRole: emp.role || 'Colaborador',
            employeeDept: emp.department || 'Geral',
            employeeAvatar: emp.avatar || '',
            type: isForgetfulnessEntry ? 'Esquecimento de Entrada' : hasLate ? 'Atraso de Entrada' : 'Entrada Antecipada',
            diffMinutes: diffMins,
            reason: isForgetfulnessEntry
              ? `Entrada registrada às ${s.checkInTime || '--:--'} (previsto ${s.startTime})${diffMins ? ` • +${diffMins} min após início` : ''} — Esquecimento de batida declarado.`
              : hasLate
                ? `Entrada às ${s.checkInTime || '--:--'} (previsto ${s.startTime})${diffMins ? ` • +${diffMins} min de atraso` : ''} — aguardando justificativa ou decisão do gestor.`
                : `Entrada às ${s.checkInTime || '--:--'} (previsto ${s.startTime})${diffMins ? ` • ${diffMins} min antes do horário` : ''} — aguardando justificativa ou decisão do gestor.`,
            date: s.date,
            documentName: 'Sem anexo',
            documentUrl: undefined,
            status: isHomologated ? 'Aprovado' : isAdjusted ? 'Recusado / Falta' : 'Pendente',
            actionText: isHomologated ? 'Abonado' : isAdjusted ? 'Debitado' : undefined,
            feedback: '',
          });
        }
      }

      // 2. Avaliar Saída (Hora Extra, Saída Antecipada ou Esquecimento) usando mesma fonte de verdade do Dashboard
      const classifiedShift = classifyShiftAttendance({
        shift: s,
        employee: realEmployee,
        justifications,
      });
      const parsedExitNotes = parseOvertimeStatusFromNotes(s.notes);
      const isForgetfulnessExit = Boolean(
        parsedExitNotes.isForgetfulnessExit &&
          (s.notes?.includes('Esquecimento de Saída') ||
            s.notes?.includes('Esquecimento de Saida') ||
            (s.notes?.includes('Justificativa Esquecimento') && !s.notes?.includes('Esquecimento de Entrada')) ||
            classifiedShift.overtimeStatus === 'forgetfulness')
      );
      const hasEarlyLeave = !isForgetfulnessExit && classifiedShift.overtimeStatus === 'none' && (Boolean(s.notes?.includes('[Saída Antecipada') || s.notes?.includes('[Saida Antecipada')) || classifiedShift.earlyLeaveMinutes > 0);
      const hasHe = !isForgetfulnessExit && !hasEarlyLeave && (
        classifiedShift.overtimeMinutes > 0 ||
        classifiedShift.overtimeStatus === 'homologated' ||
        classifiedShift.overtimeStatus === 'adjusted' ||
        (Boolean(s.notes?.includes('[HE')) && !s.checkInTime && classifiedShift.exitExtraMinutes > 0)
      );

      if (hasHe || hasEarlyLeave || isForgetfulnessExit) {
        const exitKind = hasEarlyLeave ? 'early_leave' : 'overtime';
        const existingJust = findJustForKind(exitKind);
        if (!existingJust) {
          const earlyLeaveMatch = s.notes?.match(/\[Sa[íi]da Antecipada (\d+)m/);
          const diffMins = hasHe
            ? (classifiedShift.overtimeMinutes > 0 ? classifiedShift.overtimeMinutes : classifiedShift.exitExtraMinutes)
            : (earlyLeaveMatch ? Number(earlyLeaveMatch[1]) : classifiedShift.earlyLeaveMinutes);

          const isHomologated = Boolean(
            (hasHe && classifiedShift.isOvertimeHomologated) ||
            (isForgetfulnessExit && (s.notes?.includes('Esquecimento de Saída Homologado') || (s.notes?.includes('Esquecimento Homologado') && !s.notes?.includes('Esquecimento de Entrada')))) ||
            (hasEarlyLeave && parsedExitNotes.isEarlyLeaveAbonado)
          );
          const isAdjusted = Boolean(
            (hasHe && classifiedShift.isOvertimeAdjusted) ||
            (isForgetfulnessExit && (s.notes?.includes('Esquecimento de Saída Não Aceito') || (s.notes?.includes('Esquecimento Não Aceito') && !s.notes?.includes('Esquecimento de Entrada')))) ||
            (hasEarlyLeave && parsedExitNotes.isEarlyLeaveDebited)
          );

          results.push({
            id: `shift-occ-out-${s.id}`,
            shiftId: s.id,
            employeeId: s.employeeId,
            employeeName: emp.name,
            employeeRole: emp.role || 'Colaborador',
            employeeDept: emp.department || 'Geral',
            employeeAvatar: emp.avatar || '',
            type: hasEarlyLeave ? 'Saída Antecipada' : isForgetfulnessExit ? 'Esquecimento de Saída' : 'Hora Extra',
            diffMinutes: diffMins,
            overtimeRatePercent: hasHe ? classifiedShift.overtimeRatePercent : undefined,
            overtimeDestination: hasHe ? classifiedShift.overtimeDestination : undefined,
            exceedsDailyCltCap: hasHe ? diffMins > 120 : false,
            reason: hasEarlyLeave
              ? `Saída às ${s.checkOutTime || '--:--'} (previsto ${s.endTime})${diffMins ? ` • -${diffMins} min antes do término` : ''} — aguardando justificativa ou decisão do gestor.`
              : isForgetfulnessExit
                ? `Saída registrada às ${s.checkOutTime || '--:--'} (previsto ${s.endTime})${classifiedShift.exitExtraMinutes ? ` • +${classifiedShift.exitExtraMinutes} min após o término` : ''} — Esquecimento de batida declarado.`
                : `Saída às ${s.checkOutTime || '--:--'} (previsto ${s.endTime})${diffMins ? ` • +${diffMins} min líquidos extras` : ''}.`,
            date: s.date,
            documentName: 'Sem anexo',
            documentUrl: undefined,
            status: isHomologated ? 'Aprovado' : isAdjusted ? 'Recusado / Falta' : 'Pendente',
            actionText: isHomologated
              ? (hasEarlyLeave
                  ? 'Abonado'
                  : hasHe && classifiedShift.overtimeDestination
                    ? formatOvertimeDestinationShort(classifiedShift.overtimeDestination)
                    : 'Homologado')
              : isAdjusted
                ? (hasEarlyLeave ? 'Debitado' : 'Ajustado')
                : undefined,
            feedback: '',
          });
        }
      }

      return results;
    });

    const demoDelayItem = (mappedDelaysAndOvertimeFromShifts.some(i => i.type === 'Atraso de Entrada') || mappedJustifications.some(j => j.type === 'Atraso de Entrada' || j.type === 'Justificativa de Atraso')) ? [] : [{
      id: 'demo-delay-1',
      employeeId: emp2.id,
      employeeName: emp2.name || 'Carlos Silveira',
      employeeRole: emp2.role || 'Supervisor',
      employeeDept: emp2.department || 'Logística',
      employeeAvatar: emp2.avatar || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
      type: 'Atraso de Entrada',
      reason: 'Atraso de 35 min: Consulta médica matinal com declaração anexada',
      date: today,
      documentName: 'Declaracao_Comparecimento_Horas.pdf',
      documentUrl: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
      status: 'Pendente' as const,
      feedback: '',
    }];

    const demoOvertimeItem = mappedDelaysAndOvertimeFromShifts.some(i => i.type === 'Hora Extra') ? [] : [{
      id: 'demo-overtime-1',
      employeeId: emp1.id,
      employeeName: emp1.name,
      employeeRole: emp1.role || 'Analista de Operações',
      employeeDept: emp1.department || 'Operações',
      employeeAvatar: emp1.avatar || 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150',
      type: 'Hora Extra',
      reason: 'Hora extra de +39 min: Atendimento urgente e suporte estendido a cliente',
      date: today,
      documentName: 'Não se aplica',
      documentUrl: undefined,
      status: 'Pendente' as const,
      feedback: '',
    }];

    // Central Unificada de Aprovações (Aba 2):
    // Reúne apenas ocorrências reais dos colaboradores vinculados a esta empresa/gestor
    const allApprovals = [
      ...mappedAbsences,
      ...mappedDelaysAndOvertimeFromShifts,
      ...mappedJustifications.map(j => ({
        ...j,
        type: j.type === 'Justificativa de Atraso' ? 'Atraso de Entrada' : j.type
      })),
      ...mappedRequests
    ].sort((a, b) => {
      const timeA = parseDateSortTimestamp(a.date);
      const timeB = parseDateSortTimestamp(b.date);
      return timeB - timeA;
    });

    setApprovalsData(allApprovals);
  }, [employees, justifications, requests, shifts]);

  // Ações de Homologação / Aprovação para Atestados, Faltas, Atrasos e Horas Extras (Central de Aprovações)
  const handleApproveOccurrence = async (id: string, shiftIdsToRemove?: string[]) => {
    if (isRh) return;
    const targetItem = approvalsData.find(i => i.id === id);
    const isFalta = targetItem?.type === 'Falta Não Justificada' || id.startsWith('absence-');
    const isEarlyEntry = targetItem?.type === 'Entrada Antecipada';
    const isEarlyLeave = targetItem?.type === 'Saída Antecipada';
    const isAtraso = targetItem?.type === 'Atraso de Entrada' || targetItem?.type === 'Justificativa de Atraso' || isEarlyEntry || isEarlyLeave;
    const isHe = targetItem?.type === 'Hora Extra';
    const customFeedback = targetItem?.feedback?.trim() || undefined;

    if (shiftIdsToRemove === undefined && targetItem?.isTimeOffRequest && targetItem.rawRequest) {
      const conflicting = findConflictingShiftsInPeriod(
        targetItem.rawRequest.employeeId,
        targetItem.rawRequest.date,
        targetItem.rawRequest.endDate,
        shifts
      );
      const departmentConflicts = findDepartmentTimeOffConflicts(
        {
          id: targetItem.rawRequest.id,
          employeeId: targetItem.rawRequest.employeeId,
          startDate: targetItem.rawRequest.date,
          endDate: targetItem.rawRequest.endDate,
          department: targetItem.employeeDept,
        },
        requests,
        employees
      );
      if (conflicting.length > 0 || departmentConflicts.length > 0) {
        setPendingTimeOffApproval({
          request: targetItem.rawRequest,
          conflictingShifts: conflicting,
          departmentConflicts,
          feedback: customFeedback,
        });
        return;
      }
    }

    const chosenOvertimeDest: OvertimeDestination = isHe
      ? getSelectedOvertimeDestination(targetItem)
      : 'banco_horas';
    const actionText = isFalta
      ? 'Abonada'
      : isAtraso
        ? 'Abonado'
        : isHe
          ? formatOvertimeDestinationShort(chosenOvertimeDest)
          : 'Homologado agora';

    setApprovalsData(prev => prev.map(item => item.id === id ? { 
      ...item, 
      type: isFalta ? 'Falta Justificada' : item.type,
      status: 'Aprovado', 
      actionText 
    } : item));
    
    if (isFalta) {
      const shiftId = (targetItem as any)?.shiftId || id.replace('absence-', '');
      const targetShift = shifts.find(s => s.id === shiftId);
      if (targetShift) {
        onOpenEditShift?.({
          ...targetShift,
          attendanceStatus: 'justified',
          notes: `${targetShift.notes || ''} [ABONO GESTOR: Ausência Justificada / Abonada em Folha]`
        });
      }
      showPolishedToast({
        id: 'abono-falta-success',
        title: 'Falta Abonada com Sucesso!',
        description: 'A ausência foi abonada pelo gestor e não gerará desconto na folha de pagamento.',
        rimVariant: 'success',
        duration: 4000,
      });
      return;
    }

    if (isAtraso) {
      const shiftId = (targetItem as any)?.shiftId || (id.startsWith('shift-occ-') ? id.replace(/^shift-occ-(?:in-|out-)?/, '') : undefined);
      const matchingJust = id.startsWith('shift-occ-') ? undefined : justifications.find(j => j.id === id);

      const abonoTag = isEarlyLeave
        ? '[ABONO GESTOR: Saída Antecipada Abonada]'
        : isEarlyEntry
          ? '[ABONO GESTOR: Entrada Antecipada Abonada]'
          : '[ABONO GESTOR: Atraso Abonado]';

      if (matchingJust) {
        if (onApproveJustification) {
          await onApproveJustification(matchingJust.id, customFeedback || 'Ocorrência abonada pelo gestor', true);
        } else {
          await updateJustificativaStatusSupabase(matchingJust.id, 'approved', customFeedback || 'Ocorrência abonada pelo gestor');
        }
      } else if (shiftId) {
        const targetShift = shifts.find(s => s.id === shiftId);
        if (targetShift) {
          onOpenEditShift?.({
            ...targetShift,
            notes: `${targetShift.notes || ''} ${abonoTag}`
          });
        }
      }
      showPolishedToast({
        id: 'abono-atraso-success',
        title: isEarlyLeave ? 'Saída Antecipada Abonada!' : isEarlyEntry ? 'Entrada Antecipada Abonada!' : 'Atraso Abonado com Sucesso!',
        description: 'A ocorrência foi abonada pelo gestor com base no comprovante e não gerará débito.',
        rimVariant: 'success',
        duration: 4000,
      });
      return;
    }

    const isForgetfulness = Boolean(targetItem?.type?.includes('Esquecimento'));
    if (isForgetfulness) {
      const shiftId = (targetItem as any)?.shiftId || (id.startsWith('shift-occ-') ? id.replace(/^shift-occ-(?:in-|out-)?/, '') : undefined);
      const matchingJust = id.startsWith('shift-occ-') ? undefined : justifications.find(j => j.id === id);
      if (matchingJust) {
        // Persiste a homologação na justificativa (Supabase) — o handler do App também anota o turno
        if (onApproveJustification) {
          await onApproveJustification(matchingJust.id, customFeedback || 'Esquecimento homologado pelo gestor', true);
        } else {
          await updateJustificativaStatusSupabase(matchingJust.id, 'approved', customFeedback || 'Esquecimento homologado pelo gestor');
        }
      } else if (shiftId) {
        const targetShift = shifts.find(s => s.id === shiftId);
        if (targetShift) {
          const dirTag = targetItem?.type === 'Esquecimento de Entrada'
            ? '[HOMOLOGADO GESTOR: Esquecimento de Entrada Homologado / Horário Normal Ajustado]'
            : '[HOMOLOGADO GESTOR: Esquecimento de Saída Homologado / Horário Normal Ajustado]';
          onOpenEditShift?.({
            ...targetShift,
            notes: `${targetShift.notes || ''} ${dirTag}`
          });
        }
      }
      showPolishedToast({
        id: 'homologar-esquecimento-success',
        title: 'Esquecimento Homologado!',
        description: 'O registro foi ajustado para o horário normal da escala, sem gerar débito ou hora extra indevida.',
        rimVariant: 'success',
        duration: 4000,
      });
      return;
    }

    if (isHe) {
      const shiftId = (targetItem as any)?.shiftId || (id.startsWith('shift-occ-') ? id.replace(/^shift-occ-(?:in-|out-)?/, '') : undefined);
      const matchingJust = id.startsWith('shift-occ-') ? undefined : justifications.find(j => j.id === id);
      if (matchingJust) {
        if (onApproveJustification) {
          await onApproveJustification(matchingJust.id, customFeedback || 'Hora extra homologada pelo gestor', true, chosenOvertimeDest);
        } else {
          await updateJustificativaStatusSupabase(matchingJust.id, 'approved', customFeedback || 'Hora extra homologada pelo gestor');
        }
      } else if (shiftId) {
        if (onHomologateShiftOvertime) {
          await onHomologateShiftOvertime(shiftId, chosenOvertimeDest, customFeedback);
        } else {
          const targetShift = shifts.find(s => s.id === shiftId);
          if (targetShift) {
            const baseNotes = stripOvertimeDecisionTags(targetShift.notes);
            const tag = buildOvertimeHomologationTag(chosenOvertimeDest);
            onOpenEditShift?.({
              ...targetShift,
              notes: baseNotes ? `${baseNotes} | ${tag}` : tag,
            });
          }
        }
      }
      showPolishedToast({
        id: 'homologar-he-success',
        title: 'Hora Extra Homologada!',
        description: `Horas extras aprovadas com destino: ${formatOvertimeDestinationLabel(chosenOvertimeDest)}.`,
        rimVariant: 'success',
        duration: 4000,
      });
      return;
    }

    if (id.startsWith('demo-')) {
      // Item demonstrativo atualizado localmente
    } else {
      const isRequest = requests.some(r => r.id === id);
      if (isRequest) {
        if (onApproveRequest) {
          onApproveRequest(id, customFeedback, shiftIdsToRemove);
        } else {
          await updateSolicitacaoStatusSupabase(id, 'approved', customFeedback || 'Aprovado pelo gestor');
        }
      } else if (onApproveJustification) {
        await onApproveJustification(id, customFeedback, true);
      } else {
        await updateJustificativaStatusSupabase(id, 'approved', customFeedback || 'Homologado pelo gestor');
      }
    }
    showPolishedToast({
      id: 'approval-success',
      title: 'Solicitação Homologada',
      description: 'O pedido do colaborador foi aprovado e lançado no espelho com sucesso.',
      rimVariant: 'success',
      duration: 3500,
    });
  };

  const handleRejectOccurrence = async (id: string) => {
    if (isRh) return;
    const targetItem = approvalsData.find(i => i.id === id);
    const isFalta = targetItem?.type === 'Falta Não Justificada' || id.startsWith('absence-');
    const isEarlyEntry = targetItem?.type === 'Entrada Antecipada';
    const isEarlyLeave = targetItem?.type === 'Saída Antecipada';
    const isAtraso = targetItem?.type === 'Atraso de Entrada' || targetItem?.type === 'Justificativa de Atraso' || isEarlyEntry || isEarlyLeave;
    const isHe = targetItem?.type === 'Hora Extra';
    const customFeedback = targetItem?.feedback?.trim() || undefined;

    const actionText = isFalta ? 'Desconto em Folha' : isAtraso ? 'Debitado' : isHe ? 'Ajustado' : 'Recusado agora';

    setApprovalsData(prev => prev.map(item => item.id === id ? { 
      ...item, 
      status: 'Recusado / Falta', 
      actionText 
    } : item));
    
    if (isFalta) {
      const shiftId = (targetItem as any)?.shiftId || id.replace('absence-', '');
      const targetShift = shifts.find(s => s.id === shiftId);
      if (targetShift) {
        onOpenEditShift?.({
          ...targetShift,
          attendanceStatus: 'absent',
          notes: `${targetShift.notes || ''} [CONFIRMADA FALTA: Lançado desconto de 1 dia + DSR]`
        });
      }
      showPolishedToast({
        id: 'desconto-falta-confirm',
        title: 'Desconto de Falta Confirmado',
        description: 'A ausência não justificada foi confirmada para desconto na folha (1 dia + DSR semanal).',
        rimVariant: 'destructive',
        duration: 4000,
      });
      return;
    }

    if (isAtraso) {
      const shiftId = (targetItem as any)?.shiftId || (id.startsWith('shift-occ-') ? id.replace(/^shift-occ-(?:in-|out-)?/, '') : undefined);
      const matchingJust = id.startsWith('shift-occ-') ? undefined : justifications.find(j => j.id === id);

      const rejectTag = isEarlyLeave
        ? '[AJUSTE GESTOR: Saída Antecipada Não Abonada]'
        : isEarlyEntry
          ? '[AJUSTE GESTOR: Entrada Antecipada Não Homologada]'
          : '[AJUSTE GESTOR: Débito de Atraso Confirmado]';

      if (matchingJust) {
        if (onRejectJustification) {
          await onRejectJustification(matchingJust.id, customFeedback || 'Ocorrência não abonada pelo gestor', true);
        } else {
          await updateJustificativaStatusSupabase(matchingJust.id, 'rejected', customFeedback || 'Ocorrência não abonada pelo gestor');
        }
      } else if (shiftId) {
        if ((isEarlyLeave || targetItem?.type === 'Atraso de Entrada') && onConfirmTimeBankDebit) {
          await onConfirmTimeBankDebit(shiftId, isEarlyLeave ? 'early_leave' : 'delay', customFeedback);
        } else {
          const targetShift = shifts.find(s => s.id === shiftId);
          if (targetShift) {
            onOpenEditShift?.({
              ...targetShift,
              notes: `${targetShift.notes || ''} ${rejectTag}`
            });
          }
        }
      }
      showPolishedToast({
        id: 'debito-atraso-confirm',
        title: isEarlyLeave ? 'Saída Antecipada Não Abonada' : isEarlyEntry ? 'Entrada Antecipada Não Homologada' : 'Débito de Atraso Confirmado',
        description: 'Os minutos foram confirmados para registro/compensação no Banco de Horas.',
        rimVariant: 'default',
        duration: 4000,
      });
      return;
    }

    const isForgetfulness = Boolean(targetItem?.type?.includes('Esquecimento'));
    if (isForgetfulness) {
      const shiftId = (targetItem as any)?.shiftId || (id.startsWith('shift-occ-') ? id.replace(/^shift-occ-(?:in-|out-)?/, '') : undefined);
      const matchingJust = id.startsWith('shift-occ-') ? undefined : justifications.find(j => j.id === id);
      if (matchingJust) {
        if (onRejectJustification) {
          await onRejectJustification(matchingJust.id, customFeedback || 'Esquecimento não aceito pelo gestor', true);
        } else {
          await updateJustificativaStatusSupabase(matchingJust.id, 'rejected', customFeedback || 'Esquecimento não aceito pelo gestor');
        }
      } else if (shiftId) {
        const targetShift = shifts.find(s => s.id === shiftId);
        if (targetShift) {
          const dirTag = targetItem?.type === 'Esquecimento de Entrada'
            ? '[AJUSTE GESTOR: Esquecimento de Entrada Não Aceito]'
            : '[AJUSTE GESTOR: Esquecimento de Saída Não Aceito]';
          onOpenEditShift?.({
            ...targetShift,
            notes: `${targetShift.notes || ''} ${dirTag}`
          });
        }
      }
      showPolishedToast({
        id: 'ajuste-esquecimento-confirm',
        title: 'Esquecimento Não Aceito',
        description: 'A justificativa de esquecimento foi ajustada pelo gestor.',
        rimVariant: 'default',
        duration: 4000,
      });
      return;
    }

    if (isHe) {
      const shiftId = (targetItem as any)?.shiftId || (id.startsWith('shift-occ-') ? id.replace(/^shift-occ-(?:in-|out-)?/, '') : undefined);
      const matchingJust = id.startsWith('shift-occ-') ? undefined : justifications.find(j => j.id === id);
      if (matchingJust) {
        if (onRejectJustification) {
          await onRejectJustification(matchingJust.id, customFeedback || 'Hora extra não homologada pelo gestor', true);
        } else {
          await updateJustificativaStatusSupabase(matchingJust.id, 'rejected', customFeedback || 'Hora extra não homologada pelo gestor');
        }
      } else if (shiftId) {
        const targetShift = shifts.find(s => s.id === shiftId);
        if (targetShift) {
          const baseNotes = stripOvertimeDecisionTags(targetShift.notes);
          const adjTag = '[AJUSTE GESTOR: Ajustado p/ Horário Normal]';
          onOpenEditShift?.({
            ...targetShift,
            notes: baseNotes ? `${baseNotes} | ${adjTag}` : adjTag,
          });
        }
      }
      showPolishedToast({
        id: 'ajuste-he-confirm',
        title: 'Hora Extra Ajustada',
        description: 'Registro tratado para a jornada contratual (Art. 4º § 2º CLT - Sem HE indevida).',
        rimVariant: 'default',
        duration: 4000,
      });
      return;
    }

    if (id.startsWith('demo-')) {
      // Item demonstrativo atualizado localmente
    } else {
      const isRequest = requests.some(r => r.id === id);
      if (isRequest) {
        if (onRejectRequest) {
          onRejectRequest(id, customFeedback);
        } else {
          await updateSolicitacaoStatusSupabase(id, 'rejected', customFeedback || 'Recusado pelo gestor');
        }
      } else if (onRejectJustification) {
        await onRejectJustification(id, customFeedback, true);
      } else {
        await updateJustificativaStatusSupabase(id, 'rejected', customFeedback || 'Recusado pelo gestor');
      }
    }
    showPolishedToast({
      id: 'approval-rejected',
      title: 'Solicitação Recusada',
      description: 'A solicitação foi recusada e o colaborador foi notificado.',
      rimVariant: 'success',
      duration: 3500,
    });
  };

  const getEmployeeMatricula = (empId?: string, empName?: string): string => {
    const found = employees.find(
      e => (empId && e.id === empId) || (empName && e.name.toLowerCase() === empName.toLowerCase())
    );
    if (found?.registrationId) return found.registrationId;
    if (empId && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(empId)) return empId;
    return '—';
  };

  const handleExportApprovalsCsv = (
    rowsToExport: any[],
    targetMonth?: string,
    targetEmployeeSlug?: string,
    targetGroupSlug?: string
  ) => {
    if (!rowsToExport || rowsToExport.length === 0) {
      showPolishedToast({
        id: 'csv-approvals-export-empty',
        title: 'Nenhum registro para exportar',
        description: 'Não foram encontradas ocorrências para o período selecionado.',
        rimVariant: 'default',
        duration: 3500,
      });
      return;
    }

    const headers = [
      'Colaborador',
      'Matrícula',
      'Departamento',
      'Grupo / Equipe',
      'Cargo',
      'Data da Ocorrência / Início',
      'Data Fim',
      'Duração (Dias)',
      'Tipo de Ocorrência',
      'Motivo / Detalhes da Solicitação',
      'Comprovante / Atestado Anexado',
      'Status',
      'Ação Realizada',
      'Observação / Feedback do Gestor'
    ];

    const escapeCsv = sanitizeCsvCell;

    const rows = rowsToExport.map(row => {
      let statusFormatted = row.status || 'Pendente';
      if (row.status === 'Recusado / Falta') {
        statusFormatted = 'Recusado / Descontado';
      }

      const dateFormatted = formatDateBR(row.date) || row.date || '—';
      const endFormatted = row.isTimeOffRequest
        ? (formatDateBR(row.endDate || row.date) || dateFormatted)
        : dateFormatted;
      const daysValue = row.isTimeOffRequest
        ? (row.daysCount || Math.max(1, calculateInclusiveDays(row.date, row.endDate)))
        : 1;

      const empObj =
        (row.employeeId ? employees.find(e => e.id === row.employeeId) : undefined) ||
        employees.find(e => e.name === row.employeeName);
      const groupLabel = resolveEmployeeGroupLabels(empObj, employees, groupMetaByManagerId, subTeams);

      return [
        escapeCsv(row.employeeName),
        escapeCsv(getEmployeeMatricula(row.employeeId, row.employeeName)),
        escapeCsv(row.employeeDept),
        escapeCsv(groupLabel),
        escapeCsv(row.employeeRole),
        escapeCsv(dateFormatted),
        escapeCsv(endFormatted),
        daysValue,
        escapeCsv(row.type),
        escapeCsv(row.reason),
        escapeCsv(row.documentName || 'Sem anexo'),
        escapeCsv(statusFormatted),
        escapeCsv(row.actionText || (row.status === 'Pendente' ? 'Aguardando decisão' : 'Processado')),
        escapeCsv(row.feedback || '—')
      ].join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const monthSuffix = targetMonth && targetMonth !== 'all' ? targetMonth : getTodayDateString();
    link.download = `relatorio-aprovacoes-e-faltas-${monthSuffix}${targetGroupSlug ? `-${targetGroupSlug}` : ''}${targetEmployeeSlug ? `-${targetEmployeeSlug}` : ''}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);

    showPolishedToast({
      id: 'csv-approvals-export',
      title: 'Planilha exportada com sucesso!',
      description: `${rowsToExport.length} ocorrência(s) baixada(s) em CSV com sucesso.`,
      rimVariant: 'success',
      duration: 4000,
    });
  };

  const handleExportTimeOffCsv = (employeeIdOverride?: string, groupFilterOverride?: string) => {
    const employeeIdToUse = employeeIdOverride || selectedExportEmployeeId;
    const groupFilterToUse = groupFilterOverride !== undefined ? groupFilterOverride : selectedExportGroup;
    const allowedEmployeeIds = resolveFilteredGroupMemberIds({
      groupFilter: groupFilterToUse,
      employees,
      subTeams,
    });
    const filtered = filterTimeOffRequestsForExport(requests || [], employees, {
      month: selectedExportMonth,
      department: selectedExportDept,
      contractType: selectedExportContractFilter,
      timeOffType: selectedTimeOffTypeFilter,
      status: selectedTimeOffStatusFilter,
      employeeId: employeeIdToUse,
      allowedEmployeeIds,
    });

    if (filtered.length === 0) {
      showPolishedToast({
        id: 'csv-timeoff-export-empty',
        title: 'Nenhuma folga ou licença encontrada',
        description: 'Ajuste os filtros de grupo, colaborador, período, tipo, regime ou status para exportar.',
        rimVariant: 'default',
        duration: 3500,
      });
      return;
    }

    const csvContent = buildTimeOffCsv(
      filtered,
      employees,
      selectedExportMonth,
      (empId) =>
        resolveEmployeeGroupLabels(
          employees.find((e) => e.id === empId),
          employees,
          groupMetaByManagerId,
          subTeams
        )
    );
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const monthSuffix = selectedExportMonth && selectedExportMonth !== 'all' ? selectedExportMonth : getTodayDateString();
    const typeSuffix = selectedTimeOffTypeFilter !== 'all' ? `-${selectedTimeOffTypeFilter}` : '';
    const groupSlug = buildGroupFilenameSlug(groupFilterToUse, employees, groupMetaByManagerId, subTeams);
    const selectedEmp = employeeIdToUse !== 'all' ? employees.find(e => e.id === employeeIdToUse) : undefined;
    const empSlug = buildEmployeeFilenameSlug(selectedEmp?.name);
    link.download = `relatorio-folgas-e-afastamentos-${monthSuffix}${groupSlug ? `-${groupSlug}` : ''}${typeSuffix}${empSlug ? `-${empSlug}` : ''}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);

    showPolishedToast({
      id: 'csv-timeoff-export',
      title: 'Relatório de Folgas Exportado!',
      description: `${filtered.length} registro(s) de folga / afastamento baixado(s) em CSV.`,
      rimVariant: 'success',
      duration: 4000,
    });
  };

  const feedbackDebounceTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    return () => {
      Object.values(feedbackDebounceTimersRef.current).forEach(clearTimeout);
    };
  }, []);

  const handleUpdateFeedback = (id: string, feedback: string) => {
    setApprovalsData(prev => prev.map(item => item.id === id ? { ...item, feedback } : item));
    const target = approvalsData.find(i => i.id === id);
    if (!target || !isUuid(id)) return;

    if (feedbackDebounceTimersRef.current[id]) {
      clearTimeout(feedbackDebounceTimersRef.current[id]);
    }
    const isRequest = requests.some(r => r.id === id);
    const dbStatus = target.status === 'Aprovado' ? 'approved' : target.status === 'Pendente' ? 'pending' : 'rejected';

    feedbackDebounceTimersRef.current[id] = setTimeout(() => {
      if (isRequest) {
        updateSolicitacaoStatusSupabase(id, dbStatus as any, feedback);
      } else {
        updateJustificativaStatusSupabase(id, dbStatus as any, feedback);
      }
      delete feedbackDebounceTimersRef.current[id];
    }, 600);
  };

  const handleSaveNewOccurrence = (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find(e => e.id === newOccurrenceForm.employeeId) || employees[0];
    const newItem = {
      id: `ap-${Date.now()}`,
      employeeId: emp?.id,
      employeeName: emp?.name || 'Colaborador',
      employeeRole: emp?.role || 'Colaborador',
      employeeDept: emp?.department || 'Geral',
      employeeAvatar: emp?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
      type: newOccurrenceForm.type,
      reason: newOccurrenceForm.reason || 'Ocorrência registrada manualmente pelo gestor',
      date: newOccurrenceForm.date,
      documentName: newOccurrenceForm.documentName || 'Não se aplica',
      status: newOccurrenceForm.status,
      actionText: newOccurrenceForm.status === 'Aprovado' ? 'Homologado' : newOccurrenceForm.status === 'Pendente' ? 'Aguardando decisão' : 'Registrado em folha',
      feedback: newOccurrenceForm.feedback,
    };
    setApprovalsData(prev => [newItem, ...prev]);
    setIsNewOccurrenceModalOpen(false);
    setNewOccurrenceForm({
      employeeId: employees[0]?.id || 'emp-1',
      type: 'Atestado Médico',
      date: new Date().toLocaleDateString('pt-BR'),
      reason: '',
      documentName: '',
      status: 'Pendente',
      feedback: '',
    });
  };

  // Tab 3 (Relatórios) States
  const [relatorioSearch, setRelatorioSearch] = useState('');
  const [relatorioDate, setRelatorioDate] = useState('');
  const [relatorioStatus, setRelatorioStatus] = useState('all');
  const [relatorioDept, setRelatorioDept] = useState('all');
  const [relatorioDateSort, setRelatorioDateSort] = useState<'desc' | 'asc'>('desc');

  // Calcula se existem presenças próximas do limite de retenção (365d RH / 60d Gestor)
  const expiringAttendanceInfo = useMemo(() => {
    if (!shifts || shifts.length === 0) return null;
    const now = new Date();
    const cutoffMax = toLocalDateString(addDaysLocal(now, -attendanceRetentionDays));
    const cutoffWarn = toLocalDateString(addDaysLocal(now, -(attendanceRetentionDays - 10)));

    let minDaysRemaining = attendanceRetentionDays;
    let countExpiringSoon = 0;

    for (const s of shifts) {
      if (!s.date) continue;
      const iso = normalizeDateToISO(s.date);
      if (iso < cutoffMax) continue;
      if (iso <= cutoffWarn) {
        countExpiringSoon++;
        const parts = iso.split('-');
        if (parts.length === 3) {
          const shiftDate = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
          const ageDays = Math.floor((now.getTime() - shiftDate.getTime()) / (1000 * 60 * 60 * 24));
          const daysLeft = Math.max(1, attendanceRetentionDays - ageDays);
          if (daysLeft < minDaysRemaining) {
            minDaysRemaining = daysLeft;
          }
        }
      }
    }

    if (countExpiringSoon === 0) return null;
    return {
      count: countExpiringSoon,
      daysLeft: minDaysRemaining
    };
  }, [shifts, attendanceRetentionDays]);

  // Sincronização em tempo real das batidas de entrada e saída (TAB_Registro_Ponto)
  const [livePunches, setLivePunches] = useState<any[]>([]);

  useEffect(() => {
    if (activeTab !== 'relatorios' && activeTab !== 'aprovacoes') {
      return;
    }

    let mounted = true;
    const employeeIds = Array.from(new Set(employees.map(e => e.id).filter(isUuid)));
    const cutoffIso = `${toLocalDateString(addDaysLocal(new Date(), -attendanceRetentionDays))}T00:00:00.000Z`;

    const fetchLivePunches = async () => {
      if (employeeIds.length === 0) {
        if (mounted) setLivePunches([]);
        return;
      }

      try {
        const { data } = await supabase
          .from('TAB_Registro_Ponto')
          .select('*')
          .in('Idf_Colaborador', employeeIds)
          .gte('Dta_Hora_Registro', cutoffIso)
          .order('Dta_Hora_Registro', { ascending: true });
        if (mounted && data) {
          setLivePunches(data);
        }
      } catch {}
    };

    fetchLivePunches();
    const timer = setInterval(fetchLivePunches, 15000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [activeTab, employees, attendanceRetentionDays]);

  const reportRows = useMemo(() => {
    if (shifts && shifts.length > 0) {
      const cutoff = toLocalDateString(addDaysLocal(new Date(), -attendanceRetentionDays));
      return shifts
        .filter(s => !s.date || normalizeDateToISO(s.date) >= cutoff)
        .map(rawShift => {
        // Mescla batidas ao vivo do banco caso o estado local ainda não tenha recebido a saída
        let s = rawShift;
        if (livePunches.length > 0 && (!s.checkInTime || !s.checkOutTime)) {
          const matching = livePunches.filter(p => {
            if (p.Idf_Turno) return p.Idf_Turno === s.id;
            if (p.Idf_Colaborador === s.employeeId && p.Dta_Hora_Registro) {
              const dt = new Date(p.Dta_Hora_Registro);
              const localIso = !isNaN(dt.getTime()) ? toLocalDateString(dt) : p.Dta_Hora_Registro.slice(0, 10);
              return localIso === normalizeDateToISO(s.date);
            }
            return false;
          });
          if (matching.length > 0) {
            const inRec = matching.find(p => p.Tpo_Registro?.toLowerCase() === 'entrada') || matching[0];
            const outRec = [...matching].reverse().find(p => p.Tpo_Registro?.toLowerCase() === 'saida');
            const fmtTime = (rec: any) => {
              const dt = new Date(rec.Dta_Hora_Registro);
              if (isNaN(dt.getTime())) return undefined;
              return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
            };
            s = {
              ...s,
              checkInTime: s.checkInTime || (inRec ? fmtTime(inRec) : undefined),
              checkOutTime: s.checkOutTime || (outRec && outRec !== inRec ? fmtTime(outRec) : undefined),
            };
          }
        }

        const emp = employees.find(e => e.id === s.employeeId);
        const hasRealExit = Boolean(s.checkOutTime);

        // GPS fora do posto detectado de forma discreta
        const isCheckInOutside = Boolean(s.checkInLocation && !s.checkInLocation.gpsValidated);
        const isCheckOutOutside = Boolean(s.checkOutLocation && !s.checkOutLocation.gpsValidated && hasRealExit);
        const isGpsOutside = isCheckInOutside || isCheckOutOutside;

        let gpsDist = '';
        if (isCheckInOutside && s.checkInLocation?.distanceMeters !== undefined) {
          gpsDist = s.checkInLocation.distanceMeters >= 1000 
            ? `${(s.checkInLocation.distanceMeters / 1000).toFixed(1)} km` 
            : `${Math.round(s.checkInLocation.distanceMeters)} m`;
        } else if (isCheckOutOutside && s.checkOutLocation?.distanceMeters !== undefined) {
          gpsDist = s.checkOutLocation.distanceMeters >= 1000 
            ? `${(s.checkOutLocation.distanceMeters / 1000).toFixed(1)} km` 
            : `${Math.round(s.checkOutLocation.distanceMeters)} m`;
        }

        const classified = classifyShiftAttendance({
          shift: s,
          employee: emp,
          justifications,
        });

        const scheduledMin = classified.scheduledMinutes;
        let scheduledHoursFormatted = '—';
        if (scheduledMin > 0) {
          const sH = Math.floor(scheduledMin / 60);
          const sM = scheduledMin % 60;
          scheduledHoursFormatted = `${sH}h${sM > 0 ? ` ${sM}m` : ''}`;
        }

        const workedMin = classified.effectiveWorkedMinutes;
        let calculatedHours = '—';
        if (s.checkInTime && hasRealExit) {
          calculatedHours = workedMin === 0 ? '< 1m' : formatMinutesToHoursString(workedMin);
        } else if (s.checkInTime && !hasRealExit) {
          calculatedHours = 'Em andamento';
        } else if (!s.checkInTime) {
          calculatedHours = '0h';
        }

        const finalReportStatus = classified.statusLabel;
        const isDecisionPending = classified.isDecisionPending;
        const cleanObs = classified.cleanObs;

        let apuracaoSaldo = 'Regular';
        let apuracaoKind:
          | 'overtime_homologated'
          | 'overtime_pending'
          | 'forgetfulness'
          | 'adjusted'
          | 'deficit'
          | 'regular'
          | 'falta'
          | 'pending' = 'regular';

        if (!s.checkInTime) {
          if (finalReportStatus === 'Justificado') {
            apuracaoSaldo = 'Abonado / Atestado';
            apuracaoKind = 'regular';
          } else if (finalReportStatus === 'Pendente') {
            apuracaoSaldo = 'Aguardando turno';
            apuracaoKind = 'pending';
          } else {
            apuracaoSaldo = 'Falta (0h)';
            apuracaoKind = 'falta';
          }
        } else if (!hasRealExit) {
          apuracaoSaldo = 'Em andamento';
          apuracaoKind = 'pending';
        } else if (classified.overtimeStatus === 'forgetfulness') {
          apuracaoSaldo = 'Esquecimento Ajustado';
          apuracaoKind = 'forgetfulness';
        } else if (classified.overtimeStatus === 'adjusted') {
          apuracaoSaldo = 'Ajustado (Horário Normal)';
          apuracaoKind = 'adjusted';
        } else if (classified.overtimeStatus === 'homologated') {
          apuracaoSaldo = `HE Homologada (+${formatMinutesToHoursString(classified.overtimeHomologatedMinutes)} • ${formatOvertimeDestinationShort(classified.overtimeDestination)})`;
          apuracaoKind = 'overtime_homologated';
        } else if (classified.overtimeStatus === 'pending') {
          apuracaoSaldo = `HE Pendente (+${formatMinutesToHoursString(classified.overtimePendingMinutes)})`;
          apuracaoKind = 'overtime_pending';
        } else if (scheduledMin > 0) {
          const balance = workedMin - scheduledMin;
          if (balance < -10) {
            apuracaoSaldo = `Déficit (-${formatMinutesToHoursString(Math.abs(balance))})`;
            apuracaoKind = 'deficit';
          } else {
            apuracaoSaldo = 'Regular (No horário)';
            apuracaoKind = 'regular';
          }
        } else {
          apuracaoSaldo = 'Trabalhado';
          apuracaoKind = 'regular';
        }

        const scheduledShift = (s.startTime && s.endTime)
          ? `${s.startTime} às ${s.endTime}${scheduledHoursFormatted !== '—' ? ` (${scheduledHoursFormatted})` : ''}`
          : 'Sem escala definida';

        const punchReal = s.checkInTime
          ? `${s.checkInTime}${hasRealExit ? ` → ${s.checkOutTime}` : ' (Em andamento)'}`
          : 'Sem registro';

        const obsParts: string[] = [];
        if (isGpsOutside) {
          obsParts.push(`Fora do Posto ${gpsDist ? `(${gpsDist})` : ''}`);
        }
        if (cleanObs) {
          obsParts.push(cleanObs);
        }
        const obsFull = obsParts.join(' • ') || '—';

        return {
          date: s.date,
          employeeId: s.employeeId,
          avatar: emp?.avatar || '',
          name: emp?.name || 'Colaborador',
          role: emp?.role || 'Colaborador',
          dept: emp?.department || 'Geral',
          scheduledShift,
          punchReal,
          time: s.checkInTime 
            ? `${s.checkInTime}${hasRealExit ? ` → ${s.checkOutTime}` : ' (Entrada)'}` 
            : `${s.startTime} – ${s.endTime}`,
          hours: calculatedHours,
          rawHoursNote:
            classified.rawWorkedMinutes > classified.effectiveWorkedMinutes
              ? `Batida bruta: ${formatMinutesToHoursString(classified.rawWorkedMinutes)}`
              : undefined,
          exceedsDailyCltCap: classified.exceedsDailyCltCap,
          status: finalReportStatus,
          isDecisionPending,
          type: apuracaoSaldo,
          apuracao: apuracaoSaldo,
          apuracaoKind,
          checkInLocation: s.checkInLocation,
          checkOutLocation: s.checkOutLocation,
          isGpsOutside,
          gpsDist,
          cleanObs: cleanObs || '—',
          obsFull,
          obs: obsFull
        };
      });
    }

    return [];
  }, [shifts, employees, justifications, livePunches, attendanceRetentionDays]);

  // Consolidação por Departamento: Presença, Assiduidade, Absenteísmo e Horas Trabalhadas (Fechamento Contábil & Folha)
  const buildDepartmentConsolidatedRows = (
    targetMonthFilter?: string,
    targetContractFilter: 'all' | 'CLT' | 'PJ' | 'TEMPORARIO' = 'all',
    targetGroupFilter: string = 'all'
  ) => {
    const matchesContract = (emp?: Employee) =>
      targetContractFilter === 'all' || (emp?.contractType || 'CLT') === targetContractFilter;
    const matchesGroup = (emp?: Employee) =>
      matchesTeamGroupFilter(emp, targetGroupFilter, employees, subTeams);

    const deptSet = new Set<string>();
    employees.forEach(e => {
      if (e.department && matchesContract(e) && matchesGroup(e)) deptSet.add(e.department);
    });
    shifts.forEach(s => {
      const emp = employees.find(e => e.id === s.employeeId);
      if (emp?.department && matchesContract(emp) && matchesGroup(emp)) deptSet.add(emp.department);
    });
    if (deptSet.size === 0 && targetContractFilter === 'all' && targetGroupFilter === 'all') {
      ['Atendimento', 'Suporte Técnico', 'Operações', 'Comercial'].forEach(d => deptSet.add(d));
    }

    const cutoff = toLocalDateString(addDaysLocal(new Date(), -attendanceRetentionDays));
    const scopedShifts = (shifts || []).filter(s => {
      if (!s.date) return !targetMonthFilter || targetMonthFilter === 'all';
      const iso = normalizeDateToISO(s.date);
      if (targetMonthFilter && targetMonthFilter !== 'all') {
        return iso.startsWith(targetMonthFilter);
      }
      return iso >= cutoff;
    });

    const empMap = new Map(employees.map(e => [e.id, e]));

    return Array.from(deptSet).map(deptName => {
      const deptEmployees = employees.filter(e => (e.department || 'Geral') === deptName && matchesContract(e) && matchesGroup(e));
      const deptShifts = scopedShifts.filter(s => {
        const emp = empMap.get(s.employeeId);
        return (emp?.department || 'Geral') === deptName && matchesContract(emp) && matchesGroup(emp);
      });

      let presentCount = 0;
      let lateCount = 0;
      let justifiedCount = 0;
      let absentCount = 0;
      let scheduledMinutes = 0;
      let workedMinutes = 0;
      let overtimeBankMinutes = 0;
      let overtimePayroll50Minutes = 0;
      let overtimePayroll100Minutes = 0;
      let overtimePendingMinutes = 0;

      deptShifts.forEach(s => {
        const classified = classifyShiftAttendance({
          shift: s,
          employee: empMap.get(s.employeeId),
          justifications,
        });

        if (classified.category === 'present') presentCount++;
        else if (classified.category === 'late') lateCount++;
        else if (classified.category === 'justified') justifiedCount++;
        else if (classified.category === 'absent') absentCount++;

        if (classified.category !== 'pending') {
          scheduledMinutes += classified.scheduledMinutes;
          if (classified.effectiveWorkedMinutes > 0) {
            workedMinutes += classified.effectiveWorkedMinutes;
          } else if (classified.category === 'justified') {
            workedMinutes += classified.scheduledMinutes;
          }
        }
        if (classified.overtimeStatus === 'homologated') {
          if (classified.overtimeDestination === 'pagamento_100') {
            overtimePayroll100Minutes += classified.overtimeHomologatedMinutes;
          } else if (classified.overtimeDestination === 'pagamento_50') {
            overtimePayroll50Minutes += classified.overtimeHomologatedMinutes;
          } else {
            overtimeBankMinutes += classified.overtimeHomologatedMinutes;
          }
        } else if (classified.overtimeStatus === 'pending') {
          overtimePendingMinutes += classified.overtimePendingMinutes;
        }
      });

      const effectivePresent = presentCount + lateCount + justifiedCount;
      const evaluatedTotal = effectivePresent + absentCount;

      const assiduidadePct = evaluatedTotal > 0
        ? Math.round((effectivePresent / evaluatedTotal) * 1000) / 10
        : 100;
      const absenteismoPct = evaluatedTotal > 0
        ? Math.round((absentCount / evaluatedTotal) * 1000) / 10
        : 0;

      const formatMinToHHMM = (min: number) => {
        const h = Math.floor(min / 60);
        const m = min % 60;
        return `${h}h${m > 0 ? ` ${String(m).padStart(2, '0')}m` : ''}`;
      };

      const workedDecimal = (workedMinutes / 60).toFixed(2).replace('.', ',');
      const scheduledDecimal = (scheduledMinutes / 60).toFixed(2).replace('.', ',');
      const balanceMinutes = workedMinutes - scheduledMinutes;
      const balanceDecimal = (balanceMinutes / 60).toFixed(2).replace('.', ',');

      return {
        dept: deptName,
        employeesCount: deptEmployees.length,
        totalShifts: deptShifts.length,
        presentCount,
        lateCount,
        justifiedCount,
        absentCount,
        assiduidadePct,
        absenteismoPct,
        scheduledFormatted: formatMinToHHMM(scheduledMinutes),
        workedFormatted: formatMinToHHMM(workedMinutes),
        scheduledDecimal,
        workedDecimal,
        balanceDecimal,
        workedMinutes,
        scheduledMinutes,
        overtimeBankMinutes,
        overtimePayroll50Minutes,
        overtimePayroll100Minutes,
        overtimePendingMinutes,
      };
    })
      .filter(row => targetContractFilter === 'all' || row.employeesCount > 0);
  };

  const departmentConsolidatedRows = useMemo(
    () => buildDepartmentConsolidatedRows(),
    [employees, shifts, justifications]
  );

  const handleExportConsolidatedDepartmentCsv = (
    targetMonth?: string,
    targetDept: string = 'all',
    mode: 'consolidated_employees_dept' | 'consolidated_dept' = 'consolidated_employees_dept',
    targetEmployeeId: string = 'all',
    targetContractFilter: 'all' | 'CLT' | 'PJ' | 'TEMPORARIO' = 'all',
    targetGroupFilter: string = 'all'
  ) => {
    const escapeCsv = sanitizeCsvCell;
    const formatMinToHHMM = (min: number) => {
      const h = Math.floor(min / 60);
      const m = min % 60;
      return `${h}h${m > 0 ? ` ${String(m).padStart(2, '0')}m` : ''}`;
    };

    const deptSlug = targetDept && targetDept !== 'all'
      ? `-${targetDept.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')}`
      : '-geral';
    const groupSlugRaw = buildGroupFilenameSlug(targetGroupFilter, employees, groupMetaByManagerId, subTeams);
    const groupSlug = groupSlugRaw ? `-${groupSlugRaw}` : '';
    const contractSlug = targetContractFilter && targetContractFilter !== 'all'
      ? `-${targetContractFilter.toLowerCase()}`
      : '';
    const suffix = (targetMonth && targetMonth !== 'all' ? targetMonth : getTodayDateString()) + groupSlug + deptSlug + contractSlug;

    if (mode === 'consolidated_dept') {
      const headers = [
        'Departamento / Centro de Custo',
        'Colaboradores Ativos',
        'Turnos Escalados',
        'Presenças no Posto',
        'Entradas com Atraso',
        'Faltas Justificadas / Abonadas',
        'Faltas Injustificadas (Desconto)',
        'Taxa de Assiduidade (%)',
        'Taxa de Absenteísmo (%)',
        'Horas Contratuais Previstas (HH:MM)',
        'Horas Previstas Decimal (Contábil)',
        'Horas Consideradas Apuradas (HH:MM)',
        'Horas Trabalhadas Decimal (p/ Folha)',
        'Saldo Líquido Decimal (Banco / Folha)',
        'HE Banco (HH:MM)',
        'HE Folha 50% (HH:MM)',
        'HE Folha 100% (HH:MM)',
        'HE Pendente (HH:MM)',
        'Situação Contábil / Fechamento'
      ];

      const monthRows =
        (targetMonth && targetMonth !== 'all') || targetContractFilter !== 'all' || targetGroupFilter !== 'all'
          ? buildDepartmentConsolidatedRows(targetMonth, targetContractFilter, targetGroupFilter)
          : departmentConsolidatedRows;
      const filteredDepts = targetDept && targetDept !== 'all'
        ? monthRows.filter(d => d.dept === targetDept)
        : monthRows;

      const rows = filteredDepts.map(d => [
        escapeCsv(d.dept),
        d.employeesCount,
        d.totalShifts,
        d.presentCount,
        d.lateCount,
        d.justifiedCount,
        d.absentCount,
        escapeCsv(`${d.assiduidadePct.toFixed(1).replace('.', ',')}%`),
        escapeCsv(`${d.absenteismoPct.toFixed(1).replace('.', ',')}%`),
        escapeCsv(d.scheduledFormatted),
        escapeCsv(d.scheduledDecimal),
        escapeCsv(d.workedFormatted),
        escapeCsv(d.workedDecimal),
        escapeCsv(d.balanceDecimal),
        escapeCsv(formatMinToHHMM(d.overtimeBankMinutes)),
        escapeCsv(formatMinToHHMM(d.overtimePayroll50Minutes)),
        escapeCsv(formatMinToHHMM(d.overtimePayroll100Minutes)),
        escapeCsv(formatMinToHHMM(d.overtimePendingMinutes)),
        escapeCsv(d.absentCount === 0 ? 'Regular — Pronto p/ Folha' : `Atenção: ${d.absentCount} falta(s) apurada(s)`)
      ].join(';'));

      const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `relatorio-consolidado-departamentos-${suffix}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);

      showPolishedToast({
        id: 'csv-consolidated-dept-export',
        title: 'Planilha por Departamento Exportada!',
        description: 'Resumo consolidado por setor gerado com sucesso para fechamento contábil e de folha.',
        rimVariant: 'success',
        duration: 4000,
      });
      return;
    }

    // Modo 'consolidated_employees_dept': Lista os funcionários do grupo/setor/colaborador selecionado com presença, assiduidade, absenteísmo e horas trabalhadas
    const groupFilteredEmployees =
      targetGroupFilter && targetGroupFilter !== 'all'
        ? employees.filter(e => matchesTeamGroupFilter(e, targetGroupFilter, employees, subTeams))
        : [...employees];
    const contractFilteredEmployees = targetContractFilter && targetContractFilter !== 'all'
      ? groupFilteredEmployees.filter(e => (e.contractType || 'CLT') === targetContractFilter)
      : groupFilteredEmployees;
    const deptEmployees = targetDept && targetDept !== 'all'
      ? contractFilteredEmployees.filter(e => (e.department || 'Geral') === targetDept)
      : contractFilteredEmployees;
    const targetEmployees = (
      targetEmployeeId && targetEmployeeId !== 'all'
        ? deptEmployees.filter(e => e.id === targetEmployeeId)
        : deptEmployees
    ).sort((a, b) => (a.department || '').localeCompare(b.department || '', 'pt-BR') || (a.name || '').localeCompare(b.name || '', 'pt-BR'));

    const headers = [
      'Departamento / Setor',
      'Grupo / Equipe',
      'Colaborador',
      'Matrícula',
      'Cargo / Função',
      'Regime Contratual',
      'Turnos no Período',
      'Presenças no Posto',
      'Entradas com Atraso',
      'Faltas Justificadas / Abonadas',
      'Faltas Injustificadas (Desconto)',
      'Taxa de Assiduidade (%)',
      'Taxa de Absenteísmo (%)',
      'Horas Previstas (HH:MM)',
      'Horas Previstas Decimal',
      'Horas Consideradas (HH:MM)',
      'Horas Trabalhadas Decimal (p/ Folha)',
      'Saldo Líquido Decimal (Banco / Folha)',
      'HE Banco (HH:MM)',
      'HE Folha 50% (HH:MM)',
      'HE Folha 100% (HH:MM)',
      'HE Pendente (HH:MM)',
      'Situação para Fechamento de Folha'
    ];

    const empRows = targetEmployees.map(emp => {
      const empShifts = shifts.filter(s => {
        if (s.employeeId !== emp.id) return false;
        if (targetMonth && targetMonth !== 'all' && s.date) {
          return normalizeDateToISO(s.date).startsWith(targetMonth);
        }
        return true;
      });

      let presentCount = 0;
      let lateCount = 0;
      let justifiedCount = 0;
      let absentCount = 0;
      let scheduledMinutes = 0;
      let workedMinutes = 0;
      let overtimeBankMinutes = 0;
      let overtimePayroll50Minutes = 0;
      let overtimePayroll100Minutes = 0;
      let overtimePendingMinutes = 0;

      empShifts.forEach(s => {
        const classified = classifyShiftAttendance({
          shift: s,
          employee: emp,
          justifications,
        });

        if (classified.category === 'present') presentCount++;
        else if (classified.category === 'late') lateCount++;
        else if (classified.category === 'justified') justifiedCount++;
        else if (classified.category === 'absent') absentCount++;

        if (classified.category !== 'pending') {
          scheduledMinutes += classified.scheduledMinutes;
          if (classified.effectiveWorkedMinutes > 0) {
            workedMinutes += classified.effectiveWorkedMinutes;
          } else if (classified.category === 'justified') {
            workedMinutes += classified.scheduledMinutes;
          }
        }
        if (classified.overtimeStatus === 'homologated') {
          if (classified.overtimeDestination === 'pagamento_100') {
            overtimePayroll100Minutes += classified.overtimeHomologatedMinutes;
          } else if (classified.overtimeDestination === 'pagamento_50') {
            overtimePayroll50Minutes += classified.overtimeHomologatedMinutes;
          } else {
            overtimeBankMinutes += classified.overtimeHomologatedMinutes;
          }
        } else if (classified.overtimeStatus === 'pending') {
          overtimePendingMinutes += classified.overtimePendingMinutes;
        }
      });

      const effectivePresent = presentCount + lateCount + justifiedCount;
      const evaluatedTotal = effectivePresent + absentCount;
      const assiduidadePct = evaluatedTotal > 0 ? Math.round((effectivePresent / evaluatedTotal) * 1000) / 10 : 100;
      const absenteismoPct = evaluatedTotal > 0 ? Math.round((absentCount / evaluatedTotal) * 1000) / 10 : 0;

      const scheduledDecimal = (scheduledMinutes / 60).toFixed(2).replace('.', ',');
      const workedDecimal = (workedMinutes / 60).toFixed(2).replace('.', ',');
      const balanceDecimal = ((workedMinutes - scheduledMinutes) / 60).toFixed(2).replace('.', ',');

      return [
        escapeCsv(emp.department || 'Geral'),
        escapeCsv(resolveEmployeeGroupLabels(emp, employees, groupMetaByManagerId, subTeams)),
        escapeCsv(emp.name),
        escapeCsv(emp.registrationId || getEmployeeMatricula(emp.id, emp.name)),
        escapeCsv(emp.role || 'Colaborador'),
        escapeCsv(emp.contractType || 'CLT'),
        empShifts.length,
        presentCount,
        lateCount,
        justifiedCount,
        absentCount,
        escapeCsv(`${assiduidadePct.toFixed(1).replace('.', ',')}%`),
        escapeCsv(`${absenteismoPct.toFixed(1).replace('.', ',')}%`),
        escapeCsv(formatMinToHHMM(scheduledMinutes)),
        escapeCsv(scheduledDecimal),
        escapeCsv(formatMinToHHMM(workedMinutes)),
        escapeCsv(workedDecimal),
        escapeCsv(balanceDecimal),
        escapeCsv(formatMinToHHMM(overtimeBankMinutes)),
        escapeCsv(formatMinToHHMM(overtimePayroll50Minutes)),
        escapeCsv(formatMinToHHMM(overtimePayroll100Minutes)),
        escapeCsv(formatMinToHHMM(overtimePendingMinutes)),
        escapeCsv(absentCount === 0 ? 'Regular — Pronto p/ Folha' : `Desconto / Revisão: ${absentCount} falta(s)`)
      ].join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...empRows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const selectedEmp = targetEmployeeId && targetEmployeeId !== 'all'
      ? employees.find(e => e.id === targetEmployeeId)
      : undefined;
    const empSlug = buildEmployeeFilenameSlug(selectedEmp?.name);
    link.download = `relatorio-consolidado-colaboradores-${suffix}${empSlug ? `-${empSlug}` : ''}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);

    showPolishedToast({
      id: 'csv-consolidated-emp-dept-export',
      title: 'Relatório Consolidado Exportado!',
      description: selectedEmp
        ? `Planilha individual de "${selectedEmp.name}" baixada com sucesso.`
        : targetDept && targetDept !== 'all'
        ? `Planilha com todos os funcionários do setor "${targetDept}" (presença, assiduidade, absenteísmo e horas) baixada com sucesso.`
        : 'Planilha consolidada de todos os funcionários por setor baixada com sucesso.',
      rimVariant: 'success',
      duration: 4000,
    });
  };

  // Tab 4 (Tarefas) State - Orbit Visual Identity
  const allAssignablePeople = useMemo(() => {
    return [...employees];
  }, [employees]);

  const [reminders, setReminders] = useState<ReminderItem[]>([]);

  useEffect(() => {
    if (isRh) {
      setReminders([]);
      return;
    }
    async function loadReminders() {
      const data = await getRemindersSupabase({
        companyId: activeEmployee?.companyId,
        creatorId: activeEmployee?.id,
        visibleEmployeeIds: employees.map(e => e.id)
      });
      if (data && data.length > 0) {
        setReminders(data);
      } else {
        setReminders([]);
      }
    }

    loadReminders();
  }, [employees, activeEmployee?.id, activeEmployee?.companyId, isRh]);

  const [reminderSearch, setReminderSearch] = useState('');
  const [reminderFilterType, setReminderFilterType] = useState<string>('all');
  const [reminderCollaboratorFilter, setReminderCollaboratorFilter] = useState<string>('all');
  const [isNewReminderModalOpen, setIsNewReminderModalOpen] = useState(false);
  const [editingReminderId, setEditingReminderId] = useState<string | null>(null);
  const [collaboratorSearchInModal, setCollaboratorSearchInModal] = useState('');
  const [newReminderData, setNewReminderData] = useState<{
    title: string;
    description: string;
    type: 'reuniao' | 'atividade' | 'plantao' | 'treinamento';
    tag: string;
    date: string;
    time: string;
    link: string;
    assignedEmployeeIds: string[];
  }>({
    title: '',
    description: '',
    type: 'atividade',
    tag: 'Geral',
    date: toLocalDateString(new Date()),
    time: '09:00',
    link: '',
    assignedEmployeeIds: [],
  });

  const handleOpenNewReminderModal = () => {
    setEditingReminderId(null);
    setNewReminderData({
      title: '',
      description: '',
      type: 'atividade',
      tag: 'Geral',
      date: toLocalDateString(new Date()),
      time: '09:00',
      link: '',
      assignedEmployeeIds: [],
    });
    setCollaboratorSearchInModal('');
    setIsNewReminderModalOpen(true);
  };

  const handleOpenEditReminderModal = (rem: ReminderItem) => {
    setEditingReminderId(rem.id);
    setNewReminderData({
      title: rem.title,
      description: rem.description,
      type: rem.type,
      tag: rem.tag,
      date: rem.date,
      time: rem.time,
      link: rem.link || '',
      assignedEmployeeIds: rem.assignedEmployeeIds ? [...rem.assignedEmployeeIds] : [],
    });
    setCollaboratorSearchInModal('');
    setIsNewReminderModalOpen(true);
  };

  // Tab 5 (Chat) State - Realtime Supabase
  const [activeChatMode, setActiveChatMode] = useState<'channel' | 'direct'>('channel');
  const [activeChatChannel, setActiveChatChannel] = useState<string>('');

  // Identifica a chave da empresa para isolamento multi-tenant
  const companyKey = useMemo(() => {
    return (activeEmployee?.companyId || 'demo').replace(/[^a-zA-Z0-9_-]/g, '_');
  }, [activeEmployee?.companyId]);

  // Contatos para conversa direta: exclui o próprio usuário logado
  const directEmployees = useMemo(() => {
    return employees.filter(e => e.id !== activeEmployee?.id);
  }, [employees, activeEmployee?.id]);

  const [selectedDirectEmployeeId, setSelectedDirectEmployeeId] = useState<string>('');

  useEffect(() => {
    if (directEmployees.length > 0 && (!selectedDirectEmployeeId || !directEmployees.some(e => e.id === selectedDirectEmployeeId))) {
      setSelectedDirectEmployeeId(directEmployees[0].id);
    }
  }, [directEmployees, selectedDirectEmployeeId]);

  const selectedDirectEmployee = useMemo(() => {
    return directEmployees.find(e => e.id === selectedDirectEmployeeId) || null;
  }, [directEmployees, selectedDirectEmployeeId]);

  const [newChatInput, setNewChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [teamChannels, setTeamChannels] = useState<ChatChannelItem[]>(() => {
    try {
      const deletedIds = new Set<string>(JSON.parse(localStorage.getItem(`pontuall_deleted_channels_${companyKey}`) || '[]'));
      const saved = localStorage.getItem(`pontuall_team_channels_${companyKey}`);
      if (saved) {
        const parsed: ChatChannelItem[] = JSON.parse(saved);
        return parsed
          .filter(c => !deletedIds.has(c.id) && c.id !== 'geral' && c.id !== 'escalas' && c.id !== 'gestao')
          .map(c => ({
            ...c,
            badge: ['Online', 'Ativo', 'RH'].includes(c.badge) ? '' : c.badge
          }));
      }
      return DEFAULT_TEAM_CHANNELS.filter(c => !deletedIds.has(c.id));
    } catch {}
    return DEFAULT_TEAM_CHANNELS;
  });

  // Atualiza canais caso a empresa mude
  useEffect(() => {
    try {
      const deletedIds = new Set<string>(JSON.parse(localStorage.getItem(`pontuall_deleted_channels_${companyKey}`) || '[]'));
      const saved = localStorage.getItem(`pontuall_team_channels_${companyKey}`);
      if (saved) {
        const parsed: ChatChannelItem[] = JSON.parse(saved);
        setTeamChannels(
          parsed
            .filter(c => !deletedIds.has(c.id) && c.id !== 'geral' && c.id !== 'escalas' && c.id !== 'gestao')
            .map(c => ({
              ...c,
              badge: ['Online', 'Ativo', 'RH'].includes(c.badge) ? '' : c.badge
            }))
        );
      } else {
        setTeamChannels(DEFAULT_TEAM_CHANNELS);
      }
    } catch {
      setTeamChannels(DEFAULT_TEAM_CHANNELS);
    }
  }, [companyKey]);

  // Novo Grupo Modal
  const [isNewGroupModalOpen, setIsNewGroupModalOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupBadge, setNewGroupBadge] = useState('Equipe');
  const [newGroupAvatar, setNewGroupAvatar] = useState<string>('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const managerGroupAvatarInputRef = React.useRef<HTMLInputElement | null>(null);

  const managerActiveGroupAvatarInputRef = React.useRef<HTMLInputElement | null>(null);
  const [channelToEditAvatar, setChannelToEditAvatar] = useState<ChatChannelItem | null>(null);
  const [isManagerEmojiPickerOpen, setIsManagerEmojiPickerOpen] = useState(false);
  const [replyingToManagerMsg, setReplyingToManagerMsg] = useState<ChatReplyInfo | null>(null);
  const [editingManagerMsgId, setEditingManagerMsgId] = useState<string | null>(null);
  const [editingManagerMsgText, setEditingManagerMsgText] = useState<string>('');

  const handleSaveManagerEditMessage = async (msgId: string) => {
    const trimmed = editingManagerMsgText.trim();
    if (!trimmed) return;
    setChatMessages(prev => prev.map(m => m.id === msgId ? { ...m, text: trimmed } : m));
    setEditingManagerMsgId(null);
    setEditingManagerMsgText('');
    await updateChatMessageInSupabase(msgId, trimmed);
  };

  const handleDeleteManagerOwnMessage = async (msgId: string) => {
    setChatMessages(prev => prev.filter(m => m.id !== msgId));
    await deleteChatMessageFromSupabase(msgId);
  };

  const handleManagerGroupAvatarSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 260, 260, 0.78);
      setNewGroupAvatar(compressed.url);
    } catch (err) {
      console.error('Erro ao processar imagem do grupo:', err);
    } finally {
      if (managerGroupAvatarInputRef.current) managerGroupAvatarInputRef.current.value = '';
    }
  };

  const handleUpdateExistingChannelAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetChan = channelToEditAvatar || activeChannelInfo;
    if (!file || !targetChan) return;
    try {
      const compressed = await compressImageFile(file, 260, 260, 0.78);
      const avatarUrl = compressed.url;
      const updatedChan: ChatChannelItem = { ...targetChan, avatar: avatarUrl };

      setTeamChannels(prev => {
        const next = prev.map(c => c.id === targetChan.id ? updatedChan : c);
        try { localStorage.setItem(`pontuall_team_channels_${companyKey}`, JSON.stringify(next)); } catch {}
        return next;
      });

      await saveChannelMetaToSupabase({
        companyId: activeEmployee?.companyId,
        channel: updatedChan,
        sender: {
          id: activeEmployee?.id || 'gestor',
          name: activeEmployee?.name || 'Gestor',
          role: activeEmployee?.role || 'Gestor',
          avatar: activeEmployee?.avatar || '',
        },
        isNew: false,
      });
    } catch (err) {
      console.error('Erro ao atualizar imagem do canal:', err);
    } finally {
      setChannelToEditAvatar(null);
      if (managerActiveGroupAvatarInputRef.current) managerActiveGroupAvatarInputRef.current.value = '';
    }
  };

  // Confirmação de Exclusão de Grupo
  const [groupToDelete, setGroupToDelete] = useState<ChatChannelItem | null>(null);
  const [isDeletingGroup, setIsDeletingGroup] = useState(false);

  // Anexos de imagem no chat do gestor
  const [pendingManagerAttachment, setPendingManagerAttachment] = useState<ChatAttachment | null>(null);
  const [isAttachingManager, setIsAttachingManager] = useState(false);
  const [managerPreviewModalImage, setManagerPreviewModalImage] = useState<{ url: string; name: string } | null>(null);
  const managerFileInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleManagerFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsAttachingManager(true);
    try {
      const compressed = await compressImageFile(file);
      setPendingManagerAttachment(compressed);
    } catch (err) {
      console.error('Erro ao processar anexo:', err);
    } finally {
      setIsAttachingManager(false);
      if (managerFileInputRef.current) managerFileInputRef.current.value = '';
    }
  };

  const chatMessagesContainerRef = React.useRef<HTMLDivElement | null>(null);
  const chatMessagesEndRef = React.useRef<HTMLDivElement | null>(null);
  const prevChatChannelRef = React.useRef<string>('');
  const prevChatMsgCountRef = React.useRef<number>(0);

  // Filtra apenas os canais aos quais o usuário logado pertence (mesmo para RH ou outro Gestor, grupos privados só aparecem para os integrantes selecionados na criação)
  const visibleTeamChannels = useMemo(() => {
    // Fail-Closed: grupos sem lista explícita de membros não aparecem (exceto canal público da empresa)
    return teamChannels.filter((c) => canUserAccessGroupChannel(c, activeEmployee?.id));
  }, [teamChannels, activeEmployee?.id]);

  // Mantém o canal ativo sincronizado com os grupos visíveis
  useEffect(() => {
    if (visibleTeamChannels.length > 0 && !visibleTeamChannels.some(c => c.id === activeChatChannel)) {
      setActiveChatChannel(visibleTeamChannels[0].id);
    } else if (visibleTeamChannels.length === 0 && activeChatChannel !== '') {
      setActiveChatChannel('');
    }
  }, [visibleTeamChannels, activeChatChannel]);

  const activeChannelInfo = useMemo(() => {
    return visibleTeamChannels.find(c => c.id === activeChatChannel) || visibleTeamChannels[0] || null;
  }, [visibleTeamChannels, activeChatChannel]);

  // Canal ativo no banco (isolado por empresa e contato)
  const currentChatChannel = useMemo(() => {
    if (activeChatMode === 'direct') {
      if (!selectedDirectEmployee?.id) return `cmp_${companyKey}__direct_none`;
      return getScopedDirectChannel(activeEmployee?.companyId, activeEmployee?.id, selectedDirectEmployee.id);
    }
    if (!activeChannelInfo?.id) return `cmp_${companyKey}__group_none`;
    return getScopedChatChannel(activeEmployee?.companyId, activeChannelInfo.id);
  }, [activeChatMode, selectedDirectEmployee?.id, activeChannelInfo?.id, activeEmployee?.companyId, activeEmployee?.id, companyKey]);

  // Carrega e sincroniza canais do Supabase (incluindo fotos de grupos e exclusões feitas por outros gestores/contas)
  useEffect(() => {
    if (activeTab !== 'chat') return;
    const fetchChannels = async () => {
      const deletedIds = new Set<string>();
      const deletedNames = new Set<string>();
      const companyPrefix = `cmp_${companyKey}__`;
      const companyChannelsLike = `${companyPrefix}%`;
      const systemMetaScoped = getScopedChatChannel(activeEmployee?.companyId, 'system_meta');
      try {
        const savedDel = localStorage.getItem(`pontuall_deleted_channels_${companyKey}`);
        if (savedDel) {
          JSON.parse(savedDel).forEach((id: string) => deletedIds.add(id));
        }
      } catch {}

      // 0. Busca avisos de exclusão de grupos desta empresa no Supabase para sincronizar entre contas
      try {
        const { data: delMsgs } = await supabase
          .from('messages')
          .select('channel, recipient_id, text')
          .like('channel', companyChannelsLike)
          .or('recipient_id.like.group_deleted:%,text.like.🗑️ O grupo #%');

        if (delMsgs && delMsgs.length > 0) {
          delMsgs.forEach((m: any) => {
            if (m.recipient_id && m.recipient_id.startsWith('group_deleted:')) {
              const rawDelId = getDisplayChatChannel(m.recipient_id.replace('group_deleted:', ''));
              deletedIds.add(rawDelId);
            }
            if (m.text && m.text.includes('🗑️ O grupo #')) {
              const match = m.text.match(/#([^\s]+)\s+foi excluído/);
              if (match && match[1]) {
                deletedNames.add(match[1].trim().toLowerCase());
              }
            }
          });
          try {
            localStorage.setItem(`pontuall_deleted_channels_${companyKey}`, JSON.stringify(Array.from(deletedIds)));
          } catch {}
        }
      } catch {}

      let dbChannelIds: Set<string> | null = null;
      const loadedFromDb = new Map<string, ChatChannelItem>();
      try {
        const { data, error } = await supabase
          .from('chat_channels')
          .select('*')
          .like('id', companyChannelsLike);
        if (!error && data) {
          dbChannelIds = new Set(data.map((d: any) => getDisplayChatChannel(d.id)));
          data.forEach((d: any) => {
            if (typeof d.id === 'string' && d.id.startsWith('cmp_') && !d.id.startsWith(companyPrefix)) return;
            const cleanId = getDisplayChatChannel(d.id);
            const cleanName = (d.name || '').trim().toLowerCase();
            if (cleanId === 'geral' || cleanId === 'escalas' || cleanId === 'gestao') return;
            if (deletedIds.has(d.id) || deletedIds.has(cleanId) || deletedNames.has(cleanName)) return;
            loadedFromDb.set(cleanId, {
              id: cleanId,
              name: d.name,
              desc: d.description || '',
              badge: d.badge || 'Equipe',
              unread: 0,
              members: normalizeChannelMembers(d.members),
              avatar: d.avatar || undefined,
            });
          });
        }
      } catch {}

      // Descobre metadados e imagens de grupos desta empresa gravados na tabela messages
      const foundMetaMap = new Map<string, ChatChannelItem>();
      try {
        const groupPrefix = `${companyPrefix}grupo_%`;
        const { data: groupMsgs } = await supabase
          .from('messages')
          .select('channel, recipient_id, attachment, text')
          .or(`channel.eq.${quotePostgrestValue(systemMetaScoped)},and(channel.like.${quotePostgrestValue(groupPrefix)},recipient_id.like.group_meta%)`)
          .order('created_at', { ascending: true });

        if (groupMsgs && groupMsgs.length > 0) {
          for (const msg of groupMsgs) {
            const extracted = extractGroupMetaFromMessage(msg);
            if (extracted && extracted.id) {
              const rawId = extracted.id;
              const cleanName = (extracted.name || rawId).trim().toLowerCase();
              if (deletedIds.has(rawId) || deletedNames.has(cleanName)) continue;
              const prevMeta = foundMetaMap.get(rawId);
              foundMetaMap.set(rawId, {
                id: rawId,
                name: extracted.name || prevMeta?.name || rawId.replace('grupo_', ''),
                desc: extracted.desc || prevMeta?.desc || 'Grupo de comunicação da equipe',
                badge: extracted.badge || prevMeta?.badge || 'Equipe',
                unread: 0,
                members: extracted.members || prevMeta?.members,
                avatar: extracted.avatar || prevMeta?.avatar,
              });
            }
          }
        }
      } catch {}

      setTeamChannels((prev) => {
        const map = new Map<string, ChatChannelItem>();
        DEFAULT_TEAM_CHANNELS.forEach(def => {
          const existing = prev.find(p => p.id === def.id);
          const meta = foundMetaMap.get(def.id) || loadedFromDb.get(def.id);
          map.set(def.id, {
            ...def,
            avatar: meta?.avatar || existing?.avatar,
          });
        });

        loadedFromDb.forEach((val, key) => {
          const meta = foundMetaMap.get(key);
          const existing = prev.find(p => p.id === key);
          map.set(key, {
            ...val,
            members: meta?.members || val.members || existing?.members,
            avatar: meta?.avatar || val.avatar || existing?.avatar,
          });
        });

        foundMetaMap.forEach((val, key) => {
          if (key === 'geral' || key === 'escalas' || key === 'gestao') return;
          if (dbChannelIds && !dbChannelIds.has(key)) return;
          const existing = map.get(key) || prev.find(p => p.id === key);
          map.set(key, {
            ...val,
            ...existing,
            name: val.name || existing?.name || key,
            desc: val.desc || existing?.desc || '',
            members: val.members || existing?.members,
            avatar: val.avatar || existing?.avatar,
          });
        });

        const merged = Array.from(map.values()).filter(
          c => !deletedIds.has(c.id) && !deletedNames.has((c.name || '').toLowerCase())
        );
        try { localStorage.setItem(`pontuall_team_channels_${companyKey}`, JSON.stringify(merged)); } catch {}
        return merged;
      });
    };
    fetchChannels();
    const syncInterval = setInterval(fetchChannels, 5000);
    return () => clearInterval(syncInterval);
  }, [activeTab, companyKey, activeEmployee?.companyId]);

  // Carrega mensagens e assina WebSocket em tempo real para o chat do gestor
  useEffect(() => {
    if (activeTab !== 'chat') return;

    const fetchMessages = async () => {
      if (
        (activeChatMode === 'direct' && !selectedDirectEmployee?.id) ||
        (activeChatMode === 'channel' && !activeChannelInfo?.id)
      ) {
        setChatMessages([]);
        setChatLoading(false);
        return;
      }

      let query = supabase.from('messages').select('*');
      if (activeChatMode === 'direct' && activeEmployee?.id && selectedDirectEmployee?.id) {
        const pair = [activeEmployee.id, selectedDirectEmployee.id].sort().join('_');
        const scopedDirect = getScopedDirectChannel(activeEmployee?.companyId, activeEmployee.id, selectedDirectEmployee.id);
        const legacyDirect = `direct_${pair}`;
        const qScopedDirect = quotePostgrestValue(scopedDirect);
        const qLegacyDirect = quotePostgrestValue(legacyDirect);
        const qSelf = quotePostgrestValue(activeEmployee.id);
        const qOther = quotePostgrestValue(selectedDirectEmployee.id);
        query = query.or(`channel.eq.${qScopedDirect},channel.eq.${qLegacyDirect},and(sender_id.eq.${qSelf},recipient_id.eq.${qOther}),and(sender_id.eq.${qOther},recipient_id.eq.${qSelf})`);
      } else {
        query = query.eq('channel', currentChatChannel);
      }

      const { data, error } = await query.order('created_at', { ascending: true });

      if (!error && data) {
        // Filtra mensagens técnicas de controle de grupo para não poluir nem disparar scroll
        const cleanData = (data as ChatMessage[]).filter((d) => !isSystemControlMessage(d));
        setChatMessages(prev => {
          const pendingTemp = prev.filter(
            p => p.id.startsWith('temp-') && !cleanData.some((d: any) => d.text === p.text && d.sender_id === p.sender_id)
          );
          const nextList = [...cleanData, ...pendingTemp];
          if (
            prev.length === nextList.length &&
            prev.every((item, idx) => item.id === nextList[idx]?.id && item.text === nextList[idx]?.text)
          ) {
            return prev;
          }
          return nextList;
        });
      }
      setChatLoading(false);
    };

    setChatLoading(true);
    setChatMessages([]);
    fetchMessages();

    const interval = setInterval(fetchMessages, 3000);

    const realtimeSubId = `mgrid_chat_rt_${activeEmployee?.id || 'mgr'}_${Date.now()}`;
    const realtimeChannel = supabase
      .channel(realtimeSubId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as any)?.id;
            if (oldId) {
              setChatMessages(prev => prev.filter(m => m.id !== oldId));
            }
            return;
          }

          if (payload.eventType === 'UPDATE') {
            const updatedMsg = payload.new as ChatMessage;
            setChatMessages(prev => prev.map(m => m.id === updatedMsg.id ? { ...m, text: updatedMsg.text } : m));
            return;
          }

          const newMsg = payload.new as ChatMessage;
          const expectedPrefix = `cmp_${companyKey}__`;
          if (newMsg.channel && newMsg.channel.startsWith('cmp_') && !newMsg.channel.startsWith(expectedPrefix)) {
            return;
          }

          // Se for aviso de exclusão de grupo desta empresa em tempo real
          if (newMsg.recipient_id && newMsg.recipient_id.startsWith('group_deleted:')) {
            if (!newMsg.channel || !newMsg.channel.startsWith(expectedPrefix)) return;
            const deletedId = getDisplayChatChannel(newMsg.recipient_id.replace('group_deleted:', ''));
            setTeamChannels(prev => {
              const filtered = prev.filter(c => c.id !== deletedId);
              try { localStorage.setItem(`pontuall_team_channels_${companyKey}`, JSON.stringify(filtered)); } catch {}
              return filtered;
            });
            try {
              const deletedList = JSON.parse(localStorage.getItem(`pontuall_deleted_channels_${companyKey}`) || '[]');
              if (!deletedList.includes(deletedId)) {
                deletedList.push(deletedId);
                localStorage.setItem(`pontuall_deleted_channels_${companyKey}`, JSON.stringify(deletedList));
              }
            } catch {}
            return;
          }

          // Se for metadado de criação ou atualização de foto de grupo em tempo real
          const extractedMeta = extractGroupMetaFromMessage(newMsg);
          if (extractedMeta && extractedMeta.id) {
            if (!newMsg.channel || !newMsg.channel.startsWith(expectedPrefix)) return;
            const rawChannelId = extractedMeta.id;
            const members = normalizeChannelMembers(extractedMeta.members);
            if (rawChannelId.startsWith('grupo_') && !canUserAccessGroupChannel({ id: rawChannelId, members }, activeEmployee?.id)) {
              setTeamChannels(prev => {
                if (!prev.some(p => p.id === rawChannelId)) return prev;
                const filtered = prev.filter(p => p.id !== rawChannelId);
                try { localStorage.setItem(`pontuall_team_channels_${companyKey}`, JSON.stringify(filtered)); } catch {}
                return filtered;
              });
              return;
            }
            setTeamChannels(prev => {
              if (prev.some(p => p.id === rawChannelId)) {
                const updatedExisting = prev.map(p =>
                  p.id === rawChannelId
                    ? {
                        ...p,
                        name: extractedMeta.name || p.name,
                        desc: extractedMeta.desc || p.desc,
                        avatar: extractedMeta.avatar || p.avatar,
                        members: members || p.members,
                      }
                    : p
                );
                try { localStorage.setItem(`pontuall_team_channels_${companyKey}`, JSON.stringify(updatedExisting)); } catch {}
                return updatedExisting;
              }
              const updated = [
                ...prev,
                {
                  id: rawChannelId,
                  name: extractedMeta.name || rawChannelId.replace('grupo_', ''),
                  desc: extractedMeta.desc || 'Grupo criado pela gestão',
                  badge: extractedMeta.badge || 'Equipe',
                  members,
                  avatar: extractedMeta.avatar || undefined,
                  unread: 0,
                },
              ];
              try { localStorage.setItem(`pontuall_team_channels_${companyKey}`, JSON.stringify(updated)); } catch {}
              return updated;
            });
            return;
          }

          if (isSystemControlMessage(newMsg)) return;

          const directPair = (activeChatMode === 'direct' && selectedDirectEmployee?.id && activeEmployee?.id)
            ? [activeEmployee.id, selectedDirectEmployee.id].sort().join('_')
            : null;
          const isDirectMatch = Boolean(directPair && newMsg.channel && newMsg.channel.includes(`direct_${directPair}`));
          const isDirectRecipientMatch = Boolean(
            activeChatMode === 'direct' &&
            selectedDirectEmployee?.id &&
            activeEmployee?.id &&
            ((newMsg.sender_id === selectedDirectEmployee.id && newMsg.recipient_id === activeEmployee.id) ||
             (newMsg.sender_id === activeEmployee.id && newMsg.recipient_id === selectedDirectEmployee.id))
          );

          if (newMsg.channel === currentChatChannel || isDirectMatch || isDirectRecipientMatch) {
            setChatMessages(prev => {
              const filtered = prev.filter(m => !(m.id.startsWith('temp-') && m.text === newMsg.text && m.sender_id === newMsg.sender_id));
              if (filtered.some(m => m.id === newMsg.id)) return filtered;
              return [...filtered, newMsg];
            });
          }
        }
      )
      .subscribe();

    return () => {
      clearInterval(interval);
      supabase.removeChannel(realtimeChannel);
    };
  }, [activeTab, currentChatChannel, activeChatMode, selectedDirectEmployee?.id, activeEmployee?.id, companyKey]);

  // Controle inteligente de rolagem na aba de Chat: rola apenas dentro do container do chat, nunca puxando a página inteira para baixo a cada 3s
  useEffect(() => {
    const container = chatMessagesContainerRef.current;
    const isChannelSwitch = prevChatChannelRef.current !== currentChatChannel;
    const isNewMessage = chatMessages.length > prevChatMsgCountRef.current;

    if (isChannelSwitch && chatMessages.length > 0) {
      prevChatChannelRef.current = currentChatChannel;
      prevChatMsgCountRef.current = chatMessages.length;
      if (container) {
        container.scrollTop = container.scrollHeight;
      }
      return;
    }

    if (isNewMessage) {
      const lastMsg = chatMessages[chatMessages.length - 1];
      const isFromMe = Boolean(activeEmployee?.id && lastMsg?.sender_id === activeEmployee.id);
      const isNearBottom = container
        ? container.scrollHeight - container.scrollTop - container.clientHeight < 140
        : true;

      if (isFromMe || isNearBottom || prevChatMsgCountRef.current === 0) {
        if (container) {
          container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
        }
      }
    }

    prevChatMsgCountRef.current = chatMessages.length;
  }, [chatMessages, currentChatChannel, activeEmployee?.id]);
  // Semana exibida na matriz: segunda-feira da semana atual + deslocamento de semanas
  const baseDate = useMemo(
    () => addDaysLocal(startOfWeekMonday(new Date()), currentWeekOffset * 7),
    [currentWeekOffset]
  );

  const weekDays = useMemo(() => {
    const days = [];
    const dayNames = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB', 'DOM'];
    
    for (let i = 0; i < 7; i++) {
      const d = addDaysLocal(baseDate, i);
      days.push({
        date: d,
        dateStr: toLocalDateString(d),
        dayName: dayNames[i],
        dayNumber: d.getDate(),
      });
    }
    return days;
  }, [baseDate]);

  // Rótulo do período da semana (ex: "05 de out. – 11 de out. de 2026")
  const weekRangeLabel = useMemo(() => {
    const start = weekDays[0].date;
    const end = weekDays[6].date;
    const fmt = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
    return `${fmt(start)} – ${fmt(end)} de ${end.getFullYear()}`;
  }, [weekDays]);

  // Departamentos únicos
  const departments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach(e => {
      if (e.department) set.add(e.department);
    });
    return Array.from(set);
  }, [employees]);

  // Filtrar colaboradores por busca e departamento
  const filteredEmployees = useMemo(() => {
    return employees.filter(emp => {
      if (selectedDepartment !== 'all' && emp.department !== selectedDepartment) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (emp.name || '').toLowerCase().includes(q) || (emp.role || '').toLowerCase().includes(q);
      }
      return true;
    });
  }, [employees, selectedDepartment, searchQuery]);

  // Mapeamento de turnos por colaborador e data
  const shiftsMap = useMemo(() => {
    const map: Record<string, Record<string, Shift[]>> = {};
    shifts.forEach(s => {
      if (!map[s.employeeId]) map[s.employeeId] = {};
      if (!map[s.employeeId][s.date]) map[s.employeeId][s.date] = [];
      map[s.employeeId][s.date].push(s);
    });
    return map;
  }, [shifts]);

  const handlePublishDrafts = async () => {
    setIsDraftPublished(true);
    setDraftCount(0);
    try {
      const employeeIds = Array.from(new Set(shifts.map(s => s.employeeId).filter(Boolean))) as string[];
      for (const empId of employeeIds) {
        await createNotificationSupabase({
          targetEmployeeId: empId,
          title: 'Escala Oficial Publicada',
          message: 'A escala de trabalho foi publicada pelo gestor. Acesse sua grade para conferir seus turnos.',
          type: 'shift_change',
          actionRequired: false,
        });
      }
    } catch (err) {
      console.warn('Erro ao notificar publicação de escala:', err);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChatInput.trim() && !pendingManagerAttachment) return;

    const rawText = newChatInput.trim();
    const attachmentToSend = pendingManagerAttachment;
    const replyToSend = replyingToManagerMsg;

    setNewChatInput('');
    setPendingManagerAttachment(null);
    setReplyingToManagerMsg(null);
    setIsManagerEmojiPickerOpen(false);

    const recipientId = activeChatMode === 'direct' ? (selectedDirectEmployee?.id || null) : null;
    const senderId = activeEmployee?.id || 'gestor';
    const senderName = activeEmployee?.name || 'Gestor';
    const senderRole = activeEmployee?.role || (isRh ? 'Gestora Geral' : 'Gestor');
    const senderAvatar = activeEmployee?.avatar || '';

    const optimisticPayload =
      attachmentToSend || replyToSend
        ? JSON.stringify({
            ...(attachmentToSend ? attachmentToSend : {}),
            ...(replyToSend ? { replyTo: replyToSend } : {}),
          })
        : null;

    const optimisticMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      sender_id: senderId,
      sender_name: senderName,
      sender_role: senderRole,
      sender_avatar: senderAvatar,
      text: rawText,
      attachment: optimisticPayload,
      created_at: new Date().toISOString(),
      channel: currentChatChannel,
      recipient_id: recipientId,
    };
    setChatMessages(prev => [...prev, optimisticMsg]);

    try {
      const isPublicChannel = activeChatMode === 'channel' && isPublicCompanyChannel(activeChannelInfo);
      const explicitChannelMembers =
        activeChatMode === 'channel' && !isPublicChannel
          ? (normalizeChannelMembers(activeChannelInfo?.members) || []).filter(
              (id) => id !== '__PUBLIC__'
            )
          : [];
      await sendChatMessageToSupabase({
        sender_id: senderId,
        sender_name: senderName,
        sender_role: senderRole,
        sender_avatar: senderAvatar,
        text: rawText,
        attachment: attachmentToSend,
        replyTo: replyToSend,
        channel: currentChatChannel,
        recipient_id: recipientId,
        push:
          activeChatMode === 'direct'
            ? { enabled: true }
            : isPublicChannel
            ? { enabled: true, groupName: activeChannelInfo?.name || null, broadcastCompany: true }
            : explicitChannelMembers.length > 0
            ? { enabled: true, groupName: activeChannelInfo?.name || null, recipientIds: explicitChannelMembers }
            : { enabled: false },
      });
    } catch (err) {
      console.error('Erro ao enviar mensagem no gestor:', err);
    }
  };

  const handleCreateNewGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;

    setIsCreatingGroup(true);
    const channelId = `grupo_${Date.now()}`;
    // Somente quem foi explicitamente marcado + quem criou (sem fallback silencioso para "todos")
    const creatorId = activeEmployee?.id;
    const membersList = Array.from(
      new Set([...selectedMemberIds, creatorId].filter((id): id is string => Boolean(id)))
    );
    const newChan: ChatChannelItem = {
      id: channelId,
      name: newGroupName.trim().toLowerCase().replace(/\s+/g, '-'),
      desc: newGroupDesc.trim() || 'Grupo criado pela gestão',
      badge: newGroupBadge.trim() || 'Equipe',
      unread: 0,
      members: membersList,
      avatar: newGroupAvatar || undefined,
    };

    const updated = [...teamChannels, newChan];
    setTeamChannels(updated);
    try { localStorage.setItem(`pontuall_team_channels_${companyKey}`, JSON.stringify(updated)); } catch {}

    await saveChannelMetaToSupabase({
      companyId: activeEmployee?.companyId,
      channel: newChan,
      sender: {
        id: activeEmployee?.id || 'gestor',
        name: activeEmployee?.name || 'Gestor',
        role: activeEmployee?.role || 'Gestor',
        avatar: activeEmployee?.avatar || '',
      },
      isNew: true,
    });

    setIsCreatingGroup(false);
    setIsNewGroupModalOpen(false);
    setNewGroupName('');
    setNewGroupDesc('');
    setNewGroupAvatar('');
    setSelectedMemberIds([]);
    setActiveChatMode('channel');
    setActiveChatChannel(newChan.id);
  };

  const handleOpenOrCreateManagerTeamChat = async (
    manager: Employee,
    members: Employee[],
    customGroupName?: string
  ) => {
    const channelName = buildTeamChatChannelSlug(customGroupName || manager.name);
    const memberIds = Array.from(
      new Set([
        manager.id,
        ...members.map(m => m.id),
        ...(activeEmployee?.id ? [activeEmployee.id] : []),
      ])
    );

    const existing = teamChannels.find(c => c.name === channelName);
    const senderInfo = {
      id: activeEmployee?.id || 'gestor',
      name: activeEmployee?.name || 'Gestor',
      role: activeEmployee?.role || 'Gestor',
      avatar: activeEmployee?.avatar || '',
    };

    if (existing) {
      const mergedMembers = Array.from(new Set([...(existing.members || []), ...memberIds]));
      const updatedChan: ChatChannelItem = {
        ...existing,
        members: mergedMembers,
      };
      const updatedList = teamChannels.map(c => (c.id === existing.id ? updatedChan : c));
      setTeamChannels(updatedList);
      try { localStorage.setItem(`pontuall_team_channels_${companyKey}`, JSON.stringify(updatedList)); } catch {}

      await saveChannelMetaToSupabase({
        companyId: activeEmployee?.companyId,
        channel: updatedChan,
        sender: senderInfo,
        isNew: false,
      });

      setActiveChatMode('channel');
      setActiveChatChannel(existing.id);
      onNavigateToChat?.();
      return;
    }

    const newChan: ChatChannelItem = {
      id: `grupo_${Date.now()}`,
      name: channelName,
      desc: customGroupName
        ? `${customGroupName} • Líder: ${manager.name}${manager.department ? ` • ${manager.department}` : ''}`
        : `Equipe de ${manager.name}${manager.department ? ` • ${manager.department}` : ''}`,
      badge: customGroupName || manager.department || 'Equipe',
      unread: 0,
      members: memberIds,
      avatar: manager.avatar || undefined,
    };

    const updatedList = [...teamChannels, newChan];
    setTeamChannels(updatedList);
    try { localStorage.setItem(`pontuall_team_channels_${companyKey}`, JSON.stringify(updatedList)); } catch {}

    await saveChannelMetaToSupabase({
      companyId: activeEmployee?.companyId,
      channel: newChan,
      sender: senderInfo,
      isNew: true,
    });

    setActiveChatMode('channel');
    setActiveChatChannel(newChan.id);
    onNavigateToChat?.();
  };

  const handlePromptDeleteGroup = (chan: ChatChannelItem) => {
    setGroupToDelete(chan);
  };

  const handleConfirmDeleteGroup = async () => {
    if (!groupToDelete) return;
    setIsDeletingGroup(true);
    const groupId = groupToDelete.id;
    const groupName = groupToDelete.name;
    const scopedGroupId = getScopedChatChannel(activeEmployee?.companyId, groupId);
    const systemMetaScoped = getScopedChatChannel(activeEmployee?.companyId, 'system_meta');

    try {
      await supabase.from('messages').delete().eq('channel', scopedGroupId);
      await supabase
        .from('messages')
        .delete()
        .eq('channel', systemMetaScoped)
        .eq('recipient_id', `group_meta_id:${groupId}`);
    } catch {}

    try {
      await supabase.from('chat_channels').delete().eq('id', scopedGroupId);
    } catch {}

    try {
      await supabase.from('messages').insert([
        {
          channel: getScopedChatChannel(activeEmployee?.companyId, 'geral'),
          text: `🗑️ O grupo #${groupName} foi excluído por ${activeEmployee?.name || 'Gestão'}.`,
          recipient_id: `group_deleted:${groupId}`,
          sender_id: activeEmployee?.id || 'gestor',
          sender_name: activeEmployee?.name || 'Gestor',
          sender_role: activeEmployee?.role || 'Gestor',
          sender_avatar: activeEmployee?.avatar || '',
        }
      ]);
    } catch {}

    try {
      const deletedList: string[] = JSON.parse(localStorage.getItem(`pontuall_deleted_channels_${companyKey}`) || '[]');
      if (!deletedList.includes(groupId)) {
        deletedList.push(groupId);
        localStorage.setItem(`pontuall_deleted_channels_${companyKey}`, JSON.stringify(deletedList));
      }
    } catch {}

    const remaining = teamChannels.filter(c => c.id !== groupId);
    setTeamChannels(remaining);
    try {
      localStorage.setItem(`pontuall_team_channels_${companyKey}`, JSON.stringify(remaining));
    } catch {}

    if (activeChatChannel === groupId) {
      const visibleRemaining = remaining.filter(c => canUserAccessGroupChannel(c, activeEmployee?.id));
      if (visibleRemaining.length > 0) {
        setActiveChatChannel(visibleRemaining[0].id);
      } else {
        setActiveChatMode('direct');
      }
    }

    setIsDeletingGroup(false);
    setGroupToDelete(null);
  };

  const isOrbitStyledTab = activeTab === 'tarefas' || activeTab === 'aprovacoes' || activeTab === 'relatorios' || activeTab === 'chat' || activeTab === 'colaboradores';

  return (
    <div className={`w-full font-sans space-y-4 select-none manager-scope ${theme} ${
      isOrbitStyledTab
        ? 'bg-transparent text-slate-100 p-0 border-0 shadow-none'
        : 'bg-[#f8fafc] text-slate-900 rounded-3xl p-3 sm:p-5 shadow-2xl border border-slate-200'
    }`}>
      
      {/* 1. STICKY TOP HEADER CARD (Painel de Gestão de Escalas GESTOR + Abas Superiores) - Oculto quando abas Orbit pois já possuem headers nativos Orbit */}
      {!isOrbitStyledTab && (
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          
          {/* Título & Badge GESTOR */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-600 text-white flex items-center justify-center shadow-md">
              <Sparkles className="w-5 h-5 fill-current" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight">
                  Painel de Gestão de Escalas
                </h1>
                <span className="bg-purple-100 text-purple-800 text-[10px] px-2 py-0.5 rounded-full font-mono font-black uppercase tracking-wider">
                  GESTOR
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Organize turnos, aprove folgas e publique escalas corporativas
              </p>
            </div>
          </div>

          {/* ABAS SUPERIORES DO GESTOR (Exatamente como nas imagens enviadas) */}
          <div className="hidden" aria-hidden="true">
            {/* Tab 1: Grade de Escalas */}
            <button
              onClick={() => onNavigateToOrbit ? onNavigateToOrbit() : setActiveTab('escala')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 ${
                (activeTab as string) === 'escala'
                  ? 'bg-white text-purple-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>📅 Grade de Escalas</span>
            </button>

            {/* Tab 2: Aprovações & Faltas */}
            <button
              onClick={() => setActiveTab('aprovacoes')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 relative ${
                (activeTab as string) === 'aprovacoes'
                  ? 'bg-white text-purple-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Aprovações & Faltas</span>
              <span className="w-4 h-4 bg-purple-600 text-white rounded-full text-[9px] font-mono flex items-center justify-center font-bold">
                {pendingRequestsCount || 4}
              </span>
            </button>

            {/* Tab 3: Relatório de Presenças */}
            <button
              onClick={() => setActiveTab('relatorios')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                (activeTab as string) === 'relatorios'
                  ? 'bg-white text-purple-900 shadow-xs border border-slate-200 font-black'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 text-purple-600" />
              <span className="hidden sm:inline">Banco de Horas &amp; HE</span>
            </button>

            {/* Tab 4: Lembretes & Tarefas */}
            {!isRh && (
              <button
                onClick={() => setActiveTab('tarefas')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                  (activeTab as string) === 'tarefas'
                    ? 'bg-white text-purple-900 shadow-xs border border-slate-200 font-black'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5 text-purple-600" />
                <span className="hidden md:inline">Lembretes & Tarefas</span>
              </button>
            )}

            {/* Tab 5: Chat Equipe */}
            <button
              onClick={() => setActiveTab('chat')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                (activeTab as string) === 'chat'
                  ? 'bg-white text-purple-900 shadow-xs border border-slate-200 font-black'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 text-purple-600" />
              <span className="hidden md:inline">Chat Equipe</span>
              {unreadChatCount !== undefined && unreadChatCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 bg-[#96183C] text-white rounded-full text-[10px] font-extrabold flex items-center justify-center shadow-xs">
                  {unreadChatCount}
                </span>
              )}
            </button>
          </div>

          {/* User Profile & Publicar Button */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={handlePublishDrafts}
              className="px-4 py-1.5 bg-purple-700 hover:bg-purple-800 text-white text-xs font-black rounded-xl shadow-md transition-all flex items-center gap-1 font-mono"
            >
              <Zap className="w-3.5 h-3.5 text-amber-300 fill-current" />
              <span>Publicar ({draftCount} rascunhos)</span>
            </button>

            <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
              <img
                src={activeEmployee?.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(activeEmployee?.name || 'Gestor')}&background=96183c&color=fff&size=150`}
                alt={activeEmployee?.name || 'Gestor'}
                className="w-8 h-8 rounded-full object-cover ring-2 ring-purple-600"
              />
              <div className="hidden lg:block text-left text-[11px] leading-tight">
                <span className="block font-black text-slate-900">{activeEmployee?.name || 'Gestão'}</span>
                <span className="text-slate-500 text-[9px] font-mono">{activeEmployee?.role || (isRh ? 'Gestora Master' : 'Gestor')}</span>
              </div>
            </div>
          </div>

        </div>
      </div>
      )}

      {/* ─── TAB 1: GRADE DE ESCALAS (FOTO 1) ─── */}
      {activeTab === 'escala' && (
        <div className="space-y-4">
          {/* BARRA DE CONTROLE & FILTROS */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
            <div className="flex items-center gap-2">
              <div className="flex items-center bg-slate-100 rounded-xl p-1 border border-slate-200 text-xs font-extrabold">
                <button
                  onClick={() => setCurrentWeekOffset(prev => prev - 1)}
                  className="p-1 rounded-lg hover:bg-white hover:text-purple-700 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-3 text-slate-900 font-mono">
                  {currentWeekOffset === 0 ? 'Esta Semana' : currentWeekOffset > 0 ? `+${currentWeekOffset} sem.` : `${currentWeekOffset} sem.`}
                </span>
                <button
                  onClick={() => setCurrentWeekOffset(prev => prev + 1)}
                  className="p-1 rounded-lg hover:bg-white hover:text-purple-700 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <span className="text-xs font-mono font-bold text-slate-600 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                {weekRangeLabel}
              </span>
            </div>

            <div className="flex items-center gap-2.5 flex-1 max-w-xl">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar colaborador..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-900 outline-none focus:border-purple-500 font-medium"
                />
              </div>

              <select
                value={selectedDepartment}
                onChange={(e) => setSelectedDepartment(e.target.value)}
                className={`py-1.5 px-3 border text-xs font-bold rounded-xl outline-none cursor-pointer ${
                  isDark ? 'bg-[#181A24] border-white/10 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
                style={{ colorScheme: isDark ? 'dark' : 'light' }}
              >
                <option value="all" className={isDark ? "bg-[#181A24] text-white" : "bg-white text-slate-800"}>Todos os Setores</option>
                {departments.map(d => (
                  <option key={d} value={d} className={isDark ? "bg-[#181A24] text-white" : "bg-white text-slate-800"}>{d}</option>
                ))}
              </select>

              {!isRh && (
                <>
                  <button 
                    onClick={() => setIsDeleteModalOpen(true)}
                    className="px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Excluir escalas em lote por período ou filtro"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                    <span className="hidden sm:inline">Excluir Escalas</span>
                  </button>

                  <button 
                    onClick={() => onNavigateToOrbit ? onNavigateToOrbit() : null}
                    className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Abrir Templates de Escala no Calendário Orbit"
                  >
                    <Layers className="w-3.5 h-3.5 text-purple-600" />
                    <span className="hidden sm:inline">Templates</span>
                  </button>

                  <button
                    onClick={handlePublishDrafts}
                    className="px-4 py-1.5 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-black flex items-center gap-1 transition-all shadow-xs"
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-300 fill-current" />
                    <span>Publicar Escala ({draftCount})</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* MODO RASCUNHO ALERT BANNER */}
          {!isRh && !isDraftPublished && draftCount > 0 && (
            <div className="bg-amber-500 text-slate-950 p-3 sm:px-5 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-sm border border-amber-600/30">
              <div className="flex items-center gap-2 text-xs font-bold">
                <span className="w-5 h-5 rounded-full bg-slate-950/20 text-slate-950 flex items-center justify-center text-xs font-black">!</span>
                <span>
                  <strong>Modo RASCUNHO Ativo:</strong> Há {draftCount} turno(s) modificados ou criados que ainda não estão visíveis para os colaboradores.
                </span>
              </div>
              <button
                onClick={handlePublishDrafts}
                className="px-4 py-1 bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs rounded-xl shadow-xs transition-transform active:scale-95"
              >
                Publicar Agora
              </button>
            </div>
          )}

          {/* LEGENDA DA ESCALA & DICA */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs bg-white px-4 py-2 rounded-xl border border-slate-200 text-slate-600">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="font-extrabold text-slate-900 uppercase font-mono text-[10px] tracking-wider">LEGENDA:</span>
              <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700"><CheckCircle2 className="w-3.5 h-3.5" /> Presença</span>
              <span className="flex items-center gap-1.5 text-xs font-semibold text-rose-600"><XCircle className="w-3.5 h-3.5" /> Falta</span>
              <span className="flex items-center gap-1.5 text-xs font-semibold text-purple-700"><AlertCircle className="w-3.5 h-3.5" /> Justificado</span>
              <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600"><Video className="w-3.5 h-3.5" /> Reunião c/ Link</span>
            </div>
            <div className="text-slate-400 text-[11px] font-medium hidden lg:block">
              💡 Dica: Arraste e solte os turnos entre dias ou pessoas para mover
            </div>
          </div>

          {/* TABELA MATRIZ DE COLABORADORES - estilo da imagem de referência */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs min-w-[900px]">
              <thead>
                <tr className="bg-white border-b-2 border-slate-100 text-slate-500 font-sans text-[11px] font-bold uppercase tracking-wide">
                  <th className="px-4 py-3 w-[200px] border-r border-slate-100">
                    <div className="flex items-center justify-between">
                      <span>COLABORADORES ({filteredEmployees.length})</span>
                      <span className="text-[10px] text-slate-400 font-normal normal-case">Carga / Sem.</span>
                    </div>
                  </th>
                  {weekDays.map((day) => (
                    <th key={day.dateStr} className="px-2 py-3 text-center border-r border-slate-100 min-w-[135px]">
                      <div className="text-slate-400 font-bold text-[10px] uppercase">{day.dayName}</div>
                      <div className="text-xl font-black text-slate-800 leading-tight mt-0.5">{day.dayNumber}</div>
                      <div className="text-[9px] text-slate-300 font-normal mt-0.5">8 Turnos</div>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map((emp) => {
                  const empShifts = shiftsMap[emp.id] || {};
                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/60 transition-colors group">
                      {/* Coluna: Info do Colaborador */}
                      <td className="px-4 py-4 border-r border-slate-100 align-top bg-white group-hover:bg-slate-50/60">
                        <div className="flex items-start gap-3">
                          <img src={emp.avatar} alt={emp.name} className="w-10 h-10 rounded-full object-cover ring-2 ring-slate-100 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="block font-extrabold text-slate-900 text-[13px] leading-tight">{emp.name}</span>
                            <span className="block text-[11px] text-slate-400 font-medium mt-0.5">{emp.role}</span>
                            <div className="flex items-center gap-1.5 mt-2">
                              <span className="text-[9px] font-extrabold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md font-mono uppercase tracking-wider">
                                {emp.department ? emp.department.substring(0, 12) : 'GERAL'}
                              </span>
                              <span className="text-[10px] font-mono font-bold text-slate-500">
                                {emp.standardHoursPerWeek || 40}h / 44h
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 7 Colunas: Um dia da semana por coluna */}
                      {weekDays.map((day) => {
                        const dayShifts = empShifts[day.dateStr] || [];
                        return (
                          <td key={day.dateStr} className="px-2 py-3 border-r border-slate-100 align-top">
                            <div className="flex flex-col gap-2">
                              {dayShifts.map((shift) => {
                                const isDraft = shift.status === 'draft';
                                const isPresent = shift.attendanceStatus === 'present';
                                const isAbsent = shift.attendanceStatus === 'absent';
                                const isJustified = shift.attendanceStatus === 'justified';
                                const isMeeting = shift.type === 'meeting';

                                // Card border-left color
                                const borderColor = isDraft
                                  ? 'border-l-amber-400'
                                  : isPresent
                                  ? 'border-l-emerald-400'
                                  : isAbsent
                                  ? 'border-l-rose-400'
                                  : isMeeting
                                  ? 'border-l-sky-400'
                                  : 'border-l-violet-400';

                                return (
                                  <div
                                    key={shift.id}
                                    onClick={() => onOpenEditShift(shift)}
                                    className={`bg-white border border-slate-200 border-l-4 ${borderColor} rounded-xl p-2.5 cursor-pointer hover:shadow-md transition-all hover:-translate-y-0.5 group/card`}
                                  >
                                    {/* Hora + Link badge */}
                                    <div className="flex items-center justify-between mb-1">
                                      <span className="text-[10px] font-mono font-extrabold text-slate-600">
                                        {shift.startTime} – {shift.endTime}
                                      </span>
                                      {isMeeting && (
                                        <span className="flex items-center gap-0.5 text-[9px] font-extrabold text-emerald-600 bg-emerald-50 px-1.5 py-0.3 rounded-md border border-emerald-200">
                                          <Video className="w-2.5 h-2.5" /> Link
                                        </span>
                                      )}
                                    </div>

                                    {/* Título do turno */}
                                    <div className="font-extrabold text-[12px] text-slate-900 leading-tight line-clamp-2 mb-1.5">
                                      {shift.title || 'Turno Padrão'}
                                    </div>

                                    {/* Status pills */}
                                    <div className="flex items-center gap-1 flex-wrap">
                                      <span className="text-[9px] font-mono font-bold bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded-md">
                                        {(shift as any).hoursWorked || '8'}h
                                      </span>

                                      {isPresent && (
                                        <span className="text-[9px] font-mono font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
                                          <CheckCircle2 className="w-2.5 h-2.5" /> Presente
                                        </span>
                                      )}

                                      {isAbsent && (
                                        <span className="text-[9px] font-mono font-bold bg-rose-100 text-rose-700 border border-rose-300 px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
                                          <XCircle className="w-2.5 h-2.5" /> Falta
                                        </span>
                                      )}

                                      {isJustified && (
                                        <span className="text-[9px] font-mono font-bold bg-purple-100 text-purple-700 border border-purple-300 px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
                                          <AlertCircle className="w-2.5 h-2.5" /> Justificado
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}

                              {/* Botão + Adicionar */}
                              <button
                                onClick={() => onOpenCreateShift(day.dateStr, emp.id)}
                                className="w-full py-1.5 text-[10px] font-bold text-slate-300 hover:text-violet-600 hover:bg-violet-50 rounded-xl transition-colors border border-dashed border-slate-200 hover:border-violet-300 flex items-center justify-center gap-0.5"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Adicionar</span>
                              </button>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ─── TAB 2: APROVAÇÕES & FALTAS (ESTILO DA IMAGEM 1 COM TABELA DA IMAGEM 2) ─── */}
      {activeTab === 'aprovacoes' && (() => {
        // KPI calculations
        const pendingCount = approvalsData.filter(i => i.status === 'Pendente').length;
        const atestadosCount = approvalsData.filter(i =>
          Boolean(i.documentUrl && i.documentUrl.trim() !== '' && i.documentUrl !== 'null' && i.documentUrl !== 'undefined')
        ).length;
        const currentMonthPrefix = getTodayDateString().slice(0, 7);
        const faltasMesRows = approvalsData.filter(i =>
          (
            i.type === 'Falta Não Justificada' ||
            i.type === 'Falta Justificada' ||
            i.status === 'Falta Lançada' ||
            (i.status === 'Recusado / Falta' && (i.type === 'Justificativa de Ausência' || i.type === 'Atestado Médico'))
          ) &&
          normalizeDateToISO(i.date || '').startsWith(currentMonthPrefix)
        );
        const faltasJustificadasMes = faltasMesRows.filter(i => i.type === 'Falta Justificada' || i.status === 'Aprovado').length;
        const evaluatedReportRows = reportRows.filter(r => r.status !== 'Pendente');
        const unexcusedReportAbsences = evaluatedReportRows.filter(r => r.status === 'Ausente').length;
        const assiduidadePct = evaluatedReportRows.length > 0
          ? Math.round(((evaluatedReportRows.length - unexcusedReportAbsences) / evaluatedReportRows.length) * 100)
          : null;

        // Filter items
        const filteredApprovals = approvalsData.filter(row => {
          // Search filter (colaborador, cargo, setor, tipo, motivo ou data igual ao Relatório de Presenças)
          if (approvalsSearch.trim()) {
            const q = approvalsSearch.toLowerCase().trim();
            const matchName = (row.employeeName || '').toLowerCase().includes(q);
            const matchRole = (row.employeeRole || '').toLowerCase().includes(q);
            const matchDept = (row.employeeDept || '').toLowerCase().includes(q);
            const matchType = (row.type || '').toLowerCase().includes(q);
            const matchReason = (row.reason || '').toLowerCase().includes(q);
            const matchDate = matchesDateSearchQuery(row.date, q) || (row.endDate ? matchesDateSearchQuery(row.endDate, q) : false);
            if (!matchName && !matchRole && !matchDept && !matchType && !matchReason && !matchDate) {
              return false;
            }
          }

          // Group / Sub-team filter
          if (approvalsGroupFilter !== 'all') {
            const empObj =
              (row.employeeId ? employees.find(e => e.id === row.employeeId) : undefined) ||
              employees.find(e => e.name === row.employeeName);
            if (!matchesTeamGroupFilter(empObj, approvalsGroupFilter, employees, subTeams)) {
              return false;
            }
          }

          // Department filter
          if (approvalsDept !== 'all' && row.employeeDept !== approvalsDept) {
            return false;
          }

          // Type filter (Todos, Trocas, Atestados Médicos, Faltas Não Justificadas, Justificados, Atrasos, Horas Extras, Folgas / Licenças)
          if (approvalsTypeFilter === 'swap') {
            if (!row.type.toLowerCase().includes('troca')) return false;
          } else if (approvalsTypeFilter === 'medical') {
            if (!row.type.toLowerCase().includes('atestado') && !row.type.toLowerCase().includes('médico') && !row.type.toLowerCase().includes('ausência')) return false;
          } else if (approvalsTypeFilter === 'absent') {
            const t = row.type.toLowerCase();
            const isExplicitNao = t.includes('não justificada') || t.includes('nao justificada');
            const isNaoJustificada = isExplicitNao || (t.includes('falta') && !t.includes('falta justificada'));
            if (!isNaoJustificada || row.status === 'Aprovado' || row.actionText?.toLowerCase().includes('abonad')) return false;
          } else if (approvalsTypeFilter === 'justified') {
            const t = row.type.toLowerCase();
            const isExplicitNao = t.includes('não justificada') || t.includes('nao justificada');
            const isJust = (!isExplicitNao && (t === 'falta justificada' || t === 'justificado')) ||
              Boolean(row.actionText?.toLowerCase().includes('abonad')) ||
              (row.status === 'Aprovado' && (t.includes('falta') || t.includes('atraso') || t.includes('antecipada')));
            if (!isJust) return false;
          } else if (approvalsTypeFilter === 'delay') {
            const t = row.type.toLowerCase();
            if (!t.includes('atraso') && !t.includes('antecipada')) return false;
          } else if (approvalsTypeFilter === 'overtime') {
            if (!row.type.toLowerCase().includes('hora extra') && !row.type.toLowerCase().includes('extra')) return false;
          } else if (approvalsTypeFilter === 'time_off') {
            const t = row.type.toLowerCase();
            if (!row.isTimeOffRequest && !t.includes('folga') && !t.includes('dispensa') && !t.includes('férias') && !t.includes('licença') && !t.includes('day off')) return false;
          }

          // Tab filter (Todos, Pendentes, Aprovados, Faltas / Recusados)
          if (approvalsFilterTab === 'pending') {
            return row.status === 'Pendente';
          }
          if (approvalsFilterTab === 'approved') {
            return row.status === 'Aprovado';
          }
          if (approvalsFilterTab === 'rejected') {
            return row.status === 'Recusado / Falta' || row.status === 'Falta Lançada';
          }
          return true;
        }).sort((a, b) => {
          const timeA = parseDateSortTimestamp(a.date);
          const timeB = parseDateSortTimestamp(b.date);
          if (timeA !== timeB) {
            return approvalsDateSort === 'desc' ? timeB - timeA : timeA - timeB;
          }
          return a.employeeName.localeCompare(b.employeeName);
        });

        return (
          <div className="approvals-page approvals-attendance-page w-full space-y-6 animate-in fade-in duration-200 relative">
            
            {/* Efeito Glow de Fundo inspirado nas imagens da LP */}
            <div 
              className="approvals-light-glow absolute -top-12 right-0 w-[500px] h-[350px] pointer-events-none rounded-full"
              style={{
                background: 'radial-gradient(circle, rgba(245, 146, 66, 0.16) 0%, rgba(159, 36, 60, 0.12) 45%, transparent 75%)',
                filter: 'blur(90px)',
                zIndex: 0,
              }}
            />

            {/* Hero Banner (Suporta Dark e Light) */}
            <div 
              className={`approvals-hero approvals-light-hero rounded-3xl p-6 sm:p-8 border shadow-2xl relative overflow-hidden transition-all duration-300 ${
                isDark 
                  ? 'border-white/10' 
                  : 'border-slate-200'
              }`}
              style={{ 
                backgroundColor: isDark ? '#111216' : '#ffffff',
                boxShadow: isDark ? '0 20px 50px rgba(0,0,0,0.6)' : '0 10px 30px rgba(0,0,0,0.06)'
              }}
            >
              {/* Feixe quente alaranjado/vermelho */}
              <div 
                className="approvals-light-hero-glow absolute -top-1/2 -right-10 w-[55%] h-[200%] pointer-events-none"
                style={{
                  background: isDark
                    ? 'radial-gradient(circle at 60% 50%, rgba(245, 146, 66, 0.24) 0%, rgba(100, 12, 30, 0.22) 45%, transparent 75%)'
                    : 'radial-gradient(circle at 60% 50%, rgba(245, 146, 66, 0.12) 0%, rgba(100, 12, 30, 0.08) 45%, transparent 75%)',
                  filter: 'blur(60px)',
                }}
              />

              <div className="approvals-light-hero-content relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="approvals-light-hero-copy max-w-xl space-y-2">
                  <div className={`approvals-light-eyebrow inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                    isDark ? 'text-slate-300 border-white/10 bg-white/5' : 'text-slate-600 border-slate-200 bg-slate-100'
                  }`}>
                    <span className="w-3.5 h-0.5 rounded-full" style={{ background: 'linear-gradient(90deg, #640C1E, #9F243C, #F59242)' }} />
                    CENTRAL DE GESTÃO & AUDITORIA DE PONTO
                  </div>
                  <h1 className={`approvals-light-title text-2xl sm:text-3xl font-black tracking-tight leading-tight ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}>
                    {approvalsSubTab === 'presencas' ? 'Relatório de ' : 'Aprovações e '}
                    <span style={{
                      background: 'linear-gradient(90deg, #F9DE97 0%, #F59242 52%, #9F243C 100%)',
                      WebkitBackgroundClip: 'text',
                      WebkitTextFillColor: 'transparent'
                    }}>
                      {approvalsSubTab === 'presencas' ? 'Presenças' : 'Faltas'}
                    </span>
                  </h1>
                  
                  <p className={`approvals-light-description text-xs sm:text-sm leading-relaxed ${
                    isDark ? 'text-slate-400' : 'text-slate-500'
                  }`}>
                    {approvalsSubTab === 'presencas'
                      ? 'Consolidação em tempo real de jornadas, faltas justificadas, assiduidade e histórico operacional.'
                      : 'Central unificada para análise de atestados médicos, gestão de ocorrências, homologação de justificativas e aprovação de trocas de escala em tempo real.'}
                  </p>
                </div>

                <div className="relative z-10 flex flex-wrap items-center gap-2.5 shrink-0">
                  <div
                    className={`flex items-center gap-1 p-1 rounded-full border ${
                      isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-100 border-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setApprovalsSubTab('aprovacoes')}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                        approvalsSubTab === 'aprovacoes'
                          ? 'bg-[#9F243C] text-white shadow-sm'
                          : isDark
                            ? 'text-slate-400 hover:text-white'
                            : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Aprovações &amp; Faltas
                    </button>
                    <button
                      type="button"
                      onClick={() => setApprovalsSubTab('presencas')}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                        approvalsSubTab === 'presencas'
                          ? 'bg-[#9F243C] text-white shadow-sm'
                          : isDark
                            ? 'text-slate-400 hover:text-white'
                            : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Presenças
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      handleOpenExportModal(
                        approvalsSubTab === 'presencas'
                          ? 'attendance'
                          : approvalsTypeFilter === 'time_off'
                            ? 'time_off'
                            : 'approvals'
                      )
                    }
                    className="approvals-light-export px-5 py-2.5 font-bold text-xs rounded-full text-white flex items-center gap-2 shadow-lg transition-all hover:scale-105 active:scale-95 cursor-pointer"
                    style={{ 
                      background: 'linear-gradient(90deg, #640C1E 0%, #9F243C 55%, #F59242 100%)',
                      boxShadow: '0 4px 18px rgba(100, 12, 30, 0.30)'
                    }}
                    title="Exportar relatório de presenças, banco de horas, aprovações ou folgas/licenças em CSV"
                  >
                    <Download className="w-4 h-4" /> Exportar Relatório CSV
                  </button>
                </div>
              </div>
            </div>

            {isRh && approvalsSubTab === 'aprovacoes' && (
              <div
                className={`p-3.5 rounded-2xl border flex items-center gap-2.5 text-xs relative z-10 ${
                  isDark
                    ? 'bg-amber-950/25 border-amber-500/25 text-amber-200'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-500" />
                <span>
                  <strong>Modo Acompanhamento RH:</strong> visualização e auditoria liberadas. Aprovações, abonos, ajustes de período e homologações de horas extras são de alçada exclusiva do Gestor.
                </span>
              </div>
            )}

            {approvalsSubTab === 'presencas' ? (
              <div className="space-y-6 animate-in fade-in duration-200">
          {/* Micro-aviso Sutil e Condicional: Fechamento de Mês OU Retenção de 60 Dias */}
          {(monthClosingInfo || expiringAttendanceInfo) && !isRetentionNoticeDismissed && (
            <div className={`px-3.5 py-2 rounded-xl border flex items-center justify-between gap-3 text-xs relative z-10 transition-colors animate-in fade-in duration-300 ${
              isDark 
                ? 'bg-amber-950/25 border-amber-500/25 text-amber-200/90' 
                : 'bg-amber-50/90 border-amber-200 text-amber-900 shadow-xs'
            }`}>
              <div className="flex items-center gap-2.5 min-w-0">
                <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="truncate">
                  {monthClosingInfo ? (
                    <>
                      <strong className="font-semibold">Fechamento Mensal:</strong> {monthClosingInfo.isStartOfNextMonth 
                        ? `Lembre-se de salvar a folha de presenças do mês de ${monthClosingInfo.monthName} para o arquivo da empresa.` 
                        : `O mês de ${monthClosingInfo.monthName} está encerrando. Exporte a folha mensal consolidada.`}
                    </>
                  ) : (
                    <>
                      <strong className="font-semibold">Aviso de Retenção:</strong> Registros mais antigos expiram em cerca de {expiringAttendanceInfo?.daysLeft} {expiringAttendanceInfo?.daysLeft === 1 ? 'dia' : 'dias'}. Lembre-se de exportar a folha mensal.
                    </>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (monthClosingInfo) {
                      onExportCsv(monthClosingInfo.monthKey);
                      showPolishedToast({
                        title: 'Folha mensal exportada!',
                        description: `A folha consolidada de ${monthClosingInfo.monthName} foi baixada em CSV.`,
                        rimVariant: 'success',
                      });
                    } else {
                      handleOpenExportModal('attendance');
                    }
                  }}
                  className="font-bold underline hover:no-underline text-amber-600 dark:text-amber-400 shrink-0 cursor-pointer text-xs"
                >
                  {monthClosingInfo ? `Exportar ${monthClosingInfo.monthName}` : 'Exportar CSV'}
                </button>
              </div>

              <button
                type="button"
                onClick={handleDismissRetentionNotice}
                className={`p-1 rounded-md transition-colors shrink-0 cursor-pointer ${
                  isDark ? 'text-amber-400/60 hover:text-amber-200 hover:bg-white/5' : 'text-amber-800/60 hover:text-amber-950 hover:bg-amber-100'
                }`}
                title="Dispensar aviso por 7 dias"
                aria-label="Dispensar aviso de retenção"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Relatório de Presenças da Equipe */}
          <div className="space-y-6 animate-in fade-in duration-200">
              {/* KPI Cards Estilo Widget da LP */}
              <div className="attendance-report-kpis grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 relative z-10">
                {(() => {
                  const todayIso = getTodayDateString();
                  const groupScopedEmployees = relatorioGroupFilter !== 'all' ? employees.filter(e => matchesTeamGroupFilter(e, relatorioGroupFilter, employees, subTeams)) : employees;
                  const groupScopedEmpIds = new Set(groupScopedEmployees.map(e => e.id));
                  const groupReportRows = relatorioGroupFilter !== 'all' ? reportRows.filter(r => { if (r.employeeId) return groupScopedEmpIds.has(r.employeeId); const emp = employees.find(e => e.name === r.name); return emp ? groupScopedEmpIds.has(emp.id) : false; }) : reportRows;
                  const todayShiftsList = shifts.filter(s => normalizeDateToISO(s.date) === todayIso && (relatorioGroupFilter === 'all' || groupScopedEmpIds.has(s.employeeId)));
                  const todayWithPunch = todayShiftsList.filter(s => Boolean(s.checkInTime)).length;
                  const evaluatedRelRows = groupReportRows.filter(r => r.status !== 'Pendente');
                  const unexcusedRelAbsences = evaluatedRelRows.filter(r => r.status === 'Ausente').length;
                  const presencaPct = evaluatedRelRows.length > 0
                    ? Math.round(((evaluatedRelRows.length - unexcusedRelAbsences) / evaluatedRelRows.length) * 100)
                    : null;
                  const periodAbsenceRows = groupReportRows.filter(r => r.status === 'Ausente' || (r.status === 'Justificado' && r.punchReal === 'Sem registro'));
                  const periodJustifiedAbsences = periodAbsenceRows.filter(r => r.status === 'Justificado').length;

                  return [
                    {
                      label: 'Taxa de Presença',
                      value: presencaPct !== null ? `${presencaPct}%` : '—',
                      sub: presencaPct === null ? 'Sem turnos apurados' : presencaPct >= 95 ? '▲ Meta atingida (≥ 95%)' : 'Abaixo da meta (95%)',
                      dotColor: '#49d982',
                      dotGlow: '#49d982',
                    },
                    {
                      label: 'Colaboradores Ativos',
                      value: String(groupScopedEmployees.length).padStart(2, '0'),
                      sub: relatorioGroupFilter !== 'all' ? 'Integrantes do grupo/equipe' : 'Total cadastrado na base',
                      dotColor: '#F59242',
                      dotGlow: '#F59242',
                    },
                    {
                      label: 'Escalas Hoje',
                      value: String(todayShiftsList.length).padStart(2, '0'),
                      sub: todayShiftsList.length > 0 ? `${todayWithPunch} com ponto registrado` : 'Nenhuma escala para hoje',
                      dotColor: '#F9DE97',
                      dotGlow: '#F9DE97',
                    },
                    {
                      label: 'Faltas no Período',
                      value: String(periodAbsenceRows.length).padStart(2, '0'),
                      sub: periodJustifiedAbsences > 0 ? `${periodJustifiedAbsences} abonada(s) c/ justificativa` : 'Nenhuma falta abonada no período',
                      dotColor: '#9F243C',
                      dotGlow: '#9F243C',
                    },
                  ];
                })().map((kpi, i) => (
                  <div 
                    key={i} 
                    className={`approval-kpi attendance-report-kpi p-5 rounded-2xl border space-y-2 transition-transform hover:-translate-y-1 ${
                      isDark 
                        ? 'bg-[#15161b] border-[#282a33] hover:border-[#3b3e4c]' 
                        : 'bg-white border-slate-200 shadow-sm hover:border-slate-300'
                    }`}
                    style={{ boxShadow: isDark ? '0 8px 24px rgba(0,0,0,0.4)' : '0 4px 16px rgba(0,0,0,0.04)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`attendance-report-kpi-label text-[11px] font-semibold uppercase tracking-wider block ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}>{kpi.label}</span>
                      <span 
                        className="attendance-report-kpi-dot w-2.5 h-2.5 rounded-full" 
                        style={{ background: kpi.dotColor, boxShadow: `0 0 8px ${kpi.dotGlow}` }}
                      />
                    </div>
                    <div className={`attendance-report-kpi-value text-3xl font-extrabold font-sans ${
                      isDark ? 'text-white' : 'text-slate-900'
                    }`}>{kpi.value}</div>
                    <span className={`attendance-report-kpi-sub text-[11px] font-medium block ${
                      isDark ? 'text-slate-500' : 'text-slate-500'
                    }`}>{kpi.sub}</span>
                  </div>
                ))}
              </div>

              {/* Filter Bar */}
              <div 
                className={`approval-filter-bar attendance-report-filters p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 relative z-10 transition-colors ${
                  isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-xs'
                }`}
              >
                <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className={`w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 ${
                      isDark ? 'text-slate-500' : 'text-slate-400'
                    }`} />
                    <input
                      type="text"
                      value={relatorioSearch}
                      onChange={(e) => setRelatorioSearch(e.target.value)}
                      placeholder="Filtrar por colaborador, setor ou data (ex: 26-10-2026)..."
                      className={`w-full pl-9 pr-3 py-2 text-xs rounded-full outline-none transition-colors ${
                        isDark 
                          ? 'bg-[#0e0f12] text-white placeholder:text-slate-500 border border-[#282a33] focus:border-[#F59242]' 
                          : 'bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-200 focus:border-[#9F243C]'
                      }`}
                    />
                  </div>

                  <select
                    value={relatorioStatus}
                    onChange={(e) => setRelatorioStatus(e.target.value)}
                    className={`py-2 px-4 text-xs font-semibold rounded-full outline-none cursor-pointer ${
                      isDark 
                        ? 'bg-[#0e0f12] text-white border border-[#282a33]' 
                        : 'bg-slate-50 text-slate-900 border border-slate-200'
                    }`}
                  >
                    <option value="all">Todos os Status</option>
                    <option value="present">Presente</option>
                    <option value="late">Atrasado</option>
                    <option value="absent">Ausente</option>
                    <option value="justified">Justificado</option>
                    <option value="pending">Pendente</option>
                  </select>

                  <TeamGroupFilterSelect
                    value={relatorioGroupFilter}
                    onChange={setRelatorioGroupFilter}
                    options={groupFilterOptions}
                    isDark={isDark}
                    ariaLabel="Filtrar presenças por grupo ou equipe"
                    className={`py-2 px-4 text-xs font-semibold rounded-full outline-none cursor-pointer ${isDark ? 'bg-[#0e0f12] text-white border border-[#282a33]' : 'bg-slate-50 text-slate-900 border border-slate-200'}`}
                  />

                  <select
                    value={relatorioDept}
                    onChange={(e) => setRelatorioDept(e.target.value)}
                    className={`py-2 px-4 text-xs font-semibold rounded-full outline-none cursor-pointer ${
                      isDark 
                        ? 'bg-[#0e0f12] text-white border border-[#282a33]' 
                        : 'bg-slate-50 text-slate-900 border border-slate-200'
                    }`}
                  >
                    <option value="all">Todos os Departamentos</option>
                    {departments.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
              </div>

              {/* Data Table */}
              <div 
                className={`attendance-report-table rounded-2xl border overflow-hidden overflow-x-auto relative z-10 transition-colors ${
                  isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-sm'
                }`}
              >
                <table className="w-full border-collapse text-left text-xs font-sans min-w-[800px]">
                  <thead>
                    <tr className={`border-b font-mono text-[10px] uppercase transition-colors ${
                      isDark 
                        ? 'border-[#282a33] bg-[#101115] text-slate-400' 
                        : 'border-[#640C1E]/30 bg-gradient-to-r from-[#640C1E] to-[#9F243C] text-[#F9DE97] shadow-sm'
                    }`}>
                      <th 
                        className="p-3.5 font-bold tracking-wider cursor-pointer select-none transition-opacity hover:opacity-80"
                        onClick={() => setRelatorioDateSort(prev => prev === 'desc' ? 'asc' : 'desc')}
                        title="Clique para alternar ordem por data (mais recente / mais antigo)"
                      >
                        <div className="flex items-center gap-1.5">
                          <span>DATA</span>
                          {relatorioDateSort === 'desc' ? (
                            <ArrowDown className="w-3.5 h-3.5 text-[#F9DE97] dark:text-amber-400" />
                          ) : (
                            <ArrowUp className="w-3.5 h-3.5 text-[#F9DE97] dark:text-amber-400" />
                          )}
                        </div>
                      </th>
                      <th className="p-3.5 font-bold tracking-wider">COLABORADOR</th>
                      <th className="p-3.5 font-bold tracking-wider">DEPARTAMENTO</th>
                      <th className="p-3.5 font-bold tracking-wider">ESCALA PREVISTA</th>
                      <th className="p-3.5 font-bold tracking-wider">PONTO REALIZADO</th>
                      <th className="p-3.5 font-bold tracking-wider">CARGA</th>
                      <th className="p-3.5 font-bold tracking-wider text-center">STATUS</th>
                      <th className="p-3.5 font-bold tracking-wider">APURAÇÃO / SALDO</th>
                      <th className="p-3.5 font-bold tracking-wider">OBSERVAÇÕES</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportRows.filter(row => {
                      if (relatorioDate) {
                        if (normalizeDateToISO(row.date) !== normalizeDateToISO(relatorioDate)) {
                          return false;
                        }
                      }

                      if (relatorioSearch.trim()) {
                        const q = relatorioSearch.toLowerCase().trim();
                        const matchName = (row.name || '').toLowerCase().includes(q);
                        const matchDept = (row.dept || '').toLowerCase().includes(q);
                        const matchRole = (row.role || '').toLowerCase().includes(q);
                        const matchDate = matchesDateSearchQuery(row.date, q);
                        const matchApuracao = (row.apuracao || '').toLowerCase().includes(q);
                        if (!matchName && !matchDept && !matchRole && !matchDate && !matchApuracao) {
                          return false;
                        }
                      }

                      if (relatorioGroupFilter !== 'all') {
                        const empObj =
                          (row.employeeId ? employees.find(e => e.id === row.employeeId) : undefined) ||
                          employees.find(e => e.name === row.name);
                        if (!matchesTeamGroupFilter(empObj, relatorioGroupFilter, employees, subTeams)) {
                          return false;
                        }
                      }

                      const matchDept = relatorioDept === 'all' || row.dept === relatorioDept;
                      const matchStatus = relatorioStatus === 'all' || 
                        (relatorioStatus === 'present' && row.status === 'Presente') ||
                        (relatorioStatus === 'late' && row.status === 'Atrasado') ||
                        (relatorioStatus === 'absent' && row.status === 'Ausente') ||
                        (relatorioStatus === 'justified' && row.status === 'Justificado') ||
                        (relatorioStatus === 'pending' && row.status === 'Pendente');
                      return matchDept && matchStatus;
                    }).sort((a, b) => {
                      const timeA = parseDateSortTimestamp(a.date);
                      const timeB = parseDateSortTimestamp(b.date);
                      if (timeA !== timeB) {
                        return relatorioDateSort === 'desc' ? timeB - timeA : timeA - timeB;
                      }
                      return a.name.localeCompare(b.name);
                    }).map((row, idx) => (
                      <tr 
                        key={idx} 
                        className={`border-b transition-colors ${
                          isDark 
                            ? 'border-white/5 hover:bg-white/[0.03] text-slate-200' 
                            : 'border-slate-100 hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <td className={`p-3.5 font-mono text-[11px] whitespace-nowrap ${
                          isDark ? 'text-slate-400' : 'text-slate-600'
                        }`}>
                          <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono text-[11px] ${
                            isDark ? 'bg-white/5 border border-white/5 text-slate-300' : 'bg-slate-100 border border-slate-200 text-slate-700'
                          }`}>
                            <Calendar className={`w-3.5 h-3.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
                            <span>{formatDateToDDMMAAAA(row.date)}</span>
                          </div>
                        </td>
                        <td className="p-3.5">
                          <div className="flex items-center gap-2.5">
                            <div 
                              className="w-8 h-8 rounded-full p-[1.5px] shrink-0" 
                              style={{ background: 'linear-gradient(90deg, #640C1E, #9F243C, #F59242)' }}
                            >
                              <img
                                src={row.avatar || 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150'}
                                alt={row.name}
                                className="w-full h-full rounded-full object-cover"
                              />
                            </div>
                            <div>
                              <span className={`font-bold block ${isDark ? 'text-white' : 'text-slate-900'}`}>{row.name}</span>
                              <span className={`block text-[10px] font-normal ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>{row.role}</span>
                            </div>
                          </div>
                        </td>
                        <td className={`p-3.5 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>{row.dept}</td>
                        <td className={`p-3.5 font-mono text-[11px] whitespace-nowrap ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                          <span>{row.scheduledShift}</span>
                        </td>
                        <td className={`p-3.5 font-mono text-[11px] whitespace-nowrap ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                          <span className={row.punchReal === 'Sem registro' ? (isDark ? 'text-slate-500 italic' : 'text-slate-400 italic') : ''}>
                            {row.punchReal}
                          </span>
                        </td>
                        <td className={`p-3.5 font-mono font-bold ${isDark ? 'text-white' : 'text-slate-900'}`} title={row.rawHoursNote}>
                          <div>{row.hours}</div>
                          {row.rawHoursNote && (
                            <span className={`block text-[9.5px] font-normal ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              {row.rawHoursNote}
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 text-center">
                          <div className="flex items-center justify-center">
                            <span 
                              className="w-3 h-3 rounded-full inline-block cursor-help transition-transform hover:scale-125" 
                              style={{ 
                                background: row.status === 'Presente' 
                                  ? (row.isGpsOutside ? '#f97316' : '#49d982')
                                  : row.status === 'Atrasado' ? '#fbbf24' : row.status === 'Ausente' ? '#ef4444' : row.status === 'Justificado' ? '#38bdf8' : '#94a3b8',
                                boxShadow: `0 0 8px ${row.status === 'Presente' ? (row.isGpsOutside ? '#f97316' : '#49d982') : row.status === 'Atrasado' ? '#fbbf24' : row.status === 'Ausente' ? '#ef4444' : row.status === 'Justificado' ? '#38bdf8' : '#94a3b8'}`
                              }} 
                              title={
                                row.status === 'Presente' && row.isGpsOutside
                                  ? `Presente (Fora do Posto${row.gpsDist ? ` • ${row.gpsDist}` : ''})`
                                  : row.status === 'Presente'
                                  ? 'Presente (No Posto)'
                                  : row.status
                              }
                            />
                          </div>
                        </td>
                        <td className="p-3.5 text-[11px] whitespace-nowrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {row.apuracaoKind === 'overtime_homologated' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                                {row.apuracao}
                              </span>
                            ) : row.apuracaoKind === 'overtime_pending' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30">
                                {row.apuracao}
                              </span>
                            ) : row.apuracaoKind === 'forgetfulness' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-500 border border-sky-500/30">
                                {row.apuracao}
                              </span>
                            ) : row.apuracaoKind === 'adjusted' ? (
                              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium ${
                                isDark ? 'bg-white/10 text-slate-300 border border-white/15' : 'bg-slate-200 text-slate-700 border border-slate-300'
                              }`}>
                                {row.apuracao}
                              </span>
                            ) : row.apuracaoKind === 'deficit' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30">
                                {row.apuracao}
                              </span>
                            ) : row.apuracaoKind === 'falta' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-500 border border-rose-500/30">
                                {row.apuracao}
                              </span>
                            ) : row.apuracaoKind === 'pending' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-purple-500/15 text-purple-400 border border-purple-500/30">
                                {row.apuracao}
                              </span>
                            ) : (
                              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium ${
                                isDark ? 'bg-white/5 text-slate-300 border border-white/10' : 'bg-slate-100 text-slate-700 border border-slate-200'
                              }`}>
                                {row.apuracao}
                              </span>
                            )}
                            {row.exceedsDailyCltCap && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-rose-500/15 text-rose-500 border border-rose-500/30">
                                &gt;2h CLT
                              </span>
                            )}
                          </div>
                        </td>
                        <td className={`p-3.5 text-[11px] max-w-[280px] ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                          <div className="flex items-center gap-2 truncate" title={row.obsFull || row.cleanObs}>
                            {row.isGpsOutside && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-amber-500 font-medium shrink-0 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20">
                                <MapPin className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                                <span>Fora do posto {row.gpsDist ? `(${row.gpsDist})` : ''}</span>
                              </span>
                            )}
                            <span className="truncate text-slate-400 text-[11px]">{row.cleanObs}</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
              </div>
            ) : (
            <>
            {/* KPI Cards Estilo Widget com suporte a Dark e Light */}
            <div className="approvals-light-kpis grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 relative z-10">
              {[
                { 
                  label: 'Pendentes de Aprovação', 
                  value: String(pendingCount).padStart(2, '0'), 
                  sub: 'Requer atenção imediata', 
                  dotColor: '#ff601f', 
                  dotGlow: '#ff601f',
                  hasDotInSub: true
                },
                { 
                  label: 'Faltas Registradas no Mês', 
                  value: String(faltasMesRows.length).padStart(2, '0'), 
                  sub: faltasJustificadasMes > 0 ? `${faltasJustificadasMes} abonada(s) no mês` : 'Ocorrências no mês atual', 
                  dotColor: '#e90045', 
                  dotGlow: '#e90045',
                  hasDotInSub: false
                },
                { 
                  label: 'Atestados Anexados', 
                  value: String(atestadosCount).padStart(2, '0'), 
                  sub: 'Comprovantes anexados pelo colaborador', 
                  dotColor: '#38bdf8', 
                  dotGlow: '#38bdf8',
                  hasDotInSub: false
                },
                { 
                  label: 'Taxa de Assiduidade', 
                  value: assiduidadePct !== null ? `${assiduidadePct}%` : '—', 
                  sub: assiduidadePct === null ? 'Sem turnos apurados' : assiduidadePct >= 95 ? '▲ Meta atingida (≥ 95%)' : 'Abaixo da meta (95%)', 
                  dotColor: '#49d982', 
                  dotGlow: '#49d982',
                  hasDotInSub: false
                },
              ].map((kpi, i) => (
                <div 
                  key={i} 
                  className={`approval-kpi approvals-light-kpi p-5 rounded-2xl border space-y-2 transition-transform hover:-translate-y-1 ${
                    isDark 
                      ? 'bg-[#15161b] border-[#282a33] hover:border-[#3b3e4c]' 
                      : 'bg-white border-slate-200 shadow-sm hover:border-slate-300'
                  }`}
                  style={{ boxShadow: isDark ? '0 8px 24px rgba(0,0,0,0.4)' : '0 4px 16px rgba(0,0,0,0.04)' }}
                >
                  <div className="flex items-center justify-between">
                    <span className={`approvals-light-kpi-label text-[11px] font-semibold uppercase tracking-wider block ${
                      isDark ? 'text-slate-400' : 'text-slate-500'
                    }`}>{kpi.label}</span>
                    <span 
                      className="approvals-light-kpi-dot w-2.5 h-2.5 rounded-full" 
                      style={{ background: kpi.dotColor, boxShadow: `0 0 8px ${kpi.dotGlow}` }}
                    />
                  </div>
                  <div className={`approvals-light-kpi-value text-3xl font-extrabold font-sans ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}>{kpi.value}</div>
                  <span className={`approvals-light-kpi-sub text-[11px] font-medium flex items-center gap-1.5 ${
                    isDark ? 'text-slate-500' : 'text-slate-500'
                  }`}>
                    {kpi.hasDotInSub && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#F59242]" />
                    )}
                    {kpi.sub}
                  </span>
                </div>
              ))}
            </div>

            {/* Filter Bar (Busca e Departamentos com suporte a Dark e Light) */}
            <div 
              className={`approval-filter-bar approvals-light-filter p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 relative z-10 transition-colors ${
                isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-xs'
              }`}
            >
              <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className={`approvals-light-search-icon w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 ${
                    isDark ? 'text-slate-500' : 'text-slate-400'
                  }`} />
                  <input
                    type="text"
                    value={approvalsSearch}
                    onChange={(e) => setApprovalsSearch(e.target.value)}
                    placeholder="Filtrar por colaborador, setor ou data (ex: 26-10-2026)..."
                    className={`approvals-light-search w-full pl-9 pr-3 py-2 text-xs rounded-full outline-none transition-colors border ${
                      isDark
                        ? 'bg-[#0e0f12] text-white placeholder:text-slate-500 border-[#282a33] focus:border-[#F59242]'
                        : 'bg-slate-50 text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-[#96183c]'
                    }`}
                  />
                </div>
                <TeamGroupFilterSelect
                  value={approvalsGroupFilter}
                  onChange={setApprovalsGroupFilter}
                  options={groupFilterOptions}
                  isDark={isDark}
                  ariaLabel="Filtrar aprovações por grupo ou equipe"
                  className={`approvals-light-department py-2 px-4 text-xs font-semibold rounded-full outline-none cursor-pointer border ${
                    isDark
                      ? 'bg-[#0e0f12] text-white border-[#282a33]'
                      : 'bg-slate-50 text-slate-800 border-slate-200'
                  }`}
                />
                <select
                  value={approvalsDept}
                  onChange={(e) => setApprovalsDept(e.target.value)}
                  className={`approvals-light-department py-2 px-4 text-xs font-semibold rounded-full outline-none cursor-pointer border ${
                    isDark
                      ? 'bg-[#0e0f12] text-white border-[#282a33]'
                      : 'bg-slate-50 text-slate-800 border-slate-200'
                  }`}
                  style={{ colorScheme: isDark ? 'dark' : 'light' }}
                >
                  <option value="all" className={isDark ? "bg-[#0e0f12] text-white" : "bg-white text-slate-800"}>Todos os Departamentos</option>
                  {departments.map(d => (
                    <option key={d} value={d} className={isDark ? "bg-[#0e0f12] text-white" : "bg-white text-slate-800"}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Pílulas de Categoria Rápida (Filtros da parte de baixo com Bordô no estado ativo) */}
            <div className="flex flex-wrap items-center gap-2 relative z-10">
              {[
                { id: 'all', label: 'Todos' },
                { id: 'delay', label: 'Atrasos / Antecipações' },
                { id: 'overtime', label: 'Horas Extras' },
                { id: 'medical', label: 'Atestados Médicos' },
                { id: 'absent', label: 'Faltas Não Justificadas' },
                { id: 'justified', label: 'Justificados' },
                { id: 'swap', label: 'Trocas de Turno' },
                { id: 'time_off', label: 'Folgas / Licenças' },
              ].map(cat => {
                const isActive = approvalsTypeFilter === cat.id;
                const count = approvalsData.filter(row => {
                  if (cat.id === 'all') return true;
                  if (cat.id === 'delay') {
                    const t = row.type.toLowerCase();
                    return t.includes('atraso') || t.includes('antecipada');
                  }
                  if (cat.id === 'overtime') return row.type.toLowerCase().includes('hora extra') || row.type.toLowerCase().includes('extra');
                  if (cat.id === 'medical') return row.type.toLowerCase().includes('atestado') || row.type.toLowerCase().includes('médico') || row.type.toLowerCase().includes('ausência');
                  if (cat.id === 'absent') {
                    const t = row.type.toLowerCase();
                    const isExplicitNao = t.includes('não justificada') || t.includes('nao justificada');
                    const isNaoJustificada = isExplicitNao || (t.includes('falta') && !t.includes('falta justificada'));
                    return isNaoJustificada && row.status !== 'Aprovado' && !row.actionText?.toLowerCase().includes('abonad');
                  }
                  if (cat.id === 'justified') {
                    const t = row.type.toLowerCase();
                    const isExplicitNao = t.includes('não justificada') || t.includes('nao justificada');
                    return (!isExplicitNao && (t === 'falta justificada' || t === 'justificado')) ||
                      Boolean(row.actionText?.toLowerCase().includes('abonad')) ||
                      (row.status === 'Aprovado' && (t.includes('falta') || t.includes('atraso') || t.includes('antecipada')));
                  }
                  if (cat.id === 'swap') return row.type.toLowerCase().includes('troca');
                  if (cat.id === 'time_off') {
                    const t = row.type.toLowerCase();
                    return Boolean(row.isTimeOffRequest) || t.includes('folga') || t.includes('dispensa') || t.includes('férias') || t.includes('licença') || t.includes('day off');
                  }
                  return true;
                }).length;

                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setApprovalsTypeFilter(cat.id as any)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
                      isActive
                        ? 'text-white border-[#80142B] font-black'
                        : isDark
                        ? 'bg-[#15161b] text-slate-400 hover:text-white border-[#282a33] hover:border-[#3b3e4c]'
                        : 'bg-white text-slate-600 hover:text-slate-900 border-slate-200 hover:border-slate-300'
                    }`}
                    style={
                      isActive
                        ? { background: 'linear-gradient(135deg, #640C1E 0%, #9F243C 100%)', boxShadow: '0 4px 14px rgba(100, 12, 30, 0.35)' }
                        : undefined
                    }
                  >
                    <span>{cat.label}</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                      isActive
                        ? 'bg-black/25 text-[#F9DE97]'
                        : isDark ? 'bg-white/5 text-slate-400' : 'bg-slate-100 text-slate-600'
                    }`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Data Table com suporte total a Light e Dark Mode */}
            <div 
              className={`approval-table-card approvals-light-table rounded-2xl border overflow-hidden overflow-x-auto relative z-10 transition-colors ${
                isDark 
                  ? 'bg-[#15161b] border-[#282a33] shadow-xl' 
                  : 'bg-white border-slate-200 shadow-md'
              }`}
            >
              <table className="approvals-light-data w-full border-collapse text-left text-xs font-sans min-w-[780px]">
                <thead>
                  <tr 
                    className={`border-b font-mono text-[10px] uppercase ${
                      isDark 
                        ? 'border-[#282a33] text-slate-400 bg-[#101115]' 
                        : 'border-slate-200 text-slate-500 bg-slate-50'
                    }`}
                  >
                    <th className="p-3">COLABORADOR</th>
                    <th className="p-3">TIPO & JUSTIFICATIVA</th>
                    <th 
                      className="p-3 cursor-pointer select-none transition-colors hover:text-[#f89847] dark:hover:text-amber-400"
                      onClick={() => setApprovalsDateSort(prev => prev === 'desc' ? 'asc' : 'desc')}
                      title="Clique para alternar ordem por data (mais recente / mais antigo)"
                    >
                      <div className="flex items-center gap-1">
                        <span>DATA</span>
                        {approvalsDateSort === 'desc' ? (
                          <ArrowDown className="w-3.5 h-3.5 text-amber-500" />
                        ) : (
                          <ArrowUp className="w-3.5 h-3.5 text-amber-500" />
                        )}
                      </div>
                    </th>
                    <th className="p-3 text-center">COMPROVANTE</th>
                    <th className="p-3 text-center">STATUS</th>
                    <th className="p-3">OBSERVAÇÃO / FEEDBACK</th>
                    <th 
                      className={`p-3 text-right pr-4 sticky right-0 z-20 shadow-[-6px_0_12px_rgba(0,0,0,0.08)] ${
                        isDark ? 'bg-[#101115]' : 'bg-slate-50'
                      }`}
                    >
                      AÇÕES
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredApprovals.length === 0 ? (
                    <tr>
                      <td colSpan={7} className={`p-8 text-center text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                        Nenhuma solicitação ou ocorrência encontrada para os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    filteredApprovals.map((row) => (
                      <tr 
                        key={row.id} 
                        className={`approvals-light-row border-b transition-colors ${
                          isDark 
                            ? 'border-white/5 hover:bg-white/[0.03] text-slate-200' 
                            : 'border-slate-100 hover:bg-slate-50/80 text-slate-800'
                        }`}
                      >
                        {/* Colaborador */}
                        <td className="p-3">
                          <div className="flex items-center gap-2.5">
                            <img 
                              src={row.employeeAvatar} 
                              alt={row.employeeName} 
                              className={`w-8 h-8 rounded-full object-cover shrink-0 ring-2 ${
                                isDark ? 'ring-white/10' : 'ring-slate-200'
                              }`} 
                            />
                            <div>
                              <span className={`font-bold block text-xs leading-tight ${
                                isDark ? 'text-white' : 'text-slate-900'
                              }`}>{row.employeeName}</span>
                              <span className={`block text-[10.5px] font-normal leading-tight mt-0.5 ${
                                isDark ? 'text-slate-400' : 'text-slate-500'
                              }`}>{row.employeeRole}</span>
                            </div>
                          </div>
                        </td>

                        {/* Tipo & Justificativa (com expandir inline e abrir modal detalhado) */}
                        <td className="p-3 align-top">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`font-bold block text-xs leading-tight ${
                                isDark ? 'text-white' : 'text-slate-900'
                              }`}>{row.type}</span>
                              {row.type === 'Atraso de Entrada' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/15 text-amber-500 dark:text-amber-300 border border-amber-500/30">
                                  -{row.diffMinutes || (row.reason.match(/(\d+)\s*min/)?.[1]) || 15} min
                                </span>
                              )}
                              {row.type === 'Hora Extra' && (
                                <>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30">
                                    +{row.diffMinutes || (row.reason.match(/\+(\d+)\s*min/)?.[1]) || (row.reason.match(/(\d+)\s*min/)?.[1]) || 15} min
                                  </span>
                                  {row.overtimeRatePercent && (
                                    <span
                                      title={
                                        row.overtimeRatePercent === 100
                                          ? 'Adicional legal de +100% (Domingo/Feriado — pago em dobro se direcionado à folha)'
                                          : 'Adicional legal de +50% (Segunda a Sábado — +50% sobre a hora normal se direcionado à folha)'
                                      }
                                      className="px-1.5 py-0.5 rounded-full text-[9.5px] font-mono font-bold bg-[#F59242]/15 text-[#F59242] border border-[#F59242]/30 cursor-help"
                                    >
                                      HE {row.overtimeRatePercent}%
                                    </span>
                                  )}
                                  {(row.exceedsDailyCltCap || (row.diffMinutes || 0) > 120) && (
                                    <span
                                      title="Ultrapassa limite legal CLT Art. 59 (máximo 2h extras/dia)"
                                      className="px-1.5 py-0.5 rounded-full text-[9.5px] font-mono font-bold bg-rose-500/15 text-rose-500 border border-rose-500/30"
                                    >
                                      &gt;2h CLT
                                    </span>
                                  )}
                                </>
                              )}
                              {row.type === 'Saída Antecipada' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-orange-500/15 text-orange-500 dark:text-orange-300 border border-orange-500/30">
                                  -{row.diffMinutes || (row.reason.match(/-(\d+)\s*min/)?.[1]) || (row.reason.match(/(\d+)\s*min/)?.[1]) || 15} min
                                </span>
                              )}
                              {(row.type === 'Esquecimento de Saída' || row.type === 'Esquecimento de Entrada' || row.type === 'Esquecimento de Ponto') && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-purple-500/15 text-purple-600 dark:text-purple-300 border border-purple-500/30">
                                  Esquecimento
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setSelectedDetailOccurrence(row)}
                                className={`p-1 rounded-md transition-all cursor-pointer shadow-xs ${
                                  isDark 
                                    ? 'text-[#f89847] hover:text-[#faf0ac] bg-[#f89847]/10 hover:bg-[#f89847]/20 border border-[#f89847]/30' 
                                    : 'text-[#9F243C] hover:text-[#640C1E] bg-[#9F243C]/10 hover:bg-[#9F243C]/20 border border-[#9F243C]/25'
                                }`}
                                title="Visualizar justificativa e histórico completo"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="group/reason">
                              <p className={`text-[11px] font-normal leading-relaxed max-w-[220px] truncate ${
                                isDark ? 'text-slate-300' : 'text-slate-600'
                              }`} title={row.reason}>
                                {row.reason}
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Data / Período */}
                        <td className="p-3 whitespace-nowrap">
                          <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-mono text-[11px] ${
                            isDark 
                              ? 'bg-white/5 border-white/5 text-slate-300' 
                              : 'bg-slate-100 border-slate-200 text-slate-700'
                          }`}>
                            <Calendar className={`w-3 h-3 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
                            <span>
                              {row.isTimeOffRequest
                                ? formatTimeOffPeriodBR(row.date, row.endDate)
                                : formatDateBR(row.date)}
                            </span>
                          </div>
                        </td>

                        {/* Comprovante (Apenas ícone do clips clicável se houver arquivo/link válido) */}
                        <td className="p-3 text-center">
                          {row.documentUrl && row.documentUrl.trim() !== '' && row.documentUrl !== 'null' && row.documentUrl !== 'undefined' ? (
                            <button
                              type="button"
                              onClick={() => openDocumentSafe(row.documentUrl, row.documentName)}
                              className={`approvals-light-proof p-1.5 rounded-lg border hover:scale-110 active:scale-95 transition-all cursor-pointer inline-flex items-center justify-center shadow-xs ${
                                isDark
                                  ? 'text-[#f89847] bg-[#f89847]/10 border-[#f89847]/25 hover:bg-[#f89847]/25'
                                  : 'text-[#96183c] bg-[#96183c]/10 border-[#96183c]/25 hover:bg-[#96183c]/20'
                              }`}
                              title={`Abrir comprovante: ${row.documentName || 'Anexo'}`}
                            >
                              <Paperclip className="w-4 h-4" />
                            </button>
                          ) : (
                            <span className="text-slate-400 text-xs font-mono select-none" title="Sem anexo">—</span>
                          )}
                        </td>

                        {/* Status (Apenas Bolinha Indicadora com Tooltip) */}
                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center">
                            {row.status === 'Aprovado' && (
                              <span 
                                className="w-3 h-3 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] inline-block cursor-help transition-transform hover:scale-125"
                                title="Aprovado"
                              />
                            )}
                            {row.status === 'Recusado / Falta' && (
                              <span 
                                className="w-3 h-3 rounded-full bg-rose-500 shadow-[0_0_8px_#f43f5e] inline-block cursor-help transition-transform hover:scale-125"
                                title="Recusado / Falta"
                              />
                            )}
                            {row.status === 'Falta Lançada' && (
                              <span 
                                className="w-3 h-3 rounded-full bg-rose-600 shadow-[0_0_8px_#e11d48] inline-block cursor-help transition-transform hover:scale-125"
                                title="Falta Lançada"
                              />
                            )}
                            {row.status === 'Pendente' && (
                              <span 
                                className="w-3 h-3 rounded-full bg-amber-400 shadow-[0_0_8px_#fbbf24] animate-pulse inline-block cursor-help transition-transform hover:scale-125"
                                title="Pendente de Homologação"
                              />
                            )}
                          </div>
                        </td>

                        {/* Observação / Feedback para o Colaborador */}
                        <td className="p-3">
                          {isRh ? (
                            <span
                              className={`block min-w-[120px] max-w-[180px] text-xs truncate ${
                                row.feedback
                                  ? isDark ? 'text-slate-300' : 'text-slate-700'
                                  : isDark ? 'text-slate-500 italic' : 'text-slate-400 italic'
                              }`}
                              title={row.feedback || 'Sem observação'}
                            >
                              {row.feedback || '—'}
                            </span>
                          ) : (
                            <input
                              type="text"
                              value={row.feedback}
                              onChange={(e) => handleUpdateFeedback(row.id, e.target.value)}
                              placeholder="Observação (opcional)..."
                              className={`approvals-light-feedback w-full min-w-[120px] max-w-[180px] px-2.5 py-1.5 rounded-xl text-xs outline-none transition-colors border ${
                                isDark
                                  ? 'bg-[#0e0f12] border-[#282a33] focus:border-[#ff601f] text-slate-200 placeholder:text-slate-600'
                                  : 'bg-slate-50 border-slate-200 focus:border-[#96183c] text-slate-800 placeholder:text-slate-400'
                              }`}
                            />
                          )}
                        </td>

                        {/* Ações (Fixa sticky à direita com suporte a tema) */}
                        <td 
                          className={`p-3 text-right pr-4 sticky right-0 z-10 ${
                            isDark 
                              ? 'bg-[#15161b] shadow-[-6px_0_12px_rgba(0,0,0,0.35)]' 
                              : 'bg-white shadow-[-6px_0_12px_rgba(0,0,0,0.06)]'
                          }`}
                        >
                          <div className="flex items-center justify-end gap-1.5">
                            {!isRh && row.isTimeOffRequest && row.rawRequest && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTimeOffRequest(row.rawRequest!);
                                  setIsManagerTimeOffModalOpen(true);
                                }}
                                title="Editar ou aumentar período desta folga / licença"
                                className={`px-2 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all shrink-0 ${
                                  isDark
                                    ? 'bg-white/5 border-white/10 text-slate-300 hover:text-white hover:border-[#F59242]'
                                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-[#9F243C]'
                                }`}
                              >
                                <Calendar className="w-3.5 h-3.5 text-[#F59242]" />
                                <span>Período</span>
                              </button>
                            )}
                            {row.status === 'Pendente' ? (
                              isRh ? (
                                <span
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap ${
                                    isDark
                                      ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}
                                  title="Homologação exclusiva do Gestor de Setor"
                                >
                                  <Clock className="w-3 h-3 text-amber-500" />
                                  <span>Aguardando Gestor</span>
                                </span>
                              ) : (
                              <>
                                {row.type === 'Falta Não Justificada' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleRejectOccurrence(row.id)}
                                    title="Descontar Falta: Confirma falta injustificada para desconto em folha (1 dia de salário + perda de DSR semanal)"
                                    className="approvals-light-reject px-3 py-1.5 border border-rose-500/40 text-rose-500 dark:text-rose-300 hover:bg-rose-500/15 font-bold text-xs rounded-xl transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shrink-0 shadow-xs"
                                  >
                                    <XCircle className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
                                    <span>Descontar</span>
                                  </button>
                                ) : row.type === 'Atraso de Entrada' ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleApproveOccurrence(row.id)}
                                      title="Abonar Atraso: Justifica e abona os minutos de atraso (sem débito)"
                                      className="approvals-light-approve px-2.5 py-1.5 rounded-xl font-bold text-xs text-white transition-all shadow-md flex items-center gap-1 cursor-pointer hover:scale-105 active:scale-95 shrink-0"
                                      style={{ background: 'linear-gradient(135deg, #059669, #10b981)' }}
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Abonar</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRejectOccurrence(row.id)}
                                      title="Debitar Atraso: Confirma débito de atraso para compensação no Banco de Horas"
                                      className="approvals-light-reject px-2 py-1.5 border border-rose-500/30 text-rose-500 dark:text-rose-300 hover:bg-rose-500/10 font-bold text-xs rounded-xl transition-all flex items-center gap-1 cursor-pointer active:scale-95 shrink-0"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      <span>Debitar</span>
                                    </button>
                                  </>
                                ) : (row.type === 'Hora Extra' || row.type?.includes('Esquecimento')) ? (
                                  <>
                                    {row.type === 'Hora Extra' && (
                                      <select
                                        value={getSelectedOvertimeDestination(row)}
                                        onChange={(e) =>
                                          setOvertimeDestinationByRowId(prev => ({
                                            ...prev,
                                            [row.id]: e.target.value as OvertimeDestination,
                                          }))
                                        }
                                        title="Destino da Hora Extra ao homologar — Banco de Horas (folga) ou Pagar em Folha (Seg–Sáb: +50% | Dom/Feriado: +100%)"
                                        className={`px-2 py-1.5 rounded-xl text-[11px] font-bold border outline-none cursor-pointer shrink-0 ${
                                          isDark
                                            ? 'bg-[#0e0f12] border-[#282a33] text-slate-200 focus:border-[#F59242]'
                                            : 'bg-slate-50 border-slate-200 text-slate-800 focus:border-[#9F243C]'
                                        }`}
                                      >
                                        <option value="banco_horas">Banco de Horas</option>
                                        <option value="pagamento_50">Pagar Folha (+50%)</option>
                                        <option value="pagamento_100">Pagar Folha (+100%)</option>
                                      </select>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleApproveOccurrence(row.id)}
                                      title={row.type?.includes('Esquecimento') ? "Homologar Esquecimento: Ajusta para o horário contratual sem gerar débito ou hora extra indevida" : "Homologar Hora Extra no destino selecionado (Banco de Horas ou Folha 50%/100%)"}
                                      className="approvals-light-approve px-2.5 py-1.5 rounded-xl font-bold text-xs text-white transition-all shadow-md flex items-center gap-1 cursor-pointer hover:scale-105 active:scale-95 shrink-0"
                                      style={{ background: 'linear-gradient(135deg, #059669, #10b981)' }}
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Homologar</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRejectOccurrence(row.id)}
                                      title={row.type?.includes('Esquecimento') ? "Não aceitar esquecimento de batida" : "Ajustar Horário Normal: usar somente em esquecimento de batida ou permanência particular (CLT Art. 4º §2º — não gera HE)"}
                                      className="approvals-light-reject px-2 py-1.5 border border-amber-500/30 text-amber-600 dark:text-amber-300 hover:bg-amber-500/10 font-bold text-xs rounded-xl transition-all flex items-center gap-1 cursor-pointer active:scale-95 shrink-0"
                                    >
                                      <Clock className="w-3.5 h-3.5" />
                                      <span>Ajustar</span>
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleApproveOccurrence(row.id)}
                                      title="Aprovar Solicitação"
                                      className="approvals-light-approve px-2.5 py-1.5 rounded-xl font-bold text-xs text-white transition-all shadow-md flex items-center gap-1 cursor-pointer hover:scale-105 active:scale-95 shrink-0"
                                      style={{ background: 'linear-gradient(135deg, #059669, #10b981)' }}
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Aprovar</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRejectOccurrence(row.id)}
                                      title="Recusar Solicitação"
                                      className="approvals-light-reject px-2 py-1.5 border border-rose-500/30 text-rose-500 dark:text-rose-300 hover:bg-rose-500/10 font-bold text-xs rounded-xl transition-all flex items-center gap-1 cursor-pointer active:scale-95 shrink-0"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      <span>Recusar</span>
                                    </button>
                                  </>
                                )}
                              </>
                              )
                            ) : (
                              <span className="text-slate-400 font-mono text-[11px] italic">
                                {row.actionText || 'Processado'}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Modal de Detalhes da Solicitação / Justificativa Completa */}
            {selectedDetailOccurrence && (
              <div 
                className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs animate-in fade-in duration-200"
                onClick={() => setSelectedDetailOccurrence(null)}
              >
                <div 
                  className={`w-full max-w-lg rounded-3xl border shadow-2xl overflow-hidden relative flex flex-col my-auto transition-all animate-in zoom-in-95 ${
                    isDark 
                      ? 'bg-[#15161b] border-white/10 text-white' 
                      : 'bg-white border-[#E8DCCB] text-slate-800'
                  }`}
                  style={{
                    boxShadow: isDark 
                      ? '0 25px 60px rgba(0, 0, 0, 0.85), 0 0 40px rgba(150, 24, 60, 0.2)' 
                      : '0 20px 40px -10px rgba(100, 12, 30, 0.15)',
                    maxHeight: '92vh',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Barra de destaque superior com gradiente de assinatura */}
                  <div className="h-1.5 w-full" style={{ background: "linear-gradient(90deg, #96183c, #f89847, #faf0ac)" }} />

                  {/* Header */}
                  <div 
                    className={`p-5 flex items-center justify-between border-b ${
                      isDark ? 'border-white/10' : 'border-slate-200'
                    }`}
                    style={{
                      background: isDark 
                        ? 'linear-gradient(135deg, #190a12 0%, #170d18 50%, #20101c 100%)' 
                        : 'linear-gradient(135deg, #FFFDF8 0%, #FCFAF5 100%)',
                    }}
                  >
                    <div className="flex items-center gap-3.5">
                      <div>
                        <h3 className={`text-base font-bold tracking-tight ${
                          isDark ? 'text-white' : 'text-[#640C1E]'
                        }`}>
                          {selectedDetailOccurrence.type === 'Falta Não Justificada'
                            ? 'Registro de Falta Não Justificada'
                            : selectedDetailOccurrence.type === 'Atraso de Entrada'
                            ? 'Registro de Atraso de Entrada'
                            : selectedDetailOccurrence.type === 'Hora Extra'
                            ? 'Registro de Hora Extra'
                            : 'Detalhes da Solicitação'}
                        </h3>
                        <p className={`text-xs mt-0.5 ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}>
                          {selectedDetailOccurrence.type === 'Falta Não Justificada'
                            ? 'Ocorrência apurada automaticamente após 24h sem ponto'
                            : 'Justificativa completa enviada pelo colaborador'}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => setSelectedDetailOccurrence(null)}
                      className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                        isDark ? 'text-slate-400 hover:text-white hover:bg-white/10' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Conteúdo do Modal */}
                  <div className="p-5 sm:p-6 space-y-4 overflow-y-auto max-h-[calc(85vh-140px)]">
                    {/* Card do Colaborador */}
                    <div className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
                      isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <div className="flex items-center gap-3 min-w-0">
                        <img 
                          src={selectedDetailOccurrence.employeeAvatar} 
                          alt={selectedDetailOccurrence.employeeName} 
                          className="w-11 h-11 rounded-full object-cover ring-2 ring-[#f89847]/40 shrink-0" 
                        />
                        <div className="min-w-0">
                          <span className={`font-bold text-sm block truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                            {selectedDetailOccurrence.employeeName}
                          </span>
                          <span className={`text-xs block truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {selectedDetailOccurrence.employeeRole} • {selectedDetailOccurrence.employeeDept}
                          </span>
                        </div>
                      </div>

                      {/* Status */}
                      <div className="shrink-0">
                        {selectedDetailOccurrence.status === 'Aprovado' && (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/25">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]" />
                            Aprovado
                          </span>
                        )}
                        {selectedDetailOccurrence.status === 'Recusado / Falta' && (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold font-mono bg-rose-500/10 text-rose-400 border border-rose-500/25">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shadow-[0_0_6px_#f87171]" />
                            Recusado
                          </span>
                        )}
                        {selectedDetailOccurrence.status === 'Falta Lançada' && (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold font-mono bg-rose-500/10 text-rose-400 border border-rose-500/25">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shadow-[0_0_6px_#f87171]" />
                            Falta Lançada
                          </span>
                        )}
                        {selectedDetailOccurrence.status === 'Pendente' && (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold font-mono bg-amber-500/10 text-amber-300 border border-amber-500/25">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_#fbbf24] animate-pulse" />
                            Pendente
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Metadados: Tipo de Solicitação e Data */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className={`p-3 rounded-xl border ${
                        isDark ? 'bg-white/[0.02] border-white/10' : 'bg-slate-50 border-slate-200'
                      }`}>
                        <span className="text-[10px] font-bold font-mono tracking-wider uppercase text-slate-400 block mb-1">
                          TIPO DE SOLICITAÇÃO
                        </span>
                        <span className={`text-xs font-bold block ${isDark ? 'text-white' : 'text-slate-900'}`}>
                          {selectedDetailOccurrence.type}
                        </span>
                      </div>

                      <div className={`p-3 rounded-xl border ${
                        isDark ? 'bg-white/[0.02] border-white/10' : 'bg-slate-50 border-slate-200'
                      }`}>
                        <span className="text-[10px] font-bold font-mono tracking-wider uppercase text-slate-400 block mb-1">
                          DATA / PERÍODO
                        </span>
                        <div className="flex items-start gap-2">
                          <Calendar className="w-3.5 h-3.5 text-[#f89847] shrink-0 mt-0.5" />
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs font-bold font-mono">
                              <span className={isDark ? 'text-white' : 'text-slate-900'}>
                                <span className="text-[10px] font-sans font-semibold text-slate-400 mr-1">Início:</span>
                                {formatDateBR(selectedDetailOccurrence.date)}
                              </span>
                              <span className={isDark ? 'text-white' : 'text-slate-900'}>
                                <span className="text-[10px] font-sans font-semibold text-slate-400 mr-1">Fim:</span>
                                {formatDateBR(selectedDetailOccurrence.endDate || selectedDetailOccurrence.date)}
                              </span>
                            </div>
                            {selectedDetailOccurrence.endDate &&
                              calculateInclusiveDays(selectedDetailOccurrence.date, selectedDetailOccurrence.endDate) > 1 && (
                                <span className="text-[10px] font-semibold text-[#f89847] block">
                                  {calculateInclusiveDays(selectedDetailOccurrence.date, selectedDetailOccurrence.endDate)} dias corridos
                                </span>
                              )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Aviso preventivo de conflito de férias/folga no mesmo setor */}
                    {selectedDetailOccurrence.status === 'Pendente' &&
                      selectedDetailOccurrence.employeeId &&
                      (() => {
                        const deptConflicts = findDepartmentTimeOffConflicts(
                          {
                            id: selectedDetailOccurrence.id,
                            employeeId: selectedDetailOccurrence.employeeId,
                            startDate: selectedDetailOccurrence.date,
                            endDate: selectedDetailOccurrence.endDate,
                            department: selectedDetailOccurrence.employeeDept,
                          },
                          requests,
                          employees
                        );
                        if (deptConflicts.length === 0) return null;
                        return (
                          <div className={`p-3.5 rounded-2xl border space-y-1.5 ${
                            isDark
                              ? 'bg-amber-950/35 border-amber-500/35 text-amber-200'
                              : 'bg-amber-50 border-amber-200 text-amber-900'
                          }`}>
                            <div className="flex items-center gap-2 text-xs font-bold">
                              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                              <span>
                                Atenção: {deptConflicts.length} colega(s) do setor {deptConflicts[0].department} já estarão de folga/férias neste período
                              </span>
                            </div>
                            <ul className="text-[11px] space-y-0.5 pl-6 list-disc">
                              {deptConflicts.map((c) => (
                                <li key={`${c.employeeId}-${c.request.id}`}>
                                  <strong>{c.employeeName}</strong> ({c.categoryLabel}) — {formatTimeOffPeriodBR(c.overlapStart, c.overlapEnd)}
                                </li>
                              ))}
                            </ul>
                            <p className="text-[10px] opacity-80 pl-6">
                              Este aviso é informativo; você ainda pode aprovar ou recusar a solicitação normalmente.
                            </p>
                          </div>
                        );
                      })()}

                    {/* JUSTIFICATIVA OU SITUAÇÃO DO REGISTRO */}
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold font-mono tracking-wider uppercase text-[#f89847] flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>
                          {selectedDetailOccurrence.type === 'Falta Não Justificada'
                            ? 'SITUAÇÃO DO REGISTRO DE PONTO'
                            : 'JUSTIFICATIVA DO COLABORADOR'}
                        </span>
                      </label>
                      <div className={`p-4 rounded-2xl border text-xs leading-relaxed whitespace-pre-wrap ${
                        isDark 
                          ? 'bg-[#0e0f12] border-white/10 text-slate-200' 
                          : 'bg-slate-50 border-slate-200 text-slate-800'
                      }`}>
                        {selectedDetailOccurrence.reason || (
                          selectedDetailOccurrence.type === 'Falta Não Justificada'
                            ? 'Turno encerrado há mais de 24 horas sem registro de ponto e sem envio de atestado/justificativa pelo colaborador.'
                            : 'Nenhuma justificativa detalhada foi fornecida.'
                        )}
                      </div>
                    </div>

                    {/* Comprovante / Anexo */}
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold font-mono tracking-wider uppercase text-slate-400 block">
                        COMPROVANTE / DOCUMENTO ANEXO
                      </label>
                      {selectedDetailOccurrence.documentUrl && 
                       selectedDetailOccurrence.documentUrl.trim() !== '' &&
                       selectedDetailOccurrence.documentUrl !== 'null' &&
                       selectedDetailOccurrence.documentUrl !== 'undefined' ? (
                        <div className="flex items-center justify-between p-3 rounded-xl border border-[#f89847]/30 bg-[#f89847]/10">
                          <div className="flex items-center gap-2">
                            <Paperclip className="w-4 h-4 text-[#f89847]" />
                            <span className="text-xs font-mono font-bold text-[#f89847]">
                              {selectedDetailOccurrence.documentName || 'Comprovante'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => openDocumentSafe(selectedDetailOccurrence.documentUrl, selectedDetailOccurrence.documentName)}
                            className="text-xs font-bold text-white bg-[#f89847] hover:bg-[#ff601f] px-3 py-1 rounded-lg transition-all cursor-pointer shadow-xs"
                          >
                            Abrir Anexo
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400 italic">
                          Sem comprovante anexado
                        </p>
                      )}
                    </div>

                    {/* Observação / Feedback para o Colaborador */}
                    <div className="space-y-1.5 pt-1">
                      <label className="text-[10px] font-bold font-mono tracking-wider uppercase text-slate-400 block">
                        OBSERVAÇÃO / FEEDBACK DO GESTOR
                      </label>
                      {isRh ? (
                        <div
                          className={`w-full p-3 rounded-xl border text-xs ${
                            isDark
                              ? 'bg-[#0e0f12] border-white/10 text-slate-300'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {selectedDetailOccurrence.feedback || 'Nenhuma observação registrada pelo gestor.'}
                        </div>
                      ) : (
                        <textarea
                          rows={2}
                          value={selectedDetailOccurrence.feedback || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            handleUpdateFeedback(selectedDetailOccurrence.id, val);
                            setSelectedDetailOccurrence(prev => prev ? { ...prev, feedback: val } : null);
                          }}
                          placeholder="Insira uma observação ou orientação que o colaborador verá no portal dele..."
                          className={`w-full p-3 rounded-xl border text-xs outline-none transition-all resize-none ${
                            isDark 
                              ? 'bg-[#0e0f12] border-white/10 text-white placeholder:text-slate-600 focus:border-[#f89847]' 
                              : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-[#f89847]'
                          }`}
                        />
                      )}
                    </div>
                  </div>

                  {/* Footer com Ações */}
                  <div className={`p-4 sm:p-5 border-t flex items-center justify-between gap-3 ${
                    isDark ? 'border-white/10 bg-[#121318]' : 'border-slate-200 bg-slate-50'
                  }`}>
                    <button
                      type="button"
                      onClick={() => setSelectedDetailOccurrence(null)}
                      className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        isDark ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      Fechar
                    </button>

                    {selectedDetailOccurrence.status === 'Pendente' ? (
                      isRh ? (
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                            isDark
                              ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                          title="Homologação exclusiva do Gestor de Setor"
                        >
                          <Clock className="w-3.5 h-3.5 text-amber-500" />
                          <span>Aguardando Gestor</span>
                        </span>
                      ) : (
                      <div className="flex items-center gap-2">
                        {selectedDetailOccurrence.type === 'Falta Não Justificada' ? (
                          <button
                            type="button"
                            onClick={() => {
                              handleRejectOccurrence(selectedDetailOccurrence.id);
                              setSelectedDetailOccurrence(prev => prev ? { ...prev, status: 'Recusado / Falta', actionText: 'Desconto em Folha' } : null);
                            }}
                            className="px-4 py-2 rounded-xl border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
                          >
                            <XCircle className="w-4 h-4 text-rose-400" />
                            <span>Descontar Falta</span>
                          </button>
                        ) : selectedDetailOccurrence.type === 'Atraso de Entrada' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                handleRejectOccurrence(selectedDetailOccurrence.id);
                                setSelectedDetailOccurrence(prev => prev ? { ...prev, status: 'Recusado / Falta', actionText: 'Debitado' } : null);
                              }}
                              className="px-3.5 py-2 rounded-xl border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                            >
                              <XCircle className="w-4 h-4" />
                              <span>Debitar Atraso</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                handleApproveOccurrence(selectedDetailOccurrence.id);
                                setSelectedDetailOccurrence(prev => prev ? { ...prev, status: 'Aprovado', actionText: 'Abonado' } : null);
                              }}
                              className="px-4 py-2 rounded-xl font-bold text-xs text-white flex items-center gap-1.5 transition-all shadow-md cursor-pointer hover:scale-105 active:scale-95"
                              style={{ background: 'linear-gradient(135deg, #059669, #10b981)' }}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Abonar Atraso</span>
                            </button>
                          </>
                        ) : (selectedDetailOccurrence.type === 'Hora Extra' || selectedDetailOccurrence.type?.includes('Esquecimento')) ? (
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {selectedDetailOccurrence.type === 'Hora Extra' && (
                              <select
                                value={getSelectedOvertimeDestination(selectedDetailOccurrence)}
                                onChange={(e) =>
                                  setOvertimeDestinationByRowId(prev => ({
                                    ...prev,
                                    [selectedDetailOccurrence.id]: e.target.value as OvertimeDestination,
                                  }))
                                }
                                title="Destino da Hora Extra ao homologar — Banco de Horas (folga) ou Pagar em Folha (Seg–Sáb: +50% | Dom/Feriado: +100%)"
                                className={`px-2.5 py-2 rounded-xl text-xs font-bold border outline-none cursor-pointer ${
                                  isDark
                                    ? 'bg-[#0e0f12] border-[#282a33] text-white'
                                    : 'bg-white border-slate-300 text-slate-800'
                                }`}
                              >
                                <option value="banco_horas">Destino: Banco de Horas</option>
                                <option value="pagamento_50">Destino: Pagar em Folha (+50%)</option>
                                <option value="pagamento_100">Destino: Pagar em Folha (+100%)</option>
                              </select>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                handleRejectOccurrence(selectedDetailOccurrence.id);
                                setSelectedDetailOccurrence(prev => prev ? { ...prev, status: 'Recusado / Falta', actionText: 'Ajustado' } : null);
                              }}
                              title={selectedDetailOccurrence.type?.includes('Esquecimento') ? undefined : 'Usar somente em esquecimento de batida ou permanência particular (CLT Art. 4º §2º)'}
                              className="px-3.5 py-2 rounded-xl border border-amber-500/40 text-amber-400 hover:bg-amber-500/15 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                            >
                              <Clock className="w-4 h-4" />
                              <span>Ajustar Horário Contratual</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                const chosenDest = getSelectedOvertimeDestination(selectedDetailOccurrence);
                                handleApproveOccurrence(selectedDetailOccurrence.id);
                                setSelectedDetailOccurrence(prev => prev ? {
                                  ...prev,
                                  status: 'Aprovado',
                                  actionText: selectedDetailOccurrence.type === 'Hora Extra'
                                    ? formatOvertimeDestinationShort(chosenDest)
                                    : 'Homologado',
                                } : null);
                              }}
                              className="px-4 py-2 rounded-xl font-bold text-xs text-white flex items-center gap-1.5 transition-all shadow-md cursor-pointer hover:scale-105 active:scale-95"
                              style={{ background: 'linear-gradient(135deg, #059669, #10b981)' }}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>{selectedDetailOccurrence.type?.includes('Esquecimento') ? 'Homologar Esquecimento' : 'Homologar Hora Extra'}</span>
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                handleRejectOccurrence(selectedDetailOccurrence.id);
                                setSelectedDetailOccurrence(prev => prev ? { ...prev, status: 'Recusado / Falta', actionText: 'Recusado agora' } : null);
                              }}
                              className="px-3.5 py-2 rounded-xl border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
                            >
                              <XCircle className="w-4 h-4" />
                              <span>Recusar</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                handleApproveOccurrence(selectedDetailOccurrence.id);
                                setSelectedDetailOccurrence(prev => prev ? { ...prev, status: 'Aprovado', actionText: 'Homologado agora' } : null);
                              }}
                              className="px-4 py-2 rounded-xl font-bold text-xs text-white flex items-center gap-1.5 transition-all shadow-md cursor-pointer hover:scale-105 active:scale-95"
                              style={{ background: 'linear-gradient(135deg, #059669, #10b981)' }}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>Aprovar Solicitação</span>
                            </button>
                          </>
                        )}
                      </div>
                      )
                    ) : (
                      <span className="text-xs font-mono text-slate-400 italic">
                        Solicitação já processada ({selectedDetailOccurrence.status})
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Modal: Nova Solicitação / Lançar Falta */}
            {isNewOccurrenceModalOpen && (
              <div className="approvals-light-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
                <div 
                  className="approval-modal approvals-light-modal w-full max-w-lg rounded-2xl border border-white/10 p-6 space-y-4 shadow-2xl relative"
                  style={{ background: '#15161b' }}
                >
                  <div className="flex items-center justify-between pb-3 border-b border-white/10">
                    <div className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 rounded-full bg-[#e90045]" />
                      <h3 className="text-base font-bold text-white">Nova Solicitação / Lançar Falta</h3>
                    </div>
                    <button
                      onClick={() => setIsNewOccurrenceModalOpen(false)}
                      className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <form onSubmit={handleSaveNewOccurrence} className="space-y-3.5 text-xs">
                    <div>
                      <label className="block text-slate-400 mb-1 font-semibold">Colaborador</label>
                      <select
                        value={newOccurrenceForm.employeeId}
                        onChange={(e) => setNewOccurrenceForm({ ...newOccurrenceForm, employeeId: e.target.value })}
                        className="w-full px-3 py-2 bg-[#0e0f12] border border-[#282a33] rounded-xl text-white outline-none focus:border-[#ff601f]"
                      >
                        {employees.map(emp => (
                          <option key={emp.id} value={emp.id}>{emp.name} ({emp.role} - {emp.department})</option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-400 mb-1 font-semibold">Tipo da Ocorrência</label>
                        <select
                          value={newOccurrenceForm.type}
                          onChange={(e) => setNewOccurrenceForm({ ...newOccurrenceForm, type: e.target.value })}
                          className="w-full px-3 py-2 bg-[#0e0f12] border border-[#282a33] rounded-xl text-white outline-none focus:border-[#ff601f]"
                        >
                          <option value="Atestado Médico">Atestado Médico</option>
                          <option value="Troca de Turno">Troca de Turno</option>
                          <option value="Folga Compensatória">Folga Compensatória</option>
                          <option value="Falta Injustificada">Falta Injustificada</option>
                          <option value="Abono Especial">Abono Especial</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-slate-400 mb-1 font-semibold">Data / Período</label>
                        <input
                          type="text"
                          value={newOccurrenceForm.date}
                          onChange={(e) => setNewOccurrenceForm({ ...newOccurrenceForm, date: e.target.value })}
                          placeholder="Ex: 21/09/2026"
                          className="w-full px-3 py-2 bg-[#0e0f12] border border-[#282a33] rounded-xl text-white outline-none focus:border-[#ff601f]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-slate-400 mb-1 font-semibold">Motivo / Descrição</label>
                      <textarea
                        rows={2}
                        value={newOccurrenceForm.reason}
                        onChange={(e) => setNewOccurrenceForm({ ...newOccurrenceForm, reason: e.target.value })}
                        placeholder="Descreva o motivo informado pelo colaborador ou justificativa..."
                        className="w-full px-3 py-2 bg-[#0e0f12] border border-[#282a33] rounded-xl text-white outline-none focus:border-[#ff601f]"
                        required
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-400 mb-1 font-semibold">Comprovante / Anexo</label>
                        <input
                          type="text"
                          value={newOccurrenceForm.documentName}
                          onChange={(e) => setNewOccurrenceForm({ ...newOccurrenceForm, documentName: e.target.value })}
                          placeholder="Ex: atestado.pdf ou Não se aplica"
                          className="w-full px-3 py-2 bg-[#0e0f12] border border-[#282a33] rounded-xl text-white outline-none focus:border-[#ff601f]"
                        />
                      </div>

                      <div>
                        <label className="block text-slate-400 mb-1 font-semibold">Status Inicial</label>
                        <select
                          value={newOccurrenceForm.status}
                          onChange={(e) => setNewOccurrenceForm({ ...newOccurrenceForm, status: e.target.value as any })}
                          className="w-full px-3 py-2 bg-[#0e0f12] border border-[#282a33] rounded-xl text-white outline-none focus:border-[#ff601f]"
                        >
                          <option value="Pendente">Pendente</option>
                          <option value="Aprovado">Aprovado</option>
                          <option value="Falta Lançada">Falta Lançada</option>
                          <option value="Recusado / Falta">Recusado / Falta</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-slate-400 mb-1 font-semibold">Observação ou Feedback para o Colaborador</label>
                      <input
                        type="text"
                        value={newOccurrenceForm.feedback}
                        onChange={(e) => setNewOccurrenceForm({ ...newOccurrenceForm, feedback: e.target.value })}
                        placeholder="Observação ou feedback para o colaborador (opcional)..."
                        className="w-full px-3 py-2 bg-[#0e0f12] border border-[#282a33] rounded-xl text-white outline-none focus:border-[#ff601f]"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => setIsNewOccurrenceModalOpen(false)}
                        className="px-4 py-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/5 transition-colors font-semibold"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="px-5 py-2 rounded-xl text-white font-bold transition-all shadow-md cursor-pointer hover:scale-105"
                        style={{ background: 'linear-gradient(90deg, #e90045 0%, #ff601f 100%)' }}
                      >
                        Salvar Registro
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
            </>
            )}

          </div>
        );
      })()}

      {/* ─── TAB 3: RELATÓRIO DE BANCO DE HORAS & HE ─── */}
      {activeTab === 'relatorios' && (
        <div className="attendance-report space-y-6 animate-in fade-in duration-200 relative">
          
          {/* Efeito Glow de Fundo */}
          <div 
            className="attendance-report-glow absolute -top-12 right-0 w-[500px] h-[350px] pointer-events-none rounded-full"
            style={{
              background: 'radial-gradient(circle, rgba(245, 146, 66, 0.16) 0%, rgba(159, 36, 60, 0.12) 45%, transparent 75%)',
              filter: 'blur(90px)',
              zIndex: 0,
            }}
          />

          {/* Hero Banner Focado em Banco de Horas & Hora Extra */}
          <div 
            className={`approvals-hero attendance-report-hero rounded-3xl p-6 sm:p-8 border shadow-2xl relative overflow-hidden transition-all duration-300 ${
              isDark ? 'border-white/10' : 'border-slate-200'
            }`}
            style={{ 
              backgroundColor: isDark ? '#111216' : '#ffffff',
              boxShadow: isDark ? '0 20px 50px rgba(0,0,0,0.6)' : '0 10px 30px rgba(0,0,0,0.06)'
            }}
          >
            <div 
              className="attendance-report-hero-glow absolute -top-1/2 -right-10 w-[55%] h-[200%] pointer-events-none"
              style={{
                background: isDark
                  ? 'radial-gradient(circle at 60% 50%, rgba(245, 146, 66, 0.24) 0%, rgba(100, 12, 30, 0.22) 45%, transparent 75%)'
                  : 'radial-gradient(circle at 60% 50%, rgba(245, 146, 66, 0.12) 0%, rgba(100, 12, 30, 0.08) 45%, transparent 75%)',
                filter: 'blur(60px)',
              }}
            />

            <div className="attendance-report-hero-content relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="max-w-xl space-y-2">
                <div className={`attendance-report-eyebrow inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                  isDark ? 'text-slate-300 border-white/10 bg-white/5' : 'text-slate-600 border-slate-200 bg-slate-100'
                }`}>
                  <span className="w-3.5 h-0.5 rounded-full" style={{ background: 'linear-gradient(90deg, #640C1E, #9F243C, #F59242)' }} />
                  <span>GESTÃO DE JORNADA &amp; SALDOS CLT</span>
                </div>
                <h1 className={`attendance-report-title text-2xl sm:text-3xl font-black tracking-tight leading-tight ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}>
                  Relatório de{' '}
                  <span style={{
                    background: isDark 
                      ? 'linear-gradient(90deg, #F9DE97 0%, #F59242 52%, #9F243C 100%)' 
                      : 'linear-gradient(90deg, #640C1E 0%, #9F243C 52%, #F59242 100%)',
                    WebkitBackgroundClip: 'text',
                    WebkitTextFillColor: 'transparent',
                    backgroundClip: 'text'
                  }}>
                    Banco de Horas &amp; HE
                  </span>
                </h1>
                <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Extrato consolidado de créditos, débitos, compensações por folga, fechamento para folha e vencimentos CLT.
                </p>
              </div>

              <div className="relative z-10 flex flex-wrap items-center gap-3 shrink-0">
                <button
                  onClick={() => handleOpenExportModal('time_bank')}
                  className="attendance-report-export px-5 py-2.5 font-bold text-xs rounded-full text-white flex items-center gap-2 shadow-lg hover:scale-105 active:scale-95 transition-all cursor-pointer"
                  style={{ 
                    background: 'linear-gradient(90deg, #640C1E 0%, #9F243C 55%, #F59242 100%)',
                    boxShadow: '0 4px 18px rgba(100, 12, 30, 0.30)'
                  }}
                >
                  <Download className="w-4 h-4" /> Exportar Relatório CSV
                </button>
              </div>
            </div>
          </div>

          <ManagerTimeBankPanel
            employees={employees}
            shifts={shifts}
            requests={requests}
            justifications={justifications}
            timeBankMovements={timeBankMovements}
            activeEmployee={activeEmployee}
            groupMetaByManagerId={groupMetaByManagerId}
            subTeams={subTeams}
            isDark={isDark}
            isRh={isRh}
            onCreateManualMovement={isRh ? undefined : onCreateTimeBankMovement}
            onNavigateToApprovals={onNavigateToApprovals}
          />
        </div>
      )}

      {/* ─── TAB 4: LEMBRETES & TAREFAS (OCULTO PARA RH) ─── */}
      {!isRh && activeTab === 'tarefas' && (() => {
        const filteredReminders = reminders.filter((rem) => {
          // Ocultar automaticamente lembretes com mais de 60 dias
          const cutoff60 = toLocalDateString(addDaysLocal(new Date(), -60));
          const remDateISO = normalizeDateToISO(rem.date);
          if (remDateISO && remDateISO < cutoff60) return false;

          if (reminderFilterType !== 'all' && rem.type !== reminderFilterType) return false;
          if (reminderCollaboratorFilter !== 'all') {
            if (!rem.assignedEmployeeIds || !rem.assignedEmployeeIds.includes(reminderCollaboratorFilter)) {
              return false;
            }
          }
          if (reminderSearch.trim()) {
            const q = reminderSearch.toLowerCase();
            const matchesAssigned = rem.assignedEmployeeIds?.some(empId => {
              const emp = allAssignablePeople.find(e => e.id === empId);
              return emp && (
                (emp.name || '').toLowerCase().includes(q) ||
                (emp.role || '').toLowerCase().includes(q) ||
                (emp.department || '').toLowerCase().includes(q)
              );
            });
            return (
              rem.title.toLowerCase().includes(q) ||
              rem.description.toLowerCase().includes(q) ||
              rem.tag.toLowerCase().includes(q) ||
              (rem.assigneeName && rem.assigneeName.toLowerCase().includes(q)) ||
              Boolean(matchesAssigned)
            );
          }
          return true;
        });

        const getTypeBadge = (type: string) => {
          switch (type) {
            case 'reuniao':
              return {
                label: 'Reunião',
                dotColor: '#7c5cbf',
                accentColor: '#7c5cbf',
                bg: 'rgba(124, 92, 191, 0.10)',
                border: 'rgba(124, 92, 191, 0.22)',
                text: '#b49de0'
              };
            case 'plantao':
              return {
                label: 'Plantão',
                dotColor: '#b58e1a',
                accentColor: '#b58e1a',
                bg: 'rgba(181, 142, 26, 0.10)',
                border: 'rgba(181, 142, 26, 0.22)',
                text: '#d4a832'
              };
            case 'treinamento':
              return {
                label: 'Treinamento',
                dotColor: '#2d7fa8',
                accentColor: '#2d7fa8',
                bg: 'rgba(45, 127, 168, 0.10)',
                border: 'rgba(45, 127, 168, 0.22)',
                text: '#6db8d8'
              };
            default:
              return {
                label: 'Atividade',
                dotColor: '#c0541a',
                accentColor: '#c0541a',
                bg: 'rgba(192, 84, 26, 0.10)',
                border: 'rgba(192, 84, 26, 0.22)',
                text: '#d97c44'
              };
          }
        };

        return (
          <div className="approvals-page reminders-page w-full space-y-6 animate-in fade-in duration-200 relative">
            
            {/* Efeito Glow de Fundo suave */}
            <div 
              className="reminders-background-glow absolute -top-12 right-0 w-[500px] h-[350px] pointer-events-none rounded-full"
              style={{
                background: 'radial-gradient(circle, rgba(245, 146, 66, 0.10) 0%, rgba(159, 36, 60, 0.07) 45%, transparent 75%)',
                filter: 'blur(90px)',
                zIndex: 0,
              }}
            />

            {/* Hero Banner (Suporta Dark e Light) */}
            <div 
              className={`approvals-hero reminders-hero rounded-3xl p-6 sm:p-8 border shadow-2xl relative overflow-hidden ${
                isDark ? 'border-white/10' : 'border-slate-200'
              }`}
              style={{ 
                backgroundColor: isDark ? '#111216' : '#ffffff',
                boxShadow: isDark ? '0 20px 50px rgba(0,0,0,0.6)' : '0 10px 30px rgba(0,0,0,0.06)'
              }}
            >
              {/* Feixe quente suavizado */}
              <div 
                className="reminders-hero-flare absolute -top-1/2 -right-10 w-[55%] h-[200%] pointer-events-none"
                style={{
                  background: isDark
                    ? 'radial-gradient(circle at 60% 50%, rgba(245, 146, 66, 0.16) 0%, rgba(100, 12, 30, 0.18) 45%, transparent 75%)'
                    : 'radial-gradient(circle at 60% 50%, rgba(245, 146, 66, 0.12) 0%, rgba(100, 12, 30, 0.08) 45%, transparent 75%)',
                  filter: 'blur(60px)',
                }}
              />

              <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="max-w-2xl space-y-2">
                  <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                    isDark ? 'text-slate-300 border-white/10 bg-white/5' : 'text-slate-600 border-slate-200 bg-slate-100'
                  }`}>
                    <span className="w-3.5 h-0.5 rounded-full" style={{ background: 'linear-gradient(90deg, #640c1e, #9F243C, #F59242)' }} />
                    <span>GESTÃO OPERACIONAL & ROTINA</span>
                  </div>
                  <h1 className={`reminders-title text-2xl sm:text-3xl font-black tracking-tight leading-tight ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}>
                    Lembretes e{' '}
                    <span className={`reminders-title-highlight inline-block bg-clip-text text-transparent ${
                      isDark
                        ? 'bg-gradient-to-r from-[#F9DE97] via-[#F59242] to-[#9F243C]'
                        : 'bg-gradient-to-r from-[#640C1E] via-[#9F243C] to-[#F59242]'
                    }`} style={{
                      WebkitBackgroundClip: 'text',
                      backgroundClip: 'text',
                      WebkitTextFillColor: 'transparent',
                      color: 'transparent'
                    }}>
                      Tarefas
                    </span>
                  </h1>
                  <p className={`reminders-description text-xs sm:text-sm leading-relaxed ${
                    isDark ? 'text-slate-400' : 'text-slate-600 font-medium'
                  }`}>
                    Organize reuniões operacionais, controle prazos de publicação de escalas e monitore tarefas de alinhamento com a equipe em tempo real.
                  </p>
                </div>

                <div className="relative z-10 flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    onClick={handleOpenNewReminderModal}
                    className="reminders-primary-button px-5 py-2.5 font-bold text-xs rounded-full text-white flex items-center gap-2 shadow-lg transition-all hover:scale-105 active:scale-95 cursor-pointer"
                    style={{ 
                      background: 'linear-gradient(90deg, #640c1e 0%, #9F243C 56%, #F59242 100%)',
                      boxShadow: '0 4px 18px rgba(100, 12, 30, 0.35)'
                    }}
                  >
                    <Plus className="w-4 h-4" /> Novo Lembrete / Tarefa
                  </button>
                </div>
              </div>
            </div>

                        {/* Aviso de Retenção de 60 Dias em Lembretes */}
            <div className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-xs relative z-10 ${
              isDark ? 'bg-amber-950/20 border-amber-500/20 text-slate-300' : 'bg-amber-50/80 border-amber-200 text-amber-900'
            }`}>
              <div className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-[#F59242] shrink-0" />
                <span>
                  <strong>Política de Retenção de 60 Dias:</strong> Lembretes anteriores a 60 dias são automaticamente ocultados/expurgados. Você também pode excluir lembretes individualmente a qualquer momento.
                </span>
              </div>
              <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-[#F59242]/10 text-[#F59242] font-bold border border-[#F59242]/20 shrink-0 hidden sm:inline-block">
                Expiração 60d
              </span>
            </div>

            {/* Filter Bar (Suporta Dark e Light) */}
            <div 
              className={`approval-filter-bar reminders-filter-bar p-3.5 sm:p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 relative z-10 ${
                isDark ? 'border-[#282a33]' : 'border-slate-200 shadow-xs'
              }`} 
              style={{ background: isDark ? '#15161b' : '#ffffff' }}
            >
              {/* Search */}
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className={`reminders-search-icon w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 ${
                  isDark ? 'text-slate-500' : 'text-slate-400'
                }`} />
                <input
                  type="text"
                  value={reminderSearch}
                  onChange={(e) => setReminderSearch(e.target.value)}
                  placeholder="Buscar tarefas por título, pauta, tag ou colaborador..."
                  className={`reminders-search-input w-full pl-9 pr-3 py-2 text-xs rounded-full outline-none transition-colors border ${
                    isDark ? 'text-white placeholder:text-slate-500' : 'text-slate-900 placeholder:text-slate-400'
                  }`}
                  style={{ 
                    background: isDark ? '#0e0f12' : '#f8fafc', 
                    border: isDark ? '1px solid #282a33' : '1px solid #e2e8f0' 
                  }}
                />
              </div>

              {/* Type Filter Pills */}
              <div className={`reminders-type-filter flex items-center gap-1 p-1 rounded-full border overflow-x-auto custom-scrollbar ${
                isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-100 border-slate-200'
              }`}>
                {[
                  { id: 'all', label: 'Todos os Tipos' },
                  { id: 'reuniao', label: 'Reuniões' },
                  { id: 'atividade', label: 'Atividades' },
                  { id: 'plantao', label: 'Plantões' },
                  { id: 'treinamento', label: 'Treinamentos' },
                ].map((tab) => {
                  const isActive = reminderFilterType === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setReminderFilterType(tab.id)}
                      data-active={isActive ? 'true' : 'false'}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'shadow-md'
                          : isDark
                          ? 'text-slate-300 hover:text-white hover:bg-white/5'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                      }`}
                      style={
                        isActive
                          ? {
                              backgroundColor: 'var(--brand-primary)',
                              color: 'var(--brand-on-primary)',
                            }
                          : undefined
                      }
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Filter by allocated collaborator */}
              <div className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full border ${
                isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-100 border-slate-200'
              }`}>
                <Users className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-[#F59242]' : 'text-[#96183c]'}`} />
                <select
                  value={reminderCollaboratorFilter}
                  onChange={(e) => setReminderCollaboratorFilter(e.target.value)}
                  className={`bg-transparent text-xs font-semibold outline-none cursor-pointer pr-1 ${
                    isDark ? 'text-slate-200' : 'text-slate-800'
                  }`}
                  style={{ colorScheme: isDark ? 'dark' : 'light' }}
                >
                  <option value="all" className={isDark ? 'bg-[#15161b] text-white' : 'bg-white text-slate-900'}>
                    Todos os Responsáveis
                  </option>
                  {allAssignablePeople.map((emp) => (
                    <option key={emp.id} value={emp.id} className={isDark ? 'bg-[#15161b] text-white' : 'bg-white text-slate-900'}>
                      {emp.name} ({emp.department})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Grid de Cards de Tarefas (Identidade Visual Dark e Light) */}
            {filteredReminders.length === 0 ? (
              <div className={`reminders-empty-state flex flex-col items-center justify-center py-16 text-center border border-dashed rounded-3xl relative z-10 ${
                isDark ? 'border-[#282a33] bg-[#15161b]' : 'border-slate-300 bg-white shadow-xs'
              }`}>
                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center mb-3 ${
                  isDark ? 'bg-white/5' : 'bg-slate-100'
                }`}>
                  <Sparkles className={`w-6 h-6 ${isDark ? 'text-slate-500' : 'text-slate-400'}`} />
                </div>
                <h3 className={`font-bold text-sm ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  Nenhum lembrete ou tarefa encontrado
                </h3>
                <p className={`text-xs mt-1 max-w-sm ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>
                  {reminderSearch || reminderCollaboratorFilter !== 'all' 
                    ? 'Tente ajustar sua busca ou limpar os filtros de colaboradores.' 
                    : 'Clique em "Novo Lembrete / Tarefa" para criar seu primeiro compromisso.'}
                </p>
              </div>
            ) : (
              <div className="reminders-grid grid grid-cols-1 md:grid-cols-2 gap-4 relative z-10">
                {filteredReminders.map((rem, remIdx) => {
                  const badge = getTypeBadge(rem.type);
                  const brandAccentPalette = [
                    'var(--brand-primary)',
                    'var(--brand-accent)',
                    'var(--brand-secondary)',
                    'color-mix(in srgb, var(--brand-primary) 55%, var(--brand-accent))',
                  ];
                  const cardBrandColor = brandAccentPalette[remIdx % brandAccentPalette.length];
                  const allocatedPeople = (rem.assignedEmployeeIds || [])
                    .map(id => allAssignablePeople.find(p => p.id === id))
                    .filter(Boolean) as Employee[];

                  return (
                    <div
                      key={rem.id}
                      className={`reminders-task-card group relative rounded-2xl p-5 border transition-all duration-200 flex flex-col justify-between overflow-hidden ${
                        rem.completed
                          ? isDark ? 'bg-[#15161b]/60 border-[#282a33]/60 opacity-75 hover:opacity-100' : 'bg-slate-50/80 border-slate-200 opacity-75 hover:opacity-100'
                          : isDark ? 'bg-[#15161b] border-[#282a33] hover:border-white/20' : 'bg-white border-slate-200 shadow-sm hover:border-slate-300 hover:shadow-md'
                      }`}
                      data-reminder-type={rem.type}
                      style={{ 
                        boxShadow: isDark ? '0 4px 16px rgba(0,0,0,0.35)' : '0 2px 10px rgba(0,0,0,0.04)',
                        borderLeft: rem.completed ? undefined : `3px solid ${cardBrandColor}`,
                      }}
                    >
                      {/* Top Header: Badge, Tag & Actions */}
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2">
                          <span
                            className="reminder-type-badge inline-flex items-center gap-1.5 text-[10px] font-bold font-mono px-2.5 py-0.5 rounded-full uppercase tracking-wider"
                            data-reminder-type={rem.type}
                            style={{
                              background: `color-mix(in srgb, ${cardBrandColor} 14%, transparent)`,
                              color: isDark ? `color-mix(in srgb, ${cardBrandColor} 78%, white)` : cardBrandColor,
                              border: `1px solid color-mix(in srgb, ${cardBrandColor} 32%, transparent)`,
                            }}
                          >
                            <span 
                              className="w-1.5 h-1.5 rounded-full" 
                              style={{ background: cardBrandColor }} 
                            />
                            {badge.label}
                          </span>
                          <span className={`reminder-tag text-[11px] font-mono px-2.5 py-0.5 rounded-lg border ${
                            isDark ? 'text-slate-400 bg-[#0e0f12] border-[#282a33]' : 'text-slate-600 bg-slate-100 border-slate-200'
                          }`}>
                            #{rem.tag}
                          </span>
                        </div>

                        {/* Actions: Toggle Complete, Edit & Delete */}
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={async () => {
                              const newStatus = !rem.completed;
                              setReminders(prev => prev.map(r => r.id === rem.id ? { ...r, completed: newStatus } : r));
                              await toggleCompletedSupabase(rem.id, rem.completed);
                            }}
                            title={rem.completed ? "Marcar como pendente" : "Marcar como concluída"}
                            data-completed={rem.completed ? 'true' : 'false'}
                            className={`reminders-complete-button p-1.5 rounded-lg transition-colors cursor-pointer ${
                              rem.completed
                                ? isDark
                                  ? 'text-emerald-400 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30'
                                  : 'text-emerald-700 bg-emerald-100 hover:bg-emerald-200 border border-emerald-300'
                                : isDark
                                ? 'text-slate-400 hover:text-emerald-400 hover:bg-white/5 border border-white/5'
                                : 'text-slate-400 hover:text-emerald-600 hover:bg-slate-100 border border-slate-200'
                            }`}
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleOpenEditReminderModal(rem)}
                            title="Editar lembrete / alocar pessoas"
                            className={`reminders-edit-button p-1.5 rounded-lg transition-colors cursor-pointer border ${
                              isDark
                                ? 'text-slate-400 hover:text-[#F59242] hover:bg-white/5 border-transparent hover:border-[#F59242]/20'
                                : 'text-slate-400 hover:text-[#9F243C] hover:bg-slate-100 border-transparent hover:border-slate-300'
                            }`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={async (e) => {
                              e.stopPropagation();
                              if (window.confirm(`Deseja realmente excluir o lembrete individual "${rem.title}"? Esta ação é definitiva.`)) {
                                setReminders(prev => prev.filter(r => r.id !== rem.id));
                                await deleteReminderSupabase(rem.id);
                                showPolishedToast({
                                  id: `del-rem-${rem.id}`,
                                  title: 'Lembrete Excluído',
                                  description: `O lembrete "${rem.title}" foi excluído com sucesso.`,
                                  rimVariant: 'destructive',
                                });
                              }
                            }}
                            title="Excluir este lembrete individualmente"
                            className={`reminders-delete-button p-1.5 rounded-lg transition-colors cursor-pointer border ${
                              isDark
                                ? 'text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 border-transparent hover:border-rose-500/25'
                                : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 border-transparent hover:border-rose-300'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Content: Title & Description */}
                      <div className="space-y-1.5 mb-2">
                        <h3 className={`reminders-task-title font-bold text-sm tracking-tight leading-snug transition-colors ${
                          rem.completed ? 'text-slate-400 line-through' : isDark ? 'text-white group-hover:text-slate-200' : 'text-slate-900 group-hover:text-slate-700'
                        }`}>
                          {rem.title}
                        </h3>
                        <p className={`reminders-task-description text-xs leading-relaxed line-clamp-2 ${
                          isDark ? 'text-slate-400' : 'text-slate-600'
                        }`}>
                          {rem.description}
                        </p>
                      </div>

                      {/* Allocated Collaborators Banner */}
                      <div className={`my-2.5 p-2 rounded-xl border flex items-center justify-between gap-2.5 ${
                        isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-50 border-slate-200'
                      }`}>
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {allocatedPeople.length > 0 ? (
                            <div className="flex items-center shrink-0">
                              <div className="flex -space-x-1.5 overflow-hidden">
                                {allocatedPeople.slice(0, 3).map((person, idx) => (
                                  <img
                                    key={person.id || idx}
                                    src={person.avatar}
                                    alt={person.name}
                                    title={`${person.name} • ${person.role} (${person.department})`}
                                    className={`inline-block w-6 h-6 rounded-full ring-2 object-cover ${
                                      isDark ? 'ring-[#15161b]' : 'ring-white'
                                    }`}
                                  />
                                ))}
                              </div>
                              {allocatedPeople.length > 3 && (
                                <span className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold font-mono ${
                                  isDark ? 'bg-white/10 text-slate-300' : 'bg-slate-200 text-slate-700'
                                }`}>
                                  +{allocatedPeople.length - 3}
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                              isDark ? 'bg-white/5 border-white/10 text-slate-400' : 'bg-slate-200 border-slate-300 text-slate-600'
                            }`}>
                              <Users className="w-3 h-3" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <span className={`text-[9px] uppercase font-bold tracking-wider block font-mono ${
                              isDark ? 'text-slate-400' : 'text-slate-500'
                            }`}>
                              {allocatedPeople.length === 1 
                                ? 'Pessoa Alocada' 
                                : allocatedPeople.length > 1 
                                ? `${allocatedPeople.length} Pessoas Alocadas` 
                                : 'Equipe / Responsáveis'}
                            </span>
                            <span 
                              className={`font-medium truncate block text-xs ${
                                isDark ? 'text-white' : 'text-slate-900'
                              }`} 
                              title={allocatedPeople.length > 0 ? allocatedPeople.map(p => p.name).join(', ') : rem.assigneeName || 'Equipe Geral'}
                            >
                              {allocatedPeople.length > 0 
                                ? allocatedPeople.map(p => p.name).join(', ') 
                                : (rem.assigneeName || 'Equipe Geral')}
                            </span>
                          </div>
                        </div>

                        {allocatedPeople.length > 0 ? (
                          <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-md font-mono border ${
                            isDark ? 'text-[#F9DE97] bg-[#F59242]/10 border-[#F59242]/20' : 'text-amber-800 bg-amber-50 border-amber-200'
                          }`}>
                            {allocatedPeople.length === 1 ? '1 alocado' : `${allocatedPeople.length} alocados`}
                          </span>
                        ) : (
                          <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-md font-mono border ${
                            isDark ? 'text-slate-400 bg-white/5 border-white/10' : 'text-slate-600 bg-slate-200 border-slate-300'
                          }`}>
                            Geral
                          </span>
                        )}
                      </div>

                      {/* Footer Row: Date, Time & Meeting Link */}
                      <div className={`pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs ${
                        isDark ? 'border-white/5' : 'border-slate-100'
                      }`}>
                        <div className={`flex items-center gap-2 font-mono ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                          <div className={`reminder-meta-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${
                            isDark ? 'bg-[#0e0f12] border-[#282a33] text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'
                          }`}>
                            <Calendar className={`reminder-meta-icon w-3.5 h-3.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
                            <span>{formatDateBR(rem.date)}</span>
                          </div>
                          <div className={`reminder-meta-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${
                            isDark ? 'bg-[#0e0f12] border-[#282a33] text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'
                          }`}>
                            <Clock className={`reminder-meta-icon w-3.5 h-3.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
                            <span>{rem.time}</span>
                          </div>
                        </div>

                        {rem.link && sanitizeSafeUrl(rem.link, { fallback: '' }) ? (
                          <a
                            href={sanitizeSafeUrl(rem.link)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="reminder-call-button px-3.5 py-1.5 rounded-xl font-bold text-[11px] flex items-center gap-1.5 transition-all hover:opacity-80 shadow-sm text-white"
                            style={{
                              background: '#1d5c42',
                              border: '1px solid rgba(16,185,129,0.25)',
                            }}
                          >
                            <Video className="w-3.5 h-3.5" />
                            <span>Acessar Chamada</span>
                          </a>
                        ) : (
                          <span className={`text-[11px] font-mono ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>
                            {rem.tag}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Modal para Novo Lembrete / Tarefa ou Edição com Alocação de Pessoas */}
            {isNewReminderModalOpen && (
              <div
                className="reminders-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs overflow-y-auto"
                onClick={() => {
                  setIsNewReminderModalOpen(false);
                  setEditingReminderId(null);
                }}
              >
                <div
                  className={`reminders-modal relative w-full max-w-xl max-h-[90vh] rounded-3xl border shadow-2xl p-6 overflow-hidden flex flex-col space-y-4 my-auto ${
                    isDark ? 'border-white/10 bg-[#15161b] text-white' : 'border-slate-200 bg-white text-slate-900'
                  }`}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Modal Header */}
                  <div className={`flex items-center justify-between pb-3 border-b shrink-0 ${
                    isDark ? 'border-white/10' : 'border-slate-200'
                  }`}>
                    <div className="flex items-center gap-2.5">
                      <div className="w-2.5 h-2.5 rounded-full bg-[#F59242]" />
                      <h3 className={`text-base font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                        {editingReminderId ? 'Editar Lembrete / Tarefa' : 'Criar Novo Lembrete / Tarefa'}
                      </h3>
                    </div>
                    <button
                      onClick={() => {
                        setIsNewReminderModalOpen(false);
                        setEditingReminderId(null);
                      }}
                      className={`reminders-modal-close w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                        isDark ? 'text-slate-400 hover:text-white hover:bg-white/10' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Modal Form Scrollable */}
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newReminderData.title.trim()) return;

                      const assignedNames = newReminderData.assignedEmployeeIds
                        .map(id => allAssignablePeople.find(p => p.id === id)?.name)
                        .filter(Boolean) as string[];

                      const computedAssigneeName = assignedNames.length > 0 
                        ? assignedNames.join(', ') 
                        : 'Equipe Geral';

                      const reminderPayload: Partial<ReminderItem> = {
                        type: newReminderData.type,
                        tag: newReminderData.tag.trim() || 'Geral',
                        title: newReminderData.title.trim(),
                        description: newReminderData.description.trim() || 'Sem descrição adicional.',
                        date: newReminderData.date,
                        time: newReminderData.time,
                        link: newReminderData.link.trim() || undefined,
                        assignedEmployeeIds: newReminderData.assignedEmployeeIds,
                        assigneeName: computedAssigneeName,
                      };

                      if (editingReminderId) {
                        const updated = await updateReminderSupabase(editingReminderId, reminderPayload);
                        setReminders(prev => prev.map(r => r.id === editingReminderId ? {
                          ...r,
                          ...(updated || reminderPayload)
                        } : r));
                      } else {
                        const created = await createReminderSupabase(
                          {
                            ...reminderPayload,
                            completed: false,
                          },
                          {
                            creatorId: activeEmployee?.id,
                            companyId: activeEmployee?.companyId
                          }
                        );
                        if (created) {
                          setReminders(prev => [created, ...prev]);
                        } else {
                          setReminders(prev => [
                            {
                              id: `rem-${Date.now()}`,
                              type: newReminderData.type,
                              tag: newReminderData.tag.trim() || 'Geral',
                              title: newReminderData.title.trim(),
                              description: newReminderData.description.trim() || 'Sem descrição adicional.',
                              date: newReminderData.date,
                              time: newReminderData.time,
                              link: newReminderData.link.trim() || undefined,
                              assignedEmployeeIds: newReminderData.assignedEmployeeIds,
                              assigneeName: computedAssigneeName,
                              completed: false,
                            },
                            ...prev
                          ]);
                        }
                      }

                      setIsNewReminderModalOpen(false);
                      setEditingReminderId(null);
                    }}
                    className="space-y-4 text-xs overflow-y-auto pr-1 flex-1"
                  >
                    <div>
                      <label className={`text-xs font-semibold block mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                        TÍTULO DO COMPROMISSO
                      </label>
                      <input
                        type="text"
                        required
                        value={newReminderData.title}
                        onChange={(e) => setNewReminderData({ ...newReminderData, title: e.target.value })}
                        placeholder="Ex: Alinhamento de Metas Mensais"
                        className={`w-full px-3.5 py-2.5 rounded-xl text-xs outline-none focus:border-[#F59242] transition-colors border ${
                          isDark ? 'bg-[#0e0f12] border-[#282a33] text-white placeholder:text-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                        }`}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className={`text-xs font-semibold block mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                          TIPO
                        </label>
                        <select
                          value={newReminderData.type}
                          onChange={(e) => setNewReminderData({ ...newReminderData, type: e.target.value as any })}
                          className={`w-full px-3 py-2.5 rounded-xl text-xs outline-none focus:border-[#F59242] cursor-pointer border ${
                            isDark ? 'bg-[#0e0f12] border-[#282a33] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                          }`}
                          style={{ colorScheme: isDark ? 'dark' : 'light' }}
                        >
                          <option value="atividade" className={isDark ? 'bg-[#15161b] text-white' : 'bg-white text-slate-900'}>Atividade Operacional</option>
                          <option value="reuniao" className={isDark ? 'bg-[#15161b] text-white' : 'bg-white text-slate-900'}>Reunião de Equipe</option>
                          <option value="plantao" className={isDark ? 'bg-[#15161b] text-white' : 'bg-white text-slate-900'}>Plantão / Sobreaviso</option>
                          <option value="treinamento" className={isDark ? 'bg-[#15161b] text-white' : 'bg-white text-slate-900'}>Treinamento / Onboarding</option>
                        </select>
                      </div>

                      <div>
                        <label className={`text-xs font-semibold block mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                          TAG / PROJETO
                        </label>
                        <input
                          type="text"
                          value={newReminderData.tag}
                          onChange={(e) => setNewReminderData({ ...newReminderData, tag: e.target.value })}
                          placeholder="Ex: Gestão, Suporte, Metas"
                          className={`w-full px-3 py-2.5 rounded-xl text-xs outline-none focus:border-[#F59242] transition-colors border ${
                            isDark ? 'bg-[#0e0f12] border-[#282a33] text-white placeholder:text-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                          }`}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className={`text-xs font-semibold block mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                          DATA
                        </label>
                        <input
                          type="date"
                          value={newReminderData.date}
                          onChange={(e) => setNewReminderData({ ...newReminderData, date: e.target.value })}
                          className={`w-full px-3 py-2.5 rounded-xl text-xs outline-none focus:border-[#F59242] cursor-pointer border ${
                            isDark ? 'bg-[#0e0f12] border-[#282a33] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                          }`}
                          style={{ colorScheme: isDark ? 'dark' : 'light' }}
                        />
                      </div>

                      <div>
                        <label className={`text-xs font-semibold block mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                          HORÁRIO
                        </label>
                        <input
                          type="time"
                          value={newReminderData.time}
                          onChange={(e) => setNewReminderData({ ...newReminderData, time: e.target.value })}
                          className={`w-full px-3 py-2.5 rounded-xl text-xs outline-none focus:border-[#F59242] cursor-pointer border ${
                            isDark ? 'bg-[#0e0f12] border-[#282a33] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                          }`}
                          style={{ colorScheme: isDark ? 'dark' : 'light' }}
                        />
                      </div>
                    </div>

                    {/* ALOCAR PESSOAS / COLABORADORES RESPONSÁVEIS */}
                    <div className={`rounded-2xl border p-3.5 space-y-3 ${
                      isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <Users className={`w-4 h-4 ${isDark ? 'text-[#F59242]' : 'text-[#9F243C]'}`} />
                          <div>
                            <span className={`text-xs font-bold block ${isDark ? 'text-white' : 'text-slate-900'}`}>
                              ALOCAR PESSOAS PARA A TAREFA
                            </span>
                            <span className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                              Selecione uma ou mais pessoas da equipe
                            </span>
                          </div>
                        </div>

                        {/* Quick Selection Actions */}
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              setNewReminderData(prev => ({
                                ...prev,
                                assignedEmployeeIds: allAssignablePeople.map(p => p.id)
                              }));
                            }}
                            className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                              isDark ? 'bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white' : 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                            }`}
                          >
                            Selecionar Todos
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNewReminderData(prev => ({
                                ...prev,
                                assignedEmployeeIds: []
                              }));
                            }}
                            className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                              isDark ? 'bg-white/5 hover:bg-white/10 text-slate-400 hover:text-rose-400' : 'bg-slate-200 hover:bg-slate-300 text-slate-500 hover:text-rose-600'
                            }`}
                          >
                            Limpar
                          </button>
                        </div>
                      </div>

                      {/* Mini Search inside modal */}
                      <div className="relative">
                        <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${
                          isDark ? 'text-slate-500' : 'text-slate-400'
                        }`} />
                        <input
                          type="text"
                          value={collaboratorSearchInModal}
                          onChange={(e) => setCollaboratorSearchInModal(e.target.value)}
                          placeholder="Buscar colaborador por nome, cargo ou setor..."
                          className={`w-full pl-8 pr-3 py-1.5 rounded-lg text-xs outline-none focus:border-[#F59242] transition-colors border ${
                            isDark ? 'bg-[#15161b] border-[#282a33] text-white placeholder:text-slate-500' : 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400'
                          }`}
                        />
                      </div>

                      {/* Selected Chips */}
                      {newReminderData.assignedEmployeeIds.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {newReminderData.assignedEmployeeIds.map(id => {
                            const person = allAssignablePeople.find(p => p.id === id);
                            if (!person) return null;
                            return (
                              <span
                                key={id}
                                className={`inline-flex items-center gap-1.5 pl-1.5 pr-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                  isDark ? 'bg-[#F59242]/15 border-[#F59242]/30 text-amber-200' : 'bg-amber-50 border-amber-300 text-amber-900'
                                }`}
                              >
                                <img
                                  src={person.avatar}
                                  alt={person.name}
                                  className="w-4 h-4 rounded-full object-cover"
                                />
                                <span>{person.name}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNewReminderData(prev => ({
                                      ...prev,
                                      assignedEmployeeIds: prev.assignedEmployeeIds.filter(item => item !== id)
                                    }));
                                  }}
                                  className="hover:opacity-75 transition-opacity cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {/* Collaborator Grid / List */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                        {allAssignablePeople
                          .filter(p => {
                            if (!collaboratorSearchInModal.trim()) return true;
                            const query = collaboratorSearchInModal.toLowerCase();
                            return (
                              (p.name || '').toLowerCase().includes(query) ||
                              (p.role || '').toLowerCase().includes(query) ||
                              (p.department || '').toLowerCase().includes(query)
                            );
                          })
                          .map((person) => {
                            const isSelected = newReminderData.assignedEmployeeIds.includes(person.id);
                            return (
                              <div
                                key={person.id}
                                onClick={() => {
                                  setNewReminderData(prev => {
                                    const exists = prev.assignedEmployeeIds.includes(person.id);
                                    return {
                                      ...prev,
                                      assignedEmployeeIds: exists
                                        ? prev.assignedEmployeeIds.filter(id => id !== person.id)
                                        : [...prev.assignedEmployeeIds, person.id]
                                    };
                                  });
                                }}
                                className={`p-2 rounded-xl border flex items-center gap-2.5 transition-all cursor-pointer select-none ${
                                  isSelected
                                    ? isDark ? 'bg-[#F59242]/15 border-[#F59242] shadow-sm' : 'bg-amber-50 border-amber-400 shadow-xs'
                                    : isDark ? 'bg-[#15161b] border-[#282a33] hover:border-white/20' : 'bg-white border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                <div className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                  isSelected
                                    ? 'bg-[#F59242] border-[#F59242] text-black font-bold'
                                    : isDark ? 'border-slate-600 bg-black/40' : 'border-slate-300 bg-white'
                                }`}>
                                  {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                                </div>

                                <img
                                  src={person.avatar}
                                  alt={person.name}
                                  className="w-7 h-7 rounded-full object-cover ring-1 ring-white/10 shrink-0"
                                />

                                <div className="min-w-0 flex-1">
                                  <span className={`block font-semibold text-xs truncate ${
                                    isSelected ? (isDark ? 'text-white' : 'text-slate-900 font-bold') : (isDark ? 'text-slate-200' : 'text-slate-800')
                                  }`}>
                                    {person.name}
                                  </span>
                                  <span className={`block text-[10px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                    {person.role} • {person.department}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                      </div>

                      <div className={`flex items-center justify-between text-[11px] pt-1 font-mono ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}>
                        <span>
                          {newReminderData.assignedEmployeeIds.length === 0
                            ? 'Nenhuma pessoa alocada (será atribuído à Equipe Geral)'
                            : `${newReminderData.assignedEmployeeIds.length} pessoa(s) alocada(s)`}
                        </span>
                      </div>
                    </div>

                    <div>
                      <label className={`text-xs font-semibold block mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                        LINK DE VÍDEO (OPCIONAL)
                      </label>
                      <input
                        type="url"
                        value={newReminderData.link}
                        onChange={(e) => setNewReminderData({ ...newReminderData, link: e.target.value })}
                        placeholder="https://meet.google.com/..."
                        className={`w-full px-3.5 py-2.5 rounded-xl text-xs outline-none focus:border-[#F59242] transition-colors border ${
                          isDark ? 'bg-[#0e0f12] border-[#282a33] text-white placeholder:text-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                        }`}
                      />
                    </div>

                    <div>
                      <label className={`text-xs font-semibold block mb-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                        DESCRIÇÃO / PAUTA
                      </label>
                      <textarea
                        rows={2}
                        value={newReminderData.description}
                        onChange={(e) => setNewReminderData({ ...newReminderData, description: e.target.value })}
                        placeholder="Descreva detalhes ou orientações para a equipe..."
                        className={`w-full px-3.5 py-2 rounded-xl text-xs outline-none focus:border-[#F59242] transition-colors resize-none border ${
                          isDark ? 'bg-[#0e0f12] border-[#282a33] text-white placeholder:text-slate-500' : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                        }`}
                      />
                    </div>

                    {/* Modal Footer Buttons */}
                    <div className={`flex items-center justify-end gap-3 pt-3 border-t shrink-0 ${
                      isDark ? 'border-white/10' : 'border-slate-200'
                    }`}>
                      <button
                        type="button"
                        onClick={() => {
                          setIsNewReminderModalOpen(false);
                          setEditingReminderId(null);
                        }}
                        className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                          isDark ? 'text-slate-400 hover:text-white hover:bg-white/5' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                        }`}
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="px-5 py-2 rounded-xl text-xs font-bold text-white transition-all shadow-md hover:scale-105 cursor-pointer"
                        style={{
                          background: 'linear-gradient(90deg, #640c1e 0%, #9F243C 58%, #F59242 100%)',
                          boxShadow: '0 4px 18px rgba(100, 12, 30, 0.35)'
                        }}
                      >
                        {editingReminderId ? 'Salvar Alterações' : 'Salvar Compromisso'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* ─── TAB 5: CHAT EQUIPE (ESTILO EXATO DO GESTOR COM BACKEND SUPABASE) ─── */}
      {activeTab === 'chat' && (() => {
        const quickSuggestions = [
          '📅 Alinhamento sobre a escala do fim de semana',
          '⚡ Aviso urgente de cobertura de plantão',
          '✅ Horários confirmados e ponto conferido',
          '❓ Solicitação de ajuste de turno',
        ];

        return (
          <div className="approvals-page w-full animate-in fade-in duration-200 relative">
            {/* Main Chat Workspace Container */}
            <div 
              className={`chat-workspace rounded-3xl border overflow-hidden shadow-2xl relative z-10 grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] min-h-[660px] transition-all ${
                isDark 
                  ? 'border-[#282a33] bg-[#111216]' 
                  : 'border-[#E8DCCB] bg-white shadow-xl'
              }`}
            >
              {/* Left Channel & Presence Column */}
              <aside className={`hidden lg:flex flex-col border-r p-4 justify-between transition-all ${
                isDark 
                  ? 'border-[#282a33] bg-[#15161b]/95' 
                  : 'border-[#E8DCCB] bg-[#FFFDF8]'
              }`}>
                <div className="space-y-4">
                  {/* Channels section */}
                  <div>
                    <div className="flex items-center justify-between px-2 mb-2">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-[10px] font-black uppercase tracking-wider ${
                          isDark ? 'text-slate-500' : 'text-slate-400'
                        }`}>
                          Canais da Equipe
                        </span>
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                          isDark ? 'bg-white/5 text-slate-400' : 'bg-slate-100 text-slate-600'
                        }`}>
                          {visibleTeamChannels.length}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsNewGroupModalOpen(true)}
                        className="px-2.5 py-1 rounded-lg text-[10px] font-bold text-white shadow-xs transition-all hover:scale-105 cursor-pointer flex items-center gap-1"
                        style={{ background: 'linear-gradient(135deg, #96183C, #F89847)' }}
                        title="Criar novo canal de equipe"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Novo</span>
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {visibleTeamChannels.length === 0 && (
                        <div className={`p-3 text-center text-[10px] italic rounded-xl border border-dashed ${
                          isDark ? 'border-white/10 text-slate-500' : 'border-slate-200 text-slate-400'
                        }`}>
                          Nenhum grupo criado ainda. Clique em "+ Novo" para criar um grupo.
                        </div>
                      )}
                      {visibleTeamChannels.map((chan) => {
                        const isCurrent = activeChatMode === 'channel' && activeChatChannel === chan.id;
                        return (
                          <div
                            key={chan.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              setActiveChatMode('channel');
                              setActiveChatChannel(chan.id);
                            }}
                            className={`group/chan relative w-full text-left p-3 rounded-2xl transition-all cursor-pointer border flex items-start gap-3 ${
                              isCurrent
                                ? 'border-[#F59242]/40 shadow-lg'
                                : isDark
                                  ? 'border-transparent hover:bg-white/5 text-slate-400 hover:text-white'
                                  : 'border-transparent hover:bg-slate-100 text-slate-600 hover:text-slate-900'
                            }`}
                            style={isCurrent ? {
                              background: 'linear-gradient(135deg, rgba(100, 12, 30, 0.45) 0%, rgba(159, 36, 60, 0.35) 60%, rgba(245, 146, 66, 0.20) 100%)',
                              boxShadow: '0 8px 24px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.08)'
                            } : {}}
                          >
                            <div 
                              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 overflow-hidden ${
                                isCurrent 
                                  ? 'text-white' 
                                  : isDark ? 'text-slate-400 bg-white/5' : 'text-slate-500 bg-slate-100'
                              }`}
                              style={isCurrent && !chan.avatar ? { background: 'linear-gradient(135deg, #640C1E, #F59242)' } : {}}
                            >
                              {chan.avatar ? (
                                <img src={chan.avatar} alt={chan.name} className="w-full h-full object-cover" />
                              ) : (
                                <MessageSquare className="w-4 h-4" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <p className={`text-xs font-bold truncate ${
                                  isCurrent 
                                    ? isDark ? 'text-white font-black' : 'text-[#640C1E] font-black'
                                    : isDark ? 'text-slate-300' : 'text-slate-700'
                                }`}>
                                  #{chan.name}
                                </p>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handlePromptDeleteGroup(chan);
                                    }}
                                    className="p-1 rounded-lg hover:bg-rose-500/25 text-slate-400 hover:text-rose-400 transition-colors opacity-70 hover:opacity-100 cursor-pointer"
                                    title={`Excluir canal #${chan.name}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              <p className={`text-[10px] truncate mt-0.5 ${
                                isDark ? 'text-slate-400' : 'text-slate-500'
                              }`}>
                                <span
                                  className={`inline-block mr-1 px-1 py-px rounded text-[8.5px] font-black uppercase tracking-wide align-middle ${
                                    isPublicCompanyChannel(chan)
                                      ? isDark ? 'bg-emerald-500/15 text-emerald-300' : 'bg-emerald-50 text-emerald-700'
                                      : isDark ? 'bg-white/10 text-slate-300' : 'bg-slate-200 text-slate-600'
                                  }`}
                                  title={isPublicCompanyChannel(chan) ? 'Canal público da empresa' : 'Grupo restrito: somente integrantes incluídos'}
                                >
                                  {isPublicCompanyChannel(chan) ? 'Público' : 'Restrito'}
                                </span>
                                {chan.desc}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Equipe Conectada (Privado 1 a 1) */}
                  <div className={`pt-2 border-t ${
                    isDark ? 'border-[#282a33]/60' : 'border-[#E8DCCB]'
                  }`}>
                    <div className="px-2 mb-2">
                      <span className={`text-[10px] font-black uppercase tracking-wider ${
                        isDark ? 'text-slate-500' : 'text-slate-400'
                      }`}>
                        Equipe Conectada (Privado)
                      </span>
                    </div>

                      {directEmployees.length === 0 ? (
                        <div className={`p-3 text-center text-[10px] italic rounded-xl border border-dashed ${
                          isDark ? 'border-white/10 text-slate-500' : 'border-slate-200 text-slate-400'
                        }`}>
                          Nenhum outro integrante cadastrado nesta empresa ainda.
                        </div>
                      ) : (
                        directEmployees.map((emp) => {
                          const isSelected = activeChatMode === 'direct' && selectedDirectEmployeeId === emp.id;
                          return (
                            <button
                              key={emp.id}
                              type="button"
                              onClick={() => {
                                setActiveChatMode('direct');
                                setSelectedDirectEmployeeId(emp.id);
                              }}
                              className={`w-full text-left flex items-center gap-2.5 p-2 rounded-xl transition-all cursor-pointer border ${
                                isSelected
                                  ? 'border-[#F59242] shadow-md'
                                  : isDark ? 'border-transparent hover:bg-white/5' : 'border-transparent hover:bg-slate-100'
                              }`}
                              style={isSelected ? {
                                background: 'linear-gradient(135deg, rgba(100, 12, 30, 0.40) 0%, rgba(245, 146, 66, 0.16) 100%)',
                              } : {}}
                            >
                              <div className="relative shrink-0">
                                <img
                                  src={emp.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80'}
                                  alt={emp.name}
                                  className={`w-7 h-7 rounded-full object-cover ${
                                    isSelected ? 'ring-2 ring-[#F59242]' : isDark ? 'ring-1 ring-white/10' : 'ring-1 ring-slate-200'
                                  }`}
                                />
                                <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 ${
                                  isDark ? 'border-[#15161b]' : 'border-white'
                                }`} />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-1">
                                  <p className={`text-[11px] font-bold truncate ${
                                    isSelected ? 'text-white' : isDark ? 'text-slate-200' : 'text-slate-800'
                                  }`}>
                                    {emp.name}
                                  </p>
                                  {isSelected && (
                                    <span className="px-1.5 py-0.2 rounded text-[8px] font-black uppercase tracking-wider bg-[#F59242] text-black shrink-0">
                                      PRIVADO
                                    </span>
                                  )}
                                </div>
                                <p className={`text-[9px] truncate ${
                                  isDark ? 'text-slate-400' : 'text-slate-500'
                                }`}>
                                  {emp.role} • {emp.department}
                                </p>
                              </div>
                            </button>
                          );
                        })
                      )}
                  </div>
                </div>
              </aside>

              {/* Main Chat Conversation Column */}
              <div 
                className="flex flex-col min-w-0" 
                style={{ 
                  background: isDark 
                    ? 'radial-gradient(circle at 95% 5%, rgba(245, 146, 66, 0.08) 0%, transparent 40%), radial-gradient(circle at 70% 0%, rgba(100, 12, 30, 0.08) 0%, transparent 35%), #0e0f12' 
                    : '#FCFAF5'
                }}
              >
                {/* Conversation Header */}
                <div className={`px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3 backdrop-blur-xs transition-all ${
                  isDark ? 'border-[#282a33] bg-[#111216]/90' : 'border-[#E8DCCB] bg-[#FFFDF8]'
                }`}>
                  <div className="flex items-center gap-3">
                    {activeChatMode === 'direct' ? (
                      <div className="relative shrink-0">
                        <img 
                          src={selectedDirectEmployee?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80'}
                          alt={selectedDirectEmployee?.name}
                          className="w-10 h-10 rounded-full object-cover ring-2 ring-[#F59242]"
                        />
                        <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#111216]" />
                      </div>
                    ) : activeChannelInfo ? (
                      <button
                        type="button"
                        onClick={() => {
                          setChannelToEditAvatar(activeChannelInfo);
                          managerActiveGroupAvatarInputRef.current?.click();
                        }}
                        title="Clique para alterar a imagem do grupo"
                        className="group/av relative w-10 h-10 rounded-xl flex items-center justify-center text-white shadow-md shrink-0 overflow-hidden cursor-pointer"
                        style={!activeChannelInfo.avatar ? { background: 'linear-gradient(135deg, #640C1E, #F59242)' } : {}}
                      >
                        {activeChannelInfo.avatar ? (
                          <img src={activeChannelInfo.avatar} alt={activeChannelInfo.name} className="w-full h-full object-cover" />
                        ) : (
                          <MessageSquare className="w-5 h-5" />
                        )}
                        <span className="absolute inset-0 bg-black/55 opacity-0 group-hover/av:opacity-100 transition-opacity flex items-center justify-center">
                          <ImageIcon className="w-4 h-4 text-white" />
                        </span>
                      </button>
                    ) : (
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-white shadow-md shrink-0"
                        style={{ background: 'linear-gradient(135deg, #640C1E, #F59242)' }}
                      >
                        <MessageSquare className="w-5 h-5" />
                      </div>
                    )}
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className={`text-sm font-black ${isDark ? 'text-white' : 'text-[#640C1E]'}`}>
                          {activeChatMode === 'direct' 
                            ? `Chat Privado: ${selectedDirectEmployee?.name || 'Selecione um contato'}` 
                            : activeChannelInfo ? `#${activeChannelInfo.name}` : 'Nenhum grupo ativo'}
                        </h2>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      ref={managerActiveGroupAvatarInputRef}
                      accept=".png,.jpg,.jpeg,.webp,.gif"
                      onChange={handleUpdateExistingChannelAvatar}
                      className="hidden"
                    />
                    {activeChatMode === 'channel' && activeChannelInfo && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setChannelToEditAvatar(activeChannelInfo);
                            managerActiveGroupAvatarInputRef.current?.click();
                          }}
                          className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                            isDark
                              ? 'border-white/15 text-slate-300 hover:bg-white/10 hover:text-white'
                              : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                          title={`Alterar imagem do canal #${activeChannelInfo.name}`}
                        >
                          <ImageIcon className="w-3.5 h-3.5 text-[#F59242]" />
                          <span className="hidden sm:inline">Foto do Grupo</span>
                        </button>
                      <button
                        type="button"
                        onClick={() => handlePromptDeleteGroup(activeChannelInfo)}
                        className="px-2.5 py-1.5 rounded-xl border border-rose-500/30 text-[11px] font-bold text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-all flex items-center gap-1.5 cursor-pointer"
                        title={`Excluir canal #${activeChannelInfo.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Excluir Grupo</span>
                      </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Messages Feed */}
                <div ref={chatMessagesContainerRef} className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-4 min-h-[380px] max-h-[520px]">
                  <div className="flex items-center gap-3">
                    <div className={`h-px flex-1 ${isDark ? 'bg-[#282a33]' : 'bg-[#E8DCCB]'}`} />
                    <span className={`text-[10px] font-black uppercase tracking-widest ${
                      isDark ? 'text-slate-500' : 'text-slate-400'
                    }`}>
                      Mensagens de Hoje
                    </span>
                    <div className={`h-px flex-1 ${isDark ? 'bg-[#282a33]' : 'bg-[#E8DCCB]'}`} />
                  </div>

                  {chatLoading && chatMessages.length === 0 ? (
                    <div className="text-center py-12 text-slate-500 text-xs">
                      Carregando mensagens em tempo real...
                    </div>
                  ) : chatMessages.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                      <MessageSquare className="w-8 h-8 text-slate-600 mb-2 opacity-40" />
                      <p className="text-xs text-slate-400">Nenhuma mensagem neste canal ainda.</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {activeChatMode === 'direct'
                          ? `Envie uma mensagem direta para ${selectedDirectEmployee?.name || 'um colaborador'}.`
                          : activeChannelInfo
                            ? `Envie a primeira mensagem no canal #${activeChannelInfo.name}!`
                            : 'Clique em "+ Novo" na barra lateral para criar seu primeiro grupo com a equipe.'}
                      </p>
                    </div>
                  ) : (
                    chatMessages.map((msg) => {
                      const isMe = msg.sender_id === activeEmployee?.id;
                      const isManagerRole = msg.sender_role?.toUpperCase().includes('GESTOR') || msg.sender_role?.toUpperCase().includes('GERENTE') || msg.sender_role?.toUpperCase().includes('RH');
                      const timeStr = msg.created_at
                        ? new Date(msg.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
                        : 'Agora';
                      const parsed = parseChatMessage(msg.text, msg.attachment);
                      const isEditingThis = editingManagerMsgId === msg.id;

                      return (
                        <div
                          key={msg.id}
                          className={`group/mmsg flex items-start gap-3 ${isMe ? 'flex-row-reverse text-right' : 'flex-row text-left'}`}
                        >
                          <div className="relative shrink-0">
                            <img
                              src={msg.sender_avatar || (isManagerRole ? 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80' : 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80')}
                              alt={msg.sender_name}
                              className={`w-9 h-9 rounded-2xl object-cover ${
                                isMe ? 'ring-2 ring-[#F59242]' : isDark ? 'ring-1 ring-white/10' : 'ring-1 ring-slate-200'
                              }`}
                            />
                            {!isMe && (
                              <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 ${
                                isDark ? 'border-[#0e0f12]' : 'border-white'
                              }`} />
                            )}
                          </div>

                          <div className={`max-w-[75%] space-y-1 ${isMe ? 'text-right' : ''}`}>
                            <div className={`flex items-center gap-1.5 text-[10px] text-slate-500 px-1 ${isMe ? 'justify-end' : 'justify-start'}`}>
                              <strong className={`font-bold ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                                {msg.sender_name}
                              </strong>
                              <span className="text-slate-400">•</span>
                              <span className={isMe ? 'text-[#F59242] font-semibold' : isDark ? 'text-slate-400' : 'text-slate-500'}>
                                {msg.sender_role}
                              </span>
                              <span className="text-slate-400">•</span>
                              <span className="font-mono text-slate-400">{timeStr}</span>
                              {!isEditingThis && (
                                <span className="inline-flex items-center gap-1 opacity-80 sm:opacity-0 sm:group-hover/mmsg:opacity-100 transition-opacity ml-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReplyingToManagerMsg({
                                        id: msg.id,
                                        sender_name: msg.sender_name,
                                        text: parsed.text || (parsed.attachment ? '📷 Imagem anexada' : 'Mensagem'),
                                      });
                                    }}
                                    className={`p-1 rounded transition-colors cursor-pointer ${
                                      isDark ? 'hover:bg-white/10 text-slate-400 hover:text-white' : 'hover:bg-slate-200 text-slate-500 hover:text-slate-900'
                                    }`}
                                    title="Responder esta mensagem"
                                  >
                                    <Reply className="w-3 h-3" />
                                  </button>
                                  {isMe && !msg.id.startsWith('temp-') && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingManagerMsgId(msg.id);
                                          setEditingManagerMsgText(parsed.text || '');
                                        }}
                                        className={`p-1 rounded transition-colors cursor-pointer ${
                                          isDark ? 'hover:bg-white/10 text-slate-400 hover:text-white' : 'hover:bg-slate-200 text-slate-500 hover:text-slate-900'
                                        }`}
                                        title="Editar mensagem"
                                      >
                                        <Edit2 className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteManagerOwnMessage(msg.id)}
                                        className={`p-1 rounded transition-colors cursor-pointer ${
                                          isDark ? 'hover:bg-rose-500/20 text-slate-400 hover:text-rose-400' : 'hover:bg-rose-100 text-slate-500 hover:text-rose-600'
                                        }`}
                                        title="Excluir mensagem"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    </>
                                  )}
                                </span>
                              )}
                            </div>

                            <div
                              data-chat-bubble={isMe ? 'own' : 'other'}
                              className={`inline-block p-3.5 text-xs leading-relaxed text-left rounded-2xl shadow-lg break-words ${isMe ? 'chat-bubble-own' : 'chat-bubble-other'}`}
                              style={isMe ? {
                                background: 'linear-gradient(135deg, #640C1E 0%, #9F243C 100%)',
                                color: '#F9DE97',
                                borderRadius: '18px 4px 18px 18px',
                                boxShadow: '0 10px 24px rgba(100, 12, 30, 0.25)',
                                border: '1px solid rgba(255, 255, 255, 0.12)'
                              } : {
                                background: isDark ? '#1b1d24' : '#ffffff',
                                color: isDark ? '#e2e8f0' : '#1e293b',
                                border: isDark ? '1px solid #282a33' : '1px solid #E8DCCB',
                                borderRadius: '4px 18px 18px 18px',
                                boxShadow: isDark ? '0 8px 20px rgba(0, 0, 0, 0.25)' : '0 4px 12px rgba(0, 0, 0, 0.05)'
                              }}
                            >
                              {parsed.replyTo && (
                                <div
                                  className={`mb-2 px-2.5 py-1.5 rounded-lg border-l-2 text-[10px] leading-snug ${
                                    isMe
                                      ? 'chat-bubble-own-reply bg-black/25 border-[#F59242] text-[#F9DE97]/90'
                                      : isDark
                                        ? 'bg-black/30 border-[#F59242] text-slate-300'
                                        : 'bg-slate-100 border-[#96183c] text-slate-600'
                                  }`}
                                >
                                  <span className="font-extrabold block opacity-95">
                                    {parsed.replyTo.sender_name}
                                  </span>
                                  <span className="line-clamp-2 opacity-80 break-words">
                                    {parsed.replyTo.text}
                                  </span>
                                </div>
                              )}
                              {isEditingThis ? (
                                <div className="space-y-2 min-w-[220px]">
                                  <input
                                    type="text"
                                    value={editingManagerMsgText}
                                    onChange={(e) => setEditingManagerMsgText(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleSaveManagerEditMessage(msg.id);
                                      } else if (e.key === 'Escape') {
                                        setEditingManagerMsgId(null);
                                        setEditingManagerMsgText('');
                                      }
                                    }}
                                    autoFocus
                                    className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-black/30 text-white border border-white/30 outline-none"
                                  />
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingManagerMsgId(null);
                                        setEditingManagerMsgText('');
                                      }}
                                      className="chat-bubble-edit-cancel px-2 py-0.5 rounded text-[10px] font-bold bg-black/25 hover:bg-black/40 text-white cursor-pointer"
                                    >
                                      Cancelar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSaveManagerEditMessage(msg.id)}
                                      className="px-2.5 py-0.5 rounded text-[10px] font-bold bg-[#F59242] text-black hover:brightness-110 flex items-center gap-1 cursor-pointer"
                                    >
                                      <Check className="w-3 h-3" />
                                      Salvar
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                parsed.text && (
                                  <p className="leading-relaxed">{parsed.text}</p>
                                )
                              )}

                              {/* Anexo de Imagem Salvo no Banco */}
                              {parsed.attachment && parsed.attachment.type === 'image' && (
                                <div className="mt-2">
                                  <div 
                                    className="relative group/img rounded-xl overflow-hidden border border-black/15 dark:border-white/15 cursor-pointer max-w-[260px] shadow-sm bg-black/20"
                                    onClick={() => setManagerPreviewModalImage({ url: parsed.attachment!.url, name: parsed.attachment!.name })}
                                    title="Clique para ampliar a imagem"
                                  >
                                    <img
                                      src={sanitizeSafeUrl(parsed.attachment.url, { allowDataImage: true, allowBlob: true })}
                                      alt={parsed.attachment.name}
                                      className="w-full max-h-52 object-cover group-hover/img:scale-102 transition-transform duration-200"
                                      loading="lazy"
                                    />
                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white">
                                      <span className="p-1.5 rounded-lg bg-black/60 hover:bg-black/80">
                                        <Eye className="w-3.5 h-3.5" />
                                      </span>
                                      <a
                                        href={sanitizeSafeUrl(parsed.attachment.url, { allowDataImage: true, allowBlob: true })}
                                        download={parsed.attachment.name}
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        className="p-1.5 rounded-lg bg-black/60 hover:bg-black/80"
                                        title="Baixar imagem"
                                      >
                                        <Download className="w-3.5 h-3.5" />
                                      </a>
                                    </div>
                                    <div className="px-2.5 py-1 bg-black/60 backdrop-blur-xs text-[9px] text-white/90 flex items-center justify-between">
                                      <span className="truncate max-w-[150px]">{parsed.attachment.name}</span>
                                      {parsed.attachment.size && <span className="opacity-80">{parsed.attachment.size}</span>}
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatMessagesEndRef} />
                </div>

                {/* Quick Suggestion Chips */}
                <div className={`px-4 py-2 border-t flex items-center gap-2 overflow-x-auto scrollbar-none ${
                  isDark ? 'bg-[#111216] border-[#282a33]' : 'bg-[#FFFDF8] border-[#E8DCCB]'
                }`}>
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider shrink-0 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-[#F59242]" /> Sugestões:
                  </span>
                  {quickSuggestions.map((sug, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setNewChatInput(sug)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border transition-all whitespace-nowrap cursor-pointer shrink-0 ${
                        isDark 
                          ? 'bg-[#15161b] hover:bg-[#1f222c] border-[#282a33] text-slate-300 hover:text-white' 
                          : 'bg-white hover:bg-slate-100 border-[#E8DCCB] text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      {sug}
                    </button>
                  ))}
                </div>

                {/* Banner de Mensagem Sendo Respondida */}
                {replyingToManagerMsg && (
                  <div className={`px-4 py-2 border-t flex items-center justify-between gap-2 text-xs transition-colors shrink-0 ${
                    !isDark ? 'bg-slate-100 border-[#E8DCCB] text-slate-800' : 'bg-[#111216] border-[#282a33] text-slate-200'
                  }`}>
                    <div className="flex items-center gap-2 min-w-0 border-l-2 border-[#F59242] pl-2.5">
                      <Reply className="w-3.5 h-3.5 text-[#F59242] shrink-0" />
                      <div className="min-w-0">
                        <p className="font-bold text-[10px] text-[#F59242] truncate">
                          Respondendo a {replyingToManagerMsg.sender_name}
                        </p>
                        <p className="text-[11px] opacity-80 truncate max-w-[420px]">
                          {replyingToManagerMsg.text}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyingToManagerMsg(null)}
                      className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                      title="Cancelar resposta"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Banner de Preview do Anexo Pendente do Gestor */}
                {pendingManagerAttachment && (
                  <div className={`px-4 py-2 border-t flex items-center justify-between gap-2 text-xs transition-colors shrink-0 ${
                    !isDark ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-amber-500/10 border-amber-500/20 text-amber-200'
                  }`}>
                    <div className="flex items-center gap-2 min-w-0">
                      <img 
                        src={pendingManagerAttachment.url} 
                        alt="Preview do anexo" 
                        className="w-9 h-9 rounded-lg object-cover border border-amber-500/30 shrink-0 shadow-xs" 
                      />
                      <div className="min-w-0">
                        <p className="font-bold truncate text-[11px] text-amber-400">{pendingManagerAttachment.name}</p>
                        <p className="text-[9px] opacity-75">{pendingManagerAttachment.size || 'Imagem pronta para envio'}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingManagerAttachment(null)}
                      className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 opacity-70 hover:opacity-100 cursor-pointer"
                      title="Remover anexo"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Barra de Emojis Rápidos */}
                {isManagerEmojiPickerOpen && (
                  <div className={`px-4 py-2 border-t flex flex-wrap items-center gap-1.5 shrink-0 ${
                    isDark ? 'bg-[#111216] border-[#282a33]' : 'bg-[#FFFDF8] border-[#E8DCCB]'
                  }`}>
                    {CHAT_COMMON_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setNewChatInput(prev => prev + emoji)}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-base hover:bg-black/10 dark:hover:bg-white/10 transition-transform hover:scale-115 cursor-pointer"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}

                {/* Input Area */}
                <form
                  onSubmit={handleSendMessage}
                  className={`p-3 sm:p-4 border-t flex items-center gap-2 ${
                    isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-[#FFFDF8] border-[#E8DCCB]'
                  }`}
                >
                  {/* Input oculto para anexar arquivos */}
                  <input
                    type="file"
                    ref={managerFileInputRef}
                    accept=".png,.jpg,.jpeg,.webp,.gif"
                    onChange={handleManagerFileSelect}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => managerFileInputRef.current?.click()}
                    disabled={isAttachingManager}
                    aria-label="Anexar arquivo ou comprovante"
                    className={`p-2 rounded-xl transition-colors cursor-pointer ${
                      pendingManagerAttachment
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                        : isDark ? 'text-slate-400 hover:text-white hover:bg-white/5' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                    title="Anexar imagem ou documento"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsManagerEmojiPickerOpen(prev => !prev)}
                    aria-label="Inserir emoji"
                    className={`p-2 rounded-xl transition-colors cursor-pointer ${
                      isManagerEmojiPickerOpen
                        ? 'bg-[#F59242]/20 text-[#F59242] border border-[#F59242]/30'
                        : isDark ? 'text-slate-400 hover:text-white hover:bg-white/5' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                    title="Inserir emoji"
                  >
                    <Smile className="w-4 h-4" />
                  </button>

                  <input
                    id="chat-main-input"
                    type="text"
                    value={newChatInput}
                    onChange={(e) => setNewChatInput(e.target.value)}
                    disabled={activeChatMode === 'channel' && !activeChannelInfo}
                    placeholder={
                      pendingManagerAttachment
                        ? 'Adicionar legenda para a imagem (opcional)...'
                        : activeChatMode === 'direct'
                          ? `Mensagem privada para ${selectedDirectEmployee?.name || 'Colaborador'}...`
                          : activeChannelInfo
                            ? `Mensagem no canal #${activeChannelInfo.name}...`
                            : 'Crie ou selecione um grupo para enviar mensagens...'
                    }
                    className={`flex-1 border rounded-xl px-3.5 py-2.5 text-xs outline-none transition-all ${
                      isDark 
                        ? 'bg-[#0e0f12] border-[#282a33] text-white placeholder:text-slate-500 focus:border-[#F59242]/60' 
                        : 'bg-white border-[#E8DCCB] text-slate-900 placeholder:text-slate-400 focus:border-[#9F243C]'
                    }`}
                  />

                  <button
                    type="submit"
                    aria-label="Enviar mensagem"
                    disabled={(!newChatInput.trim() && !pendingManagerAttachment) || (activeChatMode === 'channel' && !activeChannelInfo)}
                    className="px-4 py-2.5 rounded-xl font-bold text-xs text-white flex items-center gap-1.5 shadow-md transition-all hover:scale-105 active:scale-95 disabled:opacity-40 disabled:hover:scale-100 cursor-pointer"
                    style={{
                      background: 'linear-gradient(90deg, #640C1E 0%, #9F243C 55%, #F59242 100%)',
                      boxShadow: '0 4px 16px rgba(100, 12, 30, 0.35)'
                    }}
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Enviar</span>
                  </button>
                </form>
              </div>
            </div>

            {/* Modal Novo Grupo da Equipe */}
            {isNewGroupModalOpen && (
              <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
                <div className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[90%] ${
                  isDark ? 'bg-[#161720] border-white/15 text-white' : 'bg-white border-slate-200 text-slate-800'
                }`}>
                  <div className="px-4 py-3.5 border-b flex items-center justify-between shrink-0" style={{ background: 'linear-gradient(135deg, #96183c, #f89642)' }}>
                    <div className="flex items-center gap-2 text-white">
                      <div className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center border border-white/30">
                        <Hash className="w-4 h-4 text-[#faf0ac]" />
                      </div>
                      <div>
                        <h4 className="font-extrabold text-xs leading-tight">Novo Grupo de Equipe</h4>
                        <p className="text-[10px] text-[#faf0ac]/90">Crie um canal corporativo no Supabase</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsNewGroupModalOpen(false)}
                      className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/15 transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <form onSubmit={handleCreateNewGroup} className="p-4 space-y-3 overflow-y-auto flex-1">
                    <div className="flex items-center gap-3">
                      <input
                        type="file"
                        ref={managerGroupAvatarInputRef}
                        accept=".png,.jpg,.jpeg,.webp,.gif"
                        onChange={handleManagerGroupAvatarSelect}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => managerGroupAvatarInputRef.current?.click()}
                        className={`w-14 h-14 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center shrink-0 overflow-hidden transition-all cursor-pointer relative group ${
                          isDark ? 'border-white/20 bg-white/5 hover:border-[#f89642]' : 'border-slate-300 bg-slate-100 hover:border-[#96183c]'
                        }`}
                        title="Selecionar imagem do grupo"
                      >
                        {newGroupAvatar ? (
                          <img src={newGroupAvatar} alt="Avatar do grupo" className="w-full h-full object-cover" />
                        ) : (
                          <>
                            <ImageIcon className="w-5 h-5 opacity-60" />
                            <span className="text-[8px] font-bold opacity-60 mt-0.5">Foto</span>
                          </>
                        )}
                      </button>
                      <div className="flex-1 min-w-0">
                        <label className="block text-[11px] font-bold mb-1 opacity-80">Nome do Grupo (#canal)</label>
                        <input
                          type="text"
                          value={newGroupName}
                          onChange={(e) => setNewGroupName(e.target.value)}
                          placeholder="ex: noturno, plantao-uti, vendas"
                          required
                          className={`w-full px-3 py-2 rounded-xl text-xs border outline-none ${
                            isDark ? 'bg-white/5 border-white/10 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                          }`}
                        />
                        {newGroupAvatar && (
                          <button
                            type="button"
                            onClick={() => setNewGroupAvatar('')}
                            className="text-[10px] text-rose-400 hover:underline mt-1 font-semibold cursor-pointer"
                          >
                            Remover imagem
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold mb-1 opacity-80">Descrição do Canal</label>
                      <input
                        type="text"
                        value={newGroupDesc}
                        onChange={(e) => setNewGroupDesc(e.target.value)}
                        placeholder="ex: Plantonistas do final de semana"
                        className={`w-full px-3 py-2 rounded-xl text-xs border outline-none ${
                          isDark ? 'bg-white/5 border-white/10 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold mb-1 opacity-80">Tag / Badge</label>
                      <select
                        value={newGroupBadge}
                        onChange={(e) => setNewGroupBadge(e.target.value)}
                        className={`w-full px-3 py-2 rounded-xl text-xs border outline-none cursor-pointer ${
                          isDark ? 'bg-[#1C1D26] border-white/10 text-white' : 'bg-slate-100 border-slate-300 text-slate-900'
                        }`}
                      >
                        <option value="Equipe">Equipe</option>
                        <option value="Plantão">Plantão</option>
                        <option value="Urgente">Urgente</option>
                        <option value="Setor">Setor</option>
                        <option value="Liderança">Liderança</option>
                      </select>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-bold opacity-80">Membros Participantes</label>
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedMemberIds.length === employees.length) {
                              setSelectedMemberIds([]);
                            } else {
                              setSelectedMemberIds(employees.map(e => e.id));
                            }
                          }}
                          className="text-[10px] text-[#f89642] hover:underline cursor-pointer font-bold"
                        >
                          {selectedMemberIds.length === employees.length ? 'Desmarcar todos' : 'Todos'}
                        </button>
                      </div>
                      <p className={`text-[10px] mb-1.5 leading-snug ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Somente você e os colaboradores marcados abaixo terão acesso a este grupo (o RH só vê se for marcado).
                      </p>
                      <div className="max-h-36 overflow-y-auto space-y-1 pr-1 border rounded-xl p-2 border-white/10">
                        {employees.map((emp) => {
                          const isChecked = selectedMemberIds.includes(emp.id);
                          return (
                            <label
                              key={emp.id}
                              className={`flex items-center gap-2.5 p-1.5 rounded-xl cursor-pointer text-xs transition-colors ${
                                isChecked ? (isDark ? 'bg-white/10' : 'bg-slate-200') : (isDark ? 'hover:bg-white/5' : 'hover:bg-slate-100')
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => {
                                  setSelectedMemberIds(prev => 
                                    prev.includes(emp.id) ? prev.filter(id => id !== emp.id) : [...prev, emp.id]
                                  );
                                }}
                                className="rounded accent-[#f89642] shrink-0"
                              />
                              <img
                                src={emp.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80'}
                                alt={emp.name}
                                className="w-6 h-6 rounded-full object-cover shrink-0 ring-1 ring-white/10"
                              />
                              <span className="truncate font-semibold">{emp.name}</span>
                              <span className="text-[10px] text-slate-400 ml-auto truncate max-w-[130px]">{emp.role}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setIsNewGroupModalOpen(false)}
                        className={`flex-1 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                          isDark ? 'text-slate-300 bg-white/10 hover:bg-white/15' : 'text-slate-600 bg-slate-100 hover:bg-slate-200'
                        }`}
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={isCreatingGroup || !newGroupName.trim()}
                        className="flex-1 py-2 rounded-xl text-xs font-bold text-white transition-all shadow-md cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-40"
                        style={{ background: 'linear-gradient(135deg, #96183c, #f89642)' }}
                      >
                        {isCreatingGroup ? 'Criando...' : 'Criar Canal'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* MODAL: CONFIRMAR EXCLUSÃO DO GRUPO */}
            {groupToDelete && (
              <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
                <div className={`w-full max-w-sm rounded-3xl border shadow-2xl p-5 text-center transition-all ${
                  !isDark ? 'bg-white border-slate-200 text-slate-800' : 'bg-[#161720] border-white/15 text-white'
                }`}>
                  <div className="w-12 h-12 rounded-2xl bg-rose-500/20 text-rose-500 flex items-center justify-center mx-auto mb-3 border border-rose-500/30 shadow-xs">
                    <Trash2 className="w-6 h-6" />
                  </div>
                  <h4 className="text-base font-black leading-tight">Excluir Grupo #{groupToDelete.name}?</h4>
                  <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                    Esta ação removerá permanentemente o canal e todas as mensagens para todos os colaboradores. Esta ação não pode ser desfeita.
                  </p>

                  <div className="flex items-center gap-2.5 mt-5">
                    <button
                      type="button"
                      onClick={() => setGroupToDelete(null)}
                      disabled={isDeletingGroup}
                      className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        !isDark ? 'text-slate-600 bg-slate-100 hover:bg-slate-200' : 'text-slate-300 bg-white/10 hover:bg-white/15'
                      }`}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmDeleteGroup}
                      disabled={isDeletingGroup}
                      className="flex-1 py-2.5 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 transition-all shadow-md cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {isDeletingGroup ? 'Excluindo...' : 'Sim, Excluir'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* MODAL: VISUALIZAÇÃO AMPLIADA DA IMAGEM NO CHAT DO GESTOR */}
            {managerPreviewModalImage && (
              <div 
                className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-in fade-in duration-200"
                onClick={() => setManagerPreviewModalImage(null)}
              >
                <div className="relative max-w-full max-h-[88vh] flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
                  <div className="w-full flex items-center justify-between pb-2 text-white text-xs">
                    <span className="font-semibold truncate max-w-[200px] sm:max-w-md">{managerPreviewModalImage.name}</span>
                    <div className="flex items-center gap-2">
                      <a
                        href={sanitizeSafeUrl(managerPreviewModalImage.url, { allowDataImage: true, allowBlob: true })}
                        download={managerPreviewModalImage.name}
                        rel="noopener noreferrer"
                        className="p-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white transition-colors"
                        title="Baixar imagem"
                      >
                        <Download className="w-4 h-4" />
                      </a>
                      <button
                        type="button"
                        onClick={() => setManagerPreviewModalImage(null)}
                        className="p-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white transition-colors cursor-pointer"
                        title="Fechar"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <img
                    src={managerPreviewModalImage.url}
                    alt={managerPreviewModalImage.name}
                    className="max-h-[75vh] max-w-full object-contain rounded-2xl shadow-2xl border border-white/20"
                  />
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 🛑 TAB 6: GESTÃO DA EQUIPE & COLABORADORES */}
      {activeTab === 'colaboradores' && (
        <ErrorBoundary fallbackTitle="Erro ao carregar Gestão de Colaboradores">
          <EmployeesManagementView
            employees={employees}
            activeEmployee={activeEmployee}
            requests={requests}
            justifications={justifications}
            groupMetaByManagerId={groupMetaByManagerId}
            subTeams={subTeams}
            usingLocalGroupsFallback={usingLocalGroupsFallback}
            onAddEmployee={onAddEmployee}
            onUpdateEmployee={onUpdateEmployee || (() => {})}
            onUpdateEmployeesBatch={onUpdateEmployeesBatch}
            onDeactivateEmployee={onDeactivateEmployee || (() => {})}
            onOpenTeamChat={handleOpenOrCreateManagerTeamChat}
            onNavigateToApprovals={onNavigateToApprovals}
            onSaveGroupMeta={onSaveGroupMeta}
            onSaveSubTeam={onSaveSubTeam}
            onDeleteSubTeam={onDeleteSubTeam}
          />
        </ErrorBoundary>
      )}

      {/* Modal de Seleção de Mês para Exportação da Folha CSV (Presenças, Banco de Horas, Aprovações ou Folgas) */}
      {isExportModalOpen && (() => {
        const activeMonths =
          exportModalContext === 'time_off'
            ? availableTimeOffExportMonths
            : exportModalContext === 'approvals'
              ? availableApprovalsExportMonths
              : exportModalContext === 'time_bank'
                ? availableTimeBankExportMonths
                : availableExportMonths;

        const exportGroupMemberIds = resolveFilteredGroupMemberIds({
          groupFilter: selectedExportGroup,
          employees,
          subTeams,
        });
        const exportGroupSlug = buildGroupFilenameSlug(
          selectedExportGroup,
          employees,
          groupMetaByManagerId,
          subTeams
        );
        const resolveExportGroupLabel = (empId: string) =>
          resolveEmployeeGroupLabels(
            employees.find(e => e.id === empId),
            employees,
            groupMetaByManagerId,
            subTeams
          );

        const exportCandidateEmployees = (employees || []).filter(emp => {
          if (exportGroupMemberIds && !exportGroupMemberIds.has(emp.id)) {
            return false;
          }
          if (selectedExportDept !== 'all' && (emp.department || 'Geral') !== selectedExportDept) {
            return false;
          }
          if (
            selectedExportContractFilter !== 'all' &&
            (emp.contractType || 'CLT') !== selectedExportContractFilter
          ) {
            return false;
          }
          return true;
        });

        const effectiveExportEmployeeId =
          selectedExportEmployeeId !== 'all' && exportCandidateEmployees.some(e => e.id === selectedExportEmployeeId)
            ? selectedExportEmployeeId
            : 'all';

        const selectedExportEmpObj =
          effectiveExportEmployeeId !== 'all'
            ? exportCandidateEmployees.find(e => e.id === effectiveExportEmployeeId)
            : undefined;
        const selectedExportEmpSlug = buildEmployeeFilenameSlug(selectedExportEmpObj?.name);

        const matchingTimeBankMovementsCount =
          exportModalContext === 'time_bank'
            ? timeBankLedger.allMovements.filter(m => {
                if (exportGroupMemberIds && !exportGroupMemberIds.has(m.employeeId)) return false;
                const emp = employees.find(e => e.id === m.employeeId);
                if (selectedExportDept !== 'all' && (emp?.department || 'Geral') !== selectedExportDept) return false;
                if (selectedExportContractFilter !== 'all' && (emp?.contractType || 'CLT') !== selectedExportContractFilter) return false;
                if (effectiveExportEmployeeId !== 'all' && m.employeeId !== effectiveExportEmployeeId) return false;
                if (selectedExportMonth !== 'all' && !m.referenceDate.startsWith(selectedExportMonth)) return false;
                return true;
              }).length
            : 0;

        const matchingTimeOffRows =
          exportModalContext === 'time_off'
            ? filterTimeOffRequestsForExport(requests || [], employees, {
                month: selectedExportMonth,
                department: selectedExportDept,
                contractType: selectedExportContractFilter,
                timeOffType: selectedTimeOffTypeFilter,
                status: selectedTimeOffStatusFilter,
                employeeId: effectiveExportEmployeeId,
                allowedEmployeeIds: exportGroupMemberIds,
              })
            : [];

        const matchingTimeOffDays = matchingTimeOffRows.reduce(
          (acc, r) => acc + countDaysInMonth(r.date, r.endDate, selectedExportMonth),
          0
        );

        const matchingApprovalsRows =
          exportModalContext === 'approvals'
            ? approvalsData.filter(row => {
                if (exportGroupMemberIds) {
                  const emp =
                    (row.employeeId ? employees.find(e => e.id === row.employeeId) : undefined) ||
                    employees.find(e => e.name === row.employeeName);
                  if (!emp || !exportGroupMemberIds.has(emp.id)) return false;
                }
                if (selectedExportMonth !== 'all') {
                  if (!row.date) return false;
                  if (row.isTimeOffRequest) {
                    if (!doesPeriodOverlapMonth(row.date, row.endDate, selectedExportMonth)) return false;
                  } else if (!normalizeDateToISO(row.date).startsWith(selectedExportMonth)) {
                    return false;
                  }
                }
                if (selectedExportDept !== 'all' && (row.employeeDept || 'Geral') !== selectedExportDept) {
                  return false;
                }
                if (selectedExportContractFilter !== 'all') {
                  const emp =
                    (row.employeeId ? employees.find(e => e.id === row.employeeId) : undefined) ||
                    employees.find(e => e.name === row.employeeName);
                  if ((emp?.contractType || 'CLT') !== selectedExportContractFilter) {
                    return false;
                  }
                }
                if (effectiveExportEmployeeId !== 'all') {
                  if (row.employeeId) {
                    if (row.employeeId !== effectiveExportEmployeeId) return false;
                  } else if (selectedExportEmpObj && row.employeeName !== selectedExportEmpObj.name) {
                    return false;
                  }
                }
                return true;
              })
            : [];

        const matchingDetailedShiftCount =
          exportModalContext === 'attendance' && exportReportFormat === 'detailed'
            ? (shifts || []).filter(s => {
                if (exportGroupMemberIds && !exportGroupMemberIds.has(s.employeeId)) return false;
                if (selectedExportMonth !== 'all') {
                  if (!s.date || !normalizeDateToISO(s.date).startsWith(selectedExportMonth)) return false;
                }
                const emp = employees.find(e => e.id === s.employeeId);
                if (selectedExportDept !== 'all' && (emp?.department || 'Geral') !== selectedExportDept) {
                  return false;
                }
                if (selectedExportContractFilter !== 'all' && (emp?.contractType || 'CLT') !== selectedExportContractFilter) {
                  return false;
                }
                if (effectiveExportEmployeeId !== 'all' && s.employeeId !== effectiveExportEmployeeId) {
                  return false;
                }
                return true;
              }).length
            : 0;

        const matchingConsolidatedDeptCount =
          exportModalContext === 'attendance' && exportReportFormat === 'consolidated_dept'
            ? buildDepartmentConsolidatedRows(selectedExportMonth, selectedExportContractFilter, selectedExportGroup).filter(
                d => selectedExportDept === 'all' || d.dept === selectedExportDept
              ).length
            : 0;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/65 backdrop-blur-xs animate-in fade-in duration-200">
            <div className={`w-full max-w-4xl rounded-2xl border shadow-2xl transition-all max-h-[90vh] flex flex-col overflow-hidden ${
              isDark ? 'bg-[#15161b] border-[#282a33] text-white' : 'bg-white border-slate-200 text-slate-800'
            }`}>
              {/* Cabeçalho Fixo */}
              <div className={`px-6 py-4 border-b flex items-start justify-between gap-4 shrink-0 ${
                isDark ? 'border-[#282a33] bg-[#121318]' : 'border-slate-200 bg-slate-50/70'
              }`}>
                <div className="space-y-1">
                  <h3 className="text-lg font-bold tracking-tight">
                    {exportModalContext === 'attendance'
                      ? 'Exportar Folha Mensal'
                      : exportModalContext === 'time_bank'
                        ? 'Exportar Banco de Horas & HE'
                        : exportModalContext === 'time_off'
                          ? 'Exportar Folgas & Licenças'
                          : 'Exportar Relatório Geral (Aprovações)'}
                  </h3>
                  <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {exportModalContext === 'time_off'
                      ? 'Relatório exclusivo de férias, day offs e licenças (CLT, Temporário e PJ), separado do relatório geral.'
                      : exportModalContext === 'approvals'
                        ? 'Planilha consolidada geral de atestados, faltas, atrasos, horas extras, trocas e solicitações.'
                        : exportModalContext === 'time_bank'
                          ? 'Planilha de saldos do Banco de Horas, folgas compensatórias e horas extras separadas por destino (Banco / Folha +50% / +100%).'
                          : 'Selecione o mês de competência, setor, regime e colaborador para gerar a planilha consolidada de presenças.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsExportModalOpen(false)}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                    isDark ? 'text-slate-400 hover:text-white hover:bg-white/5' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Corpo do Modal */}
              <div className="px-6 py-5 overflow-y-auto space-y-5 flex-1">
                {/* Bloco 1: Tipo de Relatório (Largura Total — 4 opções lado a lado no desktop) */}
                <div className="space-y-2">
                  <label className={`block text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                    Tipo de Relatório
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setExportModalContext('attendance');
                        const now = new Date();
                        const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
                        if (availableExportMonths.some(m => m.key === curKey)) {
                          setSelectedExportMonth(curKey);
                        } else if (availableExportMonths[0]) {
                          setSelectedExportMonth(availableExportMonths[0].key);
                        }
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        exportModalContext === 'attendance'
                          ? isDark
                            ? 'bg-[#9F243C]/20 border-[#F59242] text-white shadow-xs'
                            : 'bg-[#9F243C]/10 border-[#9F243C] text-slate-900 shadow-xs'
                          : isDark
                            ? 'bg-[#0e0f12] border-[#282a33] text-slate-400 hover:text-white hover:border-white/20'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <div className="text-xs font-bold leading-tight">Folha de Presenças</div>
                      <div className="text-[10.5px] opacity-75 mt-1 leading-snug">
                        Consolidado ou espelho de ponto
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExportModalContext('time_bank');
                        setSelectedExportMonth('all');
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        exportModalContext === 'time_bank'
                          ? isDark
                            ? 'bg-[#F59242]/20 border-[#F59242] text-white shadow-xs'
                            : 'bg-amber-50 border-[#F59242] text-slate-900 shadow-xs'
                          : isDark
                            ? 'bg-[#0e0f12] border-[#282a33] text-slate-400 hover:text-white hover:border-white/20'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <div className="text-xs font-bold leading-tight">Banco de Horas &amp; HE</div>
                      <div className="text-[10.5px] opacity-75 mt-1 leading-snug">
                        Saldos, extrato e HE 50%/100%
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExportModalContext('approvals');
                        if (!availableApprovalsExportMonths.some(m => m.key === selectedExportMonth) && availableApprovalsExportMonths[0]) {
                          setSelectedExportMonth(availableApprovalsExportMonths[0].key);
                        }
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        exportModalContext === 'approvals'
                          ? isDark
                            ? 'bg-[#9F243C]/20 border-[#F59242] text-white shadow-xs'
                            : 'bg-[#9F243C]/10 border-[#9F243C] text-slate-900 shadow-xs'
                          : isDark
                            ? 'bg-[#0e0f12] border-[#282a33] text-slate-400 hover:text-white hover:border-white/20'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <div className="text-xs font-bold leading-tight">Geral (Aprovações)</div>
                      <div className="text-[10.5px] opacity-75 mt-1 leading-snug">
                        Atestados, faltas, atrasos, HE e trocas
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExportModalContext('time_off');
                        setSelectedTimeOffTypeFilter('all');
                        setSelectedTimeOffStatusFilter('all');
                        const now = new Date();
                        const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
                        const curItem = availableTimeOffExportMonths.find(m => m.key === curKey);
                        if (curItem && curItem.count > 0) {
                          setSelectedExportMonth(curKey);
                        } else if (availableTimeOffExportMonths.some(m => m.key === 'all')) {
                          setSelectedExportMonth('all');
                        } else if (availableTimeOffExportMonths[0]) {
                          setSelectedExportMonth(availableTimeOffExportMonths[0].key);
                        }
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        exportModalContext === 'time_off'
                          ? isDark
                            ? 'bg-[#F59242]/20 border-[#F59242] text-white shadow-xs'
                            : 'bg-amber-50 border-[#F59242] text-slate-900 shadow-xs'
                          : isDark
                            ? 'bg-[#0e0f12] border-[#282a33] text-slate-400 hover:text-white hover:border-white/20'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <div className="text-xs font-bold leading-tight">Folgas &amp; Licenças</div>
                      <div className="text-[10.5px] opacity-75 mt-1 leading-snug">
                        Separado: férias, day off e licenças
                      </div>
                    </button>
                  </div>
                </div>

                {/* Bloco 2: Filtros em 2 colunas no desktop */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Coluna Esquerda: Competência, Setor/Regime e Opções do Relatório */}
                  <div className="lg:col-span-7 space-y-3.5">
                    <div className="space-y-1.5">
                      <label className={`block text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                        Mês de Competência
                      </label>
                      <select
                        value={selectedExportMonth}
                        onChange={(e) => setSelectedExportMonth(e.target.value)}
                        className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium border outline-none cursor-pointer transition-colors ${
                          isDark 
                            ? 'bg-[#0e0f12] border-[#282a33] text-white focus:border-[#F59242]' 
                            : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#9F243C]'
                        }`}
                      >
                        {activeMonths.map(m => (
                          <option key={m.key} value={m.key}>
                            {m.label} ({m.count} {m.count === 1 ? 'registro' : 'registros'})
                          </option>
                        ))}
                      </select>
                    </div>

                    {groupFilterOptions.length > 0 && (
                      <div className="space-y-1.5">
                        <label className={`block text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                          Grupo / Equipe
                        </label>
                        <TeamGroupFilterSelect
                          value={selectedExportGroup}
                          onChange={setSelectedExportGroup}
                          options={groupFilterOptions}
                          isDark={isDark}
                          ariaLabel="Filtrar exportação CSV por grupo ou equipe"
                          className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium border outline-none cursor-pointer transition-colors ${
                            isDark
                              ? 'bg-[#0e0f12] border-[#282a33] text-white focus:border-[#F59242]'
                              : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#9F243C]'
                          }`}
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className={`block text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                          Departamento / Setor
                        </label>
                        <select
                          value={selectedExportDept}
                          onChange={(e) => setSelectedExportDept(e.target.value)}
                          className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium border outline-none cursor-pointer transition-colors ${
                            isDark 
                              ? 'bg-[#0e0f12] border-[#282a33] text-white focus:border-[#F59242]' 
                              : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#9F243C]'
                          }`}
                        >
                          <option value="all">Todos os Departamentos</option>
                          {departmentConsolidatedRows.map(d => (
                            <option key={d.dept} value={d.dept}>
                              {d.dept} ({d.employeesCount})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className={`block text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                          Regime
                        </label>
                        <select
                          value={selectedExportContractFilter}
                          onChange={(e) => setSelectedExportContractFilter(e.target.value as any)}
                          className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium border outline-none cursor-pointer transition-colors ${
                            isDark
                              ? 'bg-[#0e0f12] border-[#282a33] text-white focus:border-[#F59242]'
                              : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#9F243C]'
                          }`}
                        >
                          <option value="all">Todos (CLT / PJ / Temp.)</option>
                          <option value="CLT">CLT</option>
                          <option value="PJ">PJ</option>
                          <option value="TEMPORARIO">Temporário</option>
                        </select>
                      </div>
                    </div>

                    {exportModalContext === 'time_bank' && (
                      <div className="space-y-1.5">
                        <label className={`block text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                          Formato do Relatório
                        </label>
                        <select
                          value={timeBankExportFormat}
                          onChange={(e) => setTimeBankExportFormat(e.target.value as 'summary' | 'statement')}
                          className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium border outline-none cursor-pointer transition-colors ${
                            isDark
                              ? 'bg-[#0e0f12] border-[#282a33] text-white focus:border-[#F59242]'
                              : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#9F243C]'
                          }`}
                        >
                          <option value="summary">
                            Consolidado por Colaborador (Saldos, HE Folha 50%/100% e Vencimentos)
                          </option>
                          <option value="statement">
                            Extrato Detalhado de Movimentos (Créditos, Débitos, Folgas e Baixas)
                          </option>
                        </select>
                      </div>
                    )}

                    {exportModalContext === 'time_off' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label className={`block text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                            Tipo de Folga / Afastamento
                          </label>
                          <select
                            value={selectedTimeOffTypeFilter}
                            onChange={(e) => setSelectedTimeOffTypeFilter(e.target.value as any)}
                            className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium border outline-none cursor-pointer transition-colors ${
                              isDark
                                ? 'bg-[#0e0f12] border-[#282a33] text-white focus:border-[#F59242]'
                                : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#9F243C]'
                            }`}
                          >
                            <option value="all">Todos os Tipos</option>
                            {TIME_OFF_TYPE_LIST.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.label} ({t.groupLabel})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1.5">
                          <label className={`block text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                            Status
                          </label>
                          <select
                            value={selectedTimeOffStatusFilter}
                            onChange={(e) => setSelectedTimeOffStatusFilter(e.target.value as any)}
                            className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium border outline-none cursor-pointer ${
                              isDark ? 'bg-[#0e0f12] border-[#282a33] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                            }`}
                          >
                            <option value="all">Todos os Status</option>
                            <option value="approved">Aprovados</option>
                            <option value="pending">Pendentes</option>
                            <option value="rejected">Recusados</option>
                          </select>
                        </div>
                      </div>
                    )}

                    {exportModalContext === 'attendance' && (
                      <div className="space-y-1.5">
                        <label className={`block text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                          Modelo de Relatório (CSV)
                        </label>
                        <select
                          value={exportReportFormat}
                          onChange={(e) => setExportReportFormat(e.target.value as 'detailed' | 'consolidated_employees_dept' | 'consolidated_dept')}
                          className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-medium border outline-none cursor-pointer transition-colors ${
                            isDark 
                              ? 'bg-[#0e0f12] border-[#282a33] text-white focus:border-[#F59242]' 
                              : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#9F243C]'
                          }`}
                        >
                          <option value="consolidated_employees_dept">
                            Consolidado de Funcionários por Setor (Presença, Assiduidade, Absenteísmo e Horas p/ Folha)
                          </option>
                          <option value="consolidated_dept">
                            Resumo Geral por Departamento (Totais Contábeis do Setor)
                          </option>
                          <option value="detailed">
                            Espelho de Ponto Detalhado (Turnos e Batidas Diárias)
                          </option>
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Coluna Direita: Seleção Pesquisável por Colaborador */}
                  <div className="lg:col-span-5">
                    {!(exportModalContext === 'attendance' && exportReportFormat === 'consolidated_dept') ? (
                      <SearchableEmployeeFilter
                        employees={exportCandidateEmployees}
                        selectedEmployeeId={effectiveExportEmployeeId}
                        onChange={setSelectedExportEmployeeId}
                        isDark={isDark}
                        label="Filtrar por Colaborador"
                        listMaxHeightClass="max-h-64"
                      />
                    ) : (
                      <div className={`p-4 rounded-xl border text-xs space-y-1.5 ${
                        isDark ? 'bg-[#0e0f12] border-[#282a33] text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}>
                        <div className="font-bold flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-[#F59242]" />
                          <span>Visão Consolidada por Setor</span>
                        </div>
                        <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          O Resumo Geral por Departamento agrupa automaticamente os totais de todos os colaboradores dos setores e do regime contratual selecionados ao lado.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Rodapé Fixo com Resumo e Ações */}
              <div className={`px-6 py-4 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 ${
                isDark ? 'border-[#282a33] bg-[#121318]' : 'border-slate-200 bg-slate-50/70'
              }`}>
                <div className={`px-3.5 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                  isDark ? 'bg-black/25 border-white/10 text-slate-300' : 'bg-white border-slate-200 text-slate-600'
                }`}>
                  <span className="font-medium">
                    {exportModalContext === 'time_off'
                      ? 'Folgas / Licenças no filtro:'
                      : exportModalContext === 'time_bank'
                        ? (timeBankExportFormat === 'summary' ? 'Colaboradores no saldo:' : 'Lançamentos no extrato:')
                        : exportModalContext === 'attendance' && exportReportFormat === 'consolidated_employees_dept'
                        ? (selectedExportDept === 'all' ? 'Funcionários incluídos (Todos os setores):' : `Funcionários do setor ${selectedExportDept}:`)
                        : exportModalContext === 'attendance' && exportReportFormat === 'consolidated_dept'
                        ? 'Departamentos consolidados:'
                        : 'Registros a exportar:'}
                  </span>
                  <span className="font-bold text-amber-500">
                    {exportModalContext === 'time_off'
                      ? `${matchingTimeOffRows.length} (${matchingTimeOffDays} ${matchingTimeOffDays === 1 ? 'dia' : 'dias'})`
                      : exportModalContext === 'time_bank'
                      ? (timeBankExportFormat === 'summary'
                          ? (effectiveExportEmployeeId !== 'all' ? (selectedExportEmpObj ? 1 : 0) : exportCandidateEmployees.length)
                          : matchingTimeBankMovementsCount)
                      : exportModalContext === 'approvals'
                      ? matchingApprovalsRows.length
                      : exportModalContext === 'attendance' && exportReportFormat === 'consolidated_employees_dept'
                      ? (effectiveExportEmployeeId !== 'all'
                          ? (selectedExportEmpObj ? 1 : 0)
                          : exportCandidateEmployees.length)
                      : exportModalContext === 'attendance' && exportReportFormat === 'consolidated_dept'
                      ? matchingConsolidatedDeptCount
                      : matchingDetailedShiftCount}
                  </span>
                </div>

                <div className="flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsExportModalOpen(false)}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      isDark ? 'text-slate-400 hover:text-white hover:bg-white/5' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                    }`}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (exportModalContext === 'time_off') {
                        handleExportTimeOffCsv(effectiveExportEmployeeId, selectedExportGroup);
                        setIsExportModalOpen(false);
                      } else if (exportModalContext === 'time_bank') {
                        const csvRes = buildTimeBankCsv({
                          summaries: timeBankLedger.summaries,
                          movements: timeBankLedger.allMovements,
                          employees,
                          mode: timeBankExportFormat,
                          monthFilter: selectedExportMonth,
                          departmentFilter: selectedExportDept,
                          contractTypeFilter: selectedExportContractFilter,
                          employeeId: effectiveExportEmployeeId,
                          groupEmployeeIds: exportGroupMemberIds,
                          groupSlug: exportGroupSlug,
                          resolveGroupLabel: resolveExportGroupLabel,
                        });
                        if (csvRes.rowCount === 0) {
                          showPolishedToast({
                            title: 'Nenhum registro no filtro',
                            description: 'Ajuste o período, grupo, setor, regime ou colaborador para exportar o Banco de Horas.',
                            rimVariant: 'default',
                          });
                          return;
                        }
                        const blob = new Blob([csvRes.csvContent], { type: 'text/csv;charset=utf-8;' });
                        const link = document.createElement('a');
                        link.href = URL.createObjectURL(blob);
                        link.download = csvRes.filename;
                        link.click();
                        URL.revokeObjectURL(link.href);
                        setIsExportModalOpen(false);
                        showPolishedToast({
                          title: 'Banco de Horas Exportado!',
                          description: `${csvRes.rowCount} linha(s) exportada(s) para CSV.`,
                          rimVariant: 'success',
                        });
                      } else if (exportModalContext === 'approvals') {
                        handleExportApprovalsCsv(
                          matchingApprovalsRows,
                          selectedExportMonth,
                          selectedExportEmpSlug,
                          exportGroupSlug
                        );
                        setIsExportModalOpen(false);
                      } else if (exportReportFormat === 'consolidated_employees_dept' || exportReportFormat === 'consolidated_dept') {
                        handleExportConsolidatedDepartmentCsv(
                          selectedExportMonth,
                          selectedExportDept,
                          exportReportFormat,
                          effectiveExportEmployeeId,
                          selectedExportContractFilter,
                          selectedExportGroup
                        );
                        setIsExportModalOpen(false);
                      } else {
                        onExportCsv(
                          selectedExportMonth,
                          selectedExportDept,
                          effectiveExportEmployeeId,
                          selectedExportContractFilter,
                          selectedExportGroup
                        );
                        setIsExportModalOpen(false);
                        showPolishedToast({
                          title: 'Planilha exportada com sucesso!',
                          description: selectedExportEmpObj
                            ? `O arquivo CSV de ${selectedExportEmpObj.name} foi baixado no padrão brasileiro.`
                            : 'O arquivo CSV mensal foi baixado no padrão brasileiro.',
                          rimVariant: 'success',
                        });
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl text-xs font-bold text-white shadow-md hover:scale-105 active:scale-95 transition-all cursor-pointer flex items-center gap-2"
                    style={{ background: 'linear-gradient(90deg, #640C1E 0%, #9F243C 55%, #F59242 100%)' }}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Baixar Planilha (CSV)</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal para Gestor/RH Lançar ou Prorrogar/Editar Folga */}
      <ManagerTimeOffModal
        isOpen={isManagerTimeOffModalOpen}
        onClose={() => {
          setIsManagerTimeOffModalOpen(false);
          setEditingTimeOffRequest(null);
        }}
        employees={employees}
        shifts={shifts}
        requests={requests || []}
        editingRequest={editingTimeOffRequest}
        isDark={isDark}
        onSaveDirectTimeOff={async (payload, shiftIdsToRemove) => {
          if (onCreateDirectTimeOff) {
            await onCreateDirectTimeOff(payload, shiftIdsToRemove);
          }
        }}
        onUpdateTimeOff={async (id, updates, shiftIdsToRemove) => {
          if (onUpdateRequest) {
            await onUpdateRequest(id, updates, shiftIdsToRemove);
          }
        }}
      />

      {/* Confirmação de conflitos no setor e/ou turnos impactados ao aprovar solicitação de folga/férias */}
      {pendingTimeOffApproval && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200"
          onClick={() => setPendingTimeOffApproval(null)}
        >
          <div
            className={`w-full max-w-lg rounded-2xl border p-6 shadow-2xl space-y-4 ${
              isDark ? 'bg-[#15161b] border-[#282a33] text-white' : 'bg-white border-slate-200 text-slate-800'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-500 shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold">
                  {pendingTimeOffApproval.departmentConflicts.length > 0 && pendingTimeOffApproval.conflictingShifts.length > 0
                    ? 'Conflito no setor e turnos escalados no período'
                    : pendingTimeOffApproval.departmentConflicts.length > 0
                    ? 'Outro colaborador do mesmo setor já estará ausente'
                    : 'Turnos escalados no período da folga'}
                </h3>
                <p className={`text-xs mt-1 leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  Solicitação de <strong>{pendingTimeOffApproval.request.employeeName || 'colaborador'}</strong> para{' '}
                  <strong>{formatTimeOffPeriodBR(pendingTimeOffApproval.request.date, pendingTimeOffApproval.request.endDate)}</strong>.
                  Você pode optar por aprovar mesmo assim ou cancelar.
                </p>
              </div>
            </div>

            {pendingTimeOffApproval.departmentConflicts.length > 0 && (
              <div className={`p-3.5 rounded-xl border space-y-1.5 ${
                isDark
                  ? 'bg-amber-950/30 border-amber-500/35 text-amber-100'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}>
                <p className="text-xs font-bold text-amber-500">
                  Conflito no setor {pendingTimeOffApproval.departmentConflicts[0].department} ({pendingTimeOffApproval.departmentConflicts.length}):
                </p>
                <ul className="text-xs space-y-1 max-h-32 overflow-y-auto">
                  {pendingTimeOffApproval.departmentConflicts.map((c) => (
                    <li key={`dept-conf-${c.employeeId}-${c.request.id}`}>
                      • <strong>{c.employeeName}</strong> — {c.categoryLabel} em{' '}
                      <span className="font-mono font-semibold">{formatTimeOffPeriodBR(c.overlapStart, c.overlapEnd)}</span>
                      {c.overlapDays > 1 ? ` (${c.overlapDays} dias em comum)` : ' (1 dia em comum)'}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {pendingTimeOffApproval.conflictingShifts.length > 0 && (
              <div className="space-y-1.5">
                <p className={`text-xs font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                  Turnos agendados do solicitante ({pendingTimeOffApproval.conflictingShifts.length}):
                </p>
                <ul className={`p-3 rounded-xl border text-xs space-y-1 max-h-32 overflow-y-auto ${
                  isDark ? 'bg-[#0e0f12] border-[#282a33] text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}>
                  {pendingTimeOffApproval.conflictingShifts.map((s) => (
                    <li key={s.id}>
                      • {formatDateBR(s.date)} ({s.startTime} às {s.endTime}){s.title ? ` — ${s.title}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingTimeOffApproval(null)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  isDark ? 'text-slate-400 hover:bg-white/5' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Cancelar
              </button>

              {pendingTimeOffApproval.conflictingShifts.length === 0 ? (
                <button
                  type="button"
                  onClick={async () => {
                    const pending = pendingTimeOffApproval;
                    setPendingTimeOffApproval(null);
                    await handleApproveOccurrence(pending.request.id, []);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer shadow-md"
                  style={{ background: 'linear-gradient(90deg, #059669 0%, #10b981 100%)' }}
                >
                  Aprovar mesmo assim
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const pending = pendingTimeOffApproval;
                      setPendingTimeOffApproval(null);
                      await handleApproveOccurrence(pending.request.id, []);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                      isDark ? 'border-white/15 text-slate-200 hover:bg-white/10' : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Aprovar mantendo turnos
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const pending = pendingTimeOffApproval;
                      setPendingTimeOffApproval(null);
                      await handleApproveOccurrence(
                        pending.request.id,
                        pending.conflictingShifts.map((s) => s.id)
                      );
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer shadow-md"
                    style={{ background: 'linear-gradient(90deg, #059669 0%, #10b981 100%)' }}
                  >
                    Aprovar e Desescalar ({pendingTimeOffApproval.conflictingShifts.length})
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Exclusão de Escalas em Lote / Filtro */}
      <DeleteShiftsModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        shifts={shifts}
        employees={employees}
        onDeleteShifts={(shiftIds) => {
          if (onDeleteShiftsBulk) {
            onDeleteShiftsBulk(shiftIds);
          } else if (onDeleteShift) {
            shiftIds.forEach(id => onDeleteShift(id));
          }
        }}
        theme={theme}
      />

    </div>
  );
};
