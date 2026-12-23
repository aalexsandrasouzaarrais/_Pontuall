import React, { useMemo } from 'react';
import {
  Calendar,
  Download,
  Filter,
  RotateCcw,
  Users,
  Building2,
  Briefcase,
  Layers,
  X,
} from 'lucide-react';
import { ContractType, Employee } from '@/types';
import {
  DashboardFilters,
  OccurrenceFocus,
  PeriodPreset,
  resolveDateRangeFromPreset,
} from '@/shared/utils/attendanceAnalytics';
import {
  TeamGroupFilterOption,
  TeamSubGroup,
  matchesTeamGroupFilter,
} from '@/shared/utils/teamGroupUtils';
import { TeamGroupFilterSelect } from '@/shared/components/TeamGroupFilterSelect';

interface DashboardFilterBarProps {
  filters: DashboardFilters;
  onChange: (next: DashboardFilters) => void;
  onReset: () => void;
  onExportCsv: () => void;
  departments: string[];
  employees: Employee[];
  groupOptions?: TeamGroupFilterOption[];
  subTeams?: TeamSubGroup[];
  isDark: boolean;
  totalMatchingRows: number;
}

const PERIOD_PRESETS: Array<{ id: PeriodPreset; label: string }> = [
  { id: '7d', label: '7 dias' },
  { id: '30d', label: '30 dias' },
  { id: 'current_month', label: 'Mês Atual' },
  { id: 'prev_month', label: 'Mês Anterior' },
  { id: '90d', label: '90 dias' },
  { id: 'custom', label: 'Personalizado' },
];

const FOCUS_OPTIONS: Array<{
  id: OccurrenceFocus;
  label: string;
  activeClass: string;
}> = [
  {
    id: 'all',
    label: 'Todas as Ocorrências',
    activeClass: 'bg-[#9F243C] text-white border-[#9F243C] shadow-sm',
  },
  {
    id: 'absent',
    label: 'Faltas Injustificadas',
    activeClass: 'bg-rose-500/20 text-rose-500 border-rose-500/40',
  },
  {
    id: 'justified',
    label: 'Atestados / Abonos',
    activeClass: 'bg-sky-500/20 text-sky-500 border-sky-500/40',
  },
  {
    id: 'late',
    label: 'Atrasos',
    activeClass: 'bg-amber-500/20 text-amber-500 border-amber-500/40',
  },
  {
    id: 'overtime',
    label: 'Horas Extras',
    activeClass: 'bg-emerald-500/20 text-emerald-500 border-emerald-500/40',
  },
  {
    id: 'gps_outside',
    label: 'Fora do GPS',
    activeClass: 'bg-orange-500/20 text-orange-500 border-orange-500/40',
  },
];

export const DashboardFilterBar: React.FC<DashboardFilterBarProps> = ({
  filters,
  onChange,
  onReset,
  onExportCsv,
  departments,
  employees,
  groupOptions = [],
  subTeams = [],
  isDark,
  totalMatchingRows,
}) => {
  const selectableEmployees = useMemo(() => {
    return employees
      .filter((e) => {
        if (!matchesTeamGroupFilter(e, filters.groupFilter, employees, subTeams)) {
          return false;
        }
        if (filters.department !== 'all' && (e.department || 'Geral') !== filters.department) {
          return false;
        }
        if (filters.contractType !== 'all' && (e.contractType || 'CLT') !== filters.contractType) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR'));
  }, [employees, filters.department, filters.contractType, filters.groupFilter, subTeams]);

  const handlePresetClick = (preset: PeriodPreset) => {
    const resolved = resolveDateRangeFromPreset(
      preset,
      filters.startDate,
      filters.endDate
    );
    onChange({
      ...filters,
      periodPreset: preset,
      startDate: resolved.startDate,
      endDate: resolved.endDate,
    });
  };

  const handleDeptChange = (dept: string) => {
    let nextEmpId = filters.employeeId;
    if (nextEmpId !== 'all' && dept !== 'all') {
      const target = employees.find((e) => e.id === nextEmpId);
      if (!target || (target.department || 'Geral') !== dept) {
        nextEmpId = 'all';
      }
    }
    onChange({
      ...filters,
      department: dept,
      employeeId: nextEmpId,
    });
  };

  const handleContractChange = (regime: 'all' | ContractType) => {
    let nextEmpId = filters.employeeId;
    if (nextEmpId !== 'all' && regime !== 'all') {
      const target = employees.find((e) => e.id === nextEmpId);
      if (!target || (target.contractType || 'CLT') !== regime) {
        nextEmpId = 'all';
      }
    }
    onChange({
      ...filters,
      contractType: regime,
      employeeId: nextEmpId,
    });
  };

  const handleGroupChange = (nextGroup: string) => {
    let nextEmpId = filters.employeeId;
    if (nextEmpId !== 'all' && nextGroup !== 'all') {
      const target = employees.find((e) => e.id === nextEmpId);
      if (!matchesTeamGroupFilter(target, nextGroup, employees, subTeams)) {
        nextEmpId = 'all';
      }
    }
    onChange({
      ...filters,
      groupFilter: nextGroup,
      employeeId: nextEmpId,
    });
  };

  const hasSecondaryFilters =
    Boolean(filters.groupFilter && filters.groupFilter !== 'all') ||
    filters.department !== 'all' ||
    filters.employeeId !== 'all' ||
    filters.contractType !== 'all' ||
    filters.occurrenceFocus !== 'all' ||
    filters.periodPreset !== '30d';

  const selectedGroupLabel =
    filters.groupFilter && filters.groupFilter !== 'all'
      ? groupOptions.find((o) => o.value === filters.groupFilter)?.shortLabel || 'Equipe'
      : '';

  const selectedEmployeeName =
    filters.employeeId !== 'all'
      ? employees.find((e) => e.id === filters.employeeId)?.name || 'Colaborador'
      : '';

  const selectClass = `px-3 py-2 rounded-xl text-xs font-semibold border outline-none transition-colors cursor-pointer ${
    isDark
      ? 'bg-[#0e0f12] border-[#282a33] text-slate-200 focus:border-[#F59242]'
      : 'bg-slate-50 border-slate-200 text-slate-800 focus:border-[#9F243C]'
  }`;

  return (
    <div
      className={`p-4 sm:p-5 rounded-2xl border space-y-4 transition-colors ${
        isDark
          ? 'bg-[#15161b] border-[#282a33] shadow-[0_8px_24px_rgba(0,0,0,0.35)]'
          : 'bg-white border-slate-200 shadow-sm'
      }`}
    >
      {/* Linha 1: Presets de Período + Datas + Exportação */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider mr-1 ${
              isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            <Calendar className={`w-3.5 h-3.5 ${isDark ? 'text-[#c92a49]' : 'text-[#9F243C]'}`} />
            <span>Período:</span>
          </span>
          {PERIOD_PRESETS.map((preset) => {
            const active = filters.periodPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handlePresetClick(preset.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                  active
                    ? 'bg-[#9F243C] text-white border-[#9F243C] shadow-sm'
                    : isDark
                      ? 'bg-[#0e0f12] border-[#282a33] text-slate-400 hover:text-white hover:border-white/20'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Inputs De / Até + Exportar CSV */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="dash-start-date"
              className={`text-[11px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}
            >
              De
            </label>
            <input
              id="dash-start-date"
              type="date"
              value={filters.startDate}
              onChange={(e) =>
                onChange({
                  ...filters,
                  periodPreset: 'custom',
                  startDate: e.target.value,
                })
              }
              style={{ colorScheme: isDark ? 'dark' : 'light' }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-mono border outline-none ${
                isDark
                  ? 'bg-[#0e0f12] border-[#282a33] text-slate-200 focus:border-[#F59242]'
                  : 'bg-slate-50 border-slate-200 text-slate-800 focus:border-[#9F243C]'
              }`}
            />
          </div>

          <div className="flex items-center gap-1.5">
            <label
              htmlFor="dash-end-date"
              className={`text-[11px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}
            >
              Até
            </label>
            <input
              id="dash-end-date"
              type="date"
              value={filters.endDate}
              onChange={(e) =>
                onChange({
                  ...filters,
                  periodPreset: 'custom',
                  endDate: e.target.value,
                })
              }
              style={{ colorScheme: isDark ? 'dark' : 'light' }}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-mono border outline-none ${
                isDark
                  ? 'bg-[#0e0f12] border-[#282a33] text-slate-200 focus:border-[#F59242]'
                  : 'bg-slate-50 border-slate-200 text-slate-800 focus:border-[#9F243C]'
              }`}
            />
          </div>

          <button
            type="button"
            onClick={onExportCsv}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-all cursor-pointer ${
              isDark
                ? 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
            }`}
            title="Exportar registros filtrados em CSV"
          >
            <Download className={`w-3.5 h-3.5 ${isDark ? 'text-[#c92a49]' : 'text-[#9F243C]'}`} />
            <span>Exportar CSV ({totalMatchingRows})</span>
          </button>
        </div>
      </div>

      {/* Linha 2: Dropdowns de Grupo/Equipe, Setor, Colaborador, Regime */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${groupOptions.length > 0 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-2.5`}>
        {groupOptions.length > 0 && (
          <div className="flex items-center gap-2">
            <Layers className={`w-4 h-4 shrink-0 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
            <TeamGroupFilterSelect
              value={filters.groupFilter || 'all'}
              onChange={handleGroupChange}
              options={groupOptions}
              isDark={isDark}
              ariaLabel="Filtrar por grupo ou equipe"
              className={`w-full ${selectClass}`}
            />
          </div>
        )}

        <div className="flex items-center gap-2">
          <Building2 className={`w-4 h-4 shrink-0 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
          <select
            aria-label="Filtrar por departamento"
            value={filters.department}
            onChange={(e) => handleDeptChange(e.target.value)}
            className={`w-full ${selectClass}`}
          >
            <option value="all">Todos os Departamentos / Setores</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <Users className={`w-4 h-4 shrink-0 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
          <select
            aria-label="Filtrar por colaborador"
            value={filters.employeeId}
            onChange={(e) => onChange({ ...filters, employeeId: e.target.value })}
            className={`w-full ${selectClass}`}
          >
            <option value="all">
              Todos os Colaboradores ({selectableEmployees.length})
            </option>
            {selectableEmployees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name} {emp.department ? `(${emp.department})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-1">
          <Briefcase className={`w-4 h-4 shrink-0 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
          <select
            aria-label="Filtrar por regime contratual"
            value={filters.contractType}
            onChange={(e) => handleContractChange(e.target.value as 'all' | ContractType)}
            className={`w-full ${selectClass}`}
          >
            <option value="all">Todos os Regimes (CLT, Temporário)</option>
            <option value="CLT">CLT</option>
            <option value="TEMPORARIO">Contrato Temporário</option>
          </select>
        </div>
      </div>

      {/* Linha 3: Pills de Foco de Ocorrência + Chips Ativos + Limpar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-dashed border-slate-200 dark:border-white/10">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider mr-1 ${
              isDark ? 'text-slate-400' : 'text-slate-500'
            }`}
          >
            <Filter className={`w-3 h-3 ${isDark ? 'text-[#c92a49]' : 'text-[#9F243C]'}`} />
            <span>Foco:</span>
          </span>
          {FOCUS_OPTIONS.map((opt) => {
            const isActive = filters.occurrenceFocus === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  onChange({
                    ...filters,
                    occurrenceFocus:
                      isActive && opt.id !== 'all' ? 'all' : opt.id,
                  })
                }
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                  isActive
                    ? opt.activeClass
                    : isDark
                      ? 'bg-[#0e0f12] border-[#282a33] text-slate-400 hover:text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {hasSecondaryFilters && (
          <div className="flex flex-wrap items-center gap-1.5">
            {filters.groupFilter && filters.groupFilter !== 'all' && (
              <button
                type="button"
                onClick={() => handleGroupChange('all')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                  isDark
                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                    : 'bg-sky-50 text-sky-700 border-sky-200'
                }`}
              >
                <span>Equipe: {selectedGroupLabel}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {filters.department !== 'all' && (
              <button
                type="button"
                onClick={() => handleDeptChange('all')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                  isDark
                    ? 'bg-[#F59242]/15 text-[#F59242] border-[#F59242]/30'
                    : 'bg-orange-50 text-orange-700 border-orange-200'
                }`}
              >
                <span>Setor: {filters.department}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {filters.employeeId !== 'all' && (
              <button
                type="button"
                onClick={() => onChange({ ...filters, employeeId: 'all' })}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                  isDark
                    ? 'bg-[#9F243C]/25 text-[#F9DE97] border-[#9F243C]/50'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                <span>{selectedEmployeeName}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={onReset}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                isDark
                  ? 'text-slate-300 hover:text-white bg-white/5 hover:bg-white/10'
                  : 'text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200'
              }`}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Limpar Filtros</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
