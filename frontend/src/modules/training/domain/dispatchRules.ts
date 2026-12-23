import type {
  EnrollmentStatus,
  Training,
  TrainingEnrollment,
} from '../types/training';
import type {
  DispatchEligibility,
  TrainingDispatchCopy,
} from '../types/trainingDispatchAnalytics';

export const DEFAULT_TRAINING_APP_URL = 'https://pontuall.vercel.app';
const VERCEL_PREVIEW_HOST_REGEX = /-git-[a-z0-9-]+\.vercel\.app$/i;
const LOCAL_HOST_REGEX = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\d+\.\d+\.\d+\.\d+)$/i;

/**
 * Normaliza a URL do card/link de treinamento para sempre apontar à aba de
 * treinamentos na produção principal, evitando links de preview (ex.: develop) ou localhost.
 */
export function resolveTrainingAppUrl(rawUrl?: string | null): string {
  const fallback = `${DEFAULT_TRAINING_APP_URL}/?open=trainings`;
  if (typeof rawUrl !== 'string') return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return fallback;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallback;
    if (
      VERCEL_PREVIEW_HOST_REGEX.test(parsed.hostname) ||
      LOCAL_HOST_REGEX.test(parsed.hostname)
    ) {
      return fallback;
    }
    if (!parsed.searchParams.has('open')) {
      parsed.searchParams.set('open', 'trainings');
    }
    return parsed.toString();
  } catch {
    return fallback;
  }
}

export const SEAT_OCCUPYING_STATUSES: ReadonlySet<EnrollmentStatus> = new Set([
  'pendente_lider',
  'confirmado',
  'presente',
  'noshow',
]);

export function normalizeRoleText(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function singularizePtWord(word: string): string {
  if (word.endsWith('ais') && word.length > 4) {
    return `${word.slice(0, -3)}al`;
  }
  if (word.endsWith('es') && word.length > 4 && !word.endsWith('ses')) {
    return word.slice(0, -1);
  }
  if (word.endsWith('s') && word.length > 3) {
    return word.slice(0, -1);
  }
  return word;
}

function normalizeRoleStem(value?: string | null): string {
  const base = normalizeRoleText(value);
  if (!base) return '';
  return base
    .split(' ')
    .map(singularizePtWord)
    .join(' ');
}

/**
 * Compara o cargo do colaborador com os cargos obrigatorios da turma,
 * tratando acentos, caixa e variacoes singular/plural (ex.: Gerente de Filial / Gerentes de Filiais).
 */
export function matchesRequiredRole(
  employeeRole: string | undefined | null,
  mandatoryRoles: string[] | undefined | null
): boolean {
  if (!Array.isArray(mandatoryRoles) || mandatoryRoles.length === 0) return false;
  const normEmp = normalizeRoleText(employeeRole);
  if (!normEmp) return false;
  const stemEmp = normalizeRoleStem(employeeRole);

  return mandatoryRoles.some((target) => {
    const normTarget = normalizeRoleText(target);
    if (!normTarget) return false;
    const stemTarget = normalizeRoleStem(target);

    return (
      normEmp === normTarget ||
      normEmp.includes(normTarget) ||
      normTarget.includes(normEmp) ||
      (Boolean(stemEmp) &&
        Boolean(stemTarget) &&
        (stemEmp === stemTarget || stemEmp.includes(stemTarget) || stemTarget.includes(stemEmp)))
    );
  });
}

export function countOccupiedSeats(
  enrollments: ReadonlyArray<Pick<TrainingEnrollment, 'trainingId' | 'status'>>,
  trainingId: string
): number {
  let occupied = 0;
  for (const item of enrollments) {
    if (item.trainingId === trainingId && SEAT_OCCUPYING_STATUSES.has(item.status)) {
      occupied += 1;
    }
  }
  return occupied;
}

export function calculateRemainingSeats(
  training: Pick<Training, 'id' | 'maxSeats'>,
  enrollments: ReadonlyArray<Pick<TrainingEnrollment, 'trainingId' | 'status'>>,
  remainingSeatsOverride?: number
): number {
  const maxSeats = Math.max(0, Math.floor(Number(training.maxSeats) || 0));
  if (typeof remainingSeatsOverride === 'number' && Number.isFinite(remainingSeatsOverride)) {
    return Math.max(0, Math.min(maxSeats, Math.floor(remainingSeatsOverride)));
  }
  const occupied = countOccupiedSeats(enrollments, training.id);
  return Math.max(0, maxSeats - occupied);
}

export function isEnrollmentWindowOpen(
  training: Pick<Training, 'status' | 'active' | 'startAt' | 'enrollmentStartAt' | 'enrollmentEndAt'>,
  now: Date = new Date()
): boolean {
  if (!training.active || training.status !== 'aberto') {
    return false;
  }

  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) return false;

  const regStartMs = new Date(training.enrollmentStartAt).getTime();
  const regEndMs = new Date(training.enrollmentEndAt).getTime();
  const classStartMs = new Date(training.startAt).getTime();

  if (Number.isFinite(regStartMs) && nowMs < regStartMs) {
    return false;
  }
  if (Number.isFinite(regEndMs) && nowMs > regEndMs) {
    return false;
  }
  if (Number.isFinite(classStartMs) && nowMs >= classStartMs) {
    return false;
  }

  return true;
}

/**
 * Avalia se a divulgacao inicial e o botao "Re-enviar" podem ser acionados.
 * Trava automaticamente quando as vagas zeram, o prazo de 15 dias expira ou a turma encerra/cancela.
 */
export function evaluateDispatchEligibility(
  training: Pick<
    Training,
    'id' | 'maxSeats' | 'status' | 'active' | 'startAt' | 'enrollmentStartAt' | 'enrollmentEndAt'
  >,
  enrollments: ReadonlyArray<Pick<TrainingEnrollment, 'trainingId' | 'status'>>,
  now: Date = new Date(),
  remainingSeatsOverride?: number
): DispatchEligibility {
  const maxSeats = Math.max(0, Math.floor(Number(training.maxSeats) || 0));
  const remainingSeats = calculateRemainingSeats(training, enrollments, remainingSeatsOverride);
  const occupiedSeats =
    typeof remainingSeatsOverride === 'number' && Number.isFinite(remainingSeatsOverride)
      ? Math.max(0, maxSeats - remainingSeats)
      : countOccupiedSeats(enrollments, training.id);

  const nowMs = now.getTime();
  const classStartMs = new Date(training.startAt).getTime();
  const regStartMs = new Date(training.enrollmentStartAt).getTime();
  const regEndMs = new Date(training.enrollmentEndAt).getTime();

  const isClosedOrCanceled =
    !training.active ||
    training.status === 'cancelado' ||
    training.status === 'encerrado' ||
    (Number.isFinite(classStartMs) && Number.isFinite(nowMs) && nowMs >= classStartMs);

  const isSoldOut = remainingSeats <= 0 || training.status === 'lotado';
  const isBeforeWindow = Number.isFinite(regStartMs) && Number.isFinite(nowMs) && nowMs < regStartMs;
  const isAfterWindow = Number.isFinite(regEndMs) && Number.isFinite(nowMs) && nowMs > regEndMs;
  const isWindowOpen = isEnrollmentWindowOpen(training, now);

  const canDispatch = !isClosedOrCanceled && !isSoldOut && isWindowOpen;

  let lockReason: string | null = null;
  if (training.status === 'cancelado' || !training.active) {
    lockReason = 'Turma cancelada ou inativa.';
  } else if (training.status === 'encerrado') {
    lockReason = 'Turma encerrada.';
  } else if (Number.isFinite(classStartMs) && Number.isFinite(nowMs) && nowMs >= classStartMs) {
    lockReason = 'O treinamento já iniciou; inscrições encerradas.';
  } else if (isSoldOut) {
    lockReason = `Vagas esgotadas (${occupiedSeats}/${maxSeats}) — sem lista de espera.`;
  } else if (isAfterWindow) {
    lockReason = 'Prazo da janela de inscrição (15 dias) encerrado.';
  } else if (isBeforeWindow) {
    lockReason = 'A janela de inscrição de 15 dias ainda não foi aberta.';
  }

  return {
    trainingId: training.id,
    maxSeats,
    occupiedSeats,
    remainingSeats,
    isWindowOpen,
    isSoldOut,
    isClosedOrCanceled,
    canDispatch,
    canResend: canDispatch,
    lockBadgeLabel: canDispatch ? 'Vagas Abertas' : 'Turma Lotada / Encerrada',
    lockReason,
  };
}

function formatDateTimePtBr(iso?: string | null): string {
  if (!iso) return 'Data a definir';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Data a definir';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return dt.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function formatTimePtBr(iso?: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return dt.toISOString().slice(11, 16);
  }
}

function formatDatePtBr(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(dt);
  } catch {
    return dt.toISOString().slice(0, 10);
  }
}

/**
 * Monta textos padronizados para Chat, Push e E-mail contendo obrigatoriamente
 * o saldo exato de vagas restantes sem lista de espera e o prazo de encerramento.
 */
export function buildTrainingDispatchCopy(
  training: Training,
  eligibility: DispatchEligibility,
  appUrl?: string
): TrainingDispatchCopy {
  const modalityLabel =
    training.modality === 'meet_ao_vivo'
      ? 'Google Meet (Ao Vivo)'
      : `Presencial${training.location ? ` • ${training.location}` : ''}`;

  const startDateLabel = formatDatePtBr(training.startAt);
  const startTimeLabel = formatTimePtBr(training.startAt);
  const startLabel = formatDateTimePtBr(training.startAt);
  const endTimeLabel = formatTimePtBr(training.endAt);
  const regEndLabel = formatDatePtBr(training.enrollmentEndAt);

  const scheduleLine =
    startDateLabel !== '—'
      ? startTimeLabel
        ? `*Data:* ${startDateLabel} (${startTimeLabel}${endTimeLabel ? ` às ${endTimeLabel}` : ''})`
        : `*Data:* ${startDateLabel}`
      : `*Data:* ${startLabel}`;

  const seatsSummary =
    eligibility.remainingSeats === 1
      ? `Resta 1 de ${eligibility.maxSeats} vagas — sem lista de espera`
      : `Restam ${eligibility.remainingSeats} de ${eligibility.maxSeats} vagas — sem lista de espera`;

  const mandatoryLine = training.isMandatory
    ? `*Obrigatório:*${training.mandatoryRoles.length > 0 ? ` ${training.mandatoryRoles.join(', ')}` : ' Sim'}`
    : null;

  const cleanAppUrl = appUrl ? resolveTrainingAppUrl(appUrl) : '';

  const headline = `Treinamento: ${training.title}`;

  const lines = [
    `*Novo Treinamento*`,
    `*${training.title}*`,
    ``,
    scheduleLine,
    `*Modalidade:* ${modalityLabel}`,
    `*Vagas:* ${seatsSummary}`,
    `*Inscrições até:* ${regEndLabel}`,
    ...(mandatoryLine ? [mandatoryLine] : []),
    ...(training.description ? [``, training.description] : []),
    ...(cleanAppUrl ? [``, `*Inscreva-se no Pontual:*`, cleanAppUrl] : []),
  ];

  return {
    headline,
    chatCardText: lines.join('\n'),
    pushTitle: `Treinamento: ${training.title}`,
    pushBody: `${startLabel} • ${seatsSummary}. Prazo até ${regEndLabel}.`,
    emailSubject: `[Pontual] ${training.title} — ${seatsSummary}`,
    seatsSummary,
  };
}

/**
 * Resolve o timestamp (ms) de término do treinamento para expiração de avisos de ciência,
 * usando startAt como fallback caso endAt esteja ausente ou inválido.
 */
export function getTrainingExpirationMs(
  training: Pick<Training, 'startAt' | 'endAt'>
): number | null {
  const endMs = new Date(training.endAt).getTime();
  if (Number.isFinite(endMs)) {
    return endMs;
  }
  const startMs = new Date(training.startAt).getTime();
  if (Number.isFinite(startMs)) {
    return startMs;
  }
  return null;
}

/**
 * Indica se o treinamento já ultrapassou seu horário programado ou foi encerrado/cancelado.
 */
export function hasTrainingTimePassed(
  training: Pick<Training, 'status' | 'active' | 'startAt' | 'endAt'>,
  now: Date = new Date()
): boolean {
  if (!training.active || training.status === 'cancelado' || training.status === 'encerrado') {
    return true;
  }

  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) {
    return false;
  }

  const expirationMs = getTrainingExpirationMs(training);
  return expirationMs !== null && nowMs >= expirationMs;
}

/**
 * Regra única que determina se o aviso/botão "Confirmar ciência" deve ser exibido ao colaborador.
 */
export function isPendingAcknowledgmentVisible(
  training: Pick<Training, 'status' | 'active' | 'startAt' | 'endAt'> | null | undefined,
  enrollment: Pick<TrainingEnrollment, 'status' | 'employeeAcknowledged'> | null | undefined,
  now: Date = new Date()
): boolean {
  if (!training || !enrollment) {
    return false;
  }
  if (enrollment.employeeAcknowledged) {
    return false;
  }
  if (enrollment.status !== 'confirmado') {
    return false;
  }
  return !hasTrainingTimePassed(training, now);
}
