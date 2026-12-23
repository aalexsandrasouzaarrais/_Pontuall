import { Employee } from '@/types';

export type AuditModule =
  | 'equipe'
  | 'escalas'
  | 'aprovacoes'
  | 'banco_horas'
  | 'pj'
  | 'treinamentos';

export type AuditAction =
  | 'criar'
  | 'editar'
  | 'excluir'
  | 'inativar'
  | 'desvincular'
  | 'aprovar'
  | 'recusar'
  | 'lancar'
  | 'exportar';

export type AuditActorRole = 'rh' | 'gestor' | 'colaborador' | 'sistema';

export interface AuditActorSnapshot {
  id?: string | null;
  name: string;
  email?: string | null;
  role: AuditActorRole;
  companyId?: string | null;
}

export interface AuditEvent {
  id: string;
  companyId: string;
  actorId: string | null;
  actorName: string;
  actorEmail: string | null;
  actorRole: AuditActorRole;
  module: AuditModule;
  action: AuditAction;
  entityName: string;
  entityId: string | null;
  targetName: string;
  summary: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export type AuditActorInput = Pick<
  Employee,
  'id' | 'name' | 'email' | 'companyId' | 'isRh' | 'roleType' | 'isMasterManager'
>;

export interface CreateAuditEventInput {
  actor?: AuditActorInput | null;
  companyId?: string | null;
  module: AuditModule;
  action: AuditAction;
  entityName: string;
  entityId?: string | null;
  targetName: string;
  summary: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}

export interface AuditQueryFilters {
  companyId: string;
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  module?: AuditModule | 'all';
  action?: AuditAction | 'all';
  actorId?: string | 'all';
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface AuditPageResult {
  events: AuditEvent[];
  totalCount: number;
  hasMore: boolean;
  tablesMissing: boolean;
  usingLocalFallback: boolean;
}

export interface AuditSummaryMetrics {
  total: number;
  destructiveCount: number;
  decisionsCount: number;
  teamAndPjChangesCount: number;
}

export interface AuditDiffEntry {
  key: string;
  label: string;
  before: string;
  after: string;
}
