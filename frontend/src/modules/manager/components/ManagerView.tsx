import {
  getTodayDateString,
  formatMinutesToHoursString,
  normalizeDateToISO
} from '@/shared/utils/dateUtils';
import {
  calculateScheduledMinutes,
  classifyShiftAttendance
} from '@/shared/utils/attendanceAnalytics';
import {
  formatOvertimeDestinationLabel,
  parseOvertimeStatusFromNotes
} from '@/shared/utils/overtimeUtils';
import React, { useState } from 'react';
import { sanitizeCsvCell } from '@/shared/utils/security';
import { ManagerSidebar, ManagerTabId } from './ManagerSidebar';
import { ManagerDashboardView } from './ManagerDashboardView';
import { ManagerMatrixGrid } from '@/modules/shifts/components/ManagerMatrixGrid';
import { OrbitCalendarView } from '@/modules/shifts/components/OrbitCalendarView';
import { OrbitTrainingPublishPayload } from '@/modules/shifts/components/OrbitShiftModal';
import { ErrorBoundary } from '@/shared/components/ErrorBoundary';
import { ManagerPjDeliverablesView } from './ManagerPjDeliverablesView';
import { ManagerTrainingCommunicationsHub } from '@/modules/training/components/ManagerTrainingCommunicationsHub';
import { createTraining, enrollEmployeeInTraining } from '@/modules/training/services/trainingService';
import { notifyDirectEnrollment } from '@/modules/training/services/trainingDispatchService';
import { AddUserModal } from '@/modules/auth/components/AddUserModal';
import { Employee, Shift, AbsenceJustification, TimeOffRequest, PjDeliverableReport, OvertimeDestination, TimeBankMovement, TimeBankMovementType } from '@/types';
import { useTheme } from '@/shared/context/ThemeContext';
import { buildEmployeeFilenameSlug } from '@/modules/requests/domain/timeOffDomain';
import { RhAuditView } from '@/modules/audit/components/RhAuditView';
import { isRhAuditor } from '@/modules/audit/domain/auditDomain';
import { logAuditEvent } from '@/modules/audit/services/auditService';
import { showPolishedToast } from '@/components/ui/halo-toast';
import {
  ManagerGroupMetaMap,
  TeamSubGroup,
  buildGroupFilenameSlug,
  matchesTeamGroupFilter,
  resolveEmployeeGroupLabels,
} from '@/shared/utils/teamGroupUtils';
import {
  deleteTeamSubGroup,
  fetchCompanyTeamGroups,
  getTeamGroupsCacheKey,
  saveManagerGroupMeta,
  saveTeamSubGroup,
} from '../services/managerGroupConfigService';

interface ManagerViewProps {
  employees: Employee[];
  shifts: Shift[];
  activeEmployee?: Employee;
  notificationsCount?: number;
  onAddShift: (shift: Partial<Shift>, options?: { skipAudit?: boolean }) => void;
  onTrainingShiftCreated?: (shift: Shift) => void;
  onUpdateShift: (shift: Shift, notifyEmployee?: boolean, changeReason?: string) => void;
  onDeleteShift: (id: string) => void;
  onDeleteShiftsBulk?: (ids: string[], options?: { skipAudit?: boolean }) => void;
  onAddEmployee: (employee: Employee) => void;
  onUpdateEmployee?: (updated: Employee) => void;
  onUpdateEmployeesBatch?: (
    updates: Employee[],
    toastInfo?: { title: string; description: string }
  ) => Promise<void> | void;
  onDeactivateEmployee?: (id: string) => void;
  onOpenRequests: () => void;
  onOpenChat: () => void;
  onOpenNotifications: () => void;
  onSwitchToEmployee?: () => void;
  pendingRequestsCount: number;
  unreadChatCount?: number;
  onResetUnreadChat?: () => void;
  onChatViewActive?: (isActive: boolean) => void;
  onOpenProfile?: () => void;
  justifications?: AbsenceJustification[];
  requests?: TimeOffRequest[];
  pjReports?: PjDeliverableReport[];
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
  onApprovePjReport?: (id: string) => void;
  onRejectPjReport?: (id: string, reason?: string) => void;
  activeTab?: ManagerTabId;
  onTabChange?: (tab: ManagerTabId) => void;
}

export const ManagerView: React.FC<ManagerViewProps> = ({
  employees, shifts, activeEmployee, notificationsCount, onAddShift, onTrainingShiftCreated, onUpdateShift, onDeleteShift, onDeleteShiftsBulk, onAddEmployee,
  onUpdateEmployee, onUpdateEmployeesBatch, onDeactivateEmployee, onOpenRequests, onOpenChat,
  onOpenNotifications, onSwitchToEmployee, pendingRequestsCount, unreadChatCount, onResetUnreadChat, onChatViewActive, onOpenProfile,
  justifications, requests, pjReports = [], timeBankMovements = [], onApproveRequest, onRejectRequest, onCreateDirectTimeOff, onUpdateRequest, onApproveJustification, onRejectJustification,
  onHomologateShiftOvertime, onConfirmTimeBankDebit, onCreateTimeBankMovement,
  onApprovePjReport, onRejectPjReport,
  activeTab: activeTabProp,
  onTabChange: onTabChangeProp,
}) => {
  const { theme, isDark, toggleTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(true);
  const [internalTab, setInternalTab] = useState<ManagerTabId>('orbit');
  const activeTab = activeTabProp !== undefined ? activeTabProp : internalTab;
  const setActiveTab = (tab: ManagerTabId) => {
    setInternalTab(tab);
    onTabChangeProp?.(tab);
  };
  const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false);
  const [groupMetaByManagerId, setGroupMetaByManagerId] = useState<ManagerGroupMetaMap>({});
  const [subTeams, setSubTeams] = useState<TeamSubGroup[]>([]);
  const [usingLocalGroupsFallback, setUsingLocalGroupsFallback] = useState(false);
  const isRhUser = isRhAuditor(activeEmployee);
  const effectiveCompanyId = React.useMemo(
    () =>
      activeEmployee?.companyId ||
      employees.find((e) => e?.companyId)?.companyId ||
      undefined,
    [activeEmployee?.companyId, employees]
  );

  React.useEffect(() => {
    if (isRhUser && activeTab === 'tarefas') {
      setActiveTab('orbit');
    }
  }, [isRhUser, activeTab]);

  const refreshCompanyTeamGroups = React.useCallback(
    async (isActiveRef?: { current: boolean }) => {
      const res = await fetchCompanyTeamGroups(effectiveCompanyId);
      if (isActiveRef && !isActiveRef.current) return;
      setGroupMetaByManagerId(res.groupMetaByManagerId);
      setSubTeams(res.subTeams);
      setUsingLocalGroupsFallback(Boolean(res.usingLocalFallback));
    },
    [effectiveCompanyId]
  );

  React.useEffect(() => {
    const activeRef = { current: true };
    void refreshCompanyTeamGroups(activeRef);
    return () => {
      activeRef.current = false;
    };
  }, [refreshCompanyTeamGroups, activeTab]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const expectedKey = getTeamGroupsCacheKey(effectiveCompanyId);
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === expectedKey) {
        void refreshCompanyTeamGroups();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [effectiveCompanyId, refreshCompanyTeamGroups]);

  const localFallbackSuffix =
    ' (Salvo apenas neste navegador — execute backend/scripts/20_grupos_equipes.sql no Supabase para sincronizar entre Gestor e RH.)';

  const handleSaveGroupMeta = async (payload: {
    managerId: string;
    name: string;
    description?: string;
  }) => {
    const targetMgr = employees.find((e) => e.id === payload.managerId);
    const prevName = groupMetaByManagerId[payload.managerId]?.name || null;
    const res = await saveManagerGroupMeta({
      companyId: effectiveCompanyId,
      managerId: payload.managerId,
      name: payload.name,
      description: payload.description,
      updatedById: activeEmployee?.id,
    });
    if (!res.ok) return;

    setUsingLocalGroupsFallback(Boolean(res.usingLocalFallback));
    setGroupMetaByManagerId((prev) => {
      const next = { ...prev };
      if (res.meta) next[payload.managerId] = res.meta;
      else delete next[payload.managerId];
      return next;
    });

    void logAuditEvent({
      actor: activeEmployee,
      module: 'equipe',
      action: 'editar',
      entityName: 'grupo_equipe',
      entityId: payload.managerId,
      targetName: targetMgr?.name || 'Gestor',
      summary: res.meta
        ? `Definiu o nome do grupo de ${targetMgr?.name || 'gestor'} como "${res.meta.name}".`
        : `Removeu o nome personalizado do grupo de ${targetMgr?.name || 'gestor'}.`,
      before: { nomeGrupo: prevName },
      after: { nomeGrupo: res.meta?.name || null },
    });

    showPolishedToast({
      id: `group-meta-${payload.managerId}`,
      title: res.meta ? 'Nome do grupo salvo' : 'Nome do grupo removido',
      description: `${
        res.meta
          ? `O grupo de ${targetMgr?.name || 'gestor'} agora aparece como "${res.meta.name}".`
          : 'O grupo voltou ao nome padrão.'
      }${res.usingLocalFallback ? localFallbackSuffix : ''}`,
      rimVariant: res.usingLocalFallback ? 'default' : 'success',
    });
  };

  const handleSaveSubTeam = async (payload: {
    id?: string;
    managerId: string;
    name: string;
    description?: string;
    color?: string;
    memberIds: string[];
  }) => {
    const isEdit = Boolean(payload.id);
    const res = await saveTeamSubGroup({
      ...payload,
      companyId: effectiveCompanyId,
      actorId: activeEmployee?.id,
    });
    if (!res.ok || !res.subTeam) return;
    const saved = res.subTeam;

    setUsingLocalGroupsFallback(Boolean(res.usingLocalFallback));
    setSubTeams((prev) => {
      const exists = prev.some((s) => s.id === saved.id);
      const next = exists
        ? prev.map((s) => (s.id === saved.id ? saved : s))
        : [...prev, saved];
      return next.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    });

    void logAuditEvent({
      actor: activeEmployee,
      module: 'equipe',
      action: isEdit ? 'editar' : 'criar',
      entityName: 'subequipe',
      entityId: saved.id,
      targetName: saved.name,
      summary: `${isEdit ? 'Atualizou' : 'Criou'} a sub-equipe "${saved.name}" (${saved.memberIds.length} integrante(s)).`,
      after: {
        nome: saved.name,
        integrantes: saved.memberIds.length,
      },
    });

    showPolishedToast({
      id: `subteam-save-${saved.id}`,
      title: isEdit ? 'Equipe atualizada' : 'Equipe criada',
      description: `"${saved.name}" salva com ${saved.memberIds.length} integrante(s). Já disponível nos filtros e Templates de Escala.${res.usingLocalFallback ? localFallbackSuffix : ''}`,
      rimVariant: res.usingLocalFallback ? 'default' : 'success',
    });
  };

  const handleDeleteSubTeam = async (subTeamId: string) => {
    const target = subTeams.find((s) => s.id === subTeamId);
    const res = await deleteTeamSubGroup({
      companyId: effectiveCompanyId,
      subTeamId,
    });
    setUsingLocalGroupsFallback(Boolean(res.usingLocalFallback));
    setSubTeams((prev) => prev.filter((s) => s.id !== subTeamId));

    if (target) {
      void logAuditEvent({
        actor: activeEmployee,
        module: 'equipe',
        action: 'excluir',
        entityName: 'subequipe',
        entityId: subTeamId,
        targetName: target.name,
        summary: `Excluiu a sub-equipe "${target.name}".`,
      });
    }

    showPolishedToast({
      id: `subteam-del-${subTeamId}`,
      title: 'Equipe excluída',
      description: 'Os colaboradores continuam vinculados normalmente ao gestor.',
      rimVariant: 'default',
    });
  };

  React.useEffect(() => {
    if (activeTab === 'chat') {
      onResetUnreadChat?.();
      onChatViewActive?.(true);
    } else {
      onChatViewActive?.(false);
    }
  }, [activeTab, onResetUnreadChat, onChatViewActive]);

  const createShift = (date?: string, employeeId?: string) => onAddShift({
    date: date || getTodayDateString(),
    employeeId: employeeId || employees[0]?.id,
    title: 'Novo turno', startTime: '09:00', endTime: '18:00', breakMinutes: 60,
  });

  const exportCsv = (
    targetMonth?: string,
    targetDept?: string,
    targetEmployeeId?: string,
    targetContractType?: 'all' | 'CLT' | 'PJ' | 'TEMPORARIO',
    targetGroupFilter?: string
  ) => {
    // Relatório de Auditoria de Ponto & Banco de Horas (Conformidade Portaria MTE 671/2021)
    const headers = [
      'Colaborador',
      'Matrícula',
      'Departamento',
      'Grupo / Equipe',
      'Data do Turno',
      'Início Previsto',
      'Fim Previsto',
      'Entrada Registrada',
      'Saída Registrada',
      'Carga Prevista',
      'Carga Considerada',
      'Saldo / Variação',
      'HE Homologada (min)',
      'HE Pendente (min)',
      'Destino / Adicional HE',
      'Atraso (min)',
      'Situação Presença',
      'Ocorrência / Justificativa',
      'Parecer / Auditoria Legal (Portaria 671)'
    ];

    // Se especificado targetMonth (ex: '2026-10') e/ou targetDept, filtra os turnos correspondentes
    const monthFilteredShifts = targetMonth && targetMonth !== 'all'
      ? shifts.filter(s => {
          if (!s.date) return false;
          const iso = normalizeDateToISO(s.date);
          return iso.startsWith(targetMonth);
        })
      : shifts;

    const deptFilteredShifts = targetDept && targetDept !== 'all'
      ? monthFilteredShifts.filter(s => {
          const emp = employees.find(e => e.id === s.employeeId);
          return (emp?.department || 'Geral') === targetDept;
        })
      : monthFilteredShifts;

    const contractFilteredShifts = targetContractType && targetContractType !== 'all'
      ? deptFilteredShifts.filter(s => {
          const emp = employees.find(e => e.id === s.employeeId);
          return (emp?.contractType || 'CLT') === targetContractType;
        })
      : deptFilteredShifts;

    const groupFilteredShifts =
      targetGroupFilter && targetGroupFilter !== 'all'
        ? contractFilteredShifts.filter((s) => {
            const emp = employees.find((e) => e.id === s.employeeId);
            return matchesTeamGroupFilter(emp, targetGroupFilter, employees, subTeams);
          })
        : contractFilteredShifts;

    const targetShifts = targetEmployeeId && targetEmployeeId !== 'all'
      ? groupFilteredShifts.filter(s => s.employeeId === targetEmployeeId)
      : groupFilteredShifts;

    const rows = targetShifts.map(s => {
      const emp = employees.find(e => e.id === s.employeeId);
      const name = sanitizeCsvCell(emp?.name || 'Não informado');
      const matricula = sanitizeCsvCell(emp?.registrationId || '—');
      const dept = sanitizeCsvCell(emp?.department || 'Geral');
      const groupLabel = sanitizeCsvCell(
        resolveEmployeeGroupLabels(emp, employees, groupMetaByManagerId, subTeams)
      );
      
      // Formata a data para padrão brasileiro DD/MM/AAAA no CSV
      let date = s.date || '';
      if (date) {
        const iso = normalizeDateToISO(date);
        const parts = iso.split('-');
        if (parts.length === 3) {
          date = `${parts[2]}/${parts[1]}/${parts[0]}`;
        }
      }

      const scheduledStart = s.startTime || '--:--';
      const scheduledEnd = s.endTime || '--:--';
      const realIn = s.checkInTime || '--:--';
      const realOut = s.checkOutTime || '--:--';

      const classified = classifyShiftAttendance({
        shift: s,
        employee: emp,
        justifications: justifications || [],
      });
      const parsedDecision = parseOvertimeStatusFromNotes(s.notes);

      const scheduledMinutes = calculateScheduledMinutes(s);
      const scheduledFormatted = scheduledMinutes > 0 ? formatMinutesToHoursString(scheduledMinutes) : '0h';

      let realMinutes = 0;
      if (s.checkInTime && s.checkOutTime) {
        realMinutes = classified.effectiveWorkedMinutes;
      } else if (classified.category === 'justified') {
        realMinutes = scheduledMinutes;
      }

      const realHoursFormatted = formatMinutesToHoursString(realMinutes);
      const saldoMinutes = (s.checkInTime && s.checkOutTime) || classified.category === 'justified'
        ? realMinutes - scheduledMinutes
        : 0;
      const saldoFormatted = saldoMinutes > 0
        ? `+${formatMinutesToHoursString(saldoMinutes)}`
        : saldoMinutes < 0
        ? `-${formatMinutesToHoursString(Math.abs(saldoMinutes))}`
        : '0h 00m';

      const heHomologadaMin = classified.overtimeHomologatedMinutes;
      const hePendenteMin = classified.overtimePendingMinutes;
      const heDestinoLabel =
        classified.overtimeStatus === 'homologated'
          ? formatOvertimeDestinationLabel(classified.overtimeDestination)
          : classified.overtimeStatus === 'pending'
            ? `Pendente (HE ${classified.overtimeRatePercent || 50}%)`
            : classified.overtimeStatus === 'forgetfulness'
              ? 'Esquecimento Ajustado'
              : classified.overtimeStatus === 'adjusted'
                ? 'Ajustado p/ Horário Normal'
                : '—';
      const lateMin = classified.lateMinutes;

      let statusPresenca: string = classified.statusLabel;
      if (classified.category === 'justified') statusPresenca = 'Atestado / Justificado';
      else if (classified.category === 'late') statusPresenca = 'Entrada com Atraso';
      else if (classified.category === 'absent') statusPresenca = 'Falta';
      else if (classified.category === 'present') statusPresenca = 'Presente';

      const notesClean = sanitizeCsvCell(s.notes || '');

      let auditStatus = 'Conforme escala';
      if (classified.overtimeStatus === 'forgetfulness') {
        auditStatus = 'Ajuste de Tratamento: Esquecimento de saída tratado no horário contratual (sem HE indevida)';
      } else if (classified.overtimeStatus === 'homologated') {
        auditStatus = `Hora extra homologada: ${formatOvertimeDestinationLabel(classified.overtimeDestination)}`;
      } else if (classified.overtimeStatus === 'adjusted') {
        auditStatus = 'Ajuste do Gestor: Regularizado na jornada contratual (CLT Art. 4º)';
      } else if (hePendenteMin > 0) {
        auditStatus = `Hora extra registrada: +${hePendenteMin}m aguardando homologação (HE ${classified.overtimeRatePercent || 50}%)`;
      } else if (parsedDecision.isDelayAbonado) {
        auditStatus = 'Atraso abonado pelo gestor';
      } else if (parsedDecision.isDelayDebited) {
        auditStatus = 'Débito de atraso confirmado para Banco de Horas';
      } else if (parsedDecision.isEarlyLeaveAbonado) {
        auditStatus = 'Saída antecipada abonada pelo gestor';
      } else if (parsedDecision.isEarlyLeaveDebited) {
        auditStatus = 'Saída antecipada debitada no Banco de Horas';
      } else if (lateMin > 0) {
        auditStatus = `Atraso apurado: ${lateMin}m`;
      } else if (classified.category === 'justified') {
        auditStatus = 'Ausência / atestado homologado com abono legal';
      }

      if (classified.exceedsDailyCltCap) {
        auditStatus = `${auditStatus} [ALERTA: >2h/dia CLT Art. 59]`;
      }

      return [
        name,
        matricula,
        dept,
        groupLabel,
        sanitizeCsvCell(date || '—'),
        sanitizeCsvCell(scheduledStart),
        sanitizeCsvCell(scheduledEnd),
        sanitizeCsvCell(realIn),
        sanitizeCsvCell(realOut),
        sanitizeCsvCell(scheduledFormatted),
        sanitizeCsvCell(realHoursFormatted),
        sanitizeCsvCell(saldoFormatted),
        heHomologadaMin,
        hePendenteMin,
        sanitizeCsvCell(heDestinoLabel),
        lateMin,
        sanitizeCsvCell(statusPresenca),
        notesClean,
        sanitizeCsvCell(auditStatus)
      ].join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);

    let filenameSuffix = getTodayDateString();
    if (targetMonth && targetMonth !== 'all') {
      const [y, m] = targetMonth.split('-');
      const monthNames = [
        'janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho',
        'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
      ];
      const mIdx = Number(m) - 1;
      const mName = (mIdx >= 0 && mIdx < 12) ? monthNames[mIdx] : m;
      filenameSuffix = `${mName}-${y}`;
    }
    const selectedEmp = targetEmployeeId && targetEmployeeId !== 'all'
      ? employees.find(e => e.id === targetEmployeeId)
      : undefined;
    const contractSlug = targetContractType && targetContractType !== 'all'
      ? `-${targetContractType.toLowerCase()}`
      : '';
    const groupSlug = buildGroupFilenameSlug(
      targetGroupFilter,
      employees,
      groupMetaByManagerId,
      subTeams
    );
    const empSlug = buildEmployeeFilenameSlug(selectedEmp?.name);
    link.download = `folha-presencas-${filenameSuffix}${groupSlug ? `-${groupSlug}` : ''}${contractSlug}${empSlug ? `-${empSlug}` : ''}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);

    void logAuditEvent({
      actor: activeEmployee,
      module: 'aprovacoes',
      action: 'exportar',
      entityName: 'relatorio_csv',
      targetName: 'Folha de Presenças CSV',
      summary: `Exportou folha de presenças em CSV (${targetShifts.length} linha(s), mês: ${targetMonth || 'todos'}, setor: ${targetDept || 'todos'}${groupSlug ? `, grupo: ${groupSlug}` : ''}).`,
      metadata: {
        filtroMes: targetMonth || 'all',
        filtroDepartamento: targetDept || 'all',
        filtroGrupo: targetGroupFilter || 'all',
        filtroContrato: targetContractType || 'all',
        linhasExportadas: targetShifts.length,
        ...(selectedEmp ? { colaborador: selectedEmp.name } : {}),
      },
    });
  };

  const handlePublishTrainingFromOrbit = async (payload: OrbitTrainingPublishPayload) => {
    if (isRhUser) return;
    const companyId = activeEmployee?.companyId || employees[0]?.companyId || 'default';
    const startIso = new Date(`${payload.date}T${payload.startTime}:00`).toISOString();
    const endIso = new Date(`${payload.date}T${payload.endTime}:00`).toISOString();
    const res = await createTraining({
      companyId,
      createdById: activeEmployee?.id || null,
      title: payload.title,
      program: payload.program,
      modality: payload.modality,
      meetUrl: payload.meetUrl,
      location: payload.location,
      startAt: startIso,
      endAt: endIso,
      enrollmentWindowDays: payload.enrollmentWindowDays,
      maxSeats: payload.maxSeats,
      isMandatory: payload.isMandatory,
      mandatoryRoles: payload.mandatoryRoles,
    });

    if (res.ok && res.training) {
      void logAuditEvent({
        actor: activeEmployee,
        companyId,
        module: 'treinamentos',
        action: 'criar',
        entityName: 'treinamento',
        entityId: res.training.id,
        targetName: res.training.title,
        summary: `Criou a turma de treinamento "${res.training.title}" (${res.training.modality === 'presencial' ? 'Presencial' : 'Google Meet'}, ${res.training.maxSeats} vaga(s)) pelo calendário.`,
        after: {
          modalidade: res.training.modality,
          vagas: res.training.maxSeats,
          data: payload.date,
        },
      });
    }

    if (res.ok && res.training && payload.initialEnrolledEmployeeId) {
      const targetEmp = employees.find((e) => e.id === payload.initialEnrolledEmployeeId);
      if (targetEmp) {
        const enrollRes = await enrollEmployeeInTraining({
          training: res.training,
          employee: targetEmp,
          enrolledById: activeEmployee?.id || null,
          enrollments: [],
          penalties: [],
          isManagerDirect: true,
          leaderJustification: 'Inscrito via criação de escala no calendário.',
        });
        if (enrollRes.ok) {
          void notifyDirectEnrollment({
            training: res.training,
            targetEmployees: [targetEmp],
            actor: activeEmployee || null,
            enrollmentId: enrollRes.enrollment?.id,
            resetAcknowledgment: true,
          });
        }
      }
    }
  };

  return <>
    <div className={`flex flex-col md:flex-row flex-1 w-full min-h-[calc(100vh-50px)] overflow-hidden transition-colors duration-300 manager-scope ${theme} ${
      isDark ? 'bg-[#0f1117]' : 'bg-[#f8fafc] text-slate-800'
    }`}>
      <ManagerSidebar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed(value => !value)}
        onOpenCalendarOrbit={() => setActiveTab('orbit')}
        onAddShift={() => createShift()}
        pendingRequestsCount={isRhUser ? 0 : pendingRequestsCount}
        pendingPjCount={isRhUser ? 0 : pjReports.filter(p => p.status === 'pending').length}
        notificationsCount={notificationsCount}
        onOpenNotifications={onOpenNotifications}
        unreadChatCount={unreadChatCount}
        currentUser={activeEmployee}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenProfile={onOpenProfile}
      />
      <main className={`min-w-0 flex-1 overflow-auto transition-colors duration-300 ${
        activeTab === 'orbit' 
          ? (isDark ? 'bg-[#0F1117] p-0 flex flex-col' : 'bg-[#f8fafc] p-0 flex flex-col') 
          : (activeTab === 'dashboard' || activeTab === 'treinamentos' || activeTab === 'tarefas' || activeTab === 'aprovacoes' || activeTab === 'pj_entregas' || activeTab === 'relatorios' || activeTab === 'chat' || activeTab === 'colaboradores' || activeTab === 'auditoria')
          ? (isDark ? 'bg-[#0F1117] p-3 sm:p-6' : 'bg-[#f8fafc] p-3 sm:p-6')
          : (isDark ? 'bg-[#15161b] p-3 sm:p-5' : 'bg-slate-100 p-3 sm:p-5')
      }`}>
        {activeTab === 'orbit' ? (
          <OrbitCalendarView
            employees={employees}
            shifts={shifts}
            requests={requests}
            justifications={justifications}
            onAddShift={onAddShift}
            onUpdateShift={onUpdateShift}
            onDeleteShift={onDeleteShift}
            onDeleteShiftsBulk={onDeleteShiftsBulk}
            onAddEmployee={() => setIsAddUserModalOpen(true)}
            onPublishTrainingFromShift={handlePublishTrainingFromOrbit}
            theme={theme}
            activeEmployee={activeEmployee}
            isRh={isRhUser}
            groupMetaByManagerId={groupMetaByManagerId}
            subTeams={subTeams}
          />
        ) : activeTab === 'treinamentos' ? (
          <ErrorBoundary fallbackTitle="Treinamentos & Meet" fallbackMessage="Ocorreu uma instabilidade ao carregar o módulo de treinamentos.">
            <ManagerTrainingCommunicationsHub
              employees={employees}
              shifts={shifts}
              activeEmployee={activeEmployee}
              isDark={isDark}
              isRh={isRhUser}
              groupMetaByManagerId={groupMetaByManagerId}
              subTeams={subTeams}
              onShiftCreated={onTrainingShiftCreated}
              onNavigateToCalendar={() => setActiveTab('orbit')}
            />
          </ErrorBoundary>
        ) : activeTab === 'dashboard' ? (
          <ErrorBoundary fallbackTitle="Dashboard Gerencial" fallbackMessage="Ocorreu uma instabilidade ao carregar os gráficos e indicadores.">
            <ManagerDashboardView
              employees={employees}
              shifts={shifts}
              justifications={justifications || []}
              requests={requests || []}
              pjReports={pjReports}
              activeEmployee={activeEmployee}
              isDark={isDark}
              isRh={isRhUser}
              groupMetaByManagerId={groupMetaByManagerId}
              subTeams={subTeams}
              onNavigateTab={setActiveTab}
            />
          </ErrorBoundary>
        ) : activeTab === 'pj_entregas' ? (
          <ManagerPjDeliverablesView
            employees={employees}
            pjReports={pjReports}
            activeEmployee={activeEmployee}
            onApproveReport={onApprovePjReport}
            onRejectReport={onRejectPjReport}
            isDark={isDark}
            isRh={isRhUser}
            groupMetaByManagerId={groupMetaByManagerId}
            subTeams={subTeams}
          />
        ) : activeTab === 'auditoria' ? (
          <ErrorBoundary fallbackTitle="Auditoria RH" fallbackMessage="Ocorreu uma instabilidade ao carregar a trilha de auditoria.">
            <RhAuditView
              activeEmployee={activeEmployee}
              employees={employees}
              groupMetaByManagerId={groupMetaByManagerId}
              isDark={isDark}
              isRh={isRhUser}
            />
          </ErrorBoundary>
        ) : (
          <ErrorBoundary fallbackTitle="Painel de Gestão" fallbackMessage="Ocorreu uma instabilidade na exibição do painel. Clique abaixo para recarregar com segurança.">
            <ManagerMatrixGrid
              employees={employees}
              shifts={shifts}
              pendingRequestsCount={pendingRequestsCount}
              activeTab={activeTab}
              onOpenCreateShift={createShift}
              onOpenEditShift={onUpdateShift}
              onOpenRequests={onOpenRequests}
              onOpenPjModal={() => setActiveTab('pj_entregas')}
              onExportCsv={exportCsv}
              onAddEmployee={() => setIsAddUserModalOpen(true)}
              onSwitchToEmployee={onSwitchToEmployee}
              onOpenChat={onOpenChat}
              onOpenNotifications={onOpenNotifications}
              unreadChatCount={unreadChatCount}
              onNavigateToOrbit={() => setActiveTab('orbit')}
              theme={theme}
              activeEmployee={activeEmployee}
              isRh={isRhUser}
              groupMetaByManagerId={groupMetaByManagerId}
              subTeams={subTeams}
              usingLocalGroupsFallback={usingLocalGroupsFallback}
              onSaveGroupMeta={handleSaveGroupMeta}
              onSaveSubTeam={handleSaveSubTeam}
              onDeleteSubTeam={handleDeleteSubTeam}
              onUpdateEmployee={onUpdateEmployee}
              onUpdateEmployeesBatch={onUpdateEmployeesBatch}
              onDeactivateEmployee={onDeactivateEmployee}
              onDeleteShift={onDeleteShift}
              onDeleteShiftsBulk={onDeleteShiftsBulk}
              justifications={justifications}
              requests={requests}
              timeBankMovements={timeBankMovements}
              onApproveRequest={onApproveRequest}
              onRejectRequest={onRejectRequest}
              onCreateDirectTimeOff={onCreateDirectTimeOff}
              onUpdateRequest={onUpdateRequest}
              onApproveJustification={onApproveJustification}
              onRejectJustification={onRejectJustification}
              onHomologateShiftOvertime={onHomologateShiftOvertime}
              onConfirmTimeBankDebit={onConfirmTimeBankDebit}
              onCreateTimeBankMovement={onCreateTimeBankMovement}
              onNavigateToApprovals={() => setActiveTab('aprovacoes')}
              onNavigateToChat={() => setActiveTab('chat')}
            />
          </ErrorBoundary>
        )}
      </main>
    </div>
    <AddUserModal 
      isOpen={isAddUserModalOpen} 
      onClose={() => setIsAddUserModalOpen(false)} 
      onAddEmployee={onAddEmployee} 
      employees={employees} 
      activeEmployee={activeEmployee}
      theme={theme} 
    />
  </>;
};
