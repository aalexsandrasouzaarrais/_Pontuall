import { describe, it, expect } from 'vitest';
import {
  calculateShiftDurationMinutes,
  calculateShiftDurationHours,
  calculatePunchDurationMinutes,
  evaluatePunchTolerance,
  formatMinutesToHoursString,
  hoursToMinutes,
} from '@/shared/utils/dateUtils';
import {
  computeShiftAttendanceMetrics,
  consolidateAttendanceMetrics,
  isTimeDeviationJustification,
} from '@/shared/utils/attendanceUtils';
import { evaluateServerEntryTolerance } from '../../../../api/auth/_security.js';

describe('Cálculo exato de jornada e intervalo (Bugs 1 e 2)', () => {
  it('calcula minutos previstos exatos sem perda por arredondamento decimal', () => {
    expect(calculateShiftDurationMinutes('08:00', '17:00', 60)).toBe(480);
    expect(calculateShiftDurationMinutes('08:00', '16:20', 60)).toBe(440); // 7h 20m (antes virava 7.3h = 438m)
    expect(calculateShiftDurationMinutes('08:00', '12:15', 0)).toBe(255); // 4h 15m (antes virava 4.3h = 258m)
    expect(calculateShiftDurationMinutes('08:00', '17:48', 60)).toBe(528); // 8h 48m
    expect(calculateShiftDurationMinutes('22:00', '06:00', 60)).toBe(420); // Turno noturno 7h

    expect(formatMinutesToHoursString(440)).toBe('7h 20m');
    expect(formatMinutesToHoursString(255)).toBe('4h 15m');
    expect(calculateShiftDurationHours('08:00', '17:00', 60)).toBe(8);
    expect(hoursToMinutes(8)).toBe(480);
  });

  it('subtrai intervalo somente em turnos longos e evita erro de 23h 30m em batida curta', () => {
    // Turno completo de 9h brutas com 60m de intervalo -> 8h (480m)
    expect(calculatePunchDurationMinutes('08:00', '17:00', 60)).toBe(480);
    // Turno intermediário 08:00–14:15 com 15m de pausa -> 375 > 75 -> 360m (6h)
    expect(calculatePunchDurationMinutes('08:00', '14:15', 15)).toBe(360);
    // Batida curta de 30m em turno que prevê 60m de almoço -> NÃO vira 23h 30m (1410m) nem 0m
    expect(calculatePunchDurationMinutes('08:00', '08:30', 60)).toBe(30);
    // Batida de 1h30 ainda dentro de (break + 60 = 120m) -> não deduz almoço inexistente
    expect(calculatePunchDurationMinutes('08:00', '09:30', 60)).toBe(90);
    // Turno sem intervalo
    expect(calculatePunchDurationMinutes('08:00', '12:00', 0)).toBe(240);
    // Turno noturno cruzando meia-noite com intervalo e batida noturna curta
    expect(calculatePunchDurationMinutes('22:00', '06:00', 60)).toBe(420);
    expect(calculatePunchDurationMinutes('23:50', '00:20', 60)).toBe(30);
  });
});

describe('Tolerância CLT em turnos noturnos que cruzam a meia-noite (Bug 5)', () => {
  it('avalia virada circular 23:55 -> 00:02 e 00:05 -> 23:58 no cliente', () => {
    const afterMidnightOk = evaluatePunchTolerance('23:55', '00:02', 'entrada', 10);
    expect(afterMidnightOk.isOntime).toBe(true);
    expect(afterMidnightOk.isLate).toBe(false);
    expect(afterMidnightOk.isEarly).toBe(false);
    expect(afterMidnightOk.diffMinutes).toBe(7);

    const afterMidnightLate = evaluatePunchTolerance('23:55', '00:15', 'entrada', 10);
    expect(afterMidnightLate.isLate).toBe(true);
    expect(afterMidnightLate.isOntime).toBe(false);
    expect(afterMidnightLate.diffMinutes).toBe(20);

    const beforeMidnightOk = evaluatePunchTolerance('00:05', '23:58', 'entrada', 10);
    expect(beforeMidnightOk.isOntime).toBe(true);
    expect(beforeMidnightOk.isLate).toBe(false);
    expect(beforeMidnightOk.diffMinutes).toBe(7);

    const earlyLeaveBeforeMidnight = evaluatePunchTolerance('00:05', '23:40', 'saida', 10);
    expect(earlyLeaveBeforeMidnight.isEarlyLeave).toBe(true);
    expect(earlyLeaveBeforeMidnight.isOvertime).toBe(false);
    expect(earlyLeaveBeforeMidnight.diffMinutes).toBe(25);

    const overtimeAfterMidnight = evaluatePunchTolerance('23:55', '00:20', 'saida', 10);
    expect(overtimeAfterMidnight.isOvertime).toBe(true);
    expect(overtimeAfterMidnight.isEarlyLeave).toBe(false);
    expect(overtimeAfterMidnight.diffMinutes).toBe(25);
  });

  it('avalia tolerância circular no servidor (evaluateServerEntryTolerance)', () => {
    expect(evaluateServerEntryTolerance('23:50', '00:20', 10)).toBe('late');
    expect(evaluateServerEntryTolerance('23:55', '00:02', 10)).toBe('present');
    expect(evaluateServerEntryTolerance('00:05', '23:58', 10)).toBe('present');
    expect(evaluateServerEntryTolerance('08:00', '08:10', 10)).toBe('present');
    expect(evaluateServerEntryTolerance('08:00', '08:11', 10)).toBe('late');
  });
});

describe('Motor unificado de apuração de ponto e justificativas (Bugs 3, 4 e 6)', () => {
  it('apura turno normal, dentro da tolerância, hora extra e déficit em minutos exatos', () => {
    const exactBroken = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '16:20',
      breakMinutes: 60,
      checkInTime: '08:00',
      checkOutTime: '16:20',
      attendanceStatus: 'present',
      isPast24h: false,
      justifications: [],
    });
    expect(exactBroken.status).toBe('Presente');
    expect(exactBroken.scheduledMinutes).toBe(440);
    expect(exactBroken.workedMinutes).toBe(440);
    expect(exactBroken.balanceMinutes).toBe(0);
    expect(exactBroken.apuracaoKind).toBe('regular');
    expect(exactBroken.apuracaoSaldo).toBe('Regular (No horário)');

    const withinTolerance = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      checkInTime: '08:04',
      checkOutTime: '16:56',
      attendanceStatus: 'present',
      isPast24h: false,
      justifications: [],
    });
    expect(withinTolerance.workedMinutes).toBe(472);
    expect(withinTolerance.balanceMinutes).toBe(-8);
    expect(withinTolerance.apuracaoKind).toBe('regular');

    const overtime = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      checkInTime: '08:00',
      checkOutTime: '17:35',
      attendanceStatus: 'present',
      isPast24h: false,
      justifications: [],
    });
    expect(overtime.workedMinutes).toBe(515);
    expect(overtime.balanceMinutes).toBe(35);
    expect(overtime.apuracaoKind).toBe('overtime');
    expect(overtime.apuracaoSaldo).toBe('Hora Extra (+0h 35m)');

    const deficit = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      checkInTime: '08:30',
      checkOutTime: '17:00',
      attendanceStatus: 'late',
      isPast24h: false,
      justifications: [],
    });
    expect(deficit.status).toBe('Atrasado');
    expect(deficit.workedMinutes).toBe(450);
    expect(deficit.balanceMinutes).toBe(-30);
    expect(deficit.apuracaoKind).toBe('deficit');
    expect(deficit.apuracaoSaldo).toBe('Déficit (-0h 30m)');
  });

  it('trata corretamente atestado homologado, turno futuro pendente, em andamento e falta >24h', () => {
    const atestado = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      attendanceStatus: 'justified',
      isPast24h: true,
      justifications: [{ status: 'approved', reason: 'Atestado médico odontológico' }],
    });
    expect(atestado.status).toBe('Justificado');
    expect(atestado.workedMinutes).toBe(480);
    expect(atestado.balanceMinutes).toBe(0);
    expect(atestado.evaluatedForBalance).toBe(true);
    expect(atestado.hoursFormatted).toBe('8h (Abonado)');
    expect(atestado.apuracaoSaldo).toBe('Abonado (Atestado)');
    expect(atestado.apuracaoKind).toBe('regular');

    const futurePending = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      attendanceStatus: 'pending',
      isPast24h: false,
      justifications: [],
    });
    expect(futurePending.status).toBe('Pendente');
    expect(futurePending.workedMinutes).toBe(0);
    expect(futurePending.balanceMinutes).toBe(0);
    expect(futurePending.evaluatedForBalance).toBe(false);
    expect(futurePending.hoursFormatted).toBe('—');
    expect(futurePending.apuracaoSaldo).toBe('Aguardando');
    expect(futurePending.apuracaoKind).toBe('pending');

    const inProgress = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      checkInTime: '08:00',
      attendanceStatus: 'present',
      isPast24h: false,
      justifications: [],
    });
    expect(inProgress.status).toBe('Presente');
    expect(inProgress.workedMinutes).toBe(0);
    expect(inProgress.balanceMinutes).toBe(0);
    expect(inProgress.evaluatedForBalance).toBe(false);
    expect(inProgress.hoursFormatted).toBe('Em andamento');
    expect(inProgress.apuracaoKind).toBe('pending');

    const absent24h = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      attendanceStatus: 'pending',
      isPast24h: true,
      justifications: [],
    });
    expect(absent24h.status).toBe('Ausente');
    expect(absent24h.workedMinutes).toBe(0);
    expect(absent24h.balanceMinutes).toBe(-480);
    expect(absent24h.evaluatedForBalance).toBe(true);
    expect(absent24h.hoursFormatted).toBe('0h');
    expect(absent24h.apuracaoSaldo).toBe('Falta (0h)');
    expect(absent24h.apuracaoKind).toBe('falta');

    const rejectedAtestado = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      attendanceStatus: 'pending',
      isPast24h: false,
      justifications: [{ status: 'rejected', reason: 'Documento ilegível' }],
    });
    expect(rejectedAtestado.status).toBe('Ausente');
    expect(rejectedAtestado.workedMinutes).toBe(0);
    expect(rejectedAtestado.balanceMinutes).toBe(-480);
    expect(rejectedAtestado.apuracaoKind).toBe('falta');
  });

  it('aplica homologações e rejeições do gestor (esquecimento, abono de atraso e hora extra)', () => {
    const abonoAtraso = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      checkInTime: '08:35',
      checkOutTime: '17:00',
      attendanceStatus: 'late',
      notes: '[Atraso 35m] | [ABONO GESTOR: Atraso Abonado]',
      isPast24h: false,
      justifications: [{ status: 'approved', reason: 'Justificativa de atraso de 35 minutos' }],
    });
    expect(abonoAtraso.status).toBe('Presente');
    expect(abonoAtraso.isDelayAbonado).toBe(true);
    expect(abonoAtraso.workedMinutes).toBe(480);
    expect(abonoAtraso.balanceMinutes).toBe(0);
    expect(abonoAtraso.apuracaoSaldo).toBe('Regular (Abonado)');

    const atrasoRecusado = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      checkInTime: '08:35',
      checkOutTime: '17:00',
      attendanceStatus: 'late',
      notes: '[Atraso 35m] | [AJUSTE GESTOR: Débito de Atraso Confirmado]',
      isPast24h: false,
      justifications: [{ status: 'rejected', reason: 'Justificativa de atraso de 35 minutos' }],
    });
    expect(atrasoRecusado.status).toBe('Atrasado');
    expect(atrasoRecusado.isDelayAbonado).toBe(false);
    expect(atrasoRecusado.workedMinutes).toBe(445);
    expect(atrasoRecusado.balanceMinutes).toBe(-35);
    expect(atrasoRecusado.apuracaoKind).toBe('deficit');
    expect(atrasoRecusado.cleanObs).toBe('Débito confirmado');

    const esquecimentoHomologado = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      checkInTime: '08:00',
      checkOutTime: '18:30',
      attendanceStatus: 'present',
      notes: '[Esquecimento de Saída] | [HOMOLOGADO GESTOR: Esquecimento de Saída Homologado / Horário Normal Ajustado]',
      isPast24h: false,
      justifications: [{ status: 'approved', reason: '[Esquecimento de Saída]' }],
    });
    expect(esquecimentoHomologado.status).toBe('Presente');
    expect(esquecimentoHomologado.isAdjustedToNormal).toBe(true);
    expect(esquecimentoHomologado.workedMinutes).toBe(480);
    expect(esquecimentoHomologado.balanceMinutes).toBe(0);
    expect(esquecimentoHomologado.apuracaoSaldo).toBe('Regular (Ajustado)');

    const horaExtraAprovada = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      checkInTime: '08:00',
      checkOutTime: '18:30',
      attendanceStatus: 'present',
      notes: '[HE +90m] | [HOMOLOGADO GESTOR: Hora Extra Aprovada]',
      isPast24h: false,
      justifications: [{ status: 'approved', reason: 'Justificativa de hora extra (+90 min)' }],
    });
    expect(horaExtraAprovada.status).toBe('Presente');
    expect(horaExtraAprovada.workedMinutes).toBe(570);
    expect(horaExtraAprovada.balanceMinutes).toBe(90);
    expect(horaExtraAprovada.apuracaoKind).toBe('overtime');
    expect(horaExtraAprovada.apuracaoSaldo).toBe('Hora Extra (+1h 30m)');

    const horaExtraRecusada = computeShiftAttendanceMetrics({
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      checkInTime: '08:00',
      checkOutTime: '18:30',
      attendanceStatus: 'present',
      notes: '[HE +90m] | [AJUSTE GESTOR: Hora Extra Não Homologada]',
      isPast24h: false,
      justifications: [{ status: 'rejected', reason: 'Justificativa de hora extra (+90 min)' }],
    });
    expect(horaExtraRecusada.status).toBe('Presente');
    expect(horaExtraRecusada.isAdjustedToNormal).toBe(true);
    expect(horaExtraRecusada.workedMinutes).toBe(480);
    expect(horaExtraRecusada.balanceMinutes).toBe(0);
    expect(horaExtraRecusada.apuracaoSaldo).toBe('Regular (Ajustado)');
  });
});

describe('Classificação de desvios vs atestados e consolidação de relatório (Bugs 7 e 8)', () => {
  it('separa justificativas de desvio de horário dos atestados médicos de falta integral', () => {
    expect(isTimeDeviationJustification({ reason: 'Justificativa de atraso de 20 minutos' })).toBe(true);
    expect(isTimeDeviationJustification({ reason: 'Justificativa de hora extra (+60 min)' })).toBe(true);
    expect(isTimeDeviationJustification({ reason: '[Esquecimento de Saída] esqueci' })).toBe(true);
    expect(isTimeDeviationJustification({ reason: 'Entrada antecipada em 15 min' })).toBe(true);
    expect(isTimeDeviationJustification({ reason: 'Saida antecipada por motivo pessoal' })).toBe(true);
    expect(isTimeDeviationJustification({ justificationType: 'overtime', reason: 'Demanda urgente' })).toBe(true);
    expect(isTimeDeviationJustification({ justificationType: 'delay', reason: 'Trânsito' })).toBe(true);
    expect(isTimeDeviationJustification({ justificationType: 'forgetfulness', reason: 'Sistema fora' })).toBe(true);

    expect(isTimeDeviationJustification({ reason: 'Atestado médico odontológico' })).toBe(false);
    expect(isTimeDeviationJustification({ reason: 'Consulta médica de emergência' })).toBe(false);
    expect(isTimeDeviationJustification({ reason: 'Declaração de comparecimento' })).toBe(false);
  });

  it('consolida semana completa excluindo turnos futuros pendentes do saldo devedor', () => {
    const items = [
      // Seg: Presente normal com hora extra homologada (+60m)
      computeShiftAttendanceMetrics({
        startTime: '08:00',
        endTime: '17:00',
        breakMinutes: 60,
        checkInTime: '08:00',
        checkOutTime: '18:00',
        attendanceStatus: 'present',
        notes: '[HE +60m] | [HOMOLOGADO GESTOR: Hora Extra Aprovada]',
        isPast24h: false,
        justifications: [{ status: 'approved', reason: 'Hora extra (+60 min)' }],
      }),
      // Ter: Presente normal
      computeShiftAttendanceMetrics({
        startTime: '08:00',
        endTime: '17:00',
        breakMinutes: 60,
        checkInTime: '08:00',
        checkOutTime: '17:00',
        attendanceStatus: 'present',
        isPast24h: false,
        justifications: [],
      }),
      // Qua: Atestado médico homologado (8h abonadas)
      computeShiftAttendanceMetrics({
        startTime: '08:00',
        endTime: '17:00',
        breakMinutes: 60,
        attendanceStatus: 'justified',
        isPast24h: true,
        justifications: [{ status: 'approved', reason: 'Atestado médico' }],
      }),
      // Qui: Falta injustificada (-8h)
      computeShiftAttendanceMetrics({
        startTime: '08:00',
        endTime: '17:00',
        breakMinutes: 60,
        attendanceStatus: 'absent',
        isPast24h: true,
        justifications: [],
      }),
      // Sex: Turno futuro ainda pendente (não deve gerar saldo negativo)
      computeShiftAttendanceMetrics({
        startTime: '08:00',
        endTime: '17:00',
        breakMinutes: 60,
        attendanceStatus: 'pending',
        isPast24h: false,
        justifications: [],
      }),
    ];

    const summary = consolidateAttendanceMetrics(items);
    expect(summary.totalShifts).toBe(5);
    expect(summary.presentCount).toBe(2);
    expect(summary.lateCount).toBe(0);
    expect(summary.justifiedCount).toBe(1);
    expect(summary.absentCount).toBe(1);
    expect(summary.pendingCount).toBe(1);
    expect(summary.assiduidadePct).toBe(75);
    expect(summary.absenteismoPct).toBe(25);
    expect(summary.scheduledMinutes).toBe(1920); // 4 turnos avaliados x 480m
    expect(summary.workedMinutes).toBe(1500); // 540 + 480 + 480 + 0
    expect(summary.balanceMinutes).toBe(-420); // +60 - 480 = -420m (-7h)
  });
});
