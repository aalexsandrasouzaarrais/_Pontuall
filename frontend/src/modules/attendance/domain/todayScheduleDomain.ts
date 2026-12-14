import type { Shift } from '@/types';
import { calculateShiftDurationHours, normalizeDateToISO } from '@/shared/utils/dateUtils';
import { selectActiveTodayShift } from '@/shared/utils/attendanceUtils';

export type TodayPunchState = 'no_shift' | 'awaiting_start' | 'in_progress' | 'completed';

export interface TodayShiftDisplay {
  startTime: string;
  endTime: string;
  durationHours: number;
  title: string;
}

export interface EmployeeScheduleSnapshot {
  publishedShifts: Shift[];
  todayShifts: Shift[];
  todayShift: Shift | undefined;
  hasTodayShift: boolean;
  nextUpcomingShift: Shift | undefined;
  punchState: TodayPunchState;
  statusLabel: string;
  canPunch: boolean;
}

const PLACEHOLDER_ADDRESSES = new Set([
  'endereço definido pelo gestor',
  'endereco definido pelo gestor',
  'trabalho remoto / domiciliar',
]);

/**
 * Consolida a escala publicada do colaborador para o dia atual, próximo turno futuro
 * e estado operacional do relógio de ponto sem fabricar turnos fictícios.
 */
export function resolveEmployeeScheduleSnapshot(params: {
  shifts: Shift[];
  employeeId: string;
  todayIso: string;
  selectedTodayShiftId?: string | null;
}): EmployeeScheduleSnapshot {
  const { shifts, employeeId, todayIso, selectedTodayShiftId } = params;

  const publishedShifts = (shifts || []).filter(
    s => s.employeeId === employeeId && s.status === 'published'
  );

  const todayShifts = publishedShifts
    .filter(s => normalizeDateToISO(s.date) === todayIso)
    .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));

  const todayShift = selectActiveTodayShift(todayShifts, selectedTodayShiftId);

  const nextUpcomingShift = publishedShifts
    .filter(s => {
      const iso = normalizeDateToISO(s.date);
      return Boolean(iso) && iso > todayIso;
    })
    .sort(
      (a, b) =>
        normalizeDateToISO(a.date).localeCompare(normalizeDateToISO(b.date)) ||
        (a.startTime || '').localeCompare(b.startTime || '')
    )[0];

  const hasTodayShift = Boolean(todayShift);

  let punchState: TodayPunchState = 'no_shift';
  if (todayShift) {
    if (todayShift.checkInTime && todayShift.checkOutTime) {
      punchState = 'completed';
    } else if (todayShift.checkInTime) {
      punchState = 'in_progress';
    } else {
      punchState = 'awaiting_start';
    }
  }

  const statusLabelMap: Record<TodayPunchState, string> = {
    no_shift: 'Sem escala hoje',
    completed: 'Jornada concluída',
    in_progress: 'Expediente em andamento',
    awaiting_start: 'Aguardando início',
  };

  return {
    publishedShifts,
    todayShifts,
    todayShift,
    hasTodayShift,
    nextUpcomingShift,
    punchState,
    statusLabel: statusLabelMap[punchState],
    canPunch: punchState === 'awaiting_start' || punchState === 'in_progress',
  };
}

/**
 * Resolve os dados de exibição do turno ativo de hoje.
 * Retorna null quando não existe turno publicado para hoje.
 */
export function resolveTodayShiftDisplay(todayShift: Shift | undefined): TodayShiftDisplay | null {
  if (!todayShift) return null;

  const startTime = todayShift.startTime || '--:--';
  const endTime = todayShift.endTime || '--:--';
  const durationHours =
    todayShift.startTime && todayShift.endTime
      ? calculateShiftDurationHours(todayShift.startTime, todayShift.endTime, todayShift.breakMinutes)
      : 0;

  return {
    startTime,
    endTime,
    durationHours,
    title: todayShift.title?.trim() || 'Turno Regular',
  };
}

/**
 * Monta a URL de rota no Google Maps apenas quando há turno ativo hoje, não é remoto
 * e existem coordenadas reais ou endereço físico válido (nunca placeholders genéricos).
 */
export function resolveTodayWorkplaceMapsUrl(params: {
  hasTodayShift: boolean;
  isRemote: boolean;
  latitude?: number;
  longitude?: number;
  address?: string;
}): string | null {
  if (!params.hasTodayShift || params.isRemote) return null;

  if (
    typeof params.latitude === 'number' &&
    typeof params.longitude === 'number' &&
    Number.isFinite(params.latitude) &&
    Number.isFinite(params.longitude) &&
    (params.latitude !== 0 || params.longitude !== 0)
  ) {
    return `https://www.google.com/maps/dir/?api=1&destination=${params.latitude},${params.longitude}`;
  }

  const cleanAddress = (params.address || '').trim();
  if (cleanAddress && !PLACEHOLDER_ADDRESSES.has(cleanAddress.toLowerCase())) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(cleanAddress)}`;
  }

  return null;
}
