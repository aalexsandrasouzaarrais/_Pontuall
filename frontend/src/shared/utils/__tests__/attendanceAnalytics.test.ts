import { describe, it, expect } from 'vitest';
import {
  calculateSafeDurationMinutes,
  calculateScheduledMinutes,
  calculateWorkedMinutes,
  classifyShiftAttendance,
  computeManagerAnalytics,
  resolveDateRangeFromPreset,
} from '@/shared/utils/attendanceAnalytics';
import {
  AbsenceJustification,
  Employee,
  PjDeliverableReport,
  Shift,
} from '@/types';

describe('calculateSafeDurationMinutes & worked/scheduled helpers', () => {
  it('never wraps short shifts < breakMinutes into +23h phantom duration', () => {
    expect(calculateSafeDurationMinutes('08:00', '08:45', 60)).toBe(0);
    expect(
      calculateSafeDurationMinutes('08:00', '08:45', 60, {
        onlySubtractBreakIfExceeds: true,
      })
    ).toBe(45);
    expect(
      calculateWorkedMinutes({
        checkInTime: '08:00',
        checkOutTime: '08:45',
        breakMinutes: 60,
      })
    ).toBe(45);
  });

  it('preserves 0 break minutes accurately for 4h shifts', () => {
    expect(
      calculateScheduledMinutes({
        startTime: '08:00',
        endTime: '12:00',
        breakMinutes: 0,
      })
    ).toBe(240);
  });

  it('computes overnight shift durations cleanly', () => {
    expect(
      calculateScheduledMinutes({
        startTime: '22:00',
        endTime: '06:00',
        breakMinutes: 60,
      })
    ).toBe(420);
  });
});

describe('classifyShiftAttendance', () => {
  const now = new Date(2026, 10, 20, 12, 0, 0); // 2026-11-20 12:00

  const baseShift: Shift = {
    id: 's-1',
    employeeId: 'e-1',
    date: '2026-11-18',
    startTime: '08:00',
    endTime: '17:00',
    breakMinutes: 60,
    status: 'published',
    attendanceStatus: 'pending',
    type: 'regular',
  };

  it('keeps future unpunched shifts as pending (never absent)', () => {
    const res = classifyShiftAttendance({
      shift: { ...baseShift, date: '2026-11-25' },
      now,
    });
    expect(res.category).toBe('pending');
    expect(res.statusLabel).toBe('Pendente');
  });

  it('flags past >24h unpunched shift as absent', () => {
    const res = classifyShiftAttendance({
      shift: { ...baseShift, date: '2026-11-18' },
      now,
    });
    expect(res.category).toBe('absent');
    expect(res.statusLabel).toBe('Ausente');
  });

  it('classifies unpunched shift with approved justification as justified', () => {
    const just: AbsenceJustification = {
      id: 'j-1',
      employeeId: 'e-1',
      employeeName: 'Ana',
      employeeAvatar: '',
      shiftId: 's-1',
      date: '2026-11-18',
      reason: 'Atestado médico',
      status: 'approved',
      submittedAt: '2026-11-18',
    };
    const res = classifyShiftAttendance({
      shift: { ...baseShift, attendanceStatus: 'justified' },
      justifications: [just],
      now,
    });
    expect(res.category).toBe('justified');
    expect(res.statusLabel).toBe('Justificado');
  });

  it('keeps worked day with approved delay justification as present (not justified absence)', () => {
    const just: AbsenceJustification = {
      id: 'j-2',
      employeeId: 'e-1',
      employeeName: 'Ana',
      employeeAvatar: '',
      shiftId: 's-1',
      date: '2026-11-18',
      reason: '[Atraso] Trânsito',
      status: 'approved',
      submittedAt: '2026-11-18',
    };
    const res = classifyShiftAttendance({
      shift: {
        ...baseShift,
        attendanceStatus: 'late',
        checkInTime: '08:25',
        checkOutTime: '17:00',
        notes: '[Atraso 25m] | [ABONO GESTOR: Atraso Abonado]',
      },
      justifications: [just],
      now,
    });
    expect(res.category).toBe('present');
    expect(res.lateMinutes).toBe(0);
  });
});

describe('computeManagerAnalytics', () => {
  const now = new Date(2026, 10, 20, 12, 0, 0); // 2026-11-20

  const employees: Employee[] = [
    {
      id: 'e-clt-1',
      name: 'Ana Silva',
      role: 'Analista',
      department: 'Operações',
      avatar: '',
      email: 'ana@empresa.com',
      phone: '',
      standardHoursPerWeek: 44,
      contractType: 'CLT',
    },
    {
      id: 'e-temp-1',
      name: 'Bruno Costa',
      role: 'Auxiliar',
      department: 'Logística',
      avatar: '',
      email: 'bruno@empresa.com',
      phone: '',
      standardHoursPerWeek: 44,
      contractType: 'TEMPORARIO',
      contractEndDate: '2026-11-28',
    },
    {
      id: 'e-pj-1',
      name: 'Carla Dev',
      role: 'Desenvolvedora PJ',
      department: 'Tecnologia',
      avatar: '',
      email: 'carla@empresa.com',
      phone: '',
      standardHoursPerWeek: 40,
      contractType: 'PJ',
      monthlyHoursQuota: 100,
      hourlyRate: 120,
    },
  ];

  const shifts: Shift[] = [
    // Ana: 2 faltas injustificadas no período atual
    {
      id: 'sh-1',
      employeeId: 'e-clt-1',
      date: '2026-11-10',
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      status: 'published',
      attendanceStatus: 'absent',
      type: 'regular',
    },
    {
      id: 'sh-2',
      employeeId: 'e-clt-1',
      date: '2026-11-12',
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      status: 'published',
      attendanceStatus: 'pending',
      type: 'regular',
    },
    // Ana: turno futuro não deve contar como falta
    {
      id: 'sh-future',
      employeeId: 'e-clt-1',
      date: '2026-11-26',
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      status: 'published',
      attendanceStatus: 'pending',
      type: 'regular',
    },
    // Ana: turno no período anterior (presente) para testar delta
    {
      id: 'sh-prev',
      employeeId: 'e-clt-1',
      date: '2026-10-15',
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      status: 'published',
      attendanceStatus: 'present',
      checkInTime: '08:00',
      checkOutTime: '17:00',
      type: 'regular',
    },
    // Bruno: 1 atraso fora do GPS + 1 atestado abonado
    {
      id: 'sh-3',
      employeeId: 'e-temp-1',
      date: '2026-11-16', // Segunda-feira
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      status: 'published',
      attendanceStatus: 'late',
      checkInTime: '08:30',
      checkOutTime: '17:00',
      checkInLocation: {
        latitude: -23.5,
        longitude: -46.6,
        address: 'Rua X',
        gpsValidated: false,
      },
      type: 'regular',
    },
    {
      id: 'sh-4',
      employeeId: 'e-temp-1',
      date: '2026-11-17',
      startTime: '08:00',
      endTime: '17:00',
      breakMinutes: 60,
      status: 'published',
      attendanceStatus: 'justified',
      type: 'regular',
    },
  ];

  const pjReports: PjDeliverableReport[] = [
    {
      id: 'pj-1',
      employeeId: 'e-pj-1',
      period: 'Nov/2026',
      hoursWorked: 90,
      activitiesDescription: 'Sprint 1',
      status: 'approved',
      links: [],
      images: [],
      submittedAt: '2026-11-18T10:00:00Z',
      timesheetEntries: [
        {
          id: 't-1',
          date: '2026-11-15',
          project: 'Portal Cliente',
          costCenter: 'CC-TI-01',
          taskDescription: 'API Dashboard',
          startTime: '09:00',
          endTime: '18:00',
          breakMinutes: 60,
          durationHours: 90,
          status: 'approved',
        },
      ],
    },
  ];

  it('aggregates KPIs, deltas, weekday patterns, proactive alerts and PJ costs accurately', () => {
    const range = resolveDateRangeFromPreset('current_month', undefined, undefined, now);
    const result = computeManagerAnalytics({
      employees,
      shifts,
      pjReports,
      filters: {
        periodPreset: 'current_month',
        startDate: range.startDate,
        endDate: range.endDate,
        department: 'all',
        employeeId: 'all',
        contractType: 'all',
        occurrenceFocus: 'all',
      },
      now,
    });

    expect(result.kpis.unexcusedAbsences).toBe(2);
    expect(result.kpis.justifiedAbsences).toBe(1);
    expect(result.kpis.totalAbsences).toBe(3);
    expect(result.kpis.lateCount).toBe(1);
    expect(result.kpis.pendingShifts).toBe(1);
    expect(result.kpis.evaluatedShifts).toBe(4);
    expect(result.kpis.gpsOutsideCount).toBe(1);
    expect(result.kpis.deltas.totalAbsencesDiff).toBe(3); // 3 vs 0 no mês anterior

    // Segunda-feira (índice 0) deve ter 1 atraso
    expect(result.byWeekday[0].late).toBe(1);

    // Alertas proativos: reincidência Ana (2 faltas), contrato Bruno vencendo, cota PJ Carla 90%
    expect(result.alerts.some((a) => a.kind === 'recurrence_absence' && a.employeeId === 'e-clt-1')).toBe(true);
    expect(result.alerts.some((a) => a.kind === 'contract_expiring' && a.employeeId === 'e-temp-1')).toBe(true);
    expect(result.alerts.some((a) => a.kind === 'pj_quota' && a.employeeId === 'e-pj-1')).toBe(true);

    // PJ Summary
    expect(result.pjSummary.approvedHours).toBe(90);
    expect(result.pjSummary.estimatedApprovedCost).toBe(10800);
    expect(result.pjSummary.byProject[0].name).toBe('Portal Cliente');
  });

  it('applies department and occurrenceFocus cross-filters cleanly', () => {
    const range = resolveDateRangeFromPreset('current_month', undefined, undefined, now);
    const filtered = computeManagerAnalytics({
      employees,
      shifts,
      pjReports,
      filters: {
        periodPreset: 'current_month',
        startDate: range.startDate,
        endDate: range.endDate,
        department: 'Logística',
        employeeId: 'all',
        contractType: 'all',
        occurrenceFocus: 'gps_outside',
      },
      now,
    });

    expect(filtered.kpis.evaluatedShifts).toBe(2);
    expect(filtered.drilldownRows).toHaveLength(1);
    expect(filtered.drilldownRows[0].shift.id).toBe('sh-3');
  });
});
