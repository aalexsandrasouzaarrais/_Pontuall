import {
  AbsenceJustification,
  ContractType,
  Employee,
  OvertimeDestination,
  OvertimePolicy,
  Shift,
  TimeBankMovement,
  TimeBankMovementType,
  TimeOffRequest,
} from '@/types';
import {
  calculateScheduledMinutes,
  classifyShiftAttendance,
} from '@/shared/utils/attendanceAnalytics';
import {
  addDaysLocal,
  formatDateBR,
  formatMinutesToHoursString,
  normalizeDateToISO,
  toLocalDateString,
} from '@/shared/utils/dateUtils';
import {
  buildOvertimeHomologationTag,
  CLT_DAILY_OVERTIME_CAP_MIN,
  DEFAULT_TIME_BANK_EXPIRY_MONTHS,
  exceedsCltDailyOvertimeCap,
  formatOvertimeDestinationLabel,
  formatOvertimeDestinationShort,
  parseOvertimeStatusFromNotes,
  resolveDefaultOvertimeDestination,
  resolveOvertimeRatePercent,
  stripOvertimeDecisionTags,
} from '@/shared/utils/overtimeUtils';
import { sanitizeCsvCell } from '@/shared/utils/security';
import { resolveTimeOffCategory } from '@/shared/utils/timeOffTypes';
import {
  buildEmployeeFilenameSlug,
  calculateInclusiveDays,
  findConflictingShiftsInPeriod,
} from '@/modules/requests/domain/timeOffDomain';

export {
  buildOvertimeHomologationTag,
  CLT_DAILY_OVERTIME_CAP_MIN,
  DEFAULT_TIME_BANK_EXPIRY_MONTHS,
  exceedsCltDailyOvertimeCap,
  formatOvertimeDestinationLabel,
  formatOvertimeDestinationShort,
  parseOvertimeStatusFromNotes,
  resolveDefaultOvertimeDestination,
  resolveOvertimeRatePercent,
  stripOvertimeDecisionTags,
};

export interface EmployeeTimeBankSummary {
  employeeId: string;
  employeeName: string;
  department: string;
  role: string;
  contractType: ContractType;
  avatar: string;
  registrationId: string;
  policy: OvertimePolicy;
  expiryMonths: number;
  creditMinutes: number;
  debitMinutes: number;
  settledPayrollMinutes: number;
  balanceMinutes: number;
  payrollHe50Minutes: number;
  payrollHe100Minutes: number;
  pendingOvertimeMinutes: number;
  overtimeCapExceededCount: number;
  expiringSoonMinutes: number;
  expiredMinutes: number;
  nextExpiryDate?: string;
  monthlyOvertime: Record<
    string,
    {
      payroll50Minutes: number;
      payroll100Minutes: number;
      pendingMinutes: number;
      nonBankShiftCount: number;
    }
  >;
  movements: TimeBankMovement[];
}

export interface TimeBankLedgerTotals {
  totalBalanceMinutes: number;
  totalCreditsMinutes: number;
  totalDebitsMinutes: number;
  totalSettledPayrollMinutes: number;
  totalPayroll50Minutes: number;
  totalPayroll100Minutes: number;
  totalPendingOvertimeMinutes: number;
  totalExpiringSoonMinutes: number;
  totalExpiredMinutes: number;
  employeesWithPositiveBalance: number;
  employeesWithNegativeBalance: number;
  overtimeCapExceededCount: number;
}

export interface EffectiveTimeBankLedgerResult {
  summaries: EmployeeTimeBankSummary[];
  allMovements: TimeBankMovement[];
  totals: TimeBankLedgerTotals;
}

/**
 * Soma meses corridos a uma data ISO (YYYY-MM-DD) em UTC sem drift de fuso horário,
 * ajustando para o último dia do mês destino quando necessário (ex.: 31/01 + 1m => 28/02).
 */
export function addMonthsToIsoDate(dateIso: string, months: number): string {
  const norm = normalizeDateToISO(dateIso);
  if (!norm) return '';
  const parts = norm.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const [y, m, d] = parts;
  const safeMonths = Math.trunc(Number(months) || 0);

  const zeroMonth = y * 12 + (m - 1) + safeMonths;
  const targetYear = Math.floor(zeroMonth / 12);
  const targetMonthIndex = ((zeroMonth % 12) + 12) % 12;
  const maxDayInTarget = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const targetDay = Math.min(d, maxDayInTarget);

  const mm = String(targetMonthIndex + 1).padStart(2, '0');
  const dd = String(targetDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

/**
 * Calcula quantos minutos devem ser debitados do Banco de Horas ao aprovar
 * uma Folga Compensatória (folga_compensatoria).
 */
export function calculateTimeOffDebitMinutes(
  request: Pick<TimeOffRequest, 'date' | 'endDate' | 'daysCount'>,
  employee?: Pick<Employee, 'standardHoursPerWeek'>,
  conflictingShifts?: Shift[]
): number {
  if (conflictingShifts && conflictingShifts.length > 0) {
    const seen = new Set<string>();
    let total = 0;
    for (const s of conflictingShifts) {
      if (s.id && seen.has(s.id)) continue;
      if (s.id) seen.add(s.id);
      const sched = calculateScheduledMinutes(s);
      total += sched > 0 ? sched : 480;
    }
    if (total > 0) return total;
  }

  const days = Math.max(
    1,
    Number(request.daysCount) || calculateInclusiveDays(request.date, request.endDate) || 1
  );
  const weeklyHours = Number(employee?.standardHoursPerWeek) || 40;
  const dailyMinutes = Math.max(60, Math.round((weeklyHours / 5) * 60));
  return days * dailyMinutes;
}

export function classifyTimeBankMovementLabel(type: TimeBankMovementType): string {
  switch (type) {
    case 'credito_he':
      return 'Crédito Hora Extra';
    case 'debito_atraso':
      return 'Débito de Atraso';
    case 'debito_saida_antecipada':
      return 'Débito Saída Antecipada';
    case 'compensacao_folga':
      return 'Folga Compensatória';
    case 'pagamento_folha':
      return 'Baixa / Pagamento em Folha';
    case 'ajuste_manual':
      return 'Ajuste Manual';
    case 'expiracao':
      return 'Expiração de Saldo';
    default:
      return type;
  }
}

export function formatSignedMinutes(minutes: number): string {
  if (minutes === 0) return '0h 00m';
  const sign = minutes > 0 ? '+' : '-';
  return `${sign}${formatMinutesToHoursString(Math.abs(minutes))}`;
}

export function formatMinutesToBrazilianDecimal(minutes: number): string {
  return (minutes / 60).toFixed(2).replace('.', ',');
}

/**
 * Consolida o ledger efetivo do Banco de Horas combinando:
 * - Lançamentos reais persistidos em TAB_Banco_Horas_Movimento
 * - Turnos homologados p/ Banco de Horas ou Folha (50%/100%), atrasos/saídas debitados e pendentes
 * - Folgas Compensatórias aprovadas (débito automático em horas)
 * Deduplica por (shiftId, type) e (requestId, type) e aplica cálculo FIFO para vencimento.
 */
export function buildEffectiveTimeBankLedger(params: {
  employees: Employee[];
  shifts: Shift[];
  requests?: TimeOffRequest[];
  justifications?: AbsenceJustification[];
  persistedMovements?: TimeBankMovement[];
  now?: Date;
}): EffectiveTimeBankLedgerResult {
  const {
    employees = [],
    shifts = [],
    requests = [],
    justifications = [],
    persistedMovements = [],
    now = new Date(),
  } = params;

  const todayIso = toLocalDateString(now);
  const in30DaysIso = toLocalDateString(addDaysLocal(now, 30));

  const empMap = new Map<string, Employee>();
  for (const emp of employees) {
    empMap.set(emp.id, emp);
  }

  const movementsByEmp = new Map<string, TimeBankMovement[]>();
  const persistedShiftKeys = new Set<string>();
  const persistedReqKeys = new Set<string>();

  for (const emp of employees) {
    movementsByEmp.set(emp.id, []);
  }

  for (const m of persistedMovements) {
    if (!empMap.has(m.employeeId)) continue;
    const list = movementsByEmp.get(m.employeeId)!;
    list.push({
      ...m,
      referenceDate: normalizeDateToISO(m.referenceDate) || todayIso,
      expiresAt: m.expiresAt ? normalizeDateToISO(m.expiresAt) : undefined,
      isSynthetic: false,
    });
    if (m.shiftId) persistedShiftKeys.add(`${m.shiftId}:${m.type}`);
    if (m.requestId) persistedReqKeys.add(`${m.requestId}:${m.type}`);
  }

  type MonthlyOvertimeBucket = {
    payroll50Minutes: number;
    payroll100Minutes: number;
    pendingMinutes: number;
    nonBankShiftCount: number;
  };
  const metricsMap = new Map<
    string,
    {
      payrollHe50Minutes: number;
      payrollHe100Minutes: number;
      pendingOvertimeMinutes: number;
      overtimeCapExceededCount: number;
      monthlyOvertime: Record<string, MonthlyOvertimeBucket>;
    }
  >();
  for (const emp of employees) {
    metricsMap.set(emp.id, {
      payrollHe50Minutes: 0,
      payrollHe100Minutes: 0,
      pendingOvertimeMinutes: 0,
      overtimeCapExceededCount: 0,
      monthlyOvertime: {},
    });
  }
  const ensureMonthBucket = (
    metrics: { monthlyOvertime: Record<string, MonthlyOvertimeBucket> },
    monthKey: string
  ): MonthlyOvertimeBucket => {
    if (!metrics.monthlyOvertime[monthKey]) {
      metrics.monthlyOvertime[monthKey] = {
        payroll50Minutes: 0,
        payroll100Minutes: 0,
        pendingMinutes: 0,
        nonBankShiftCount: 0,
      };
    }
    return metrics.monthlyOvertime[monthKey];
  };

  for (const shift of shifts) {
    const emp = empMap.get(shift.employeeId);
    if (!emp) continue;

    const metrics = metricsMap.get(emp.id)!;
    const empMovements = movementsByEmp.get(emp.id)!;
    const classified = classifyShiftAttendance({
      shift,
      employee: emp,
      justifications,
      now,
    });
    const parsed = parseOvertimeStatusFromNotes(shift.notes);
    const expiryMonths = Math.max(
      1,
      Math.min(12, Number(emp.timeBankExpiryMonths) || DEFAULT_TIME_BANK_EXPIRY_MONTHS)
    );
    const refDate = classified.dateIso || normalizeDateToISO(shift.date) || todayIso;
    const monthKey = refDate.slice(0, 7);

    if (classified.exceedsDailyCltCap) {
      metrics.overtimeCapExceededCount++;
    }

    if (classified.overtimeStatus === 'pending') {
      metrics.pendingOvertimeMinutes += classified.overtimeMinutes;
      const bucket = ensureMonthBucket(metrics, monthKey);
      bucket.pendingMinutes += classified.overtimeMinutes;
      bucket.nonBankShiftCount++;
    } else if (classified.overtimeStatus === 'homologated') {
      if (classified.overtimeDestination === 'pagamento_50') {
        metrics.payrollHe50Minutes += classified.overtimeMinutes;
        const bucket = ensureMonthBucket(metrics, monthKey);
        bucket.payroll50Minutes += classified.overtimeMinutes;
        bucket.nonBankShiftCount++;
      } else if (classified.overtimeDestination === 'pagamento_100') {
        metrics.payrollHe100Minutes += classified.overtimeMinutes;
        const bucket = ensureMonthBucket(metrics, monthKey);
        bucket.payroll100Minutes += classified.overtimeMinutes;
        bucket.nonBankShiftCount++;
      } else if (
        classified.overtimeMinutes > 0 &&
        !persistedShiftKeys.has(`${shift.id}:credito_he`)
      ) {
        empMovements.push({
          id: `syn-shift-he-${shift.id}`,
          companyId: emp.companyId,
          employeeId: emp.id,
          shiftId: shift.id,
          referenceDate: refDate,
          type: 'credito_he',
          minutes: classified.overtimeMinutes,
          destination: 'banco_horas',
          multiplier: 1,
          expiresAt: addMonthsToIsoDate(refDate, expiryMonths),
          reason: `Hora extra homologada para Banco de Horas (${shift.startTime}–${shift.endTime})`,
          isSynthetic: true,
        });
      }
    }

    if (
      parsed.isDelayDebited &&
      classified.lateMinutes > 0 &&
      !persistedShiftKeys.has(`${shift.id}:debito_atraso`)
    ) {
      empMovements.push({
        id: `syn-shift-late-${shift.id}`,
        companyId: emp.companyId,
        employeeId: emp.id,
        shiftId: shift.id,
        referenceDate: refDate,
        type: 'debito_atraso',
        minutes: -classified.lateMinutes,
        multiplier: 1,
        reason: `Débito de atraso confirmado na entrada (${classified.lateMinutes} min)`,
        isSynthetic: true,
      });
    }

    if (
      parsed.isEarlyLeaveDebited &&
      classified.earlyLeaveMinutes > 0 &&
      !persistedShiftKeys.has(`${shift.id}:debito_saida_antecipada`)
    ) {
      empMovements.push({
        id: `syn-shift-early-${shift.id}`,
        companyId: emp.companyId,
        employeeId: emp.id,
        shiftId: shift.id,
        referenceDate: refDate,
        type: 'debito_saida_antecipada',
        minutes: -classified.earlyLeaveMinutes,
        multiplier: 1,
        reason: `Débito de saída antecipada (${classified.earlyLeaveMinutes} min)`,
        isSynthetic: true,
      });
    }
  }

  for (const req of requests) {
    if (req.type !== 'time_off' || req.status !== 'approved') continue;
    if (resolveTimeOffCategory(req.timeOffType) !== 'folga_compensatoria') continue;
    const emp = empMap.get(req.employeeId);
    if (!emp) continue;
    if (persistedReqKeys.has(`${req.id}:compensacao_folga`)) continue;

    const conflicting = findConflictingShiftsInPeriod(req.employeeId, req.date, req.endDate, shifts);
    const debitMinutes = calculateTimeOffDebitMinutes(req, emp, conflicting);
    if (debitMinutes <= 0) continue;

    const refDate = normalizeDateToISO(req.date) || todayIso;
    movementsByEmp.get(emp.id)!.push({
      id: `syn-req-folga-${req.id}`,
      companyId: emp.companyId,
      employeeId: emp.id,
      requestId: req.id,
      referenceDate: refDate,
      type: 'compensacao_folga',
      minutes: -debitMinutes,
      multiplier: 1,
      reason: `Compensação por Folga Compensatória (${formatDateBR(refDate)}${req.endDate && normalizeDateToISO(req.endDate) !== refDate ? ` a ${formatDateBR(req.endDate)}` : ''})`,
      isSynthetic: true,
    });
  }

  const summaries: EmployeeTimeBankSummary[] = [];
  const allMovements: TimeBankMovement[] = [];

  for (const emp of employees) {
    const movs = (movementsByEmp.get(emp.id) || []).slice().sort((a, b) => {
      if (a.referenceDate !== b.referenceDate) {
        return b.referenceDate.localeCompare(a.referenceDate);
      }
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

    let creditMinutes = 0;
    let debitMinutes = 0;
    let settledPayrollMinutes = 0;
    let balanceMinutes = 0;

    for (const m of movs) {
      balanceMinutes += m.minutes;
      if (m.minutes > 0) {
        creditMinutes += m.minutes;
      } else if (m.minutes < 0) {
        if (m.type === 'pagamento_folha') {
          settledPayrollMinutes += Math.abs(m.minutes);
        } else {
          debitMinutes += Math.abs(m.minutes);
        }
      }
    }

    // Cálculo FIFO de vencimento: débitos consomem primeiro os créditos mais antigos
    let expiringSoonMinutes = 0;
    let expiredMinutes = 0;
    let nextExpiryDate: string | undefined;

    if (balanceMinutes > 0) {
      let debitsToConsume = debitMinutes + settledPayrollMinutes;
      const chronologicalCredits = movs
        .filter((m) => m.minutes > 0)
        .slice()
        .sort((a, b) => a.referenceDate.localeCompare(b.referenceDate));

      for (const c of chronologicalCredits) {
        let remaining = c.minutes;
        if (debitsToConsume > 0) {
          const used = Math.min(remaining, debitsToConsume);
          remaining -= used;
          debitsToConsume -= used;
        }
        if (remaining > 0 && c.expiresAt) {
          if (c.expiresAt < todayIso) {
            expiredMinutes += remaining;
          } else {
            if (!nextExpiryDate || c.expiresAt < nextExpiryDate) {
              nextExpiryDate = c.expiresAt;
            }
            if (c.expiresAt <= in30DaysIso) {
              expiringSoonMinutes += remaining;
            }
          }
        }
      }
    }

    const mInfo = metricsMap.get(emp.id)!;
    const expiryMonths = Math.max(
      1,
      Math.min(12, Number(emp.timeBankExpiryMonths) || DEFAULT_TIME_BANK_EXPIRY_MONTHS)
    );

    summaries.push({
      employeeId: emp.id,
      employeeName: emp.name,
      department: emp.department || 'Geral',
      role: emp.role || 'Colaborador',
      contractType: emp.contractType || 'CLT',
      avatar: emp.avatar || '',
      registrationId: emp.registrationId || '—',
      policy: emp.overtimePolicy || 'hibrido',
      expiryMonths,
      creditMinutes,
      debitMinutes,
      settledPayrollMinutes,
      balanceMinutes,
      payrollHe50Minutes: mInfo.payrollHe50Minutes,
      payrollHe100Minutes: mInfo.payrollHe100Minutes,
      pendingOvertimeMinutes: mInfo.pendingOvertimeMinutes,
      overtimeCapExceededCount: mInfo.overtimeCapExceededCount,
      expiringSoonMinutes,
      expiredMinutes,
      nextExpiryDate,
      monthlyOvertime: mInfo.monthlyOvertime,
      movements: movs,
    });

    allMovements.push(...movs);
  }

  allMovements.sort((a, b) => {
    if (a.referenceDate !== b.referenceDate) {
      return b.referenceDate.localeCompare(a.referenceDate);
    }
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });

  summaries.sort(
    (a, b) =>
      Math.abs(b.balanceMinutes) - Math.abs(a.balanceMinutes) ||
      a.employeeName.localeCompare(b.employeeName, 'pt-BR')
  );

  const totals: TimeBankLedgerTotals = summaries.reduce<TimeBankLedgerTotals>(
    (acc, s) => {
      acc.totalBalanceMinutes += s.balanceMinutes;
      acc.totalCreditsMinutes += s.creditMinutes;
      acc.totalDebitsMinutes += s.debitMinutes;
      acc.totalSettledPayrollMinutes += s.settledPayrollMinutes;
      acc.totalPayroll50Minutes += s.payrollHe50Minutes;
      acc.totalPayroll100Minutes += s.payrollHe100Minutes;
      acc.totalPendingOvertimeMinutes += s.pendingOvertimeMinutes;
      acc.totalExpiringSoonMinutes += s.expiringSoonMinutes;
      acc.totalExpiredMinutes += s.expiredMinutes;
      acc.overtimeCapExceededCount += s.overtimeCapExceededCount;
      if (s.balanceMinutes > 0) acc.employeesWithPositiveBalance++;
      else if (s.balanceMinutes < 0) acc.employeesWithNegativeBalance++;
      return acc;
    },
    {
      totalBalanceMinutes: 0,
      totalCreditsMinutes: 0,
      totalDebitsMinutes: 0,
      totalSettledPayrollMinutes: 0,
      totalPayroll50Minutes: 0,
      totalPayroll100Minutes: 0,
      totalPendingOvertimeMinutes: 0,
      totalExpiringSoonMinutes: 0,
      totalExpiredMinutes: 0,
      employeesWithPositiveBalance: 0,
      employeesWithNegativeBalance: 0,
      overtimeCapExceededCount: 0,
    }
  );

  return { summaries, allMovements, totals };
}

export function buildTimeBankCsv(params: {
  summaries: EmployeeTimeBankSummary[];
  movements: TimeBankMovement[];
  employees: Employee[];
  mode: 'summary' | 'statement';
  monthFilter?: string;
  departmentFilter?: string;
  contractTypeFilter?: 'all' | ContractType;
  employeeId?: string;
  groupEmployeeIds?: Set<string> | null;
  groupSlug?: string;
  resolveGroupLabel?: (employeeId: string) => string;
}): {
  csvContent: string;
  filename: string;
  rowCount: number;
} {
  const {
    summaries,
    movements,
    employees,
    mode,
    monthFilter = 'all',
    departmentFilter = 'all',
    contractTypeFilter = 'all',
    employeeId = 'all',
    groupEmployeeIds = null,
    groupSlug = '',
    resolveGroupLabel,
  } = params;

  const empMap = new Map(employees.map((e) => [e.id, e]));
  const selectedEmp = employeeId !== 'all' ? empMap.get(employeeId) : undefined;
  const empSlug = buildEmployeeFilenameSlug(selectedEmp?.name);
  const deptSlug =
    departmentFilter && departmentFilter !== 'all'
      ? `-${buildEmployeeFilenameSlug(departmentFilter)}`
      : '';
  const grpSlug = groupSlug ? `-${groupSlug}` : '';
  const contractSlug =
    contractTypeFilter && contractTypeFilter !== 'all'
      ? `-${contractTypeFilter.toLowerCase()}`
      : '';
  const monthSuffix = monthFilter && monthFilter !== 'all' ? monthFilter : 'geral';

  if (mode === 'summary') {
    const headers = [
      'Colaborador',
      'Matrícula',
      'Departamento',
      ...(resolveGroupLabel ? ['Grupo / Equipe'] : []),
      'Regime',
      'Política HE',
      'Créditos Banco (HH:MM)',
      'Créditos Banco Decimal',
      'Débitos / Folgas Comp. (HH:MM)',
      'Baixas p/ Folha (HH:MM)',
      'Saldo Atual Banco (HH:MM)',
      'Saldo Atual Banco Decimal',
      'HE Folha 50% (HH:MM)',
      'HE Folha 100% (HH:MM)',
      'HE Pendente (HH:MM)',
      'A Vencer em 30d (HH:MM)',
      'Saldo Vencido (HH:MM)',
      'Próximo Vencimento',
    ];

    const filteredSummaries = summaries.filter((s) => {
      if (groupEmployeeIds && !groupEmployeeIds.has(s.employeeId)) return false;
      if (departmentFilter !== 'all' && s.department !== departmentFilter) return false;
      if (contractTypeFilter !== 'all' && s.contractType !== contractTypeFilter) return false;
      if (employeeId !== 'all' && s.employeeId !== employeeId) return false;
      return true;
    });

    const rows = filteredSummaries.map((s) => {
      // Se mês específico selecionado, recalcula créditos/débitos do mês mantendo referência do saldo
      const scopedMovs =
        monthFilter && monthFilter !== 'all'
          ? s.movements.filter((m) => m.referenceDate.startsWith(monthFilter))
          : s.movements;
      const credits =
        monthFilter && monthFilter !== 'all'
          ? scopedMovs.filter((m) => m.minutes > 0).reduce((a, b) => a + b.minutes, 0)
          : s.creditMinutes;
      const debits =
        monthFilter && monthFilter !== 'all'
          ? scopedMovs
              .filter((m) => m.minutes < 0 && m.type !== 'pagamento_folha')
              .reduce((a, b) => a + Math.abs(b.minutes), 0)
          : s.debitMinutes;
      const settled =
        monthFilter && monthFilter !== 'all'
          ? scopedMovs
              .filter((m) => m.minutes < 0 && m.type === 'pagamento_folha')
              .reduce((a, b) => a + Math.abs(b.minutes), 0)
          : s.settledPayrollMinutes;
      const balance =
        monthFilter && monthFilter !== 'all'
          ? scopedMovs.reduce((a, b) => a + b.minutes, 0)
          : s.balanceMinutes;
      const monthBucket =
        monthFilter && monthFilter !== 'all' ? s.monthlyOvertime?.[monthFilter] : undefined;
      const payroll50 =
        monthFilter && monthFilter !== 'all'
          ? (monthBucket?.payroll50Minutes ?? 0)
          : s.payrollHe50Minutes;
      const payroll100 =
        monthFilter && monthFilter !== 'all'
          ? (monthBucket?.payroll100Minutes ?? 0)
          : s.payrollHe100Minutes;
      const pendingHe =
        monthFilter && monthFilter !== 'all'
          ? (monthBucket?.pendingMinutes ?? 0)
          : s.pendingOvertimeMinutes;

      return [
        sanitizeCsvCell(s.employeeName),
        sanitizeCsvCell(s.registrationId || '—'),
        sanitizeCsvCell(s.department),
        ...(resolveGroupLabel ? [sanitizeCsvCell(resolveGroupLabel(s.employeeId))] : []),
        sanitizeCsvCell(s.contractType),
        sanitizeCsvCell(
          s.policy === 'banco_horas'
            ? 'Banco de Horas'
            : s.policy === 'pagamento'
              ? 'Folha (50%/100%)'
              : 'Híbrido'
        ),
        sanitizeCsvCell(formatMinutesToHoursString(credits)),
        sanitizeCsvCell(formatMinutesToBrazilianDecimal(credits)),
        sanitizeCsvCell(formatMinutesToHoursString(debits)),
        sanitizeCsvCell(formatMinutesToHoursString(settled)),
        sanitizeCsvCell(formatSignedMinutes(balance)),
        sanitizeCsvCell(formatMinutesToBrazilianDecimal(balance)),
        sanitizeCsvCell(formatMinutesToHoursString(payroll50)),
        sanitizeCsvCell(formatMinutesToHoursString(payroll100)),
        sanitizeCsvCell(formatMinutesToHoursString(pendingHe)),
        sanitizeCsvCell(formatMinutesToHoursString(s.expiringSoonMinutes)),
        sanitizeCsvCell(formatMinutesToHoursString(s.expiredMinutes)),
        sanitizeCsvCell(s.nextExpiryDate ? formatDateBR(s.nextExpiryDate) : '—'),
      ].join(';');
    });

    return {
      csvContent: '\uFEFF' + [headers.join(';'), ...rows].join('\r\n'),
      filename: `banco-horas-consolidado-${monthSuffix}${grpSlug}${deptSlug}${contractSlug}${empSlug ? `-${empSlug}` : ''}.csv`,
      rowCount: rows.length,
    };
  }

  // mode === 'statement'
  const headers = [
    'Data Referência',
    'Colaborador',
    'Matrícula',
    'Departamento',
    ...(resolveGroupLabel ? ['Grupo / Equipe'] : []),
    'Regime',
    'Tipo de Lançamento',
    'Destino / Regra',
    'Minutos',
    'Horas (HH:MM)',
    'Horas Decimal',
    'Vencimento',
    'Origem',
    'Motivo / Observação',
  ];

  const filteredMovements = movements.filter((m) => {
    const emp = empMap.get(m.employeeId);
    const dept = emp?.department || 'Geral';
    const contract = emp?.contractType || 'CLT';
    if (groupEmployeeIds && !groupEmployeeIds.has(m.employeeId)) return false;
    if (departmentFilter !== 'all' && dept !== departmentFilter) return false;
    if (contractTypeFilter !== 'all' && contract !== contractTypeFilter) return false;
    if (employeeId !== 'all' && m.employeeId !== employeeId) return false;
    if (monthFilter && monthFilter !== 'all' && !m.referenceDate.startsWith(monthFilter)) {
      return false;
    }
    return true;
  });

  const rows = filteredMovements.map((m) => {
    const emp = empMap.get(m.employeeId);
    return [
      sanitizeCsvCell(formatDateBR(m.referenceDate)),
      sanitizeCsvCell(emp?.name || 'Colaborador'),
      sanitizeCsvCell(emp?.registrationId || '—'),
      sanitizeCsvCell(emp?.department || 'Geral'),
      ...(resolveGroupLabel ? [sanitizeCsvCell(resolveGroupLabel(m.employeeId))] : []),
      sanitizeCsvCell(emp?.contractType || 'CLT'),
      sanitizeCsvCell(classifyTimeBankMovementLabel(m.type)),
      sanitizeCsvCell(m.destination ? formatOvertimeDestinationLabel(m.destination) : 'Banco de Horas'),
      m.minutes,
      sanitizeCsvCell(formatSignedMinutes(m.minutes)),
      sanitizeCsvCell(formatMinutesToBrazilianDecimal(m.minutes)),
      sanitizeCsvCell(m.expiresAt ? formatDateBR(m.expiresAt) : '—'),
      sanitizeCsvCell(m.isSynthetic ? 'Apurado do Ponto/Folga' : 'Lançamento Registrado'),
      sanitizeCsvCell(m.reason || '—'),
    ].join(';');
  });

  return {
    csvContent: '\uFEFF' + [headers.join(';'), ...rows].join('\r\n'),
    filename: `banco-horas-extrato-${monthSuffix}${grpSlug}${deptSlug}${contractSlug}${empSlug ? `-${empSlug}` : ''}.csv`,
    rowCount: rows.length,
  };
}
