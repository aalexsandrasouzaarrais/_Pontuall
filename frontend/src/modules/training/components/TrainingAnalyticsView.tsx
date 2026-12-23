import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Clock,
  Download,
  FileText,
  Filter,
  Mail,
  Printer,
  Send,
  ShieldAlert,
  TrendingUp,
  UserCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Employee } from '@/types';
import { sanitizeCsvCell } from '@/shared/utils/security';
import { TeamGroupFilterSelect } from '@/shared/components/TeamGroupFilterSelect';
import {
  ManagerGroupMetaMap,
  TeamSubGroup,
  buildTeamGroupFilterOptions,
  resolveGroupSelectLabel,
} from '@/shared/utils/teamGroupUtils';
import { showPolishedToast } from '@/components/ui/halo-toast';
import type {
  Training,
  TrainingDispatch,
  TrainingEnrollment,
  TrainingModality,
  TrainingPenalty,
} from '../types/training';
import type {
  ManagerEmployeeLink,
  TrainingAnalyticsFilters,
  TrainingAnalyticsReport,
} from '../types/trainingDispatchAnalytics';
import {
  buildTrainingAnalyticsCsv,
  computeTrainingAnalytics,
} from '../domain/analyticsMetrics';
import { sendExecutiveAnalyticsSummaryEmail } from '../services/trainingDispatchService';

interface TrainingAnalyticsViewProps {
  trainings: Training[];
  enrollments: TrainingEnrollment[];
  penalties: TrainingPenalty[];
  employees: Employee[];
  dispatches?: TrainingDispatch[];
  managerLinks?: ManagerEmployeeLink[];
  groupMetaByManagerId?: ManagerGroupMetaMap;
  subTeams?: TeamSubGroup[];
  isDark: boolean;
  onSelectTrainingForDispatch?: (trainingId: string) => void;
}

function escapeHtmlText(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDatePtBr(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('pt-BR');
}

function createInitialFilters(): TrainingAnalyticsFilters {
  return {
    startDate: '',
    endDate: '',
    department: 'all',
    program: 'all',
    modality: 'all',
    leaderId: 'all',
  };
}

function applyPeriodPreset(days: number | 'all'): { startDate: string; endDate: string } {
  if (days === 'all') {
    return { startDate: '', endDate: '' };
  }
  const end = new Date();
  end.setDate(end.getDate() + 30); // Inclui turmas futuras próximas já agendadas
  const start = new Date();
  start.setDate(start.getDate() - days);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

interface CustomChartTooltipProps {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string; color?: string }>;
  label?: string;
  isDark: boolean;
  unit?: string;
}

const AnalyticsTooltip: React.FC<CustomChartTooltipProps> = ({
  active,
  payload,
  label,
  isDark,
  unit = '',
}) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      className={`px-3 py-2 rounded-xl border shadow-xl text-xs space-y-1 ${
        isDark
          ? 'bg-[#111216]/95 border-[#282a33] text-white'
          : 'bg-white/95 border-slate-200 text-slate-900'
      }`}
    >
      {label && <div className="font-bold border-b border-slate-500/20 pb-1">{label}</div>}
      {payload.map((item, idx) => (
        <div key={idx} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: item.color || '#F59242' }}
            />
            <span className="opacity-80">{item.name}</span>
          </span>
          <span className="font-mono font-bold">
            {item.value}
            {unit}
          </span>
        </div>
      ))}
    </div>
  );
};

export const TrainingAnalyticsView: React.FC<TrainingAnalyticsViewProps> = ({
  trainings,
  enrollments,
  penalties,
  employees,
  dispatches = [],
  managerLinks = [],
  groupMetaByManagerId = {},
  subTeams = [],
  isDark,
  onSelectTrainingForDispatch,
}) => {
  const [filters, setFilters] = useState<TrainingAnalyticsFilters>(() => createInitialFilters());
  const [periodPreset, setPeriodPreset] = useState<'all' | '30d' | '90d' | '180d' | 'custom'>('all');
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [directorEmailsInput, setDirectorEmailsInput] = useState('');
  const [isSendingEmail, setIsSendingEmail] = useState(false);

  const departments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach((e) => {
      if (e.department) set.add(e.department);
    });
    enrollments.forEach((e) => {
      if (e.employeeDepartment) set.add(e.employeeDepartment);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [employees, enrollments]);

  const leadersList = useMemo(() => {
    const ids = new Set<string>();
    employees.forEach((e) => {
      if (
        e.roleType === 'gestor' ||
        e.roleType === 'rh' ||
        e.isRh ||
        e.isMasterManager ||
        (e.role || '').toLowerCase().includes('gestor') ||
        (e.role || '').toLowerCase().includes('coordenador')
      ) {
        ids.add(e.id);
      }
      (e.managerIds || []).forEach((mId) => ids.add(mId));
    });
    managerLinks.forEach((l) => ids.add(l.managerId));
    enrollments.forEach((e) => {
      if (e.leaderApproverId) ids.add(e.leaderApproverId);
    });

    return Array.from(ids)
      .map((id) => {
        const emp = employees.find((e) => e.id === id);
        return { id, name: emp?.name || id };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [employees, managerLinks, enrollments]);

  const groupFilterOptions = useMemo(
    () =>
      buildTeamGroupFilterOptions({
        employees,
        groupMetaMap: groupMetaByManagerId,
        subTeams,
        includeManagerGroups: true,
        includeUnassigned: true,
      }),
    [employees, groupMetaByManagerId, subTeams]
  );

  const report: TrainingAnalyticsReport = useMemo(
    () =>
      computeTrainingAnalytics({
        trainings,
        enrollments,
        penalties,
        employees,
        dispatches,
        managerLinks,
        subTeams,
        filters,
      }),
    [trainings, enrollments, penalties, employees, dispatches, managerLinks, subTeams, filters]
  );

  const attendancePieData = useMemo(
    () =>
      [
        {
          name: 'Presentes (≥ mín.)',
          value: report.attendanceAndNoShow.fullAttendanceCount,
          color: '#10b981',
        },
        {
          name: 'No-Show',
          value: report.attendanceAndNoShow.noShowCount,
          color: '#f43f5e',
        },
        {
          name: 'Cancel. Antecipado',
          value: report.attendanceAndNoShow.earlyCancellationsCount,
          color: '#38bdf8',
        },
      ].filter((item) => item.value > 0),
    [report.attendanceAndNoShow]
  );

  const handlePresetChange = (preset: 'all' | '30d' | '90d' | '180d') => {
    setPeriodPreset(preset);
    const range = applyPeriodPreset(preset === 'all' ? 'all' : preset === '30d' ? 30 : preset === '90d' ? 90 : 180);
    setFilters((prev) => ({
      ...prev,
      startDate: range.startDate,
      endDate: range.endDate,
    }));
  };

  const handleExportCsv = () => {
    const csv = buildTrainingAnalyticsCsv(report, sanitizeCsvCell);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const today = new Date().toISOString().slice(0, 10);
    link.download = `people-analytics-treinamentos-diretoria-${today}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
    showPolishedToast({
      title: 'CSV exportado com segurança',
      description: 'Planilha consolidada de People Analytics pronta para a Diretoria.',
      rimVariant: 'success',
    });
  };

  const handlePrintExecutivePdf = () => {
    const periodLabel =
      filters.startDate || filters.endDate
        ? `${filters.startDate || 'Início'} a ${filters.endDate || 'Hoje'}`
        : 'Todo o período';

    const classRowsHtml = report.classRows
      .map(
        (c) => `
        <tr>
          <td>${escapeHtmlText(c.title)}</td>
          <td>${escapeHtmlText(c.modality === 'meet_ao_vivo' ? 'Google Meet' : 'Presencial')}</td>
          <td style="text-align:right">${escapeHtmlText(`${c.occupiedSeats}/${c.maxSeats} (${c.occupancyPercent}%)`)}</td>
          <td style="text-align:right">${escapeHtmlText(`${c.avgWatchedPercent}%`)}</td>
          <td style="text-align:right">${escapeHtmlText(c.noShowCount)}</td>
          <td style="text-align:right">${escapeHtmlText(c.hoursToFill !== null ? `${c.hoursToFill}h` : '—')}</td>
        </tr>`
      )
      .join('');

    const deptRowsHtml = report.departmentRows
      .map(
        (d) => `
        <tr>
          <td>${escapeHtmlText(d.department)}</td>
          <td style="text-align:right">${escapeHtmlText(`${d.mandatoryCompliancePercent}%`)}</td>
          <td style="text-align:right">${escapeHtmlText(d.presentCount)}</td>
          <td style="text-align:right">${escapeHtmlText(d.noShowCount)}</td>
          <td style="text-align:right">${escapeHtmlText(`${d.avgWatchedPercent}%`)}</td>
          <td style="text-align:right">${escapeHtmlText(`${d.totalHours}h`)}</td>
          <td style="text-align:right">${escapeHtmlText(d.suspendedCount)}</td>
        </tr>`
      )
      .join('');

    const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Relatório Executivo — Treinamentos Ao Vivo (Pontuall)</title>
  <style>
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 28px; }
    h1 { color: #670D20; margin: 0 0 4px; font-size: 22px; }
    .meta { color: #475569; font-size: 12px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 20px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; background: #f8fafc; }
    .kpi-label { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: bold; }
    .kpi-val { font-size: 20px; font-weight: 800; margin: 4px 0; }
    .kpi-sub { font-size: 11px; color: #475569; }
    h2 { font-size: 15px; margin: 20px 0 8px; color: #0f172a; border-bottom: 2px solid #670D20; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 7px 8px; text-align: left; }
    th { background: #f1f5f9; font-weight: bold; }
    @media print { body { margin: 12mm; } }
  </style>
</head>
<body>
  <h1>Relatório Executivo — People Analytics de Treinamentos Ao Vivo</h1>
  <div class="meta">Pontuall • Treinamentos • Período: ${escapeHtmlText(periodLabel)} • Filial: ${escapeHtmlText(filters.department === 'all' ? 'Todas' : filters.department)} • Gerado em ${escapeHtmlText(new Date().toLocaleString('pt-BR'))}</div>
  <div class="grid">
    <div class="kpi">
      <div class="kpi-label">Ocupação das Turmas</div>
      <div class="kpi-val">${escapeHtmlText(`${report.occupancy.occupancyRatePercent}%`)}</div>
      <div class="kpi-sub">${escapeHtmlText(`${report.occupancy.totalSeatsFilled}/${report.occupancy.totalSeatsOffered} vagas • ${report.occupancy.soldOutTrainingsCount} turmas lotadas`)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Compliance Obrigatórios</div>
      <div class="kpi-val">${escapeHtmlText(`${report.mandatoryCompliance.attendanceCompliancePercent}%`)}</div>
      <div class="kpi-sub">${escapeHtmlText(`${report.mandatoryCompliance.enrolledCount}/${report.mandatoryCompliance.targetCount} inscritos • ${report.mandatoryCompliance.acknowledgedCount} cientes`)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Presença Google Meet vs No-Show</div>
      <div class="kpi-val">${escapeHtmlText(`${report.attendanceAndNoShow.avgMeetAttendancePercent}%`)}</div>
      <div class="kpi-sub">${escapeHtmlText(`${report.attendanceAndNoShow.noShowCount} No-Shows (${report.attendanceAndNoShow.noShowRatePercent}%) • ${report.attendanceAndNoShow.suspendedEmployees.length} suspensos`)}</div>
    </div>
  </div>
  <h2>Indicadores por Filial / Departamento</h2>
  <table>
    <thead><tr><th>Filial / Depto</th><th style="text-align:right">Compliance Obrig.</th><th style="text-align:right">Presentes</th><th style="text-align:right">No-Show</th><th style="text-align:right">Média Meet</th><th style="text-align:right">Horas</th><th style="text-align:right">Suspensos</th></tr></thead>
    <tbody>${deptRowsHtml || '<tr><td colspan="7">Sem dados no filtro atual.</td></tr>'}</tbody>
  </table>
  <h2>Turmas Ao Vivo &amp; Presenciais</h2>
  <table>
    <thead><tr><th>Turma</th><th>Modalidade</th><th style="text-align:right">Ocupação</th><th style="text-align:right">Média Meet</th><th style="text-align:right">No-Show</th><th style="text-align:right">Fechamento</th></tr></thead>
    <tbody>${classRowsHtml || '<tr><td colspan="6">Sem turmas no filtro atual.</td></tr>'}</tbody>
  </table>
</body>
</html>`;

    const printWin = window.open('', '_blank', 'width=1024,height=768');
    if (!printWin) {
      showPolishedToast({
        title: 'Pop-up bloqueado',
        description: 'Permita pop-ups para abrir a versão imprimível (PDF) do relatório.',
        rimVariant: 'destructive',
      });
      return;
    }
    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
      printWin.print();
    }, 250);
  };

  const handleSendDirectorEmail = async () => {
    const emails = directorEmailsInput
      .split(/[,;\s]+/)
      .map((e) => e.trim())
      .filter(Boolean);

    if (emails.length === 0) {
      showPolishedToast({
        title: 'Informe os destinatários',
        description: 'Digite ao menos um e-mail válido da Diretoria.',
        rimVariant: 'destructive',
      });
      return;
    }

    setIsSendingEmail(true);
    try {
      const res = await sendExecutiveAnalyticsSummaryEmail({
        recipients: emails,
        periodLabel:
          filters.startDate || filters.endDate
            ? `${filters.startDate || 'Início'} a ${filters.endDate || 'Atual'}`
            : 'Todo o período',
        departmentLabel: filters.department === 'all' ? 'Todas as Filiais' : filters.department,
        programLabel: 'Treinamentos',
        kpis: {
          totalTrainings: report.occupancy.totalTrainings,
          occupancyRatePercent: report.occupancy.occupancyRatePercent,
          totalSeatsFilled: report.occupancy.totalSeatsFilled,
          totalSeatsOffered: report.occupancy.totalSeatsOffered,
          mandatoryCompliancePercent: report.mandatoryCompliance.attendanceCompliancePercent,
          avgMeetAttendancePercent: report.attendanceAndNoShow.avgMeetAttendancePercent,
          noShowCount: report.attendanceAndNoShow.noShowCount,
          noShowRatePercent: report.attendanceAndNoShow.noShowRatePercent,
          avgResponseSlaHours: report.approvalFunnel.avgResponseSlaHours,
          totalDevelopmentHours: report.developmentHours.totalHours,
          suspendedEmployeesCount: report.attendanceAndNoShow.suspendedEmployees.length,
        },
        topDepartments: report.departmentRows.map((d) => ({
          department: d.department,
          attendanceRatePercent:
            d.presentCount + d.noShowCount > 0
              ? Math.round((d.presentCount / (d.presentCount + d.noShowCount)) * 1000) / 10
              : 0,
          mandatoryCompliancePercent: d.mandatoryCompliancePercent,
          totalHours: d.totalHours,
          noShowCount: d.noShowCount,
        })),
      });

      if (!res.ok) {
        showPolishedToast({
          title: 'Falha no envio do resumo',
          description: res.error || 'Erro ao enviar e-mail para a Diretoria.',
          rimVariant: 'destructive',
        });
        return;
      }

      setIsEmailModalOpen(false);
      setDirectorEmailsInput('');
      showPolishedToast({
        title: res.simulated ? 'Resumo validado (SMTP simulado)' : 'Resumo enviado à Diretoria!',
        description: res.message || 'E-mail executivo disparado com sucesso.',
        rimVariant: 'success',
      });
    } finally {
      setIsSendingEmail(false);
    }
  };

  const cardClass = isDark
    ? 'bg-[#15161b] border-[#282a33] text-white'
    : 'bg-white border-slate-200 text-slate-800 shadow-2xs';
  const inputClass = isDark
    ? 'bg-[#0f1117] border-[#282a33] text-white'
    : 'bg-slate-50 border-slate-200 text-slate-800';
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : '#e2e8f0';
  const tickColor = isDark ? '#94a3b8' : '#64748b';

  return (
    <div className="space-y-5">
      {/* Header + Acoes Diretoria */}
      <div className={`rounded-2xl border p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${cardClass}`}>
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-[#96183C]/15 text-[#F59242] border border-[#96183C]/30">
              People Analytics • Diretoria
            </span>
          </div>
          <h2 className="text-xl font-black tracking-tight mt-1.5">
            Indicadores de Treinamentos Ao Vivo (Google Meet &amp; Presencial)
          </h2>
          <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Ocupação de turmas sem lista de espera, compliance de obrigatórios (Gerentes de Filiais), presença real no Meet e impacto de No-Show.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
              isDark
                ? 'bg-[#0f1117] border-[#282a33] hover:border-[#F59242]/60 text-white'
                : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-800'
            }`}
          >
            <Download className="w-4 h-4 text-[#F59242]" />
            <span>Exportar CSV (Diretoria)</span>
          </button>

          <button
            type="button"
            onClick={handlePrintExecutivePdf}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
              isDark
                ? 'bg-[#0f1117] border-[#282a33] hover:border-emerald-400/60 text-white'
                : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-800'
            }`}
          >
            <Printer className="w-4 h-4 text-emerald-500" />
            <span>Relatório Executivo (PDF / Imprimir)</span>
          </button>

          <button
            type="button"
            onClick={() => setIsEmailModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#96183C] to-[#F59242] text-white text-xs font-extrabold shadow-md hover:brightness-110 transition-all cursor-pointer"
          >
            <Mail className="w-4 h-4" />
            <span>Enviar à Diretoria</span>
          </button>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className={`rounded-2xl border p-4 space-y-3 ${cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider opacity-75">
            <Filter className="w-3.5 h-3.5 text-[#F59242]" />
            <span>Filtros Executivos</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Tudo' },
                { id: '30d', label: 'Últimos 30d' },
                { id: '90d', label: '90d' },
                { id: '180d', label: '180d' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handlePresetChange(p.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  periodPreset === p.id
                    ? 'bg-[#96183C] text-white'
                    : isDark
                    ? 'bg-[#0f1117] text-slate-400 hover:text-white'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div>
            <label className="text-[10px] font-bold uppercase opacity-65 block mb-1">Início</label>
            <input
              type="date"
              value={filters.startDate}
              onChange={(e) => {
                setPeriodPreset('custom');
                setFilters((prev) => ({ ...prev, startDate: e.target.value }));
              }}
              className={`w-full px-2.5 py-1.5 rounded-xl border text-xs ${inputClass}`}
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase opacity-65 block mb-1">Fim</label>
            <input
              type="date"
              value={filters.endDate}
              onChange={(e) => {
                setPeriodPreset('custom');
                setFilters((prev) => ({ ...prev, endDate: e.target.value }));
              }}
              className={`w-full px-2.5 py-1.5 rounded-xl border text-xs ${inputClass}`}
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase opacity-65 block mb-1">
              Filial / Departamento
            </label>
            <select
              value={filters.department}
              onChange={(e) => setFilters((prev) => ({ ...prev, department: e.target.value }))}
              className={`w-full px-2.5 py-1.5 rounded-xl border text-xs ${inputClass}`}
            >
              <option value="all">Todas as Filiais</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase opacity-65 block mb-1">Modalidade</label>
            <select
              value={filters.modality}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  modality: e.target.value as 'all' | TrainingModality,
                }))
              }
              className={`w-full px-2.5 py-1.5 rounded-xl border text-xs ${inputClass}`}
            >
              <option value="all">Todas</option>
              <option value="meet_ao_vivo">Google Meet (Ao Vivo)</option>
              <option value="presencial">Presencial</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase opacity-65 block mb-1">
              {groupFilterOptions.length > 0 ? 'Grupo / Equipe' : 'Líder'}
            </label>
            {groupFilterOptions.length > 0 ? (
              <TeamGroupFilterSelect
                value={filters.leaderId}
                onChange={(nextVal) => setFilters((prev) => ({ ...prev, leaderId: nextVal }))}
                options={groupFilterOptions}
                isDark={isDark}
                allLabel="Todos os Grupos / Equipes"
                ariaLabel="Filtrar treinamentos por grupo ou equipe"
                className={`w-full max-w-full truncate px-2.5 py-1.5 rounded-xl border text-xs outline-none cursor-pointer ${inputClass}`}
              />
            ) : (
              <select
                value={filters.leaderId}
                onChange={(e) => setFilters((prev) => ({ ...prev, leaderId: e.target.value }))}
                className={`w-full px-2.5 py-1.5 rounded-xl border text-xs ${inputClass}`}
              >
                <option value="all">Todos os Líderes</option>
                {leadersList.map((l) => (
                  <option key={l.id} value={l.id}>
                    {resolveGroupSelectLabel(l, groupMetaByManagerId)}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {/* 6 Cards KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <div className={`rounded-2xl border p-4 space-y-1.5 ${cardClass}`}>
          <div className="flex items-center justify-between text-xs font-bold uppercase opacity-70">
            <span>Ocupação &amp; Demanda</span>
            <Users className="w-4 h-4 text-[#F59242]" />
          </div>
          <div className="text-3xl font-black font-mono">
            {report.occupancy.occupancyRatePercent}%
          </div>
          <p className="text-xs opacity-75">
            {report.occupancy.totalSeatsFilled} de {report.occupancy.totalSeatsOffered} vagas •{' '}
            {report.occupancy.soldOutTrainingsCount}/{report.occupancy.totalTrainings} turmas lotadas
            {report.occupancy.avgHoursToFill !== null
              ? ` • Média p/ lotar: ${report.occupancy.avgHoursToFill}h`
              : ''}
          </p>
        </div>

        <div className={`rounded-2xl border p-4 space-y-1.5 ${cardClass}`}>
          <div className="flex items-center justify-between text-xs font-bold uppercase opacity-70">
            <span>Compliance de Obrigatórios</span>
            <Award className="w-4 h-4 text-[#96183C]" />
          </div>
          <div className="text-3xl font-black font-mono text-[#F59242]">
            {report.mandatoryCompliance.enrollmentCompliancePercent}%
          </div>
          <p className="text-xs opacity-75">
            {report.mandatoryCompliance.enrolledCount}/{report.mandatoryCompliance.targetCount} elegíveis inscritos •{' '}
            {report.mandatoryCompliance.acknowledgedCount} cientes •{' '}
            {report.mandatoryCompliance.presentCount} presentes
          </p>
        </div>

        <div className={`rounded-2xl border p-4 space-y-1.5 ${cardClass}`}>
          <div className="flex items-center justify-between text-xs font-bold uppercase opacity-70">
            <span>Presença Real Google Meet</span>
            <Video className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-3xl font-black font-mono text-emerald-500">
            {report.attendanceAndNoShow.avgMeetAttendancePercent}%
          </div>
          <p className="text-xs opacity-75">
            Média assistida no Meet • {report.attendanceAndNoShow.fullAttendanceRatePercent}% cumpriram ≥80% ({report.attendanceAndNoShow.fullAttendanceCount} presentes)
          </p>
        </div>

        <div className={`rounded-2xl border p-4 space-y-1.5 ${cardClass}`}>
          <div className="flex items-center justify-between text-xs font-bold uppercase opacity-70">
            <span>No-Show &amp; Suspensos</span>
            <ShieldAlert className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-3xl font-black font-mono text-rose-500">
            {report.attendanceAndNoShow.noShowCount}{' '}
            <span className="text-base font-bold">
              ({report.attendanceAndNoShow.noShowRatePercent}%)
            </span>
          </div>
          <p className="text-xs opacity-75">
            {report.attendanceAndNoShow.earlyCancellationsCount} cancelamentos antecipados •{' '}
            {report.attendanceAndNoShow.suspendedEmployees.length} colaborador(es) suspenso(s)
          </p>
        </div>

        <div className={`rounded-2xl border p-4 space-y-1.5 ${cardClass}`}>
          <div className="flex items-center justify-between text-xs font-bold uppercase opacity-70">
            <span>Funil &amp; SLA dos Líderes</span>
            <Clock className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-3xl font-black font-mono">
            {report.approvalFunnel.avgResponseSlaHours !== null
              ? `${report.approvalFunnel.avgResponseSlaHours}h`
              : '—'}
          </div>
          <p className="text-xs opacity-75">
            SLA médio resposta • {report.approvalFunnel.approvedCount} aprovadas •{' '}
            {report.approvalFunnel.rejectedCount} reprovadas • {report.approvalFunnel.pendingCount} pendentes
          </p>
        </div>

        <div className={`rounded-2xl border p-4 space-y-1.5 ${cardClass}`}>
          <div className="flex items-center justify-between text-xs font-bold uppercase opacity-70">
            <span>Horas de Desenvolvimento</span>
            <TrendingUp className="w-4 h-4 text-[#E2F952]" />
          </div>
          <div className="text-3xl font-black font-mono">
            {report.developmentHours.totalHours}h
          </div>
          <p className="text-xs opacity-75">
            Meet: {report.developmentHours.meetHours}h • Presencial: {report.developmentHours.inPersonHours}h
          </p>
        </div>
      </div>

      {/* Graficos Principais */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Presenca vs No-Show por Filial */}
        <div className={`rounded-2xl border p-5 lg:col-span-2 ${cardClass}`}>
          <div className="mb-3">
            <h3 className="font-extrabold text-sm">Presença Real vs. No-Show por Filial</h3>
            <p className="text-[11px] opacity-70">
              Comparativo de comparecimento integral (≥80%), No-Shows e cancelamentos antecipados
            </p>
          </div>
          {report.attendanceAndNoShow.noShowByDepartment.length === 0 ? (
            <div className="h-[240px] flex items-center justify-center text-xs opacity-60">
              Sem avaliações registradas nos filtros atuais.
            </div>
          ) : (
            <div className="w-full h-[250px]">
              <ResponsiveContainer width="100%" height={250}>
                <BarChart
                  data={report.attendanceAndNoShow.noShowByDepartment}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="department" tick={{ fill: tickColor, fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: tickColor, fontSize: 11 }} />
                  <Tooltip content={<AnalyticsTooltip isDark={isDark} />} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="presentCount" name="Presentes" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="noShowCount" name="No-Show" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                  <Bar
                    dataKey="earlyCancellationCount"
                    name="Cancel. Antecipado"
                    fill="#38bdf8"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Donut Distribuicao Comparecimento */}
        <div className={`rounded-2xl border p-5 ${cardClass}`}>
          <div className="mb-3">
            <h3 className="font-extrabold text-sm">Taxa Real Meet vs. No-Show</h3>
            <p className="text-[11px] opacity-70">
              Participações avaliadas e liberações antecipadas
            </p>
          </div>
          {attendancePieData.length === 0 ? (
            <div className="h-[240px] flex items-center justify-center text-xs opacity-60">
              Sem dados avaliados.
            </div>
          ) : (
            <div className="w-full h-[250px]">
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie
                    data={attendancePieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={3}
                  >
                    {attendancePieData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<AnalyticsTooltip isDark={isDark} />} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Horas por Departamento + Funil/Motivos dos Lideres */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={`rounded-2xl border p-5 ${cardClass}`}>
          <div className="mb-3">
            <h3 className="font-extrabold text-sm">Horas de Desenvolvimento por Departamento</h3>
            <p className="text-[11px] opacity-70">
              Volume de horas efetivamente cursadas por departamento
            </p>
          </div>
          {report.developmentHours.byDepartment.length === 0 ? (
            <div className="h-[230px] flex items-center justify-center text-xs opacity-60">
              Nenhuma hora contabilizada no período.
            </div>
          ) : (
            <div className="w-full h-[230px]">
              <ResponsiveContainer width="100%" height={230}>
                <BarChart
                  data={report.developmentHours.byDepartment}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="department" tick={{ fill: tickColor, fontSize: 11 }} />
                  <YAxis tick={{ fill: tickColor, fontSize: 11 }} />
                  <Tooltip content={<AnalyticsTooltip isDark={isDark} unit="h" />} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="meetHours" name="Google Meet (Ao Vivo)" stackId="h" fill="#96183C" />
                  <Bar
                    dataKey="inPersonHours"
                    name="Presencial"
                    stackId="h"
                    fill="#F59242"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Ranking de Motivos de Reprovacao & SLA por Lider */}
        <div className={`rounded-2xl border p-5 space-y-4 ${cardClass}`}>
          <div>
            <h3 className="font-extrabold text-sm">Funil de Aprovação &amp; Motivos de Reprovação</h3>
            <p className="text-[11px] opacity-70">
              SLA médio de resposta por líder e principais justificativas de reprovação
            </p>
          </div>

          {report.approvalFunnel.byLeader.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-500/20 opacity-70">
                    <th className="py-1.5 text-left">Líder</th>
                    <th className="py-1.5 text-right">Aprov.</th>
                    <th className="py-1.5 text-right">Reprov.</th>
                    <th className="py-1.5 text-right">SLA Médio</th>
                    <th className="py-1.5 text-right">No-Show</th>
                  </tr>
                </thead>
                <tbody>
                  {report.approvalFunnel.byLeader.map((l) => (
                    <tr key={l.leaderId} className="border-b border-slate-500/10">
                      <td className="py-2 font-bold">{l.leaderName}</td>
                      <td className="py-2 text-right font-mono text-emerald-500">{l.approved}</td>
                      <td className="py-2 text-right font-mono text-rose-400">{l.rejected}</td>
                      <td className="py-2 text-right font-mono">
                        {l.avgSlaHours !== null ? `${l.avgSlaHours}h` : '—'}
                      </td>
                      <td className="py-2 text-right font-mono">{l.noShowCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase opacity-70">
              Ranking de Motivos de Reprovação
            </div>
            {report.approvalFunnel.rejectionReasonsRanking.length === 0 ? (
              <p className="text-xs opacity-60">Nenhuma reprovação registrada no filtro atual.</p>
            ) : (
              report.approvalFunnel.rejectionReasonsRanking.map((r) => (
                <div
                  key={r.reason}
                  className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs ${
                    isDark ? 'bg-[#0f1117] border-[#282a33]' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <span className="truncate pr-3">{r.reason}</span>
                  <span className="font-mono font-bold shrink-0">
                    {r.count} ({r.percent}%)
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Tabela Executiva por Turma */}
      <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#F59242]" />
              <span>Desempenho por Turma Ao Vivo</span>
            </h3>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-500/20 opacity-70">
                <th className="py-2 pr-3">Turma</th>
                <th className="py-2 pr-3">Modalidade</th>
                <th className="py-2 pr-3">Data</th>
                <th className="py-2 pr-3">Ocupação</th>
                <th className="py-2 pr-3">Média Meet</th>
                <th className="py-2 pr-3">No-Show</th>
                <th className="py-2 pr-3">Fechamento</th>
                {onSelectTrainingForDispatch && <th className="py-2 text-right">Divulgação</th>}
              </tr>
            </thead>
            <tbody>
              {report.classRows.map((row) => (
                <tr key={row.trainingId} className="border-b border-slate-500/10">
                  <td className="py-2.5 pr-3">
                    <div className="font-bold">{row.title}</div>
                    {row.isMandatory && (
                      <span className="text-[10px] font-bold text-[#F59242]">
                        Obrigatório ({row.mandatoryRoles.join(', ') || 'Geral'})
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="font-medium">
                      {row.modality === 'meet_ao_vivo' ? 'Google Meet' : 'Presencial'}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 font-mono">{formatDatePtBr(row.startAt)}</td>
                  <td className="py-2.5 pr-3 font-mono">
                    {row.occupiedSeats}/{row.maxSeats} ({row.occupancyPercent}%)
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-emerald-500">
                    {row.avgWatchedPercent}%
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-rose-400">{row.noShowCount}</td>
                  <td className="py-2.5 pr-3 font-mono">
                    {row.hoursToFill !== null ? `${row.hoursToFill}h` : '—'}
                  </td>
                  {onSelectTrainingForDispatch && (
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectTrainingForDispatch(row.trainingId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#96183C]/15 text-[#F59242] font-bold hover:bg-[#96183C]/25 cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                        <span>{row.remainingSeats === 0 ? 'Lotada' : 'Re-enviar'}</span>
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tabela por Filial + Lista de Suspensos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
          <h3 className="font-extrabold text-sm flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-500" />
            <span>Consolidado por Filial / Departamento</span>
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-500/20 opacity-70">
                  <th className="py-2 pr-3">Filial / Depto</th>
                  <th className="py-2 pr-3 text-right">Obrigatórios</th>
                  <th className="py-2 pr-3 text-right">Presentes</th>
                  <th className="py-2 pr-3 text-right">No-Show</th>
                  <th className="py-2 text-right">Horas</th>
                </tr>
              </thead>
              <tbody>
                {report.departmentRows.map((d) => (
                  <tr key={d.department} className="border-b border-slate-500/10">
                    <td className="py-2 pr-3 font-bold">{d.department}</td>
                    <td className="py-2 pr-3 text-right font-mono">
                      {d.mandatoryCompliancePercent}%
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-emerald-500">
                      {d.presentCount}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono text-rose-400">
                      {d.noShowCount}
                    </td>
                    <td className="py-2 text-right font-mono">{d.totalHours}h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className={`rounded-2xl border p-5 space-y-3 ${cardClass}`}>
          <h3 className="font-extrabold text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-500" />
            <span>
              Colaboradores Atualmente Suspensos por No-Show (
              {report.attendanceAndNoShow.suspendedEmployees.length})
            </span>
          </h3>
          {report.attendanceAndNoShow.suspendedEmployees.length === 0 ? (
            <p className="text-xs opacity-65 py-4">
              Nenhum colaborador com suspensão ativa por No-Show no filtro selecionado.
            </p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {report.attendanceAndNoShow.suspendedEmployees.map((s) => (
                <div
                  key={s.employeeId}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${
                    isDark
                      ? 'bg-rose-950/20 border-rose-500/30'
                      : 'bg-rose-50 border-rose-200'
                  }`}
                >
                  <div>
                    <div className="font-bold">
                      {s.employeeName}{' '}
                      <span className="opacity-70 font-normal">
                        ({s.role} • {s.department})
                      </span>
                    </div>
                    {s.reason && <div className="text-[11px] opacity-75 mt-0.5">{s.reason}</div>}
                  </div>
                  <div className="text-right shrink-0 font-mono">
                    <div className="font-black text-rose-500">
                      {s.remainingBlockedTrainings} turma(s) bloqueada(s)
                    </div>
                    <div className="text-[10px] opacity-75">
                      {s.accumulatedNoShows} No-Show acumulado(s)
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal Envio de Resumo por E-mail para a Diretoria */}
      {isEmailModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 ${
              isDark
                ? 'bg-[#15161b] border-[#282a33] text-white'
                : 'bg-white border-slate-200 text-slate-800 shadow-2xl'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#F59242]" />
                <span>Enviar Resumo Executivo à Diretoria</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsEmailModalOpen(false)}
                className="p-1 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs opacity-75">
              Informe os e-mails da Diretoria separados por vírgula. O e-mail inclui os KPIs atuais de ocupação, compliance, presença no Google Meet e No-Shows.
            </p>
            <textarea
              rows={3}
              value={directorEmailsInput}
              onChange={(e) => setDirectorEmailsInput(e.target.value)}
              placeholder="diretoria@empresa.com.br, rh.executivo@empresa.com.br"
              className={`w-full px-3 py-2 rounded-xl border text-xs outline-none ${inputClass}`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsEmailModalOpen(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-bold opacity-75 hover:opacity-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSendDirectorEmail}
                disabled={isSendingEmail}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#96183C] to-[#F59242] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {isSendingEmail ? 'Enviando...' : 'Disparar E-mail Executivo'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
