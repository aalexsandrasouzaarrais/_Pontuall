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

export interface WorkplaceIdentityLike {
  id?: string;
  name?: string | null;
  isRemote?: boolean | null;
}

/**
 * Indica se um local/posto representa um endereço físico elegível para treinamentos presenciais,
 * excluindo entradas remotas ou de Home Office.
 */
export function isPhysicalWorkplace(
  workplace: WorkplaceIdentityLike | null | undefined
): boolean {
  if (!workplace) return false;
  if (workplace.isRemote || workplace.id === 'wp-home-office') return false;

  const normName = normalizeRoleText(workplace.name);
  if (!normName) return false;
  if (normName.includes('home office') || normName.includes('remoto')) {
    return false;
  }

  return true;
}

/**
 * Filtra apenas locais físicos e remove duplicidades por ID ou nome normalizado, preservando a ordem.
 */
export function filterPhysicalWorkplaces<T extends WorkplaceIdentityLike>(
  workplaces: ReadonlyArray<T>
): T[] {
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const result: T[] = [];

  for (const wp of workplaces) {
    if (!isPhysicalWorkplace(wp)) continue;
    const cleanId = wp.id ? String(wp.id).trim() : '';
    const normName = normalizeRoleText(wp.name);

    if ((cleanId && seenIds.has(cleanId)) || seenNames.has(normName)) {
      continue;
    }

    if (cleanId) seenIds.add(cleanId);
    seenNames.add(normName);
    result.push(wp);
  }

  return result;
}

export const DEFAULT_RECENT_PAST_TRAININGS_LIMIT = 2;

export interface PartitionedTrainings<T> {
  inTime: T[];
  past: T[];
  recentPast: T[];
  main: T[];
  archivedPastCount: number;
}

function parseTimestampMs(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Determina se um treinamento já ultrapassou seu horário programado ou foi encerrado/cancelado/inativado.
 */
export function isTrainingPast(
  training: Pick<Training, 'status' | 'active' | 'startAt' | 'endAt'>,
  now: Date = new Date()
): boolean {
  if (!training.active || training.status === 'encerrado' || training.status === 'cancelado') {
    return true;
  }

  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) {
    return false;
  }

  const endMs = parseTimestampMs(training.endAt);
  if (endMs !== null) {
    return nowMs >= endMs;
  }

  const startMs = parseTimestampMs(training.startAt);
  if (startMs !== null) {
    return nowMs >= startMs;
  }

  return false;
}

function resolvePastRecencyMs(
  training: Pick<Training, 'status' | 'startAt' | 'endAt' | 'createdAt' | 'updatedAt'>,
  nowMs: number
): number {
  const endMs = parseTimestampMs(training.endAt);
  if (
    training.status === 'cancelado' &&
    endMs !== null &&
    Number.isFinite(nowMs) &&
    endMs > nowMs
  ) {
    return (
      parseTimestampMs(training.updatedAt) ??
      parseTimestampMs(training.createdAt) ??
      parseTimestampMs(training.startAt) ??
      0
    );
  }

  return (
    endMs ??
    parseTimestampMs(training.startAt) ??
    parseTimestampMs(training.createdAt) ??
    0
  );
}

/**
 * Separa os treinamentos entre os que ainda estão no prazo e o histórico,
 * mantendo na visão principal todos os no prazo + os `recentPastLimit` (padrão 2) passados mais recentes.
 */
export function partitionTrainingsForMainAndHistory<
  T extends Pick<Training, 'status' | 'active' | 'startAt' | 'endAt' | 'createdAt' | 'updatedAt'>
>(
  trainings: ReadonlyArray<T>,
  now: Date = new Date(),
  recentPastLimit: number = DEFAULT_RECENT_PAST_TRAININGS_LIMIT
): PartitionedTrainings<T> {
  const inTime: T[] = [];
  const past: T[] = [];

  for (const training of trainings) {
    if (isTrainingPast(training, now)) {
      past.push(training);
    } else {
      inTime.push(training);
    }
  }

  inTime.sort((a, b) => {
    const startDiff =
      (parseTimestampMs(a.startAt) ?? Number.MAX_SAFE_INTEGER) -
      (parseTimestampMs(b.startAt) ?? Number.MAX_SAFE_INTEGER);
    if (startDiff !== 0) return startDiff;
    return (
      (parseTimestampMs(a.endAt) ?? Number.MAX_SAFE_INTEGER) -
      (parseTimestampMs(b.endAt) ?? Number.MAX_SAFE_INTEGER)
    );
  });

  const nowMs = now.getTime();
  past.sort((a, b) => {
    const recencyDiff = resolvePastRecencyMs(b, nowMs) - resolvePastRecencyMs(a, nowMs);
    if (recencyDiff !== 0) return recencyDiff;

    const startDiff =
      (parseTimestampMs(b.startAt) ?? 0) - (parseTimestampMs(a.startAt) ?? 0);
    if (startDiff !== 0) return startDiff;

    return (
      (parseTimestampMs(b.createdAt) ?? 0) - (parseTimestampMs(a.createdAt) ?? 0)
    );
  });

  const safeLimit = Math.max(0, Math.floor(Number(recentPastLimit) || 0));
  const recentPast = past
    .filter((t) => t.active && t.status !== 'cancelado')
    .slice(0, safeLimit);
  const main = [...inTime, ...recentPast];
  const archivedPastCount = Math.max(0, past.length - recentPast.length);

  return {
    inTime,
    past,
    recentPast,
    main,
    archivedPastCount,
  };
}
