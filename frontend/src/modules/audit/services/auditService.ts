import { supabase } from '@/shared/services/supabase';
import { safeStorage } from '@/shared/utils/safeStorage';
import { quotePostgrestValue, stripPostgrestControlChars } from '@/shared/utils/security';
import {
  computeAuditSummaryMetrics,
  resolveAuditActorRole,
  sanitizeAuditSnapshot,
} from '../domain/auditDomain';
import {
  AuditAction,
  AuditActorRole,
  AuditEvent,
  AuditModule,
  AuditPageResult,
  AuditQueryFilters,
  AuditSummaryMetrics,
  CreateAuditEventInput,
} from '../types/audit';

const AUDIT_TABLE = 'TAB_Auditoria_Evento';
const FALLBACK_KEY_PREFIX = 'pontual_audit_fallback_';
const MAX_FALLBACK_EVENTS = 150;
const DEFAULT_PAGE_SIZE = 50;
const MAX_EXPORT_ROWS = 2000;
const MAX_METRICS_ROWS = 5000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let hasWarnedMissingTable = false;

function isUuid(value?: string | null): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

function isMissingAuditTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('tab_auditoria_evento') ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

function warnMissingTableOnce(): void {
  if (hasWarnedMissingTable) return;
  hasWarnedMissingTable = true;
  console.warn(
    '[Auditoria RH] Tabela TAB_Auditoria_Evento ainda não criada no Supabase. Execute backend/scripts/18_auditoria_rh.sql no SQL Editor.'
  );
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function getFallbackKey(companyId?: string | null): string {
  const safeCompany = String(companyId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
  return `${FALLBACK_KEY_PREFIX}${safeCompany || 'default'}`;
}

function readLocalFallback(companyId?: string | null): AuditEvent[] {
  try {
    const raw = safeStorage.getItem(getFallbackKey(companyId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function appendLocalFallback(event: AuditEvent): void {
  try {
    const existing = readLocalFallback(event.companyId);
    const next = [event, ...existing].slice(0, MAX_FALLBACK_EVENTS);
    safeStorage.setItem(getFallbackKey(event.companyId), JSON.stringify(next));
  } catch {
    // Fallback silencioso: auditoria nunca deve quebrar a operação principal
  }
}

function generateLocalAuditId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function mapRowToAuditEvent(row: Record<string, any>): AuditEvent {
  return {
    id: String(row.Idf_Auditoria || ''),
    companyId: String(row.Idf_Empresa || ''),
    actorId: row.Idf_Autor || null,
    actorName: String(row.Nme_Autor || 'Sistema'),
    actorEmail: row.Eml_Autor || null,
    actorRole: (row.Tpo_Perfil_Autor as AuditActorRole) || 'sistema',
    module: row.Tpo_Modulo as AuditModule,
    action: row.Tpo_Acao as AuditAction,
    entityName: String(row.Nme_Entidade || ''),
    entityId: row.Idf_Entidade || null,
    targetName: String(row.Nme_Alvo || ''),
    summary: String(row.Des_Resumo || ''),
    before: row.Des_Antes_Json && typeof row.Des_Antes_Json === 'object' ? row.Des_Antes_Json : null,
    after: row.Des_Depois_Json && typeof row.Des_Depois_Json === 'object' ? row.Des_Depois_Json : null,
    metadata:
      row.Des_Metadados_Json && typeof row.Des_Metadados_Json === 'object'
        ? row.Des_Metadados_Json
        : null,
    createdAt: String(row.Dta_Criacao || new Date().toISOString()),
  };
}

function buildFilteredLocalEvents(
  filters: Omit<AuditQueryFilters, 'page' | 'pageSize'>
): AuditEvent[] {
  const all = readLocalFallback(filters.companyId);
  const startMs = filters.startDate ? new Date(`${filters.startDate}T00:00:00`).getTime() : null;
  const endMs = filters.endDate ? new Date(`${filters.endDate}T23:59:59.999`).getTime() : null;
  const searchLower = stripPostgrestControlChars(filters.search || '').toLowerCase();

  return all
    .filter((ev) => {
      const evMs = new Date(ev.createdAt).getTime();
      if (startMs !== null && !Number.isNaN(startMs) && evMs < startMs) return false;
      if (endMs !== null && !Number.isNaN(endMs) && evMs > endMs) return false;
      if (filters.module && filters.module !== 'all' && ev.module !== filters.module) return false;
      if (filters.action && filters.action !== 'all' && ev.action !== filters.action) return false;
      if (filters.actorId && filters.actorId !== 'all' && ev.actorId !== filters.actorId) return false;
      if (searchLower) {
        const hay = `${ev.actorName} ${ev.targetName} ${ev.summary}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

function applySupabaseAuditFilters(query: any, filters: Omit<AuditQueryFilters, 'page' | 'pageSize'>) {
  let q = query.eq('Idf_Empresa', filters.companyId);

  if (filters.startDate) {
    const startDt = new Date(`${filters.startDate}T00:00:00`);
    if (!Number.isNaN(startDt.getTime())) {
      q = q.gte('Dta_Criacao', startDt.toISOString());
    }
  }
  if (filters.endDate) {
    const endDt = new Date(`${filters.endDate}T23:59:59.999`);
    if (!Number.isNaN(endDt.getTime())) {
      q = q.lte('Dta_Criacao', endDt.toISOString());
    }
  }
  if (filters.module && filters.module !== 'all') {
    q = q.eq('Tpo_Modulo', filters.module);
  }
  if (filters.action && filters.action !== 'all') {
    q = q.eq('Tpo_Acao', filters.action);
  }
  if (filters.actorId && filters.actorId !== 'all' && isUuid(filters.actorId)) {
    q = q.eq('Idf_Autor', filters.actorId);
  }

  const cleanSearch = stripPostgrestControlChars(filters.search || '');
  if (cleanSearch) {
    const pattern = quotePostgrestValue(`%${escapeLikePattern(cleanSearch)}%`);
    q = q.or(`Nme_Autor.ilike.${pattern},Nme_Alvo.ilike.${pattern},Des_Resumo.ilike.${pattern}`);
  }

  return q;
}

/**
 * Grava evento imutável de auditoria do RH de forma não-bloqueante.
 * Nunca lança exceção nem impede o fluxo principal caso o banco ainda não possua a tabela.
 */
export async function logAuditEvent(input: CreateAuditEventInput): Promise<void> {
  try {
    const rawCompanyId = input.companyId || input.actor?.companyId || '';
    const companyKey = rawCompanyId || 'default';
    const actorName = String(input.actor?.name || 'Sistema').trim().slice(0, 160) || 'Sistema';
    const actorEmail = input.actor?.email ? String(input.actor.email).trim().slice(0, 200) : null;
    const actorRole = resolveAuditActorRole(input.actor);
    const actorId = isUuid(input.actor?.id) ? input.actor!.id : null;

    const cleanBefore = sanitizeAuditSnapshot(input.before);
    const cleanAfter = sanitizeAuditSnapshot(input.after);
    const cleanMetadata = sanitizeAuditSnapshot(input.metadata);
    const createdAt = new Date().toISOString();

    const localEvent: AuditEvent = {
      id: generateLocalAuditId(),
      companyId: companyKey,
      actorId,
      actorName,
      actorEmail,
      actorRole,
      module: input.module,
      action: input.action,
      entityName: String(input.entityName || '').trim().slice(0, 60) || 'registro',
      entityId: input.entityId ? String(input.entityId).trim().slice(0, 120) : null,
      targetName: String(input.targetName || '—').trim().slice(0, 200) || '—',
      summary: String(input.summary || '').trim().slice(0, 1000),
      before: cleanBefore,
      after: cleanAfter,
      metadata: cleanMetadata,
      createdAt,
    };

    if (!isUuid(rawCompanyId)) {
      appendLocalFallback(localEvent);
      return;
    }

    const { error } = await supabase.from(AUDIT_TABLE).insert({
      Idf_Empresa: rawCompanyId,
      Idf_Autor: actorId,
      Nme_Autor: localEvent.actorName,
      Eml_Autor: localEvent.actorEmail,
      Tpo_Perfil_Autor: localEvent.actorRole,
      Tpo_Modulo: localEvent.module,
      Tpo_Acao: localEvent.action,
      Nme_Entidade: localEvent.entityName,
      Idf_Entidade: localEvent.entityId,
      Nme_Alvo: localEvent.targetName,
      Des_Resumo: localEvent.summary,
      Des_Antes_Json: localEvent.before,
      Des_Depois_Json: localEvent.after,
      Des_Metadados_Json: localEvent.metadata,
      Dta_Criacao: createdAt,
    });

    if (error) {
      if (isMissingAuditTableError(error)) {
        warnMissingTableOnce();
        appendLocalFallback(localEvent);
        return;
      }
      console.warn('[Auditoria RH] Falha não-bloqueante ao registrar evento:', error.message);
    }
  } catch (err: any) {
    console.warn('[Auditoria RH] Exceção não-bloqueante ao registrar evento:', err?.message || err);
  }
}

export async function fetchAuditEventsPage(filters: AuditQueryFilters): Promise<AuditPageResult> {
  const page = Math.max(0, Math.floor(filters.page ?? 0));
  const pageSize = Math.max(1, Math.min(100, Math.floor(filters.pageSize ?? DEFAULT_PAGE_SIZE)));
  const offset = page * pageSize;

  if (!isUuid(filters.companyId)) {
    const filtered = buildFilteredLocalEvents(filters);
    const slice = filtered.slice(offset, offset + pageSize);
    return {
      events: slice,
      totalCount: filtered.length,
      hasMore: offset + slice.length < filtered.length,
      tablesMissing: false,
      usingLocalFallback: true,
    };
  }

  try {
    let query = supabase
      .from(AUDIT_TABLE)
      .select('*', { count: 'exact' })
      .order('Dta_Criacao', { ascending: false });

    query = applySupabaseAuditFilters(query, filters).range(offset, offset + pageSize - 1);

    const { data, error, count } = await query;

    if (error) {
      if (isMissingAuditTableError(error)) {
        warnMissingTableOnce();
        const filtered = buildFilteredLocalEvents(filters);
        const slice = filtered.slice(offset, offset + pageSize);
        return {
          events: slice,
          totalCount: filtered.length,
          hasMore: offset + slice.length < filtered.length,
          tablesMissing: true,
          usingLocalFallback: true,
        };
      }
      console.warn('[Auditoria RH] Aviso ao consultar eventos:', error.message);
      return {
        events: [],
        totalCount: 0,
        hasMore: false,
        tablesMissing: false,
        usingLocalFallback: false,
      };
    }

    const mapped = (data || []).map((row: Record<string, any>) => mapRowToAuditEvent(row));
    const totalCount = typeof count === 'number' ? count : mapped.length;

    return {
      events: mapped,
      totalCount,
      hasMore: offset + mapped.length < totalCount,
      tablesMissing: false,
      usingLocalFallback: false,
    };
  } catch (err: any) {
    console.warn('[Auditoria RH] Erro ao buscar página de auditoria:', err?.message || err);
    return {
      events: [],
      totalCount: 0,
      hasMore: false,
      tablesMissing: false,
      usingLocalFallback: false,
    };
  }
}

export async function fetchAuditEventsForExport(
  filters: Omit<AuditQueryFilters, 'page' | 'pageSize'>
): Promise<AuditEvent[]> {
  if (!isUuid(filters.companyId)) {
    return buildFilteredLocalEvents(filters).slice(0, MAX_EXPORT_ROWS);
  }

  try {
    let query = supabase
      .from(AUDIT_TABLE)
      .select('*')
      .order('Dta_Criacao', { ascending: false });

    query = applySupabaseAuditFilters(query, filters).limit(MAX_EXPORT_ROWS);
    const { data, error } = await query;

    if (error) {
      if (isMissingAuditTableError(error)) {
        warnMissingTableOnce();
        return buildFilteredLocalEvents(filters).slice(0, MAX_EXPORT_ROWS);
      }
      console.warn('[Auditoria RH] Aviso ao exportar eventos:', error.message);
      return [];
    }

    return (data || []).map((row: Record<string, any>) => mapRowToAuditEvent(row));
  } catch {
    return [];
  }
}

export async function fetchAuditMetrics(
  filters: Pick<AuditQueryFilters, 'companyId' | 'startDate' | 'endDate'>
): Promise<AuditSummaryMetrics> {
  if (!isUuid(filters.companyId)) {
    const filtered = buildFilteredLocalEvents(filters);
    return computeAuditSummaryMetrics(filtered, filtered.length);
  }

  try {
    let query = supabase
      .from(AUDIT_TABLE)
      .select('Tpo_Modulo, Tpo_Acao', { count: 'exact' })
      .order('Dta_Criacao', { ascending: false });

    query = applySupabaseAuditFilters(query, filters).limit(MAX_METRICS_ROWS);
    const { data, error, count } = await query;

    if (error) {
      if (isMissingAuditTableError(error)) {
        const filtered = buildFilteredLocalEvents(filters);
        return computeAuditSummaryMetrics(filtered, filtered.length);
      }
      return { total: 0, destructiveCount: 0, decisionsCount: 0, teamAndPjChangesCount: 0 };
    }

    const lightEvents = (data || []).map((row: Record<string, any>) => ({
      module: row.Tpo_Modulo as AuditModule,
      action: row.Tpo_Acao as AuditAction,
    }));
    const totalCount = typeof count === 'number' ? count : lightEvents.length;

    return computeAuditSummaryMetrics(lightEvents, totalCount);
  } catch {
    return { total: 0, destructiveCount: 0, decisionsCount: 0, teamAndPjChangesCount: 0 };
  }
}
