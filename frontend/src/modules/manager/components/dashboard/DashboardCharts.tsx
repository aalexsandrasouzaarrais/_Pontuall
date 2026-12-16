import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { MapPin, Clock, AlertCircle, CheckCircle2, Briefcase } from 'lucide-react';
import {
  DashboardKpis,
  DepartmentAnalyticsItem,
  OccurrenceFocus,
  PjBucketAnalyticsItem,
  PjContractorAnalyticsItem,
  StatusDistributionItem,
  TimelinePoint,
  WeekdayPatternItem,
} from '@/shared/utils/attendanceAnalytics';
import { formatMinutesToHoursString } from '@/shared/utils/dateUtils';
import { useTheme } from '@/shared/context/ThemeContext';

function useChartBrandPalette() {
  const { branding } = useTheme();
  if (!branding?.isCustom) {
    return {
      isCustom: false,
      absent: '#e11d48',
      justified: '#38bdf8',
      late: '#F59242',
      present: '#10b981',
      pending: '#64748b',
    };
  }
  const primary = branding.cssVariablesLight['--brand-primary'] || '#e11d48';
  const accent = branding.cssVariablesLight['--brand-accent'] || '#F59242';
  const secondary = branding.cssVariablesLight['--brand-secondary'] || '#38bdf8';
  const primaryDark = branding.cssVariablesLight['--brand-primary-dark'] || primary;
  return {
    isCustom: true,
    absent: primary,
    late: accent,
    justified: secondary !== primary ? secondary : '#38bdf8',
    present: '#10b981',
    pending: primaryDark !== primary ? primaryDark : '#64748b',
  };
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number | string;
    color?: string;
    payload?: any;
  }>;
  label?: string;
  isDark: boolean;
  suffix?: string;
}

const ChartTooltipCard: React.FC<CustomTooltipProps> = ({
  active,
  payload,
  label,
  isDark,
  suffix = '',
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const firstPayload = payload[0]?.payload;
  const headerText = firstPayload?.fullDate || firstPayload?.dayFull || firstPayload?.dept || label || '';

  return (
    <div
      className={`px-3.5 py-2.5 rounded-xl border shadow-xl text-xs space-y-1.5 backdrop-blur-md ${
        isDark
          ? 'bg-[#111216]/95 border-[#282a33] text-white'
          : 'bg-white/95 border-slate-200 text-slate-900'
      }`}
    >
      {headerText && (
        <div
          className={`font-bold pb-1 border-b ${
            isDark ? 'border-white/10 text-slate-200' : 'border-slate-200 text-slate-800'
          }`}
        >
          {headerText}
        </div>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#F59242' }}
              />
              <span className={isDark ? 'text-slate-300' : 'text-slate-600'}>
                {entry.name}
              </span>
            </span>
            <span className="font-mono font-bold">
              {entry.value}
              {suffix}
            </span>
          </div>
        ))}
      </div>
      {typeof firstPayload?.absenteeismRate === 'number' && (
        <div
          className={`pt-1 border-t text-[11px] flex items-center justify-between gap-3 ${
            isDark ? 'border-white/10 text-slate-400' : 'border-slate-100 text-slate-500'
          }`}
        >
          <span>Taxa de absenteísmo</span>
          <span className="font-mono font-bold text-[#F59242]">
            {firstPayload.absenteeismRate}%
          </span>
        </div>
      )}
    </div>
  );
};

interface ChartCardShellProps {
  title: string;
  subtitle: string;
  isDark: boolean;
  badge?: string;
  children: React.ReactNode;
}

const ChartCardShell: React.FC<ChartCardShellProps> = ({
  title,
  subtitle,
  isDark,
  badge,
  children,
}) => (
  <div
    className={`p-5 rounded-2xl border transition-colors min-w-0 flex flex-col ${
      isDark
        ? 'bg-[#15161b] border-[#282a33] shadow-[0_8px_24px_rgba(0,0,0,0.35)]'
        : 'bg-white border-slate-200 shadow-sm'
    }`}
  >
    <div className="flex items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h3 className={`text-sm sm:text-base font-extrabold tracking-tight ${isDark ? 'text-white' : 'text-slate-900'}`}>
          {title}
        </h3>
        <p className={`text-[11px] mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          {subtitle}
        </p>
      </div>
      {badge && (
        <span
          className={`shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-bold font-mono border ${
            isDark
              ? 'bg-white/5 border-white/10 text-slate-300'
              : 'bg-slate-100 border-slate-200 text-slate-600'
          }`}
        >
          {badge}
        </span>
      )}
    </div>
    <div className="w-full min-w-0 flex-1">{children}</div>
  </div>
);

const EmptyChartState: React.FC<{ isDark: boolean; message?: string }> = ({
  isDark,
  message = 'Sem registros no período e filtros selecionados.',
}) => (
  <div
    className={`h-[260px] flex flex-col items-center justify-center text-center rounded-xl border border-dashed px-4 ${
      isDark ? 'border-white/10 bg-[#0e0f12]/60 text-slate-400' : 'border-slate-200 bg-slate-50 text-slate-500'
    }`}
  >
    <AlertCircle className="w-6 h-6 mb-2 opacity-60 text-[#F59242]" />
    <p className="text-xs font-medium">{message}</p>
  </div>
);

/* 1. Evolução de Faltas, Atestados e Atrasos no Tempo */
export const AbsencesTimelineChart: React.FC<{
  data: TimelinePoint[];
  isDark: boolean;
}> = ({ data, isDark }) => {
  const chartColors = useChartBrandPalette();
  const hasAnyValues = data.some((d) => d.absent > 0 || d.justified > 0 || d.late > 0 || d.present > 0);
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';

  return (
    <ChartCardShell
      title="Evolução de Faltas, Atestados e Atrasos"
      subtitle="Distribuição cronológica de ocorrências no período filtrado"
      badge="Linha do Tempo"
      isDark={isDark}
    >
      {!hasAnyValues ? (
        <EmptyChartState isDark={isDark} />
      ) : (
        <div className="w-full h-[280px] min-w-0">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: tickColor, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                minTickGap={16}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: tickColor, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<ChartTooltipCard isDark={isDark} />} />
              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
              <Bar
                dataKey="absent"
                name="Falta Injustificada"
                stackId="occ"
                fill={chartColors.absent}
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="justified"
                name="Atestado / Abono"
                stackId="occ"
                fill={chartColors.justified}
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="late"
                name="Atraso"
                stackId="occ"
                fill={chartColors.late}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCardShell>
  );
};

/* 2. Distribuição Geral de Presença (Donut Interativo com Cross-Filter) */
export const AttendanceDonutChart: React.FC<{
  data: StatusDistributionItem[];
  kpis: DashboardKpis;
  activeFocus: OccurrenceFocus;
  onSelectFocus: (focus: OccurrenceFocus) => void;
  isDark: boolean;
}> = ({ data, kpis, activeFocus, onSelectFocus, isDark }) => {
  const chartColors = useChartBrandPalette();
  const resolveSliceColor = (item: StatusDistributionItem) => {
    if (!chartColors.isCustom) return item.color;
    if (item.focusKey === 'absent') return chartColors.absent;
    if (item.focusKey === 'late') return chartColors.late;
    if (item.focusKey === 'justified') return chartColors.justified;
    if (item.name.toLowerCase().includes('presente')) return chartColors.present;
    return chartColors.pending;
  };
  const attendancePct =
    kpis.evaluatedShifts > 0
      ? Math.round(((kpis.presentCount + kpis.lateCount) / kpis.evaluatedShifts) * 100)
      : 0;

  return (
    <ChartCardShell
      title="Distribuição Geral de Presença"
      subtitle="Clique em uma fatia para filtrar os indicadores por ocorrência"
      badge="Interativo"
      isDark={isDark}
    >
      {data.length === 0 ? (
        <EmptyChartState isDark={isDark} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
          <div className="sm:col-span-7 relative h-[250px] min-w-0">
            <ResponsiveContainer width="100%" height={250}>
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={58}
                  outerRadius={92}
                  paddingAngle={3}
                  onClick={(entry: any) => {
                    const fk = entry?.payload?.focusKey ?? entry?.focusKey;
                    if (
                      fk === 'absent' ||
                      fk === 'justified' ||
                      fk === 'late'
                    ) {
                      onSelectFocus(activeFocus === fk ? 'all' : fk);
                    } else {
                      onSelectFocus('all');
                    }
                  }}
                  className="cursor-pointer outline-none"
                >
                  {data.map((item, idx) => {
                    const dimmed =
                      activeFocus !== 'all' && item.focusKey !== activeFocus;
                    return (
                      <Cell
                        key={idx}
                        fill={resolveSliceColor(item)}
                        fillOpacity={dimmed ? 0.35 : 1}
                        stroke={isDark ? '#15161b' : '#ffffff'}
                        strokeWidth={2}
                      />
                    );
                  })}
                </Pie>
                <Tooltip content={<ChartTooltipCard isDark={isDark} suffix=" turno(s)" />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className={`text-2xl font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>
                {kpis.evaluatedShifts > 0 ? `${attendancePct}%` : '—'}
              </span>
              <span className={`text-[10px] font-semibold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Presença Efetiva
              </span>
            </div>
          </div>

          <div className="sm:col-span-5 space-y-2">
            {data.map((item) => {
              const clickable =
                item.focusKey === 'absent' ||
                item.focusKey === 'justified' ||
                item.focusKey === 'late';
              const isSelected = activeFocus === item.focusKey;
              return (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => {
                    if (!clickable) {
                      onSelectFocus('all');
                      return;
                    }
                    const fk = item.focusKey as OccurrenceFocus;
                    onSelectFocus(activeFocus === fk ? 'all' : fk);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                    isSelected
                      ? isDark
                        ? 'bg-white/10 border-white/30 text-white'
                        : 'bg-slate-100 border-slate-400 text-slate-900'
                      : isDark
                        ? 'bg-[#0e0f12] border-[#282a33] text-slate-300 hover:border-white/20'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: resolveSliceColor(item) }}
                    />
                    <span className="truncate font-medium">{item.name}</span>
                  </span>
                  <span className="font-mono font-bold shrink-0">{item.value}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </ChartCardShell>
  );
};

/* 3. Faltas e Absenteísmo por Departamento (Barras Horizontais Clicáveis) */
export const DepartmentAbsenteeismChart: React.FC<{
  data: DepartmentAnalyticsItem[];
  selectedDepartment: string;
  onSelectDepartment: (dept: string) => void;
  isDark: boolean;
}> = ({ data, selectedDepartment, onSelectDepartment, isDark }) => {
  const chartColors = useChartBrandPalette();
  const chartData = data.slice(0, 8);
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';

  return (
    <ChartCardShell
      title="Faltas & Absenteísmo por Departamento"
      subtitle="Clique em um setor para filtrar todo o painel"
      badge={`${data.length} setor(es)`}
      isDark={isDark}
    >
      {chartData.length === 0 ? (
        <EmptyChartState isDark={isDark} />
      ) : (
        <div className="w-full h-[280px] min-w-0">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart
              data={chartData}
              layout="vertical"
              margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
              <XAxis
                type="number"
                allowDecimals={false}
                tick={{ fill: tickColor, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="dept"
                width={105}
                tick={{ fill: tickColor, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<ChartTooltipCard isDark={isDark} />} />
              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
              <Bar
                dataKey="absentCount"
                name="Falta Injustificada"
                stackId="dept"
                fill={chartColors.absent}
                className="cursor-pointer"
                onClick={(entry: any) => {
                  const deptName = entry?.payload?.dept ?? entry?.dept;
                  if (deptName) {
                    onSelectDepartment(selectedDepartment === deptName ? 'all' : deptName);
                  }
                }}
              />
              <Bar
                dataKey="justifiedCount"
                name="Atestado / Abono"
                stackId="dept"
                fill={chartColors.justified}
                radius={[0, 4, 4, 0]}
                className="cursor-pointer"
                onClick={(entry: any) => {
                  const deptName = entry?.payload?.dept ?? entry?.dept;
                  if (deptName) {
                    onSelectDepartment(selectedDepartment === deptName ? 'all' : deptName);
                  }
                }}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCardShell>
  );
};

/* 4. Padrão por Dia da Semana (Seg–Dom) */
export const WeekdayPatternChart: React.FC<{
  data: WeekdayPatternItem[];
  isDark: boolean;
}> = ({ data, isDark }) => {
  const chartColors = useChartBrandPalette();
  const hasIssues = data.some((d) => d.totalIssues > 0);
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';

  return (
    <ChartCardShell
      title="Padrão de Ausências e Atrasos na Semana"
      subtitle="Identifica concentração de faltas em segundas, sextas ou finais de semana"
      badge="Seg – Dom"
      isDark={isDark}
    >
      {!hasIssues ? (
        <EmptyChartState isDark={isDark} message="Nenhuma falta ou atraso registrado neste recorte." />
      ) : (
        <div className="w-full h-[280px] min-w-0">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
              <XAxis
                dataKey="dayShort"
                tick={{ fill: tickColor, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: tickColor, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<ChartTooltipCard isDark={isDark} />} />
              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
              <Bar dataKey="absent" name="Faltas Injustificadas" fill={chartColors.absent} radius={[4, 4, 0, 0]} />
              <Bar dataKey="justified" name="Atestados" fill={chartColors.justified} radius={[4, 4, 0, 0]} />
              <Bar dataKey="late" name="Atrasos" fill={chartColors.late} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCardShell>
  );
};

/* 5. Horas Previstas vs Realizadas por Departamento */
export const HoursComparisonChart: React.FC<{
  data: DepartmentAnalyticsItem[];
  kpis: DashboardKpis;
  isDark: boolean;
}> = ({ data, kpis, isDark }) => {
  const chartData = data.slice(0, 8);
  const hasHours = chartData.some((d) => d.scheduledHours > 0 || d.workedHours > 0);
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';

  return (
    <ChartCardShell
      title="Horas Previstas vs Trabalhadas por Setor"
      subtitle="Comparação de carga horária apurada e saldo de Banco de Horas"
      badge="Carga Horária"
      isDark={isDark}
    >
      {!hasHours ? (
        <EmptyChartState isDark={isDark} />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-50 border-slate-200'}`}>
              <span className="text-[10px] font-bold uppercase text-emerald-500 block">HE Homologadas</span>
              <span className={`text-sm font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>
                +{formatMinutesToHoursString(kpis.overtimeHomologatedMinutes)}
              </span>
              {kpis.overtimeHomologatedMinutes > 0 && (
                <span className={`block text-[9px] font-mono mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Banco: {formatMinutesToHoursString(kpis.overtimeBankMinutes)} • Folha: {formatMinutesToHoursString(kpis.overtimePayroll50Minutes + kpis.overtimePayroll100Minutes)}
                </span>
              )}
            </div>
            <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-50 border-slate-200'}`}>
              <span className="text-[10px] font-bold uppercase text-amber-500 block">HE Pendentes</span>
              <span className={`text-sm font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>
                +{formatMinutesToHoursString(kpis.overtimePendingMinutes)}
              </span>
            </div>
            <div className={`p-2.5 rounded-xl border ${isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-50 border-slate-200'}`}>
              <span className="text-[10px] font-bold uppercase text-rose-500 block">Débitos / Faltas</span>
              <span className={`text-sm font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>
                -{formatMinutesToHoursString(kpis.deficitMinutes)}
              </span>
            </div>
          </div>

          <div className="w-full h-[250px] min-w-0">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={chartData} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="dept"
                  tick={{ fill: tickColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: tickColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<ChartTooltipCard isDark={isDark} suffix="h" />} />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                <Bar dataKey="scheduledHours" name="Previsto (h)" fill="#64748b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="workedHours" name="Realizado (h)" fill="#F59242" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </ChartCardShell>
  );
};

/* 6. Conformidade GPS & Esquecimento de Ponto */
export const GpsComplianceCard: React.FC<{
  kpis: DashboardKpis;
  activeFocus: OccurrenceFocus;
  onToggleGpsFocus: () => void;
  isDark: boolean;
}> = ({ kpis, activeFocus, onToggleGpsFocus, isDark }) => {
  const validPct =
    kpis.gpsTotalPunches > 0
      ? Math.round((kpis.gpsValidCount / kpis.gpsTotalPunches) * 100)
      : 100;

  const pieData = [
    { name: 'Dentro do Raio GPS', value: kpis.gpsValidCount, color: '#22c55e' },
    { name: 'Fora do Perímetro', value: kpis.gpsOutsideCount, color: '#F59242' },
  ].filter((d) => d.value > 0);

  return (
    <ChartCardShell
      title="Conformidade de Perímetro (GPS) & Batidas"
      subtitle="Auditoria de registros dentro/fora do posto e ajustes de esquecimento"
      badge="Portaria 671"
      isDark={isDark}
    >
      {kpis.gpsTotalPunches === 0 ? (
        <EmptyChartState isDark={isDark} message="Nenhuma batida com metadado de GPS no período." />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <div className="sm:col-span-6 relative h-[210px] min-w-0">
              <ResponsiveContainer width="100%" height={210}>
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={80}
                    paddingAngle={4}
                  >
                    {pieData.map((entry, idx) => (
                      <Cell
                        key={idx}
                        fill={entry.color}
                        stroke={isDark ? '#15161b' : '#ffffff'}
                        strokeWidth={2}
                      />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltipCard isDark={isDark} suffix=" batida(s)" />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className={`text-xl font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  {validPct}%
                </span>
                <span className={`text-[10px] uppercase font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  GPS Válido
                </span>
              </div>
            </div>

            <div className="sm:col-span-6 space-y-2.5">
              <div className={`p-3 rounded-xl border flex items-center justify-between ${isDark ? 'bg-[#0e0f12] border-[#282a33] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'}`}>
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  <span>No posto autorizado</span>
                </span>
                <span className={`font-mono font-bold text-sm ${isDark ? 'text-white' : 'text-slate-900'}`}>{kpis.gpsValidCount}</span>
              </div>

              <button
                type="button"
                onClick={onToggleGpsFocus}
                className={`w-full p-3 rounded-xl border flex items-center justify-between transition-all cursor-pointer ${
                  activeFocus === 'gps_outside'
                    ? 'bg-orange-500/20 border-orange-500/50 text-orange-500'
                    : isDark
                      ? 'bg-[#0e0f12] border-[#282a33] text-white hover:border-orange-500/40'
                      : 'bg-slate-50 border-slate-200 text-slate-900 hover:border-orange-300'
                }`}
              >
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <MapPin className="w-4 h-4 text-[#F59242]" />
                  <span>Fora do raio (filtrar)</span>
                </span>
                <span className="font-mono font-bold text-sm">{kpis.gpsOutsideCount}</span>
              </button>

              <div className={`p-3 rounded-xl border flex items-center justify-between ${isDark ? 'bg-[#0e0f12] border-[#282a33] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'}`}>
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <Clock className="w-4 h-4 text-sky-400" />
                  <span>Esquecimentos declarados</span>
                </span>
                <span className={`font-mono font-bold text-sm ${isDark ? 'text-white' : 'text-slate-900'}`}>{kpis.forgetfulnessCount}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </ChartCardShell>
  );
};

/* 7. Visão Analítica PJ (Cotas Mensais + Custos por Projeto) */
export const PjAnalyticsSection: React.FC<{
  contractors: PjContractorAnalyticsItem[];
  byProject: PjBucketAnalyticsItem[];
  totalHours: number;
  approvedHours: number;
  estimatedApprovedCost: number;
  estimatedTotalCost: number;
  isDark: boolean;
  onNavigatePj: () => void;
}> = ({
  contractors,
  byProject,
  totalHours,
  approvedHours,
  estimatedApprovedCost,
  estimatedTotalCost,
  isDark,
  onNavigatePj,
}) => {
  const formatBRL = (v: number) =>
    v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';

  if (contractors.length === 0) {
    return (
      <ChartCardShell
        title="Entregas, Cotas & Custos PJ"
        subtitle="Nenhum prestador PJ encontrado no filtro atual"
        isDark={isDark}
      >
        <EmptyChartState
          isDark={isDark}
          message="Não há prestadores com regime PJ no recorte selecionado."
        />
      </ChartCardShell>
    );
  }

  return (
    <div className="space-y-5">
      {/* Resumo Financeiro PJ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Prestadores PJ', value: String(contractors.length), sub: 'No filtro atual', color: '#F59242' },
          { label: 'Horas Apontadas', value: `${totalHours}h`, sub: `${approvedHours}h já homologadas`, color: '#38bdf8' },
          { label: 'Custo Homologado', value: formatBRL(estimatedApprovedCost), sub: 'Baseado no valor/hora PJ', color: '#22c55e' },
          { label: 'Custo Total Projetado', value: formatBRL(estimatedTotalCost), sub: 'Inclui entregas pendentes', color: '#9F243C' },
        ].map((card, i) => (
          <div
            key={i}
            className={`p-4 rounded-2xl border ${
              isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-xs'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {card.label}
              </span>
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: card.color }} />
            </div>
            <div className={`text-2xl font-black font-mono mt-1.5 ${isDark ? 'text-white' : 'text-slate-900'}`}>
              {card.value}
            </div>
            <span className={`text-[11px] ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>
              {card.sub}
            </span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Consumo de Cota por Prestador */}
        <ChartCardShell
          title="Consumo da Cota Mensal por Prestador PJ"
          subtitle="Acompanhamento de horas realizadas vs cota contratada"
          badge="Cotas PJ"
          isDark={isDark}
        >
          <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
            {contractors.map((c) => {
              const barPct = Math.min(100, c.quotaPct);
              const barColor =
                c.quotaPct >= 100
                  ? '#e11d48'
                  : c.quotaPct >= 85
                    ? '#F59242'
                    : '#22c55e';
              return (
                <div
                  key={c.employee.id}
                  className={`p-3 rounded-xl border space-y-2 ${
                    isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Briefcase className="w-3.5 h-3.5 text-[#F59242] shrink-0" />
                      <span className="font-bold truncate">{c.employee.name}</span>
                    </div>
                    <div className="font-mono font-bold shrink-0">
                      {c.totalHours}h / {c.monthlyQuota}h{' '}
                      <span className="text-[11px]" style={{ color: barColor }}>
                        ({c.quotaPct}%)
                      </span>
                    </div>
                  </div>
                  <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? 'bg-white/10' : 'bg-slate-200'}`}>
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${barPct}%`, backgroundColor: barColor }}
                    />
                  </div>
                  <div className={`flex items-center justify-between text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    <span>
                      Homologadas: <strong className="font-mono">{c.hoursApproved}h</strong> • Pendentes: <strong className="font-mono">{c.hoursPending}h</strong>
                    </span>
                    <span className="font-mono font-semibold">
                      {c.hourlyRate > 0 ? formatBRL(c.estimatedTotalCost) : 'Sem valor/h'}
                    </span>
                  </div>
                </div>
              );
            })}
            <button
              type="button"
              onClick={onNavigatePj}
              className="w-full py-2 rounded-xl text-xs font-bold text-white cursor-pointer transition-opacity hover:opacity-90"
              style={{
                background: 'linear-gradient(90deg, #640C1E 0%, #9F243C 55%, #F59242 100%)',
              }}
            >
              Abrir Homologação de Entregas PJ
            </button>
          </div>
        </ChartCardShell>

        {/* Horas por Projeto */}
        <ChartCardShell
          title="Horas Apontadas por Projeto / Entrega"
          subtitle="Distribuição das horas do timesheet PJ no período"
          badge="Projetos"
          isDark={isDark}
        >
          {byProject.length === 0 ? (
            <EmptyChartState isDark={isDark} message="Sem apontamentos PJ lançados neste período." />
          ) : (
            <div className="w-full h-[280px] min-w-0">
              <ResponsiveContainer width="100%" height={280}>
                <BarChart
                  data={byProject.slice(0, 8)}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                  <XAxis type="number" tick={{ fill: tickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={110}
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<ChartTooltipCard isDark={isDark} suffix="h" />} />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                  <Bar dataKey="approvedHours" name="Homologadas (h)" fill="#22c55e" radius={[0, 4, 4, 0]} />
                  <Bar dataKey="hours" name="Total Apontado (h)" fill="#F59242" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCardShell>
      </div>
    </div>
  );
};
