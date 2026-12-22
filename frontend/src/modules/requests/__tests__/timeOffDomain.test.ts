import { describe, expect, it } from 'vitest';
import { Employee, Shift, TimeOffRequest } from '@/types';
import { checkTimeOffConflict } from '@/shared/utils/shiftValidation';
import { getTimeOffTypeMeta, isDateWithinTimeOffPeriod, TIME_OFF_TYPE_LIST } from '@/shared/utils/timeOffTypes';
import {
  addDaysToIsoDate,
  buildEmployeeFilenameSlug,
  buildTimeOffCsv,
  calculateInclusiveDays,
  countDaysInMonth,
  doesPeriodOverlapMonth,
  encodeLegacyTimeOffMeta,
  filterTimeOffRequestsForExport,
  findConflictingShiftsInPeriod,
  findDepartmentTimeOffConflicts,
  findOverlappingTimeOff,
  formatTimeOffPeriodBR,
  getApprovedTimeOffsForDate,
  listCoveredYearMonths,
  parseLegacyTimeOffMetaFromReason,
} from '../domain/timeOffDomain';

const sampleEmployees: Employee[] = [
  {
    id: 'emp-clt',
    name: 'Maria Silva',
    role: 'Analista',
    department: 'Operações',
    email: 'maria@empresa.com',
    phone: '(11) 99999-0001',
    avatar: '',
    registrationId: 'PNT-001',
    contractType: 'CLT',
    standardHoursPerWeek: 44,
  },
  {
    id: 'emp-pj',
    name: 'João Costa',
    role: 'Consultor',
    department: 'Tecnologia',
    email: 'joao@empresa.com',
    phone: '(11) 99999-0002',
    avatar: '',
    registrationId: 'PJ-002',
    contractType: 'PJ',
    standardHoursPerWeek: 40,
  },
];

const sampleRequests: TimeOffRequest[] = [
  {
    id: 'req-mat',
    employeeId: 'emp-clt',
    employeeName: 'Maria Silva',
    employeeAvatar: '',
    type: 'time_off',
    timeOffType: 'licenca_maternidade',
    date: '2026-11-15',
    endDate: '2027-03-14',
    daysCount: 120,
    reason: 'Licença maternidade CLT',
    managerNotes: 'Homologada pelo RH',
    documentName: 'certidao_nascimento.pdf',
    documentUrl: 'https://storage.example.com/certidao.pdf',
    status: 'approved',
    createdAt: '10/11/2026',
  },
  {
    id: 'req-pj-dayoff',
    employeeId: 'emp-pj',
    employeeName: 'João Costa',
    employeeAvatar: '',
    type: 'time_off',
    timeOffType: 'day_off',
    date: '2026-12-20',
    endDate: '2026-12-20',
    daysCount: 1,
    reason: '=CMD|calc (aniversário)',
    status: 'pending',
    createdAt: '14/12/2026',
  },
  {
    id: 'req-rejected',
    employeeId: 'emp-clt',
    employeeName: 'Maria Silva',
    employeeAvatar: '',
    type: 'time_off',
    timeOffType: 'ferias',
    date: '2026-12-01',
    endDate: '2026-12-10',
    daysCount: 10,
    reason: 'Pedido cancelado',
    status: 'rejected',
    createdAt: '01/11/2026',
  },
  {
    id: 'req-swap',
    employeeId: 'emp-clt',
    employeeName: 'Maria Silva',
    employeeAvatar: '',
    type: 'swap',
    date: '2026-12-05',
    reason: 'Troca pontual',
    status: 'approved',
    createdAt: '01/12/2026',
  },
];

describe('timeOffDomain & catálogo de folgas/licenças', () => {
  it('contém os 13 tipos previstos incluindo Day Off, Férias e Licença Maternidade', () => {
    const ids = TIME_OFF_TYPE_LIST.map((t) => t.id);
    expect(ids).toHaveLength(13);
    expect(ids).toContain('day_off');
    expect(ids).toContain('ferias');
    expect(ids).toContain('licenca_maternidade');
    expect(getTimeOffTypeMeta('licenca_maternidade').recommendsDocument).toBe(true);
    expect(getTimeOffTypeMeta('day_off').defaultDays).toBe(1);
  });

  it('calcula dias inclusivos corretamente em múltiplos meses e anos bissextos', () => {
    expect(calculateInclusiveDays('2026-12-15', '2026-12-15')).toBe(1);
    expect(calculateInclusiveDays('2026-12-15', undefined)).toBe(1);
    expect(calculateInclusiveDays('2026-12-15', '2026-12-29')).toBe(15);
    expect(calculateInclusiveDays('2026-11-15', '2027-03-14')).toBe(120);
    // Ano bissexto 2028 (29 dias em fev) vs 2027 (28 dias em fev)
    expect(calculateInclusiveDays('2028-02-28', '2028-03-01')).toBe(3);
    expect(calculateInclusiveDays('2027-02-28', '2027-03-01')).toBe(2);
    // Datas inválidas ou invertidas
    expect(calculateInclusiveDays('2026-12-20', '2026-12-19')).toBe(0);
    expect(calculateInclusiveDays('2026-02-31', '2026-03-02')).toBe(0);
  });

  it('calcula data final por atalho de duração inclusiva e formata período BR', () => {
    expect(addDaysToIsoDate('2026-12-01', 1)).toBe('2026-12-01');
    expect(addDaysToIsoDate('2026-12-01', 15)).toBe('2026-12-15');
    expect(addDaysToIsoDate('2026-11-15', 120)).toBe('2027-03-14');
    expect(formatTimeOffPeriodBR('2026-12-20', '2026-12-20')).toBe('20/12/2026 (1 dia)');
    expect(formatTimeOffPeriodBR('2026-11-15', '2027-03-14')).toBe('15/11/2026 a 14/03/2027 (120 dias)');
  });

  it('calcula sobreposição exata com meses de competência', () => {
    expect(doesPeriodOverlapMonth('2026-11-15', '2027-03-14', '2026-12')).toBe(true);
    expect(doesPeriodOverlapMonth('2026-11-15', '2027-03-14', '2027-04')).toBe(false);
    expect(countDaysInMonth('2026-11-15', '2027-03-14', '2026-11')).toBe(16);
    expect(countDaysInMonth('2026-11-15', '2027-03-14', '2026-12')).toBe(31);
    expect(countDaysInMonth('2026-11-15', '2027-03-14', '2027-02')).toBe(28);
    expect(countDaysInMonth('2026-11-15', '2027-03-14', '2027-03')).toBe(14);
    expect(listCoveredYearMonths('2026-11-15', '2027-03-14')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
    ]);
  });

  it('detecta turnos conflitantes e sobreposição de pedidos (ignorando recusados)', () => {
    const shifts: Shift[] = [
      { id: 's1', employeeId: 'emp-clt', date: '2026-11-14', startTime: '08:00', endTime: '17:00', breakMinutes: 60, status: 'published', attendanceStatus: 'pending', type: 'regular' },
      { id: 's2', employeeId: 'emp-clt', date: '2026-12-02', startTime: '08:00', endTime: '17:00', breakMinutes: 60, status: 'published', attendanceStatus: 'pending', type: 'regular' },
      { id: 's3', employeeId: 'emp-clt', date: '2027-01-10', startTime: '09:00', endTime: '18:00', breakMinutes: 60, status: 'published', attendanceStatus: 'pending', type: 'regular' },
      { id: 's4', employeeId: 'emp-pj', date: '2026-12-02', startTime: '09:00', endTime: '18:00', breakMinutes: 60, status: 'published', attendanceStatus: 'pending', type: 'regular' },
    ];

    const conflicts = findConflictingShiftsInPeriod('emp-clt', '2026-11-15', '2027-03-14', shifts);
    expect(conflicts.map((s) => s.id)).toEqual(['s2', 's3']);

    // Não conflita com req-rejected (recusada) nem consigo mesmo em edição
    expect(
      findOverlappingTimeOff({ employeeId: 'emp-clt', startDate: '2026-12-02', endDate: '2026-12-03' }, sampleRequests)?.id
    ).toBe('req-mat');
    expect(
      findOverlappingTimeOff({ id: 'req-mat', employeeId: 'emp-clt', startDate: '2026-11-15', endDate: '2027-03-14' }, sampleRequests)
    ).toBeNull();
    expect(
      findOverlappingTimeOff({ employeeId: 'emp-clt', startDate: '2027-04-01', endDate: '2027-04-05' }, sampleRequests)
    ).toBeNull();
  });

  it('preserva fallback legado no Des_Motivo e extrai metadados limpos', () => {
    const encoded = encodeLegacyTimeOffMeta('Descanso anual', 'ferias', '2027-01-20');
    expect(encoded).toBe('[TIPO_FOLGA:ferias] [FIM:2027-01-20] Descanso anual');
    expect(parseLegacyTimeOffMetaFromReason(encoded)).toEqual({
      timeOffType: 'ferias',
      endDate: '2027-01-20',
      cleanReason: 'Descanso anual',
    });
  });

  it('filtra por regime PJ/CLT, mês e tipo e gera CSV UTF-8 com separador ";" seguro contra Formula Injection', () => {
    const pjFiltered = filterTimeOffRequestsForExport(sampleRequests, sampleEmployees, {
      month: '2026-12',
      department: 'all',
      contractType: 'PJ',
      timeOffType: 'day_off',
      status: 'pending',
    });
    expect(pjFiltered.map((r) => r.id)).toEqual(['req-pj-dayoff']);

    const csv = buildTimeOffCsv(
      filterTimeOffRequestsForExport(sampleRequests, sampleEmployees, {
        month: '2026-12',
        department: 'all',
        contractType: 'all',
        timeOffType: 'all',
        status: 'all',
      }),
      sampleEmployees,
      '2026-12'
    );

    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines).toHaveLength(4); // 1 header + 3 time_off rows (swap excluído!)
    expect(lines[0].split(';')).toHaveLength(16);
    expect(lines.some((line) => line.includes('Licença Maternidade') && line.includes(';120;31;'))).toBe(true);
    expect(lines.some((line) => line.includes('PJ') && line.includes('"\'=CMD|calc (aniversário)"'))).toBe(true);
    expect(lines.some((line) => line.includes('Troca pontual'))).toBe(false);
  });

  it('checkTimeOffConflict bloqueia qualquer data dentro de um período aprovado e exibe o tipo específico', () => {
    expect(isDateWithinTimeOffPeriod('2027-01-15', '2026-11-15', '2027-03-14')).toBe(true);

    const conflict = checkTimeOffConflict('emp-clt', '2027-01-15', sampleRequests, []);
    expect(conflict).not.toBeNull();
    expect(conflict?.type).toBe('time_off');
    expect(conflict?.timeOffLabel).toBe('Licença Maternidade');
    expect(conflict?.message).toContain('Licença Maternidade APROVADA');
    expect(conflict?.message).toContain('15/11/2026 a 14/03/2027');

    // Data fora do período não gera conflito
    expect(checkTimeOffConflict('emp-clt', '2027-03-15', sampleRequests, [])).toBeNull();
  });

  it('filtra por colaborador específico e gera slug limpo para nome de arquivo', () => {
    const onlyMaria = filterTimeOffRequestsForExport(sampleRequests, sampleEmployees, {
      month: 'all',
      department: 'all',
      contractType: 'all',
      timeOffType: 'all',
      status: 'all',
      employeeId: 'emp-clt',
    });
    expect(onlyMaria.map((r) => r.id)).toEqual(['req-rejected', 'req-mat']);

    expect(buildEmployeeFilenameSlug('João Pedro Ávila / Operações')).toBe('joao-pedro-avila-operacoes');
    expect(buildEmployeeFilenameSlug('  Maria   Souza  ')).toBe('maria-souza');
    expect(buildEmployeeFilenameSlug(null)).toBe('');
  });

  it('detecta conflitos de férias/folga aprovadas no mesmo setor ignorando acentos, caixa, recusadas e o próprio colaborador', () => {
    const deptEmployees: Employee[] = [
      ...sampleEmployees,
      {
        id: 'emp-op-2',
        name: 'Carlos Mendes',
        role: 'Assistente',
        department: 'operacoes', // mesma área sem acento e minúsculo
        email: 'carlos@empresa.com',
        phone: '(11) 99999-0003',
        avatar: '',
        registrationId: 'PNT-003',
        contractType: 'CLT',
        standardHoursPerWeek: 44,
      },
      {
        id: 'emp-op-3',
        name: 'Ana Paula',
        role: 'Coordenadora',
        department: 'Operações',
        email: 'ana@empresa.com',
        phone: '(11) 99999-0004',
        avatar: '',
        registrationId: 'PNT-004',
        contractType: 'CLT',
        standardHoursPerWeek: 44,
      },
    ];

    const deptRequests: TimeOffRequest[] = [
      {
        id: 'req-maria-ferias',
        employeeId: 'emp-clt',
        employeeName: 'Maria Silva',
        employeeAvatar: '',
        type: 'time_off',
        timeOffType: 'ferias',
        date: '2027-01-04',
        endDate: '2027-01-18',
        daysCount: 15,
        reason: 'Férias anuais',
        status: 'approved',
        createdAt: '01/12/2026',
      },
      {
        id: 'req-ana-pending',
        employeeId: 'emp-op-3',
        employeeName: 'Ana Paula',
        employeeAvatar: '',
        type: 'time_off',
        timeOffType: 'ferias',
        date: '2027-01-10',
        endDate: '2027-01-20',
        daysCount: 11,
        reason: 'Ainda pendente (não deve gerar conflito)',
        status: 'pending',
        createdAt: '02/12/2026',
      },
      {
        id: 'req-joao-other-dept',
        employeeId: 'emp-pj',
        employeeName: 'João Costa',
        employeeAvatar: '',
        type: 'time_off',
        timeOffType: 'ferias',
        date: '2027-01-05',
        endDate: '2027-01-15',
        daysCount: 11,
        reason: 'Outro departamento (Tecnologia)',
        status: 'approved',
        createdAt: '02/12/2026',
      },
    ];

    const conflicts = findDepartmentTimeOffConflicts(
      {
        id: 'req-carlos-candidate',
        employeeId: 'emp-op-2',
        startDate: '2027-01-12',
        endDate: '2027-01-25',
      },
      deptRequests,
      deptEmployees
    );

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      employeeId: 'emp-clt',
      employeeName: 'Maria Silva',
      department: 'Operações',
      category: 'ferias',
      categoryLabel: 'Férias',
      overlapStart: '2027-01-12',
      overlapEnd: '2027-01-18',
      overlapDays: 7,
    });
    expect(conflicts[0].request.id).toBe('req-maria-ferias');

    // Não gera conflito com o próprio colaborador
    expect(
      findDepartmentTimeOffConflicts(
        {
          id: 'req-maria-other',
          employeeId: 'emp-clt',
          startDate: '2027-01-10',
          endDate: '2027-01-15',
        },
        deptRequests,
        deptEmployees
      )
    ).toEqual([]);
  });

  it('expande férias e folgas aprovadas para exibição no calendário por data, colaborador e metadado legado', () => {
    const legacyRequest: TimeOffRequest = {
      id: 'req-legacy-ferias',
      employeeId: 'emp-pj',
      employeeName: 'João Costa',
      employeeAvatar: '',
      type: 'time_off',
      date: '2027-02-01',
      reason: '[TIPO_FOLGA:ferias] [FIM:2027-02-05] Descanso programado',
      status: 'approved',
      createdAt: '10/01/2027',
    };

    const allRequests = [...sampleRequests, legacyRequest];

    // Dia dentro do período legado aprovado do João
    const onFeb03 = getApprovedTimeOffsForDate('2027-02-03', allRequests, {
      employeesById: new Map(sampleEmployees.map((emp) => [emp.id, emp])),
    });

    // Maria (licença maternidade 2026-11-15..2027-03-14) e João (férias legadas 2027-02-01..2027-02-05)
    expect(onFeb03.map((item) => item.id)).toEqual(['req-legacy-ferias', 'req-mat']);
    expect(onFeb03[0]).toMatchObject({
      employeeName: 'João Costa',
      category: 'ferias',
      categoryLabel: 'Férias',
      date: '2027-02-01',
      endDate: '2027-02-05',
      reason: 'Descanso programado',
    });

    // Filtro por colaborador específico retorna apenas o próprio
    const onlyJoao = getApprovedTimeOffsForDate('2027-02-03', allRequests, {
      employeeId: 'emp-pj',
    });
    expect(onlyJoao.map((item) => item.id)).toEqual(['req-legacy-ferias']);

    // Pedidos pendentes, recusados e trocas (swap) nunca aparecem
    const onDec20 = getApprovedTimeOffsForDate('2026-12-20', allRequests, {
      employeeId: 'emp-pj',
    });
    expect(onDec20).toEqual([]);
  });
});
