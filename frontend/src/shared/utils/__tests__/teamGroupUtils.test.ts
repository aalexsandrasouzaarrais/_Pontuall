import { describe, expect, it } from 'vitest';
import type { Employee } from '@/types';
import {
  UNASSIGNED_GROUP_FILTER_VALUE,
  buildGroupFilenameSlug,
  buildTeamGroupFilterOptions,
  makeManagerGroupFilterValue,
  makeSubTeamFilterValue,
  matchesTeamGroupFilter,
  parseTeamGroupFilterValue,
  resolveEmployeeGroupLabels,
  resolveFilteredGroupMemberIds,
  resolveGroupDisplayName,
  resolveGroupSelectLabel,
  sanitizeGroupName,
} from '../teamGroupUtils';

function makeEmployee(overrides: Partial<Employee>): Employee {
  return {
    id: overrides.id || 'emp-1',
    name: overrides.name || 'Colaborador',
    role: overrides.role || 'Analista',
    department: overrides.department || 'Operações',
    email: overrides.email || 'colab@empresa.com',
    avatar: '',
    phone: '',
    standardHoursPerWeek: 40,
    roleType: 'colaborador',
    contractType: 'CLT',
    ...overrides,
  };
}

const mgrCarlos = makeEmployee({
  id: 'mgr-carlos',
  name: 'Carlos Silva',
  role: 'Gestor Operacional',
  roleType: 'gestor',
});

const colabAna = makeEmployee({
  id: 'emp-ana',
  name: 'Ana Souza',
  managerIds: ['mgr-carlos'],
});

const colabBruno = makeEmployee({
  id: 'emp-bruno',
  name: 'Bruno Lima',
  managerIds: ['mgr-carlos'],
});

const colabOrphan = makeEmployee({
  id: 'emp-orphan',
  name: 'Daniela Costa',
  managerIds: [],
});

const rhUser = makeEmployee({
  id: 'rh-1',
  name: 'Maria RH',
  role: 'RH Admin',
  roleType: 'rh',
  isRh: true,
});

const employees = [mgrCarlos, colabAna, colabBruno, colabOrphan, rhUser];

const groupMeta = {
  'mgr-carlos': {
    managerId: 'mgr-carlos',
    name: 'Operação Loja Centro',
  },
};

const subTeams = [
  {
    id: 'st-manha',
    managerId: 'mgr-carlos',
    name: 'Equipe Manhã',
    memberIds: ['emp-ana'],
  },
  {
    id: 'st-noite',
    managerId: 'mgr-carlos',
    name: 'Equipe Noite',
    memberIds: ['emp-bruno'],
  },
];

describe('teamGroupUtils', () => {
  it('sanitiza nomes removendo espaços excedentes e limitando a 80 chars', () => {
    expect(sanitizeGroupName('  Squad   Comercial  ')).toBe('Squad Comercial');
    expect(sanitizeGroupName('A'.repeat(120)).length).toBe(80);
  });

  it('resolve nomes personalizados e rótulos para dropdown', () => {
    expect(resolveGroupDisplayName(mgrCarlos, groupMeta)).toBe('Operação Loja Centro');
    expect(resolveGroupSelectLabel(mgrCarlos, groupMeta)).toBe(
      'Operação Loja Centro (Carlos Silva)'
    );
    expect(resolveGroupDisplayName(mgrCarlos, {})).toBe('Equipe de Carlos Silva');
  });

  it('parseia filtros prefixados e retrocompatibilidade com ID puro', () => {
    expect(parseTeamGroupFilterValue('all')).toEqual({ kind: 'all', id: '' });
    expect(parseTeamGroupFilterValue(UNASSIGNED_GROUP_FILTER_VALUE)).toEqual({
      kind: 'unassigned',
      id: UNASSIGNED_GROUP_FILTER_VALUE,
    });
    expect(parseTeamGroupFilterValue(makeManagerGroupFilterValue('mgr-carlos'))).toEqual({
      kind: 'manager',
      id: 'mgr-carlos',
    });
    expect(parseTeamGroupFilterValue(makeSubTeamFilterValue('st-manha'))).toEqual({
      kind: 'subteam',
      id: 'st-manha',
    });
    expect(parseTeamGroupFilterValue('mgr-carlos')).toEqual({
      kind: 'manager',
      id: 'mgr-carlos',
    });
  });

  it('ao filtrar por grupo do gestor, inclui SOMENTE os liderados (exclui o próprio gestor)', () => {
    const filterVal = makeManagerGroupFilterValue('mgr-carlos');
    const ids = resolveFilteredGroupMemberIds({
      groupFilter: filterVal,
      employees,
      subTeams,
    });
    expect(ids).not.toBeNull();
    expect(ids?.has('emp-ana')).toBe(true);
    expect(ids?.has('emp-bruno')).toBe(true);
    expect(ids?.has('mgr-carlos')).toBe(false);
    expect(ids?.has('emp-orphan')).toBe(false);
    expect(matchesTeamGroupFilter(mgrCarlos, filterVal, employees, subTeams)).toBe(false);
    expect(matchesTeamGroupFilter(colabAna, filterVal, employees, subTeams)).toBe(true);
  });

  it('filtra corretamente por sub-equipe e por colaboradores sem gestor', () => {
    const stFilter = makeSubTeamFilterValue('st-manha');
    expect(matchesTeamGroupFilter(colabAna, stFilter, employees, subTeams)).toBe(true);
    expect(matchesTeamGroupFilter(colabBruno, stFilter, employees, subTeams)).toBe(false);
    expect(
      matchesTeamGroupFilter(colabOrphan, UNASSIGNED_GROUP_FILTER_VALUE, employees, subTeams)
    ).toBe(true);
    expect(
      matchesTeamGroupFilter(mgrCarlos, UNASSIGNED_GROUP_FILTER_VALUE, employees, subTeams)
    ).toBe(false);
  });

  it('constrói opções de filtro para RH e escopadas para Gestor', () => {
    const rhOptions = buildTeamGroupFilterOptions({
      employees,
      groupMetaMap: groupMeta,
      subTeams,
      includeManagerGroups: true,
      includeUnassigned: true,
    });
    expect(rhOptions.some((o) => o.kind === 'manager' && o.label === 'Operação Loja Centro (Carlos Silva)' && o.memberCount === 2)).toBe(true);
    expect(rhOptions.some((o) => o.kind === 'subteam' && o.shortLabel === 'Equipe Manhã' && o.memberCount === 1)).toBe(true);
    expect(rhOptions.some((o) => o.kind === 'unassigned' && o.memberCount === 1)).toBe(true);

    const mgrOptions = buildTeamGroupFilterOptions({
      employees,
      groupMetaMap: groupMeta,
      subTeams,
      includeManagerGroups: false,
      includeUnassigned: false,
      scopedManagerId: 'mgr-carlos',
    });
    expect(mgrOptions.length).toBe(2);
    expect(mgrOptions.every((o) => o.kind === 'subteam')).toBe(true);
  });

  it('resolve coluna Grupo / Equipe e slug ASCII para CSV', () => {
    expect(resolveEmployeeGroupLabels(colabAna, employees, groupMeta, subTeams)).toBe(
      'Operação Loja Centro / Equipe Manhã'
    );
    expect(resolveEmployeeGroupLabels(colabOrphan, employees, groupMeta, subTeams)).toBe(
      'Sem Grupo'
    );
    expect(
      buildGroupFilenameSlug(makeManagerGroupFilterValue('mgr-carlos'), employees, groupMeta, subTeams)
    ).toBe('operacao-loja-centro');
    expect(
      buildGroupFilenameSlug(makeSubTeamFilterValue('st-manha'), employees, groupMeta, subTeams)
    ).toBe('equipe-manha');
    expect(buildGroupFilenameSlug('all', employees, groupMeta, subTeams)).toBe('');
  });
});
