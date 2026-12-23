import type { Employee } from '@/types';
import type { TeamSubGroup } from '@/shared/utils/teamGroupUtils';
import type {
  Training,
  TrainingDispatch,
  TrainingDispatchChannel,
  TrainingEnrollment,
  TrainingModality,
  TrainingPenalty,
  TrainingProgram,
} from './training';

export type { TrainingDispatchChannel };

export interface DispatchEligibility {
  trainingId: string;
  maxSeats: number;
  occupiedSeats: number;
  remainingSeats: number;
  isWindowOpen: boolean;
  isSoldOut: boolean;
  isClosedOrCanceled: boolean;
  canDispatch: boolean;
  canResend: boolean;
  lockBadgeLabel: string;
  lockReason: string | null;
}

export interface TrainingDispatchCopy {
  headline: string;
  chatCardText: string;
  pushTitle: string;
  pushBody: string;
  emailSubject: string;
  seatsSummary: string;
}

export interface TrainingDispatchRequest {
  trainingId: string;
  channels: TrainingDispatchChannel[];
  targetDepartment?: string;
  targetEmployeeIds?: string[];
  customNote?: string;
  isResend?: boolean;
}

export interface TrainingEmailStats {
  attempted: number;
  sent: number;
  failed: number;
  simulated: boolean;
  reason?: string;
}

export interface TrainingDispatchResponse {
  ok: boolean;
  locked?: boolean;
  demoMode?: boolean;
  fromServer?: boolean;
  remainingSeats: number;
  recipientCount: number;
  channelsSent: TrainingDispatchChannel[];
  emailStats?: TrainingEmailStats;
  dispatch?: TrainingDispatch;
  message?: string;
  error?: string;
}

export type TrainingNotificationEventType =
  | 'enrollment_requested'
  | 'enrollment_decided'
  | 'direct_enrollment';

export interface TrainingNotificationRequest {
  eventType: TrainingNotificationEventType;
  trainingId: string;
  enrollmentId?: string;
  employeeId?: string;
  employeeIds?: string[];
  decision?: 'approved' | 'rejected';
  justification?: string;
  resetAcknowledgment?: boolean;
}

export interface TrainingNotificationResponse {
  ok: boolean;
  fromServer?: boolean;
  notifiedRecipientIds: string[];
  channelsUsed: TrainingDispatchChannel[];
  emailStats?: TrainingEmailStats;
  message?: string;
  error?: string;
}

export interface ManagerEmployeeLink {
  managerId: string;
  employeeId: string;
}

export interface TrainingAnalyticsFilters {
  startDate: string; // YYYY-MM-DD ou ''
  endDate: string; // YYYY-MM-DD ou ''
  department: string; // 'all' ou departamento/filial
  program: 'all' | TrainingProgram;
  modality: 'all' | TrainingModality;
  leaderId: string; // 'all' ou id do líder
}

export interface TrainingAnalyticsInput {
  trainings: Training[];
  enrollments: TrainingEnrollment[];
  penalties: TrainingPenalty[];
  employees: Employee[];
  dispatches?: TrainingDispatch[];
  managerLinks?: ManagerEmployeeLink[];
  subTeams?: TeamSubGroup[];
  filters: TrainingAnalyticsFilters;
  now?: Date;
}

export interface RejectionReasonMetric {
  reason: string;
  count: number;
  percent: number;
}

export interface LeaderFunnelMetric {
  leaderId: string;
  leaderName: string;
  leaderRole?: string;
  pending: number;
  approved: number;
  rejected: number;
  totalDecided: number;
  approvalRatePercent: number;
  avgSlaHours: number | null;
  noShowCount: number;
}

export interface MandatoryDepartmentCompliance {
  department: string;
  targetCount: number;
  enrolledCount: number;
  acknowledgedCount: number;
  presentCount: number;
  enrollmentCompliancePercent: number;
  acknowledgmentCompliancePercent: number;
  attendanceCompliancePercent: number;
}

export interface MandatoryRoleCompliance {
  role: string;
  targetCount: number;
  enrolledCount: number;
  acknowledgedCount: number;
  presentCount: number;
  enrollmentCompliancePercent: number;
  acknowledgmentCompliancePercent: number;
  attendanceCompliancePercent: number;
}

export interface DepartmentNoShowMetric {
  department: string;
  confirmedOrEvaluatedCount: number;
  presentCount: number;
  earlyCancellationCount: number;
  noShowCount: number;
  avgWatchedPercent: number;
  attendanceRatePercent: number;
  noShowRatePercent: number;
}

export interface SuspendedEmployeeMetric {
  employeeId: string;
  employeeName: string;
  department: string;
  role: string;
  accumulatedNoShows: number;
  remainingBlockedTrainings: number;
  reason?: string;
  recordedAt: string;
}

export interface ProgramHoursMetric {
  program: TrainingProgram;
  totalHours: number;
  meetHours: number;
  inPersonHours: number;
  participantsCount: number;
}

export interface DepartmentDevelopmentHoursMetric {
  department: string;
  totalHours: number;
  meetHours: number;
  inPersonHours: number;
  moveOnHours: number;
  conectaHours: number;
  liderancaHours: number;
}

export interface TrainingClassAnalyticsRow {
  trainingId: string;
  title: string;
  program: TrainingProgram;
  modality: TrainingModality;
  startAt: string;
  status: Training['status'];
  isMandatory: boolean;
  mandatoryRoles: string[];
  maxSeats: number;
  occupiedSeats: number;
  remainingSeats: number;
  occupancyPercent: number;
  pendingLeaderCount: number;
  confirmedCount: number;
  acknowledgedCount: number;
  presentCount: number;
  noShowCount: number;
  earlyCancellationCount: number;
  avgWatchedPercent: number;
  hoursToFill: number | null;
  dispatchCount: number;
}

export interface TrainingAnalyticsReport {
  occupancy: {
    totalTrainings: number;
    openTrainingsCount: number;
    soldOutTrainingsCount: number;
    soldOutRatePercent: number;
    totalSeatsOffered: number;
    totalSeatsFilled: number;
    totalSeatsRemaining: number;
    occupancyRatePercent: number;
    avgHoursToFill: number | null;
  };
  approvalFunnel: {
    pendingCount: number;
    approvedCount: number;
    rejectedCount: number;
    approvalRatePercent: number;
    avgResponseSlaHours: number | null;
    rejectionReasonsRanking: RejectionReasonMetric[];
    byLeader: LeaderFunnelMetric[];
  };
  mandatoryCompliance: {
    mandatoryTrainingsCount: number;
    targetCount: number;
    enrolledCount: number;
    acknowledgedCount: number;
    presentCount: number;
    enrollmentCompliancePercent: number;
    acknowledgmentCompliancePercent: number;
    attendanceCompliancePercent: number;
    byDepartment: MandatoryDepartmentCompliance[];
    byRole: MandatoryRoleCompliance[];
  };
  attendanceAndNoShow: {
    evaluatedCount: number;
    avgMeetAttendancePercent: number;
    fullAttendanceCount: number;
    fullAttendanceRatePercent: number;
    earlyCancellationsCount: number;
    noShowCount: number;
    noShowRatePercent: number;
    noShowByDepartment: DepartmentNoShowMetric[];
    noShowByLeader: LeaderFunnelMetric[];
    suspendedEmployees: SuspendedEmployeeMetric[];
  };
  developmentHours: {
    totalHours: number;
    meetHours: number;
    inPersonHours: number;
    byProgram: ProgramHoursMetric[];
    byDepartment: DepartmentDevelopmentHoursMetric[];
    byModality: Array<{
      modality: TrainingModality;
      label: string;
      hours: number;
      percent: number;
    }>;
  };
  classRows: TrainingClassAnalyticsRow[];
  departmentRows: Array<{
    department: string;
    totalEnrollments: number;
    presentCount: number;
    noShowCount: number;
    earlyCancellationCount: number;
    avgWatchedPercent: number;
    mandatoryCompliancePercent: number;
    totalHours: number;
    suspendedCount: number;
  }>;
  generatedAtIso: string;
}

export interface ExecutiveSummaryEmailRequest {
  recipients: string[];
  periodLabel: string;
  departmentLabel: string;
  programLabel: string;
  kpis: {
    totalTrainings: number;
    occupancyRatePercent: number;
    totalSeatsFilled: number;
    totalSeatsOffered: number;
    mandatoryCompliancePercent: number;
    avgMeetAttendancePercent: number;
    noShowCount: number;
    noShowRatePercent: number;
    avgResponseSlaHours: number | null;
    totalDevelopmentHours: number;
    suspendedEmployeesCount: number;
  };
  topDepartments: Array<{
    department: string;
    attendanceRatePercent: number;
    mandatoryCompliancePercent: number;
    totalHours: number;
    noShowCount: number;
  }>;
}
