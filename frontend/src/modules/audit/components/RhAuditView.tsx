import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Filter,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Employee } from '@/types';
import { addDaysLocal, getTodayDateString, toLocalDateString } from '@/shared/utils/dateUtils';
import { ManagerGroupMetaMap, sanitizeGroupName } from '@/shared/utils/teamGroupUtils';
import { showPolishedToast } from '@/components/ui/halo-toast';
import {
  AUDIT_ACTION_META,
  AUDIT_ACTOR_ROLE_LABELS,
  AUDIT_MODULE_META,
  buildAuditCsv,
  formatAuditDiffEntries,
  getAuditFieldLabel,
  isRhAuditor,
} from '../domain/auditDomain';
import {
  fetchAuditEventsForExport,
  fetchAuditEventsPage,
  fetchAuditMetrics,
} from '../services/auditService';
import {
  AuditAction,
  AuditEvent,
  AuditModule,
  AuditSummaryMetrics,
} from '../types/audit';

interface RhAuditViewProps {
  activeEmployee?: Employee;
  employees: Employee[];
  groupMetaByManagerId?: ManagerGroupMetaMap;
  isDark: boolean;
  isRh: boolean;
}

type PeriodPreset = '7d' | '30d' | '90d' | 'custom';

const PAGE_SIZE = 50;

function computePresetRange(preset: Exclude<PeriodPreset, 'custom'>): {
  startDate: string;
  endDate: string;
} {
  const days = preset === '7d' ? 6 : preset === '90d' ? 89 : 29;
  const today = new Date();
  return {
    startDate: toLocalDateString(addDaysLocal(today, -days)),
    endDate: toLocalDateString(today),
  };
}

function formatDateTimeBR(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso || '—';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function getActionBadgeClasses(
  tone: 'emerald' | 'sky' | 'rose' | 'amber' | 'purple',
  isDark: boolean
): string {
  switch (tone) {
    case 'emerald':
      return isDark
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'sky':
      return isDark
        ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
        : 'bg-sky-50 text-sky-700 border-sky-200';
    case 'rose':
      return isDark
        ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
        : 'bg-rose-50 text-rose-700 border-rose-200';
    case 'amber':
      return isDark
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
        : 'bg-amber-50 text-amber-800 border-amber-200';
    case 'purple':
      return isDark
        ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
        : 'bg-purple-50 text-purple-700 border-purple-200';
  }
}

function getModulePillClasses(isDark: boolean): string {
  return isDark
    ? 'bg-white/5 text-slate-300 border-white/10'
    : 'bg-slate-100 text-slate-700 border-slate-200';
}

export const RhAuditView: React.FC<RhAuditViewProps> = ({
  activeEmployee,
  employees,
  groupMetaByManagerId = {},
  isDark,
  isRh,
}) => {
  const canAccess = Boolean(isRh && isRhAuditor(activeEmployee));
  const companyId = activeEmployee?.companyId || '';

  const initialRange = useMemo(() => computePresetRange('30d'), []);
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('30d');
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [endDate, setEndDate] = useState(initialRange.endDate);
  const [moduleFilter, setModuleFilter] = useState<AuditModule | 'all'>('all');
  const [actionFilter, setActionFilter] = useState<AuditAction | 'all'>('all');
  const [actorFilter, setActorFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [tablesMissing, setTablesMissing] = useState(false);
  const [usingLocalFallback, setUsingLocalFallback] = useState(false);
  const [metrics, setMetrics] = useState<AuditSummaryMetrics>({
    total: 0,
    destructiveCount: 0,
    decisionsCount: 0,
    teamAndPjChangesCount: 0,
  });
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const actorOptions = useMemo(() => {
    return (employees || [])
      .filter(
        (e) =>
          e &&
          (e.isRh ||
            e.isMasterManager ||
            e.roleType === 'rh' ||
            e.roleType === 'gestor' ||
            e.id === activeEmployee?.id)
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [employees, activeEmployee?.id]);

  const loadAuditData = useCallback(async () => {
    if (!canAccess) return;
    setLoading(true);
    try {
      const [pageRes, metricsRes] = await Promise.all([
        fetchAuditEventsPage({
          companyId,
          startDate,
          endDate,
          module: moduleFilter,
          action: actionFilter,
          actorId: actorFilter,
          search: debouncedSearch,
          page: 0,
          pageSize: PAGE_SIZE,
        }),
        fetchAuditMetrics({
          companyId,
          startDate,
          endDate,
        }),
      ]);
      setEvents(pageRes.events);
      setTotalCount(pageRes.totalCount);
      setHasMore(pageRes.hasMore);
      setPage(0);
      setTablesMissing(pageRes.tablesMissing);
      setUsingLocalFallback(pageRes.usingLocalFallback);
      setMetrics(metricsRes);
    } finally {
      setLoading(false);
    }
  }, [
    canAccess,
    companyId,
    startDate,
    endDate,
    moduleFilter,
    actionFilter,
    actorFilter,
    debouncedSearch,
  ]);

  useEffect(() => {
    void loadAuditData();
  }, [loadAuditData, refreshTick]);

  const handleLoadMore = async () => {
    if (!canAccess || loadingMore || !hasMore) return;
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const res = await fetchAuditEventsPage({
        companyId,
        startDate,
        endDate,
        module: moduleFilter,
        action: actionFilter,
        actorId: actorFilter,
        search: debouncedSearch,
        page: nextPage,
        pageSize: PAGE_SIZE,
      });
      setEvents((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        return [...prev, ...res.events.filter((e) => !seen.has(e.id))];
      });
      setTotalCount(res.totalCount);
      setHasMore(res.hasMore);
      setPage(nextPage);
    } finally {
      setLoadingMore(false);
    }
  };

  const handlePresetChange = (preset: Exclude<PeriodPreset, 'custom'>) => {
    const range = computePresetRange(preset);
    setPeriodPreset(preset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const handleResetFilters = () => {
    const range = computePresetRange('30d');
    setPeriodPreset('30d');
    setStartDate(range.startDate);
    setEndDate(range.endDate);
    setModuleFilter('all');
    setActionFilter('all');
    setActorFilter('all');
    setSearchInput('');
    setDebouncedSearch('');
  };

  const handleExportCsv = async () => {
    if (!canAccess || exporting) return;
    setExporting(true);
    try {
      const exportRows = await fetchAuditEventsForExport({
        companyId,
        startDate,
        endDate,
        module: moduleFilter,
        action: actionFilter,
        actorId: actorFilter,
        search: debouncedSearch,
      });

      if (exportRows.length === 0) {
        showPolishedToast({
          id: 'audit-csv-empty',
          title: 'Nenhum registro para exportar',
          description: 'Ajuste os filtros ou o período selecionado e tente novamente.',
          rimVariant: 'default',
          duration: 3000,
        });
        return;
      }

      const csvContent = buildAuditCsv(exportRows);
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `auditoria-rh-${getTodayDateString()}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);

      showPolishedToast({
        id: 'audit-csv-export',
        title: 'Trilha de Auditoria Exportada',
        description: `${exportRows.length} evento(s) exportado(s) em CSV com proteção contra fórmulas.`,
        rimVariant: 'success',
        duration: 3500,
      });
    } finally {
      setExporting(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (!canAccess) {
    return (
      <div
        className={`rounded-3xl border p-8 text-center max-w-xl mx-auto mt-10 space-y-3 ${
          isDark
            ? 'bg-[#12141c] border-white/10 text-slate-200'
            : 'bg-white border-slate-200 text-slate-800 shadow-sm'
        }`}
      >
        <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-extrabold">Acesso Restrito ao Perfil RH</h2>
        <p className={`text-sm ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
          A trilha de auditoria e compliance é visível exclusivamente para administradores do perfil RH.
        </p>
      </div>
    );
  }

  const cardClasses = isDark
    ? 'bg-[#11131b] border-white/10 text-white'
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';

  const inputClasses = isDark
    ? 'bg-[#0b0d13] border-white/10 text-slate-100 placeholder:text-slate-500 focus:border-[#F59242]/60'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-[#96183C]/60';

  const hasActiveFilters =
    periodPreset !== '30d' ||
    moduleFilter !== 'all' ||
    actionFilter !== 'all' ||
    actorFilter !== 'all' ||
    Boolean(debouncedSearch);

  return (
    <div className={`space-y-6 p-1 sm:p-2 transition-colors duration-300 ${isDark ? 'text-white' : 'text-slate-900'}`}>
      {/* Hero Header */}
      <div
        className={`relative overflow-hidden rounded-3xl border p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-xl ${
          isDark ? 'border-white/10 bg-[#111216]' : 'border-slate-200 bg-white'
        }`}
      >
        <div
          className="absolute -top-1/2 -right-10 w-[55%] h-[200%] pointer-events-none"
          style={{
            background: isDark
              ? 'radial-gradient(circle at 60% 50%, rgba(245, 146, 66, 0.22) 0%, rgba(100, 12, 30, 0.22) 45%, transparent 75%)'
              : 'radial-gradient(circle at 60% 50%, rgba(245, 146, 66, 0.12) 0%, rgba(100, 12, 30, 0.08) 45%, transparent 75%)',
            filter: 'blur(60px)',
          }}
        />

        <div className="space-y-2 relative z-10 max-w-2xl">
          <div
            className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
              isDark
                ? 'text-slate-300 border-white/10 bg-white/5'
                : 'text-slate-600 border-slate-200 bg-slate-100'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#F59242]" />
            <span>GOVERNANÇA & COMPLIANCE • SOMENTE LEITURA</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight">
            Auditoria{' '}
            <span
              style={{
                background: isDark
                  ? 'linear-gradient(90deg, #F9DE97 0%, #F59242 52%, #9F243C 100%)'
                  : 'linear-gradient(90deg, #640C1E 0%, #9F243C 52%, #F59242 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
              }}
            >
              do RH
            </span>
          </h1>
          <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
            Histórico imutável de quem adicionou, editou, excluiu, inativou ou homologou registros em equipe, escalas,
            aprovações, banco de horas, entregas PJ e treinamentos — incluindo ações do próprio RH.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 relative z-10 shrink-0">
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            disabled={loading}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer disabled:opacity-60 ${
              isDark
                ? 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exporting}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white shadow-lg transition-all cursor-pointer hover:brightness-110 disabled:opacity-60"
            style={{ backgroundColor: 'var(--brand-primary, #96183C)' }}
          >
            {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            <span>Exportar CSV</span>
          </button>
        </div>
      </div>

      {/* Missing Table Warning */}
      {(tablesMissing || usingLocalFallback) && (
        <div
          className={`rounded-2xl border p-4 flex items-start gap-3 text-xs ${
            isDark
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
          <div className="space-y-1">
            <p className="font-bold">
              {tablesMissing
                ? 'Tabela TAB_Auditoria_Evento ainda não encontrada no Supabase'
                : 'Modo local de demonstração ativo'}
            </p>
            <p className="opacity-90 leading-relaxed">
              {tablesMissing
                ? 'Execute o script backend/scripts/18_auditoria_rh.sql no SQL Editor do Supabase para persistir e compartilhar a trilha completa entre todos os gestores. Enquanto isso, exibimos apenas eventos locais desta sessão.'
                : 'O identificador da empresa atual não é um UUID válido do Supabase; exibindo eventos gravados localmente.'}
            </p>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className={`rounded-2xl border p-4 flex items-center justify-between ${cardClasses}`}>
          <div>
            <p className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Eventos no Período
            </p>
            <p className="text-2xl font-black mt-1">{metrics.total}</p>
          </div>
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isDark ? 'bg-sky-500/15 text-sky-300' : 'bg-sky-50 text-sky-700'}`}>
            <Activity className="w-5 h-5" />
          </div>
        </div>

        <div className={`rounded-2xl border p-4 flex items-center justify-between ${cardClasses}`}>
          <div>
            <p className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Exclusões / Inativações
            </p>
            <p className="text-2xl font-black mt-1">{metrics.destructiveCount}</p>
          </div>
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isDark ? 'bg-rose-500/15 text-rose-300' : 'bg-rose-50 text-rose-700'}`}>
            <Trash2 className="w-5 h-5" />
          </div>
        </div>

        <div className={`rounded-2xl border p-4 flex items-center justify-between ${cardClasses}`}>
          <div>
            <p className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Aprovações & Recusas
            </p>
            <p className="text-2xl font-black mt-1">{metrics.decisionsCount}</p>
          </div>
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isDark ? 'bg-emerald-500/15 text-emerald-300' : 'bg-emerald-50 text-emerald-700'}`}>
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className={`rounded-2xl border p-4 flex items-center justify-between ${cardClasses}`}>
          <div>
            <p className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Equipe & PJ
            </p>
            <p className="text-2xl font-black mt-1">{metrics.teamAndPjChangesCount}</p>
          </div>
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isDark ? 'bg-purple-500/15 text-purple-300' : 'bg-purple-50 text-purple-700'}`}>
            <Users className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className={`rounded-2xl border p-4 space-y-4 ${cardClasses}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold">
            <Filter className="w-4 h-4 text-[#F59242]" />
            <span>Filtros da Auditoria</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['7d', '30d', '90d', 'custom'] as PeriodPreset[]).map((preset) => {
              const labels: Record<PeriodPreset, string> = {
                '7d': '7 dias',
                '30d': '30 dias',
                '90d': '90 dias',
                custom: 'Personalizado',
              };
              const isActive = periodPreset === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    if (preset === 'custom') setPeriodPreset('custom');
                    else handlePresetChange(preset);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                    isActive
                      ? 'text-white border-transparent'
                      : isDark
                        ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                        : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                  }`}
                  style={isActive ? { backgroundColor: 'var(--brand-primary, #96183C)' } : undefined}
                >
                  {labels[preset]}
                </button>
              );
            })}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                  isDark
                    ? 'border-white/10 text-slate-400 hover:text-white hover:bg-white/5'
                    : 'border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <X className="w-3.5 h-3.5" />
                <span>Limpar</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar por autor, alvo ou resumo..."
              className={`w-full pl-9 pr-3 py-2.5 rounded-xl border outline-none transition-colors ${inputClasses}`}
            />
          </div>

          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value as AuditModule | 'all')}
            aria-label="Filtrar por módulo"
            className={`w-full px-3 py-2.5 rounded-xl border outline-none cursor-pointer ${inputClasses}`}
          >
            <option value="all">Todos os módulos</option>
            {(Object.keys(AUDIT_MODULE_META) as AuditModule[]).map((mod) => (
              <option key={mod} value={mod}>
                {AUDIT_MODULE_META[mod].label}
              </option>
            ))}
          </select>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value as AuditAction | 'all')}
            aria-label="Filtrar por ação"
            className={`w-full px-3 py-2.5 rounded-xl border outline-none cursor-pointer ${inputClasses}`}
          >
            <option value="all">Todas as ações</option>
            {(Object.keys(AUDIT_ACTION_META) as AuditAction[]).map((act) => (
              <option key={act} value={act}>
                {AUDIT_ACTION_META[act].label}
              </option>
            ))}
          </select>

          <select
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            aria-label="Filtrar por autor"
            className={`w-full px-3 py-2.5 rounded-xl border outline-none cursor-pointer ${inputClasses}`}
          >
            <option value="all">Todos os autores</option>
            {actorOptions.map((emp) => {
              const groupName = sanitizeGroupName(groupMetaByManagerId?.[emp.id]?.name);
              const roleLabel = emp.isRh || emp.isMasterManager || emp.roleType === 'rh' ? 'RH' : 'Gestor';
              return (
                <option key={emp.id} value={emp.id}>
                  {emp.name} ({roleLabel}){groupName ? ` • ${groupName}` : ''}
                </option>
              );
            })}
          </select>
        </div>

        {periodPreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
            <label className="flex items-center gap-2 font-semibold">
              <span className={isDark ? 'text-slate-400' : 'text-slate-600'}>De:</span>
              <input
                type="date"
                value={startDate}
                max={endDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={`px-3 py-2 rounded-xl border outline-none ${inputClasses}`}
              />
            </label>
            <label className="flex items-center gap-2 font-semibold">
              <span className={isDark ? 'text-slate-400' : 'text-slate-600'}>Até:</span>
              <input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={`px-3 py-2 rounded-xl border outline-none ${inputClasses}`}
              />
            </label>
          </div>
        )}
      </div>

      {/* Events Timeline */}
      <div className={`rounded-2xl border overflow-hidden ${cardClasses}`}>
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-xs text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-[#F59242]" />
            <span>Carregando eventos de auditoria...</span>
          </div>
        ) : events.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <ShieldCheck className="w-8 h-8 mx-auto text-slate-400 opacity-60" />
            <p className="text-sm font-bold">Nenhum evento encontrado para os filtros aplicados</p>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              As próximas ações de gestores e do RH aparecerão automaticamente aqui.
            </p>
          </div>
        ) : (
          <div className={`divide-y ${isDark ? 'divide-white/5' : 'divide-slate-100'}`}>
            {events.map((ev) => {
              const modMeta = AUDIT_MODULE_META[ev.module] || {
                label: ev.module,
                shortLabel: ev.module,
                tone: 'indigo' as const,
              };
              const actMeta = AUDIT_ACTION_META[ev.action] || {
                label: ev.action,
                tone: 'sky' as const,
              };
              const roleLabel = AUDIT_ACTOR_ROLE_LABELS[ev.actorRole] || ev.actorRole;
              const diffEntries = formatAuditDiffEntries(ev.before, ev.after);
              const metaEntries = ev.metadata ? Object.entries(ev.metadata) : [];
              const hasDetails = diffEntries.length > 0 || metaEntries.length > 0;
              const isExpanded = Boolean(expandedIds[ev.id]);

              return (
                <div
                  key={ev.id}
                  className={`p-4 sm:px-5 transition-colors ${
                    isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className={`font-mono font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {formatDateTimeBR(ev.createdAt)}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full border font-bold text-[10px] uppercase tracking-wider ${getActionBadgeClasses(
                            actMeta.tone,
                            isDark
                          )}`}
                        >
                          {actMeta.label}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full border font-semibold text-[10px] ${getModulePillClasses(
                            isDark
                          )}`}
                        >
                          {modMeta.shortLabel}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            ev.actorRole === 'rh'
                              ? isDark
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                              : isDark
                                ? 'bg-white/5 text-slate-300 border-white/10'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {roleLabel}
                        </span>
                      </div>

                      <p className="text-xs sm:text-sm leading-snug">
                        <span className="font-bold">{ev.actorName}</span>{' '}
                        <span className={isDark ? 'text-slate-300' : 'text-slate-700'}>
                          {ev.summary}
                        </span>
                      </p>

                      <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        <span>
                          Alvo: <strong className={isDark ? 'text-slate-200' : 'text-slate-800'}>{ev.targetName}</strong>
                        </span>
                        {ev.actorEmail && <span>E-mail do autor: {ev.actorEmail}</span>}
                      </div>
                    </div>

                    {hasDetails && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(ev.id)}
                        className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer ${
                          isDark
                            ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                            : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <span>{isExpanded ? 'Ocultar detalhes' : 'Ver detalhes'}</span>
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>

                  {isExpanded && hasDetails && (
                    <div
                      className={`mt-3 rounded-xl border p-3.5 space-y-3 text-xs ${
                        isDark
                          ? 'bg-[#0b0d13] border-white/10'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      {diffEntries.length > 0 && (
                        <div className="space-y-1.5">
                          <p className={`text-[10px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            Alterações (Antes → Depois)
                          </p>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-[11px]">
                              <thead>
                                <tr className={isDark ? 'text-slate-400 border-b border-white/10' : 'text-slate-500 border-b border-slate-200'}>
                                  <th className="py-1.5 pr-3 font-bold">Campo</th>
                                  <th className="py-1.5 pr-3 font-bold">Antes</th>
                                  <th className="py-1.5 font-bold">Depois</th>
                                </tr>
                              </thead>
                              <tbody className={isDark ? 'divide-y divide-white/5' : 'divide-y divide-slate-200/70'}>
                                {diffEntries.map((entry) => (
                                  <tr key={entry.key}>
                                    <td className="py-1.5 pr-3 font-semibold whitespace-nowrap">{entry.label}</td>
                                    <td className={`py-1.5 pr-3 ${isDark ? 'text-rose-300/90' : 'text-rose-700'}`}>
                                      {entry.before}
                                    </td>
                                    <td className={`py-1.5 ${isDark ? 'text-emerald-300/90' : 'text-emerald-700'}`}>
                                      {entry.after}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {metaEntries.length > 0 && (
                        <div className="space-y-1.5">
                          <p className={`text-[10px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            Informações adicionais
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {metaEntries.map(([key, val]) => (
                              <span
                                key={key}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] ${
                                  isDark
                                    ? 'bg-white/5 border-white/10 text-slate-300'
                                    : 'bg-white border-slate-200 text-slate-700'
                                }`}
                              >
                                <strong className={isDark ? 'text-slate-200' : 'text-slate-900'}>
                                  {getAuditFieldLabel(key)}:
                                </strong>
                                <span>
                                  {Array.isArray(val) ? val.join(', ') : val === null || val === undefined ? '—' : String(val)}
                                </span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination Footer */}
        <div
          className={`px-5 py-3.5 border-t flex flex-wrap items-center justify-between gap-3 text-xs ${
            isDark
              ? 'border-white/10 bg-white/[0.02] text-slate-400'
              : 'border-slate-200 bg-slate-50 text-slate-600'
          }`}
        >
          <span>
            Exibindo <strong>{events.length}</strong> de <strong>{totalCount}</strong> evento(s)
          </span>

          {hasMore && (
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={loadingMore}
              className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-xl border font-bold cursor-pointer transition-colors disabled:opacity-60 ${
                isDark
                  ? 'bg-white/5 border-white/10 text-white hover:bg-white/10'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Carregar mais {PAGE_SIZE}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
