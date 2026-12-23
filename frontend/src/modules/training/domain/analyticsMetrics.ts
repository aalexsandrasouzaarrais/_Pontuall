import type { Employee } from '@/types';
import {
  parseTeamGroupFilterValue,
  type TeamSubGroup,
} from '@/shared/utils/teamGroupUtils';
import type { Training, TrainingEnrollment, TrainingModality, TrainingProgram } from '../types/training';
import type {
  DepartmentDevelopmentHoursMetric,
  DepartmentNoShowMetric,
  LeaderFunnelMetric,
  MandatoryDepartmentCompliance,
  MandatoryRoleCompliance,
  ProgramHoursMetric,
  RejectionReasonMetric,
  SuspendedEmployeeMetric,
  TrainingAnalyticsInput,
  TrainingAnalyticsReport,
  TrainingClassAnalyticsRow,
} from '../types/trainingDispatchAnalytics';
import {
  countOccupiedSeats,
  matchesRequiredRole,
  SEAT_OCCUPYING_STATUSES,
} from './dispatchRules';

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function pct(part: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return round1((part / total) * 100);
}

function toSaoPauloDateIso(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    return dt.toISOString().slice(0, 10);
  }
}

function computeTrainingDurationMinutes(training: Pick<Training, 'startAt' | 'endAt'>): number {
  const startMs = new Date(training.startAt).getTime();
  const endMs = new Date(training.endAt).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 0;
  }
  return Math.round((endMs - startMs) / 60000);
}

function isApprovedDecisionStatus(e: TrainingEnrollment): boolean {
  if (e.status === 'confirmado' || e.status === 'presente' || e.status === 'noshow') {
    return true;
  }
  if (e.status === 'cancelado_antecipado') {
    return Boolean(e.decidedAt || e.leaderApproverId);
  }
  return false;
}

function computeEnrollmentSlaHours(e: TrainingEnrollment): number | null {
  if (!e.enrolledAt || !e.decidedAt) return null;
  const enrolledMs = new Date(e.enrolledAt).getTime();
  const decidedMs = new Date(e.decidedAt).getTime();
  if (!Number.isFinite(enrolledMs) || !Number.isFinite(decidedMs) || decidedMs < enrolledMs) {
    return null;
  }
  // Inscrições diretas registradas no mesmo instante pelo gestor não distorcem o SLA de aprovação
  const isInstantManagerDirect =
    Boolean(e.enrolledById && e.enrolledById !== e.employeeId) &&
    decidedMs - enrolledMs < 1000;
  if (isInstantManagerDirect) {
    return null;
  }
  return (decidedMs - enrolledMs) / 3600000;
}

function resolveEmployeeManagerIds(
  employeeId: string,
  employeeMap: Map<string, Employee>,
  linksByEmployee: Map<string, string[]>
): string[] {
  const fromEmp = employeeMap.get(employeeId)?.managerIds || [];
  const fromLinks = linksByEmployee.get(employeeId) || [];
  const merged = new Set<string>([...fromEmp, ...fromLinks].filter(Boolean));
  return Array.from(merged);
}

function resolveEnrollmentLeaderId(
  enrollment: TrainingEnrollment,
  employeeMap: Map<string, Employee>,
  linksByEmployee: Map<string, string[]>
): string | null {
  if (enrollment.leaderApproverId) return enrollment.leaderApproverId;
  const managers = resolveEmployeeManagerIds(enrollment.employeeId, employeeMap, linksByEmployee);
  return managers[0] || null;
}

function doesEnrollmentMatchLeader(
  enrollment: TrainingEnrollment,
  leaderId: string,
  employeeMap: Map<string, Employee>,
  linksByEmployee: Map<string, string[]>,
  subTeams?: TeamSubGroup[]
): boolean {
  const parsed = parseTeamGroupFilterValue(leaderId);
  if (parsed.kind === 'all') return true;
  if (parsed.kind === 'subteam') {
    const st = (subTeams || []).find((item) => item && item.id === parsed.id);
    if (!st) return false;
    return (st.memberIds || []).includes(enrollment.employeeId);
  }
  const managers = resolveEmployeeManagerIds(enrollment.employeeId, employeeMap, linksByEmployee);
  if (parsed.kind === 'unassigned') {
    return managers.length === 0;
  }
  if (enrollment.leaderApproverId === parsed.id) return true;
  return managers.includes(parsed.id);
}

function computeTrainingHoursToFill(
  training: Training,
  trainingEnrollments: TrainingEnrollment[]
): number | null {
  const maxSeats = Math.max(0, Math.floor(Number(training.maxSeats) || 0));
  if (maxSeats <= 0) return null;

  const occupying = trainingEnrollments
    .filter((e) => SEAT_OCCUPYING_STATUSES.has(e.status))
    .sort((a, b) => new Date(a.enrolledAt).getTime() - new Date(b.enrolledAt).getTime());

  if (occupying.length < maxSeats) return null;

  const closingEnrollment = occupying[maxSeats - 1];
  const filledAtMs = new Date(closingEnrollment.enrolledAt).getTime();
  if (!Number.isFinite(filledAtMs)) return null;

  const regStartMs = new Date(training.enrollmentStartAt).getTime();
  const createdMs = training.createdAt ? new Date(training.createdAt).getTime() : NaN;
  const firstEnrollMs = new Date(occupying[0].enrolledAt).getTime();

  let originMs = NaN;
  if (Number.isFinite(regStartMs) && regStartMs <= filledAtMs) {
    originMs = regStartMs;
  } else if (Number.isFinite(createdMs) && createdMs <= filledAtMs) {
    originMs = createdMs;
  } else if (Number.isFinite(firstEnrollMs) && firstEnrollMs <= filledAtMs) {
    originMs = firstEnrollMs;
  }

  if (!Number.isFinite(originMs)) return null;
  return round1(Math.max(0, (filledAtMs - originMs) / 3600000));
}

/**
 * Motor puro de People Analytics do modulo de Treinamentos Ao Vivo (Diretoria).
 * Unica fonte de verdade para KPIs de tela, exportacao CSV e relatorio executivo.
 */
export function computeTrainingAnalytics(input: TrainingAnalyticsInput): TrainingAnalyticsReport {
  const {
    trainings,
    enrollments,
    penalties,
    employees,
    dispatches = [],
    managerLinks = [],
    subTeams = [],
    filters,
    now = new Date(),
  } = input;

  const employeeMap = new Map<string, Employee>();
  for (const emp of employees) {
    employeeMap.set(emp.id, emp);
  }

  const linksByEmployee = new Map<string, string[]>();
  for (const link of managerLinks) {
    if (!link.employeeId || !link.managerId) continue;
    const arr = linksByEmployee.get(link.employeeId) || [];
    arr.push(link.managerId);
    linksByEmployee.set(link.employeeId, arr);
  }

  const filteredTrainings = trainings.filter((t) => {
    if (t.active === false) return false;
    if (filters.program !== 'all' && t.program !== filters.program) return false;
    if (filters.modality !== 'all' && t.modality !== filters.modality) return false;
    const classDateIso = toSaoPauloDateIso(t.startAt);
    if (filters.startDate && classDateIso && classDateIso < filters.startDate) return false;
    if (filters.endDate && classDateIso && classDateIso > filters.endDate) return false;
    return true;
  });

  const trainingMap = new Map<string, Training>();
  for (const t of filteredTrainings) {
    trainingMap.set(t.id, t);
  }

  const getEmployeeDept = (employeeId: string, fallbackDept?: string): string =>
    employeeMap.get(employeeId)?.department || fallbackDept || 'Geral';

  const filteredEnrollments = enrollments.filter((e) => {
    if (!trainingMap.has(e.trainingId)) return false;
    if (filters.department !== 'all') {
      const dept = getEmployeeDept(e.employeeId, e.employeeDepartment);
      if (dept !== filters.department) return false;
    }
    if (!doesEnrollmentMatchLeader(e, filters.leaderId, employeeMap, linksByEmployee, subTeams)) {
      return false;
    }
    return true;
  });

  const enrollmentsByTraining = new Map<string, TrainingEnrollment[]>();
  const allEnrollmentsByTraining = new Map<string, TrainingEnrollment[]>();

  for (const e of enrollments) {
    if (!trainingMap.has(e.trainingId)) continue;
    const list = allEnrollmentsByTraining.get(e.trainingId) || [];
    list.push(e);
    allEnrollmentsByTraining.set(e.trainingId, list);
  }
  for (const e of filteredEnrollments) {
    const list = enrollmentsByTraining.get(e.trainingId) || [];
    list.push(e);
    enrollmentsByTraining.set(e.trainingId, list);
  }

  const dispatchesByTraining = new Map<string, number>();
  for (const d of dispatches) {
    dispatchesByTraining.set(d.trainingId, (dispatchesByTraining.get(d.trainingId) || 0) + 1);
  }

  // 1. Ocupacao e Demanda + Tabela por Turma
  let openTrainingsCount = 0;
  let soldOutTrainingsCount = 0;
  let totalSeatsOffered = 0;
  let totalSeatsFilled = 0;
  const fillHoursSamples: number[] = [];

  const classRows: TrainingClassAnalyticsRow[] = [];

  for (const training of filteredTrainings) {
    const allClassEnrollments = allEnrollmentsByTraining.get(training.id) || [];
    const scopedClassEnrollments = enrollmentsByTraining.get(training.id) || [];

    const maxSeats = Math.max(0, Math.floor(Number(training.maxSeats) || 0));
    const totalOccupiedOnClass = countOccupiedSeats(allClassEnrollments, training.id);
    const scopedOccupied = countOccupiedSeats(scopedClassEnrollments, training.id);
    const remainingSeats = Math.max(0, maxSeats - totalOccupiedOnClass);
    const isSoldOut =
      training.status !== 'cancelado' &&
      (training.status === 'lotado' || (maxSeats > 0 && remainingSeats === 0));

    if (training.status === 'aberto' && !isSoldOut) openTrainingsCount += 1;
    if (isSoldOut) soldOutTrainingsCount += 1;

    if (training.status !== 'cancelado') {
      totalSeatsOffered += maxSeats;
      const isScopedSubset = filters.department !== 'all' || filters.leaderId !== 'all';
      totalSeatsFilled += isScopedSubset ? scopedOccupied : Math.min(maxSeats, totalOccupiedOnClass);
    }

    const hoursToFill = computeTrainingHoursToFill(training, allClassEnrollments);
    if (hoursToFill !== null) {
      fillHoursSamples.push(hoursToFill);
    }

    const pendingLeaderCount = scopedClassEnrollments.filter((e) => e.status === 'pendente_lider').length;
    const confirmedCount = scopedClassEnrollments.filter(
      (e) => e.status === 'confirmado' || e.status === 'presente' || e.status === 'noshow'
    ).length;
    const acknowledgedCount = scopedClassEnrollments.filter(
      (e) =>
        e.employeeAcknowledged &&
        e.status !== 'reprovado' &&
        e.status !== 'cancelado_antecipado'
    ).length;
    const presentCount = scopedClassEnrollments.filter((e) => e.status === 'presente').length;
    const noShowCount = scopedClassEnrollments.filter((e) => e.status === 'noshow').length;
    const earlyCancellationCount = scopedClassEnrollments.filter(
      (e) => e.status === 'cancelado_antecipado'
    ).length;

    const evaluatedForPct = scopedClassEnrollments.filter(
      (e) => e.status === 'presente' || e.status === 'noshow' || e.watchedPercent > 0
    );
    const avgWatchedPercent =
      evaluatedForPct.length > 0
        ? round1(
            evaluatedForPct.reduce((sum, e) => sum + Number(e.watchedPercent || 0), 0) /
              evaluatedForPct.length
          )
        : 0;

    const displayedOccupied =
      filters.department !== 'all' || filters.leaderId !== 'all'
        ? scopedOccupied
        : totalOccupiedOnClass;

    classRows.push({
      trainingId: training.id,
      title: training.title,
      program: training.program,
      modality: training.modality,
      startAt: training.startAt,
      status: training.status,
      isMandatory: training.isMandatory,
      mandatoryRoles: training.mandatoryRoles || [],
      maxSeats,
      occupiedSeats: displayedOccupied,
      remainingSeats,
      occupancyPercent: pct(displayedOccupied, maxSeats),
      pendingLeaderCount,
      confirmedCount,
      acknowledgedCount,
      presentCount,
      noShowCount,
      earlyCancellationCount,
      avgWatchedPercent,
      hoursToFill,
      dispatchCount: dispatchesByTraining.get(training.id) || 0,
    });
  }

  classRows.sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime());

  const totalSeatsRemaining = Math.max(0, totalSeatsOffered - totalSeatsFilled);
  const avgHoursToFill =
    fillHoursSamples.length > 0
      ? round1(fillHoursSamples.reduce((acc, h) => acc + h, 0) / fillHoursSamples.length)
      : null;

  // 2. Funil de Aprovacao dos Lideres & SLA
  let pendingCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;
  const slaSamples: number[] = [];
  const rejectionReasonCounts = new Map<string, number>();

  interface LeaderAccumulator {
    leaderId: string;
    leaderName: string;
    leaderRole?: string;
    pending: number;
    approved: number;
    rejected: number;
    slaSum: number;
    slaCount: number;
    noShowCount: number;
  }

  const leaderMap = new Map<string, LeaderAccumulator>();
  const ensureLeader = (leaderId: string): LeaderAccumulator => {
    const existing = leaderMap.get(leaderId);
    if (existing) return existing;
    const emp = employeeMap.get(leaderId);
    const created: LeaderAccumulator = {
      leaderId,
      leaderName: emp?.name || (leaderId === 'sem_lider' ? 'Sem líder vinculado' : 'Gestor'),
      leaderRole: emp?.role,
      pending: 0,
      approved: 0,
      rejected: 0,
      slaSum: 0,
      slaCount: 0,
      noShowCount: 0,
    };
    leaderMap.set(leaderId, created);
    return created;
  };

  for (const e of filteredEnrollments) {
    const leaderId = resolveEnrollmentLeaderId(e, employeeMap, linksByEmployee) || 'sem_lider';
    const leaderAcc = ensureLeader(leaderId);

    if (e.status === 'pendente_lider') {
      pendingCount += 1;
      leaderAcc.pending += 1;
    } else if (e.status === 'reprovado') {
      rejectedCount += 1;
      leaderAcc.rejected += 1;
      const reason = String(e.leaderJustification || '').trim() || 'Sem justificativa informada';
      rejectionReasonCounts.set(reason, (rejectionReasonCounts.get(reason) || 0) + 1);
    } else if (isApprovedDecisionStatus(e)) {
      approvedCount += 1;
      leaderAcc.approved += 1;
    }

    if (e.status === 'noshow') {
      leaderAcc.noShowCount += 1;
    }

    const slaHours = computeEnrollmentSlaHours(e);
    if (slaHours !== null) {
      slaSamples.push(slaHours);
      leaderAcc.slaSum += slaHours;
      leaderAcc.slaCount += 1;
    }
  }

  const totalDecided = approvedCount + rejectedCount;
  const avgResponseSlaHours =
    slaSamples.length > 0
      ? round1(slaSamples.reduce((acc, h) => acc + h, 0) / slaSamples.length)
      : null;

  const rejectionReasonsRanking: RejectionReasonMetric[] = Array.from(rejectionReasonCounts.entries())
    .map(([reason, count]) => ({
      reason,
      count,
      percent: pct(count, rejectedCount),
    }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, 'pt-BR'));

  const byLeader: LeaderFunnelMetric[] = Array.from(leaderMap.values())
    .filter((l) => l.leaderId !== 'sem_lider' || l.pending + l.approved + l.rejected + l.noShowCount > 0)
    .map((l) => {
      const decided = l.approved + l.rejected;
      return {
        leaderId: l.leaderId,
        leaderName: l.leaderName,
        leaderRole: l.leaderRole,
        pending: l.pending,
        approved: l.approved,
        rejected: l.rejected,
        totalDecided: decided,
        approvalRatePercent: pct(l.approved, decided),
        avgSlaHours: l.slaCount > 0 ? round1(l.slaSum / l.slaCount) : null,
        noShowCount: l.noShowCount,
      };
    })
    .sort((a, b) => b.totalDecided + b.pending - (a.totalDecided + a.pending));

  // 3. Compliance de Cursos Obrigatorios (ex.: Gerentes de Filiais)
  const mandatoryTrainings = filteredTrainings.filter(
    (t) => t.isMandatory && t.status !== 'cancelado'
  );
  const scopedEmployees = employees.filter((emp) => {
    if (filters.department !== 'all' && (emp.department || 'Geral') !== filters.department) {
      return false;
    }
    if (filters.leaderId !== 'all') {
      const managers = resolveEmployeeManagerIds(emp.id, employeeMap, linksByEmployee);
      if (!managers.includes(filters.leaderId)) return false;
    }
    return true;
  });

  let mandatoryTargetCount = 0;
  let mandatoryEnrolledCount = 0;
  let mandatoryAcknowledgedCount = 0;
  let mandatoryPresentCount = 0;

  const mandatoryDeptMap = new Map<
    string,
    { targetCount: number; enrolledCount: number; acknowledgedCount: number; presentCount: number }
  >();
  const mandatoryRoleMap = new Map<
    string,
    { targetCount: number; enrolledCount: number; acknowledgedCount: number; presentCount: number }
  >();

  for (const training of mandatoryTrainings) {
    const classEnrollments = allEnrollmentsByTraining.get(training.id) || [];
    const enrollmentByEmp = new Map<string, TrainingEnrollment>();
    for (const item of classEnrollments) {
      enrollmentByEmp.set(item.employeeId, item);
    }

    const rolesToCheck =
      Array.isArray(training.mandatoryRoles) && training.mandatoryRoles.length > 0
        ? training.mandatoryRoles
        : ['Todos os Colaboradores'];

    for (const emp of scopedEmployees) {
      const matchesAny =
        training.mandatoryRoles.length === 0 || matchesRequiredRole(emp.role, training.mandatoryRoles);
      if (!matchesAny) continue;

      const dept = emp.department || 'Geral';
      const enrollment = enrollmentByEmp.get(emp.id);
      const isEnrolled = Boolean(enrollment && SEAT_OCCUPYING_STATUSES.has(enrollment.status));
      const isAcknowledged = Boolean(
        enrollment &&
          enrollment.employeeAcknowledged &&
          enrollment.status !== 'reprovado' &&
          enrollment.status !== 'cancelado_antecipado'
      );
      const isPresent = Boolean(enrollment && enrollment.status === 'presente');

      mandatoryTargetCount += 1;
      if (isEnrolled) mandatoryEnrolledCount += 1;
      if (isAcknowledged) mandatoryAcknowledgedCount += 1;
      if (isPresent) mandatoryPresentCount += 1;

      const deptEntry = mandatoryDeptMap.get(dept) || {
        targetCount: 0,
        enrolledCount: 0,
        acknowledgedCount: 0,
        presentCount: 0,
      };
      deptEntry.targetCount += 1;
      if (isEnrolled) deptEntry.enrolledCount += 1;
      if (isAcknowledged) deptEntry.acknowledgedCount += 1;
      if (isPresent) deptEntry.presentCount += 1;
      mandatoryDeptMap.set(dept, deptEntry);

      const matchedRoleLabel =
        training.mandatoryRoles.length === 0
          ? rolesToCheck[0]
          : training.mandatoryRoles.find((r) => matchesRequiredRole(emp.role, [r])) ||
            emp.role ||
            'Cargo Obrigatório';

      const roleEntry = mandatoryRoleMap.get(matchedRoleLabel) || {
        targetCount: 0,
        enrolledCount: 0,
        acknowledgedCount: 0,
        presentCount: 0,
      };
      roleEntry.targetCount += 1;
      if (isEnrolled) roleEntry.enrolledCount += 1;
      if (isAcknowledged) roleEntry.acknowledgedCount += 1;
      if (isPresent) roleEntry.presentCount += 1;
      mandatoryRoleMap.set(matchedRoleLabel, roleEntry);
    }
  }

  const mandatoryByDepartment: MandatoryDepartmentCompliance[] = Array.from(
    mandatoryDeptMap.entries()
  )
    .map(([department, m]) => ({
      department,
      targetCount: m.targetCount,
      enrolledCount: m.enrolledCount,
      acknowledgedCount: m.acknowledgedCount,
      presentCount: m.presentCount,
      enrollmentCompliancePercent: pct(m.enrolledCount, m.targetCount),
      acknowledgmentCompliancePercent: pct(m.acknowledgedCount, m.targetCount),
      attendanceCompliancePercent: pct(m.presentCount, m.targetCount),
    }))
    .sort((a, b) => a.department.localeCompare(b.department, 'pt-BR'));

  const mandatoryByRole: MandatoryRoleCompliance[] = Array.from(mandatoryRoleMap.entries())
    .map(([role, m]) => ({
      role,
      targetCount: m.targetCount,
      enrolledCount: m.enrolledCount,
      acknowledgedCount: m.acknowledgedCount,
      presentCount: m.presentCount,
      enrollmentCompliancePercent: pct(m.enrolledCount, m.targetCount),
      acknowledgmentCompliancePercent: pct(m.acknowledgedCount, m.targetCount),
      attendanceCompliancePercent: pct(m.presentCount, m.targetCount),
    }))
    .sort((a, b) => b.targetCount - a.targetCount);

  // 4. Presenca Real no Meet vs No-Show & Suspensoes
  let evaluatedCount = 0;
  let fullAttendanceCount = 0;
  let earlyCancellationsCount = 0;
  let noShowCount = 0;
  let meetWatchedSum = 0;
  let meetWatchedCount = 0;

  const deptNoShowAcc = new Map<
    string,
    {
      confirmedOrEvaluatedCount: number;
      presentCount: number;
      earlyCancellationCount: number;
      noShowCount: number;
      watchedSum: number;
      watchedCount: number;
    }
  >();

  const ensureDeptNoShow = (dept: string) => {
    const existing = deptNoShowAcc.get(dept);
    if (existing) return existing;
    const created = {
      confirmedOrEvaluatedCount: 0,
      presentCount: 0,
      earlyCancellationCount: 0,
      noShowCount: 0,
      watchedSum: 0,
      watchedCount: 0,
    };
    deptNoShowAcc.set(dept, created);
    return created;
  };

  for (const e of filteredEnrollments) {
    const training = trainingMap.get(e.trainingId);
    if (!training) continue;

    const dept = getEmployeeDept(e.employeeId, e.employeeDepartment);
    const deptItem = ensureDeptNoShow(dept);

    if (e.status === 'cancelado_antecipado') {
      earlyCancellationsCount += 1;
      deptItem.earlyCancellationCount += 1;
      continue;
    }

    if (e.status === 'presente' || e.status === 'noshow') {
      evaluatedCount += 1;
      deptItem.confirmedOrEvaluatedCount += 1;

      const minPct = training.minAttendancePercent || 80;
      const reachedThreshold =
        e.status === 'presente' || (e.watchedPercent >= minPct && e.attendanceOrigin != null);

      if (e.status === 'presente' || reachedThreshold) {
        fullAttendanceCount += 1;
        deptItem.presentCount += 1;
      }
      if (e.status === 'noshow') {
        noShowCount += 1;
        deptItem.noShowCount += 1;
      }

      if (training.modality === 'meet_ao_vivo') {
        meetWatchedSum += Number(e.watchedPercent || 0);
        meetWatchedCount += 1;
      }

      deptItem.watchedSum += Number(e.watchedPercent || 0);
      deptItem.watchedCount += 1;
    } else if (e.status === 'confirmado') {
      deptItem.confirmedOrEvaluatedCount += 1;
    }
  }

  const avgMeetAttendancePercent =
    meetWatchedCount > 0 ? round1(meetWatchedSum / meetWatchedCount) : 0;

  const noShowByDepartment: DepartmentNoShowMetric[] = Array.from(deptNoShowAcc.entries())
    .map(([department, d]) => {
      const evaluated = d.presentCount + d.noShowCount;
      return {
        department,
        confirmedOrEvaluatedCount: d.confirmedOrEvaluatedCount,
        presentCount: d.presentCount,
        earlyCancellationCount: d.earlyCancellationCount,
        noShowCount: d.noShowCount,
        avgWatchedPercent: d.watchedCount > 0 ? round1(d.watchedSum / d.watchedCount) : 0,
        attendanceRatePercent: pct(d.presentCount, evaluated),
        noShowRatePercent: pct(d.noShowCount, evaluated),
      };
    })
    .sort((a, b) => b.noShowCount - a.noShowCount || a.department.localeCompare(b.department, 'pt-BR'));

  // Suspensos ativos (ultimo registro por colaborador com remainingBlockedTrainings > 0)
  const latestPenaltyByEmp = new Map<string, (typeof penalties)[number]>();
  for (const p of penalties) {
    const existing = latestPenaltyByEmp.get(p.employeeId);
    if (
      !existing ||
      new Date(p.recordedAt).getTime() >= new Date(existing.recordedAt).getTime()
    ) {
      latestPenaltyByEmp.set(p.employeeId, p);
    }
  }

  const suspendedEmployees: SuspendedEmployeeMetric[] = [];
  for (const [employeeId, p] of latestPenaltyByEmp.entries()) {
    if (Number(p.remainingBlockedTrainings || 0) <= 0) continue;
    const emp = employeeMap.get(employeeId);
    const dept = emp?.department || 'Geral';
    if (filters.department !== 'all' && dept !== filters.department) continue;
    if (filters.leaderId !== 'all') {
      const managers = resolveEmployeeManagerIds(employeeId, employeeMap, linksByEmployee);
      if (!managers.includes(filters.leaderId)) continue;
    }
    suspendedEmployees.push({
      employeeId,
      employeeName: emp?.name || 'Colaborador',
      department: dept,
      role: emp?.role || 'Colaborador',
      accumulatedNoShows: Number(p.accumulatedNoShows || 0),
      remainingBlockedTrainings: Number(p.remainingBlockedTrainings || 0),
      reason: p.reason,
      recordedAt: p.recordedAt,
    });
  }
  suspendedEmployees.sort(
    (a, b) =>
      b.remainingBlockedTrainings - a.remainingBlockedTrainings ||
      b.accumulatedNoShows - a.accumulatedNoShows
  );

  // 5. Horas de Desenvolvimento (MoveOn / Conecta / Lideranca)
  let totalMinutes = 0;
  let meetMinutes = 0;
  let inPersonMinutes = 0;

  const programAcc = new Map<
    TrainingProgram,
    { totalMinutes: number; meetMinutes: number; inPersonMinutes: number; participants: number }
  >([
    ['MoveOn', { totalMinutes: 0, meetMinutes: 0, inPersonMinutes: 0, participants: 0 }],
    ['Conecta', { totalMinutes: 0, meetMinutes: 0, inPersonMinutes: 0, participants: 0 }],
    ['Lideranca', { totalMinutes: 0, meetMinutes: 0, inPersonMinutes: 0, participants: 0 }],
  ]);

  const deptHoursAcc = new Map<
    string,
    {
      totalMinutes: number;
      meetMinutes: number;
      inPersonMinutes: number;
      moveOnMinutes: number;
      conectaMinutes: number;
      liderancaMinutes: number;
    }
  >();

  for (const e of filteredEnrollments) {
    if (e.status !== 'presente' && !(e.watchedMinutes > 0 && e.status !== 'reprovado')) {
      continue;
    }
    const training = trainingMap.get(e.trainingId);
    if (!training) continue;

    const scheduledMins = computeTrainingDurationMinutes(training);
    const effectiveMinutes =
      e.watchedMinutes > 0
        ? e.watchedMinutes
        : e.status === 'presente'
        ? scheduledMins
        : 0;

    if (effectiveMinutes <= 0) continue;

    totalMinutes += effectiveMinutes;
    if (training.modality === 'meet_ao_vivo') meetMinutes += effectiveMinutes;
    else inPersonMinutes += effectiveMinutes;

    const progEntry = programAcc.get(training.program) || {
      totalMinutes: 0,
      meetMinutes: 0,
      inPersonMinutes: 0,
      participants: 0,
    };
    progEntry.totalMinutes += effectiveMinutes;
    if (training.modality === 'meet_ao_vivo') progEntry.meetMinutes += effectiveMinutes;
    else progEntry.inPersonMinutes += effectiveMinutes;
    if (e.status === 'presente') progEntry.participants += 1;
    programAcc.set(training.program, progEntry);

    const dept = getEmployeeDept(e.employeeId, e.employeeDepartment);
    const deptHours = deptHoursAcc.get(dept) || {
      totalMinutes: 0,
      meetMinutes: 0,
      inPersonMinutes: 0,
      moveOnMinutes: 0,
      conectaMinutes: 0,
      liderancaMinutes: 0,
    };
    deptHours.totalMinutes += effectiveMinutes;
    if (training.modality === 'meet_ao_vivo') deptHours.meetMinutes += effectiveMinutes;
    else deptHours.inPersonMinutes += effectiveMinutes;

    if (training.program === 'MoveOn') deptHours.moveOnMinutes += effectiveMinutes;
    else if (training.program === 'Conecta') deptHours.conectaMinutes += effectiveMinutes;
    else deptHours.liderancaMinutes += effectiveMinutes;

    deptHoursAcc.set(dept, deptHours);
  }

  const totalHours = round1(totalMinutes / 60);
  const meetHours = round1(meetMinutes / 60);
  const inPersonHours = round1(inPersonMinutes / 60);

  const byProgram: ProgramHoursMetric[] = Array.from(programAcc.entries()).map(([program, v]) => ({
    program,
    totalHours: round1(v.totalMinutes / 60),
    meetHours: round1(v.meetMinutes / 60),
    inPersonHours: round1(v.inPersonMinutes / 60),
    participantsCount: v.participants,
  }));

  const byDepartmentHours: DepartmentDevelopmentHoursMetric[] = Array.from(deptHoursAcc.entries())
    .map(([department, v]) => ({
      department,
      totalHours: round1(v.totalMinutes / 60),
      meetHours: round1(v.meetMinutes / 60),
      inPersonHours: round1(v.inPersonMinutes / 60),
      moveOnHours: round1(v.moveOnMinutes / 60),
      conectaHours: round1(v.conectaMinutes / 60),
      liderancaHours: round1(v.liderancaMinutes / 60),
    }))
    .sort((a, b) => b.totalHours - a.totalHours);

  const byModality: Array<{ modality: TrainingModality; label: string; hours: number; percent: number }> = [
    {
      modality: 'meet_ao_vivo',
      label: 'Google Meet (Ao Vivo)',
      hours: meetHours,
      percent: pct(meetMinutes, totalMinutes),
    },
    {
      modality: 'presencial',
      label: 'Presencial',
      hours: inPersonHours,
      percent: pct(inPersonMinutes, totalMinutes),
    },
  ];

  // Consolidado por Filial/Departamento
  const allDepts = new Set<string>([
    ...noShowByDepartment.map((d) => d.department),
    ...mandatoryByDepartment.map((d) => d.department),
    ...byDepartmentHours.map((d) => d.department),
    ...suspendedEmployees.map((s) => s.department),
  ]);

  const deptTotalsCount = new Map<string, number>();
  for (const e of filteredEnrollments) {
    const d = getEmployeeDept(e.employeeId, e.employeeDepartment);
    deptTotalsCount.set(d, (deptTotalsCount.get(d) || 0) + 1);
  }

  const departmentRows = Array.from(allDepts)
    .map((department) => {
      const ns = noShowByDepartment.find((d) => d.department === department);
      const mand = mandatoryByDepartment.find((d) => d.department === department);
      const hrs = byDepartmentHours.find((d) => d.department === department);
      const suspendedCount = suspendedEmployees.filter((s) => s.department === department).length;

      return {
        department,
        totalEnrollments: deptTotalsCount.get(department) || 0,
        presentCount: ns?.presentCount || 0,
        noShowCount: ns?.noShowCount || 0,
        earlyCancellationCount: ns?.earlyCancellationCount || 0,
        avgWatchedPercent: ns?.avgWatchedPercent || 0,
        mandatoryCompliancePercent: mand?.attendanceCompliancePercent ?? mand?.enrollmentCompliancePercent ?? 0,
        totalHours: hrs?.totalHours || 0,
        suspendedCount,
      };
    })
    .sort((a, b) => a.department.localeCompare(b.department, 'pt-BR'));

  return {
    occupancy: {
      totalTrainings: filteredTrainings.length,
      openTrainingsCount,
      soldOutTrainingsCount,
      soldOutRatePercent: pct(
        soldOutTrainingsCount,
        filteredTrainings.filter((t) => t.status !== 'cancelado').length
      ),
      totalSeatsOffered,
      totalSeatsFilled,
      totalSeatsRemaining,
      occupancyRatePercent: pct(totalSeatsFilled, totalSeatsOffered),
      avgHoursToFill,
    },
    approvalFunnel: {
      pendingCount,
      approvedCount,
      rejectedCount,
      approvalRatePercent: pct(approvedCount, totalDecided),
      avgResponseSlaHours,
      rejectionReasonsRanking,
      byLeader,
    },
    mandatoryCompliance: {
      mandatoryTrainingsCount: mandatoryTrainings.length,
      targetCount: mandatoryTargetCount,
      enrolledCount: mandatoryEnrolledCount,
      acknowledgedCount: mandatoryAcknowledgedCount,
      presentCount: mandatoryPresentCount,
      enrollmentCompliancePercent: pct(mandatoryEnrolledCount, mandatoryTargetCount),
      acknowledgmentCompliancePercent: pct(mandatoryAcknowledgedCount, mandatoryTargetCount),
      attendanceCompliancePercent: pct(mandatoryPresentCount, mandatoryTargetCount),
      byDepartment: mandatoryByDepartment,
      byRole: mandatoryByRole,
    },
    attendanceAndNoShow: {
      evaluatedCount,
      avgMeetAttendancePercent,
      fullAttendanceCount,
      fullAttendanceRatePercent: pct(fullAttendanceCount, evaluatedCount),
      earlyCancellationsCount,
      noShowCount,
      noShowRatePercent: pct(noShowCount, evaluatedCount),
      noShowByDepartment,
      noShowByLeader: [...byLeader].sort((a, b) => b.noShowCount - a.noShowCount),
      suspendedEmployees,
    },
    developmentHours: {
      totalHours,
      meetHours,
      inPersonHours,
      byProgram,
      byDepartment: byDepartmentHours,
      byModality,
    },
    classRows,
    departmentRows,
    generatedAtIso: now.toISOString(),
  };
}

/**
 * Gera CSV executivo para a Diretoria sanitizando todas as celulas contra Formula Injection.
 */
export function buildTrainingAnalyticsCsv(
  report: TrainingAnalyticsReport,
  sanitizeCell: (value: unknown) => string
): string {
  const lines: string[] = [];

  lines.push(
    [
      'Seção',
      'Turma / Filial',
      'Categoria / Cargo',
      'Modalidade',
      'Status / Compliance',
      'Vagas Ofertadas / Elegíveis',
      'Ocupadas / Inscritos',
      'Presentes',
      'No-Show',
      'Cancelamento Antecipado',
      '% Presença Média Meet',
      'Horas Desenvolvimento',
      'Tempo p/ Lotar (h)',
    ]
      .map(sanitizeCell)
      .join(';')
  );

  for (const row of report.classRows) {
    lines.push(
      [
        'Turma',
        row.title,
        'Treinamento',
        row.modality === 'meet_ao_vivo' ? 'Google Meet (Ao Vivo)' : 'Presencial',
        row.status,
        row.maxSeats,
        row.occupiedSeats,
        row.presentCount,
        row.noShowCount,
        row.earlyCancellationCount,
        `${row.avgWatchedPercent}%`,
        '—',
        row.hoursToFill !== null ? `${row.hoursToFill}h` : '—',
      ]
        .map(sanitizeCell)
        .join(';')
    );
  }

  for (const dept of report.departmentRows) {
    lines.push(
      [
        'Filial / Departamento',
        dept.department,
        'Consolidado',
        'Todas',
        `Compliance Obrigatório: ${dept.mandatoryCompliancePercent}%`,
        '—',
        dept.totalEnrollments,
        dept.presentCount,
        dept.noShowCount,
        dept.earlyCancellationCount,
        `${dept.avgWatchedPercent}%`,
        `${dept.totalHours}h`,
        `Suspensos: ${dept.suspendedCount}`,
      ]
        .map(sanitizeCell)
        .join(';')
    );
  }

  for (const leader of report.approvalFunnel.byLeader) {
    lines.push(
      [
        'Líder (Funil & SLA)',
        leader.leaderName,
        leader.leaderRole || 'Gestor',
        'Aprovação',
        `Aprovação: ${leader.approvalRatePercent}%`,
        leader.pending + leader.totalDecided,
        leader.approved,
        `Reprovadas: ${leader.rejected}`,
        leader.noShowCount,
        '0',
        leader.avgSlaHours !== null ? `SLA ${leader.avgSlaHours}h` : 'SLA —',
        '—',
        '—',
      ]
        .map(sanitizeCell)
        .join(';')
    );
  }

  return '\uFEFF' + lines.join('\r\n');
}
