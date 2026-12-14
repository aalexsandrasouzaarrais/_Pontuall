import { describe, expect, it } from 'vitest';
import {
  canEnrollInTraining,
  composeTrainingLocation,
  computeDefaultEnrollmentWindow,
  computeRemainingSeats,
  deriveTrainingStatus,
  extractGoogleMeetCode,
  filterPhysicalWorkplaces,
  isEnrollmentWindowOpen,
  isPhysicalWorkplace,
  isRoleMandatoryForTraining,
  isTrainingPast,
  partitionTrainingsForMainAndHistory,
  validateLeaderDecision,
} from '../domain/enrollmentRules';
import {
  evaluateMeetAttendance,
  mergeParticipantSessions,
  parseGoogleMeetAttendanceCsv,
  parseMeetDurationToMinutes,
  reconcileMeetCsvWithEnrollments,
} from '../domain/meetAttendanceRules';
import {
  buildNoShowPenaltyRecord,
  calculateProgressiveSuspension,
  getActiveSuspensionSummary,
  validateEarlyCancellation,
} from '../domain/noShowPolicy';
import { Training, TrainingEnrollment, TrainingPenalty } from '../types/training';

function makeTraining(overrides: Partial<Training> = {}): Training {
  return {
    id: 'trn-1',
    companyId: 'emp-org-1',
    title: 'MoveOn Liderança — Turma Ao Vivo',
    description: 'Encontro ao vivo via Google Meet',
    program: 'MoveOn',
    modality: 'meet_ao_vivo',
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    meetRoomCode: 'abc-defg-hij',
    startAt: '2026-12-20T14:00:00.000Z',
    endAt: '2026-12-20T15:00:00.000Z',
    enrollmentStartAt: '2026-12-05T14:00:00.000Z',
    enrollmentEndAt: '2026-12-20T14:00:00.000Z',
    maxSeats: 2,
    minAttendancePercent: 80,
    isMandatory: false,
    mandatoryRoles: [],
    status: 'aberto',
    active: true,
    ...overrides,
  };
}

function makeEnrollment(overrides: Partial<TrainingEnrollment> = {}): TrainingEnrollment {
  return {
    id: 'ins-1',
    companyId: 'emp-org-1',
    trainingId: 'trn-1',
    employeeId: 'col-1',
    employeeName: 'Ana Souza',
    employeeRole: 'Analista',
    employeeEmail: 'ana@empresa.com',
    status: 'confirmado',
    watchedMinutes: 0,
    watchedPercent: 0,
    employeeAcknowledged: true,
    enrolledAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

describe('Regras de Inscrição e Vagas (enrollmentRules)', () => {
  it('extrai código de sala válido do Google Meet e rejeita YouTube/URLs inválidas', () => {
    expect(extractGoogleMeetCode('https://meet.google.com/abc-defg-hij')).toBe('abc-defg-hij');
    expect(extractGoogleMeetCode('https://meet.google.com/XYZ-abcd-efg?authuser=0')).toBe('xyz-abcd-efg');
    expect(extractGoogleMeetCode('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(extractGoogleMeetCode('https://youtu.be/dQw4w9WgXcQ')).toBeNull();
    expect(extractGoogleMeetCode('http://meet.google.com/abc-defg-hij')).toBeNull();
    expect(extractGoogleMeetCode('https://evil.com/abc-defg-hij')).toBeNull();
    expect(extractGoogleMeetCode('')).toBeNull();
  });

  it('calcula janela padrão de 15 dias e valida abertura/fechamento', () => {
    const classStart = '2026-12-20T14:00:00.000Z';
    const win = computeDefaultEnrollmentWindow(classStart, 15);
    expect(win.enrollmentStartIso).toBe('2026-12-05T14:00:00.000Z');
    expect(win.enrollmentEndIso).toBe('2026-12-20T14:00:00.000Z');

    const training = makeTraining({
      enrollmentStartAt: win.enrollmentStartIso,
      enrollmentEndAt: win.enrollmentEndIso,
    });

    expect(isEnrollmentWindowOpen(training, new Date('2026-12-04T12:00:00.000Z'))).toEqual({
      open: false,
      reason: 'not_started',
    });
    expect(isEnrollmentWindowOpen(training, new Date('2026-12-10T12:00:00.000Z'))).toEqual({
      open: true,
    });
    expect(isEnrollmentWindowOpen(training, new Date('2026-12-20T14:05:00.000Z'))).toEqual({
      open: false,
      reason: 'class_started',
    });
  });

  it('bloqueia inscrição ao atingir limite de vagas (sem lista de espera) e libera em reprovação/cancelamento', () => {
    const training = makeTraining({ maxSeats: 2 });
    const enrollments = [
      makeEnrollment({ id: 'ins-1', employeeId: 'col-1', status: 'confirmado' }),
      makeEnrollment({ id: 'ins-2', employeeId: 'col-2', status: 'pendente_lider' }),
    ];

    expect(computeRemainingSeats(training, enrollments)).toEqual({
      occupiedSeats: 2,
      maxSeats: 2,
      remainingSeats: 0,
      isFull: true,
    });

    const denied = canEnrollInTraining({
      training,
      employeeId: 'col-3',
      enrollments,
      now: new Date('2026-12-10T12:00:00.000Z'),
    });
    expect(denied.allowed).toBe(false);
    expect(denied.code).toBe('NO_SEATS');

    // Quando um participante cancela antecipadamente, a vaga abre imediatamente
    const freed = [
      enrollments[0],
      makeEnrollment({ id: 'ins-2', employeeId: 'col-2', status: 'cancelado_antecipado' }),
    ];
    const allowedAfterCancel = canEnrollInTraining({
      training,
      employeeId: 'col-3',
      enrollments: freed,
      now: new Date('2026-12-10T12:00:00.000Z'),
    });
    expect(allowedAfterCancel.allowed).toBe(true);
    expect(deriveTrainingStatus(training, freed, new Date('2026-12-10T12:00:00.000Z'))).toBe('aberto');
  });

  it('exige justificativa na reprovação do líder e reconhece cargos obrigatórios', () => {
    expect(validateLeaderDecision('reprovado', '   ').valid).toBe(false);
    expect(validateLeaderDecision('reprovado', 'Ok').valid).toBe(false);
    expect(validateLeaderDecision('reprovado', 'Coincide com fechamento da loja').valid).toBe(true);
    expect(validateLeaderDecision('confirmado', '').valid).toBe(true);

    const mandatoryTraining = makeTraining({
      isMandatory: true,
      mandatoryRoles: ['Gerente de Filial', 'Líder Regional'],
    });
    expect(isRoleMandatoryForTraining('gerente de filial - SP', mandatoryTraining)).toBe(true);
    expect(isRoleMandatoryForTraining('lider regional', mandatoryTraining)).toBe(true);
    expect(isRoleMandatoryForTraining('Auxiliar Administrativo', mandatoryTraining)).toBe(false);
  });

  it('bloqueia auto-inscrição com suspensão por No-Show, mas permite cursos obrigatórios', () => {
    const now = new Date('2026-12-10T12:00:00.000Z');
    const optionalTraining = makeTraining({ isMandatory: false });
    const blocked = canEnrollInTraining({
      training: optionalTraining,
      employeeId: 'col-9',
      enrollments: [],
      activeSuspensionCount: 2,
      now,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.code).toBe('SUSPENDED_NO_SHOW');

    const mandatoryTraining = makeTraining({ isMandatory: true });
    const allowedMandatory = canEnrollInTraining({
      training: mandatoryTraining,
      employeeId: 'col-9',
      enrollments: [],
      activeSuspensionCount: 2,
      now,
    });
    expect(allowedMandatory.allowed).toBe(true);
  });

  it('combina local e endereço presencial respeitando limite de 200 caracteres', () => {
    expect(composeTrainingLocation('  Auditório Matriz  ', '  Av. Paulista, 1000  ')).toBe(
      'Auditório Matriz — Av. Paulista, 1000'
    );
    expect(composeTrainingLocation('Auditório Matriz', '')).toBe('Auditório Matriz');
    expect(composeTrainingLocation('', 'Av. Paulista, 1000')).toBe('Av. Paulista, 1000');
    expect(composeTrainingLocation('Auditório Matriz', 'auditório matriz')).toBe('Auditório Matriz');
    expect(composeTrainingLocation('   ', '   ')).toBeUndefined();

    const longComposed = composeTrainingLocation('A'.repeat(120), 'B'.repeat(120));
    expect(longComposed).toBeDefined();
    expect(longComposed!.length).toBeLessThanOrEqual(200);
  });

  it('filtra apenas locais físicos elegíveis e remove entradas remotas ou duplicadas', () => {
    expect(isPhysicalWorkplace(null)).toBe(false);
    expect(isPhysicalWorkplace({ id: 'wp-home-office', name: 'Home Office / Remoto', isRemote: true })).toBe(false);
    expect(isPhysicalWorkplace({ id: 'wp-1', name: 'Trabalho Remoto Filial', isRemote: false })).toBe(false);
    expect(isPhysicalWorkplace({ id: 'wp-2', name: 'Home Office', isRemote: false })).toBe(false);
    expect(isPhysicalWorkplace({ id: 'wp-3', name: '   ', isRemote: false })).toBe(false);
    expect(isPhysicalWorkplace({ id: 'wp-4', name: 'Auditório Matriz', isRemote: false })).toBe(true);

    const filtered = filterPhysicalWorkplaces([
      { id: 'wp-home-office', name: 'Home Office / Remoto', isRemote: true },
      { id: 'wp-10', name: 'Unidade Centro', isRemote: false },
      { id: 'wp-10', name: 'Unidade Centro Duplicada ID', isRemote: false },
      { id: 'wp-11', name: 'unidade  centro', isRemote: false },
      { id: 'wp-12', name: 'Galpão Logístico', isRemote: false },
    ]);

    expect(filtered).toHaveLength(2);
    expect(filtered.map((w) => w.id)).toEqual(['wp-10', 'wp-12']);

    // Composição após seleção de local cadastrado e customização de sala
    const composedFromSaved = composeTrainingLocation('Unidade Centro — Sala 3', 'Rua XV, 500');
    expect(composedFromSaved).toBe('Unidade Centro — Sala 3 — Rua XV, 500');
  });

  it('mantém na tela principal todos os treinamentos no prazo e no máximo os 2 passados mais recentes', () => {
    const now = new Date('2026-12-14T15:00:00.000Z');

    const ongoing = makeTraining({
      id: 'in-ongoing',
      startAt: '2026-12-14T14:00:00.000Z',
      endAt: '2026-12-14T16:00:00.000Z',
    });
    const future = makeTraining({
      id: 'in-future',
      startAt: '2026-12-16T14:00:00.000Z',
      endAt: '2026-12-16T16:00:00.000Z',
    });
    const past1 = makeTraining({
      id: 'past-1',
      startAt: '2026-12-13T14:00:00.000Z',
      endAt: '2026-12-13T16:00:00.000Z',
    });
    const past2 = makeTraining({
      id: 'past-2',
      startAt: '2026-12-10T14:00:00.000Z',
      endAt: '2026-12-10T16:00:00.000Z',
    });
    const past3 = makeTraining({
      id: 'past-3',
      startAt: '2026-12-05T14:00:00.000Z',
      endAt: '2026-12-05T16:00:00.000Z',
    });
    const past4 = makeTraining({
      id: 'past-4',
      startAt: '2026-12-01T14:00:00.000Z',
      endAt: '2026-12-01T16:00:00.000Z',
    });

    // Em andamento permanece no prazo até atingir endAt
    expect(isTrainingPast(ongoing, now)).toBe(false);
    expect(isTrainingPast(ongoing, new Date('2026-12-14T16:00:00.000Z'))).toBe(true);

    // 0 no prazo + 4 encerrados -> principal com apenas os 2 mais recentes (mais novo primeiro)
    const onlyPast = partitionTrainingsForMainAndHistory([past4, past2, past3, past1], now);
    expect(onlyPast.inTime).toHaveLength(0);
    expect(onlyPast.main.map((t) => t.id)).toEqual(['past-1', 'past-2']);
    expect(onlyPast.past.map((t) => t.id)).toEqual(['past-1', 'past-2', 'past-3', 'past-4']);
    expect(onlyPast.archivedPastCount).toBe(2);

    // 2 no prazo (mais próximo primeiro) + 4 encerrados -> 4 na principal e 2 arquivados no histórico
    const mixed = partitionTrainingsForMainAndHistory(
      [past4, future, past2, ongoing, past3, past1],
      now
    );
    expect(mixed.inTime.map((t) => t.id)).toEqual(['in-ongoing', 'in-future']);
    expect(mixed.main.map((t) => t.id)).toEqual(['in-ongoing', 'in-future', 'past-1', 'past-2']);
    expect(mixed.past.map((t) => t.id)).toEqual(['past-1', 'past-2', 'past-3', 'past-4']);
    expect(mixed.archivedPastCount).toBe(2);

    // Turma cancelada vai para o histórico e não ocupa vaga dos 2 passados recentes na principal
    const cancelledFuture = makeTraining({
      id: 'cancelled-future',
      status: 'cancelado',
      startAt: '2026-12-20T14:00:00.000Z',
      endAt: '2026-12-20T16:00:00.000Z',
      updatedAt: '2026-12-14T10:00:00.000Z',
    });
    const withCancelled = partitionTrainingsForMainAndHistory(
      [cancelledFuture, past3, past2, past1],
      now
    );
    expect(isTrainingPast(cancelledFuture, now)).toBe(true);
    expect(withCancelled.recentPast.map((t) => t.id)).toEqual(['past-1', 'past-2']);
    expect(withCancelled.past.map((t) => t.id)).toContain('cancelled-future');

    // 1 no prazo + 1 passado -> ambos na principal, 0 arquivados
    const smallSet = partitionTrainingsForMainAndHistory([past1, future], now);
    expect(smallSet.main.map((t) => t.id)).toEqual(['in-future', 'past-1']);
    expect(smallSet.archivedPastCount).toBe(0);
  });
});

describe('Apuração de Presença Google Meet (meetAttendanceRules)', () => {
  it('mescla sessões sobrepostas/reconexões e recorta pela janela da aula sem inflar percentual', () => {
    // Aula das 14:00 às 15:00 (60 min)
    // Participante entra antes (13:50-14:25 -> conta 25 min na aula), abre segunda aba (14:15-14:40 -> sobreposição 10 min!),
    // sai e volta 14:45-15:05 (conta 15 min na aula). Total único na janela = 14:00..14:40 (40m) + 14:45..15:00 (15m) = 55 min.
    const { totalMinutes } = mergeParticipantSessions(
      [
        { startTime: '2026-12-20T13:50:00.000Z', endTime: '2026-12-20T14:25:00.000Z' },
        { startTime: '2026-12-20T14:15:00.000Z', endTime: '2026-12-20T14:40:00.000Z' },
        { startTime: '2026-12-20T14:45:00.000Z', endTime: '2026-12-20T15:05:00.000Z' },
      ],
      '2026-12-20T14:00:00.000Z',
      '2026-12-20T15:00:00.000Z'
    );
    expect(totalMinutes).toBe(55);

    const evalPresent = evaluateMeetAttendance({
      sessions: [{ startTime: '2026-12-20T14:00:00.000Z', endTime: '2026-12-20T14:48:00.000Z' }],
      trainingStartIso: '2026-12-20T14:00:00.000Z',
      trainingEndIso: '2026-12-20T15:00:00.000Z',
      minAttendancePercent: 80,
    });
    expect(evalPresent.watchedMinutes).toBe(48);
    expect(evalPresent.watchedPercent).toBe(80);
    expect(evalPresent.status).toBe('presente');

    const evalNoShow = evaluateMeetAttendance({
      sessions: [{ startTime: '2026-12-20T14:00:00.000Z', endTime: '2026-12-20T14:35:00.000Z' }],
      trainingStartIso: '2026-12-20T14:00:00.000Z',
      trainingEndIso: '2026-12-20T15:00:00.000Z',
      minAttendancePercent: 80,
    });
    expect(evalNoShow.watchedPercent).toBeLessThan(80);
    expect(evalNoShow.status).toBe('noshow');
  });

  it('interpreta durações e CSV oficial do Google Meet em PT-BR e EN agregando reconexões', () => {
    expect(parseMeetDurationToMinutes('1 h 15 min')).toBe(75);
    expect(parseMeetDurationToMinutes('45 min')).toBe(45);
    expect(parseMeetDurationToMinutes('01:15:00')).toBe(75);

    const csvPt = [
      '\uFEFFNome;Sobrenome;E-mail;Duração;Hora de entrada;Hora de saída',
      'Ana;Souza;ana@empresa.com;30 min;14:00;14:30',
      'Ana;Souza;ana@empresa.com;25 min;14:32;14:57',
      'Bruno;Lima;bruno@empresa.com;20 min;14:05;14:25',
    ].join('\n');

    const parsedPt = parseGoogleMeetAttendanceCsv(csvPt);
    expect(parsedPt).toHaveLength(2);
    expect(parsedPt.find((r) => r.email === 'ana@empresa.com')?.durationMinutes).toBe(55);

    const training = makeTraining();
    const reconciled = reconcileMeetCsvWithEnrollments({
      training,
      enrollments: [
        makeEnrollment({ id: 'ins-1', employeeId: 'col-1', employeeName: 'Ana Souza', employeeEmail: 'ana@empresa.com' }),
        makeEnrollment({ id: 'ins-2', employeeId: 'col-2', employeeName: 'Bruno Lima', employeeEmail: 'bruno@empresa.com' }),
        makeEnrollment({ id: 'ins-3', employeeId: 'col-3', employeeName: 'Carla Dias', employeeEmail: 'carla@empresa.com' }),
      ],
      csvRows: parsedPt,
    });

    expect(reconciled.find((r) => r.employeeId === 'col-1')?.status).toBe('presente');
    expect(reconciled.find((r) => r.employeeId === 'col-2')?.status).toBe('noshow');
    expect(reconciled.find((r) => r.employeeId === 'col-3')?.status).toBe('noshow');
    expect(reconciled.find((r) => r.employeeId === 'col-3')?.watchedMinutes).toBe(0);

    const csvEn = [
      'First name,Last name,Email,Duration',
      'Ana,Souza,ana@empresa.com,"52 min"',
    ].join('\n');
    const parsedEn = parseGoogleMeetAttendanceCsv(csvEn);
    expect(parsedEn[0].durationMinutes).toBe(52);
  });
});

describe('Política Progressiva de No-Show (noShowPolicy)', () => {
  it('permite cancelamento antecipado somente antes do início com justificativa válida', () => {
    const startIso = '2026-12-20T14:00:00.000Z';
    expect(validateEarlyCancellation(startIso, 'Viagem operacional agendada', new Date('2026-12-20T10:00:00.000Z')).valid).toBe(true);
    expect(validateEarlyCancellation(startIso, 'Não', new Date('2026-12-20T10:00:00.000Z')).valid).toBe(false);
    expect(validateEarlyCancellation(startIso, 'Imprevisto no trânsito', new Date('2026-12-20T14:05:00.000Z')).valid).toBe(false);
  });

  it('aplica suspensão progressiva exata: 1 falta -> 1, 2 faltas -> 2, 3 faltas -> 3', () => {
    expect(calculateProgressiveSuspension(0)).toEqual({ newTotalNoShows: 1, addedSuspensions: 1 });
    expect(calculateProgressiveSuspension(1)).toEqual({ newTotalNoShows: 2, addedSuspensions: 2 });
    expect(calculateProgressiveSuspension(2)).toEqual({ newTotalNoShows: 3, addedSuspensions: 3 });

    const history: TrainingPenalty[] = [];
    const pen1 = buildNoShowPenaltyRecord({
      id: 'p1',
      companyId: 'emp-org-1',
      employeeId: 'col-1',
      existingPenalties: history,
      now: new Date('2026-12-01T10:00:00.000Z'),
    });
    history.push(pen1);
    expect(pen1.accumulatedNoShows).toBe(1);
    expect(pen1.remainingBlockedTrainings).toBe(1);

    const pen2 = buildNoShowPenaltyRecord({
      id: 'p2',
      companyId: 'emp-org-1',
      employeeId: 'col-1',
      existingPenalties: history,
      now: new Date('2026-12-05T10:00:00.000Z'),
    });
    history.push(pen2);
    expect(pen2.accumulatedNoShows).toBe(2);
    expect(pen2.remainingBlockedTrainings).toBe(3);

    const summary = getActiveSuspensionSummary('col-1', history);
    expect(summary.totalNoShows).toBe(2);
    expect(summary.remainingBlockedTrainings).toBe(3);
    expect(summary.isSuspended).toBe(true);
  });
});
