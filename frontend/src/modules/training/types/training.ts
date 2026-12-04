export type TrainingProgram = 'MoveOn' | 'Conecta' | 'Lideranca';

export type TrainingModality = 'meet_ao_vivo' | 'presencial';

export type TrainingStatus = 'aberto' | 'lotado' | 'encerrado' | 'cancelado';

export type EnrollmentStatus =
  | 'pendente_lider'
  | 'confirmado'
  | 'reprovado'
  | 'cancelado_antecipado'
  | 'presente'
  | 'noshow';

export type AttendanceOrigin = 'daily_api' | 'meet_api' | 'meet_csv' | 'manual';

export type TrainingDispatchChannel = 'chat' | 'email' | 'push';

export interface Training {
  id: string;
  companyId: string;
  createdById?: string | null;
  title: string;
  description?: string;
  program: TrainingProgram;
  modality: TrainingModality;
  meetUrl?: string;
  meetRoomCode?: string | null;
  location?: string;
  startAt: string; // ISO-8601
  endAt: string; // ISO-8601
  enrollmentStartAt: string; // ISO-8601
  enrollmentEndAt: string; // ISO-8601
  maxSeats: number;
  minAttendancePercent: number;
  isMandatory: boolean;
  mandatoryRoles: string[];
  status: TrainingStatus;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface TrainingEnrollment {
  id: string;
  companyId: string;
  trainingId: string;
  employeeId: string;
  employeeName?: string;
  employeeRole?: string;
  employeeDepartment?: string;
  employeeEmail?: string;
  employeeAvatar?: string;
  linkedShiftId?: string | null;
  enrolledById?: string | null;
  leaderApproverId?: string | null;
  status: EnrollmentStatus;
  watchedMinutes: number;
  watchedPercent: number;
  attendanceOrigin?: AttendanceOrigin | null;
  leaderJustification?: string;
  absenceJustification?: string;
  employeeAcknowledged: boolean;
  enrolledAt: string;
  decidedAt?: string | null;
  attendanceEvaluatedAt?: string | null;
}

export interface TrainingPenalty {
  id: string;
  companyId: string;
  employeeId: string;
  originEnrollmentId?: string | null;
  accumulatedNoShows: number;
  remainingBlockedTrainings: number;
  reason?: string;
  recordedAt: string;
}

/**
 * Contrato compartilhado entre Parte 1 e Parte 2 (disparos multicanal via Chat + E-mail + Push + Reenvio).
 */
export interface TrainingDispatch {
  id: string;
  companyId: string;
  trainingId: string;
  sentById?: string | null;
  sentByName?: string;
  channels: TrainingDispatchChannel[];
  remainingSeatsAtDispatch: number;
  recipientCount: number;
  message?: string;
  sentAt: string;
}

export interface TrainingCreateInput {
  companyId: string;
  createdById?: string | null;
  title: string;
  description?: string;
  program: TrainingProgram;
  modality: TrainingModality;
  meetUrl?: string;
  autoCreateMeetRoom?: boolean;
  autoCreateDailyRoom?: boolean;
  location?: string;
  startAt: string;
  endAt: string;
  enrollmentStartAt?: string;
  enrollmentEndAt?: string;
  enrollmentWindowDays?: number;
  maxSeats: number;
  minAttendancePercent?: number;
  isMandatory?: boolean;
  mandatoryRoles?: string[];
}

export interface TrainingUpdateInput {
  title?: string;
  description?: string;
  program?: TrainingProgram;
  modality?: TrainingModality;
  meetUrl?: string;
  location?: string;
  startAt?: string;
  endAt?: string;
  enrollmentStartAt?: string;
  enrollmentEndAt?: string;
  maxSeats?: number;
  minAttendancePercent?: number;
  isMandatory?: boolean;
  mandatoryRoles?: string[];
  status?: TrainingStatus;
}

export interface MeetParticipantSession {
  email?: string;
  displayName?: string;
  startTime: string;
  endTime: string;
}

export interface MeetAttendanceEvaluation {
  watchedMinutes: number;
  scheduledMinutes: number;
  watchedPercent: number;
  status: 'presente' | 'noshow';
  meetsThreshold: boolean;
}

export interface ParsedMeetCsvRow {
  displayName: string;
  email: string;
  durationMinutes: number;
  joinedAt?: string;
  exitedAt?: string;
  rawLinesCount: number;
}

export interface ManualAttendanceDecisionItem {
  enrollmentId: string;
  status: 'presente' | 'noshow' | 'cancelado_antecipado';
  watchedMinutes?: number;
  absenceJustification?: string;
}

export interface AttendanceReconciliationItem {
  enrollmentId: string;
  employeeId: string;
  employeeName?: string;
  status: 'presente' | 'noshow' | 'cancelado_antecipado';
  watchedMinutes: number;
  watchedPercent: number;
  origin: AttendanceOrigin;
  absenceJustification?: string;
  penaltyApplied?: TrainingPenalty | null;
}

export interface AttendanceReconciliationResult {
  ok: boolean;
  fromServer: boolean;
  mode: AttendanceOrigin;
  processedCount: number;
  presentCount: number;
  noShowCount: number;
  items: AttendanceReconciliationItem[];
  message?: string;
  error?: string;
}

export interface TrainingCalendarDraft {
  title: string;
  program: TrainingProgram;
  modality: TrainingModality;
  meetUrl?: string;
  autoCreateMeetRoom?: boolean;
  autoCreateDailyRoom?: boolean;
  location?: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  maxSeats: number;
  enrollmentWindowDays: number;
  isMandatory: boolean;
  mandatoryRoles: string[];
}
