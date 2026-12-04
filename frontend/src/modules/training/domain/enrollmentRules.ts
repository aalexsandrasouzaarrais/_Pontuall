import { EnrollmentStatus, Training, TrainingEnrollment, TrainingStatus } from '../types/training';

export const DEFAULT_ENROLLMENT_WINDOW_DAYS = 15;

export const OCCUPIED_SEAT_STATUSES: ReadonlySet<EnrollmentStatus> = new Set([
  'pendente_lider',
  'confirmado',
  'presente',
  'noshow',
]);

export const VISIBLE_PARTICIPANT_STATUSES: ReadonlySet<EnrollmentStatus> = new Set([
  'pendente_lider',
  'confirmado',
  'presente',
]);

const MEET_CODE_PATH_RE = /^\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?:\/|$)/i;
const DAILY_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.daily\.co$/i;
const DAILY_ROOM_PATH_RE = /^\/([a-zA-Z0-9_-]{2,128})(?:\/|$)/;
const MEET_CODE_STRICT_RE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i;
const DAILY_AUTO_ROOM_CODE_RE = /^trn-[a-z0-9_-]+$/i;

export type TrainingVideoProvider = 'daily' | 'google_meet' | 'none';

/**
 * Extrai e valida o codigo de sala (xxx-yyyy-zzz) de uma URL oficial do Google Meet.
 * Retorna null para URLs invalidas ou de outros dominios (ex.: YouTube).
 */
export function extractGoogleMeetCode(url?: string | null): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname.toLowerCase() !== 'meet.google.com') return null;
    const match = MEET_CODE_PATH_RE.exec(parsed.pathname);
    return match ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Extrai o nome da sala de uma URL oficial do Daily.co (https://<subdominio>.daily.co/<sala>).
 */
export function extractDailyRoomName(url?: string | null): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!DAILY_HOST_RE.test(parsed.hostname)) return null;
    const match = DAILY_ROOM_PATH_RE.exec(parsed.pathname);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

/**
 * Identifica o provedor de video de um treinamento online com base na URL ou codigo salvo.
 */
export function detectTrainingVideoProvider(
  url?: string | null,
  roomCode?: string | null
): TrainingVideoProvider {
  if (extractDailyRoomName(url)) return 'daily';
  if (extractGoogleMeetCode(url)) return 'google_meet';

  const cleanCode = typeof roomCode === 'string' ? roomCode.trim() : '';
  if (MEET_CODE_STRICT_RE.test(cleanCode)) return 'google_meet';
  if (DAILY_AUTO_ROOM_CODE_RE.test(cleanCode)) return 'daily';
  return 'none';
}

/**
 * Extrai provedor e identificador de sala (Daily.co primeiro, depois Google Meet).
 */
export function extractOnlineRoomCode(url?: string | null): {
  provider: TrainingVideoProvider;
  roomCode: string | null;
} {
  const dailyRoom = extractDailyRoomName(url);
  if (dailyRoom) {
    return { provider: 'daily', roomCode: dailyRoom };
  }
  const meetCode = extractGoogleMeetCode(url);
  if (meetCode) {
    return { provider: 'google_meet', roomCode: meetCode };
  }
  return { provider: 'none', roomCode: null };
}

/**
 * Valida se uma URL pertence a um provedor suportado (Daily.co ou Google Meet).
 */
export function isSupportedTrainingVideoUrl(url?: string | null): boolean {
  return Boolean(extractDailyRoomName(url) || extractGoogleMeetCode(url));
}

/**
 * Normaliza texto para comparacao tolerante a acentos, caixa e espacos extras.
 */
export function normalizeRoleText(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Calcula a janela padrao de inscricao (15 dias antes ate o horario de inicio da aula).
 */
export function computeDefaultEnrollmentWindow(
  classStartIso: string,
  windowDays: number = DEFAULT_ENROLLMENT_WINDOW_DAYS
): { enrollmentStartIso: string; enrollmentEndIso: string } {
  const startMs = new Date(classStartIso).getTime();
  const safeStartMs = Number.isFinite(startMs) ? startMs : Date.now();
  const safeDays = Number.isFinite(windowDays) && windowDays >= 1 ? Math.floor(windowDays) : DEFAULT_ENROLLMENT_WINDOW_DAYS;
  const openMs = safeStartMs - safeDays * 24 * 60 * 60 * 1000;
  return {
    enrollmentStartIso: new Date(openMs).toISOString(),
    enrollmentEndIso: new Date(safeStartMs).toISOString(),
  };
}

export function isEnrollmentWindowOpen(
  training: Pick<Training, 'startAt' | 'enrollmentStartAt' | 'enrollmentEndAt'>,
  now: Date = new Date()
): { open: boolean; reason?: 'not_started' | 'closed' | 'class_started' } {
  const nowMs = now.getTime();
  const classStartMs = new Date(training.startAt).getTime();
  const windowStartMs = new Date(training.enrollmentStartAt).getTime();
  const windowEndMs = new Date(training.enrollmentEndAt).getTime();

  if (Number.isFinite(classStartMs) && nowMs >= classStartMs) {
    return { open: false, reason: 'class_started' };
  }
  if (Number.isFinite(windowStartMs) && nowMs < windowStartMs) {
    return { open: false, reason: 'not_started' };
  }
  if (Number.isFinite(windowEndMs) && nowMs > windowEndMs) {
    return { open: false, reason: 'closed' };
  }
  return { open: true };
}

export function countOccupiedSeats(enrollments: Pick<TrainingEnrollment, 'status'>[]): number {
  return enrollments.reduce((acc, item) => (OCCUPIED_SEAT_STATUSES.has(item.status) ? acc + 1 : acc), 0);
}

export function computeRemainingSeats(
  training: Pick<Training, 'maxSeats'>,
  enrollments: Pick<TrainingEnrollment, 'status'>[]
): {
  occupiedSeats: number;
  maxSeats: number;
  remainingSeats: number;
  isFull: boolean;
} {
  const maxSeats = Math.max(0, Math.floor(Number(training.maxSeats) || 0));
  const occupiedSeats = countOccupiedSeats(enrollments);
  const remainingSeats = Math.max(0, maxSeats - occupiedSeats);
  return {
    occupiedSeats,
    maxSeats,
    remainingSeats,
    isFull: remainingSeats === 0,
  };
}

export function isRoleMandatoryForTraining(
  employeeRole: string | undefined | null,
  training: Pick<Training, 'isMandatory' | 'mandatoryRoles'>
): boolean {
  if (!training.isMandatory || !Array.isArray(training.mandatoryRoles) || training.mandatoryRoles.length === 0) {
    return false;
  }

  const normalizedEmployeeRole = normalizeRoleText(employeeRole);
  if (!normalizedEmployeeRole) return false;

  return training.mandatoryRoles.some((targetRole) => {
    const normalizedTarget = normalizeRoleText(targetRole);
    if (!normalizedTarget) return false;
    return (
      normalizedEmployeeRole === normalizedTarget ||
      normalizedEmployeeRole.includes(normalizedTarget) ||
      normalizedTarget.includes(normalizedEmployeeRole)
    );
  });
}

export interface CanEnrollParams {
  training: Training;
  employeeId: string;
  employeeRole?: string | null;
  enrollments: TrainingEnrollment[];
  activeSuspensionCount?: number;
  isManagerDirectEnroll?: boolean;
  now?: Date;
}

export interface CanEnrollResult {
  allowed: boolean;
  code?:
    | 'TRAINING_CLOSED'
    | 'ALREADY_ENROLLED'
    | 'NO_SEATS'
    | 'WINDOW_NOT_OPEN'
    | 'WINDOW_CLOSED'
    | 'CLASS_STARTED'
    | 'SUSPENDED_NO_SHOW';
  message?: string;
}

/**
 * Avalia elegibilidade de inscricao sem lista de espera, considerando
 * janela de 15 dias, teto de vagas, duplicidade e suspensao por No-Show.
 */
export function canEnrollInTraining({
  training,
  employeeId,
  enrollments,
  activeSuspensionCount = 0,
  isManagerDirectEnroll = false,
  now = new Date(),
}: CanEnrollParams): CanEnrollResult {
  if (!training.active || training.status === 'cancelado' || training.status === 'encerrado') {
    return {
      allowed: false,
      code: 'TRAINING_CLOSED',
      message: 'Este treinamento já foi encerrado ou cancelado.',
    };
  }

  const existing = enrollments.find(
    (e) => e.trainingId === training.id && e.employeeId === employeeId && OCCUPIED_SEAT_STATUSES.has(e.status)
  );
  if (existing) {
    return {
      allowed: false,
      code: 'ALREADY_ENROLLED',
      message: 'Colaborador já possui inscrição registrada nesta turma.',
    };
  }

  const { isFull } = computeRemainingSeats(training, enrollments);
  if (isFull) {
    return {
      allowed: false,
      code: 'NO_SEATS',
      message: 'Vagas esgotadas para este treinamento (não há lista de espera).',
    };
  }

  if (!isManagerDirectEnroll) {
    const windowCheck = isEnrollmentWindowOpen(training, now);
    if (!windowCheck.open) {
      if (windowCheck.reason === 'not_started') {
        return {
          allowed: false,
          code: 'WINDOW_NOT_OPEN',
          message: 'O período de inscrições para esta turma ainda não começou.',
        };
      }
      if (windowCheck.reason === 'class_started') {
        return {
          allowed: false,
          code: 'CLASS_STARTED',
          message: 'As inscrições foram encerradas porque o treinamento já iniciou.',
        };
      }
      return {
        allowed: false,
        code: 'WINDOW_CLOSED',
        message: 'A janela de inscrições deste treinamento foi encerrada.',
      };
    }

    if (activeSuspensionCount > 0 && !training.isMandatory) {
      return {
        allowed: false,
        code: 'SUSPENDED_NO_SHOW',
        message: `Inscrição suspensa por No-Show anterior (${activeSuspensionCount} treinamento(s) bloqueado(s)). Cursos obrigatórios permanecem liberados.`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Exige justificativa objetiva do lider ao reprovar uma inscricao.
 */
export function validateLeaderDecision(
  decision: 'confirmado' | 'reprovado',
  justification?: string | null
): { valid: boolean; message?: string } {
  if (decision === 'confirmado') {
    return { valid: true };
  }

  const clean = String(justification || '').trim();
  if (clean.length < 5) {
    return {
      valid: false,
      message: 'Informe uma justificativa com pelo menos 5 caracteres ao reprovar a inscrição.',
    };
  }
  return { valid: true };
}

export function deriveTrainingStatus(
  training: Pick<Training, 'status' | 'endAt' | 'maxSeats'>,
  enrollments: Pick<TrainingEnrollment, 'status'>[],
  now: Date = new Date()
): TrainingStatus {
  if (training.status === 'cancelado') return 'cancelado';

  const endMs = new Date(training.endAt).getTime();
  if (training.status === 'encerrado' || (Number.isFinite(endMs) && now.getTime() >= endMs)) {
    return 'encerrado';
  }

  if (computeRemainingSeats(training, enrollments).isFull) {
    return 'lotado';
  }

  return 'aberto';
}

/**
 * Combina local/sala e endereco em uma unica string normalizada para persistencia em TAB_Treinamento."Des_Local" (limite 200 caracteres).
 */
export function composeTrainingLocation(
  place?: string | null,
  address?: string | null,
  maxLength = 200
): string | undefined {
  const cleanPlace = String(place || '').trim();
  const cleanAddress = String(address || '').trim();
  if (!cleanPlace && !cleanAddress) return undefined;

  let combined: string;
  if (cleanPlace && cleanAddress) {
    combined =
      cleanPlace.toLowerCase() === cleanAddress.toLowerCase()
        ? cleanPlace
        : `${cleanPlace} — ${cleanAddress}`;
  } else {
    combined = cleanPlace || cleanAddress;
  }

  return combined.slice(0, maxLength).trim() || undefined;
}
