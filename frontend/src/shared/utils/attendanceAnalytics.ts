import {
  AbsenceJustification,
  ContractType,
  Employee,
  OvertimeDestination,
  PjDeliverableReport,
  Shift,
  TimeOffRequest,
} from '@/types';
import {
  addDaysLocal,
  evaluatePunchTolerance,
  formatDateBR,
  isShiftPast24hWithoutPunch,
  normalizeDateToISO,
  parseDateSortTimestamp,
  toLocalDateString,
} from './dateUtils';
import { resolveAttendanceReportStatusAndObs } from './attendanceUtils';
import {
  exceedsCltDailyOvertimeCap,
  parseOvertimeStatusFromNotes,
  resolveDefaultOvertimeDestination,
  resolveOvertimeRatePercent,
} from './overtimeUtils';
import {
  TeamSubGroup,
  matchesTeamGroupFilter,
} from './teamGroupUtils';

export type PeriodPreset =
  | '7d'
  | '30d'
  | 'current_month'
  | 'prev_month'
  | '90d'
  | 'custom';

export type OccurrenceFocus =
  | 'all'
  | 'absent'
  | 'justified'
  | 'late'
  | 'overtime'
  | 'gps_outside';

export interface DashboardFilters {
  periodPreset: PeriodPreset;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  department: string; // 'all' ou nome do setor
  employeeId: string; // 'all' ou ID do colaborador
  contractType: 'all' | ContractType;
  occurrenceFocus: OccurrenceFocus;
  groupFilter?: string; // 'all' | 'manager:<id>' | 'subteam:<id>' | '__unassigned__'
}

export type ShiftClassificationCategory =
  | 'present'
  | 'late'
  | 'absent'
  | 'justified'
  | 'pending';

export type OvertimeStatusKind =
  | 'none'
  | 'pending'
  | 'homologated'
  | 'adjusted'
  | 'forgetfulness';

export interface ClassifiedShiftRecord {
  shift: Shift;
  employee?: Employee;
  dateIso: string;
  department: string;
  category: ShiftClassificationCategory;
  statusLabel: 'Presente' | 'Atrasado' | 'Ausente' | 'Justificado' | 'Pendente';
  cleanObs: string;
  isDecisionPending: boolean;
  scheduledMinutes: number;
  rawWorkedMinutes: number;
  effectiveWorkedMinutes: number;
  workedMinutes: number;
  balanceMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  exitExtraMinutes: number;
  overtimeMinutes: number;
  overtimeHomologatedMinutes: number;
  overtimePendingMinutes: number;
  overtimeStatus: OvertimeStatusKind;
  overtimeDestination?: OvertimeDestination;
  overtimeRatePercent?: 50 | 100;
  exceedsDailyCltCap: boolean;
  deficitMinutes: number;
  isOvertimeHomologated: boolean;
  isOvertimeAdjusted: boolean;
  isOvertimePending: boolean;
  isForgetfulness: boolean;
  isGpsOutside: boolean;
  hasGpsData: boolean;
  hasWorkedPunch: boolean;
}

export interface TimelinePoint {
  key: string;
  label: string;
  fullDate: string;
  absent: number;
  justified: number;
  late: number;
  present: number;
  overtimeHours: number;
  scheduledHours: number;
  workedHours: number;
}

export interface StatusDistributionItem {
  name: string;
  focusKey: OccurrenceFocus | 'present' | 'pending';
  value: number;
  color: string;
}

export interface DepartmentAnalyticsItem {
  dept: string;
  employeesCount: number;
  totalShifts: number;
  evaluatedShifts: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  justifiedCount: number;
  totalAbsences: number;
  absenteeismRate: number;
  unexcusedAbsenteeismRate: number;
  punctualityRate: number;
  scheduledMinutes: number;
  workedMinutes: number;
  scheduledHours: number;
  workedHours: number;
  balanceHours: number;
  overtimeMinutes: number;
}

export interface WeekdayPatternItem {
  dayIndex: number; // 0=Seg .. 6=Dom
  dayShort: string;
  dayFull: string;
  absent: number;
  justified: number;
  late: number;
  present: number;
  totalIssues: number;
}

export interface EmployeeRankingItem {
  employee: Employee;
  evaluatedShifts: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  justifiedCount: number;
  totalAbsences: number;
  lateMinutes: number;
  overtimeMinutes: number;
  gpsOutsideCount: number;
  absenteeismRate: number;
  attentionScore: number;
}

export interface ProactiveAlertItem {
  id: string;
  kind: 'recurrence_absence' | 'recurrence_late' | 'contract_expiring' | 'pj_quota' | 'overtime_cap';
  severity: 'high' | 'medium';
  title: string;
  description: string;
  employeeId: string;
  employeeName: string;
  department: string;
}

export interface PjContractorAnalyticsItem {
  employee: Employee;
  hoursApproved: number;
  hoursPending: number;
  hoursRejected: number;
  totalHours: number;
  monthlyQuota: number;
  quotaPct: number;
  hourlyRate: number;
  estimatedApprovedCost: number;
  estimatedTotalCost: number;
  entriesCount: number;
}

export interface PjBucketAnalyticsItem {
  name: string;
  hours: number;
  approvedHours: number;
  estimatedCost: number;
  entriesCount: number;
}

export interface DashboardKpis {
  totalShifts: number;
  evaluatedShifts: number;
  presentCount: number;
  lateCount: number;
  unexcusedAbsences: number;
  justifiedAbsences: number;
  totalAbsences: number;
  pendingShifts: number;
  unexcusedAbsenteeismRate: number;
  totalAbsenteeismRate: number;
  punctualityRate: number;
  totalLateMinutes: number;
  totalScheduledMinutes: number;
  totalWorkedMinutes: number;
  netBalanceMinutes: number;
  overtimeHomologatedMinutes: number;
  overtimePendingMinutes: number;
  overtimeBankMinutes: number;
  overtimePayroll50Minutes: number;
  overtimePayroll100Minutes: number;
  overtimeCapExceededCount: number;
  overtimeAdjustedCount: number;
  deficitMinutes: number;
  gpsTotalPunches: number;
  gpsValidCount: number;
  gpsOutsideCount: number;
  forgetfulnessCount: number;
  pendingApprovalsCount: number;
  // Deltas vs período anterior (em pontos percentuais ou diferença absoluta)
  deltas: {
    totalAbsenteeismDiffPP: number | null;
    totalAbsencesDiff: number | null;
    punctualityDiffPP: number | null;
    workedHoursDiff: number | null;
  };
}

export interface ManagerAnalyticsResult {
  dateRange: {
    startDate: string;
    endDate: string;
    prevStartDate: string;
    prevEndDate: string;
  };
  kpis: DashboardKpis;
  timeline: TimelinePoint[];
  statusDistribution: StatusDistributionItem[];
  byDepartment: DepartmentAnalyticsItem[];
  byWeekday: WeekdayPatternItem[];
  employeeRanking: EmployeeRankingItem[];
  alerts: ProactiveAlertItem[];
  pjSummary: {
    contractors: PjContractorAnalyticsItem[];
    byProject: PjBucketAnalyticsItem[];
    byCostCenter: PjBucketAnalyticsItem[];
    totalHours: number;
    approvedHours: number;
    pendingHours: number;
    estimatedApprovedCost: number;
    estimatedTotalCost: number;
  };
  drilldownRows: ClassifiedShiftRecord[];
  allClassifiedRows: ClassifiedShiftRecord[];
}

function parseTimeToMinutes(timeStr?: string): number | null {
  if (!timeStr) return null;
  const match = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

/**
 * Calcula duração líquida em minutos entre início e fim.
 * Corrige a ordem clássica de erro: primeiro trata virada de meia-noite,
 * depois desconta o intervalo com clamp em 0 (nunca gera +23h fantasma).
 */
export function calculateSafeDurationMinutes(
  startTime?: string,
  endTime?: string,
  breakMinutes: number = 0,
  options?: { onlySubtractBreakIfExceeds?: boolean }
): number {
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);
  if (startMin === null || endMin === null) return 0;

  let raw = endMin - startMin;
  if (raw < 0) {
    raw += 24 * 60;
  }

  const safeBreak = Number.isFinite(Number(breakMinutes)) ? Math.max(0, Number(breakMinutes)) : 0;
  if (options?.onlySubtractBreakIfExceeds && raw <= safeBreak + 60) {
    return Math.max(0, raw);
  }
  return Math.max(0, raw - safeBreak);
}

export function calculateScheduledMinutes(shift: Pick<Shift, 'startTime' | 'endTime' | 'breakMinutes'>): number {
  return calculateSafeDurationMinutes(shift.startTime, shift.endTime, shift.breakMinutes ?? 0);
}

export function calculateWorkedMinutes(shift: Pick<Shift, 'checkInTime' | 'checkOutTime' | 'breakMinutes'>): number {
  if (!shift.checkInTime || !shift.checkOutTime) return 0;
  return calculateSafeDurationMinutes(shift.checkInTime, shift.checkOutTime, shift.breakMinutes ?? 0, {
    onlySubtractBreakIfExceeds: true,
  });
}

export function resolveDateRangeFromPreset(
  preset: PeriodPreset,
  customStart?: string,
  customEnd?: string,
  now: Date = new Date()
): {
  startDate: string;
  endDate: string;
  prevStartDate: string;
  prevEndDate: string;
} {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayIso = toLocalDateString(today);

  if (preset === '7d' || preset === '30d' || preset === '90d') {
    const days = preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
    const start = addDaysLocal(today, -(days - 1));
    const prevEnd = addDaysLocal(start, -1);
    const prevStart = addDaysLocal(prevEnd, -(days - 1));
    return {
      startDate: toLocalDateString(start),
      endDate: todayIso,
      prevStartDate: toLocalDateString(prevStart),
      prevEndDate: toLocalDateString(prevEnd),
    };
  }

  if (preset === 'current_month') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    const prevStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const prevEnd = new Date(today.getFullYear(), today.getMonth(), 0);
    return {
      startDate: toLocalDateString(start),
      endDate: toLocalDateString(end),
      prevStartDate: toLocalDateString(prevStart),
      prevEndDate: toLocalDateString(prevEnd),
    };
  }

  if (preset === 'prev_month') {
    const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const end = new Date(today.getFullYear(), today.getMonth(), 0);
    const prevStart = new Date(today.getFullYear(), today.getMonth() - 2, 1);
    const prevEnd = new Date(today.getFullYear(), today.getMonth() - 1, 0);
    return {
      startDate: toLocalDateString(start),
      endDate: toLocalDateString(end),
      prevStartDate: toLocalDateString(prevStart),
      prevEndDate: toLocalDateString(prevEnd),
    };
  }

  const normStart = normalizeDateToISO(customStart) || toLocalDateString(addDaysLocal(today, -29));
  const normEnd = normalizeDateToISO(customEnd) || todayIso;
  const startDate = normStart <= normEnd ? normStart : normEnd;
  const endDate = normStart <= normEnd ? normEnd : normStart;

  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const sDate = new Date(sy, sm - 1, sd);
  const eDate = new Date(ey, em - 1, ed);
  const spanDays = Math.max(1, Math.round((eDate.getTime() - sDate.getTime()) / 86400000) + 1);
  const prevEnd = addDaysLocal(sDate, -1);
  const prevStart = addDaysLocal(prevEnd, -(spanDays - 1));

  return {
    startDate,
    endDate,
    prevStartDate: toLocalDateString(prevStart),
    prevEndDate: toLocalDateString(prevEnd),
  };
}

export function classifyShiftAttendance(params: {
  shift: Shift;
  employee?: Employee;
  justifications?: AbsenceJustification[];
  now?: Date;
}): ClassifiedShiftRecord {
  const { shift, employee, justifications = [], now = new Date() } = params;
  const dateIso = normalizeDateToISO(shift.date);
  const hasWorkedPunch = Boolean(shift.checkInTime) || Boolean(shift.checkOutTime);
  const isPast24h = isShiftPast24hWithoutPunch(shift, now);

  const shiftJusts = justifications.filter(
    (j) =>
      (j.shiftId && j.shiftId === shift.id) ||
      (j.employeeId === shift.employeeId && normalizeDateToISO(j.date) === dateIso)
  );

  const resolved = resolveAttendanceReportStatusAndObs({
    hasWorkedPunch,
    attendanceStatus: shift.attendanceStatus,
    notes: shift.notes,
    isPast24h,
    justifications: shiftJusts,
  });

  const categoryMap: Record<typeof resolved.status, ShiftClassificationCategory> = {
    Presente: 'present',
    Atrasado: 'late',
    Ausente: 'absent',
    Justificado: 'justified',
    Pendente: 'pending',
  };
  const category = categoryMap[resolved.status];

  const scheduledMinutes = calculateScheduledMinutes(shift);
  const rawWorkedMinutes =
    shift.checkInTime && shift.checkOutTime ? calculateWorkedMinutes(shift) : 0;

  const notes = shift.notes || '';
  const lowerNotes = notes.toLowerCase();
  const parsed = parseOvertimeStatusFromNotes(notes);
  const isForgetfulness = lowerNotes.includes('esquecimento');
  const isDelayAbonado = parsed.isDelayAbonado;

  // Atraso na entrada (sem valores inventados)
  let lateMinutes = 0;
  if (hasWorkedPunch && shift.startTime && shift.checkInTime) {
    const tol = evaluatePunchTolerance(shift.startTime, shift.checkInTime, 'entrada', 10);
    if (tol.isLate) {
      lateMinutes = tol.diffMinutes;
    }
  }
  if (lateMinutes === 0 && notes) {
    const m = notes.match(/\[Atraso (\d+)m/);
    if (m) lateMinutes = Number(m[1]) || 0;
  }
  if (isDelayAbonado || parsed.isForgetfulnessEntry) {
    lateMinutes = 0;
  }

  // Saída antecipada
  let earlyLeaveMinutes = 0;
  if (shift.endTime && shift.checkOutTime) {
    const tolOut = evaluatePunchTolerance(shift.endTime, shift.checkOutTime, 'saida', 10);
    if (tolOut.isEarlyLeave) {
      earlyLeaveMinutes = tolOut.diffMinutes;
    }
  }
  if (earlyLeaveMinutes === 0 && notes) {
    const m = notes.match(/\[Sa[íi]da Antecipada (\d+)m/);
    if (m) earlyLeaveMinutes = Number(m[1]) || 0;
  }
  if (parsed.isEarlyLeaveAbonado) {
    earlyLeaveMinutes = 0;
  }

  // Diferença bruta após horário de saída (útil para sinalizar compensação de atraso no mesmo dia)
  let exitExtraMinutes = 0;
  if (shift.endTime && shift.checkOutTime) {
    const tolOut = evaluatePunchTolerance(shift.endTime, shift.checkOutTime, 'saida', 10);
    if (tolOut.isOvertime) {
      exitExtraMinutes = tolOut.diffMinutes;
    }
  }
  if (exitExtraMinutes === 0 && notes) {
    const heMatch = notes.match(/\[HE \+(\d+)m/);
    if (heMatch) exitExtraMinutes = Number(heMatch[1]) || 0;
  }

  // Decisão do gestor sobre Hora Extra / Esquecimento de Saída
  const hasApprovedOvertimeJust = shiftJusts.some(
    (j) =>
      j.status === 'approved' &&
      /hora extra/i.test(j.reason || '') &&
      !/esquecimento/i.test(j.reason || '')
  );
  const hasRejectedOvertimeJust = shiftJusts.some(
    (j) =>
      j.status === 'rejected' &&
      /hora extra/i.test(j.reason || '') &&
      !/esquecimento/i.test(j.reason || '')
  );

  const isOvertimeHomologated = parsed.isOvertimeHomologated || hasApprovedOvertimeJust;
  const isOvertimeAdjusted =
    parsed.isOvertimeAdjusted || (!isOvertimeHomologated && hasRejectedOvertimeJust);
  const isForgetfulnessExitOutcome =
    parsed.isForgetfulnessExit &&
    (exitExtraMinutes > 0 || (scheduledMinutes > 0 && rawWorkedMinutes > scheduledMinutes));

  const effectiveWorkedMinutes =
    (isForgetfulnessExitOutcome || isOvertimeAdjusted) &&
    scheduledMinutes > 0 &&
    rawWorkedMinutes > scheduledMinutes
      ? scheduledMinutes
      : rawWorkedMinutes;
  const workedMinutes = effectiveWorkedMinutes;

  // Hora extra líquida real
  let overtimeMinutes = 0;
  if (!isForgetfulnessExitOutcome && !isOvertimeAdjusted) {
    if (shift.checkInTime && shift.checkOutTime && scheduledMinutes > 0) {
      const bal = rawWorkedMinutes - scheduledMinutes;
      if (bal > 10) {
        overtimeMinutes = bal;
      }
    } else if (exitExtraMinutes > 0) {
      overtimeMinutes = exitExtraMinutes;
    }
  }

  const overtimeStatus: OvertimeStatusKind = isForgetfulnessExitOutcome
    ? 'forgetfulness'
    : isOvertimeAdjusted
      ? 'adjusted'
      : overtimeMinutes > 0
        ? isOvertimeHomologated
          ? 'homologated'
          : 'pending'
        : 'none';

  const isOvertimePending = overtimeStatus === 'pending';
  const overtimeHomologatedMinutes = overtimeStatus === 'homologated' ? overtimeMinutes : 0;
  const overtimePendingMinutes = overtimeStatus === 'pending' ? overtimeMinutes : 0;
  const overtimeRatePercent = overtimeMinutes > 0 ? resolveOvertimeRatePercent(dateIso) : undefined;
  const overtimeDestination =
    overtimeStatus === 'homologated'
      ? parsed.destination || resolveDefaultOvertimeDestination(dateIso, employee?.overtimePolicy)
      : undefined;
  const exceedsDailyCltCap = exceedsCltDailyOvertimeCap(overtimeMinutes);

  let deficitMinutes = 0;
  if (category === 'absent') {
    deficitMinutes = scheduledMinutes;
  } else if (shift.checkInTime && shift.checkOutTime && scheduledMinutes > 0) {
    const bal = effectiveWorkedMinutes - scheduledMinutes;
    if (bal < -10) {
      deficitMinutes = Math.abs(bal);
    }
  } else if (lateMinutes > 0 || earlyLeaveMinutes > 0) {
    deficitMinutes = lateMinutes + earlyLeaveMinutes;
  }

  let balanceMinutes = 0;
  if (shift.checkInTime && shift.checkOutTime && scheduledMinutes > 0) {
    const rawBal = effectiveWorkedMinutes - scheduledMinutes;
    if (Math.abs(rawBal) > 10) {
      balanceMinutes = rawBal;
    }
  }

  const isCheckInOutside = Boolean(
    shift.checkInTime && shift.checkInLocation && shift.checkInLocation.gpsValidated === false
  );
  const isCheckOutOutside = Boolean(
    shift.checkOutTime && shift.checkOutLocation && shift.checkOutLocation.gpsValidated === false
  );
  const isGpsOutside = isCheckInOutside || isCheckOutOutside;
  const hasGpsData = Boolean(
    (shift.checkInTime && shift.checkInLocation) ||
      (shift.checkOutTime && shift.checkOutLocation)
  );

  return {
    shift,
    employee,
    dateIso,
    department: employee?.department || 'Geral',
    category,
    statusLabel: resolved.status,
    cleanObs: resolved.cleanObs,
    isDecisionPending: resolved.isDecisionPending,
    scheduledMinutes,
    rawWorkedMinutes,
    effectiveWorkedMinutes,
    workedMinutes,
    balanceMinutes,
    lateMinutes,
    earlyLeaveMinutes,
    exitExtraMinutes,
    overtimeMinutes,
    overtimeHomologatedMinutes,
    overtimePendingMinutes,
    overtimeStatus,
    overtimeDestination,
    overtimeRatePercent,
    exceedsDailyCltCap,
    deficitMinutes,
    isOvertimeHomologated,
    isOvertimeAdjusted,
    isOvertimePending,
    isForgetfulness,
    isGpsOutside,
    hasGpsData,
    hasWorkedPunch,
  };
}

function summarizeClassified(records: ClassifiedShiftRecord[]) {
  let presentCount = 0;
  let lateCount = 0;
  let unexcusedAbsences = 0;
  let justifiedAbsences = 0;
  let pendingShifts = 0;
  let totalLateMinutes = 0;
  let totalScheduledMinutes = 0;
  let totalWorkedMinutes = 0;
  let overtimeHomologatedMinutes = 0;
  let overtimePendingMinutes = 0;
  let overtimeBankMinutes = 0;
  let overtimePayroll50Minutes = 0;
  let overtimePayroll100Minutes = 0;
  let overtimeCapExceededCount = 0;
  let overtimeAdjustedCount = 0;
  let deficitMinutes = 0;
  let gpsTotalPunches = 0;
  let gpsValidCount = 0;
  let gpsOutsideCount = 0;
  let forgetfulnessCount = 0;

  for (const r of records) {
    if (r.category === 'present') presentCount++;
    else if (r.category === 'late') lateCount++;
    else if (r.category === 'absent') unexcusedAbsences++;
    else if (r.category === 'justified') justifiedAbsences++;
    else pendingShifts++;

    totalLateMinutes += r.lateMinutes;
    if (r.category !== 'pending') {
      totalScheduledMinutes += r.scheduledMinutes;
      totalWorkedMinutes += r.effectiveWorkedMinutes;
    }
    overtimeHomologatedMinutes += r.overtimeHomologatedMinutes;
    overtimePendingMinutes += r.overtimePendingMinutes;
    if (r.overtimeStatus === 'homologated') {
      if (r.overtimeDestination === 'pagamento_100') {
        overtimePayroll100Minutes += r.overtimeHomologatedMinutes;
      } else if (r.overtimeDestination === 'pagamento_50') {
        overtimePayroll50Minutes += r.overtimeHomologatedMinutes;
      } else {
        overtimeBankMinutes += r.overtimeHomologatedMinutes;
      }
    }
    if (r.exceedsDailyCltCap) overtimeCapExceededCount++;
    if (r.isOvertimeAdjusted) overtimeAdjustedCount++;
    deficitMinutes += r.deficitMinutes;
    if (r.isForgetfulness) forgetfulnessCount++;
    if (r.hasGpsData) {
      gpsTotalPunches++;
      if (r.isGpsOutside) gpsOutsideCount++;
      else gpsValidCount++;
    }
  }

  const evaluatedShifts = presentCount + lateCount + unexcusedAbsences + justifiedAbsences;
  const totalAbsences = unexcusedAbsences + justifiedAbsences;
  const unexcusedAbsenteeismRate =
    evaluatedShifts > 0 ? Number(((unexcusedAbsences / evaluatedShifts) * 100).toFixed(1)) : 0;
  const totalAbsenteeismRate =
    evaluatedShifts > 0 ? Number(((totalAbsences / evaluatedShifts) * 100).toFixed(1)) : 0;
  const workedCount = presentCount + lateCount;
  const punctualityRate =
    workedCount > 0 ? Number(((presentCount / workedCount) * 100).toFixed(1)) : 100;

  return {
    totalShifts: records.length,
    evaluatedShifts,
    presentCount,
    lateCount,
    unexcusedAbsences,
    justifiedAbsences,
    totalAbsences,
    pendingShifts,
    unexcusedAbsenteeismRate,
    totalAbsenteeismRate,
    punctualityRate,
    totalLateMinutes,
    totalScheduledMinutes,
    totalWorkedMinutes,
    netBalanceMinutes: totalWorkedMinutes - totalScheduledMinutes,
    overtimeHomologatedMinutes,
    overtimePendingMinutes,
    overtimeBankMinutes,
    overtimePayroll50Minutes,
    overtimePayroll100Minutes,
    overtimeCapExceededCount,
    overtimeAdjustedCount,
    deficitMinutes,
    gpsTotalPunches,
    gpsValidCount,
    gpsOutsideCount,
    forgetfulnessCount,
  };
}

function getWeekdayIndexMonFirst(dateIso: string): number {
  const parts = dateIso.split('-').map(Number);
  if (parts.length !== 3) return 0;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  const d = dt.getDay(); // 0=Dom .. 6=Sab
  return d === 0 ? 6 : d - 1; // 0=Seg .. 6=Dom
}

function getMondayIso(dateIso: string): string {
  const parts = dateIso.split('-').map(Number);
  if (parts.length !== 3) return dateIso;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  const d = dt.getDay();
  const monday = addDaysLocal(dt, d === 0 ? -6 : 1 - d);
  return toLocalDateString(monday);
}

export function computeManagerAnalytics(params: {
  employees: Employee[];
  shifts: Shift[];
  justifications?: AbsenceJustification[];
  requests?: TimeOffRequest[];
  pjReports?: PjDeliverableReport[];
  filters: DashboardFilters;
  subTeams?: TeamSubGroup[];
  now?: Date;
}): ManagerAnalyticsResult {
  const {
    employees = [],
    shifts = [],
    justifications = [],
    requests = [],
    pjReports = [],
    filters,
    subTeams = [],
    now = new Date(),
  } = params;

  const dateRange = resolveDateRangeFromPreset(
    filters.periodPreset,
    filters.startDate,
    filters.endDate,
    now
  );

  // Colaboradores dentro do recorte de grupo/equipe / setor / colaborador / regime
  const scopedEmployees = employees.filter((emp) => {
    if (!matchesTeamGroupFilter(emp, filters.groupFilter, employees, subTeams)) {
      return false;
    }
    if (filters.department !== 'all' && (emp.department || 'Geral') !== filters.department) {
      return false;
    }
    if (filters.employeeId !== 'all' && emp.id !== filters.employeeId) {
      return false;
    }
    if (filters.contractType !== 'all' && (emp.contractType || 'CLT') !== filters.contractType) {
      return false;
    }
    return true;
  });

  const scopedEmployeeIds = new Set(scopedEmployees.map((e) => e.id));
  const empMap = new Map(employees.map((e) => [e.id, e]));

  const currentPeriodRaw: ClassifiedShiftRecord[] = [];
  const prevPeriodRaw: ClassifiedShiftRecord[] = [];

  for (const s of shifts) {
    if (!scopedEmployeeIds.has(s.employeeId)) continue;
    const dateIso = normalizeDateToISO(s.date);
    if (!dateIso) continue;

    if (dateIso >= dateRange.startDate && dateIso <= dateRange.endDate) {
      currentPeriodRaw.push(
        classifyShiftAttendance({
          shift: s,
          employee: empMap.get(s.employeeId),
          justifications,
          now,
        })
      );
    } else if (dateIso >= dateRange.prevStartDate && dateIso <= dateRange.prevEndDate) {
      prevPeriodRaw.push(
        classifyShiftAttendance({
          shift: s,
          employee: empMap.get(s.employeeId),
          justifications,
          now,
        })
      );
    }
  }

  const matchesOccurrenceFocus = (rec: ClassifiedShiftRecord): boolean => {
    switch (filters.occurrenceFocus) {
      case 'absent':
        return rec.category === 'absent';
      case 'justified':
        return rec.category === 'justified';
      case 'late':
        return rec.category === 'late';
      case 'overtime':
        return rec.overtimeMinutes > 0;
      case 'gps_outside':
        return rec.isGpsOutside;
      default:
        return true;
    }
  };

  const currentSummary = summarizeClassified(currentPeriodRaw);
  const prevSummary = summarizeClassified(prevPeriodRaw);

  const pendingReqs = requests.filter(
    (r) =>
      scopedEmployeeIds.has(r.employeeId) &&
      r.status === 'pending' &&
      !(r.type === 'swap' && r.peerStatus === 'pending')
  ).length;
  const pendingJusts = justifications.filter(
    (j) => scopedEmployeeIds.has(j.employeeId) && j.status === 'pending'
  ).length;
  const pendingPj = pjReports.filter(
    (p) =>
      scopedEmployeeIds.has(p.employeeId) &&
      p.status === 'pending' &&
      !p.period?.startsWith('__')
  ).length;

  const hasPrevData = prevSummary.evaluatedShifts > 0;
  const deltas: DashboardKpis['deltas'] = {
    totalAbsenteeismDiffPP: hasPrevData
      ? Number((currentSummary.totalAbsenteeismRate - prevSummary.totalAbsenteeismRate).toFixed(1))
      : null,
    totalAbsencesDiff:
      prevPeriodRaw.length > 0
        ? currentSummary.totalAbsences - prevSummary.totalAbsences
        : null,
    punctualityDiffPP:
      prevSummary.presentCount + prevSummary.lateCount > 0 &&
      currentSummary.presentCount + currentSummary.lateCount > 0
        ? Number((currentSummary.punctualityRate - prevSummary.punctualityRate).toFixed(1))
        : null,
    workedHoursDiff:
      prevPeriodRaw.length > 0
        ? Number(((currentSummary.totalWorkedMinutes - prevSummary.totalWorkedMinutes) / 60).toFixed(1))
        : null,
  };

  const kpis: DashboardKpis = {
    ...currentSummary,
    pendingApprovalsCount: pendingReqs + pendingJusts + pendingPj,
    deltas,
  };

  // Série temporal: agrupa por dia (<= 31 dias) ou por semana (> 31 dias)
  const [sy, sm, sd] = dateRange.startDate.split('-').map(Number);
  const [ey, em, ed] = dateRange.endDate.split('-').map(Number);
  const rangeDays =
    Math.round(
      (new Date(ey, em - 1, ed).getTime() - new Date(sy, sm - 1, sd).getTime()) / 86400000
    ) + 1;
  const groupByWeek = rangeDays > 31;

  const timelineMap = new Map<
    string,
    {
      key: string;
      label: string;
      fullDate: string;
      absent: number;
      justified: number;
      late: number;
      present: number;
      overtimeMinutes: number;
      scheduledMinutes: number;
      workedMinutes: number;
    }
  >();

  // Preenche eixos vazios para séries diárias (até 31 dias) para gráfico contínuo
  if (!groupByWeek && rangeDays <= 31) {
    for (let i = 0; i < rangeDays; i++) {
      const dIso = toLocalDateString(addDaysLocal(new Date(sy, sm - 1, sd), i));
      const parts = dIso.split('-');
      timelineMap.set(dIso, {
        key: dIso,
        label: `${parts[2]}/${parts[1]}`,
        fullDate: formatDateBR(dIso),
        absent: 0,
        justified: 0,
        late: 0,
        present: 0,
        overtimeMinutes: 0,
        scheduledMinutes: 0,
        workedMinutes: 0,
      });
    }
  }

  for (const r of currentPeriodRaw) {
    const key = groupByWeek ? getMondayIso(r.dateIso) : r.dateIso;
    if (!timelineMap.has(key)) {
      const parts = key.split('-');
      timelineMap.set(key, {
        key,
        label: groupByWeek ? `Sem ${parts[2]}/${parts[1]}` : `${parts[2]}/${parts[1]}`,
        fullDate: groupByWeek ? `Semana de ${formatDateBR(key)}` : formatDateBR(key),
        absent: 0,
        justified: 0,
        late: 0,
        present: 0,
        overtimeMinutes: 0,
        scheduledMinutes: 0,
        workedMinutes: 0,
      });
    }
    const bucket = timelineMap.get(key)!;
    if (r.category === 'absent') bucket.absent++;
    else if (r.category === 'justified') bucket.justified++;
    else if (r.category === 'late') bucket.late++;
    else if (r.category === 'present') bucket.present++;

    bucket.overtimeMinutes += r.overtimeMinutes;
    if (r.category !== 'pending') {
      bucket.scheduledMinutes += r.scheduledMinutes;
      bucket.workedMinutes += r.workedMinutes;
    }
  }

  const timeline: TimelinePoint[] = Array.from(timelineMap.values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((b) => ({
      key: b.key,
      label: b.label,
      fullDate: b.fullDate,
      absent: b.absent,
      justified: b.justified,
      late: b.late,
      present: b.present,
      overtimeHours: Number((b.overtimeMinutes / 60).toFixed(1)),
      scheduledHours: Number((b.scheduledMinutes / 60).toFixed(1)),
      workedHours: Number((b.workedMinutes / 60).toFixed(1)),
    }));

  // Distribuição de status (Donut)
  const rawStatusDistribution: StatusDistributionItem[] = [
    { name: 'Presente no Horário', focusKey: 'present', value: currentSummary.presentCount, color: '#22c55e' },
    { name: 'Atraso', focusKey: 'late', value: currentSummary.lateCount, color: '#F59242' },
    { name: 'Falta Injustificada', focusKey: 'absent', value: currentSummary.unexcusedAbsences, color: '#e11d48' },
    { name: 'Atestado / Abono', focusKey: 'justified', value: currentSummary.justifiedAbsences, color: '#38bdf8' },
    { name: 'Pendente / Futuro', focusKey: 'pending', value: currentSummary.pendingShifts, color: '#64748b' },
  ];
  const statusDistribution = rawStatusDistribution.filter((item) => item.value > 0);

  // Quebra por Departamento
  const deptGroups = new Map<string, { empCount: number; recs: ClassifiedShiftRecord[] }>();
  for (const emp of scopedEmployees) {
    const d = emp.department || 'Geral';
    if (!deptGroups.has(d)) deptGroups.set(d, { empCount: 0, recs: [] });
    deptGroups.get(d)!.empCount++;
  }
  for (const rec of currentPeriodRaw) {
    if (!deptGroups.has(rec.department)) {
      deptGroups.set(rec.department, { empCount: 0, recs: [] });
    }
    deptGroups.get(rec.department)!.recs.push(rec);
  }

  const byDepartment: DepartmentAnalyticsItem[] = Array.from(deptGroups.entries())
    .map(([dept, group]) => {
      const sum = summarizeClassified(group.recs);
      const overtimeMinutes = group.recs.reduce((acc, r) => acc + r.overtimeMinutes, 0);
      return {
        dept,
        employeesCount: group.empCount,
        totalShifts: sum.totalShifts,
        evaluatedShifts: sum.evaluatedShifts,
        presentCount: sum.presentCount,
        lateCount: sum.lateCount,
        absentCount: sum.unexcusedAbsences,
        justifiedCount: sum.justifiedAbsences,
        totalAbsences: sum.totalAbsences,
        absenteeismRate: sum.totalAbsenteeismRate,
        unexcusedAbsenteeismRate: sum.unexcusedAbsenteeismRate,
        punctualityRate: sum.punctualityRate,
        scheduledMinutes: sum.totalScheduledMinutes,
        workedMinutes: sum.totalWorkedMinutes,
        scheduledHours: Number((sum.totalScheduledMinutes / 60).toFixed(1)),
        workedHours: Number((sum.totalWorkedMinutes / 60).toFixed(1)),
        balanceHours: Number((sum.netBalanceMinutes / 60).toFixed(1)),
        overtimeMinutes,
      };
    })
    .sort((a, b) => b.totalAbsences - a.totalAbsences || b.absenteeismRate - a.absenteeismRate);

  // Padrão por Dia da Semana (Seg–Dom)
  const weekdayLabels = [
    { short: 'Seg', full: 'Segunda-feira' },
    { short: 'Ter', full: 'Terça-feira' },
    { short: 'Qua', full: 'Quarta-feira' },
    { short: 'Qui', full: 'Quinta-feira' },
    { short: 'Sex', full: 'Sexta-feira' },
    { short: 'Sáb', full: 'Sábado' },
    { short: 'Dom', full: 'Domingo' },
  ];
  const byWeekday: WeekdayPatternItem[] = weekdayLabels.map((w, idx) => ({
    dayIndex: idx,
    dayShort: w.short,
    dayFull: w.full,
    absent: 0,
    justified: 0,
    late: 0,
    present: 0,
    totalIssues: 0,
  }));

  for (const r of currentPeriodRaw) {
    const idx = getWeekdayIndexMonFirst(r.dateIso);
    const slot = byWeekday[idx];
    if (!slot) continue;
    if (r.category === 'absent') {
      slot.absent++;
      slot.totalIssues++;
    } else if (r.category === 'justified') {
      slot.justified++;
      slot.totalIssues++;
    } else if (r.category === 'late') {
      slot.late++;
      slot.totalIssues++;
    } else if (r.category === 'present') {
      slot.present++;
    }
  }

  // Ranking de Atenção por Colaborador
  const empRecMap = new Map<string, ClassifiedShiftRecord[]>();
  for (const r of currentPeriodRaw) {
    if (!empRecMap.has(r.shift.employeeId)) empRecMap.set(r.shift.employeeId, []);
    empRecMap.get(r.shift.employeeId)!.push(r);
  }

  const employeeRanking: EmployeeRankingItem[] = scopedEmployees
    .map((emp) => {
      const recs = empRecMap.get(emp.id) || [];
      const sum = summarizeClassified(recs);
      const overtimeMinutes = recs.reduce((acc, r) => acc + r.overtimeMinutes, 0);
      const attentionScore =
        sum.unexcusedAbsences * 3 + sum.justifiedAbsences * 1.5 + sum.lateCount + sum.gpsOutsideCount * 0.5;
      return {
        employee: emp,
        evaluatedShifts: sum.evaluatedShifts,
        presentCount: sum.presentCount,
        lateCount: sum.lateCount,
        absentCount: sum.unexcusedAbsences,
        justifiedCount: sum.justifiedAbsences,
        totalAbsences: sum.totalAbsences,
        lateMinutes: sum.totalLateMinutes,
        overtimeMinutes,
        gpsOutsideCount: sum.gpsOutsideCount,
        absenteeismRate: sum.totalAbsenteeismRate,
        attentionScore,
      };
    })
    .filter((item) => item.evaluatedShifts > 0 || item.totalAbsences > 0 || item.lateCount > 0)
    .sort(
      (a, b) =>
        b.attentionScore - a.attentionScore ||
        b.absentCount - a.absentCount ||
        b.lateMinutes - a.lateMinutes
    );

  // Analytics PJ (usando relatórios submetidos no recorte de data)
  const pjEmployees = scopedEmployees.filter((e) => e.contractType === 'PJ');
  const pjEmpIds = new Set(pjEmployees.map((e) => e.id));
  const projectMap = new Map<string, PjBucketAnalyticsItem>();
  const ccMap = new Map<string, PjBucketAnalyticsItem>();

  const contractorsMap = new Map<string, PjContractorAnalyticsItem>();
  for (const emp of pjEmployees) {
    const quota = Number(emp.monthlyHoursQuota || emp.pjMonthlyHoursQuota || 160);
    const rate = Number(emp.hourlyRate || 0);
    contractorsMap.set(emp.id, {
      employee: emp,
      hoursApproved: 0,
      hoursPending: 0,
      hoursRejected: 0,
      totalHours: 0,
      monthlyQuota: quota,
      quotaPct: 0,
      hourlyRate: rate,
      estimatedApprovedCost: 0,
      estimatedTotalCost: 0,
      entriesCount: 0,
    });
  }

  for (const rep of pjReports) {
    if (!pjEmpIds.has(rep.employeeId)) continue;
    if (rep.period?.startsWith('__') || (rep.status as string) === 'draft') continue;
    const item = contractorsMap.get(rep.employeeId);
    if (!item) continue;

    const entries = rep.timesheetEntries && rep.timesheetEntries.length > 0
      ? rep.timesheetEntries
      : [
          {
            id: `rep-${rep.id}`,
            date: normalizeDateToISO(rep.submittedAt) || dateRange.endDate,
            project: rep.period || 'Fechamento PJ',
            costCenter: item.employee.department || 'Geral',
            taskDescription: rep.activitiesDescription || '',
            startTime: '09:00',
            endTime: '18:00',
            breakMinutes: 0,
            durationHours: Number(rep.hoursWorked) || 0,
            status: rep.status,
          },
        ];

    const seenKeys = new Set<string>();
    for (const entry of entries) {
      const key = entry.id || `${entry.date}|${entry.startTime}|${entry.project}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const entryIso = normalizeDateToISO(entry.date);
      if (entryIso && (entryIso < dateRange.startDate || entryIso > dateRange.endDate)) {
        continue;
      }

      const hrs = Number(entry.durationHours) || 0;
      const st = entry.status || rep.status || 'pending';
      item.totalHours += hrs;
      item.entriesCount++;
      if (st === 'approved') item.hoursApproved += hrs;
      else if (st === 'rejected') item.hoursRejected += hrs;
      else item.hoursPending += hrs;

      const projName = (entry.project || 'Projeto Geral').trim();
      if (!projectMap.has(projName)) {
        projectMap.set(projName, {
          name: projName,
          hours: 0,
          approvedHours: 0,
          estimatedCost: 0,
          entriesCount: 0,
        });
      }
      const projBucket = projectMap.get(projName)!;
      projBucket.hours += hrs;
      if (st === 'approved') projBucket.approvedHours += hrs;
      projBucket.estimatedCost += hrs * item.hourlyRate;
      projBucket.entriesCount++;

      const ccName = (entry.costCenter || item.employee.department || 'Geral').trim();
      if (!ccMap.has(ccName)) {
        ccMap.set(ccName, {
          name: ccName,
          hours: 0,
          approvedHours: 0,
          estimatedCost: 0,
          entriesCount: 0,
        });
      }
      const ccBucket = ccMap.get(ccName)!;
      ccBucket.hours += hrs;
      if (st === 'approved') ccBucket.approvedHours += hrs;
      ccBucket.estimatedCost += hrs * item.hourlyRate;
      ccBucket.entriesCount++;
    }
  }

  const contractors = Array.from(contractorsMap.values())
    .map((c) => {
      const totalHours = Number(c.totalHours.toFixed(1));
      const hoursApproved = Number(c.hoursApproved.toFixed(1));
      const hoursPending = Number(c.hoursPending.toFixed(1));
      const hoursRejected = Number(c.hoursRejected.toFixed(1));
      const quotaPct = c.monthlyQuota > 0 ? Number(((totalHours / c.monthlyQuota) * 100).toFixed(1)) : 0;
      return {
        ...c,
        totalHours,
        hoursApproved,
        hoursPending,
        hoursRejected,
        quotaPct,
        estimatedApprovedCost: Number((hoursApproved * c.hourlyRate).toFixed(2)),
        estimatedTotalCost: Number((totalHours * c.hourlyRate).toFixed(2)),
      };
    })
    .sort((a, b) => b.totalHours - a.totalHours);

  const byProject = Array.from(projectMap.values())
    .map((p) => ({
      ...p,
      hours: Number(p.hours.toFixed(1)),
      approvedHours: Number(p.approvedHours.toFixed(1)),
      estimatedCost: Number(p.estimatedCost.toFixed(2)),
    }))
    .sort((a, b) => b.hours - a.hours);

  const byCostCenter = Array.from(ccMap.values())
    .map((c) => ({
      ...c,
      hours: Number(c.hours.toFixed(1)),
      approvedHours: Number(c.approvedHours.toFixed(1)),
      estimatedCost: Number(c.estimatedCost.toFixed(2)),
    }))
    .sort((a, b) => b.hours - a.hours);

  // Alertas Proativos
  const alerts: ProactiveAlertItem[] = [];
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  for (const r of employeeRanking) {
    if (r.absentCount >= 2) {
      alerts.push({
        id: `alert-abs-${r.employee.id}`,
        kind: 'recurrence_absence',
        severity: 'high',
        title: `${r.absentCount} faltas injustificadas no período`,
        description: `${r.employee.name} (${r.employee.department || 'Geral'}) acumula ${r.absentCount} faltas sem justificativa.`,
        employeeId: r.employee.id,
        employeeName: r.employee.name,
        department: r.employee.department || 'Geral',
      });
    }
    if (r.lateCount >= 3) {
      alerts.push({
        id: `alert-late-${r.employee.id}`,
        kind: 'recurrence_late',
        severity: 'medium',
        title: `${r.lateCount} atrasos recorrentes (${r.lateMinutes} min)`,
        description: `${r.employee.name} atingiu ${r.lateCount} atrasos somando ${r.lateMinutes} min no período.`,
        employeeId: r.employee.id,
        employeeName: r.employee.name,
        department: r.employee.department || 'Geral',
      });
    }
  }

  for (const emp of scopedEmployees) {
    if (emp.contractType === 'TEMPORARIO' && emp.contractEndDate) {
      const endIso = normalizeDateToISO(emp.contractEndDate);
      const parts = endIso.split('-').map(Number);
      if (parts.length === 3) {
        const endMidnight = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
        const daysRemaining = Math.round((endMidnight - todayMidnight) / 86400000);
        if (daysRemaining <= 30) {
          alerts.push({
            id: `alert-temp-${emp.id}`,
            kind: 'contract_expiring',
            severity: daysRemaining <= 7 ? 'high' : 'medium',
            title:
              daysRemaining < 0
                ? `Contrato temporário vencido há ${Math.abs(daysRemaining)}d`
                : daysRemaining === 0
                  ? 'Contrato temporário vence hoje'
                  : `Contrato temporário vence em ${daysRemaining}d`,
            description: `${emp.name} (${emp.department || 'Geral'}) — término em ${formatDateBR(endIso)}.`,
            employeeId: emp.id,
            employeeName: emp.name,
            department: emp.department || 'Geral',
          });
        }
      }
    }
  }

  for (const pj of contractors) {
    if (pj.quotaPct >= 85) {
      alerts.push({
        id: `alert-pj-${pj.employee.id}`,
        kind: 'pj_quota',
        severity: pj.quotaPct >= 100 ? 'high' : 'medium',
        title: `Cota mensal PJ em ${pj.quotaPct}%`,
        description: `${pj.employee.name} registrou ${pj.totalHours}h de ${pj.monthlyQuota}h contratadas.`,
        employeeId: pj.employee.id,
        employeeName: pj.employee.name,
        department: pj.employee.department || 'Geral',
      });
    }
  }

  for (const [empId, recs] of empRecMap.entries()) {
    const capExceededRecs = recs.filter((r) => r.exceedsDailyCltCap);
    if (capExceededRecs.length > 0) {
      const emp = empMap.get(empId);
      if (emp) {
        const maxOt = Math.max(...capExceededRecs.map((r) => r.overtimeMinutes));
        alerts.push({
          id: `alert-otcap-${emp.id}`,
          kind: 'overtime_cap',
          severity: 'high',
          title: `${capExceededRecs.length} turno(s) acima de 2h extras/dia (CLT Art. 59)`,
          description: `${emp.name} atingiu até +${maxOt} min extras em um único dia (limite legal CLT: 120 min/dia).`,
          employeeId: emp.id,
          employeeName: emp.name,
          department: emp.department || 'Geral',
        });
      }
    }
  }

  const drilldownRows = currentPeriodRaw
    .filter(matchesOccurrenceFocus)
    .sort((a, b) => parseDateSortTimestamp(b.dateIso) - parseDateSortTimestamp(a.dateIso));

  return {
    dateRange,
    kpis,
    timeline,
    statusDistribution,
    byDepartment,
    byWeekday,
    employeeRanking,
    alerts,
    pjSummary: {
      contractors,
      byProject,
      byCostCenter,
      totalHours: Number(contractors.reduce((a, c) => a + c.totalHours, 0).toFixed(1)),
      approvedHours: Number(contractors.reduce((a, c) => a + c.hoursApproved, 0).toFixed(1)),
      pendingHours: Number(contractors.reduce((a, c) => a + c.hoursPending, 0).toFixed(1)),
      estimatedApprovedCost: Number(
        contractors.reduce((a, c) => a + c.estimatedApprovedCost, 0).toFixed(2)
      ),
      estimatedTotalCost: Number(
        contractors.reduce((a, c) => a + c.estimatedTotalCost, 0).toFixed(2)
      ),
    },
    drilldownRows,
    allClassifiedRows: currentPeriodRaw,
  };
}
