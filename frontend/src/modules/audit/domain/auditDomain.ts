import { Employee, Shift } from '@/types';
import { sanitizeCsvCell } from '@/shared/utils/security';
import {
  AuditAction,
  AuditActorRole,
  AuditDiffEntry,
  AuditEvent,
  AuditModule,
  AuditSummaryMetrics,
} from '../types/audit';

const SENSITIVE_KEY_RE =
  /senha|password|hash|token|secret|avatar|documenturl|des_url_documento|images|attachment|base64|cid|diagnostico/i;

const MAX_SNAPSHOT_TEXT_LENGTH = 240;

export const AUDIT_MODULE_META: Record<
  AuditModule,
  { label: string; shortLabel: string; tone: 'indigo' | 'sky' | 'amber' | 'emerald' | 'purple' | 'cyan' }
> = {
  equipe: { label: 'Equipe & Acessos', shortLabel: 'Equipe', tone: 'indigo' },
  escalas: { label: 'Escalas & Turnos', shortLabel: 'Escalas', tone: 'sky' },
  aprovacoes: { label: 'Aprovações & Folgas', shortLabel: 'Aprovações', tone: 'amber' },
  banco_horas: { label: 'Banco de Horas', shortLabel: 'Banco de Horas', tone: 'emerald' },
  pj: { label: 'Entregas & Horas PJ', shortLabel: 'PJ', tone: 'purple' },
  treinamentos: { label: 'Treinamentos', shortLabel: 'Treinamentos', tone: 'cyan' },
};

export const AUDIT_ACTION_META: Record<
  AuditAction,
  { label: string; tone: 'emerald' | 'sky' | 'rose' | 'amber' | 'purple' }
> = {
  criar: { label: 'Adicionou', tone: 'emerald' },
  editar: { label: 'Editou', tone: 'sky' },
  excluir: { label: 'Excluiu', tone: 'rose' },
  inativar: { label: 'Inativou', tone: 'rose' },
  desvincular: { label: 'Desvinculou', tone: 'amber' },
  aprovar: { label: 'Aprovou', tone: 'emerald' },
  recusar: { label: 'Recusou', tone: 'rose' },
  lancar: { label: 'Lançou', tone: 'sky' },
  exportar: { label: 'Exportou', tone: 'purple' },
};

export const AUDIT_ACTOR_ROLE_LABELS: Record<AuditActorRole, string> = {
  rh: 'RH',
  gestor: 'Gestor',
  colaborador: 'Colaborador',
  sistema: 'Sistema',
};

const FIELD_LABELS_PT: Record<string, string> = {
  name: 'Nome',
  nome: 'Nome',
  role: 'Cargo',
  cargo: 'Cargo',
  department: 'Departamento',
  departamento: 'Departamento',
  phone: 'Telefone',
  standardHoursPerWeek: 'Jornada Semanal (h)',
  roleType: 'Perfil de Acesso',
  perfil: 'Perfil de Acesso',
  contractType: 'Contrato',
  contrato: 'Contrato',
  contractStartDate: 'Início do Contrato',
  contractEndDate: 'Fim do Contrato',
  hourlyRate: 'Valor/Hora PJ',
  valorHoraPj: 'Valor/Hora PJ',
  monthlyHoursQuota: 'Franquia Mensal PJ (h)',
  cotaMensalPj: 'Franquia Mensal PJ (h)',
  overtimePolicy: 'Política de Hora Extra',
  timeBankExpiryMonths: 'Prazo Banco de Horas (meses)',
  gestorResponsavel: 'Gestor Responsável',
  date: 'Data',
  data: 'Data',
  endDate: 'Data Final',
  startTime: 'Início',
  inicio: 'Início',
  endTime: 'Término',
  fim: 'Término',
  breakMinutes: 'Intervalo (min)',
  status: 'Status',
  attendanceStatus: 'Presença',
  presenca: 'Presença',
  type: 'Tipo',
  tipo: 'Tipo',
  title: 'Título',
  titulo: 'Título',
  workplace: 'Posto / Local',
  local: 'Posto / Local',
  notes: 'Observações',
  reason: 'Motivo',
  motivo: 'Motivo',
  timeOffType: 'Categoria',
  daysCount: 'Dias',
  parecer: 'Parecer',
  destinoHe: 'Destino HE',
  horas: 'Horas',
  minutos: 'Minutos',
  periodo: 'Período',
  quantidade: 'Quantidade',
  periodoInicio: 'Período Inicial',
  periodoFim: 'Período Final',
  template: 'Modelo',
  colaborador: 'Colaborador',
  colaboradoresAfetados: 'Colaboradores Afetados',
  filtroMes: 'Mês',
  filtroDepartamento: 'Departamento',
  filtroContrato: 'Regime',
  linhasExportadas: 'Linhas Exportadas',
  codigoTarefa: 'Código da Tarefa',
  turma: 'Turma',
  modalidade: 'Modalidade',
  vagas: 'Vagas',
  destinatarios: 'Destinatários',
  dataReferencia: 'Data de Referência',
  movimento: 'Tipo de Movimento',
  turnosRemovidos: 'Turnos Desescalados',
  colegaSubstituto: 'Colega Substituto',
  escopo: 'Escopo',
  filtros: 'Filtros',
};

const ROLE_TYPE_LABELS: Record<string, string> = {
  rh: 'RH (Administrador)',
  gestor: 'Gestor de Setor',
  colaborador: 'Colaborador',
};

const OVERTIME_POLICY_LABELS: Record<string, string> = {
  hibrido: 'Híbrido',
  banco_horas: 'Banco de Horas',
  pagamento: 'Pagamento em Folha',
};

const SHIFT_STATUS_LABELS: Record<string, string> = {
  draft: 'Rascunho',
  published: 'Publicado',
};

const ATTENDANCE_STATUS_LABELS: Record<string, string> = {
  pending: 'Pendente',
  present: 'Presente',
  absent: 'Falta',
  justified: 'Justificado',
  late: 'Atraso',
};

const SHIFT_TYPE_LABELS: Record<string, string> = {
  regular: 'Turno Regular',
  meeting: 'Reunião',
  on_call: 'Plantão',
  training: 'Treinamento',
};

export function isRhAuditor(
  user?: { isRh?: boolean; roleType?: string; isMasterManager?: boolean } | null
): boolean {
  return Boolean(user?.isRh || user?.roleType === 'rh' || user?.isMasterManager);
}

export function resolveAuditActorRole(
  actor?: { isRh?: boolean; roleType?: string; isMasterManager?: boolean } | null
): AuditActorRole {
  if (!actor) return 'sistema';
  if (isRhAuditor(actor)) return 'rh';
  if (actor.roleType === 'gestor') return 'gestor';
  return 'colaborador';
}

function truncateText(text: string, maxLen = MAX_SNAPSHOT_TEXT_LENGTH): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen).trimEnd()}…`;
}

function sanitizeValue(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^data:/i.test(trimmed)) {
      return '[anexo omitido]';
    }
    return truncateText(trimmed);
  }
  if (Array.isArray(value)) {
    const sanitizedItems = value
      .slice(0, 12)
      .map((item) => sanitizeValue(item))
      .filter((item) => item !== undefined);
    return sanitizedItems;
  }
  if (typeof value === 'object') {
    const nested = sanitizeAuditSnapshot(value as Record<string, unknown>);
    return nested ?? undefined;
  }
  return truncateText(String(value));
}

export function sanitizeAuditSnapshot(
  obj?: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!obj || typeof obj !== 'object') return null;

  const out: Record<string, unknown> = {};
  for (const [key, rawVal] of Object.entries(obj)) {
    if (SENSITIVE_KEY_RE.test(key)) continue;
    const sanitized = sanitizeValue(rawVal);
    if (sanitized !== undefined) {
      out[key] = sanitized;
    }
  }

  return Object.keys(out).length > 0 ? out : null;
}

function normalizeComparable(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  return JSON.stringify(val);
}

function formatCurrencyBRL(value: unknown): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return `R$ ${num.toFixed(2).replace('.', ',')}`;
}

export function formatAuditFieldValue(key: string, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (Array.isArray(value)) {
    return value.length > 0 ? value.map((v) => String(v)).join(', ') : '—';
  }
  if (key === 'hourlyRate' || key === 'valorHoraPj') {
    return formatCurrencyBRL(value);
  }
  if (key === 'roleType' || key === 'perfil') {
    const str = String(value);
    return ROLE_TYPE_LABELS[str] || str;
  }
  if (key === 'overtimePolicy') {
    const str = String(value);
    return OVERTIME_POLICY_LABELS[str] || str;
  }
  if (key === 'status') {
    const str = String(value);
    return SHIFT_STATUS_LABELS[str] || str;
  }
  if (key === 'attendanceStatus' || key === 'presenca') {
    const str = String(value);
    return ATTENDANCE_STATUS_LABELS[str] || str;
  }
  if (key === 'type' || key === 'tipo') {
    const str = String(value);
    return SHIFT_TYPE_LABELS[str] || str;
  }
  if (typeof value === 'object') {
    try {
      return truncateText(JSON.stringify(value), 160);
    } catch {
      return '—';
    }
  }
  return String(value);
}

export function getAuditFieldLabel(key: string): string {
  return FIELD_LABELS_PT[key] || key;
}

function resolveManagerNames(managerIds: string[] | undefined, employeesList: Employee[]): string {
  if (!managerIds || managerIds.length === 0) return '';
  const names = managerIds
    .map((id) => employeesList.find((e) => e.id === id)?.name || id)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  return names.join(', ');
}

function stripWorkplaceTag(notes?: string): string {
  return String(notes || '').replace(/^\[WP:.*?\]\s*/i, '').trim();
}

export function buildEmployeeUpdateDiff(
  before: Employee,
  after: Employee,
  employeesList: Employee[] = []
): {
  changed: boolean;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  summary: string;
} {
  const beforeObj: Record<string, unknown> = {};
  const afterObj: Record<string, unknown> = {};
  const parts: string[] = [];

  const fields: Array<{ key: keyof Employee; label: string }> = [
    { key: 'name', label: 'Nome' },
    { key: 'role', label: 'Cargo' },
    { key: 'department', label: 'Departamento' },
    { key: 'phone', label: 'Telefone' },
    { key: 'standardHoursPerWeek', label: 'Jornada Semanal' },
    { key: 'roleType', label: 'Perfil' },
    { key: 'contractType', label: 'Contrato' },
    { key: 'contractStartDate', label: 'Início do Contrato' },
    { key: 'contractEndDate', label: 'Fim do Contrato' },
    { key: 'hourlyRate', label: 'Valor/hora PJ' },
    { key: 'monthlyHoursQuota', label: 'Franquia PJ' },
    { key: 'overtimePolicy', label: 'Política de HE' },
    { key: 'timeBankExpiryMonths', label: 'Prazo Banco (meses)' },
  ];

  for (const field of fields) {
    const prevVal = before[field.key];
    const nextVal = after[field.key];
    if (normalizeComparable(prevVal) !== normalizeComparable(nextVal)) {
      beforeObj[field.key] = prevVal ?? null;
      afterObj[field.key] = nextVal ?? null;
      parts.push(
        `${field.label} (${formatAuditFieldValue(field.key, prevVal)} → ${formatAuditFieldValue(field.key, nextVal)})`
      );
    }
  }

  const prevMgr = resolveManagerNames(before.managerIds, employeesList);
  const nextMgr = resolveManagerNames(after.managerIds, employeesList);
  if (prevMgr !== nextMgr) {
    beforeObj.gestorResponsavel = prevMgr || null;
    afterObj.gestorResponsavel = nextMgr || null;
    parts.push(`Gestor (${prevMgr || '—'} → ${nextMgr || '—'})`);
  }

  const changed = parts.length > 0;
  const targetName = after.name || before.name || 'colaborador';

  return {
    changed,
    before: sanitizeAuditSnapshot(beforeObj),
    after: sanitizeAuditSnapshot(afterObj),
    summary: changed
      ? `Alterou cadastro de ${targetName}: ${parts.join(', ')}.`
      : `Sem alterações relevantes no cadastro de ${targetName}.`,
  };
}

export function buildShiftUpdateDiff(
  before: Shift,
  after: Shift,
  employeeName?: string,
  changeReason?: string
): {
  changed: boolean;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  summary: string;
} {
  const beforeObj: Record<string, unknown> = {};
  const afterObj: Record<string, unknown> = {};
  const parts: string[] = [];

  const fields: Array<{ key: keyof Shift; label: string; transform?: (v: unknown) => unknown }> = [
    { key: 'date', label: 'Data' },
    { key: 'startTime', label: 'Início' },
    { key: 'endTime', label: 'Término' },
    { key: 'breakMinutes', label: 'Intervalo' },
    { key: 'status', label: 'Status' },
    { key: 'attendanceStatus', label: 'Presença' },
    { key: 'type', label: 'Tipo' },
    { key: 'title', label: 'Título' },
    { key: 'workplace', label: 'Posto' },
    { key: 'notes', label: 'Observações', transform: (v) => stripWorkplaceTag(String(v || '')) },
  ];

  for (const field of fields) {
    const prevVal = field.transform ? field.transform(before[field.key]) : before[field.key];
    const nextVal = field.transform ? field.transform(after[field.key]) : after[field.key];
    if (normalizeComparable(prevVal) !== normalizeComparable(nextVal)) {
      beforeObj[field.key] = prevVal === '' ? null : (prevVal ?? null);
      afterObj[field.key] = nextVal === '' ? null : (nextVal ?? null);
      parts.push(
        `${field.label} (${formatAuditFieldValue(field.key, prevVal)} → ${formatAuditFieldValue(field.key, nextVal)})`
      );
    }
  }

  const changed = parts.length > 0;
  const targetLabel = employeeName || 'colaborador';
  const dateLabel = after.date || before.date || '';
  const reasonSuffix = changeReason?.trim() ? ` Motivo: "${changeReason.trim()}".` : '';

  return {
    changed,
    before: sanitizeAuditSnapshot(beforeObj),
    after: sanitizeAuditSnapshot(afterObj),
    summary: changed
      ? `Editou turno de ${targetLabel}${dateLabel ? ` (${dateLabel})` : ''}: ${parts.join(', ')}.${reasonSuffix}`
      : `Sem alterações relevantes no turno de ${targetLabel}.`,
  };
}

export function buildBulkShiftsSummary(params: {
  operation: 'criar' | 'excluir';
  shifts: Array<Pick<Shift, 'date' | 'employeeId' | 'startTime' | 'endTime' | 'title'>>;
  employeesList: Employee[];
  templateName?: string;
}): {
  targetName: string;
  summary: string;
  metadata: Record<string, unknown> | null;
} {
  const { operation, shifts, employeesList, templateName } = params;
  const count = shifts.length;
  const dates = shifts
    .map((s) => String(s.date || '').trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  const minDate = dates[0] || '';
  const maxDate = dates[dates.length - 1] || '';

  const uniqueEmpIds = Array.from(new Set(shifts.map((s) => s.employeeId).filter(Boolean)));
  const resolvedNames = uniqueEmpIds.map(
    (id) => employeesList.find((e) => e.id === id)?.name || id
  );
  const cappedNames =
    resolvedNames.length > 8
      ? [...resolvedNames.slice(0, 8), `+${resolvedNames.length - 8} outro(s)`]
      : resolvedNames;

  const periodText =
    minDate && maxDate
      ? minDate === maxDate
        ? minDate
        : `${minDate} a ${maxDate}`
      : 'período não informado';

  const verb = operation === 'criar' ? 'Criou' : 'Excluiu';
  const tplPart = templateName?.trim() ? ` via modelo "${templateName.trim()}"` : '';
  const targetName =
    operation === 'criar'
      ? templateName?.trim()
        ? `Modelo: ${templateName.trim()}`
        : `Lote de ${count} turno(s)`
      : `Lote de ${count} turno(s)`;

  const summary = `${verb} ${count} turno(s)${tplPart} (${periodText}) para ${uniqueEmpIds.length} colaborador(es).`;

  const metadata = sanitizeAuditSnapshot({
    quantidade: count,
    periodoInicio: minDate || null,
    periodoFim: maxDate || null,
    ...(templateName?.trim() ? { template: templateName.trim() } : {}),
    colaboradoresAfetados: cappedNames,
  });

  return { targetName, summary, metadata };
}

export function formatAuditDiffEntries(
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null
): AuditDiffEntry[] {
  const safeBefore = before || {};
  const safeAfter = after || {};
  const keys = Array.from(new Set([...Object.keys(safeBefore), ...Object.keys(safeAfter)]));

  return keys.map((key) => ({
    key,
    label: getAuditFieldLabel(key),
    before: formatAuditFieldValue(key, safeBefore[key]),
    after: formatAuditFieldValue(key, safeAfter[key]),
  }));
}

export function computeAuditSummaryMetrics(
  events: Array<Pick<AuditEvent, 'module' | 'action'>>,
  totalOverride?: number
): AuditSummaryMetrics {
  let destructiveCount = 0;
  let decisionsCount = 0;
  let teamAndPjChangesCount = 0;

  for (const ev of events) {
    if (ev.action === 'excluir' || ev.action === 'inativar' || ev.action === 'desvincular') {
      destructiveCount++;
    }
    if (ev.action === 'aprovar' || ev.action === 'recusar') {
      decisionsCount++;
    }
    if (ev.module === 'equipe' || ev.module === 'pj') {
      teamAndPjChangesCount++;
    }
  }

  return {
    total: typeof totalOverride === 'number' ? totalOverride : events.length,
    destructiveCount,
    decisionsCount,
    teamAndPjChangesCount,
  };
}

function formatIsoDateTimeBR(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso || '—';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export function buildAuditCsv(events: AuditEvent[]): string {
  const headers = [
    'Data/Hora',
    'Autor',
    'Perfil',
    'Módulo',
    'Ação',
    'Entidade',
    'Alvo',
    'Resumo',
    'Antes',
    'Depois',
    'Metadados',
  ];

  const rows = events.map((ev) => {
    const moduleLabel = AUDIT_MODULE_META[ev.module]?.label || ev.module;
    const actionLabel = AUDIT_ACTION_META[ev.action]?.label || ev.action;
    const roleLabel = AUDIT_ACTOR_ROLE_LABELS[ev.actorRole] || ev.actorRole;

    return [
      sanitizeCsvCell(formatIsoDateTimeBR(ev.createdAt)),
      sanitizeCsvCell(ev.actorName),
      sanitizeCsvCell(roleLabel),
      sanitizeCsvCell(moduleLabel),
      sanitizeCsvCell(actionLabel),
      sanitizeCsvCell(ev.entityName),
      sanitizeCsvCell(ev.targetName),
      sanitizeCsvCell(ev.summary),
      sanitizeCsvCell(ev.before ? JSON.stringify(ev.before) : ''),
      sanitizeCsvCell(ev.after ? JSON.stringify(ev.after) : ''),
      sanitizeCsvCell(ev.metadata ? JSON.stringify(ev.metadata) : ''),
    ].join(';');
  });

  return '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
}
