import { Employee, Shift, TimeOffCategory, TimeOffRequest } from '@/types';
import { sanitizeCsvCell } from '@/shared/utils/security';
import {
  getTimeOffTypeMeta,
  isDateWithinTimeOffPeriod,
  normalizeIsoDatePart,
  resolveTimeOffCategory,
} from '@/shared/utils/timeOffTypes';

const MS_PER_DAY = 86_400_000;

function parseIsoToUtcMs(raw?: string | null): number | null {
  const iso = normalizeIsoDatePart(raw);
  if (!iso) return null;
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) return null;
  const [y, m, d] = parts;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const utc = Date.UTC(y, m - 1, d);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return utc;
}

function formatUtcMsToIso(utcMs: number): string {
  const d = new Date(utcMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatIsoToBR(raw?: string | null): string {
  const iso = normalizeIsoDatePart(raw);
  if (!iso) return String(raw || '').trim();
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Calcula a quantidade de dias corridos inclusivos entre data inicial e data final (YYYY-MM-DD).
 * Retorna 0 caso alguma data seja inválida ou endDate < startDate.
 */
export function calculateInclusiveDays(startDate?: string | null, endDate?: string | null): number {
  const startMs = parseIsoToUtcMs(startDate);
  if (startMs === null) return 0;

  const endIso = normalizeIsoDatePart(endDate) || normalizeIsoDatePart(startDate);
  const endMs = parseIsoToUtcMs(endIso);
  if (endMs === null || endMs < startMs) return 0;

  return Math.round((endMs - startMs) / MS_PER_DAY) + 1;
}

export function isValidTimeOffRange(startDate?: string | null, endDate?: string | null): boolean {
  return calculateInclusiveDays(startDate, endDate) >= 1;
}

/**
 * Soma duração inclusiva em dias a partir da data inicial (1 dia => mesma data; 15 dias => +14 dias).
 */
export function addDaysToIsoDate(startDate?: string | null, inclusiveDurationDays: number = 1): string {
  const startMs = parseIsoToUtcMs(startDate);
  if (startMs === null) return '';
  const safeDays = Math.max(1, Math.floor(Number(inclusiveDurationDays) || 1));
  return formatUtcMsToIso(startMs + (safeDays - 1) * MS_PER_DAY);
}

export function formatTimeOffPeriodBR(startDate?: string | null, endDate?: string | null): string {
  const startIso = normalizeIsoDatePart(startDate);
  const endIso = normalizeIsoDatePart(endDate) || startIso;
  const days = calculateInclusiveDays(startIso, endIso);

  if (!startIso || days <= 0) {
    return formatIsoToBR(startDate) || '—';
  }

  if (days === 1 || startIso === endIso) {
    return `${formatIsoToBR(startIso)} (1 dia)`;
  }

  return `${formatIsoToBR(startIso)} a ${formatIsoToBR(endIso)} (${days} dias)`;
}

/**
 * Conta quantos dias do período [startDate, endDate] caem dentro do mês YYYY-MM.
 */
export function countDaysInMonth(
  startDate?: string | null,
  endDate?: string | null,
  yearMonth?: string | null
): number {
  if (!yearMonth || yearMonth === 'all') {
    return calculateInclusiveDays(startDate, endDate);
  }
  const ymMatch = String(yearMonth).trim().match(/^(\d{4})-(\d{2})$/);
  if (!ymMatch) return 0;

  const year = Number(ymMatch[1]);
  const month = Number(ymMatch[2]);
  if (month < 1 || month > 12) return 0;

  const startMs = parseIsoToUtcMs(startDate);
  if (startMs === null) return 0;
  const endMs = parseIsoToUtcMs(normalizeIsoDatePart(endDate) || startDate);
  if (endMs === null || endMs < startMs) return 0;

  const monthStartMs = Date.UTC(year, month - 1, 1);
  const monthEndMs = Date.UTC(year, month, 0);

  const overlapStart = Math.max(startMs, monthStartMs);
  const overlapEnd = Math.min(endMs, monthEndMs);
  if (overlapEnd < overlapStart) return 0;

  return Math.round((overlapEnd - overlapStart) / MS_PER_DAY) + 1;
}

export function doesPeriodOverlapMonth(
  startDate?: string | null,
  endDate?: string | null,
  yearMonth?: string | null
): boolean {
  if (!yearMonth || yearMonth === 'all') return true;
  return countDaysInMonth(startDate, endDate, yearMonth) > 0;
}

/**
 * Lista todos os meses (YYYY-MM) abrangidos pelo intervalo [startDate, endDate].
 */
export function listCoveredYearMonths(startDate?: string | null, endDate?: string | null): string[] {
  const startIso = normalizeIsoDatePart(startDate);
  const startMs = parseIsoToUtcMs(startIso);
  if (startMs === null) return [];

  const endIso = normalizeIsoDatePart(endDate) || startIso;
  const endMs = parseIsoToUtcMs(endIso);
  if (endMs === null || endMs < startMs) {
    return [startIso.slice(0, 7)];
  }

  const startD = new Date(startMs);
  const endD = new Date(endMs);
  let y = startD.getUTCFullYear();
  let m = startD.getUTCMonth() + 1;
  const endY = endD.getUTCFullYear();
  const endM = endD.getUTCMonth() + 1;

  const months: string[] = [];
  for (let i = 0; i < 36; i++) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    if (y > endY || (y === endY && m >= endM)) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

export function findConflictingShiftsInPeriod(
  employeeId: string,
  startDate: string,
  endDate: string | undefined | null,
  shifts: Shift[]
): Shift[] {
  if (!employeeId || !isValidTimeOffRange(startDate, endDate)) return [];
  return (shifts || [])
    .filter((s) => s.employeeId === employeeId && isDateWithinTimeOffPeriod(s.date, startDate, endDate))
    .sort((a, b) => {
      const da = normalizeIsoDatePart(a.date);
      const db = normalizeIsoDatePart(b.date);
      if (da !== db) return da.localeCompare(db);
      return String(a.startTime || '').localeCompare(String(b.startTime || ''));
    });
}

export function findOverlappingTimeOff(
  candidate: { id?: string; employeeId: string; startDate: string; endDate?: string | null },
  requests: TimeOffRequest[]
): TimeOffRequest | null {
  const cStart = normalizeIsoDatePart(candidate.startDate);
  const cEnd = normalizeIsoDatePart(candidate.endDate) || cStart;
  if (!candidate.employeeId || !isValidTimeOffRange(cStart, cEnd)) return null;

  for (const r of requests || []) {
    if (r.type !== 'time_off' || r.status === 'rejected') continue;
    if (r.employeeId !== candidate.employeeId) continue;
    if (candidate.id && r.id === candidate.id) continue;

    const rStart = normalizeIsoDatePart(r.date);
    const rEnd = normalizeIsoDatePart(r.endDate) || rStart;
    if (!isValidTimeOffRange(rStart, rEnd)) continue;

    if (rStart <= cEnd && rEnd >= cStart) {
      return r;
    }
  }
  return null;
}

export interface DepartmentTimeOffConflict {
  employeeId: string;
  employeeName: string;
  department: string;
  request: TimeOffRequest;
  category: TimeOffCategory;
  categoryLabel: string;
  overlapStart: string;
  overlapEnd: string;
  overlapDays: number;
}

export interface ApprovedTimeOffCalendarItem {
  id: string;
  employeeId: string;
  employeeName: string;
  category: TimeOffCategory;
  categoryLabel: string;
  date: string;
  endDate: string;
  reason: string;
  request: TimeOffRequest;
}

function normalizeDepartmentKey(department?: string | null): string {
  return String(department || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Identifica outros colaboradores do mesmo setor que já possuem folga/férias aprovada
 * sobrepondo ao menos 1 dia do período solicitado. Não bloqueia aprovação — usado para aviso.
 */
export function findDepartmentTimeOffConflicts(
  candidate: {
    id?: string;
    employeeId: string;
    startDate: string;
    endDate?: string | null;
    department?: string | null;
  },
  requests: TimeOffRequest[],
  employees: Employee[]
): DepartmentTimeOffConflict[] {
  const cStart = normalizeIsoDatePart(candidate.startDate);
  const cEnd = normalizeIsoDatePart(candidate.endDate) || cStart;
  if (!candidate.employeeId || !isValidTimeOffRange(cStart, cEnd)) return [];

  const empById = new Map<string, Employee>();
  for (const emp of employees || []) {
    empById.set(emp.id, emp);
  }

  const candidateEmp = empById.get(candidate.employeeId);
  const candidateDeptRaw = candidate.department || candidateEmp?.department || '';
  const candidateDeptKey = normalizeDepartmentKey(candidateDeptRaw);
  if (!candidateDeptKey) return [];

  const conflicts: DepartmentTimeOffConflict[] = [];

  for (const r of requests || []) {
    if (r.type !== 'time_off' || r.status !== 'approved') continue;
    if (!r.employeeId || r.employeeId === candidate.employeeId) continue;
    if (candidate.id && r.id === candidate.id) continue;

    const otherEmp = empById.get(r.employeeId);
    const otherDeptRaw = otherEmp?.department || '';
    if (normalizeDepartmentKey(otherDeptRaw) !== candidateDeptKey) continue;

    const legacyMeta = parseLegacyTimeOffMetaFromReason(r.reason);
    const rStart = normalizeIsoDatePart(r.date);
    const rEnd = normalizeIsoDatePart(r.endDate || legacyMeta.endDate) || rStart;
    if (!isValidTimeOffRange(rStart, rEnd)) continue;

    if (rStart <= cEnd && rEnd >= cStart) {
      const overlapStart = rStart > cStart ? rStart : cStart;
      const overlapEnd = rEnd < cEnd ? rEnd : cEnd;
      const category = resolveTimeOffCategory(r.timeOffType || legacyMeta.timeOffType);
      const meta = getTimeOffTypeMeta(category);
      conflicts.push({
        employeeId: r.employeeId,
        employeeName: otherEmp?.name || r.employeeName || 'Colaborador',
        department: otherDeptRaw || candidateDeptRaw,
        request: r,
        category,
        categoryLabel: meta.label,
        overlapStart,
        overlapEnd,
        overlapDays: calculateInclusiveDays(overlapStart, overlapEnd),
      });
    }
  }

  return conflicts.sort((a, b) => {
    if (a.overlapStart !== b.overlapStart) return a.overlapStart.localeCompare(b.overlapStart);
    return a.employeeName.localeCompare(b.employeeName, 'pt-BR');
  });
}

/**
 * Retorna as folgas/férias/licenças aprovadas que cobrem a data informada (YYYY-MM-DD).
 */
export function getApprovedTimeOffsForDate(
  dateIso: string,
  requests: TimeOffRequest[],
  options?: {
    employeeId?: string | null;
    allowedEmployeeIds?: Set<string> | null;
    employeesById?: Map<string, Employee>;
  }
): ApprovedTimeOffCalendarItem[] {
  const target = normalizeIsoDatePart(dateIso);
  if (!target) return [];

  const items: ApprovedTimeOffCalendarItem[] = [];

  for (const r of requests || []) {
    if (r.type !== 'time_off' || r.status !== 'approved') continue;
    if (options?.employeeId && r.employeeId !== options.employeeId) continue;
    if (options?.allowedEmployeeIds && !options.allowedEmployeeIds.has(r.employeeId)) continue;

    const legacyMeta = parseLegacyTimeOffMetaFromReason(r.reason);
    const start = normalizeIsoDatePart(r.date);
    const end = normalizeIsoDatePart(r.endDate || legacyMeta.endDate) || start;
    if (!isValidTimeOffRange(start, end)) continue;
    if (!isDateWithinTimeOffPeriod(target, start, end)) continue;

    const category = resolveTimeOffCategory(r.timeOffType || legacyMeta.timeOffType);
    const meta = getTimeOffTypeMeta(category);
    const emp = options?.employeesById?.get(r.employeeId);

    items.push({
      id: r.id,
      employeeId: r.employeeId,
      employeeName: emp?.name || r.employeeName || 'Colaborador',
      category,
      categoryLabel: meta.label,
      date: start,
      endDate: end,
      reason: legacyMeta.cleanReason || r.reason || '',
      request: r,
    });
  }

  return items.sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'pt-BR'));
}

export function parseLegacyTimeOffMetaFromReason(reason?: string | null): {
  cleanReason: string;
  timeOffType?: TimeOffCategory;
  endDate?: string;
} {
  let text = String(reason || '');
  let timeOffType: TimeOffCategory | undefined;
  let endDate: string | undefined;

  const typeMatch = text.match(/\[TIPO_FOLGA:([a-z0-9_]+)\]/i);
  if (typeMatch) {
    timeOffType = resolveTimeOffCategory(typeMatch[1]);
    text = text.replace(/\[TIPO_FOLGA:[a-z0-9_]+\]\s*/gi, '');
  }

  const endMatch = text.match(/\[FIM:(\d{4}-\d{2}-\d{2})\]/i);
  if (endMatch) {
    endDate = endMatch[1];
    text = text.replace(/\[FIM:\d{4}-\d{2}-\d{2}\]\s*/gi, '');
  }

  return {
    cleanReason: text.trim(),
    timeOffType,
    endDate,
  };
}

export function encodeLegacyTimeOffMeta(
  reason: string,
  timeOffType: TimeOffCategory,
  endDate?: string | null
): string {
  const parsed = parseLegacyTimeOffMetaFromReason(reason);
  const tags: string[] = [`[TIPO_FOLGA:${resolveTimeOffCategory(timeOffType)}]`];
  const normEnd = normalizeIsoDatePart(endDate);
  if (normEnd) {
    tags.push(`[FIM:${normEnd}]`);
  }
  return `${tags.join(' ')} ${parsed.cleanReason}`.trim();
}

export interface TimeOffExportFilters {
  month: string;
  department: string;
  contractType: 'all' | 'CLT' | 'PJ' | 'TEMPORARIO';
  timeOffType: 'all' | TimeOffCategory;
  status: 'all' | 'approved' | 'pending' | 'rejected';
  employeeId?: string;
  allowedEmployeeIds?: Set<string> | null;
}

export function buildEmployeeFilenameSlug(name?: string | null): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function filterTimeOffRequestsForExport(
  requests: TimeOffRequest[],
  employees: Employee[],
  filters: TimeOffExportFilters
): TimeOffRequest[] {
  const empMap = new Map<string, Employee>();
  for (const emp of employees || []) {
    empMap.set(emp.id, emp);
  }

  return (requests || [])
    .filter((r) => r.type === 'time_off')
    .filter((r) => {
      const emp = empMap.get(r.employeeId);
      const empDept = emp?.department || 'Geral';
      const empContract = emp?.contractType || 'CLT';
      const category = resolveTimeOffCategory(r.timeOffType);

      if (filters.allowedEmployeeIds && !filters.allowedEmployeeIds.has(r.employeeId)) {
        return false;
      }
      if (filters.employeeId && filters.employeeId !== 'all' && r.employeeId !== filters.employeeId) {
        return false;
      }
      if (filters.month && filters.month !== 'all' && !doesPeriodOverlapMonth(r.date, r.endDate, filters.month)) {
        return false;
      }
      if (filters.department && filters.department !== 'all' && empDept !== filters.department) {
        return false;
      }
      if (filters.contractType && filters.contractType !== 'all' && empContract !== filters.contractType) {
        return false;
      }
      if (filters.timeOffType && filters.timeOffType !== 'all' && category !== filters.timeOffType) {
        return false;
      }
      if (filters.status && filters.status !== 'all' && r.status !== filters.status) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const da = normalizeIsoDatePart(a.date);
      const db = normalizeIsoDatePart(b.date);
      if (da !== db) return db.localeCompare(da);
      const empA = empMap.get(a.employeeId)?.name || a.employeeName || '';
      const empB = empMap.get(b.employeeId)?.name || b.employeeName || '';
      return empA.localeCompare(empB);
    });
}

export function buildTimeOffCsv(
  requests: TimeOffRequest[],
  employees: Employee[],
  competenceMonth: string = 'all',
  resolveGroupLabel?: (employeeId: string) => string
): string {
  const empMap = new Map<string, Employee>();
  for (const emp of employees || []) {
    empMap.set(emp.id, emp);
  }

  const headers = [
    'Colaborador',
    'Matrícula',
    'Departamento',
    ...(resolveGroupLabel ? ['Grupo / Equipe'] : []),
    'Cargo',
    'Regime',
    'Tipo de Folga / Afastamento',
    'Grupo',
    'Data Início',
    'Data Fim',
    'Total de Dias',
    'Dias na Competência',
    'Status',
    'Comprovante Anexado',
    'Data da Solicitação',
    'Motivo / Justificativa',
    'Parecer da Gestão',
  ];

  const rows = (requests || []).map((r) => {
    const emp = empMap.get(r.employeeId);
    const startIso = normalizeIsoDatePart(r.date);
    const endIso = normalizeIsoDatePart(r.endDate) || startIso;
    const totalDays = r.daysCount && r.daysCount >= 1 ? r.daysCount : Math.max(1, calculateInclusiveDays(startIso, endIso));
    const monthDays =
      competenceMonth && competenceMonth !== 'all'
        ? countDaysInMonth(startIso, endIso, competenceMonth)
        : totalDays;
    const meta = getTimeOffTypeMeta(r.timeOffType);
    const statusLabel = r.status === 'approved' ? 'Aprovado' : r.status === 'rejected' ? 'Recusado' : 'Pendente';
    const hasDoc = Boolean(r.documentUrl && r.documentUrl.trim() && r.documentUrl !== 'null' && r.documentUrl !== 'undefined');
    const docLabel = hasDoc ? r.documentName || 'Comprovante anexado' : 'Sem anexo';

    return [
      sanitizeCsvCell(emp?.name || r.employeeName || 'Colaborador'),
      sanitizeCsvCell(emp?.registrationId || '—'),
      sanitizeCsvCell(emp?.department || 'Geral'),
      ...(resolveGroupLabel ? [sanitizeCsvCell(resolveGroupLabel(r.employeeId))] : []),
      sanitizeCsvCell(emp?.role || 'Colaborador'),
      sanitizeCsvCell(emp?.contractType || 'CLT'),
      sanitizeCsvCell(meta.label),
      sanitizeCsvCell(meta.groupLabel),
      sanitizeCsvCell(formatIsoToBR(startIso) || '—'),
      sanitizeCsvCell(formatIsoToBR(endIso) || '—'),
      totalDays,
      monthDays,
      sanitizeCsvCell(statusLabel),
      sanitizeCsvCell(docLabel),
      sanitizeCsvCell(r.createdAt || '—'),
      sanitizeCsvCell(r.reason || ''),
      sanitizeCsvCell(r.managerNotes || '—'),
    ].join(';');
  });

  return '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
}
