import { Employee } from '@/types';

export interface ManagerGroupMeta {
  id?: string;
  managerId: string;
  name: string;
  description?: string | null;
}

export type ManagerGroupMetaMap = Record<string, ManagerGroupMeta>;

export interface TeamSubGroup {
  id: string;
  companyId?: string;
  managerId: string;
  name: string;
  description?: string | null;
  color?: string | null;
  memberIds: string[];
}

export type TeamGroupFilterKind = 'all' | 'manager' | 'subteam' | 'unassigned';

export interface TeamGroupFilterOption {
  value: string;
  kind: 'manager' | 'subteam' | 'unassigned';
  id: string;
  label: string;
  shortLabel: string;
  managerId?: string;
  managerName?: string;
  memberCount: number;
}

export const UNASSIGNED_GROUP_FILTER_VALUE = '__unassigned__';
const MANAGER_PREFIX = 'manager:';
const SUBTEAM_PREFIX = 'subteam:';

export function makeManagerGroupFilterValue(managerId: string): string {
  return `${MANAGER_PREFIX}${managerId}`;
}

export function makeSubTeamFilterValue(subTeamId: string): string {
  return `${SUBTEAM_PREFIX}${subTeamId}`;
}

export function parseTeamGroupFilterValue(value?: string | null): {
  kind: TeamGroupFilterKind;
  id: string;
} {
  const raw = String(value || '').trim();
  if (!raw || raw === 'all') {
    return { kind: 'all', id: '' };
  }
  if (raw === UNASSIGNED_GROUP_FILTER_VALUE) {
    return { kind: 'unassigned', id: UNASSIGNED_GROUP_FILTER_VALUE };
  }
  if (raw.startsWith(MANAGER_PREFIX)) {
    const id = raw.slice(MANAGER_PREFIX.length).trim();
    return id ? { kind: 'manager', id } : { kind: 'all', id: '' };
  }
  if (raw.startsWith(SUBTEAM_PREFIX)) {
    const id = raw.slice(SUBTEAM_PREFIX.length).trim();
    return id ? { kind: 'subteam', id } : { kind: 'all', id: '' };
  }
  // Retrocompatibilidade para UUID/ID puro de gestor
  return { kind: 'manager', id: raw };
}

export function sanitizeGroupName(raw?: string | null): string {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

export function sanitizeGroupDescription(raw?: string | null): string {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

/**
 * Regra canônica compartilhada para identificar líderes elegíveis a encabeçar um grupo de equipe.
 */
export function isTeamGroupLeader(
  emp: Employee,
  referencedManagerIds?: Set<string>
): boolean {
  if (!emp) return false;
  const roleLower = (emp.role || '').toLowerCase();
  const id = String(emp.id || '');
  return (
    emp.roleType === 'gestor' ||
    emp.roleType === 'rh' ||
    Boolean(emp.isRh) ||
    Boolean(emp.isMasterManager) ||
    roleLower.includes('gestor') ||
    roleLower.includes('gerente') ||
    id.startsWith('mgr-') ||
    Boolean(referencedManagerIds?.has(emp.id))
  );
}

function collectReferencedManagerIds(employees: Employee[]): Set<string> {
  const empIds = new Set(employees.map((e) => e.id));
  const referenced = new Set<string>();
  for (const emp of employees) {
    for (const mgrId of emp.managerIds || []) {
      if (mgrId && mgrId !== emp.id && empIds.has(mgrId)) {
        referenced.add(mgrId);
      }
    }
  }
  return referenced;
}

function getLeaderIdSet(employees: Employee[]): {
  leaders: Employee[];
  leaderIdSet: Set<string>;
} {
  const referenced = collectReferencedManagerIds(employees);
  const leaders = employees
    .filter((emp) => isTeamGroupLeader(emp, referenced))
    .sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR', {
        sensitivity: 'base',
      })
    );
  return {
    leaders,
    leaderIdSet: new Set(leaders.map((l) => l.id)),
  };
}

export function resolveGroupDisplayName(
  manager: Pick<Employee, 'id' | 'name'>,
  groupMetaMap?: ManagerGroupMetaMap
): string {
  const custom = sanitizeGroupName(groupMetaMap?.[manager.id]?.name);
  if (custom) return custom;
  return `Equipe de ${manager.name || 'Gestor'}`;
}

export function resolveGroupSelectLabel(
  manager: Pick<Employee, 'id' | 'name'>,
  groupMetaMap?: ManagerGroupMetaMap
): string {
  const custom = sanitizeGroupName(groupMetaMap?.[manager.id]?.name);
  if (custom) return `${custom} (${manager.name || 'Gestor'})`;
  return `Equipe de ${manager.name || 'Gestor'}`;
}

export function buildTeamGroupFilterOptions(params: {
  employees: Employee[];
  groupMetaMap?: ManagerGroupMetaMap;
  subTeams?: TeamSubGroup[];
  includeManagerGroups?: boolean;
  includeUnassigned?: boolean;
  scopedManagerId?: string;
}): TeamGroupFilterOption[] {
  const safeEmployees = (params.employees || []).filter(Boolean);
  const empById = new Map(safeEmployees.map((e) => [e.id, e]));
  const { leaders, leaderIdSet } = getLeaderIdSet(safeEmployees);
  const options: TeamGroupFilterOption[] = [];

  if (params.includeManagerGroups) {
    for (const leader of leaders) {
      const memberCount = safeEmployees.filter(
        (e) => e.id !== leader.id && (e.managerIds || []).includes(leader.id)
      ).length;
      const shortLabel = resolveGroupDisplayName(leader, params.groupMetaMap);
      const label = resolveGroupSelectLabel(leader, params.groupMetaMap);
      options.push({
        value: makeManagerGroupFilterValue(leader.id),
        kind: 'manager',
        id: leader.id,
        label,
        shortLabel,
        managerId: leader.id,
        managerName: leader.name,
        memberCount,
      });
    }
  }

  const safeSubTeams = (params.subTeams || [])
    .filter((st) => {
      if (!st || !st.id || !sanitizeGroupName(st.name)) return false;
      if (params.scopedManagerId && st.managerId !== params.scopedManagerId) {
        return false;
      }
      return true;
    })
    .sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR', {
        sensitivity: 'base',
      })
    );

  for (const st of safeSubTeams) {
    const cleanName = sanitizeGroupName(st.name);
    const manager = empById.get(st.managerId);
    const managerDisplay = manager
      ? resolveGroupDisplayName(manager, params.groupMetaMap)
      : '';
    const uniqueActiveMembers = new Set(
      (st.memberIds || []).filter((id) => id && id !== st.managerId && empById.has(id))
    );
    const label = params.scopedManagerId
      ? cleanName
      : managerDisplay
        ? `${cleanName} • ${managerDisplay}`
        : cleanName;

    options.push({
      value: makeSubTeamFilterValue(st.id),
      kind: 'subteam',
      id: st.id,
      label,
      shortLabel: cleanName,
      managerId: st.managerId,
      managerName: manager?.name,
      memberCount: uniqueActiveMembers.size,
    });
  }

  if (params.includeUnassigned) {
    const unassignedCount = safeEmployees.filter((emp) => {
      if (leaderIdSet.has(emp.id)) return false;
      const validMgrs = (emp.managerIds || []).filter(
        (id) => id && id !== emp.id && leaderIdSet.has(id)
      );
      return validMgrs.length === 0;
    }).length;

    if (unassignedCount > 0) {
      options.push({
        value: UNASSIGNED_GROUP_FILTER_VALUE,
        kind: 'unassigned',
        id: UNASSIGNED_GROUP_FILTER_VALUE,
        label: 'Sem Gestor Vinculado',
        shortLabel: 'Sem Gestor',
        memberCount: unassignedCount,
      });
    }
  }

  return options;
}

/**
 * Resolve o conjunto exato de IDs de colaboradores pertencentes ao filtro selecionado.
 * Retorna `null` quando nenhum filtro de grupo/equipe está ativo ('all' ou vazio).
 * Regra aprovada: ao selecionar o grupo de um gestor, retorna SOMENTE os liderados.
 */
export function resolveFilteredGroupMemberIds(params: {
  groupFilter?: string | null;
  employees: Employee[];
  subTeams?: TeamSubGroup[];
}): Set<string> | null {
  const parsed = parseTeamGroupFilterValue(params.groupFilter);
  if (parsed.kind === 'all') return null;

  const safeEmployees = (params.employees || []).filter(Boolean);

  if (parsed.kind === 'manager') {
    const ids = new Set<string>();
    for (const emp of safeEmployees) {
      if (emp.id !== parsed.id && (emp.managerIds || []).includes(parsed.id)) {
        ids.add(emp.id);
      }
    }
    return ids;
  }

  if (parsed.kind === 'subteam') {
    const subTeam = (params.subTeams || []).find((st) => st.id === parsed.id);
    const ids = new Set<string>();
    if (!subTeam) return ids;
    const validEmpIds = new Set(safeEmployees.map((e) => e.id));
    for (const memberId of subTeam.memberIds || []) {
      if (memberId && memberId !== subTeam.managerId && validEmpIds.has(memberId)) {
        ids.add(memberId);
      }
    }
    return ids;
  }

  // unassigned
  const { leaderIdSet } = getLeaderIdSet(safeEmployees);
  const ids = new Set<string>();
  for (const emp of safeEmployees) {
    if (leaderIdSet.has(emp.id)) continue;
    const validMgrs = (emp.managerIds || []).filter(
      (id) => id && id !== emp.id && leaderIdSet.has(id)
    );
    if (validMgrs.length === 0) {
      ids.add(emp.id);
    }
  }
  return ids;
}

export function matchesTeamGroupFilter(
  employee: Employee | undefined,
  groupFilter: string | undefined | null,
  employees: Employee[],
  subTeams?: TeamSubGroup[]
): boolean {
  const memberIds = resolveFilteredGroupMemberIds({
    groupFilter,
    employees,
    subTeams,
  });
  if (memberIds === null) return true;
  if (!employee?.id) return false;
  return memberIds.has(employee.id);
}

/**
 * Resolve o texto exibido na coluna "Grupo / Equipe" de exportações CSV.
 */
export function resolveEmployeeGroupLabels(
  employee: Employee | undefined,
  employees: Employee[],
  groupMetaMap?: ManagerGroupMetaMap,
  subTeams?: TeamSubGroup[]
): string {
  if (!employee) return '—';
  const safeEmployees = (employees || []).filter(Boolean);
  const empById = new Map(safeEmployees.map((e) => [e.id, e]));
  const { leaderIdSet } = getLeaderIdSet(safeEmployees);

  const labels: string[] = [];
  const seen = new Set<string>();

  const validManagerIds = (employee.managerIds || []).filter(
    (id) => id && id !== employee.id && leaderIdSet.has(id)
  );
  for (const mgrId of validManagerIds) {
    const mgr = empById.get(mgrId);
    if (!mgr) continue;
    const label = resolveGroupDisplayName(mgr, groupMetaMap);
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }

  for (const st of subTeams || []) {
    if (!st?.memberIds?.includes(employee.id)) continue;
    const stName = sanitizeGroupName(st.name);
    if (stName && !seen.has(stName)) {
      seen.add(stName);
      labels.push(stName);
    }
  }

  if (labels.length === 0) {
    if (leaderIdSet.has(employee.id)) {
      return resolveGroupDisplayName(employee, groupMetaMap);
    }
    return 'Sem Grupo';
  }

  return labels.join(' / ');
}

function toAsciiSlug(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/**
 * Gera slug ASCII limpo para nomes de arquivos CSV quando há filtro de grupo/equipe ativo.
 */
export function buildGroupFilenameSlug(
  groupFilter: string | undefined | null,
  employees: Employee[],
  groupMetaMap?: ManagerGroupMetaMap,
  subTeams?: TeamSubGroup[]
): string {
  const parsed = parseTeamGroupFilterValue(groupFilter);
  if (parsed.kind === 'all') return '';
  if (parsed.kind === 'unassigned') return 'sem-gestor';

  if (parsed.kind === 'subteam') {
    const subTeam = (subTeams || []).find((st) => st.id === parsed.id);
    return toAsciiSlug(subTeam?.name || 'equipe') || 'equipe';
  }

  const manager = (employees || []).find((e) => e.id === parsed.id);
  if (!manager) return 'grupo';
  return toAsciiSlug(resolveGroupDisplayName(manager, groupMetaMap)) || 'grupo';
}
