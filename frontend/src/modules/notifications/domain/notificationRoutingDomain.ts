import { Employee } from '@/types';

/**
 * Identifica contas de RH / Gestor Master que atuam em modo governança/auditoria
 * e não devem receber alertas operacionais de ponto, aprovações ou disparos amplos.
 */
export function isRhOrMasterEmployee(
  emp?: Pick<Employee, 'isRh' | 'roleType' | 'isMasterManager'> | null
): boolean {
  return Boolean(emp?.isRh || emp?.roleType === 'rh' || emp?.isMasterManager);
}

/**
 * Resolve os gestores operacionais destinatários de alertas de ponto, folgas,
 * justificativas, atestados e trocas de turno de um colaborador.
 *
 * Prioridade:
 * 1. Gestores diretamente vinculados em `subject.managerIds` (sem RH/Master).
 * 2. Fallback: gestores de setor (`roleType === 'gestor'`, sem RH/Master) do mesmo departamento.
 *
 * Nunca inclui contas RH/Master e nunca vaza para gestores de outros setores.
 */
export function resolveOperationalManagerRecipients(
  subject: Employee,
  allEmployees: Employee[]
): Employee[] {
  if (!subject || !Array.isArray(allEmployees) || allEmployees.length === 0) {
    return [];
  }

  const eligibleManagers = allEmployees.filter(
    (emp) => emp && emp.id !== subject.id && !isRhOrMasterEmployee(emp)
  );

  const directIds = new Set(
    Array.isArray(subject.managerIds) ? subject.managerIds.filter(Boolean) : []
  );

  if (directIds.size > 0) {
    const directManagers = eligibleManagers.filter((emp) => directIds.has(emp.id));
    if (directManagers.length > 0) {
      return deduplicateById(directManagers);
    }
  }

  const subjectDept = String(subject.department || '').trim().toLowerCase();
  if (!subjectDept) return [];

  const sameDeptManagers = eligibleManagers.filter(
    (emp) =>
      emp.roleType === 'gestor' &&
      String(emp.department || '').trim().toLowerCase() === subjectDept
  );

  return deduplicateById(sameDeptManagers);
}

/**
 * Filtra destinatários para divulgação de turmas de treinamento:
 * - Seleção manual explícita (`targetEmployeeIds`): respeita a lista escolhida.
 * - Disparo amplo ("Todos" ou por departamento): exclui contas RH/Master.
 */
export function filterTrainingBroadcastRecipients(
  employees: Employee[],
  options?: {
    targetDepartment?: string;
    targetEmployeeIds?: string[];
  }
): Employee[] {
  const safeEmployees = (employees || []).filter(Boolean);
  const explicitIds = Array.isArray(options?.targetEmployeeIds)
    ? options!.targetEmployeeIds.filter(Boolean)
    : [];

  if (explicitIds.length > 0) {
    const explicitSet = new Set(explicitIds);
    return safeEmployees.filter((emp) => explicitSet.has(emp.id));
  }

  const targetDept = String(options?.targetDepartment || '').trim();
  return safeEmployees.filter((emp) => {
    if (isRhOrMasterEmployee(emp)) return false;
    if (targetDept && targetDept !== 'all') {
      return (emp.department || 'Geral') === targetDept;
    }
    return true;
  });
}

function deduplicateById(list: Employee[]): Employee[] {
  const seen = new Set<string>();
  const out: Employee[] = [];
  for (const emp of list) {
    if (!emp?.id || seen.has(emp.id)) continue;
    seen.add(emp.id);
    out.push(emp);
  }
  return out;
}
