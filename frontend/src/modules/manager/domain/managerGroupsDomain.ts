import { AbsenceJustification, Employee, TimeOffRequest } from '@/types';
import { sanitizeCsvCell } from '@/shared/utils/security';
import {
  isDateWithinTimeOffPeriod,
  normalizeIsoDatePart,
} from '@/shared/utils/timeOffTypes';
import {
  ManagerGroupMetaMap,
  TeamSubGroup,
  isTeamGroupLeader,
  resolveGroupDisplayName,
  sanitizeGroupDescription,
  sanitizeGroupName,
} from '@/shared/utils/teamGroupUtils';

export interface ManagerGroupContractBreakdown {
  clt: number;
  pj: number;
  temporario: number;
}

export interface ManagerGroupOperationalSummary {
  onTimeOffTodayIds: string[];
  onTimeOffTodayCount: number;
  pendingRequestsCount: number;
  pendingJustificationsCount: number;
  totalPendingCount: number;
}

export interface ManagerTeamGroup {
  manager: Employee;
  members: Employee[];
  departments: string[];
  contractBreakdown: ManagerGroupContractBreakdown;
  sharedMemberIds: string[];
  backupManagersByMemberId: Record<string, Employee[]>;
  totalWeeklyHours: number;
  operational: ManagerGroupOperationalSummary;
  customName?: string | null;
  description?: string | null;
  displayName: string;
  subTeams: TeamSubGroup[];
}

export interface ManagerGroupsBuildResult {
  groups: ManagerTeamGroup[];
  unassignedEmployees: Employee[];
  stats: {
    totalGroups: number;
    groupsWithMembers: number;
    emptyGroups: number;
    totalLinkedMembers: number;
    unassignedCount: number;
    totalOnTimeOffToday: number;
    totalPendingApprovals: number;
    avgTeamSize: number;
  };
}

export type ManagerGroupsStatusFilter = 'all' | 'with_members' | 'empty' | 'unassigned';

export interface ManagerGroupsFilter {
  searchQuery?: string;
  department?: string;
  statusFilter?: ManagerGroupsStatusFilter;
}

function normalizeText(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function parseLegacyEndDateFromReason(reason?: string | null): string | undefined {
  const match = String(reason || '').match(/\[FIM:(\d{4}-\d{2}-\d{2})\]/i);
  return match ? match[1] : undefined;
}

function getUniqueValidManagerIds(
  emp: Employee,
  validLeaderIds: Set<string>
): string[] {
  const raw = Array.isArray(emp.managerIds) ? emp.managerIds : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of raw) {
    if (!id || id === emp.id || !validLeaderIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function formatContractLabel(contractType?: Employee['contractType']): string {
  if (contractType === 'PJ') return 'PJ';
  if (contractType === 'TEMPORARIO') return 'Temporário';
  return 'CLT';
}

function sortByNamePtBr(a: Employee, b: Employee): number {
  return String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR', {
    sensitivity: 'base',
  });
}

/**
 * Identifica se um colaborador é um líder elegível para encabeçar um grupo de equipe.
 */
export function isManagerLeader(
  emp: Employee,
  referencedManagerIds?: Set<string>
): boolean {
  return isTeamGroupLeader(emp, referencedManagerIds);
}

/**
 * Agrupa colaboradores ativos por gestor (tabela M:N TAB_Gestor_Colaborador -> managerIds),
 * calculando quebras por regime, departamentos, co-gestores/backup, indicadores operacionais
 * (férias/folga hoje e pendências), nomes personalizados, sub-equipes e colaboradores sem gestor.
 */
export function buildManagerGroups(
  employees: Employee[],
  options?: {
    requests?: TimeOffRequest[];
    justifications?: AbsenceJustification[];
    todayIso?: string;
    groupMetaByManagerId?: ManagerGroupMetaMap;
    subTeams?: TeamSubGroup[];
  }
): ManagerGroupsBuildResult {
  const safeEmployees = (employees || []).filter(Boolean);
  const employeeById = new Map<string, Employee>();
  for (const emp of safeEmployees) {
    employeeById.set(emp.id, emp);
  }

  // Coleta IDs de gestores efetivamente referenciados em vínculos M:N ativos
  const referencedManagerIds = new Set<string>();
  for (const emp of safeEmployees) {
    for (const mgrId of emp.managerIds || []) {
      if (mgrId && mgrId !== emp.id && employeeById.has(mgrId)) {
        referencedManagerIds.add(mgrId);
      }
    }
  }

  const leaders = safeEmployees
    .filter((emp) => isManagerLeader(emp, referencedManagerIds))
    .sort(sortByNamePtBr);
  const leaderIdSet = new Set(leaders.map((l) => l.id));

  // Pré-calcula IDs válidos de gestores por colaborador (descarta gestores inativos ou auto-vínculos)
  const validManagersByEmpId = new Map<string, string[]>();
  for (const emp of safeEmployees) {
    validManagersByEmpId.set(emp.id, getUniqueValidManagerIds(emp, leaderIdSet));
  }

  // Pré-calcula ausências aprovadas na data alvo e pendências por colaborador
  const todayIso = normalizeIsoDatePart(options?.todayIso);
  const onTimeOffTodaySet = new Set<string>();
  const pendingRequestsByEmp = new Map<string, number>();
  const pendingRequestIdsByLeader = new Map<string, Set<string>>();
  const uniquePendingReqIds = new Set<string>();
  const uniquePendingJustIds = new Set<string>();

  for (const req of options?.requests || []) {
    if (!req || !req.employeeId) continue;

    if (
      todayIso &&
      req.type === 'time_off' &&
      req.status === 'approved'
    ) {
      const startIso = normalizeIsoDatePart(req.date);
      const endIso =
        normalizeIsoDatePart(req.endDate || parseLegacyEndDateFromReason(req.reason)) ||
        startIso;
      if (startIso && isDateWithinTimeOffPeriod(todayIso, startIso, endIso)) {
        onTimeOffTodaySet.add(req.employeeId);
      }
    }

    if (
      req.status === 'pending' &&
      !(req.type === 'swap' && req.peerStatus === 'pending')
    ) {
      pendingRequestsByEmp.set(
        req.employeeId,
        (pendingRequestsByEmp.get(req.employeeId) || 0) + 1
      );
      const empManagers = validManagersByEmpId.get(req.employeeId) || [];
      if (empManagers.length > 0) {
        uniquePendingReqIds.add(req.id);
        for (const mgrId of empManagers) {
          let set = pendingRequestIdsByLeader.get(mgrId);
          if (!set) {
            set = new Set<string>();
            pendingRequestIdsByLeader.set(mgrId, set);
          }
          set.add(req.id);
        }
      }
    }
  }

  const pendingJustificationsByEmp = new Map<string, number>();
  for (const just of options?.justifications || []) {
    if (!just || !just.employeeId || just.status !== 'pending') continue;
    pendingJustificationsByEmp.set(
      just.employeeId,
      (pendingJustificationsByEmp.get(just.employeeId) || 0) + 1
    );
    const empManagers = validManagersByEmpId.get(just.employeeId) || [];
    if (empManagers.length > 0) {
      uniquePendingJustIds.add(just.id);
    }
  }

  const linkedMemberIdSet = new Set<string>();
  const globalOnTimeOffLinkedSet = new Set<string>();

  const groups: ManagerTeamGroup[] = leaders.map((manager) => {
    const members = safeEmployees
      .filter((emp) => {
        if (emp.id === manager.id) return false;
        const mgrIds = validManagersByEmpId.get(emp.id) || [];
        return mgrIds.includes(manager.id);
      })
      .sort(sortByNamePtBr);

    const deptSet = new Set<string>();
    const contractBreakdown: ManagerGroupContractBreakdown = {
      clt: 0,
      pj: 0,
      temporario: 0,
    };
    const sharedMemberIds: string[] = [];
    const backupManagersByMemberId: Record<string, Employee[]> = {};
    const onTimeOffTodayIds: string[] = [];
    let totalWeeklyHours = 0;
    let pendingRequestsCount = 0;
    let pendingJustificationsCount = 0;

    for (const member of members) {
      linkedMemberIdSet.add(member.id);

      const dept = (member.department || '').trim();
      if (dept) deptSet.add(dept);

      if (member.contractType === 'PJ') {
        contractBreakdown.pj += 1;
      } else if (member.contractType === 'TEMPORARIO') {
        contractBreakdown.temporario += 1;
      } else {
        contractBreakdown.clt += 1;
      }

      totalWeeklyHours += Number(member.standardHoursPerWeek) || 0;

      const mgrIds = validManagersByEmpId.get(member.id) || [];
      if (mgrIds.length > 1) {
        sharedMemberIds.push(member.id);
        backupManagersByMemberId[member.id] = mgrIds
          .filter((id) => id !== manager.id)
          .map((id) => employeeById.get(id))
          .filter((e): e is Employee => Boolean(e))
          .sort(sortByNamePtBr);
      }

      if (onTimeOffTodaySet.has(member.id)) {
        onTimeOffTodayIds.push(member.id);
        globalOnTimeOffLinkedSet.add(member.id);
      }

      pendingRequestsCount += pendingRequestsByEmp.get(member.id) || 0;
      pendingJustificationsCount += pendingJustificationsByEmp.get(member.id) || 0;
    }

    const meta = options?.groupMetaByManagerId?.[manager.id];
    const customName = sanitizeGroupName(meta?.name) || null;
    const description = sanitizeGroupDescription(meta?.description) || null;
    const displayName = resolveGroupDisplayName(manager, options?.groupMetaByManagerId);
    const managerSubTeams = (options?.subTeams || [])
      .filter((st) => st && st.managerId === manager.id && sanitizeGroupName(st.name))
      .map((st) => ({
        ...st,
        name: sanitizeGroupName(st.name),
        memberIds: (st.memberIds || []).filter(
          (id) => Boolean(id) && id !== manager.id && employeeById.has(id)
        ),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));

    return {
      manager,
      members,
      departments: Array.from(deptSet).sort((a, b) =>
        a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })
      ),
      contractBreakdown,
      sharedMemberIds,
      backupManagersByMemberId,
      totalWeeklyHours,
      operational: {
        onTimeOffTodayIds,
        onTimeOffTodayCount: onTimeOffTodayIds.length,
        pendingRequestsCount,
        pendingJustificationsCount,
        totalPendingCount: pendingRequestsCount + pendingJustificationsCount,
      },
      customName,
      description,
      displayName,
      subTeams: managerSubTeams,
    };
  });

  // Ordena grupos com equipe primeiro, depois alfabeticamente pelo nome do gestor
  groups.sort((a, b) => {
    const aHas = a.members.length > 0 ? 0 : 1;
    const bHas = b.members.length > 0 ? 0 : 1;
    if (aHas !== bHas) return aHas - bHas;
    return sortByNamePtBr(a.manager, b.manager);
  });

  // Colaboradores não-líderes sem nenhum gestor ativo vinculado
  const unassignedEmployees = safeEmployees
    .filter((emp) => {
      if (leaderIdSet.has(emp.id)) return false;
      const mgrIds = validManagersByEmpId.get(emp.id) || [];
      return mgrIds.length === 0;
    })
    .sort(sortByNamePtBr);

  const groupsWithMembers = groups.filter((g) => g.members.length > 0).length;
  const totalLinkedMembers = linkedMemberIdSet.size;

  return {
    groups,
    unassignedEmployees,
    stats: {
      totalGroups: groups.length,
      groupsWithMembers,
      emptyGroups: groups.length - groupsWithMembers,
      totalLinkedMembers,
      unassignedCount: unassignedEmployees.length,
      totalOnTimeOffToday: globalOnTimeOffLinkedSet.size,
      totalPendingApprovals: uniquePendingReqIds.size + uniquePendingJustIds.size,
      avgTeamSize:
        groups.length > 0
          ? Number((totalLinkedMembers / groups.length).toFixed(1))
          : 0,
    },
  };
}

/**
 * Filtra grupos e colaboradores sem gestor compartilhando busca textual, departamento e status.
 */
export function filterManagerGroups(
  result: ManagerGroupsBuildResult,
  filter: ManagerGroupsFilter
): { groups: ManagerTeamGroup[]; unassignedEmployees: Employee[] } {
  const q = normalizeText(filter.searchQuery);
  const dept = (filter.department || 'all').trim();
  const hasDeptFilter = Boolean(dept && dept !== 'all');
  const statusFilter: ManagerGroupsStatusFilter = filter.statusFilter || 'all';

  const matchesEmpText = (emp: Employee) => {
    if (!q) return true;
    return (
      normalizeText(emp.name).includes(q) ||
      normalizeText(emp.role).includes(q) ||
      normalizeText(emp.email).includes(q) ||
      normalizeText(emp.registrationId).includes(q) ||
      normalizeText(emp.department).includes(q)
    );
  };

  const matchesEmpDept = (emp: Employee) => {
    if (!hasDeptFilter) return true;
    return (emp.department || '').trim() === dept;
  };

  const filteredUnassigned =
    statusFilter === 'with_members' || statusFilter === 'empty'
      ? []
      : result.unassignedEmployees.filter(
          (emp) => matchesEmpText(emp) && matchesEmpDept(emp)
        );

  if (statusFilter === 'unassigned') {
    return {
      groups: [],
      unassignedEmployees: filteredUnassigned,
    };
  }

  const filteredGroups: ManagerTeamGroup[] = [];

  for (const group of result.groups) {
    if (statusFilter === 'with_members' && group.members.length === 0) continue;
    if (statusFilter === 'empty' && group.members.length > 0) continue;

    const groupMetaMatchesText =
      Boolean(q) &&
      (normalizeText(group.customName).includes(q) ||
        normalizeText(group.displayName).includes(q) ||
        normalizeText(group.description).includes(q) ||
        (group.subTeams || []).some((st) => normalizeText(st.name).includes(q)));
    const managerMatchesText = matchesEmpText(group.manager) || groupMetaMatchesText;
    const managerMatchesDept = matchesEmpDept(group.manager);
    const deptFilteredMembers = group.members.filter(matchesEmpDept);
    const matchingMembers = q
      ? deptFilteredMembers.filter(matchesEmpText)
      : deptFilteredMembers;

    if (!q && !hasDeptFilter) {
      filteredGroups.push(group);
      continue;
    }

    if (q && !hasDeptFilter) {
      if (managerMatchesText) {
        filteredGroups.push(group);
      } else if (matchingMembers.length > 0) {
        filteredGroups.push({
          ...group,
          members: matchingMembers,
        });
      }
      continue;
    }

    if (!q && hasDeptFilter) {
      if (managerMatchesDept || deptFilteredMembers.length > 0) {
        filteredGroups.push({
          ...group,
          members: deptFilteredMembers.length > 0 ? deptFilteredMembers : group.members,
        });
      }
      continue;
    }

    // Busca textual + filtro de departamento simultâneos
    if (managerMatchesText && (managerMatchesDept || deptFilteredMembers.length > 0)) {
      filteredGroups.push({
        ...group,
        members: deptFilteredMembers,
      });
    } else if (matchingMembers.length > 0) {
      filteredGroups.push({
        ...group,
        members: matchingMembers,
      });
    }
  }

  return {
    groups: filteredGroups,
    unassignedEmployees: filteredUnassigned,
  };
}

/**
 * Gera os registros atualizados para vincular colaboradores em lote a um gestor.
 * - mode === 'transfer': substitui o(s) gestor(es) atual(is) por targetManagerId.
 * - mode === 'co_manage': preserva o gestor principal (índice 0) e adiciona targetManagerId como co-gestor.
 */
export function buildAssignMembersUpdates(params: {
  employees: Employee[];
  targetManagerId: string;
  memberIds: string[];
  mode: 'transfer' | 'co_manage';
}): Employee[] {
  const { employees, targetManagerId, memberIds, mode } = params;
  if (!targetManagerId || !memberIds || memberIds.length === 0) return [];

  const targetSet = new Set(memberIds.filter((id) => id && id !== targetManagerId));
  if (targetSet.size === 0) return [];

  const updates: Employee[] = [];
  for (const emp of employees || []) {
    if (!emp || !targetSet.has(emp.id)) continue;
    const current = Array.from(
      new Set((emp.managerIds || []).filter((id) => id && id !== emp.id))
    );

    const next =
      mode === 'transfer'
        ? [targetManagerId]
        : current.includes(targetManagerId)
          ? current
          : [...current, targetManagerId];

    if (!areStringArraysEqual(current, next)) {
      updates.push({
        ...emp,
        managerIds: next,
      });
    }
  }
  return updates;
}

/**
 * Adiciona um segundo gestor (co-gestor / backup de férias) aos liderados selecionados
 * de um gestor principal, preservando a posição do gestor principal.
 */
export function buildAddBackupManagerUpdates(params: {
  employees: Employee[];
  primaryManagerId: string;
  backupManagerId: string;
  memberIds?: string[];
}): Employee[] {
  const { employees, primaryManagerId, backupManagerId, memberIds } = params;
  if (
    !primaryManagerId ||
    !backupManagerId ||
    primaryManagerId === backupManagerId
  ) {
    return [];
  }

  const filterSet =
    memberIds && memberIds.length > 0 ? new Set(memberIds) : null;
  const updates: Employee[] = [];

  for (const emp of employees || []) {
    if (!emp || emp.id === primaryManagerId || emp.id === backupManagerId) {
      continue;
    }
    if (filterSet && !filterSet.has(emp.id)) continue;

    const current = Array.from(
      new Set((emp.managerIds || []).filter((id) => id && id !== emp.id))
    );
    if (!current.includes(primaryManagerId)) continue;
    if (current.includes(backupManagerId)) continue;

    updates.push({
      ...emp,
      managerIds: [...current, backupManagerId],
    });
  }

  return updates;
}

/**
 * Desvincula um colaborador apenas do gestor informado, mantendo outros co-gestores intactos.
 */
export function buildRemoveMemberFromGroupUpdate(
  employee: Employee,
  managerId: string
): Employee | null {
  if (!employee || !managerId) return null;
  const current = Array.from(
    new Set((employee.managerIds || []).filter((id) => id && id !== employee.id))
  );
  if (!current.includes(managerId)) return null;

  return {
    ...employee,
    managerIds: current.filter((id) => id !== managerId),
  };
}

/**
 * Transfere todos os liderados de um gestor para outro, preservando co-gestores adicionais,
 * sem auto-vínculo e sem duplicidade de IDs.
 */
export function buildTransferTeamUpdates(params: {
  employees: Employee[];
  fromManagerId: string;
  toManagerId: string;
}): Employee[] {
  const { employees, fromManagerId, toManagerId } = params;
  if (!fromManagerId || !toManagerId || fromManagerId === toManagerId) {
    return [];
  }

  const updates: Employee[] = [];
  for (const emp of employees || []) {
    if (!emp || emp.id === fromManagerId || emp.id === toManagerId) continue;

    const current = Array.from(
      new Set((emp.managerIds || []).filter((id) => id && id !== emp.id))
    );
    if (!current.includes(fromManagerId)) continue;

    const next: string[] = [];
    for (const id of current) {
      const mapped = id === fromManagerId ? toManagerId : id;
      if (mapped && mapped !== emp.id && !next.includes(mapped)) {
        next.push(mapped);
      }
    }

    if (!areStringArraysEqual(current, next)) {
      updates.push({
        ...emp,
        managerIds: next,
      });
    }
  }

  return updates;
}

/**
 * Gera slug padronizado para o canal de grupo do Chat da Equipe vinculado a um gestor.
 */
export function buildTeamChatChannelSlug(managerName: string): string {
  const slug = String(managerName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const full = `equipe-${slug || 'gestor'}`;
  return full.slice(0, 42).replace(/-+$/g, '');
}

/**
 * Gera planilha CSV UTF-8 (separador ";") do organograma de grupos por gestor,
 * protegida contra Formula Injection via sanitizeCsvCell.
 */
export function buildManagerGroupsCsv(
  groups: ManagerTeamGroup[],
  unassignedEmployees: Employee[]
): string {
  const headers = [
    'Grupo / Equipe',
    'Gestor',
    'Cargo do Gestor',
    'Departamento do Gestor',
    'Colaborador',
    'Matrícula',
    'Cargo',
    'Departamento',
    'Regime',
    'Jornada Semanal (h)',
    'Tipo de Vínculo',
    'Co-gestores',
    'Sub-equipes / Turmas',
  ];

  const rows: string[] = [];

  for (const group of groups || []) {
    const mgr = group.manager;
    const groupDisplayName = group.displayName || `Equipe de ${mgr.name || 'Gestor'}`;
    if (group.members.length === 0) {
      rows.push(
        [
          sanitizeCsvCell(groupDisplayName),
          sanitizeCsvCell(mgr.name || '—'),
          sanitizeCsvCell(mgr.role || '—'),
          sanitizeCsvCell(mgr.department || '—'),
          sanitizeCsvCell('(Sem liderados vinculados)'),
          sanitizeCsvCell('—'),
          sanitizeCsvCell('—'),
          sanitizeCsvCell('—'),
          sanitizeCsvCell('—'),
          0,
          sanitizeCsvCell('Grupo vazio'),
          sanitizeCsvCell('—'),
          sanitizeCsvCell('—'),
        ].join(';')
      );
      continue;
    }

    for (const member of group.members) {
      const validIds = (member.managerIds || []).filter(Boolean);
      const isPrimary = validIds[0] === mgr.id;
      const coManagers = (group.backupManagersByMemberId[member.id] || [])
        .map((co) => co.name)
        .filter(Boolean)
        .join(', ');
      const memberSubTeams = (group.subTeams || [])
        .filter((st) => st.memberIds.includes(member.id))
        .map((st) => st.name)
        .join(', ');

      rows.push(
        [
          sanitizeCsvCell(groupDisplayName),
          sanitizeCsvCell(mgr.name || '—'),
          sanitizeCsvCell(mgr.role || '—'),
          sanitizeCsvCell(mgr.department || '—'),
          sanitizeCsvCell(member.name || '—'),
          sanitizeCsvCell(member.registrationId || '—'),
          sanitizeCsvCell(member.role || '—'),
          sanitizeCsvCell(member.department || '—'),
          sanitizeCsvCell(formatContractLabel(member.contractType)),
          Number(member.standardHoursPerWeek) || 0,
          sanitizeCsvCell(isPrimary ? 'Gestor Principal' : 'Co-gestão / Backup'),
          sanitizeCsvCell(coManagers || '—'),
          sanitizeCsvCell(memberSubTeams || '—'),
        ].join(';')
      );
    }
  }

  for (const orphan of unassignedEmployees || []) {
    rows.push(
      [
        sanitizeCsvCell('Sem Grupo'),
        sanitizeCsvCell('Sem Gestor Vinculado'),
        sanitizeCsvCell('—'),
        sanitizeCsvCell('—'),
        sanitizeCsvCell(orphan.name || '—'),
        sanitizeCsvCell(orphan.registrationId || '—'),
        sanitizeCsvCell(orphan.role || '—'),
        sanitizeCsvCell(orphan.department || '—'),
        sanitizeCsvCell(formatContractLabel(orphan.contractType)),
        Number(orphan.standardHoursPerWeek) || 0,
        sanitizeCsvCell('Sem vínculo'),
        sanitizeCsvCell('—'),
        sanitizeCsvCell('—'),
      ].join(';')
    );
  }

  return '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
}
