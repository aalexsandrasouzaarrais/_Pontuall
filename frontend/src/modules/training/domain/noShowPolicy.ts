import { TrainingPenalty } from '../types/training';

export const DEFAULT_JUSTIFICATION_MIN_LENGTH = 5;

/**
 * Permite cancelamento sem penalidade apenas enquanto o treinamento nao iniciou.
 */
export function canCancelWithoutPenalty(
  trainingStartIso: string,
  now: Date = new Date()
): { allowed: boolean; reason?: string } {
  const startMs = new Date(trainingStartIso).getTime();
  if (!Number.isFinite(startMs)) {
    return { allowed: false, reason: 'Data de início do treinamento inválida.' };
  }

  if (now.getTime() >= startMs) {
    return {
      allowed: false,
      reason: 'O prazo de justificativa antecipada encerrou porque o treinamento já foi iniciado.',
    };
  }

  return { allowed: true };
}

export function validateEarlyCancellation(
  trainingStartIso: string,
  justification?: string | null,
  now: Date = new Date()
): { valid: boolean; message?: string } {
  const timing = canCancelWithoutPenalty(trainingStartIso, now);
  if (!timing.allowed) {
    return { valid: false, message: timing.reason };
  }

  const clean = String(justification || '').trim();
  if (clean.length < DEFAULT_JUSTIFICATION_MIN_LENGTH) {
    return {
      valid: false,
      message: 'Informe uma justificativa antecipada com pelo menos 5 caracteres para liberar a vaga.',
    };
  }

  return { valid: true };
}

/**
 * Regra progressiva de suspensao por No-Show sem justificativa antecipada:
 * 1a falta -> 1 treinamento suspenso;
 * 2a falta -> 2 treinamentos suspensos;
 * Na falta -> N treinamentos suspensos.
 */
export function calculateProgressiveSuspension(previousNoShowCount: number): {
  newTotalNoShows: number;
  addedSuspensions: number;
} {
  const safePrev = Number.isFinite(previousNoShowCount) ? Math.max(0, Math.floor(previousNoShowCount)) : 0;
  const newTotalNoShows = safePrev + 1;
  return {
    newTotalNoShows,
    addedSuspensions: newTotalNoShows,
  };
}

export function getActiveSuspensionSummary(
  employeeId: string,
  penalties: TrainingPenalty[]
): {
  totalNoShows: number;
  remainingBlockedTrainings: number;
  isSuspended: boolean;
  latestPenalty: TrainingPenalty | null;
} {
  const employeePenalties = (penalties || [])
    .filter((p) => p.employeeId === employeeId)
    .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());

  const latestPenalty = employeePenalties[0] || null;
  if (!latestPenalty) {
    return {
      totalNoShows: 0,
      remainingBlockedTrainings: 0,
      isSuspended: false,
      latestPenalty: null,
    };
  }

  const remainingBlockedTrainings = Math.max(0, Number(latestPenalty.remainingBlockedTrainings) || 0);
  return {
    totalNoShows: Math.max(0, Number(latestPenalty.accumulatedNoShows) || 0),
    remainingBlockedTrainings,
    isSuspended: remainingBlockedTrainings > 0,
    latestPenalty,
  };
}

export function buildNoShowPenaltyRecord(params: {
  id: string;
  companyId: string;
  employeeId: string;
  originEnrollmentId?: string | null;
  existingPenalties: TrainingPenalty[];
  reason?: string;
  now?: Date;
}): TrainingPenalty {
  const current = getActiveSuspensionSummary(params.employeeId, params.existingPenalties);
  const { newTotalNoShows, addedSuspensions } = calculateProgressiveSuspension(current.totalNoShows);

  return {
    id: params.id,
    companyId: params.companyId,
    employeeId: params.employeeId,
    originEnrollmentId: params.originEnrollmentId ?? null,
    accumulatedNoShows: newTotalNoShows,
    remainingBlockedTrainings: current.remainingBlockedTrainings + addedSuspensions,
    reason:
      params.reason?.trim() ||
      `No-Show #${newTotalNoShows} sem justificativa antecipada (suspensão de ${addedSuspensions} treinamento(s)).`,
    recordedAt: (params.now || new Date()).toISOString(),
  };
}
