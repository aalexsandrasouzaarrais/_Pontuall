import { describe, expect, it } from 'vitest';
import type { Employee } from '@/types';
import {
  filterTrainingBroadcastRecipients,
  isRhOrMasterEmployee,
  resolveOperationalManagerRecipients,
} from '../domain/notificationRoutingDomain';

function makeEmp(overrides: Partial<Employee>): Employee {
  return {
    id: overrides.id || 'emp-1',
    name: overrides.name || 'Pessoa',
    role: overrides.role || 'Colaborador',
    department: overrides.department || 'Comercial',
    email: overrides.email || 'p@empresa.com',
    avatar: '',
    phone: '',
    standardHoursPerWeek: 40,
    roleType: 'colaborador',
    ...overrides,
  };
}

const rhAdmin = makeEmp({
  id: 'rh-1',
  name: 'Maria RH',
  roleType: 'rh',
  isRh: true,
  isMasterManager: true,
  department: 'RH',
});

const gestorComercial = makeEmp({
  id: 'mgr-com',
  name: 'Carlos Comercial',
  roleType: 'gestor',
  department: 'Comercial',
});

const gestorTi = makeEmp({
  id: 'mgr-ti',
  name: 'Ana TI',
  roleType: 'gestor',
  department: 'TI',
});

const colabVinculado = makeEmp({
  id: 'emp-1',
  name: 'João',
  department: 'Comercial',
  managerIds: ['mgr-com', 'rh-1'],
});

const colabSemVinculo = makeEmp({
  id: 'emp-2',
  name: 'Pedro',
  department: 'Comercial',
  managerIds: [],
});

const all = [rhAdmin, gestorComercial, gestorTi, colabVinculado, colabSemVinculo];

describe('notificationRoutingDomain', () => {
  it('identifica contas RH/Master corretamente', () => {
    expect(isRhOrMasterEmployee(rhAdmin)).toBe(true);
    expect(isRhOrMasterEmployee(gestorComercial)).toBe(false);
    expect(isRhOrMasterEmployee(colabVinculado)).toBe(false);
  });

  it('envia notificações operacionais somente ao gestor direto vinculado, excluindo RH e outros setores', () => {
    const recipients = resolveOperationalManagerRecipients(colabVinculado, all);
    expect(recipients.map((r) => r.id)).toEqual(['mgr-com']);
  });

  it('usa fallback para gestores do mesmo departamento sem RH quando não há vínculo direto', () => {
    const recipients = resolveOperationalManagerRecipients(colabSemVinculo, all);
    expect(recipients.map((r) => r.id)).toEqual(['mgr-com']);
  });

  it('retorna lista vazia quando só existem contas RH/Master vinculadas', () => {
    const onlyRh = makeEmp({
      id: 'emp-3',
      name: 'Lucas',
      department: 'Jurídico',
      managerIds: ['rh-1'],
    });
    expect(resolveOperationalManagerRecipients(onlyRh, all)).toEqual([]);
  });

  it('exclui contas RH/Master de disparos amplos de treinamento, mas respeita seleção manual explícita', () => {
    const broadcastAll = filterTrainingBroadcastRecipients(all);
    expect(broadcastAll.some((e) => e.id === 'rh-1')).toBe(false);
    expect(broadcastAll.some((e) => e.id === 'emp-1')).toBe(true);

    const broadcastDept = filterTrainingBroadcastRecipients(all, {
      targetDepartment: 'Comercial',
    });
    expect(broadcastDept.map((e) => e.id)).toEqual(['mgr-com', 'emp-1', 'emp-2']);

    const explicit = filterTrainingBroadcastRecipients(all, {
      targetEmployeeIds: ['rh-1', 'emp-1'],
    });
    expect(explicit.map((e) => e.id)).toEqual(['rh-1', 'emp-1']);
  });
});
