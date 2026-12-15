import { describe, expect, it } from 'vitest';
import { Employee, Shift, TimeBankMovement, TimeOffRequest } from '@/types';
import {
  CLT_DAILY_OVERTIME_CAP_MIN,
  DEFAULT_TIME_BANK_EXPIRY_MONTHS,
  buildOvertimeHomologationTag,
  exceedsCltDailyOvertimeCap,
  parseOvertimeStatusFromNotes,
  resolveDefaultOvertimeDestination,
  resolveOvertimeRatePercent,
  stripOvertimeDecisionTags,
} from '@/shared/utils/overtimeUtils';
import { classifyShiftAttendance } from '@/shared/utils/attendanceAnalytics';
import {
  addMonthsToIsoDate,
  buildEffectiveTimeBankLedger,
  buildTimeBankCsv,
  calculateTimeOffDebitMinutes,
} from '../domain/overtimeTimeBankDomain';

const baseEmployees: Employee[] = [
  {
    id: 'emp-clt-1',
    name: 'Ana Pereira',
    role: 'Operadora',
    department: 'Operações',
    avatar: '',
    email: 'ana@empresa.com',
    phone: '(11) 99999-1001',
    standardHoursPerWeek: 44,
    contractType: 'CLT',
    registrationId: 'PNT-101',
    overtimePolicy: 'hibrido',
    timeBankExpiryMonths: 6,
  },
  {
    id: 'emp-clt-2',
    name: 'Carlos Souza',
    role: 'Analista',
    department: 'Tecnologia',
    avatar: '',
    email: 'carlos@empresa.com',
    phone: '(11) 99999-1002',
    standardHoursPerWeek: 40,
    contractType: 'CLT',
    registrationId: 'PNT-102',
    overtimePolicy: 'banco_horas',
    timeBankExpiryMonths: 6,
  },
  {
    id: 'emp-pj-1',
    name: 'Marina Costa',
    role: 'Consultora',
    department: 'Tecnologia',
    avatar: '',
    email: 'marina@empresa.com',
    phone: '(11) 99999-1003',
    standardHoursPerWeek: 40,
    contractType: 'PJ',
    registrationId: 'PJ-201',
  },
];

function makeShift(overrides: Partial<Shift> = {}): Shift {
  return {
    id: 'shift-1',
    employeeId: 'emp-clt-1',
    date: '2026-12-14', // Segunda-feira
    startTime: '08:00',
    endTime: '17:00',
    breakMinutes: 60, // 8h = 480min previstos
    status: 'published',
    attendanceStatus: 'present',
    type: 'regular',
    checkInTime: '08:00',
    checkOutTime: '17:00',
    ...overrides,
  };
}

describe('overtimeUtils helpers', () => {
  it('resolve percentual de hora extra CLT (50% dia útil, 100% domingo ou feriado)', () => {
    expect(CLT_DAILY_OVERTIME_CAP_MIN).toBe(120);
    expect(DEFAULT_TIME_BANK_EXPIRY_MONTHS).toBe(6);
    expect(resolveOvertimeRatePercent('2026-12-14')).toBe(50); // Segunda
    expect(resolveOvertimeRatePercent('2026-12-19')).toBe(50); // Sábado
    expect(resolveOvertimeRatePercent('2026-12-13')).toBe(100); // Domingo
    expect(resolveOvertimeRatePercent('2026-12-14', true)).toBe(100); // Feriado
  });

  it('resolve destino padrão conforme política e dia da semana', () => {
    expect(resolveDefaultOvertimeDestination('2026-12-14', 'hibrido')).toBe('banco_horas');
    expect(resolveDefaultOvertimeDestination('2026-12-13', 'hibrido')).toBe('banco_horas');
    expect(resolveDefaultOvertimeDestination('2026-12-14', 'pagamento')).toBe('pagamento_50');
    expect(resolveDefaultOvertimeDestination('2026-12-13', 'pagamento')).toBe('pagamento_100');
    expect(resolveDefaultOvertimeDestination('2026-12-13', 'banco_horas')).toBe('banco_horas');
  });

  it('detecta corretamente limite diário CLT Art. 59 (> 120 min)', () => {
    expect(exceedsCltDailyOvertimeCap(120)).toBe(false);
    expect(exceedsCltDailyOvertimeCap(121)).toBe(true);
  });

  it('interpreta tags novas e legadas em parseOvertimeStatusFromNotes sem falsos positivos', () => {
    const tagBank = buildOvertimeHomologationTag('banco_horas');
    expect(tagBank).toBe('[HOMOLOGADO GESTOR: Hora Extra -> Banco de Horas]');
    expect(buildOvertimeHomologationTag('pagamento_50')).toBe('[HOMOLOGADO GESTOR: Hora Extra -> Folha 50%]');
    expect(buildOvertimeHomologationTag('pagamento_100')).toBe('[HOMOLOGADO GESTOR: Hora Extra -> Folha 100%]');

    const parsedNewBank = parseOvertimeStatusFromNotes(`Turno ok\n${tagBank}`);
    expect(parsedNewBank.isOvertimeHomologated).toBe(true);
    expect(parsedNewBank.destination).toBe('banco_horas');
    expect(parsedNewBank.isOvertimeAdjusted).toBe(false);

    // Compatibilidade com tag legada
    const parsedLegacy = parseOvertimeStatusFromNotes('[HOMOLOGADO GESTOR: Aprovado para Banco de Horas]');
    expect(parsedLegacy.isOvertimeHomologated).toBe(true);
    expect(parsedLegacy.destination).toBe('banco_horas');

    const parsedPayroll100 = parseOvertimeStatusFromNotes('[HOMOLOGADO GESTOR: Hora Extra -> Folha 100%]');
    expect(parsedPayroll100.isOvertimeHomologated).toBe(true);
    expect(parsedPayroll100.destination).toBe('pagamento_100');

    // Tags de atraso ou esquecimento de entrada NÃO podem marcar isOvertimeAdjusted
    const parsedDelayDebit = parseOvertimeStatusFromNotes('[AJUSTE GESTOR: Débito de Atraso Confirmado]');
    expect(parsedDelayDebit.isOvertimeAdjusted).toBe(false);

    const parsedEntryForget = parseOvertimeStatusFromNotes('[HOMOLOGADO GESTOR: Esquecimento de Entrada Homologado]');
    expect(parsedEntryForget.isForgetfulnessEntry).toBe(true);
    expect(parsedEntryForget.isForgetfulnessExit).toBe(false);
    expect(parsedEntryForget.isOvertimeAdjusted).toBe(false);

    const parsedExitForget = parseOvertimeStatusFromNotes('[HOMOLOGADO GESTOR: Esquecimento de Saída Homologado]');
    expect(parsedExitForget.isForgetfulnessExit).toBe(true);
    expect(parsedExitForget.isForgetfulnessEntry).toBe(false);

    expect(stripOvertimeDecisionTags(`Observação real\n${tagBank}`)).toBe('Observação real');
  });
});

describe('classifyShiftAttendance — fonte única de verdade de HE', () => {
  const nowRef = new Date(2026, 11, 20, 12, 0, 0);

  it('zera hora extra e limita effectiveWorkedMinutes no esquecimento de saída homologado sem apagar bruto', () => {
    const shift = makeShift({
      checkInTime: '08:00',
      checkOutTime: '22:00', // 14h - 1h pausa = 13h brutas (780 min) vs 480 min previstos
      notes: '[HOMOLOGADO GESTOR: Esquecimento de Saída Homologado]',
    });

    const classified = classifyShiftAttendance({
      shift,
      employee: baseEmployees[0],
      now: nowRef,
    });

    expect(classified.scheduledMinutes).toBe(480);
    expect(classified.rawWorkedMinutes).toBe(780);
    expect(classified.effectiveWorkedMinutes).toBe(480);
    expect(classified.overtimeMinutes).toBe(0);
    expect(classified.overtimeStatus).toBe('forgetfulness');
    expect(classified.exceedsDailyCltCap).toBe(false);
  });

  it('zera hora extra e limita effectiveWorkedMinutes quando gestor ajusta para horário normal', () => {
    const shift = makeShift({
      checkInTime: '08:00',
      checkOutTime: '19:30', // 150 min extra bruto
      notes: '[AJUSTE GESTOR: Ajustado para Horário Normal]',
    });

    const classified = classifyShiftAttendance({
      shift,
      employee: baseEmployees[0],
      now: nowRef,
    });

    expect(classified.rawWorkedMinutes).toBe(630);
    expect(classified.effectiveWorkedMinutes).toBe(480);
    expect(classified.overtimeMinutes).toBe(0);
    expect(classified.overtimeStatus).toBe('adjusted');
    expect(classified.isOvertimeAdjusted).toBe(true);
  });

  it('preserva hora extra real na saída mesmo havendo débito de atraso ou esquecimento de entrada na mesma nota', () => {
    const shiftWithEntryForget = makeShift({
      checkInTime: '08:00',
      checkOutTime: '18:30', // 90 min extra
      notes: '[HOMOLOGADO GESTOR: Esquecimento de Entrada Homologado]',
    });

    const c1 = classifyShiftAttendance({
      shift: shiftWithEntryForget,
      employee: baseEmployees[0],
      now: nowRef,
    });
    expect(c1.overtimeMinutes).toBe(90);
    expect(c1.overtimeStatus).toBe('pending');
    expect(c1.overtimePendingMinutes).toBe(90);

    const shiftWithDelayDebit = makeShift({
      id: 'shift-delay-he',
      checkInTime: '08:00',
      checkOutTime: '19:30', // 150 min extra
      notes: '[AJUSTE GESTOR: Débito de Atraso Confirmado]',
    });

    const c2 = classifyShiftAttendance({
      shift: shiftWithDelayDebit,
      employee: baseEmployees[0],
      now: nowRef,
    });
    expect(c2.overtimeMinutes).toBe(150);
    expect(c2.exceedsDailyCltCap).toBe(true);
  });

  it('compensa atraso na entrada com saída prorrogada antes de gerar saldo líquido positivo', () => {
    // 08:00 -> 17:00 (480 min previstos), entra 08:30 (-30), sai 17:30 (+30) => saldo líquido 0
    const shift = makeShift({
      checkInTime: '08:30',
      checkOutTime: '17:30',
    });

    const classified = classifyShiftAttendance({
      shift,
      employee: baseEmployees[0],
      now: nowRef,
    });

    expect(classified.effectiveWorkedMinutes).toBe(480);
    expect(classified.balanceMinutes).toBe(0);
    expect(classified.overtimeMinutes).toBe(0);
    expect(classified.overtimeStatus).toBe('none');
  });

  it('reconhece tag legada Aprovado para Banco de Horas e domingo 100%', () => {
    const legacyShift = makeShift({
      id: 'shift-legacy',
      checkInTime: '08:00',
      checkOutTime: '18:00', // +60 min
      notes: '[HOMOLOGADO GESTOR: Aprovado para Banco de Horas]',
    });

    const cLegacy = classifyShiftAttendance({
      shift: legacyShift,
      employee: baseEmployees[0],
      now: nowRef,
    });
    expect(cLegacy.overtimeStatus).toBe('homologated');
    expect(cLegacy.overtimeHomologatedMinutes).toBe(60);
    expect(cLegacy.overtimeDestination).toBe('banco_horas');
    expect(cLegacy.overtimeRatePercent).toBe(50);

    const sundayShift = makeShift({
      id: 'shift-sunday',
      date: '2026-12-13', // Domingo
      checkInTime: '08:00',
      checkOutTime: '19:00', // +120 min
      notes: buildOvertimeHomologationTag('pagamento_100'),
    });

    const cSunday = classifyShiftAttendance({
      shift: sundayShift,
      employee: baseEmployees[0],
      now: nowRef,
    });
    expect(cSunday.overtimeStatus).toBe('homologated');
    expect(cSunday.overtimeDestination).toBe('pagamento_100');
    expect(cSunday.overtimeRatePercent).toBe(100);
    expect(cSunday.overtimeHomologatedMinutes).toBe(120);
  });
});

describe('overtimeTimeBankDomain — ledger, vencimento FIFO, folga compensatória e CSV', () => {
  it('soma meses com clamp no fim do mês em addMonthsToIsoDate', () => {
    expect(addMonthsToIsoDate('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsToIsoDate('2026-06-15', 6)).toBe('2026-12-15');
    expect(addMonthsToIsoDate('2026-10-31', 6)).toBe('2027-04-30');
  });

  it('calcula débito de folga compensatória via turnos conflitantes ou fallback semanal', () => {
    const req: Pick<TimeOffRequest, 'date' | 'endDate' | 'daysCount'> = {
      date: '2026-12-16',
      endDate: '2026-12-16',
      daysCount: 1,
    };

    const conflictingShifts: Shift[] = [
      makeShift({ id: 's-conflict', date: '2026-12-16', startTime: '08:00', endTime: '17:00', breakMinutes: 60 }),
    ];

    expect(calculateTimeOffDebitMinutes(req, baseEmployees[0], conflictingShifts)).toBe(480);

    // Fallback sem turnos: 44h / 5 dias = 8h48 (528 min) ou 40h / 5 = 480 min
    expect(calculateTimeOffDebitMinutes(req, baseEmployees[1], [])).toBe(480);
  });

  it('deduplica movimentos persistidos, separa Folha 50%/100%, debita folga compensatória e calcula expiração FIFO', () => {
    const shifts: Shift[] = [
      // Turno já persistido no banco -> não deve duplicar com síntese
      makeShift({
        id: 'shift-persisted',
        employeeId: 'emp-clt-1',
        date: '2026-07-01', // Vence em 2027-01-01 (<= 30 dias de 2026-12-15!)
        checkInTime: '08:00',
        checkOutTime: '19:00', // +120 min
        notes: buildOvertimeHomologationTag('banco_horas'),
      }),
      // Turno antigo já expirado (síntese pura)
      makeShift({
        id: 'shift-expired',
        employeeId: 'emp-clt-1',
        date: '2026-05-01', // Vence em 2026-11-01 (< 2026-12-15)
        checkInTime: '08:00',
        checkOutTime: '18:00', // +60 min
        notes: buildOvertimeHomologationTag('banco_horas'),
      }),
      // Turno homologado direto para Folha 100% (não deve entrar no saldo do Banco)
      makeShift({
        id: 'shift-folha-100',
        employeeId: 'emp-clt-1',
        date: '2026-12-13',
        checkInTime: '08:00',
        checkOutTime: '19:00', // +120 min
        notes: buildOvertimeHomologationTag('pagamento_100'),
      }),
      // Turno homologado direto para Folha 50% (não deve entrar no saldo do Banco)
      makeShift({
        id: 'shift-folha-50',
        employeeId: 'emp-clt-2',
        date: '2026-12-14',
        checkInTime: '08:00',
        checkOutTime: '19:00', // +120 min
        notes: buildOvertimeHomologationTag('pagamento_50'),
      }),
    ];

    const persistedMovements: TimeBankMovement[] = [
      {
        id: 'mov-persisted-1',
        employeeId: 'emp-clt-1',
        shiftId: 'shift-persisted',
        referenceDate: '2026-07-01',
        type: 'credito_he',
        minutes: 120,
        destination: 'banco_horas',
        expiresAt: '2027-01-01',
      },
    ];

    const requests: TimeOffRequest[] = [
      {
        id: 'req-comp-1',
        employeeId: 'emp-clt-1',
        employeeName: 'Ana Pereira',
        employeeAvatar: '',
        type: 'time_off',
        timeOffType: 'folga_compensatoria',
        date: '2026-12-10',
        endDate: '2026-12-10',
        daysCount: 1,
        reason: 'Compensação Banco de Horas',
        status: 'approved',
        createdAt: '08/12/2026',
      },
    ];

    // Ana tem: +60 (expirado em 2026-11-01), +120 (vence em 2027-01-01), e folga compensatória (-528 min em 44h/sem)
    // Testemos também um caso com saldo positivo FIFO sem folga de dia inteiro para validar vencimento exato:
    const ledger = buildEffectiveTimeBankLedger({
      employees: baseEmployees,
      shifts,
      requests,
      persistedMovements,
      now: new Date(2026, 11, 15, 10, 0, 0),
    });

    // Todos os colaboradores recebem resumo estruturado (PJ com saldo zerado sem movimentos)
    expect(ledger.summaries.map((s) => s.employeeId)).toEqual(['emp-clt-1', 'emp-clt-2', 'emp-pj-1']);
    const pjSummary = ledger.summaries.find((s) => s.employeeId === 'emp-pj-1')!;
    expect(pjSummary.contractType).toBe('PJ');
    expect(pjSummary.balanceMinutes).toBe(0);

    const anaMovements = ledger.allMovements.filter((m) => m.employeeId === 'emp-clt-1');
    // Não pode ter duplicado shift-persisted
    expect(anaMovements.filter((m) => m.shiftId === 'shift-persisted')).toHaveLength(1);
    // Deve conter crédito expirado + crédito persistido + compensação de folga
    expect(anaMovements.some((m) => m.type === 'compensacao_folga' && m.minutes < 0)).toBe(true);

    const anaSummary = ledger.summaries.find((s) => s.employeeId === 'emp-clt-1')!;
    expect(anaSummary.payrollHe100Minutes).toBe(120);
    expect(anaSummary.payrollHe50Minutes).toBe(0);

    const carlosSummary = ledger.summaries.find((s) => s.employeeId === 'emp-clt-2')!;
    expect(carlosSummary.payrollHe50Minutes).toBe(120);
    expect(carlosSummary.balanceMinutes).toBe(0);

    // Agora validando FIFO puro sem compensação de dia inteiro:
    const fifoLedger = buildEffectiveTimeBankLedger({
      employees: [baseEmployees[1]],
      shifts: [
        makeShift({
          id: 'fifo-expired',
          employeeId: 'emp-clt-2',
          date: '2026-05-01', // vence 2026-11-01 (expirado)
          checkInTime: '08:00',
          checkOutTime: '19:00', // +120 min
          notes: buildOvertimeHomologationTag('banco_horas'),
        }),
        makeShift({
          id: 'fifo-expiring-soon',
          employeeId: 'emp-clt-2',
          date: '2026-07-05', // vence 2027-01-05 (<= 30 dias de 2026-12-15)
          checkInTime: '08:00',
          checkOutTime: '20:00', // +180 min
          notes: buildOvertimeHomologationTag('banco_horas'),
        }),
      ],
      persistedMovements: [
        {
          id: 'fifo-debit',
          employeeId: 'emp-clt-2',
          referenceDate: '2026-08-01',
          type: 'ajuste_manual',
          minutes: -150, // consome os 120 do lote expirado + 30 do lote que vence em 2027-01-05 -> restam 150!
        },
      ],
      now: new Date(2026, 11, 15, 10, 0, 0),
    });

    const carlosFifo = fifoLedger.summaries[0];
    expect(carlosFifo.balanceMinutes).toBe(150);
    expect(carlosFifo.expiredMinutes).toBe(0); // débito consumiu todo o lote antigo antes de vencer
    expect(carlosFifo.expiringSoonMinutes).toBe(150);
    expect(carlosFifo.nextExpiryDate).toBe('2027-01-05');
  });

  it('gera CSV consolidado e extrato individual com BOM UTF-8, sanitização contra fórmula e filtro por colaborador', () => {
    const ledger = buildEffectiveTimeBankLedger({
      employees: baseEmployees,
      shifts: [
        makeShift({
          id: 'csv-shift-1',
          employeeId: 'emp-clt-1',
          date: '2026-12-14',
          checkInTime: '08:00',
          checkOutTime: '19:00', // +120 min = 2,00 h
          notes: buildOvertimeHomologationTag('banco_horas'),
        }),
      ],
      persistedMovements: [
        {
          id: 'csv-mov-injection',
          employeeId: 'emp-clt-1',
          referenceDate: '2026-12-14',
          type: 'ajuste_manual',
          minutes: 30,
          reason: '=SUM(A1:A5) Bônus',
        },
      ],
      now: new Date(2026, 11, 15, 10, 0, 0),
    });

    const summaryCsv = buildTimeBankCsv({
      summaries: ledger.summaries,
      movements: ledger.allMovements,
      employees: baseEmployees,
      mode: 'summary',
      employeeId: 'emp-clt-1',
    });

    expect(summaryCsv.rowCount).toBe(1);
    expect(summaryCsv.csvContent.startsWith('\uFEFF')).toBe(true);
    expect(summaryCsv.csvContent).toContain(';');
    expect(summaryCsv.csvContent).toContain('Ana Pereira');
    expect(summaryCsv.csvContent).toContain('2,50'); // 150 min = 2,50h em formato brasileiro
    expect(summaryCsv.filename).toContain('ana-pereira');

    const statementCsv = buildTimeBankCsv({
      summaries: ledger.summaries,
      movements: ledger.allMovements,
      employees: baseEmployees,
      mode: 'statement',
      monthFilter: '2026-12',
      employeeId: 'emp-clt-1',
    });

    expect(statementCsv.rowCount).toBe(2);
    expect(statementCsv.csvContent.startsWith('\uFEFF')).toBe(true);
    // Proteção contra fórmula CSV injection (=SUM...)
    expect(statementCsv.csvContent).toContain("'=SUM(A1:A5) Bônus");
  });

  it('filtra corretamente HE Folha 50%, Folha 100% e HE Pendente por mês específico no CSV Consolidado', () => {
    const multiMonthLedger = buildEffectiveTimeBankLedger({
      employees: [baseEmployees[0]],
      shifts: [
        // Novembro 2026: +90m Folha 50%, +60m Folha 100%, +60m Pendente
        makeShift({
          id: 'nov-50',
          employeeId: 'emp-clt-1',
          date: '2026-11-20',
          checkInTime: '08:00',
          checkOutTime: '18:30', // +90 min = 01:30
          notes: buildOvertimeHomologationTag('pagamento_50'),
        }),
        makeShift({
          id: 'nov-100',
          employeeId: 'emp-clt-1',
          date: '2026-11-22', // Domingo
          checkInTime: '08:00',
          checkOutTime: '18:00', // +60 min = 01:00
          notes: buildOvertimeHomologationTag('pagamento_100'),
        }),
        makeShift({
          id: 'nov-pending',
          employeeId: 'emp-clt-1',
          date: '2026-11-23',
          checkInTime: '08:00',
          checkOutTime: '18:00', // +60 min = 01:00
        }),
        // Dezembro 2026: +60m Folha 50%, +120m Folha 100%, +30m Pendente
        makeShift({
          id: 'dec-50',
          employeeId: 'emp-clt-1',
          date: '2026-12-14',
          checkInTime: '08:00',
          checkOutTime: '18:00', // +60 min = 01:00
          notes: buildOvertimeHomologationTag('pagamento_50'),
        }),
        makeShift({
          id: 'dec-100',
          employeeId: 'emp-clt-1',
          date: '2026-12-13', // Domingo
          checkInTime: '08:00',
          checkOutTime: '19:00', // +120 min = 02:00
          notes: buildOvertimeHomologationTag('pagamento_100'),
        }),
        makeShift({
          id: 'dec-pending',
          employeeId: 'emp-clt-1',
          date: '2026-12-15',
          checkInTime: '08:00',
          checkOutTime: '17:30', // +30 min = 00:30
        }),
      ],
      now: new Date(2026, 11, 15, 10, 0, 0),
    });

    const decCsv = buildTimeBankCsv({
      summaries: multiMonthLedger.summaries,
      movements: multiMonthLedger.allMovements,
      employees: [baseEmployees[0]],
      mode: 'summary',
      monthFilter: '2026-12',
    });
    const decCols = decCsv.csvContent.split('\r\n')[1].split(';');
    expect(decCols[11]).toBe('"1h"'); // HE Folha 50% (somente dezembro)
    expect(decCols[12]).toBe('"2h"'); // HE Folha 100% (somente dezembro)
    expect(decCols[13]).toBe('"0h 30m"'); // HE Pendente (somente dezembro)

    const allCsv = buildTimeBankCsv({
      summaries: multiMonthLedger.summaries,
      movements: multiMonthLedger.allMovements,
      employees: [baseEmployees[0]],
      mode: 'summary',
      monthFilter: 'all',
    });
    const allCols = allCsv.csvContent.split('\r\n')[1].split(';');
    expect(allCols[11]).toBe('"2h 30m"'); // 90 + 60 = 150 min
    expect(allCols[12]).toBe('"3h"'); // 60 + 120 = 180 min
    expect(allCols[13]).toBe('"1h 30m"'); // 60 + 30 = 90 min
  });

  it('filtra CSV de Banco de Horas por regime contratual (CLT vs PJ) nos modos Consolidado e Extrato', () => {
    const mixedLedger = buildEffectiveTimeBankLedger({
      employees: baseEmployees,
      shifts: [
        makeShift({
          id: 'regime-clt',
          employeeId: 'emp-clt-1',
          date: '2026-12-14',
          checkInTime: '08:00',
          checkOutTime: '18:00', // +60 min
          notes: buildOvertimeHomologationTag('banco_horas'),
        }),
        makeShift({
          id: 'regime-pj',
          employeeId: 'emp-pj-1',
          date: '2026-12-14',
          checkInTime: '08:00',
          checkOutTime: '18:00', // +60 min
          notes: buildOvertimeHomologationTag('banco_horas'),
        }),
      ],
      now: new Date(2026, 11, 15, 10, 0, 0),
    });

    const cltSummary = buildTimeBankCsv({
      summaries: mixedLedger.summaries,
      movements: mixedLedger.allMovements,
      employees: baseEmployees,
      mode: 'summary',
      contractTypeFilter: 'CLT',
    });
    expect(cltSummary.rowCount).toBe(2); // emp-clt-1 e emp-clt-2
    expect(cltSummary.csvContent).toContain('Ana Pereira');
    expect(cltSummary.csvContent).toContain('Carlos Souza');
    expect(cltSummary.csvContent).not.toContain('Marina Costa');
    expect(cltSummary.filename).toContain('-clt');

    const pjSummary = buildTimeBankCsv({
      summaries: mixedLedger.summaries,
      movements: mixedLedger.allMovements,
      employees: baseEmployees,
      mode: 'summary',
      contractTypeFilter: 'PJ',
    });
    expect(pjSummary.rowCount).toBe(1);
    expect(pjSummary.csvContent).toContain('Marina Costa');
    expect(pjSummary.csvContent).not.toContain('Ana Pereira');
    expect(pjSummary.filename).toContain('-pj');

    const pjStatement = buildTimeBankCsv({
      summaries: mixedLedger.summaries,
      movements: mixedLedger.allMovements,
      employees: baseEmployees,
      mode: 'statement',
      contractTypeFilter: 'PJ',
    });
    expect(pjStatement.rowCount).toBe(1);
    expect(pjStatement.csvContent).toContain('Marina Costa');
    expect(pjStatement.csvContent).not.toContain('Ana Pereira');
    expect(pjStatement.filename).toContain('-pj');
  });
});
