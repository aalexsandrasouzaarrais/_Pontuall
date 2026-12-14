import { describe, it, expect } from 'vitest';
import type { Employee } from '@/types';
import { sanitizeCsvCell } from '@/shared/utils/security';
import type {
  Training,
  TrainingDispatch,
  TrainingEnrollment,
  TrainingPenalty,
} from '../types/training';
import type { ManagerEmployeeLink } from '../types/trainingDispatchAnalytics';
import {
  buildTrainingDispatchCopy,
  evaluateDispatchEligibility,
  getTrainingExpirationMs,
  hasTrainingTimePassed,
  isPendingAcknowledgmentVisible,
  matchesRequiredRole,
} from '../domain/dispatchRules';
import {
  buildTrainingAnalyticsCsv,
  computeTrainingAnalytics,
} from '../domain/analyticsMetrics';

const baseEmployees: Employee[] = [
  {
    id: 'mgr-1',
    name: 'Mariana Gestora',
    role: 'Gerente de RH',
    department: 'Matriz',
    avatar: '',
    email: 'mariana@empresa.com',
    phone: '',
    standardHoursPerWeek: 44,
    roleType: 'rh',
  },
  {
    id: 'mgr-2',
    name: 'Carlos Líder',
    role: 'Coordenador Regional',
    department: 'Filial Sul',
    avatar: '',
    email: 'carlos@empresa.com',
    phone: '',
    standardHoursPerWeek: 44,
    roleType: 'gestor',
  },
  {
    id: 'emp-1',
    name: 'Ana Gerente Filial',
    role: 'Gerente de Filial',
    department: 'Filial Centro',
    avatar: '',
    email: 'ana@empresa.com',
    phone: '',
    standardHoursPerWeek: 44,
    managerIds: ['mgr-1'],
  },
  {
    id: 'emp-2',
    name: 'Bruno Gerente Filial',
    role: 'Gerentes de Filiais',
    department: 'Filial Sul',
    avatar: '',
    email: 'bruno@empresa.com',
    phone: '',
    standardHoursPerWeek: 44,
    managerIds: ['mgr-2'],
  },
  {
    id: 'emp-3',
    name: 'Carla Gerente Filial',
    role: 'Gerente de Filial',
    department: 'Filial Norte',
    avatar: '',
    email: 'carla@empresa.com',
    phone: '',
    standardHoursPerWeek: 44,
    managerIds: ['mgr-1'],
  },
  {
    id: 'emp-4',
    name: 'Diego Analista',
    role: 'Analista Operacional',
    department: 'Filial Centro',
    avatar: '',
    email: 'diego@empresa.com',
    phone: '',
    standardHoursPerWeek: 44,
    managerIds: ['mgr-1'],
  },
];

const managerLinks: ManagerEmployeeLink[] = [
  { managerId: 'mgr-1', employeeId: 'emp-1' },
  { managerId: 'mgr-2', employeeId: 'emp-2' },
  { managerId: 'mgr-1', employeeId: 'emp-3' },
  { managerId: 'mgr-1', employeeId: 'emp-4' },
];

describe('Regras de Divulgação Multicanal & Trava do Re-envio (Parte 2)', () => {
  const openTraining: Training = {
    id: 'trn-open',
    companyId: 'cmp-1',
    title: 'MoveOn Liderança Estratégica',
    program: 'MoveOn',
    modality: 'meet_ao_vivo',
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    startAt: '2026-12-20T14:00:00.000Z',
    endAt: '2026-12-20T16:00:00.000Z',
    enrollmentStartAt: '2026-12-01T00:00:00.000Z',
    enrollmentEndAt: '2026-12-16T23:59:59.000Z',
    maxSeats: 2,
    minAttendancePercent: 80,
    isMandatory: true,
    mandatoryRoles: ['Gerente de Filial'],
    status: 'aberto',
    active: true,
  };

  it('mantém Re-enviar ativo enquanto houver vagas abertas dentro da janela de 15 dias e exibe saldo sem lista de espera', () => {
    const enrollments: TrainingEnrollment[] = [
      {
        id: 'e1',
        companyId: 'cmp-1',
        trainingId: 'trn-open',
        employeeId: 'emp-1',
        status: 'confirmado',
        watchedMinutes: 0,
        watchedPercent: 0,
        employeeAcknowledged: true,
        enrolledAt: '2026-12-02T10:00:00.000Z',
      },
    ];

    const eligibility = evaluateDispatchEligibility(
      openTraining,
      enrollments,
      new Date('2026-12-05T12:00:00.000Z')
    );
    expect(eligibility.canDispatch).toBe(true);
    expect(eligibility.canResend).toBe(true);
    expect(eligibility.remainingSeats).toBe(1);
    expect(eligibility.occupiedSeats).toBe(1);
    expect(eligibility.lockBadgeLabel).toBe('Vagas Abertas');

    const copy = buildTrainingDispatchCopy(openTraining, eligibility, 'https://pontual.app');
    expect(copy.seatsSummary).toBe('Resta 1 de 2 vagas — sem lista de espera');
    expect(copy.chatCardText).toContain('MoveOn');
    expect(copy.chatCardText).toContain('Resta 1 de 2 vagas — sem lista de espera');
    expect(copy.chatCardText).toContain('Google Meet (Ao Vivo)');
    expect(copy.chatCardText).toContain('https://pontual.app');
  });

  it('trava automaticamente o botão Re-enviar ao zerar vagas e libera novamente se houver cancelamento antecipado ou reprovação', () => {
    const fullEnrollments: TrainingEnrollment[] = [
      {
        id: 'e1',
        companyId: 'cmp-1',
        trainingId: 'trn-open',
        employeeId: 'emp-1',
        status: 'confirmado',
        watchedMinutes: 0,
        watchedPercent: 0,
        employeeAcknowledged: true,
        enrolledAt: '2026-12-02T10:00:00.000Z',
      },
      {
        id: 'e2',
        companyId: 'cmp-1',
        trainingId: 'trn-open',
        employeeId: 'emp-2',
        status: 'pendente_lider',
        watchedMinutes: 0,
        watchedPercent: 0,
        employeeAcknowledged: false,
        enrolledAt: '2026-12-02T11:00:00.000Z',
      },
    ];

    const locked = evaluateDispatchEligibility(
      openTraining,
      fullEnrollments,
      new Date('2026-12-05T12:00:00.000Z')
    );
    expect(locked.canResend).toBe(false);
    expect(locked.isSoldOut).toBe(true);
    expect(locked.remainingSeats).toBe(0);
    expect(locked.lockBadgeLabel).toBe('Turma Lotada / Encerrada');

    // Cancelamento antecipado devolve a vaga e destrava o reenvio
    const afterEarlyCancel: TrainingEnrollment[] = [
      fullEnrollments[0],
      { ...fullEnrollments[1], status: 'cancelado_antecipado' },
    ];
    const unlocked = evaluateDispatchEligibility(
      openTraining,
      afterEarlyCancel,
      new Date('2026-12-05T12:00:00.000Z')
    );
    expect(unlocked.canResend).toBe(true);
    expect(unlocked.remainingSeats).toBe(1);
  });

  it('trava Re-enviar quando o prazo de 15 dias encerra ou quando a turma já foi marcada como lotada/encerrada', () => {
    const expired = evaluateDispatchEligibility(
      openTraining,
      [],
      new Date('2026-12-17T10:00:00.000Z')
    );
    expect(expired.canResend).toBe(false);
    expect(expired.lockBadgeLabel).toBe('Turma Lotada / Encerrada');

    const closedStatus = evaluateDispatchEligibility(
      { ...openTraining, status: 'lotado' },
      [],
      new Date('2026-12-05T10:00:00.000Z')
    );
    expect(closedStatus.canResend).toBe(false);
    expect(closedStatus.lockBadgeLabel).toBe('Turma Lotada / Encerrada');
  });

  it('reconhece cargos obrigatórios com variações de singular/plural e acento', () => {
    expect(matchesRequiredRole('Gerente de Filial', ['Gerentes de Filiais'])).toBe(true);
    expect(matchesRequiredRole('GERENTES DE FILIAIS', ['Gerente de Filial'])).toBe(true);
    expect(matchesRequiredRole('Analista Operacional', ['Gerente de Filial'])).toBe(false);
  });
});

describe('People Analytics — Treinamentos Ao Vivo (Diretoria)', () => {
  const trainings: Training[] = [
    {
      id: 't1',
      companyId: 'cmp-1',
      title: 'MoveOn Liderança Obrigatória',
      program: 'MoveOn',
      modality: 'meet_ao_vivo',
      meetUrl: 'https://meet.google.com/aaa-bbbb-ccc',
      startAt: '2026-11-10T14:00:00.000Z',
      endAt: '2026-11-10T16:00:00.000Z', // 2h (120min)
      enrollmentStartAt: '2026-10-26T10:00:00.000Z',
      enrollmentEndAt: '2026-11-10T14:00:00.000Z',
      maxSeats: 2,
      minAttendancePercent: 80,
      isMandatory: true,
      mandatoryRoles: ['Gerente de Filial'],
      status: 'lotado',
      active: true,
    },
    {
      id: 't2',
      companyId: 'cmp-1',
      title: 'Conecta Operações Presencial',
      program: 'Conecta',
      modality: 'presencial',
      location: 'Auditório Matriz',
      startAt: '2026-11-18T09:00:00.000Z',
      endAt: '2026-11-18T12:00:00.000Z', // 3h (180min)
      enrollmentStartAt: '2026-11-03T09:00:00.000Z',
      enrollmentEndAt: '2026-11-18T09:00:00.000Z',
      maxSeats: 4,
      minAttendancePercent: 80,
      isMandatory: false,
      mandatoryRoles: [],
      status: 'aberto',
      active: true,
    },
  ];

  const enrollments: TrainingEnrollment[] = [
    // Turma t1 lotada em 10h (26/10 10:00 -> 26/10 20:00)
    {
      id: 'enr-1',
      companyId: 'cmp-1',
      trainingId: 't1',
      employeeId: 'emp-1', // Gerente de Filial - Filial Centro
      enrolledById: 'emp-1',
      leaderApproverId: 'mgr-1',
      status: 'presente',
      watchedMinutes: 108,
      watchedPercent: 90,
      attendanceOrigin: 'meet_api',
      employeeAcknowledged: true,
      enrolledAt: '2026-10-26T12:00:00.000Z',
      decidedAt: '2026-10-26T16:00:00.000Z', // SLA 4h
    },
    {
      id: 'enr-2',
      companyId: 'cmp-1',
      trainingId: 't1',
      employeeId: 'emp-2', // Gerentes de Filiais - Filial Sul
      enrolledById: 'mgr-2',
      leaderApproverId: 'mgr-2',
      status: 'noshow',
      watchedMinutes: 36,
      watchedPercent: 30, // < 80%
      attendanceOrigin: 'meet_csv',
      employeeAcknowledged: false, // Pendente ciência
      enrolledAt: '2026-10-26T20:00:00.000Z', // Preencheu a 2a vaga (10h apos inicio)
      decidedAt: '2026-10-26T20:00:00.000Z', // Direta no mesmo instante (nao distorce SLA)
    },
    {
      id: 'enr-3',
      companyId: 'cmp-1',
      trainingId: 't1',
      employeeId: 'emp-4',
      enrolledById: 'emp-4',
      leaderApproverId: 'mgr-1',
      status: 'reprovado',
      leaderJustification: 'Prioridade operacional na loja',
      watchedMinutes: 0,
      watchedPercent: 0,
      employeeAcknowledged: true,
      enrolledAt: '2026-10-27T10:00:00.000Z',
      decidedAt: '2026-10-27T12:00:00.000Z', // SLA 2h
    },
    // Turma t2 (Presencial)
    {
      id: 'enr-4',
      companyId: 'cmp-1',
      trainingId: 't2',
      employeeId: 'emp-4', // Filial Centro
      enrolledById: 'emp-4',
      leaderApproverId: 'mgr-1',
      status: 'presente',
      watchedMinutes: 180,
      watchedPercent: 100,
      attendanceOrigin: 'manual',
      employeeAcknowledged: true,
      enrolledAt: '2026-11-05T10:00:00.000Z',
      decidedAt: '2026-11-05T16:00:00.000Z', // SLA 6h
    },
    {
      id: 'enr-5',
      companyId: 'cmp-1',
      trainingId: 't2',
      employeeId: 'emp-3', // Filial Norte
      enrolledById: 'emp-3',
      leaderApproverId: 'mgr-1',
      status: 'cancelado_antecipado',
      absenceJustification: 'Consulta médica agendada',
      watchedMinutes: 0,
      watchedPercent: 0,
      employeeAcknowledged: true,
      enrolledAt: '2026-11-06T09:00:00.000Z',
      decidedAt: '2026-11-06T11:00:00.000Z', // SLA 2h
    },
    {
      id: 'enr-6',
      companyId: 'cmp-1',
      trainingId: 't2',
      employeeId: 'emp-1', // Filial Centro
      enrolledById: 'emp-1',
      leaderApproverId: 'mgr-1',
      status: 'pendente_lider',
      watchedMinutes: 0,
      watchedPercent: 0,
      employeeAcknowledged: false,
      enrolledAt: '2026-11-07T09:00:00.000Z',
    },
  ];

  const penalties: TrainingPenalty[] = [
    {
      id: 'pen-1',
      companyId: 'cmp-1',
      employeeId: 'emp-2',
      originEnrollmentId: 'enr-2',
      accumulatedNoShows: 1,
      remainingBlockedTrainings: 1,
      reason: 'Participação de 30% no Google Meet (< 80%).',
      recordedAt: '2026-11-10T17:00:00.000Z',
    },
    {
      id: 'pen-old',
      companyId: 'cmp-1',
      employeeId: 'emp-3',
      accumulatedNoShows: 1,
      remainingBlockedTrainings: 0, // Já cumprida
      recordedAt: '2026-10-01T12:00:00.000Z',
    },
  ];

  const dispatches: TrainingDispatch[] = [
    {
      id: 'd1',
      companyId: 'cmp-1',
      trainingId: 't1',
      sentById: 'mgr-1',
      channels: ['chat', 'email', 'push'],
      remainingSeatsAtDispatch: 1,
      recipientCount: 6,
      sentAt: '2026-10-26T14:00:00.000Z',
    },
  ];

  it('calcula ocupação, tempo de fechamento, funil/SLA de líderes, compliance obrigatórios, Meet vs No-Show e horas de desenvolvimento', () => {
    const report = computeTrainingAnalytics({
      trainings,
      enrollments,
      penalties,
      employees: baseEmployees,
      dispatches,
      managerLinks,
      filters: {
        startDate: '',
        endDate: '',
        department: 'all',
        program: 'all',
        modality: 'all',
        leaderId: 'all',
      },
    });

    // Ocupação: t1 (2/2) + t2 (2/4 -> enr-4 presente + enr-6 pendente_lider; cancelado_antecipado libera vaga) = 4/6 (66.7%)
    expect(report.occupancy.totalTrainings).toBe(2);
    expect(report.occupancy.totalSeatsOffered).toBe(6);
    expect(report.occupancy.totalSeatsFilled).toBe(4);
    expect(report.occupancy.totalSeatsRemaining).toBe(2);
    expect(report.occupancy.occupancyRatePercent).toBe(66.7);
    expect(report.occupancy.soldOutTrainingsCount).toBe(1);
    expect(report.occupancy.avgHoursToFill).toBe(10);

    // Funil líderes: pending=1 (enr-6), approved=4 (enr-1, enr-2, enr-4, enr-5 com decidedAt), rejected=1 (enr-3)
    expect(report.approvalFunnel.pendingCount).toBe(1);
    expect(report.approvalFunnel.approvedCount).toBe(4);
    expect(report.approvalFunnel.rejectedCount).toBe(1);
    expect(report.approvalFunnel.approvalRatePercent).toBe(80);
    // SLA válido: (4 + 2 + 6 + 2) / 4 = 3.5h
    expect(report.approvalFunnel.avgResponseSlaHours).toBe(3.5);
    expect(report.approvalFunnel.rejectionReasonsRanking[0]).toEqual({
      reason: 'Prioridade operacional na loja',
      count: 1,
      percent: 100,
    });

    // Compliance obrigatórios (t1 para emp-1, emp-2, emp-3 = 3 elegíveis):
    // emp-1 inscrito+ciente+presente, emp-2 inscrito+noshow+não ciente, emp-3 não inscrito
    expect(report.mandatoryCompliance.targetCount).toBe(3);
    expect(report.mandatoryCompliance.enrolledCount).toBe(2);
    expect(report.mandatoryCompliance.acknowledgedCount).toBe(1);
    expect(report.mandatoryCompliance.presentCount).toBe(1);
    expect(report.mandatoryCompliance.enrollmentCompliancePercent).toBe(66.7);

    // Presença Google Meet vs No-Show:
    // Avaliados: enr-1 (90% presente), enr-2 (30% noshow), enr-4 (100% presente) => 3 avaliados
    // Média no Meet (apenas t1): (90 + 30) / 2 = 60%
    expect(report.attendanceAndNoShow.evaluatedCount).toBe(3);
    expect(report.attendanceAndNoShow.avgMeetAttendancePercent).toBe(60);
    expect(report.attendanceAndNoShow.fullAttendanceCount).toBe(2);
    expect(report.attendanceAndNoShow.fullAttendanceRatePercent).toBe(66.7);
    expect(report.attendanceAndNoShow.earlyCancellationsCount).toBe(1);
    expect(report.attendanceAndNoShow.noShowCount).toBe(1);
    expect(report.attendanceAndNoShow.noShowRatePercent).toBe(33.3);
    expect(report.attendanceAndNoShow.suspendedEmployees).toHaveLength(1);
    expect(report.attendanceAndNoShow.suspendedEmployees[0].employeeId).toBe('emp-2');

    // Horas: enr-1 (108min = 1.8h Meet MoveOn) + enr-2 (36min = 0.6h Meet MoveOn com watchedMinutes > 0) + enr-4 (180min = 3h Presencial Conecta) = 5.4h
    expect(report.developmentHours.meetHours).toBe(2.4);
    expect(report.developmentHours.inPersonHours).toBe(3);
    expect(report.developmentHours.totalHours).toBe(5.4);
  });

  it('aplica filtros combinados por filial, programa e modalidade corretamente', () => {
    const filtered = computeTrainingAnalytics({
      trainings,
      enrollments,
      penalties,
      employees: baseEmployees,
      managerLinks,
      filters: {
        startDate: '2026-11-01',
        endDate: '2026-11-30',
        department: 'Filial Centro',
        program: 'MoveOn',
        modality: 'meet_ao_vivo',
        leaderId: 'mgr-1',
      },
    });

    expect(filtered.occupancy.totalTrainings).toBe(1);
    expect(filtered.attendanceAndNoShow.avgMeetAttendancePercent).toBe(90);
    expect(filtered.attendanceAndNoShow.noShowCount).toBe(0);
    expect(filtered.attendanceAndNoShow.suspendedEmployees).toHaveLength(0);
    expect(filtered.developmentHours.totalHours).toBe(1.8);
  });

  it('sanitiza células do CSV exportado contra CSV Formula Injection', () => {
    const evilTraining: Training = {
      ...trainings[0],
      id: 't-evil',
      title: '=CMD("calc")',
      status: 'aberto',
    };
    const evilEmployees: Employee[] = [
      {
        ...baseEmployees[0],
        id: 'mgr-evil',
        name: '+SUM(1,1)',
        department: '@FilialMaliciosa',
      },
    ];
    const evilEnrollment: TrainingEnrollment = {
      ...enrollments[0],
      trainingId: 't-evil',
      employeeId: 'mgr-evil',
      leaderApproverId: 'mgr-evil',
    };

    const report = computeTrainingAnalytics({
      trainings: [evilTraining],
      enrollments: [evilEnrollment],
      penalties: [],
      employees: evilEmployees,
      filters: {
        startDate: '',
        endDate: '',
        department: 'all',
        program: 'all',
        modality: 'all',
        leaderId: 'all',
      },
    });

    const csv = buildTrainingAnalyticsCsv(report, sanitizeCsvCell);
    expect(csv).toContain('"\'=CMD(""calc"")"');
    expect(csv).toContain('"\'@FilialMaliciosa"');
    expect(csv).toContain('"\'+SUM(1,1)"');
  });
});

describe('Expiração do aviso de Confirmar Ciência (dispatchRules)', () => {
  const baseTraining: Training = {
    id: 'trn-ack-1',
    companyId: 'cmp-1',
    title: 'teste 5 daily',
    program: 'MoveOn',
    modality: 'meet_ao_vivo',
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    startAt: '2026-12-03T19:50:00.000Z',
    endAt: '2026-12-03T21:00:00.000Z',
    enrollmentStartAt: '2026-11-18T19:50:00.000Z',
    enrollmentEndAt: '2026-12-03T19:50:00.000Z',
    maxSeats: 10,
    minAttendancePercent: 80,
    isMandatory: false,
    mandatoryRoles: [],
    status: 'aberto',
    active: true,
  };

  const pendingEnrollment: TrainingEnrollment = {
    id: 'enr-ack-1',
    companyId: 'cmp-1',
    trainingId: 'trn-ack-1',
    employeeId: 'emp-1',
    status: 'confirmado',
    watchedMinutes: 0,
    watchedPercent: 0,
    employeeAcknowledged: false,
    enrolledAt: '2026-12-01T10:00:00.000Z',
  };

  it('mantém aviso visível antes do início e durante a aula para turmas abertas ou lotadas', () => {
    const beforeStart = new Date('2026-12-03T18:00:00.000Z');
    const duringClass = new Date('2026-12-03T20:15:00.000Z');

    expect(hasTrainingTimePassed(baseTraining, beforeStart)).toBe(false);
    expect(hasTrainingTimePassed(baseTraining, duringClass)).toBe(false);
    expect(isPendingAcknowledgmentVisible(baseTraining, pendingEnrollment, beforeStart)).toBe(true);
    expect(isPendingAcknowledgmentVisible(baseTraining, pendingEnrollment, duringClass)).toBe(true);
    expect(
      isPendingAcknowledgmentVisible({ ...baseTraining, status: 'lotado' }, pendingEnrollment, beforeStart)
    ).toBe(true);
  });

  it('oculta aviso exatamente ao atingir endAt e após o horário do treinamento passar', () => {
    const exactEnd = new Date('2026-12-03T21:00:00.000Z');
    const daysAfter = new Date('2026-12-14T14:35:00.000Z');

    expect(hasTrainingTimePassed(baseTraining, exactEnd)).toBe(true);
    expect(hasTrainingTimePassed(baseTraining, daysAfter)).toBe(true);
    expect(isPendingAcknowledgmentVisible(baseTraining, pendingEnrollment, exactEnd)).toBe(false);
    expect(isPendingAcknowledgmentVisible(baseTraining, pendingEnrollment, daysAfter)).toBe(false);
  });

  it('oculta aviso quando turma está encerrada, cancelada ou inativa mesmo com horário futuro', () => {
    const beforeStart = new Date('2026-12-03T18:00:00.000Z');

    expect(
      isPendingAcknowledgmentVisible({ ...baseTraining, status: 'encerrado' }, pendingEnrollment, beforeStart)
    ).toBe(false);
    expect(
      isPendingAcknowledgmentVisible({ ...baseTraining, status: 'cancelado' }, pendingEnrollment, beforeStart)
    ).toBe(false);
    expect(
      isPendingAcknowledgmentVisible({ ...baseTraining, active: false }, pendingEnrollment, beforeStart)
    ).toBe(false);
  });

  it('usa startAt como fallback quando endAt está ausente ou inválido', () => {
    const noEndTraining = { ...baseTraining, endAt: '' };
    const invalidEndTraining = { ...baseTraining, endAt: 'invalid-date' };
    const expectedStartMs = new Date(baseTraining.startAt).getTime();

    expect(getTrainingExpirationMs(noEndTraining)).toBe(expectedStartMs);
    expect(getTrainingExpirationMs(invalidEndTraining)).toBe(expectedStartMs);
    expect(getTrainingExpirationMs({ startAt: 'invalid', endAt: 'invalid' })).toBeNull();

    expect(
      isPendingAcknowledgmentVisible(noEndTraining, pendingEnrollment, new Date('2026-12-03T19:49:59.000Z'))
    ).toBe(true);
    expect(
      isPendingAcknowledgmentVisible(noEndTraining, pendingEnrollment, new Date('2026-12-03T19:50:00.000Z'))
    ).toBe(false);
  });

  it('oculta aviso quando colaborador já confirmou ciência ou status não é confirmado', () => {
    const beforeStart = new Date('2026-12-03T18:00:00.000Z');

    expect(
      isPendingAcknowledgmentVisible(
        baseTraining,
        { ...pendingEnrollment, employeeAcknowledged: true },
        beforeStart
      )
    ).toBe(false);

    for (const status of [
      'presente',
      'noshow',
      'pendente_lider',
      'reprovado',
      'cancelado_antecipado',
    ] as const) {
      expect(
        isPendingAcknowledgmentVisible(baseTraining, { ...pendingEnrollment, status }, beforeStart)
      ).toBe(false);
    }
  });
});
