import {
  calculateShiftDurationMinutes,
  calculatePunchDurationMinutes,
  formatMinutesToHoursString,
} from './dateUtils';

/**
 * Seleciona o turno ativo do dia quando há múltiplos turnos escalados na mesma data.
 */
export function selectActiveTodayShift<
  T extends { id: string; startTime?: string; checkInTime?: string; checkOutTime?: string }
>(todayShifts: T[], selectedShiftId?: string | null): T | undefined {
  if (!todayShifts.length) return undefined;
  if (selectedShiftId) {
    const chosen = todayShifts.find(s => s.id === selectedShiftId);
    if (chosen) return chosen;
  }
  const inProgress = todayShifts.find(s => Boolean(s.checkInTime) && !s.checkOutTime);
  if (inProgress) return inProgress;
  const uncompleted = todayShifts.find(s => !s.checkInTime || !s.checkOutTime);
  if (uncompleted) return uncompleted;
  return todayShifts[todayShifts.length - 1];
}

/**
 * Verifica se um texto de justificativa de esquecimento corresponde à direção da batida (entrada ou saída).
 */
export function isDirectionalForgetfulnessMatch(text: string, direction: 'entry' | 'exit'): boolean {
  const lower = (text || '').toLowerCase();
  const hasEntry = lower.includes('esquecimento de entrada');
  const hasExit = lower.includes('esquecimento de saída') || lower.includes('esquecimento de saida');
  if (!hasEntry && !hasExit) return true; // registros legados sem direção
  return direction === 'entry' ? hasEntry : hasExit;
}

export interface AttendanceReportResolutionInput {
  hasWorkedPunch: boolean;
  attendanceStatus?: string;
  notes?: string;
  isPast24h: boolean;
  justifications: Array<{ status?: string; reason?: string }>;
}

export interface AttendanceReportResolutionResult {
  status: 'Presente' | 'Atrasado' | 'Ausente' | 'Justificado' | 'Pendente';
  isDecisionPending: boolean;
  cleanObs: string;
}

/**
 * Identifica justificativas de desvio de horário (atraso, hora extra, esquecimento, entrada/saída antecipada),
 * diferenciando-as de atestados médicos ou abonos de falta integral.
 */
export function isTimeDeviationJustification(
  just?: { reason?: string; justificationType?: string } | null
): boolean {
  if (!just) return false;
  const jType = (just.justificationType || '').toLowerCase();
  if (['delay', 'early_entry', 'early_leave', 'overtime', 'forgetfulness'].includes(jType)) {
    return true;
  }
  const lower = (just.reason || '').toLowerCase();
  return (
    lower.includes('atraso') ||
    lower.includes('hora extra') ||
    lower.includes('[he') ||
    lower.includes('esquecimento') ||
    lower.includes('entrada antecipada') ||
    lower.includes('saída antecipada') ||
    lower.includes('saida antecipada')
  );
}

/**
 * Resolve o status e a observação concisa de um turno no Relatório de Presenças.
 * Garante que dias efetivamente trabalhados não sejam classificados como "Ausência abonada".
 */
export function resolveAttendanceReportStatusAndObs(
  input: AttendanceReportResolutionInput
): AttendanceReportResolutionResult {
  const { hasWorkedPunch, attendanceStatus, notes = '', isPast24h, justifications } = input;
  const statusMap: Record<string, AttendanceReportResolutionResult['status']> = {
    present: 'Presente',
    late: 'Atrasado',
    absent: 'Ausente',
    justified: 'Justificado',
    pending: 'Pendente',
  };

  const hasApprovedJust = justifications.some(j => j.status === 'approved');
  const pendingJust = justifications.find(j => j.status === 'pending');
  const hasRejectedJust = justifications.some(j => j.status === 'rejected');

  if (hasWorkedPunch) {
    const delayAbonado =
      notes.includes('[ABONO GESTOR: Atraso') ||
      notes.includes('Esquecimento de Entrada Homologado');
    const status: AttendanceReportResolutionResult['status'] =
      attendanceStatus === 'late' && !delayAbonado ? 'Atrasado' : 'Presente';

    let cleanObs = '';
    if (
      notes.includes('Débito de Atraso Confirmado') ||
      notes.includes('Saída Antecipada Não Abonada')
    ) {
      cleanObs = 'Débito confirmado';
    } else if (
      notes.includes('Esquecimento de Saída Não Aceito') ||
      notes.includes('Esquecimento de Entrada Não Aceito') ||
      notes.includes('Esquecimento Não Aceito')
    ) {
      cleanObs = 'Justificativa recusada';
    } else if (notes.includes('AJUSTE GESTOR')) {
      cleanObs = 'Ajustado p/ horário normal';
    } else if (notes.includes('HOMOLOGADO GESTOR') || notes.includes('ABONO GESTOR') || hasApprovedJust) {
      cleanObs = 'Homologado no banco';
    } else if (notes.includes('Esquecimento de Entrada')) {
      cleanObs = 'Esquecimento de entrada';
    } else if (notes.includes('Esquecimento de Saída') || notes.includes('Esquecimento de Saida')) {
      cleanObs = 'Esquecimento de saída';
    } else if (notes.includes('Esquecimento')) {
      cleanObs = 'Esquecimento de ponto';
    } else if (notes) {
      cleanObs = notes.replace(/\[.*?\]/g, '').trim() || notes;
    }

    return { status, isDecisionPending: false, cleanObs };
  }

  // Sem batida de ponto registrada
  if (attendanceStatus === 'justified' || hasApprovedJust) {
    return { status: 'Justificado', isDecisionPending: false, cleanObs: 'Ausência abonada' };
  }
  if (attendanceStatus === 'present' || attendanceStatus === 'late') {
    return { status: attendanceStatus === 'late' ? 'Atrasado' : 'Presente', isDecisionPending: false, cleanObs: '' };
  }
  if (justifications.length > 0) {
    if (pendingJust) {
      const status = isPast24h || attendanceStatus === 'absent' ? 'Ausente' : 'Pendente';
      const cleanObs = status === 'Ausente' ? `Justificativa: "${pendingJust?.reason || 'Em análise'}"` : '';
      return { status, isDecisionPending: true, cleanObs };
    }
    if (hasRejectedJust) {
      return { status: 'Ausente', isDecisionPending: false, cleanObs: 'Não bateu ponto' };
    }
  }
  if (isPast24h || attendanceStatus === 'absent') {
    return { status: 'Ausente', isDecisionPending: true, cleanObs: 'Não bateu ponto' };
  }

  return {
    status: statusMap[attendanceStatus || 'pending'] || 'Pendente',
    isDecisionPending: false,
    cleanObs: '',
  };
}

export interface ShiftAttendanceMetricsInput {
  startTime?: string;
  endTime?: string;
  breakMinutes?: number;
  checkInTime?: string;
  checkOutTime?: string;
  attendanceStatus?: string;
  notes?: string;
  isPast24h: boolean;
  justifications: Array<{ status?: string; reason?: string; justificationType?: string }>;
  toleranceMinutes?: number;
}

export interface ShiftAttendanceMetrics {
  status: AttendanceReportResolutionResult['status'];
  isDecisionPending: boolean;
  cleanObs: string;
  scheduledMinutes: number;
  workedMinutes: number;
  balanceMinutes: number;
  evaluatedForBalance: boolean;
  hoursFormatted: string;
  scheduledHoursFormatted: string;
  apuracaoSaldo: string;
  apuracaoKind: 'overtime' | 'deficit' | 'regular' | 'falta' | 'pending';
  isDelayAbonado: boolean;
  isAdjustedToNormal: boolean;
  isForgetfulnessHomologated: boolean;
}

/**
 * Motor único de apuração de ponto, jornada em minutos exatos, tolerância CLT (±10 min),
 * abonos, atestados e homologações de esquecimento/hora extra.
 */
export function computeShiftAttendanceMetrics(
  input: ShiftAttendanceMetricsInput
): ShiftAttendanceMetrics {
  const tolerance = input.toleranceMinutes ?? 10;
  const notes = input.notes || '';
  const scheduledMinutes = calculateShiftDurationMinutes(
    input.startTime,
    input.endTime,
    input.breakMinutes ?? 0
  );
  const scheduledHoursFormatted =
    scheduledMinutes > 0 ? formatMinutesToHoursString(scheduledMinutes) : '—';

  const hasCheckIn = Boolean(input.checkInTime);
  const hasCheckOut = Boolean(input.checkOutTime);
  const hasWorkedPunch = hasCheckIn || hasCheckOut;

  const { status, isDecisionPending, cleanObs } = resolveAttendanceReportStatusAndObs({
    hasWorkedPunch,
    attendanceStatus: input.attendanceStatus,
    notes,
    isPast24h: input.isPast24h,
    justifications: input.justifications,
  });

  const isForgetfulnessHomologated =
    notes.includes('Esquecimento de Saída Homologado') ||
    notes.includes('Esquecimento de Entrada Homologado') ||
    notes.includes('Horário Normal Ajustado') ||
    notes.includes('Esquecimento Homologado');

  const isOvertimeRejected =
    notes.includes('[AJUSTE GESTOR: Ajustado p/ Horário Normal]') ||
    notes.includes('Hora Extra Não Homologada') ||
    notes.includes('Entrada Antecipada Não Homologada');

  const isDelayAbonado =
    notes.includes('[ABONO GESTOR: Atraso') ||
    notes.includes('[ABONO GESTOR: Saída Antecipada') ||
    notes.includes('Esquecimento de Entrada Homologado');

  const isAdjustedToNormal = isForgetfulnessHomologated || isOvertimeRejected;

  // 1. Turno com entrada e saída completas
  if (hasCheckIn && hasCheckOut) {
    const rawWorkedMin = calculatePunchDurationMinutes(
      input.checkInTime,
      input.checkOutTime,
      input.breakMinutes ?? 0
    );
    let workedMinutes = rawWorkedMin;
    let balanceMinutes = scheduledMinutes > 0 ? workedMinutes - scheduledMinutes : 0;
    let apuracaoSaldo = 'Trabalhado';
    let apuracaoKind: ShiftAttendanceMetrics['apuracaoKind'] = 'regular';

    if (scheduledMinutes > 0) {
      if (isForgetfulnessHomologated) {
        workedMinutes = scheduledMinutes;
        balanceMinutes = 0;
        apuracaoSaldo = 'Regular (Ajustado)';
        apuracaoKind = 'regular';
      } else if (isOvertimeRejected && rawWorkedMin > scheduledMinutes) {
        workedMinutes = scheduledMinutes;
        balanceMinutes = 0;
        apuracaoSaldo = 'Regular (Ajustado)';
        apuracaoKind = 'regular';
      } else if (isDelayAbonado && rawWorkedMin < scheduledMinutes) {
        workedMinutes = scheduledMinutes;
        balanceMinutes = 0;
        apuracaoSaldo = 'Regular (Abonado)';
        apuracaoKind = 'regular';
      } else {
        balanceMinutes = workedMinutes - scheduledMinutes;
        if (balanceMinutes > tolerance) {
          apuracaoSaldo = `Hora Extra (+${formatMinutesToHoursString(balanceMinutes)})`;
          apuracaoKind = 'overtime';
        } else if (balanceMinutes < -tolerance) {
          apuracaoSaldo = `Déficit (-${formatMinutesToHoursString(Math.abs(balanceMinutes))})`;
          apuracaoKind = 'deficit';
        } else {
          apuracaoSaldo = 'Regular (No horário)';
          apuracaoKind = 'regular';
        }
      }
    }

    const hoursFormatted = workedMinutes === 0 ? '< 1m' : formatMinutesToHoursString(workedMinutes);
    return {
      status,
      isDecisionPending,
      cleanObs,
      scheduledMinutes,
      workedMinutes,
      balanceMinutes,
      evaluatedForBalance: true,
      hoursFormatted,
      scheduledHoursFormatted,
      apuracaoSaldo,
      apuracaoKind,
      isDelayAbonado,
      isAdjustedToNormal,
      isForgetfulnessHomologated,
    };
  }

  // 2. Somente entrada registrada (turno em andamento)
  if (hasCheckIn && !hasCheckOut) {
    return {
      status,
      isDecisionPending,
      cleanObs,
      scheduledMinutes,
      workedMinutes: 0,
      balanceMinutes: 0,
      evaluatedForBalance: false,
      hoursFormatted: 'Em andamento',
      scheduledHoursFormatted,
      apuracaoSaldo: 'Em andamento',
      apuracaoKind: 'pending',
      isDelayAbonado,
      isAdjustedToNormal,
      isForgetfulnessHomologated,
    };
  }

  // 2b. Somente saída registrada sem entrada (caso de esquecimento de entrada)
  if (!hasCheckIn && hasCheckOut) {
    if (isForgetfulnessHomologated && scheduledMinutes > 0) {
      return {
        status,
        isDecisionPending,
        cleanObs,
        scheduledMinutes,
        workedMinutes: scheduledMinutes,
        balanceMinutes: 0,
        evaluatedForBalance: true,
        hoursFormatted: scheduledHoursFormatted,
        scheduledHoursFormatted,
        apuracaoSaldo: 'Regular (Ajustado)',
        apuracaoKind: 'regular',
        isDelayAbonado,
        isAdjustedToNormal,
        isForgetfulnessHomologated,
      };
    }
    return {
      status,
      isDecisionPending,
      cleanObs,
      scheduledMinutes,
      workedMinutes: 0,
      balanceMinutes: 0,
      evaluatedForBalance: false,
      hoursFormatted: 'Batida incompleta',
      scheduledHoursFormatted,
      apuracaoSaldo: 'Sem entrada',
      apuracaoKind: 'pending',
      isDelayAbonado,
      isAdjustedToNormal,
      isForgetfulnessHomologated,
    };
  }

  // 3. Sem batidas, mas com atestado / ausência abonada
  if (status === 'Justificado') {
    return {
      status,
      isDecisionPending,
      cleanObs,
      scheduledMinutes,
      workedMinutes: scheduledMinutes,
      balanceMinutes: 0,
      evaluatedForBalance: true,
      hoursFormatted: scheduledMinutes > 0 ? `${scheduledHoursFormatted} (Abonado)` : 'Abonado',
      scheduledHoursFormatted,
      apuracaoSaldo: 'Abonado (Atestado)',
      apuracaoKind: 'regular',
      isDelayAbonado,
      isAdjustedToNormal,
      isForgetfulnessHomologated,
    };
  }

  // 4. Sem batidas e ainda pendente (turno futuro ou em aberto hoje)
  if (status === 'Pendente') {
    return {
      status,
      isDecisionPending,
      cleanObs,
      scheduledMinutes,
      workedMinutes: 0,
      balanceMinutes: 0,
      evaluatedForBalance: false,
      hoursFormatted: '—',
      scheduledHoursFormatted,
      apuracaoSaldo: 'Aguardando',
      apuracaoKind: 'pending',
      isDelayAbonado,
      isAdjustedToNormal,
      isForgetfulnessHomologated,
    };
  }

  // 5. Falta injustificada / atestado recusado / >24h sem registro
  if (status === 'Ausente') {
    return {
      status,
      isDecisionPending,
      cleanObs,
      scheduledMinutes,
      workedMinutes: 0,
      balanceMinutes: -scheduledMinutes,
      evaluatedForBalance: true,
      hoursFormatted: '0h',
      scheduledHoursFormatted,
      apuracaoSaldo: 'Falta (0h)',
      apuracaoKind: 'falta',
      isDelayAbonado,
      isAdjustedToNormal,
      isForgetfulnessHomologated,
    };
  }

  // 6. Presença/atraso manual sem horários de entrada/saída
  return {
    status,
    isDecisionPending,
    cleanObs,
    scheduledMinutes,
    workedMinutes: scheduledMinutes,
    balanceMinutes: 0,
    evaluatedForBalance: true,
    hoursFormatted: scheduledHoursFormatted,
    scheduledHoursFormatted,
    apuracaoSaldo: status === 'Atrasado' ? 'Regular (Manual / Atraso)' : 'Regular (Manual)',
    apuracaoKind: 'regular',
    isDelayAbonado,
    isAdjustedToNormal,
    isForgetfulnessHomologated,
  };
}

export interface ConsolidatedAttendanceSummary {
  totalShifts: number;
  presentCount: number;
  lateCount: number;
  justifiedCount: number;
  absentCount: number;
  pendingCount: number;
  assiduidadePct: number;
  absenteismoPct: number;
  scheduledMinutes: number;
  workedMinutes: number;
  balanceMinutes: number;
}

/**
 * Consolida múltiplos turnos já apurados em indicadores de assiduidade, absenteísmo e banco de horas.
 * Turnos pendentes ou em andamento não entram no somatório de horas previstas para evitar saldo negativo falso.
 */
export function consolidateAttendanceMetrics(
  items: Array<
    Pick<
      ShiftAttendanceMetrics,
      'status' | 'scheduledMinutes' | 'workedMinutes' | 'balanceMinutes' | 'evaluatedForBalance'
    >
  >
): ConsolidatedAttendanceSummary {
  let presentCount = 0;
  let lateCount = 0;
  let justifiedCount = 0;
  let absentCount = 0;
  let pendingCount = 0;
  let scheduledMinutes = 0;
  let workedMinutes = 0;
  let balanceMinutes = 0;

  for (const item of items) {
    if (item.status === 'Presente') presentCount++;
    else if (item.status === 'Atrasado') lateCount++;
    else if (item.status === 'Justificado') justifiedCount++;
    else if (item.status === 'Ausente') absentCount++;
    else pendingCount++;

    if (item.evaluatedForBalance) {
      scheduledMinutes += item.scheduledMinutes;
      workedMinutes += item.workedMinutes;
      balanceMinutes += item.balanceMinutes;
    }
  }

  const effectivePresent = presentCount + lateCount + justifiedCount;
  const evaluatedTotal = effectivePresent + absentCount;
  const assiduidadePct =
    evaluatedTotal > 0 ? Math.round((effectivePresent / evaluatedTotal) * 1000) / 10 : 100;
  const absenteismoPct =
    evaluatedTotal > 0 ? Math.round((absentCount / evaluatedTotal) * 1000) / 10 : 0;

  return {
    totalShifts: items.length,
    presentCount,
    lateCount,
    justifiedCount,
    absentCount,
    pendingCount,
    assiduidadePct,
    absenteismoPct,
    scheduledMinutes,
    workedMinutes,
    balanceMinutes,
  };
}
