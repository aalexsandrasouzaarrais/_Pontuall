import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  History,
  Plus,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import {
  AbsenceJustification,
  Employee,
  OvertimeDestination,
  Shift,
  TimeBankMovement,
  TimeBankMovementType,
  TimeOffRequest,
} from '@/types';
import {
  buildEffectiveTimeBankLedger,
  classifyTimeBankMovementLabel,
  EmployeeTimeBankSummary,
  formatOvertimeDestinationLabel,
  formatSignedMinutes,
} from '../domain/overtimeTimeBankDomain';
import {
  formatDateBR,
  formatMinutesToHoursString,
  getTodayDateString,
} from '@/shared/utils/dateUtils';
import { SearchableEmployeeFilter } from '@/shared/components/SearchableEmployeeFilter';
import { TeamGroupFilterSelect } from '@/shared/components/TeamGroupFilterSelect';
import {
  ManagerGroupMetaMap,
  TeamSubGroup,
  buildTeamGroupFilterOptions,
  matchesTeamGroupFilter,
} from '@/shared/utils/teamGroupUtils';
import { showPolishedToast } from '@/components/ui/halo-toast';

interface ManagerTimeBankPanelProps {
  employees: Employee[];
  shifts: Shift[];
  requests?: TimeOffRequest[];
  justifications?: AbsenceJustification[];
  timeBankMovements?: TimeBankMovement[];
  activeEmployee?: Employee;
  groupMetaByManagerId?: ManagerGroupMetaMap;
  subTeams?: TeamSubGroup[];
  isDark: boolean;
  isRh?: boolean;
  onCreateManualMovement?: (payload: {
    employeeId: string;
    type: TimeBankMovementType;
    minutes: number;
    referenceDate: string;
    reason: string;
    destination?: OvertimeDestination;
  }) => void | Promise<void>;
  onNavigateToApprovals?: () => void;
}

export const ManagerTimeBankPanel: React.FC<ManagerTimeBankPanelProps> = ({
  employees,
  shifts,
  requests = [],
  justifications = [],
  timeBankMovements = [],
  activeEmployee,
  groupMetaByManagerId = {},
  subTeams = [],
  isDark,
  isRh = false,
  onCreateManualMovement,
  onNavigateToApprovals,
}) => {
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'positive' | 'negative' | 'expiring' | 'payroll'
  >('all');
  const [statementEmployeeId, setStatementEmployeeId] = useState<string | null>(null);

  // Modal de Lançamento Manual / Baixa p/ Folha
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [manualEmpId, setManualEmpId] = useState('');
  const [manualMode, setManualMode] = useState<
    'pagamento_folha' | 'ajuste_credito' | 'ajuste_debito'
  >('pagamento_folha');
  const [manualHours, setManualHours] = useState('1');
  const [manualMinutes, setManualMinutes] = useState('0');
  const [manualDate, setManualDate] = useState(() => getTodayDateString());
  const [manualReason, setManualReason] = useState('');
  const [isSubmittingManual, setIsSubmittingManual] = useState(false);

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

  const scopedEmployeesForLedger = useMemo(() => {
    if (!groupFilter || groupFilter === 'all') return employees;
    return employees.filter((emp) =>
      matchesTeamGroupFilter(emp, groupFilter, employees, subTeams)
    );
  }, [employees, groupFilter, subTeams]);

  const ledger = useMemo(
    () =>
      buildEffectiveTimeBankLedger({
        employees: scopedEmployeesForLedger,
        shifts,
        requests,
        justifications,
        persistedMovements: timeBankMovements,
      }),
    [scopedEmployeesForLedger, shifts, requests, justifications, timeBankMovements]
  );

  const departments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach((e) => set.add(e.department || 'Geral'));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [employees]);

  const filteredSummaries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ledger.summaries.filter((row) => {
      if (deptFilter !== 'all' && row.department !== deptFilter) return false;
      if (statusFilter === 'positive' && row.balanceMinutes <= 0) return false;
      if (statusFilter === 'negative' && row.balanceMinutes >= 0) return false;
      if (
        statusFilter === 'expiring' &&
        row.expiringSoonMinutes <= 0 &&
        row.expiredMinutes <= 0
      ) {
        return false;
      }
      if (
        statusFilter === 'payroll' &&
        row.payrollHe50Minutes <= 0 &&
        row.payrollHe100Minutes <= 0
      ) {
        return false;
      }
      if (q) {
        const match =
          row.employeeName.toLowerCase().includes(q) ||
          row.department.toLowerCase().includes(q) ||
          row.role.toLowerCase().includes(q) ||
          row.registrationId.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [ledger.summaries, deptFilter, statusFilter, search]);

  const statementSummary: EmployeeTimeBankSummary | null = useMemo(() => {
    if (!statementEmployeeId) return null;
    return ledger.summaries.find((s) => s.employeeId === statementEmployeeId) || null;
  }, [ledger.summaries, statementEmployeeId]);

  const openManualModalForEmployee = (empId?: string, presetBalanceMinutes?: number) => {
    if (isRh || !onCreateManualMovement) return;
    const targetId = empId || employees[0]?.id || '';
    setManualEmpId(targetId);
    if (presetBalanceMinutes && presetBalanceMinutes > 0) {
      setManualMode('pagamento_folha');
      setManualHours(String(Math.floor(presetBalanceMinutes / 60)));
      setManualMinutes(String(presetBalanceMinutes % 60));
      setManualReason('Fechamento / quitação de saldo positivo de Banco de Horas para folha');
    } else {
      setManualMode('pagamento_folha');
      setManualHours('1');
      setManualMinutes('0');
      setManualReason('');
    }
    setManualDate(getTodayDateString());
    setIsManualModalOpen(true);
  };

  const selectedManualSummary = useMemo(
    () => ledger.summaries.find((s) => s.employeeId === manualEmpId) || null,
    [ledger.summaries, manualEmpId]
  );

  const handleSubmitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRh || !onCreateManualMovement) return;
    if (!manualEmpId) {
      showPolishedToast({
        title: 'Selecione um colaborador',
        description: 'Escolha o colaborador para registrar a movimentação.',
        rimVariant: 'destructive',
      });
      return;
    }

    const totalAbsMinutes =
      Math.max(0, Math.floor(Number(manualHours) || 0)) * 60 +
      Math.max(0, Math.min(59, Math.floor(Number(manualMinutes) || 0)));

    if (totalAbsMinutes <= 0) {
      showPolishedToast({
        title: 'Quantidade inválida',
        description: 'Informe pelo menos 1 minuto para o lançamento.',
        rimVariant: 'destructive',
      });
      return;
    }

    if (!manualReason.trim()) {
      showPolishedToast({
        title: 'Motivo obrigatório',
        description: 'Informe a justificativa ou referência para auditoria.',
        rimVariant: 'destructive',
      });
      return;
    }

    const signedMinutes =
      manualMode === 'ajuste_credito' ? totalAbsMinutes : -totalAbsMinutes;
    const type: TimeBankMovementType =
      manualMode === 'pagamento_folha' ? 'pagamento_folha' : 'ajuste_manual';

    try {
      setIsSubmittingManual(true);
      await onCreateManualMovement?.({
        employeeId: manualEmpId,
        type,
        minutes: signedMinutes,
        referenceDate: manualDate || getTodayDateString(),
        reason: manualReason.trim(),
        destination: manualMode === 'pagamento_folha' ? 'pagamento_50' : 'banco_horas',
      });
      setIsManualModalOpen(false);
    } finally {
      setIsSubmittingManual(false);
    }
  };

  const totalPayrollMinutes =
    ledger.totals.totalPayroll50Minutes + ledger.totals.totalPayroll100Minutes;

  return (
    <div className="space-y-6 animate-in fade-in duration-200 relative z-10">
      {/* 4 KPI Cards de Banco de Horas & Hora Extra */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          className={`p-5 rounded-2xl border space-y-2 ${
            isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-[11px] font-semibold uppercase tracking-wider ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              Saldo Líquido no Banco
            </span>
            <Wallet className="w-4 h-4 text-emerald-500" />
          </div>
          <div className={`text-2xl sm:text-3xl font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>
            {formatSignedMinutes(ledger.totals.totalBalanceMinutes)}
          </div>
          <span className={`text-[11px] block ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {ledger.totals.employeesWithPositiveBalance} c/ crédito •{' '}
            {ledger.totals.employeesWithNegativeBalance} c/ débito
          </span>
        </div>

        <div
          className={`p-5 rounded-2xl border space-y-2 ${
            isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-[11px] font-semibold uppercase tracking-wider ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              HE p/ Pagamento em Folha
            </span>
            <ArrowUpRight className="w-4 h-4 text-[#F59242]" />
          </div>
          <div className={`text-2xl sm:text-3xl font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>
            {formatMinutesToHoursString(totalPayrollMinutes)}
          </div>
          <span className={`text-[11px] block font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            50%: {formatMinutesToHoursString(ledger.totals.totalPayroll50Minutes)} • 100%:{' '}
            {formatMinutesToHoursString(ledger.totals.totalPayroll100Minutes)}
          </span>
        </div>

        <div
          className={`p-5 rounded-2xl border space-y-2 ${
            isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-[11px] font-semibold uppercase tracking-wider ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              HE Pendentes de Decisão
            </span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className={`text-2xl sm:text-3xl font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>
            {formatMinutesToHoursString(ledger.totals.totalPendingOvertimeMinutes)}
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Aguardando homologação
            </span>
            {ledger.totals.totalPendingOvertimeMinutes > 0 && onNavigateToApprovals && (
              <button
                type="button"
                onClick={onNavigateToApprovals}
                className="text-[11px] font-bold text-[#F59242] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Aprovar</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <div
          className={`p-5 rounded-2xl border space-y-2 ${
            isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-[11px] font-semibold uppercase tracking-wider ${
                isDark ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              Vencimento &amp; Alertas CLT
            </span>
            <AlertTriangle
              className={`w-4 h-4 ${
                ledger.totals.totalExpiredMinutes > 0 || ledger.totals.overtimeCapExceededCount > 0
                  ? 'text-rose-500'
                  : 'text-amber-500'
              }`}
            />
          </div>
          <div className={`text-2xl sm:text-3xl font-black font-mono ${isDark ? 'text-white' : 'text-slate-900'}`}>
            {formatMinutesToHoursString(
              ledger.totals.totalExpiringSoonMinutes + ledger.totals.totalExpiredMinutes
            )}
          </div>
          <span className={`text-[11px] block ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {ledger.totals.totalExpiredMinutes > 0
              ? `${formatMinutesToHoursString(ledger.totals.totalExpiredMinutes)} vencida(s)`
              : 'Em até 30 dias'}
            {ledger.totals.overtimeCapExceededCount > 0
              ? ` • ${ledger.totals.overtimeCapExceededCount} turno(s) >2h/dia`
              : ''}
          </span>
        </div>
      </div>

      {/* Barra de Filtros e Ações */}
      <div
        className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
          isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-xs'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className={`w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 ${
                isDark ? 'text-slate-500' : 'text-slate-400'
              }`}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar colaborador, matrícula, cargo ou setor..."
              className={`w-full pl-9 pr-3 py-2 text-xs rounded-full outline-none border transition-colors ${
                isDark
                  ? 'bg-[#0e0f12] text-white placeholder:text-slate-500 border-[#282a33] focus:border-[#F59242]'
                  : 'bg-slate-50 text-slate-900 placeholder:text-slate-400 border-slate-200 focus:border-[#9F243C]'
              }`}
            />
          </div>

          <TeamGroupFilterSelect
            value={groupFilter}
            onChange={setGroupFilter}
            options={groupOptions}
            isDark={isDark}
            ariaLabel="Filtrar banco de horas por grupo ou equipe"
            className={`py-2 px-3.5 max-w-[220px] truncate text-xs font-semibold rounded-full outline-none cursor-pointer border ${
              isDark
                ? 'bg-[#0e0f12] text-white border-[#282a33]'
                : 'bg-slate-50 text-slate-900 border-slate-200'
            }`}
          />

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className={`py-2 px-3.5 text-xs font-semibold rounded-full outline-none cursor-pointer border ${
              isDark
                ? 'bg-[#0e0f12] text-white border-[#282a33]'
                : 'bg-slate-50 text-slate-900 border-slate-200'
            }`}
          >
            <option value="all">Todos os Setores</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className={`py-2 px-3.5 text-xs font-semibold rounded-full outline-none cursor-pointer border ${
              isDark
                ? 'bg-[#0e0f12] text-white border-[#282a33]'
                : 'bg-slate-50 text-slate-900 border-slate-200'
            }`}
          >
            <option value="all">Todos os Saldos</option>
            <option value="positive">Saldo Positivo (+)</option>
            <option value="negative">Saldo Negativo (-)</option>
            <option value="expiring">Com Horas a Vencer / Vencidas</option>
            <option value="payroll">Com HE p/ Pagamento em Folha</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isRh && (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border ${
                isDark
                  ? 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
              title="Perfil RH possui acesso somente consulta e exportação no Banco de Horas"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Modo Consulta RH</span>
            </span>
          )}
          {!isRh && onCreateManualMovement && (
            <button
              type="button"
              onClick={() => openManualModalForEmployee()}
              className={`px-3.5 py-2 rounded-full text-xs font-bold border flex items-center gap-1.5 cursor-pointer transition-all hover:scale-105 active:scale-95 ${
                isDark
                  ? 'bg-[#0e0f12] border-[#323442] text-white hover:border-[#F59242]'
                  : 'bg-slate-50 border-slate-300 text-slate-800 hover:border-[#9F243C]'
              }`}
            >
              <Plus className="w-3.5 h-3.5 text-[#F59242]" />
              <span>Lançar Baixa / Ajuste</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabela Consolidada de Saldo por Colaborador */}
      <div
        className={`rounded-2xl border overflow-hidden overflow-x-auto ${
          isDark ? 'bg-[#15161b] border-[#282a33]' : 'bg-white border-slate-200 shadow-sm'
        }`}
      >
        <table className="w-full border-collapse text-left text-xs min-w-[900px]">
          <thead>
            <tr
              className={`border-b font-mono text-[10px] uppercase ${
                isDark
                  ? 'border-[#282a33] bg-[#101115] text-slate-400'
                  : 'border-[#640C1E]/30 bg-gradient-to-r from-[#640C1E] to-[#9F243C] text-[#F9DE97]'
              }`}
            >
              <th className="p-3.5 font-bold">Colaborador</th>
              <th className="p-3.5 font-bold">Setor / Política</th>
              <th className="p-3.5 font-bold">Créditos Banco</th>
              <th className="p-3.5 font-bold">Débitos / Folgas</th>
              <th className="p-3.5 font-bold">Saldo Atual Banco</th>
              <th className="p-3.5 font-bold">HE Folha (50% / 100%)</th>
              <th className="p-3.5 font-bold">Vencimento / Pend.</th>
              <th className="p-3.5 font-bold text-right">Ações</th>
            </tr>
          </thead>
          <tbody className={`divide-y ${isDark ? 'divide-white/5' : 'divide-slate-100'}`}>
            {filteredSummaries.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className={`p-8 text-center text-xs ${
                    isDark ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  Nenhum colaborador encontrado para os filtros selecionados.
                </td>
              </tr>
            ) : (
              filteredSummaries.map((row) => {
                const payrollTotal = row.payrollHe50Minutes + row.payrollHe100Minutes;
                const policyBadge =
                  row.policy === 'banco_horas'
                    ? 'Banco'
                    : row.policy === 'pagamento'
                      ? 'Folha'
                      : 'Híbrido';

                return (
                  <tr
                    key={row.employeeId}
                    className={`transition-colors ${
                      isDark ? 'hover:bg-white/[0.03]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="p-3.5">
                      <div className="flex items-center gap-2.5">
                        <img
                          src={
                            row.avatar ||
                            `https://ui-avatars.com/api/?name=${encodeURIComponent(
                              row.employeeName
                            )}&background=96183c&color=fff`
                          }
                          alt={row.employeeName}
                          className="w-8 h-8 rounded-full object-cover shrink-0 border border-white/10"
                        />
                        <div>
                          <div
                            className={`font-bold flex items-center gap-1.5 ${
                              isDark ? 'text-white' : 'text-slate-900'
                            }`}
                          >
                            <span>{row.employeeName}</span>
                            <span
                              className={`text-[9px] font-mono px-1.5 py-0.2 rounded ${
                                isDark ? 'bg-white/10 text-slate-300' : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {row.contractType}
                            </span>
                          </div>
                          <span className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {row.registrationId !== '—' ? `${row.registrationId} • ` : ''}
                            {row.role}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td className="p-3.5">
                      <div className={`font-medium ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                        {row.department}
                      </div>
                      <span className={`text-[10px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        Regra: {policyBadge} ({row.expiryMonths}m)
                      </span>
                    </td>

                    <td className="p-3.5 font-mono text-emerald-500 font-bold">
                      +{formatMinutesToHoursString(row.creditMinutes)}
                    </td>

                    <td className="p-3.5 font-mono text-rose-500 font-semibold">
                      <div>-{formatMinutesToHoursString(row.debitMinutes)}</div>
                      {row.settledPayrollMinutes > 0 && (
                        <span className={`text-[10px] block ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Baixa folha: -{formatMinutesToHoursString(row.settledPayrollMinutes)}
                        </span>
                      )}
                    </td>

                    <td className="p-3.5 font-mono">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                          row.balanceMinutes > 0
                            ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                            : row.balanceMinutes < 0
                              ? 'bg-rose-500/15 text-rose-500 border-rose-500/30'
                              : isDark
                                ? 'bg-white/5 text-slate-300 border-white/10'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {row.balanceMinutes > 0 && <ArrowUpRight className="w-3 h-3" />}
                        {row.balanceMinutes < 0 && <ArrowDownRight className="w-3 h-3" />}
                        <span>{formatSignedMinutes(row.balanceMinutes)}</span>
                      </span>
                    </td>

                    <td className="p-3.5 font-mono">
                      {payrollTotal > 0 ? (
                        <div>
                          <span className="text-[#F59242] font-bold">
                            +{formatMinutesToHoursString(payrollTotal)}
                          </span>
                          <span className={`block text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            50%: {formatMinutesToHoursString(row.payrollHe50Minutes)} • 100%:{' '}
                            {formatMinutesToHoursString(row.payrollHe100Minutes)}
                          </span>
                        </div>
                      ) : (
                        <span className={isDark ? 'text-slate-500' : 'text-slate-400'}>—</span>
                      )}
                    </td>

                    <td className="p-3.5 text-[11px]">
                      <div className="space-y-0.5">
                        {row.expiredMinutes > 0 && (
                          <span className="inline-block px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 font-bold font-mono text-[10px]">
                            Vencido: {formatMinutesToHoursString(row.expiredMinutes)}
                          </span>
                        )}
                        {row.expiringSoonMinutes > 0 && (
                          <span className="inline-block px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 font-bold font-mono text-[10px]">
                            Vence {row.nextExpiryDate ? formatDateBR(row.nextExpiryDate) : 'em 30d'} ({formatMinutesToHoursString(row.expiringSoonMinutes)})
                          </span>
                        )}
                        {row.pendingOvertimeMinutes > 0 && (
                          <span className="inline-block px-2 py-0.5 rounded bg-sky-500/15 text-sky-500 font-bold font-mono text-[10px]">
                            HE Pend.: +{formatMinutesToHoursString(row.pendingOvertimeMinutes)}
                          </span>
                        )}
                        {row.expiredMinutes === 0 &&
                          row.expiringSoonMinutes === 0 &&
                          row.pendingOvertimeMinutes === 0 && (
                            <span className={isDark ? 'text-slate-500' : 'text-slate-400'}>
                              {row.nextExpiryDate ? `Próx.: ${formatDateBR(row.nextExpiryDate)}` : 'Regular'}
                            </span>
                          )}
                      </div>
                    </td>

                    <td className="p-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setStatementEmployeeId(row.employeeId)}
                          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                            isDark
                              ? 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
                              : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <History className="w-3 h-3 text-[#F59242]" />
                          <span>Extrato ({row.movements.length})</span>
                        </button>
                        {!isRh && onCreateManualMovement && (
                          <button
                            type="button"
                            onClick={() =>
                              openManualModalForEmployee(row.employeeId, row.balanceMinutes)
                            }
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                              isDark
                                ? 'bg-[#9F243C]/20 border-[#9F243C]/40 text-[#F9DE97] hover:bg-[#9F243C]/35'
                                : 'bg-[#9F243C]/10 border-[#9F243C]/25 text-[#9F243C] hover:bg-[#9F243C]/20'
                            }`}
                          >
                            <FileSpreadsheet className="w-3 h-3" />
                            <span>Baixar / Ajustar</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal: Extrato Detalhado do Colaborador */}
      {statementSummary && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
          onClick={() => setStatementEmployeeId(null)}
        >
          <div
            className={`w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[88vh] ${
              isDark ? 'bg-[#15161b] border-[#282a33] text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`p-5 border-b flex items-center justify-between gap-3 ${
                isDark ? 'border-[#282a33]' : 'border-slate-200'
              }`}
            >
              <div>
                <h3 className="text-base font-extrabold">
                  Extrato de Banco de Horas — {statementSummary.employeeName}
                </h3>
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {statementSummary.department} • Saldo atual:{' '}
                  <strong className="font-mono">
                    {formatSignedMinutes(statementSummary.balanceMinutes)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStatementEmployeeId(null)}
                className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-2.5 flex-1">
              {statementSummary.movements.length === 0 ? (
                <p className={`text-center py-8 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Nenhuma movimentação registrada para este colaborador ainda.
                </p>
              ) : (
                statementSummary.movements.map((mov) => (
                  <div
                    key={mov.id}
                    className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold">
                          {classifyTimeBankMovementLabel(mov.type)}
                        </span>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                            isDark ? 'bg-white/10 text-slate-300' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {formatDateBR(mov.referenceDate)}
                        </span>
                        {mov.destination && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F59242]/15 text-[#F59242]">
                            {formatOvertimeDestinationLabel(mov.destination)}
                          </span>
                        )}
                        {mov.expiresAt && (
                          <span className={`text-[10px] font-mono ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            Vence: {formatDateBR(mov.expiresAt)}
                          </span>
                        )}
                      </div>
                      <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                        {mov.reason || 'Movimentação automática do espelho'}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`font-mono font-black text-sm ${
                          mov.minutes >= 0 ? 'text-emerald-500' : 'text-rose-500'
                        }`}
                      >
                        {formatSignedMinutes(mov.minutes)}
                      </span>
                      <span className={`block text-[9.5px] ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                        {mov.isSynthetic ? 'Apurado do Ponto/Folga' : 'Registrado no Ledger'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div
              className={`p-4 border-t flex items-center justify-between gap-2 ${
                isDark ? 'border-[#282a33]' : 'border-slate-200'
              }`}
            >
              {onCreateManualMovement ? (
                <button
                  type="button"
                  onClick={() => {
                    const empId = statementSummary.employeeId;
                    const bal = statementSummary.balanceMinutes;
                    setStatementEmployeeId(null);
                    openManualModalForEmployee(empId, bal);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
                  style={{ background: 'linear-gradient(90deg, #640C1E, #9F243C, #F59242)' }}
                >
                  Registrar Baixa / Ajuste
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setStatementEmployeeId(null)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? 'text-slate-300 hover:bg-white/5' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Lançamento Manual / Fechamento p/ Folha */}
      {isManualModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
          onClick={() => setIsManualModalOpen(false)}
        >
          <form
            onSubmit={handleSubmitManual}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-2xl border p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto ${
              isDark ? 'bg-[#15161b] border-[#282a33] text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">Lançamento / Baixa no Banco de Horas</h3>
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Quitar horas positivas para pagamento em folha ou registrar ajuste auditável.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsManualModalOpen(false)}
                className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <SearchableEmployeeFilter
              employees={employees}
              selectedEmployeeId={manualEmpId}
              onChange={(id) => setManualEmpId(id)}
              isDark={isDark}
              label="Colaborador"
              allowAll={false}
            />

            {selectedManualSummary && (
              <div
                className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${
                  isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <span>Saldo atual no Banco:</span>
                <div className="flex items-center gap-2">
                  <strong className="font-mono">
                    {formatSignedMinutes(selectedManualSummary.balanceMinutes)}
                  </strong>
                  {selectedManualSummary.balanceMinutes > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualMode('pagamento_folha');
                        setManualHours(String(Math.floor(selectedManualSummary.balanceMinutes / 60)));
                        setManualMinutes(String(selectedManualSummary.balanceMinutes % 60));
                        setManualReason('Fechamento / quitação integral do saldo para folha');
                      }}
                      className="text-[10px] font-bold text-[#F59242] hover:underline cursor-pointer"
                    >
                      Usar saldo total
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className={`block text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                Tipo de Movimentação
              </label>
              <select
                value={manualMode}
                onChange={(e) => setManualMode(e.target.value as any)}
                className={`w-full px-3 py-2 rounded-xl text-xs border outline-none cursor-pointer ${
                  isDark ? 'bg-[#0e0f12] border-[#282a33] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
              >
                <option value="pagamento_folha">Baixa / Pagamento em Folha (-)</option>
                <option value="ajuste_debito">Ajuste Manual Débito (-)</option>
                <option value="ajuste_credito">Ajuste Manual Crédito (+)</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  Horas
                </label>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={manualHours}
                  onChange={(e) => setManualHours(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl text-xs border outline-none ${
                    isDark ? 'bg-[#0e0f12] border-[#282a33] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  Minutos
                </label>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={manualMinutes}
                  onChange={(e) => setManualMinutes(e.target.value)}
                  className={`w-full px-3 py-2 rounded-xl text-xs border outline-none ${
                    isDark ? 'bg-[#0e0f12] border-[#282a33] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  Data Ref.
                </label>
                <input
                  type="date"
                  value={manualDate}
                  onChange={(e) => setManualDate(e.target.value)}
                  className={`w-full px-2.5 py-2 rounded-xl text-xs border outline-none ${
                    isDark ? 'bg-[#0e0f12] border-[#282a33] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>
            </div>

            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                Motivo / Referência Contábil *
              </label>
              <textarea
                rows={2}
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
                placeholder="Ex.: Fechamento competência 12/2026 pago em folha ou compensação acordada..."
                className={`w-full px-3 py-2 rounded-xl text-xs border outline-none resize-none ${
                  isDark ? 'bg-[#0e0f12] border-[#282a33] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsManualModalOpen(false)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmittingManual}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer disabled:opacity-60"
                style={{ background: 'linear-gradient(90deg, #640C1E, #9F243C, #F59242)' }}
              >
                {isSubmittingManual ? 'Salvando...' : 'Confirmar Lançamento'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
