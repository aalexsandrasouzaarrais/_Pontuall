import React, { useMemo, useState, useEffect } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CalendarRange,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Search,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import {
  AbsenceJustification,
  Employee,
  PjDeliverableReport,
  Shift,
  TimeOffRequest,
} from '@/types';
import {
  computeManagerAnalytics,
  DashboardFilters,
  resolveDateRangeFromPreset,
} from '@/shared/utils/attendanceAnalytics';
import {
  formatDateBR,
  formatMinutesToHoursString,
  getTodayDateString,
  matchesDateSearchQuery,
} from '@/shared/utils/dateUtils';
import { useTheme } from '@/shared/context/ThemeContext';
import {
  formatOvertimeDestinationLabel,
  formatOvertimeDestinationShort,
} from '@/shared/utils/overtimeUtils';
import { sanitizeCsvCell } from '@/shared/utils/security';
import {
  ManagerGroupMetaMap,
  TeamSubGroup,
  buildGroupFilenameSlug,
  buildTeamGroupFilterOptions,
  resolveEmployeeGroupLabels,
} from '@/shared/utils/teamGroupUtils';
import { showPolishedToast } from '@/components/ui/halo-toast';
import { logAuditEvent } from '@/modules/audit/services/auditService';
import { ManagerTabId } from './ManagerSidebar';
import { DashboardFilterBar } from './dashboard/DashboardFilterBar';
import {
  AbsencesTimelineChart,
  AttendanceDonutChart,
  DepartmentAbsenteeismChart,
  GpsComplianceCard,
  HoursComparisonChart,
  WeekdayPatternChart,
} from './dashboard/DashboardCharts';

interface ManagerDashboardViewProps {
  employees: Employee[];
  shifts: Shift[];
  justifications: AbsenceJustification[];
  requests: TimeOffRequest[];
  pjReports: PjDeliverableReport[];
  activeEmployee?: Employee;
  isDark: boolean;
  isRh?: boolean;
  groupMetaByManagerId?: ManagerGroupMetaMap;
  subTeams?: TeamSubGroup[];
  onNavigateTab: (tab: ManagerTabId) => void;
}

type DashboardSubView = 'absences' | 'hours';

function createDefaultFilters(): DashboardFilters {
  const initialRange = resolveDateRangeFromPreset('30d');
  return {
    periodPreset: '30d',
    startDate: initialRange.startDate,
    endDate: initialRange.endDate,
    department: 'all',
    employeeId: 'all',
    contractType: 'all',
    occurrenceFocus: 'all',
    groupFilter: 'all',
  };
}

export const ManagerDashboardView: React.FC<ManagerDashboardViewProps> = ({
  employees,
  shifts,
  justifications,
  requests,
  pjReports,
  activeEmployee,
  isDark,
  isRh = false,
  groupMetaByManagerId = {},
  subTeams = [],
  onNavigateTab,
}) => {
  const { branding } = useTheme();
  const [filters, setFilters] = useState<DashboardFilters>(() => createDefaultFilters());
  const [subView, setSubView] = useState<DashboardSubView>('absences');
  const [drilldownSearch, setDrilldownSearch] = useState('');
  const [drilldownLimit, setDrilldownLimit] = useState(15);
  const [showAllAlerts, setShowAllAlerts] = useState(false);

  useEffect(() => {
    setDrilldownLimit(15);
  }, [filters, drilldownSearch]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach((e) => {
      if (e.department) set.add(e.department);
    });
    if (set.size === 0) set.add('Geral');
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [employees]);

  const groupOptions = useMemo(
    () =>
      buildTeamGroupFilterOptions({
        employees,
        groupMetaMap: groupMetaByManagerId,
        subTeams,
        includeManagerGroups: Boolean(isRh),
        includeUnassigned: Boolean(isRh),
        scopedManagerId: !isRh ? activeEmployee?.id : undefined,
      }),
    [employees, groupMetaByManagerId, subTeams, isRh, activeEmployee?.id]
  );

  const analytics = useMemo(
    () =>
      computeManagerAnalytics({
        employees,
        shifts,
        justifications,
        requests,
        pjReports,
        filters,
        subTeams,
      }),
    [employees, shifts, justifications, requests, pjReports, filters, subTeams]
  );

  const dashboardAlerts = useMemo(
    () => analytics.alerts.filter((a) => a.kind !== 'pj_quota'),
    [analytics.alerts]
  );

  const searchedDrilldown = useMemo(() => {
    const q = drilldownSearch.trim().toLowerCase();
    if (!q) return analytics.drilldownRows;
    return analytics.drilldownRows.filter((row) => {
      const empName = (row.employee?.name || '').toLowerCase();
      const dept = (row.department || '').toLowerCase();
      const status = row.statusLabel.toLowerCase();
      const obs = (row.cleanObs || '').toLowerCase();
      return (
        empName.includes(q) ||
        dept.includes(q) ||
        status.includes(q) ||
        obs.includes(q) ||
        matchesDateSearchQuery(row.dateIso, q)
      );
    });
  }, [analytics.drilldownRows, drilldownSearch]);

  const visibleDrilldown = useMemo(
    () => searchedDrilldown.slice(0, drilldownLimit),
    [searchedDrilldown, drilldownLimit]
  );

  const handleResetFilters = () => {
    setFilters(createDefaultFilters());
    setDrilldownSearch('');
  };

  const handleExportDashboardCsv = () => {
    const headers = [
      'Data',
      'Colaborador',
      'Departamento',
      'Grupo / Equipe',
      'Regime',
      'Escala Prevista',
      'Ponto Realizado',
      'Previsto (min)',
      'Trabalhado Considerado (min)',
      'Atraso (min)',
      'HE Homologada (min)',
      'HE Pendente (min)',
      'Destino / Status HE',
      'Status',
      'GPS Fora do Raio',
      'Observações',
    ];

    const rows = searchedDrilldown.map((r) => {
      const heStatusCsv =
        r.overtimeStatus === 'homologated'
          ? formatOvertimeDestinationLabel(r.overtimeDestination)
          : r.overtimeStatus === 'pending'
            ? `Pendente (HE ${r.overtimeRatePercent || 50}%)`
            : r.overtimeStatus === 'forgetfulness'
              ? 'Esquecimento Ajustado'
              : r.overtimeStatus === 'adjusted'
                ? 'Ajustado p/ Horário Normal'
                : '—';

      return [
        sanitizeCsvCell(formatDateBR(r.dateIso)),
        sanitizeCsvCell(r.employee?.name || 'Colaborador'),
        sanitizeCsvCell(r.department),
        sanitizeCsvCell(
          resolveEmployeeGroupLabels(r.employee, employees, groupMetaByManagerId, subTeams)
        ),
        sanitizeCsvCell(r.employee?.contractType || 'CLT'),
        sanitizeCsvCell(
          r.shift.startTime && r.shift.endTime
            ? `${r.shift.startTime} - ${r.shift.endTime}`
            : '—'
        ),
        sanitizeCsvCell(
          r.shift.checkInTime
            ? `${r.shift.checkInTime} - ${r.shift.checkOutTime || 'Em aberto'}`
            : 'Sem registro'
        ),
        r.scheduledMinutes,
        r.effectiveWorkedMinutes,
        r.lateMinutes,
        r.overtimeHomologatedMinutes,
        r.overtimePendingMinutes,
        sanitizeCsvCell(heStatusCsv),
        sanitizeCsvCell(r.statusLabel),
        sanitizeCsvCell(r.isGpsOutside ? 'Sim' : 'Não'),
        sanitizeCsvCell(r.cleanObs || '—'),
      ].join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const groupSlug = buildGroupFilenameSlug(
      filters.groupFilter,
      employees,
      groupMetaByManagerId,
      subTeams
    );
    link.download = `dashboard-gestao-${filters.startDate}-a-${filters.endDate}${groupSlug ? `-${groupSlug}` : ''}-${getTodayDateString()}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);

    void logAuditEvent({
      actor: activeEmployee,
      module: 'aprovacoes',
      action: 'exportar',
      entityName: 'relatorio_csv',
      targetName: 'Dashboard Gerencial CSV',
      summary: `Exportou relatório do Dashboard Gerencial em CSV (${searchedDrilldown.length} linha(s), período ${filters.startDate} a ${filters.endDate}${groupSlug ? `, grupo: ${groupSlug}` : ''}).`,
      metadata: {
        periodoInicio: filters.startDate,
        periodoFim: filters.endDate,
        filtroDepartamento: filters.department,
        filtroGrupo: filters.groupFilter || 'all',
        filtroContrato: filters.contractType,
        linhasExportadas: searchedDrilldown.length,
      },
    });

    showPolishedToast({
      id: 'dashboard-csv-export',
      title: 'Relatório do Dashboard Exportado!',
      description: `${searchedDrilldown.length} registro(s) exportado(s) exatamente conforme os filtros ativos.`,
      rimVariant: 'success',
      duration: 3500,
    });
  };

  const renderDeltaBadge = (
    value: number | null,
    unit: string,
    invertPositiveIsBad: boolean = false
  ) => {
    if (value === null || value === 0) {
      return (
        <span className={`text-[10px] font-mono ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
          Estável vs período anterior
        </span>
      );
    }
    const isUp = value > 0;
    const isGood = invertPositiveIsBad ? !isUp : isUp;
    return (
      <span
        className={`inline-flex items-center gap-0.5 text-[10px] font-bold font-mono px-1.5 py-0.5 rounded-md ${
          isGood
            ? isDark
              ? 'bg-emerald-500/15 text-emerald-400'
              : 'bg-emerald-50 text-emerald-700'
            : isDark
              ? 'bg-rose-500/15 text-rose-400'
              : 'bg-rose-50 text-rose-700'
        }`}
      >
        {isUp ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
        <span>
          {isUp ? '+' : ''}
          {value}
          {unit} vs anterior
        </span>
      </span>
    );
  };

  const { kpis } = analytics;
  const justifiedRate = Number(
    Math.max(0, kpis.totalAbsenteeismRate - kpis.unexcusedAbsenteeismRate).toFixed(1)
  );
  const netBalanceFormatted = `${kpis.netBalanceMinutes >= 0 ? '+' : '-'}${formatMinutesToHoursString(
    Math.abs(kpis.netBalanceMinutes)
  )}`;

  const visibleAlerts = showAllAlerts
    ? dashboardAlerts
    : dashboardAlerts.slice(0, 3);

  return (
    <div className={`w-full space-y-5 animate-in fade-in duration-200 relative ${isDark ? 'text-white' : 'text-slate-900'}`}>
      {/* Glow Ambiente */}
      <div
        className="absolute -top-12 right-0 w-[480px] h-[320px] pointer-events-none rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(159, 36, 60, 0.14) 0%, rgba(100, 12, 30, 0.08) 45%, transparent 75%)',
          filter: 'blur(90px)',
          zIndex: 0,
        }}
      />

      {/* Hero Header */}
      <div
        className={`rounded-3xl p-6 sm:p-8 border shadow-2xl relative overflow-hidden ${
          isDark ? 'border-white/10' : 'border-slate-200'
        }`}
        style={{
          backgroundColor: isDark ? '#111216' : '#ffffff',
          boxShadow: isDark
            ? '0 20px 50px rgba(0,0,0,0.6)'
            : '0 10px 30px rgba(0,0,0,0.06)',
        }}
      >
        <div
          className="absolute -top-1/2 -right-10 w-[55%] h-[200%] pointer-events-none"
          style={{
            background: isDark
              ? 'radial-gradient(circle at 60% 50%, rgba(159, 36, 60, 0.22) 0%, rgba(100, 12, 30, 0.16) 45%, transparent 75%)'
              : 'radial-gradient(circle at 60% 50%, rgba(159, 36, 60, 0.10) 0%, rgba(100, 12, 30, 0.06) 45%, transparent 75%)',
            filter: 'blur(60px)',
          }}
        />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="max-w-2xl space-y-2">
            <div
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                isDark
                  ? 'text-slate-300 border-white/10 bg-white/5'
                  : 'text-slate-600 border-slate-200 bg-slate-100'
              }`}
            >
              <span className="w-3.5 h-0.5 rounded-full bg-[#9F243C]" />
              <span>PAINEL ANALÍTICO & INDICADORES</span>
            </div>

            <h1
              className={`text-2xl sm:text-3xl font-black tracking-tight leading-tight ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              Dashboard{' '}
              <span
                className="inline-block"
                style={{
                  backgroundImage: isDark
                    ? 'linear-gradient(90deg, #F9DE97 0%, #F59242 52%, #9F243C 100%)'
                    : 'linear-gradient(90deg, #640C1E 0%, #9F243C 52%, #F59242 100%)',
                  WebkitBackgroundClip: 'text',
                  backgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  color: 'transparent',
                }}
              >
                Gerencial
              </span>
            </h1>

            <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Visão interativa de faltas, atestados, atrasos e banco de horas — de{' '}
              <strong className={`font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>
                {formatDateBR(analytics.dateRange.startDate)}
              </strong>{' '}
              até{' '}
              <strong className={`font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>
                {formatDateBR(analytics.dateRange.endDate)}
              </strong>
              .
            </p>
          </div>

          {/* Sub-abas do Dashboard */}
          <div
            className={`flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl border self-start lg:self-center ${
              isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-100 border-slate-200'
            }`}
          >
            {[
              {
                id: 'absences' as const,
                label: 'Faltas & Presenças',
                icon: <BarChart3 className="w-3.5 h-3.5" />,
              },
              {
                id: 'hours' as const,
                label: 'Jornada & GPS',
                icon: <Clock className="w-3.5 h-3.5" />,
              },
            ].map((tab) => {
              const active = subView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubView(tab.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                    active
                      ? 'bg-[#9F243C] text-white shadow-md shadow-[#9F243C]/25'
                      : isDark
                        ? 'text-slate-400 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Barra de Filtros Globais */}
      <DashboardFilterBar
        filters={filters}
        onChange={setFilters}
        onReset={handleResetFilters}
        onExportCsv={handleExportDashboardCsv}
        departments={departments}
        employees={employees}
        groupOptions={groupOptions}
        subTeams={subTeams}
        isDark={isDark}
        totalMatchingRows={searchedDrilldown.length}
      />

      {/* 5 KPI Cards Executivos */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4 relative z-10">
        {[
          {
            label: 'Taxa de Absenteísmo',
            value: kpis.evaluatedShifts > 0 ? `${kpis.totalAbsenteeismRate}%` : '—',
            sub: `Injust.: ${kpis.unexcusedAbsenteeismRate}% • Atest.: ${justifiedRate}%`,
            dotColor: '#e11d48',
            delta: renderDeltaBadge(kpis.deltas.totalAbsenteeismDiffPP, ' p.p.', true),
          },
          {
            label: 'Faltas no Período',
            value: String(kpis.totalAbsences).padStart(2, '0'),
            sub: `${kpis.unexcusedAbsences} injustificada(s) • ${kpis.justifiedAbsences} abonada(s)`,
            dotColor: '#9F243C',
            delta: renderDeltaBadge(kpis.deltas.totalAbsencesDiff, '', true),
          },
          {
            label: 'Pontualidade',
            value:
              kpis.presentCount + kpis.lateCount > 0 ? `${kpis.punctualityRate}%` : '—',
            sub: `${kpis.lateCount} atraso(s) • ${formatMinutesToHoursString(kpis.totalLateMinutes)}`,
            dotColor: '#F59242',
            delta: renderDeltaBadge(kpis.deltas.punctualityDiffPP, ' p.p.', false),
          },
          {
            label: 'Horas Realizadas',
            value: formatMinutesToHoursString(kpis.totalWorkedMinutes),
            sub: `Prev.: ${formatMinutesToHoursString(kpis.totalScheduledMinutes)} • Saldo ${netBalanceFormatted}`,
            dotColor: '#22c55e',
            delta: renderDeltaBadge(kpis.deltas.workedHoursDiff, 'h', false),
          },
          {
            label: 'Pendências & Alertas',
            value: String(kpis.pendingApprovalsCount + dashboardAlerts.length).padStart(2, '0'),
            sub: `${kpis.pendingApprovalsCount} homologação(ões) • ${dashboardAlerts.length} alerta(s)`,
            dotColor: '#38bdf8',
            delta: (
              <button
                type="button"
                onClick={() => onNavigateTab('aprovacoes')}
                className={`text-[10px] font-bold hover:underline cursor-pointer inline-flex items-center gap-1 ${
                  isDark ? 'text-[#c92a49]' : 'text-[#9F243C]'
                }`}
              >
                <span>Ir para Aprovações</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </button>
            ),
          },
        ].map((kpi, idx) => {
          const customDotPalette = branding?.isCustom
            ? [
                branding.cssVariablesLight['--brand-primary'],
                branding.cssVariablesLight['--brand-accent'],
                branding.cssVariablesLight['--brand-secondary'],
                branding.cssVariablesLight['--brand-primary'],
                branding.cssVariablesLight['--brand-accent'],
              ]
            : null;
          const resolvedDotColor = customDotPalette?.[idx] || kpi.dotColor;
          return (
          <div
            key={idx}
            className={`p-4 sm:p-5 rounded-2xl border space-y-2 transition-transform hover:-translate-y-0.5 ${
              isDark
                ? 'bg-[#15161b] border-[#282a33] shadow-[0_8px_24px_rgba(0,0,0,0.35)]'
                : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[10px] font-bold uppercase tracking-wider ${
                  isDark ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                {kpi.label}
              </span>
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{
                  backgroundColor: resolvedDotColor,
                  boxShadow: `0 0 8px ${resolvedDotColor}`,
                }}
              />
            </div>
            <div
              className={`text-2xl sm:text-3xl font-black font-mono ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              {kpi.value}
            </div>
            <div className={`text-[11px] font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {kpi.sub}
            </div>
            <div className="pt-0.5">{kpi.delta}</div>
          </div>
          );
        })}
      </div>

      {/* Faixa de Alertas Proativos */}
      {dashboardAlerts.length > 0 && (
        <div
          className={`p-4 rounded-2xl border space-y-3 ${
            isDark
              ? 'bg-amber-950/20 border-amber-500/25'
              : 'bg-amber-50/80 border-amber-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold">
              <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
              <span className={isDark ? 'text-amber-200' : 'text-amber-900'}>
                Alertas Inteligentes de Gestão ({dashboardAlerts.length})
              </span>
            </div>
            {dashboardAlerts.length > 3 && (
              <button
                type="button"
                onClick={() => setShowAllAlerts((v) => !v)}
                className={`text-[11px] font-bold hover:underline cursor-pointer ${
                  isDark ? 'text-[#c92a49]' : 'text-[#9F243C]'
                }`}
              >
                {showAllAlerts ? 'Recolher' : `Ver todos (${dashboardAlerts.length})`}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {visibleAlerts.map((al) => (
              <button
                key={al.id}
                type="button"
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    employeeId: prev.employeeId === al.employeeId ? 'all' : al.employeeId,
                  }))
                }
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  al.severity === 'high'
                    ? isDark
                      ? 'bg-rose-950/30 border-rose-500/30 hover:border-rose-400/50'
                      : 'bg-white border-rose-200 hover:border-rose-300'
                    : isDark
                      ? 'bg-[#111216]/70 border-amber-500/25 hover:border-amber-400/50'
                      : 'bg-white border-amber-200 hover:border-amber-300'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <AlertTriangle
                    className={`w-3.5 h-3.5 shrink-0 ${
                      al.severity === 'high' ? 'text-rose-500' : 'text-amber-500'
                    }`}
                  />
                  <span className={isDark ? 'text-white' : 'text-slate-900'}>{al.title}</span>
                </div>
                <p className={`text-[11px] mt-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                  {al.description}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* SUB-VISÃO 1: Faltas, Presenças & Pontualidade */}
      {subView === 'absences' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <AbsencesTimelineChart data={analytics.timeline} isDark={isDark} />
            <AttendanceDonutChart
              data={analytics.statusDistribution}
              kpis={analytics.kpis}
              activeFocus={filters.occurrenceFocus}
              onSelectFocus={(focus) =>
                setFilters((prev) => ({ ...prev, occurrenceFocus: focus }))
              }
              isDark={isDark}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <DepartmentAbsenteeismChart
              data={analytics.byDepartment}
              selectedDepartment={filters.department}
              onSelectDepartment={(dept) =>
                setFilters((prev) => ({
                  ...prev,
                  department: dept,
                  employeeId: 'all',
                }))
              }
              isDark={isDark}
            />
            <WeekdayPatternChart data={analytics.byWeekday} isDark={isDark} />
          </div>

          {/* Ranking de Atenção por Colaborador */}
          <div
            className={`p-5 rounded-2xl border ${
              isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h3 className={`text-sm sm:text-base font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  Ranking de Atenção por Colaborador (Faltas & Atrasos)
                </h3>
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Clique em um colaborador para isolar seus indicadores no Dashboard
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('aprovacoes')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer self-start sm:self-center ${
                  isDark
                    ? 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                    : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Abrir Central de Aprovações
              </button>
            </div>

            {analytics.employeeRanking.length === 0 ? (
              <div className={`py-8 text-center text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Nenhum colaborador com turnos avaliados neste recorte.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {analytics.employeeRanking.slice(0, 9).map((item) => {
                  const isSelected = filters.employeeId === item.employee.id;
                  return (
                    <button
                      key={item.employee.id}
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          employeeId: isSelected ? 'all' : item.employee.id,
                        }))
                      }
                      className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        isSelected
                          ? 'border-[#F59242] bg-[#F59242]/10'
                          : isDark
                            ? 'bg-[#0e0f12] border-[#282a33] hover:border-white/20'
                            : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={
                            item.employee.avatar ||
                            `https://ui-avatars.com/api/?name=${encodeURIComponent(
                              item.employee.name
                            )}&background=96183c&color=fff`
                          }
                          alt={item.employee.name}
                          className="w-10 h-10 rounded-full object-cover border border-white/10 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className={`text-xs font-bold truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                            {item.employee.name}
                          </div>
                          <div className={`text-[10px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {item.employee.department || 'Geral'} • {item.evaluatedShifts} turno(s)
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[10px] font-mono">
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 font-bold">
                              {item.absentCount} falta(s)
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500 font-bold">
                              {item.justifiedCount} atest.
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-bold">
                              {item.lateCount} atraso(s)
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-sm font-black font-mono ${
                            item.absenteeismRate >= 10
                              ? 'text-rose-500'
                              : item.absenteeismRate > 0
                                ? 'text-amber-500'
                                : 'text-emerald-500'
                          }`}
                        >
                          {item.absenteeismRate}%
                        </div>
                        <span className={`text-[9px] uppercase font-bold ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                          Absent.
                        </span>
                        {item.lateMinutes > 0 && (
                          <div className="text-[10px] font-mono text-amber-500 mt-0.5">
                            -{item.lateMinutes}m
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-VISÃO 2: Jornada, Banco de Horas & GPS */}
      {subView === 'hours' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <HoursComparisonChart
            data={analytics.byDepartment}
            kpis={analytics.kpis}
            isDark={isDark}
          />
          <GpsComplianceCard
            kpis={analytics.kpis}
            activeFocus={filters.occurrenceFocus}
            onToggleGpsFocus={() =>
              setFilters((prev) => ({
                ...prev,
                occurrenceFocus:
                  prev.occurrenceFocus === 'gps_outside' ? 'all' : 'gps_outside',
              }))
            }
            isDark={isDark}
          />
        </div>
      )}

      {/* Tabela Drill-Down Filtrada */}
      <div
        className={`rounded-2xl border overflow-hidden ${
          isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-sm'
        }`}
      >
        <div
          className={`p-4 sm:p-5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isDark ? 'border-[#282a33]' : 'border-slate-200'
          }`}
        >
          <div>
            <h3 className={`text-sm sm:text-base font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>
              Detalhamento do Recorte ({searchedDrilldown.length})
            </h3>
            <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Turnos e ocorrências exatamente correspondentes aos filtros e cliques acima
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${
                  isDark ? 'text-slate-500' : 'text-slate-400'
                }`}
              />
              <input
                type="text"
                value={drilldownSearch}
                onChange={(e) => setDrilldownSearch(e.target.value)}
                placeholder="Buscar na lista..."
                className={`pl-8 pr-3 py-1.5 rounded-xl text-xs border outline-none ${
                  isDark
                    ? 'bg-[#0e0f12] border-[#282a33] text-white placeholder:text-slate-500 focus:border-[#F59242]'
                    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-[#9F243C]'
                }`}
              />
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('orbit')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 cursor-pointer ${
                isDark
                  ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <CalendarRange className="w-3.5 h-3.5 text-[#F59242]" />
              <span>Escalas</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[780px]">
            <thead>
              <tr
                className={`border-b font-mono text-[10px] uppercase ${
                  isDark
                    ? 'bg-[#101115] border-[#282a33] text-slate-400'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <th className="p-3.5 font-bold">Data</th>
                <th className="p-3.5 font-bold">Colaborador</th>
                <th className="p-3.5 font-bold">Setor</th>
                <th className="p-3.5 font-bold">Previsto</th>
                <th className="p-3.5 font-bold">Ponto Real</th>
                <th className="p-3.5 font-bold">Apuração</th>
                <th className="p-3.5 font-bold">Status</th>
                <th className="p-3.5 font-bold">Observações</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-white/5' : 'divide-slate-100'}`}>
              {visibleDrilldown.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className={`p-8 text-center text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}
                  >
                    Nenhum turno encontrado para os filtros aplicados.
                  </td>
                </tr>
              ) : (
                visibleDrilldown.map((row) => {
                  const statusClasses =
                    row.category === 'present'
                      ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                      : row.category === 'late'
                        ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
                        : row.category === 'absent'
                          ? 'bg-rose-500/15 text-rose-500 border-rose-500/30'
                          : row.category === 'justified'
                            ? 'bg-sky-500/15 text-sky-500 border-sky-500/30'
                            : isDark
                              ? 'bg-white/5 text-slate-400 border-white/10'
                              : 'bg-slate-100 text-slate-600 border-slate-200';

                  return (
                    <tr
                      key={row.shift.id}
                      className={`transition-colors ${
                        isDark ? 'hover:bg-white/[0.03]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className={`p-3.5 font-mono whitespace-nowrap ${isDark ? 'text-white' : 'text-slate-800'}`}>
                        {formatDateBR(row.dateIso)}
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={
                              row.employee?.avatar ||
                              `https://ui-avatars.com/api/?name=${encodeURIComponent(
                                row.employee?.name || 'C'
                              )}&background=96183c&color=fff`
                            }
                            alt={row.employee?.name || 'Colaborador'}
                            className="w-7 h-7 rounded-full object-cover shrink-0"
                          />
                          <span className={`font-bold truncate max-w-[160px] ${isDark ? 'text-white' : 'text-slate-900'}`}>
                            {row.employee?.name || 'Colaborador'}
                          </span>
                        </div>
                      </td>
                      <td className="p-3.5 whitespace-nowrap">
                        <span className={isDark ? 'text-slate-200' : 'text-slate-700'}>
                          {row.department}
                        </span>
                      </td>
                      <td className={`p-3.5 font-mono whitespace-nowrap ${isDark ? 'text-white' : 'text-slate-800'}`}>
                        {row.shift.startTime} – {row.shift.endTime}
                      </td>
                      <td className={`p-3.5 font-mono whitespace-nowrap ${isDark ? 'text-white' : 'text-slate-800'}`}>
                        {row.shift.checkInTime
                          ? `${row.shift.checkInTime} → ${row.shift.checkOutTime || 'Em aberto'}`
                          : 'Sem registro'}
                      </td>
                      <td className="p-3.5 font-mono whitespace-nowrap">
                        {row.overtimeStatus === 'homologated' ? (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-emerald-500 font-bold inline-flex items-center gap-1">
                              <TrendingUp className="w-3 h-3" />+{row.overtimeHomologatedMinutes}m HE ({formatOvertimeDestinationShort(row.overtimeDestination)})
                            </span>
                            {row.exceedsDailyCltCap && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-500/15 text-rose-500 border border-rose-500/30">
                                &gt;2h CLT
                              </span>
                            )}
                          </div>
                        ) : row.overtimeStatus === 'pending' ? (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-amber-500 font-bold inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />+{row.overtimePendingMinutes}m HE Pendente
                            </span>
                            {row.exceedsDailyCltCap && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-500/15 text-rose-500 border border-rose-500/30">
                                &gt;2h CLT
                              </span>
                            )}
                          </div>
                        ) : row.overtimeStatus === 'forgetfulness' ? (
                          <span className="text-sky-500 font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            Esquecimento Ajustado
                          </span>
                        ) : row.overtimeStatus === 'adjusted' ? (
                          <span className={`font-semibold inline-flex items-center gap-1 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                            <Clock className="w-3 h-3" />
                            Ajustado (Horário Normal)
                          </span>
                        ) : row.lateMinutes > 0 ? (
                          <span className="text-amber-500 font-bold inline-flex items-center gap-1">
                            <TrendingDown className="w-3 h-3" />-{row.lateMinutes}m atraso
                          </span>
                        ) : row.workedMinutes > 0 ? (
                          <span className="inline-flex items-center gap-1 text-emerald-500">
                            <UserCheck className="w-3 h-3" />
                            {formatMinutesToHoursString(row.workedMinutes)}
                          </span>
                        ) : row.category === 'justified' ? (
                          <span className="inline-flex items-center gap-1 text-sky-500">
                            <CheckCircle2 className="w-3 h-3" />
                            Abonado
                          </span>
                        ) : (
                          <span className={isDark ? 'text-slate-500' : 'text-slate-400'}>
                            —
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusClasses}`}
                        >
                          {row.statusLabel}
                        </span>
                      </td>
                      <td className="p-3.5 max-w-[260px]">
                        <div className="flex items-center gap-1.5 truncate">
                          {row.isGpsOutside && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/25 shrink-0">
                              <MapPin className="w-2.5 h-2.5" />
                              Fora GPS
                            </span>
                          )}
                          <span
                            className={`truncate text-[11px] ${
                              isDark ? 'text-slate-400' : 'text-slate-600'
                            }`}
                            title={row.cleanObs}
                          >
                            {row.cleanObs || '—'}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {searchedDrilldown.length > drilldownLimit && (
          <div
            className={`p-3 border-t flex items-center justify-center ${
              isDark ? 'border-[#282a33]' : 'border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setDrilldownLimit((prev) => prev + 20)}
              className={`px-4 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                isDark
                  ? 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Mostrar mais ({searchedDrilldown.length - drilldownLimit} restantes)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
