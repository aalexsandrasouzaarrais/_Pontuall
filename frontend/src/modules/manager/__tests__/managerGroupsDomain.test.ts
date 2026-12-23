import { describe, expect, it } from 'vitest';
import { AbsenceJustification, Employee, TimeOffRequest } from '@/types';
import {
  buildAddBackupManagerUpdates,
  buildAssignMembersUpdates,
  buildManagerGroups,
  buildManagerGroupsCsv,
  buildRemoveMemberFromGroupUpdate,
  buildTeamChatChannelSlug,
  buildTransferTeamUpdates,
  filterManagerGroups,
  isManagerLeader,
} from '../domain/managerGroupsDomain';

const sampleEmployees: Employee[] = [
  {
    id: 'rh-1',
    name: 'Kamile Silva',
    role: 'RH Admin',
    department: 'Recursos Humanos',
    avatar: '',
    email: 'kamile@empresa.com',
    phone: '(11) 99999-0001',
    standardHoursPerWeek: 44,
    contractType: 'CLT',
    registrationId: 'PNT-0001',
    isRh: true,
    isMasterManager: true,
    roleType: 'rh',
  },
  {
    id: 'mgr-1',
    name: 'Ale Arrais',
    role: 'Gestora de Operações',
    department: 'Operações',
    avatar: '',
    email: 'ale@empresa.com',
    phone: '(11) 99999-0002',
    standardHoursPerWeek: 44,
    contractType: 'CLT',
    registrationId: 'PNT-0002',
    roleType: 'gestor',
  },
  {
    id: 'mgr-2',
    name: 'Sergio Nauffal',
    role: 'Tech Lead',
    department: 'Tecnologia',
    avatar: '',
    email: 'sergio@empresa.com',
    phone: '(11) 99999-0003',
    standardHoursPerWeek: 40,
    contractType: 'PJ',
    registrationId: 'PNT-0003',
    roleType: 'gestor',
  },
  {
    id: 'col-1',
    name: 'Erica Ceccon',
    role: 'Aprendiz TI',
    department: 'Tecnologia',
    avatar: '',
    email: 'erica@empresa.com',
    phone: '(11) 99999-0004',
    standardHoursPerWeek: 30,
    contractType: 'CLT',
    registrationId: 'PNT-0004',
    roleType: 'colaborador',
    managerIds: ['mgr-1', 'mgr-2'], // co-gestão (mgr-1 principal, mgr-2 backup)
  },
  {
    id: 'col-2',
    name: 'Lucas Barros',
    role: 'Analista Operacional',
    department: 'Operações',
    avatar: '',
    email: 'lucas@empresa.com',
    phone: '(11) 99999-0005',
    standardHoursPerWeek: 44,
    contractType: 'TEMPORARIO',
    registrationId: 'PNT-0005',
    roleType: 'colaborador',
    managerIds: ['mgr-1'],
  },
  {
    id: 'col-3',
    name: 'Rosangela Souza',
    role: 'Consultora PJ',
    department: 'Marketing',
    avatar: '',
    email: 'rosangela@empresa.com',
    phone: '(11) 99999-0006',
    standardHoursPerWeek: 40,
    contractType: 'PJ',
    registrationId: 'PNT-0006',
    roleType: 'colaborador',
    managerIds: ['gestor-inativo-inexistente'], // gestor removido/inativo -> órfão
  },
  {
    id: 'col-4',
    name: 'Marcos Lima',
    role: 'Auxiliar',
    department: 'Atendimento',
    avatar: '',
    email: 'marcos@empresa.com',
    phone: '(11) 99999-0007',
    standardHoursPerWeek: 44,
    contractType: 'CLT',
    registrationId: 'PNT-0007',
    roleType: 'colaborador',
    managerIds: ['col-4'], // auto-vínculo inválido -> órfão
  },
];

const sampleRequests: TimeOffRequest[] = [
  {
    id: 'req-1',
    employeeId: 'col-1',
    employeeName: 'Erica Ceccon',
    employeeAvatar: '',
    type: 'time_off',
    timeOffType: 'ferias',
    date: '2026-12-20',
    endDate: '2026-12-30',
    reason: 'Férias coletivas',
    status: 'approved',
    createdAt: '01/12/2026',
  },
  {
    id: 'req-2',
    employeeId: 'col-2',
    employeeName: 'Lucas Barros',
    employeeAvatar: '',
    type: 'time_off',
    timeOffType: 'day_off',
    date: '2026-12-28',
    reason: 'Aniversário',
    status: 'pending',
    createdAt: '20/12/2026',
  },
  {
    id: 'req-3',
    employeeId: 'col-2',
    employeeName: 'Lucas Barros',
    employeeAvatar: '',
    type: 'swap',
    date: '2026-12-27',
    reason: 'Troca aguardando colega',
    status: 'pending',
    peerStatus: 'pending', // não deve contar como pendência do gestor ainda
    createdAt: '21/12/2026',
  },
  {
    id: 'req-4',
    employeeId: 'col-3',
    employeeName: 'Rosangela Souza',
    employeeAvatar: '',
    type: 'time_off',
    date: '2026-12-10',
    reason: '[TIPO_FOLGA:ferias] [FIM:2026-12-25] Descanso legado',
    status: 'approved',
    createdAt: '01/12/2026',
  },
];

const sampleJustifications: AbsenceJustification[] = [
  {
    id: 'just-1',
    employeeId: 'col-1',
    employeeName: 'Erica Ceccon',
    employeeAvatar: '',
    shiftId: 'shift-1',
    date: '2026-12-19',
    reason: 'Consulta médica',
    status: 'pending',
    submittedAt: '19/12/2026',
  },
];

describe('managerGroupsDomain', () => {
  it('identifica líderes elegíveis por papel, flags ou referência M:N', () => {
    expect(isManagerLeader(sampleEmployees[0])).toBe(true); // RH
    expect(isManagerLeader(sampleEmployees[1])).toBe(true); // gestor
    expect(isManagerLeader(sampleEmployees[2])).toBe(true); // mgr-* / roleType gestor
    expect(isManagerLeader(sampleEmployees[3])).toBe(false); // colaborador

    const customColab: Employee = { ...sampleEmployees[4], id: 'custom-lead', roleType: 'colaborador', role: 'Especialista' };
    expect(isManagerLeader(customColab)).toBe(false);
    expect(isManagerLeader(customColab, new Set(['custom-lead']))).toBe(true);
  });

  it('agrupa equipes por gestor, calcula co-gestão, férias/pendências, grupos vazios e órfãos', () => {
    const result = buildManagerGroups(sampleEmployees, {
      requests: sampleRequests,
      justifications: sampleJustifications,
      todayIso: '2026-12-22',
    });

    // 3 líderes: Ale Arrais (2), Sergio Nauffal (1), Kamile Silva (0)
    expect(result.groups.map((g) => g.manager.id)).toEqual(['mgr-1', 'mgr-2', 'rh-1']);
    expect(result.stats).toEqual({
      totalGroups: 3,
      groupsWithMembers: 2,
      emptyGroups: 1,
      totalLinkedMembers: 2, // Erica + Lucas (Erica contada 1x)
      unassignedCount: 2, // Rosangela (gestor inexistente) + Marcos (auto-vínculo)
      totalOnTimeOffToday: 1, // Erica (Rosangela é órfã, fora dos grupos vinculados)
      totalPendingApprovals: 2, // req-2 (Lucas) + just-1 (Erica); req-3 ignorado por peerStatus pending
      avgTeamSize: 0.7,
    });

    const aleGroup = result.groups[0];
    expect(aleGroup.members.map((m) => m.id)).toEqual(['col-1', 'col-2']);
    expect(aleGroup.contractBreakdown).toEqual({ clt: 1, pj: 0, temporario: 1 });
    expect(aleGroup.departments).toEqual(['Operações', 'Tecnologia']);
    expect(aleGroup.sharedMemberIds).toEqual(['col-1']);
    expect(aleGroup.backupManagersByMemberId['col-1'].map((m) => m.id)).toEqual(['mgr-2']);
    expect(aleGroup.operational).toEqual({
      onTimeOffTodayIds: ['col-1'],
      onTimeOffTodayCount: 1,
      pendingRequestsCount: 1, // req-2 (req-3 excluído)
      pendingJustificationsCount: 1, // just-1
      totalPendingCount: 2,
    });

    expect(result.unassignedEmployees.map((e) => e.id)).toEqual(['col-4', 'col-3']); // ordenado alfabeticamente
  });

  it('filtra grupos por busca textual (no gestor ou nos membros), departamento e status', () => {
    const built = buildManagerGroups(sampleEmployees, { todayIso: '2026-12-22' });

    const byMemberSearch = filterManagerGroups(built, { searchQuery: 'lucas' });
    expect(byMemberSearch.groups).toHaveLength(1);
    expect(byMemberSearch.groups[0].manager.id).toBe('mgr-1');
    expect(byMemberSearch.groups[0].members.map((m) => m.id)).toEqual(['col-2']);
    expect(byMemberSearch.unassignedEmployees).toEqual([]);

    const byManagerSearch = filterManagerGroups(built, { searchQuery: 'arrais' });
    expect(byManagerSearch.groups).toHaveLength(1);
    expect(byManagerSearch.groups[0].members.map((m) => m.id)).toEqual(['col-1', 'col-2']);

    const emptyOnly = filterManagerGroups(built, { statusFilter: 'empty' });
    expect(emptyOnly.groups.map((g) => g.manager.id)).toEqual(['rh-1']);
    expect(emptyOnly.unassignedEmployees).toEqual([]);

    const unassignedOnly = filterManagerGroups(built, { statusFilter: 'unassigned' });
    expect(unassignedOnly.groups).toEqual([]);
    expect(unassignedOnly.unassignedEmployees.map((e) => e.id)).toEqual(['col-4', 'col-3']);

    const byDept = filterManagerGroups(built, { department: 'Marketing' });
    expect(byDept.groups).toEqual([]);
    expect(byDept.unassignedEmployees.map((e) => e.id)).toEqual(['col-3']);
  });

  it('gera atualizações corretas para vínculo em lote (transferir e co-gestão), sem auto-vínculo', () => {
    const transferred = buildAssignMembersUpdates({
      employees: sampleEmployees,
      targetManagerId: 'rh-1',
      memberIds: ['col-1', 'col-3', 'rh-1'], // rh-1 deve ser ignorado (auto-vínculo)
      mode: 'transfer',
    });
    expect(transferred.map((e) => ({ id: e.id, managerIds: e.managerIds }))).toEqual([
      { id: 'col-1', managerIds: ['rh-1'] },
      { id: 'col-3', managerIds: ['rh-1'] },
    ]);

    const coManaged = buildAssignMembersUpdates({
      employees: sampleEmployees,
      targetManagerId: 'rh-1',
      memberIds: ['col-2', 'col-1'],
      mode: 'co_manage',
    });
    expect(coManaged.map((e) => ({ id: e.id, managerIds: e.managerIds }))).toEqual([
      { id: 'col-1', managerIds: ['mgr-1', 'mgr-2', 'rh-1'] },
      { id: 'col-2', managerIds: ['mgr-1', 'rh-1'] },
    ]);
  });

  it('adiciona co-gestor/backup, desvincula apenas o gestor alvo e transfere equipe inteira sem duplicatas', () => {
    const backups = buildAddBackupManagerUpdates({
      employees: sampleEmployees,
      primaryManagerId: 'mgr-1',
      backupManagerId: 'mgr-2',
      memberIds: ['col-1', 'col-2'],
    });
    // col-1 já tem mgr-2; apenas col-2 precisa ser atualizado
    expect(backups.map((e) => ({ id: e.id, managerIds: e.managerIds }))).toEqual([
      { id: 'col-2', managerIds: ['mgr-1', 'mgr-2'] },
    ]);

    const removed = buildRemoveMemberFromGroupUpdate(sampleEmployees[3], 'mgr-1');
    expect(removed?.managerIds).toEqual(['mgr-2']);
    expect(buildRemoveMemberFromGroupUpdate(sampleEmployees[4], 'mgr-2')).toBeNull();

    const transferredTeam = buildTransferTeamUpdates({
      employees: sampleEmployees,
      fromManagerId: 'mgr-1',
      toManagerId: 'mgr-2',
    });
    // col-1 tinha ['mgr-1', 'mgr-2'] -> ['mgr-2'] (sem duplicar mgr-2!)
    // col-2 tinha ['mgr-1'] -> ['mgr-2']
    expect(transferredTeam.map((e) => ({ id: e.id, managerIds: e.managerIds }))).toEqual([
      { id: 'col-1', managerIds: ['mgr-2'] },
      { id: 'col-2', managerIds: ['mgr-2'] },
    ]);
  });

  it('suporta nomes personalizados de grupo e sub-equipes na busca textual e no CSV', () => {
    const built = buildManagerGroups(sampleEmployees, {
      todayIso: '2026-12-22',
      groupMetaByManagerId: {
        'mgr-1': { managerId: 'mgr-1', name: 'Squad Operação Sul', description: 'Turno integral' },
      },
      subTeams: [
        {
          id: 'st-manha',
          managerId: 'mgr-1',
          name: 'Equipe Manhã',
          memberIds: ['col-1'],
        },
      ],
    });

    const mgr1Group = built.groups.find((g) => g.manager.id === 'mgr-1');
    expect(mgr1Group?.displayName).toBe('Squad Operação Sul');
    expect(mgr1Group?.subTeams.map((s) => s.name)).toEqual(['Equipe Manhã']);

    const byCustomName = filterManagerGroups(built, { searchQuery: 'operacao sul' });
    expect(byCustomName.groups.map((g) => g.manager.id)).toEqual(['mgr-1']);

    const bySubTeamName = filterManagerGroups(built, { searchQuery: 'equipe manha' });
    expect(bySubTeamName.groups.map((g) => g.manager.id)).toEqual(['mgr-1']);

    const csv = buildManagerGroupsCsv(built.groups, built.unassignedEmployees);
    expect(csv).toContain('Grupo / Equipe');
    expect(csv).toContain('Sub-equipes / Turmas');
    expect(csv).toContain('Squad Operação Sul');
    expect(csv).toContain('Equipe Manhã');
  });

  it('gera slug seguro de canal de chat e CSV UTF-8 com proteção contra Formula Injection', () => {
    expect(buildTeamChatChannelSlug('João Pedro Ávila')).toBe('equipe-joao-pedro-avila');
    expect(buildTeamChatChannelSlug('   ')).toBe('equipe-gestor');

    const unsafeEmployees: Employee[] = sampleEmployees.map((emp) =>
      emp.id === 'col-2' ? { ...emp, name: '=CMD|calc' } : emp
    );
    const built = buildManagerGroups(unsafeEmployees, { todayIso: '2026-12-22' });
    const csv = buildManagerGroupsCsv(built.groups, built.unassignedEmployees);

    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[0].split(';')).toHaveLength(13);
    expect(lines.some((l) => l.includes("'=CMD|calc"))).toBe(true);
    expect(lines.some((l) => l.includes('Gestor Principal') && l.includes('Sergio Nauffal'))).toBe(true);
    expect(lines.some((l) => l.includes('Co-gestão / Backup') && l.includes('Ale Arrais'))).toBe(true);
    expect(lines.some((l) => l.includes('(Sem liderados vinculados)') && l.includes('Grupo vazio'))).toBe(true);
    expect(lines.some((l) => l.includes('Sem Gestor Vinculado') && l.includes('Rosangela Souza'))).toBe(true);
  });
});
