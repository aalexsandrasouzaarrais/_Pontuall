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

export type AttendanceOrigin = 'meet_api' | 'meet_csv' | 'manual';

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

export interface MeetParticipantSession {
  email?: string;
  displayName?: string;
  startTime: string;
  endTime: string;
}
