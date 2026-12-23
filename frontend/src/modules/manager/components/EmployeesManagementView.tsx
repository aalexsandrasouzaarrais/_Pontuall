import { formatDateBR, getTodayDateString } from '@/shared/utils/dateUtils';
import React, { useState, useMemo } from 'react';
import { 
  Users, 
  Search, 
  Filter, 
  Plus, 
  Edit3, 
  Trash2, 
  ShieldCheck, 
  Building2, 
  Briefcase, 
  Mail, 
  Phone, 
  CheckCircle2, 
  AlertTriangle, 
  X, 
  Check, 
  Layers,
  LayoutGrid, 
  List,
  Sparkles,
  UserX,
  Clock,
  DollarSign
} from 'lucide-react';
import { AbsenceJustification, Employee, TimeOffRequest } from '@/types';
import { useTheme } from '@/shared/context/ThemeContext';
import { getScopedDepartmentsStorageKey } from '@/shared/services/workplaceService';
import { savePjContractParamsLocal } from '@/modules/auth/services/colaboradorService';
import { TeamGroupFilterSelect } from '@/shared/components/TeamGroupFilterSelect';
import {
  ManagerGroupMetaMap,
  TeamSubGroup,
  buildTeamGroupFilterOptions,
  matchesTeamGroupFilter,
} from '@/shared/utils/teamGroupUtils';
import { buildManagerGroups } from '../domain/managerGroupsDomain';
import { ManagerGroupsSection } from './ManagerGroupsSection';
import { ManagerSubTeamsSection } from './ManagerSubTeamsSection';

interface EmployeesManagementViewProps {
  employees: Employee[];
  activeEmployee?: Employee;
  requests?: TimeOffRequest[];
  justifications?: AbsenceJustification[];
  groupMetaByManagerId?: ManagerGroupMetaMap;
  subTeams?: TeamSubGroup[];
  usingLocalGroupsFallback?: boolean;
  onAddEmployee: () => void;
  onUpdateEmployee: (updated: Employee) => void;
  onUpdateEmployeesBatch?: (
    updates: Employee[],
    toastInfo?: { title: string; description: string }
  ) => Promise<void> | void;
  onDeactivateEmployee: (employeeId: string) => void;
  onOpenTeamChat?: (manager: Employee, members: Employee[], customGroupName?: string) => void | Promise<void>;
  onNavigateToApprovals?: () => void;
  onSaveGroupMeta?: (payload: { managerId: string; name: string; description?: string }) => Promise<void> | void;
  onSaveSubTeam?: (payload: {
    id?: string;
    managerId: string;
    name: string;
    description?: string;
    color?: string;
    memberIds: string[];
  }) => Promise<void> | void;
  onDeleteSubTeam?: (subTeamId: string) => Promise<void> | void;
}

export const EmployeesManagementView: React.FC<EmployeesManagementViewProps> = ({
  employees,
  activeEmployee,
  requests = [],
  justifications = [],
  groupMetaByManagerId = {},
  subTeams = [],
  usingLocalGroupsFallback = false,
  onAddEmployee,
  onUpdateEmployee,
  onUpdateEmployeesBatch,
  onDeactivateEmployee,
  onOpenTeamChat,
  onNavigateToApprovals,
  onSaveGroupMeta,
  onSaveSubTeam,
  onDeleteSubTeam,
}) => {
  const { theme } = useTheme();
  const isDark = theme !== 'light';
  const isRhUser = Boolean(
    activeEmployee?.isRh || activeEmployee?.roleType === 'rh' || activeEmployee?.isMasterManager
  );

  const [activeSubTab, setActiveSubTab] = useState<'colaboradores' | 'grupos'>('colaboradores');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDept, setSelectedDept] = useState('all');
  const [selectedGroupFilter, setSelectedGroupFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  // Modais de ações
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [deletingEmployee, setDeletingEmployee] = useState<Employee | null>(null);

  // Formulário de Edição
  const [editForm, setEditForm] = useState({
    name: '',
    role: '',
    department: '',
    phone: '',
    standardHoursPerWeek: 40,
    roleType: 'colaborador' as 'rh' | 'gestor' | 'colaborador',
    managerId: '',
    contractType: 'CLT' as 'CLT' | 'PJ' | 'TEMPORARIO',
    contractStartDate: '',
    contractEndDate: '',
    hourlyRate: '',
    monthlyHoursQuota: '',
  });

  // Agrupamento consolidado por gestor (reaproveitado na lista de líderes, KPIs e sub-aba Grupos)
  const groupsResult = useMemo(() => {
    return buildManagerGroups(employees, {
      requests,
      justifications,
      todayIso: getTodayDateString(),
      groupMetaByManagerId,
      subTeams,
    });
  }, [employees, requests, justifications, groupMetaByManagerId, subTeams]);

  const mySubTeamsCount = useMemo(() => {
    if (!activeEmployee?.id) return 0;
    return (subTeams || []).filter((st) => st.managerId === activeEmployee.id).length;
  }, [subTeams, activeEmployee?.id]);

  // Lista de gestores únicos e disponíveis para vinculação (alinhada a isManagerLeader)
  const gestoresList = useMemo(() => {
    return groupsResult.groups.map(g => g.manager);
  }, [groupsResult]);

  // Lista de departamentos únicos estritamente isolada por empresa e gestor ativo
  const departments = useMemo(() => {
    const set = new Set<string>();
    const scopedKey = getScopedDepartmentsStorageKey(activeEmployee);
    try {
      const raw = localStorage.getItem(scopedKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) parsed.forEach(d => d && typeof d === 'string' && set.add(d.trim()));
      }
    } catch {}
    (employees || []).forEach(e => {
      if (e?.department && e.department.trim()) set.add(e.department.trim());
    });
    return Array.from(set);
  }, [employees, activeEmployee]);

  const groupFilterOptions = useMemo(
    () =>
      buildTeamGroupFilterOptions({
        employees,
        groupMetaMap: groupMetaByManagerId,
        subTeams,
        includeManagerGroups: isRhUser,
        includeUnassigned: isRhUser,
        scopedManagerId: !isRhUser ? activeEmployee?.id : undefined,
      }),
    [employees, groupMetaByManagerId, subTeams, isRhUser, activeEmployee?.id]
  );

  // Filtragem da lista
  const filteredEmployees = useMemo(() => {
    const q = (searchQuery || '').toLowerCase().trim();
    return (employees || []).filter(emp => {
      if (!emp) return false;
      const name = (emp.name || '').toLowerCase();
      const email = (emp.email || '').toLowerCase();
      const regId = (emp.registrationId || '').toLowerCase();
      const role = (emp.role || '').toLowerCase();

      const matchSearch = !q || 
        name.includes(q) || 
        email.includes(q) ||
        regId.includes(q) ||
        role.includes(q);

      const matchDept = selectedDept === 'all' || emp.department === selectedDept;
      const matchGroup =
        selectedGroupFilter === 'all' ||
        matchesTeamGroupFilter(emp, selectedGroupFilter, employees, subTeams);

      return matchSearch && matchDept && matchGroup;
    });
  }, [employees, searchQuery, selectedDept, selectedGroupFilter, subTeams]);

  // Abertura do modal de edição
  const handleOpenEdit = (emp: Employee) => {
    setEditingEmployee(emp);
    const primaryManagerId = (emp.managerIds && emp.managerIds.length > 0) ? emp.managerIds[0] : '';
    const roleLower = (emp.role || '').toLowerCase();
    setEditForm({
      name: emp.name || '',
      role: emp.role || '',
      department: emp.department || '',
      phone: emp.phone || '',
      standardHoursPerWeek: emp.standardHoursPerWeek || 40,
      roleType: emp.roleType || (emp.isRh ? 'rh' : roleLower.includes('gestor') ? 'gestor' : 'colaborador'),
      managerId: primaryManagerId,
      contractType: (emp.contractType || 'CLT') as 'CLT' | 'PJ' | 'TEMPORARIO',
      contractStartDate: emp.contractStartDate || '',
      contractEndDate: emp.contractEndDate || '',
      hourlyRate: emp.hourlyRate !== undefined ? String(emp.hourlyRate) : '',
      monthlyHoursQuota: emp.monthlyHoursQuota !== undefined ? String(emp.monthlyHoursQuota) : '',
    });
  };

  // Salvar Edição
  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmployee) return;

    const isRhRole = editForm.roleType === 'rh';
    const parsedRate = editForm.contractType === 'PJ' ? Number(String(editForm.hourlyRate).replace(',', '.')) || 0 : undefined;
    const parsedQuota = editForm.contractType === 'PJ' ? Number(editForm.monthlyHoursQuota) || 160 : undefined;
    const originalManagers = editingEmployee.managerIds || [];
    const originalPrimary = originalManagers[0] || '';
    const secondaryManagers = originalManagers.filter(
      id => id !== originalPrimary && id !== editForm.managerId && id !== editingEmployee.id
    );
    const nextManagerIds = editForm.managerId
      ? [editForm.managerId, ...secondaryManagers]
      : [];

    const updated: Employee = {
      ...editingEmployee,
      name: (editForm.name || '').trim(),
      role: (editForm.role || '').trim(),
      department: (editForm.department || '').trim(),
      phone: (editForm.phone || '').trim(),
      standardHoursPerWeek: Number(editForm.standardHoursPerWeek) || 40,
      roleType: editForm.roleType,
      isRh: isRhRole || (editForm.roleType === 'gestor' && Boolean(editingEmployee.isMasterManager)),
      isMasterManager:
        editForm.roleType === 'colaborador'
          ? false
          : isRhRole
            ? (editingEmployee.isMasterManager ?? true)
            : Boolean(editingEmployee.isMasterManager),
      managerIds: nextManagerIds,
      contractType: editForm.contractType,
      contractStartDate: editForm.contractStartDate || undefined,
      contractEndDate: editForm.contractType === 'TEMPORARIO' ? (editForm.contractEndDate || undefined) : undefined,
      hourlyRate: parsedRate,
      monthlyHoursQuota: parsedQuota,
    };

    if (editForm.contractType === 'PJ') {
      savePjContractParamsLocal({
        id: updated.id,
        registrationId: updated.registrationId,
        email: updated.email,
        hourlyRate: parsedRate,
        monthlyHoursQuota: parsedQuota,
      });
    }

    onUpdateEmployee(updated);
    setEditingEmployee(null);
  };

  // Confirmação de Inativação / Desativação
  const handleConfirmDeactivate = () => {
    if (deletingEmployee) {
      onDeactivateEmployee(deletingEmployee.id);
      setDeletingEmployee(null);
    }
  };

  return (
    <div className={`space-y-6 p-2 sm:p-4 transition-colors duration-300 ${isDark ? 'text-white' : 'text-[#1e293b]'}`}>

      {/* Header Principal */}
      <div 
        className={`relative overflow-hidden rounded-3xl border p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5 shadow-2xl transition-all duration-300 ${
          isDark ? 'border-white/10' : 'border-slate-200'
        }`}
        style={{ 
          backgroundColor: isDark ? '#111216' : '#ffffff',
          boxShadow: isDark ? '0 20px 50px rgba(0,0,0,0.6)' : '0 10px 30px rgba(0,0,0,0.06)'
        }}
      >
        {/* Feixe quente alaranjado/vermelho padrão */}
        <div 
          className="absolute -top-1/2 -right-10 w-[55%] h-[200%] pointer-events-none"
          style={{
            background: isDark
              ? 'radial-gradient(circle at 60% 50%, rgba(245, 146, 66, 0.24) 0%, rgba(100, 12, 30, 0.22) 45%, transparent 75%)'
              : 'radial-gradient(circle at 60% 50%, rgba(245, 146, 66, 0.12) 0%, rgba(100, 12, 30, 0.08) 45%, transparent 75%)',
            filter: 'blur(60px)',
          }}
        />

        <div className="space-y-2 relative z-10 max-w-xl">
          <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
            isDark ? 'text-slate-300 border-white/10 bg-white/5' : 'text-slate-600 border-slate-200 bg-slate-100'
          }`}>
            <span className="w-3.5 h-0.5 rounded-full" style={{ background: 'linear-gradient(90deg, #640C1E, #9F243C, #F59242)' }} />
            <span>{isRhUser ? 'QUADRO GERAL DA EMPRESA' : 'MINHA EQUIPE'}</span>
          </div>
          <h1 className={`text-2xl sm:text-3xl font-black tracking-tight leading-tight ${
            isDark ? 'text-white' : 'text-slate-900'
          }`}>
            Gestão de{' '}
            <span style={{
              background: isDark 
                ? 'linear-gradient(90deg, #F9DE97 0%, #F59242 52%, #9F243C 100%)' 
                : 'linear-gradient(90deg, #640C1E 0%, #9F243C 52%, #F59242 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text'
            }}>
              Colaboradores
            </span>
          </h1>
          <p className={`text-xs sm:text-sm max-w-xl leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Cadastre, edite cargos, gerencie jornadas de trabalho e desative colaboradores da sua equipe com conformidade e segurança auditável.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 relative z-10 shrink-0">
          {(isRhUser || Boolean(activeEmployee?.id)) && (
            <div
              className={`inline-flex items-center p-1 rounded-full border ${
                isDark ? 'bg-[#0b0c10]/90 border-white/10' : 'bg-slate-100 border-slate-200'
              }`}
              role="tablist"
              aria-label="Visualização da gestão de colaboradores"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeSubTab === 'colaboradores'}
                onClick={() => setActiveSubTab('colaboradores')}
                className={`px-3.5 py-2 rounded-full text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'colaboradores'
                    ? 'shadow-sm'
                    : isDark
                      ? 'text-slate-300 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
                style={
                  activeSubTab === 'colaboradores'
                    ? {
                        backgroundColor: 'var(--brand-primary)',
                        color: 'var(--brand-on-primary)',
                      }
                    : undefined
                }
              >
                Colaboradores
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeSubTab === 'grupos'}
                onClick={() => setActiveSubTab('grupos')}
                className={`px-3.5 py-2 rounded-full text-xs font-bold transition-all cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  activeSubTab === 'grupos'
                    ? 'shadow-sm'
                    : isDark
                      ? 'text-slate-300 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
                style={
                  activeSubTab === 'grupos'
                    ? {
                        backgroundColor: 'var(--brand-primary)',
                        color: 'var(--brand-on-primary)',
                      }
                    : undefined
                }
              >
                <span>{isRhUser ? 'Grupos & Equipes' : 'Minhas Equipes'}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                    activeSubTab === 'grupos'
                      ? 'bg-black/20 text-current'
                      : isDark
                        ? 'bg-white/10 text-slate-200'
                        : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {isRhUser ? groupsResult.stats.totalGroups : mySubTeamsCount}
                </span>
                {isRhUser && groupsResult.stats.unassignedCount > 0 && (
                  <span
                    className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                    title={`${groupsResult.stats.unassignedCount} colaborador(es) sem gestor vinculado`}
                  />
                )}
              </button>
            </div>
          )}

          <button
            onClick={onAddEmployee}
            className="px-5 py-2.5 font-bold text-xs rounded-full text-white flex items-center gap-2 shadow-lg hover:scale-105 active:scale-95 transition-all cursor-pointer shrink-0"
            style={{ 
              background: 'linear-gradient(90deg, #640C1E 0%, #9F243C 55%, #F59242 100%)',
              boxShadow: '0 4px 18px rgba(100, 12, 30, 0.30)'
            }}
          >
            <Plus className="w-4 h-4" />
            <span>Novo Colaborador</span>
          </button>
        </div>
      </div>

      {/* Cards de Métricas Rápidas */}
      {isRhUser ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className={`p-4 rounded-2xl border flex items-center gap-3.5 ${
            isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200 shadow-sm'
          }`}>
            <div
              className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                color: '#96183c',
                backgroundColor: 'rgba(150, 24, 60, 0.14)',
                borderColor: 'rgba(150, 24, 60, 0.32)',
              }}
            >
              <Users className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <span className={`text-[10px] font-bold block uppercase tracking-wider truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Colaboradores</span>
              <span className="text-2xl font-black">{employees.length}</span>
            </div>
          </div>

          <div className={`p-4 rounded-2xl border flex items-center gap-3.5 ${
            isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200 shadow-sm'
          }`}>
            <div
              className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                color: '#f89642',
                backgroundColor: 'rgba(248, 150, 66, 0.14)',
                borderColor: 'rgba(248, 150, 66, 0.30)',
              }}
            >
              <LayoutGrid className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <span className={`text-[10px] font-bold block uppercase tracking-wider truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Departamentos</span>
              <span className="text-2xl font-black">{departments.length}</span>
            </div>
          </div>

          <div className={`p-4 rounded-2xl border flex items-center gap-3.5 ${
            isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200 shadow-sm'
          }`}>
            <div
              className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                color: '#faf0ac',
                backgroundColor: isDark ? 'rgba(250, 240, 172, 0.12)' : '#96183c',
                borderColor: isDark ? 'rgba(250, 240, 172, 0.28)' : '#96183c',
              }}
            >
              <ShieldCheck className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <span className={`text-[10px] font-bold block uppercase tracking-wider truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Grupos de Gestores</span>
              <span className="text-2xl font-black">{groupsResult.stats.totalGroups}</span>
            </div>
          </div>

          <div className={`p-4 rounded-2xl border flex items-center gap-3.5 ${
            isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200 shadow-sm'
          }`}>
            <div
              className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                color: '#F59242',
                backgroundColor: 'rgba(245, 146, 66, 0.14)',
                borderColor: 'rgba(245, 146, 66, 0.32)',
              }}
            >
              <Layers className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <span className={`text-[10px] font-bold block uppercase tracking-wider truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Sub-equipes / Turmas</span>
              <span className="text-2xl font-black">{subTeams.length}</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className={`p-4 rounded-2xl border flex items-center gap-3.5 ${
            isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200 shadow-sm'
          }`}>
            <div
              className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                color: '#96183c',
                backgroundColor: 'rgba(150, 24, 60, 0.14)',
                borderColor: 'rgba(150, 24, 60, 0.32)',
              }}
            >
              <Users className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <span className={`text-[10px] font-bold block uppercase tracking-wider truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Liderados</span>
              <span className="text-2xl font-black">
                {employees.filter((e) => e.id !== activeEmployee?.id).length}
              </span>
            </div>
          </div>

          <div className={`p-4 rounded-2xl border flex items-center gap-3.5 ${
            isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200 shadow-sm'
          }`}>
            <div
              className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                color: '#f89642',
                backgroundColor: 'rgba(248, 150, 66, 0.14)',
                borderColor: 'rgba(248, 150, 66, 0.30)',
              }}
            >
              <LayoutGrid className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <span className={`text-[10px] font-bold block uppercase tracking-wider truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Departamentos</span>
              <span className="text-2xl font-black">{departments.length}</span>
            </div>
          </div>

          <div className={`p-4 rounded-2xl border flex items-center gap-3.5 ${
            isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200 shadow-sm'
          }`}>
            <div
              className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                color: '#F59242',
                backgroundColor: 'rgba(245, 146, 66, 0.14)',
                borderColor: 'rgba(245, 146, 66, 0.32)',
              }}
            >
              <Layers className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <span className={`text-[10px] font-bold block uppercase tracking-wider truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Minhas Equipes</span>
              <span className="text-2xl font-black">{mySubTeamsCount}</span>
            </div>
          </div>
        </div>
      )}

      {/* Barra de Filtros e Busca — exibida apenas na aba Colaboradores (Grupos & Equipes tem barra unificada própria) */}
      {activeSubTab === 'colaboradores' && (
        <div className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
          isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200'
        }`}>
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto flex-1 min-w-0">
            {/* Busca por Texto */}
            <div className="relative flex-1 min-w-[200px]">
              <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-400' : 'text-slate-400'}`} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nome, e-mail ou código..."
                className={`w-full pl-10 pr-4 py-2.5 rounded-xl text-xs font-semibold border outline-none transition-all ${
                  isDark 
                    ? 'bg-[#0b0c10] border-[#252A3A] text-white focus:border-[#f89642]' 
                    : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#96183c]'
                }`}
              />
            </div>

            {/* Filtro por Departamento */}
            <div className="relative w-full sm:w-52">
              <Filter className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-400' : 'text-slate-400'}`} />
              <select
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
                className={`w-full pl-10 pr-4 py-2.5 rounded-xl text-xs font-semibold border outline-none appearance-none cursor-pointer ${
                  isDark 
                    ? 'bg-[#0b0c10] border-[#252A3A] text-white focus:border-[#f89642]' 
                    : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#96183c]'
                }`}
              >
                <option value="all">Todos os Departamentos</option>
                {departments.map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>

            {groupFilterOptions.length > 0 && (
              <TeamGroupFilterSelect
                value={selectedGroupFilter}
                onChange={setSelectedGroupFilter}
                options={groupFilterOptions}
                isDark={isDark}
                allLabel="Todas as Equipes"
                ariaLabel="Filtrar colaboradores por grupo ou equipe"
                className={`w-full sm:w-52 px-3.5 py-2.5 rounded-xl text-xs font-semibold border outline-none cursor-pointer truncate ${
                  isDark
                    ? 'bg-[#0b0c10] border-[#252A3A] text-white focus:border-[#f89642]'
                    : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#96183c]'
                }`}
              />
            )}

            {(searchQuery || selectedDept !== 'all' || selectedGroupFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedDept('all');
                  setSelectedGroupFilter('all');
                }}
                className={`px-3 py-2.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  isDark
                    ? 'border-white/10 text-slate-300 hover:bg-white/5 hover:text-white'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <X className="w-3.5 h-3.5" />
                <span>Limpar</span>
              </button>
            )}
          </div>

          {/* Modo de Exibição (Grid / Tabela) */}
          <div className={`flex items-center gap-1 p-1 rounded-xl border shrink-0 ${isDark ? 'bg-[#0b0c10] border-[#252A3A]' : 'bg-slate-100 border-slate-200'}`}>
            <button
              onClick={() => setViewMode('grid')}
              className={`p-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'grid' 
                  ? 'bg-gradient-to-r from-[#96183c] to-[#f89642] text-white shadow-md' 
                  : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Visualização em Cards"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode('table')}
              className={`p-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'table' 
                  ? 'bg-gradient-to-r from-[#96183c] to-[#f89642] text-white shadow-md' 
                  : isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Visualização em Tabela"
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Exibição: Grupos por Gestor (RH), Minhas Equipes (Gestor) ou Colaboradores */}
      {activeSubTab === 'grupos' && isRhUser ? (
        <ManagerGroupsSection
          employees={employees}
          groupsResult={groupsResult}
          requests={requests}
          justifications={justifications}
          searchQuery={searchQuery}
          selectedDept={selectedDept}
          departments={departments}
          onSearchChange={setSearchQuery}
          onDeptChange={setSelectedDept}
          isDark={isDark}
          groupMetaByManagerId={groupMetaByManagerId}
          subTeams={subTeams}
          usingLocalFallback={usingLocalGroupsFallback}
          onEditEmployee={handleOpenEdit}
          onUpdateEmployee={onUpdateEmployee}
          onUpdateEmployeesBatch={onUpdateEmployeesBatch}
          onOpenTeamChat={onOpenTeamChat}
          onNavigateToApprovals={onNavigateToApprovals}
          onSaveGroupMeta={onSaveGroupMeta}
          onSaveSubTeam={onSaveSubTeam}
          onDeleteSubTeam={onDeleteSubTeam}
        />
      ) : activeSubTab === 'grupos' && activeEmployee ? (
        <ManagerSubTeamsSection
          manager={activeEmployee}
          employees={employees}
          subTeams={subTeams}
          isDark={isDark}
          usingLocalFallback={usingLocalGroupsFallback}
          onSaveSubTeam={onSaveSubTeam}
          onDeleteSubTeam={onDeleteSubTeam}
        />
      ) : filteredEmployees.length === 0 ? (
        <div className={`p-12 rounded-3xl border text-center space-y-4 ${
          isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200'
        }`}>
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
            <UserX className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-bold">Nenhum colaborador encontrado</h3>
            <p className={`text-xs max-w-sm mx-auto ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Não há colaboradores cadastrados que correspondam aos filtros selecionados. Clique no botão "+ Novo Colaborador" para adicionar membros à sua equipe.
            </p>
          </div>
          <button
            onClick={onAddEmployee}
            className="px-4 py-2.5 rounded-xl text-xs font-bold text-white shadow-lg cursor-pointer"
            style={{ background: 'linear-gradient(135deg, #96183c, #f89847)' }}
          >
            Adicionar Primeiro Colaborador
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        /* VISUALIZAÇÃO EM GRID (CARDS) */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredEmployees.map(emp => {
            const isSelf = activeEmployee?.id === emp.id;
            return (
              <div 
                key={emp.id}
                className={`p-5 rounded-2xl border flex flex-col justify-between gap-4 transition-all duration-200 hover:-translate-y-1 ${
                  isDark 
                    ? 'bg-[#151822] border-[#252A3A] hover:border-[#f89642]/40 shadow-xl' 
                    : 'bg-white border-slate-200 hover:border-[#96183c]/30 shadow-md'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <img 
                        src={emp.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80'} 
                        alt={emp.name} 
                        className="w-12 h-12 rounded-xl object-cover border border-white/10 shrink-0 shadow-md"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h4 className="font-extrabold text-sm truncate">{emp.name}</h4>
                          {emp.isMasterManager && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-400 border border-amber-500/30">
                              Master RH
                            </span>
                          )}
                        </div>
                        <span className={`text-xs block font-semibold truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {emp.role}
                        </span>
                      </div>
                    </div>

                    <span className="px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-slate-500/10 text-slate-400 border border-slate-500/20 shrink-0">
                      {emp.registrationId || 'PNT-1000'}
                    </span>
                  </div>

                  <div className={`space-y-1.5 text-xs p-3 rounded-xl border ${
                    isDark ? 'bg-[#0b0c10] border-white/5' : 'bg-slate-50 border-slate-100'
                  }`}>
                    <div className="flex items-center justify-between gap-2 pb-1 border-b border-white/5">
                      <span className="text-[10px] text-slate-400 font-bold uppercase">Papel & Regime:</span>
                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        {emp.contractType === 'PJ' ? (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isDark
                              ? 'bg-[#9F243C]/20 text-[#F9DE97] border-[#F59242]/30'
                              : 'bg-[#96183c]/10 text-[#96183c] border-[#96183c]/25'
                          }`}>
                            PJ
                          </span>
                        ) : emp.contractType === 'TEMPORARIO' ? (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isDark ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' : 'bg-amber-100 text-amber-800 border-amber-300'
                          }`} title="Contrato Temporário">
                            Temporário
                          </span>
                        ) : (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isDark ? 'bg-blue-500/10 text-blue-400 border-blue-500/20' : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}>
                            CLT
                          </span>
                        )}

                        {emp.isRh || emp.roleType === 'rh' ? (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isDark ? 'bg-amber-500/20 text-amber-400 border-amber-500/30' : 'bg-amber-100 text-amber-800 border-amber-300'
                          }`}>
                            RH Admin
                          </span>
                        ) : emp.roleType === 'gestor' || (emp.role || '').toLowerCase().includes('gestor') || (emp.role || '').toLowerCase().includes('gerente') ? (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isDark ? 'bg-[#f89847]/20 text-[#f89847] border-[#f89847]/30' : 'bg-orange-100 text-orange-800 border-orange-300'
                          }`}>
                            Gestor
                          </span>
                        ) : (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            isDark ? 'bg-slate-500/15 text-slate-300 border-slate-500/20' : 'bg-slate-200 text-slate-700 border-slate-300'
                          }`}>
                            Colaborador
                          </span>
                        )}
                      </div>
                    </div>

                    {emp.contractType === 'PJ' && (emp.hourlyRate || emp.monthlyHoursQuota) && (
                      <div className={`text-[11px] p-2 rounded-lg border flex items-center justify-between ${
                        isDark ? 'bg-[#9F243C]/15 border-[#F59242]/25 text-[#F9DE97]' : 'bg-orange-50 border-orange-200 text-[#96183c]'
                      }`}>
                        <span className="flex items-center gap-1 font-bold">
                          <DollarSign className="w-3 h-3 text-[#f89847]" />
                          <span>Contrato PJ:</span>
                        </span>
                        <span className="font-mono font-bold">
                          {emp.hourlyRate ? `R$ ${Number(emp.hourlyRate).toFixed(2).replace('.', ',')}/h` : '—'} • {emp.monthlyHoursQuota || 160}h/mês
                        </span>
                      </div>
                    )}

                    {emp.contractType === 'TEMPORARIO' && (emp.contractStartDate || emp.contractEndDate) && (
                      <div className={`text-[11px] p-2 rounded-lg border flex items-center justify-between ${
                        isDark ? 'bg-amber-500/10 border-amber-500/20 text-amber-300' : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-[#f89847]" />
                          <span>Vigência:</span>
                        </span>
                        <span className="font-mono font-bold">
                          {formatDateBR(emp.contractStartDate) || '—'} até {formatDateBR(emp.contractEndDate) || '—'}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-0.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#f89642] shrink-0" />
                      <span className={`truncate ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                        Gestor: <strong className={isDark ? 'text-white' : 'text-slate-900'}>
                          {(() => {
                            const manager = employees.find(m => emp.managerIds?.includes(m.id));
                            if (manager) return manager.name;
                            if (emp.roleType === 'gestor' || emp.isRh || emp.roleType === 'rh') return 'Próprio Gestor';
                            return 'Sem gestor';
                          })()}
                        </strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{emp.department}</span>
                    </div>
                    {emp.email && (
                      <div className="flex items-center gap-2">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate text-slate-400">{emp.email}</span>
                      </div>
                    )}
                    {emp.phone && (
                      <div className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate text-slate-400">{emp.phone}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Barra de Ações do Card */}
                <div className={`flex items-center justify-between gap-2 pt-2 border-t ${isDark ? 'border-white/5' : 'border-slate-100'}`}>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleOpenEdit(emp)}
                      className={`p-2 rounded-xl text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                        isDark ? 'bg-white/5 hover:bg-white/10 text-slate-300' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      }`}
                      title="Editar informações cadastrais"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Editar</span>
                    </button>
                  </div>

                  {!isSelf && (
                    <button
                      onClick={() => setDeletingEmployee(emp)}
                      className={`p-2 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                        isDark 
                          ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-400' 
                          : 'bg-rose-50 hover:bg-rose-100 text-rose-600'
                      }`}
                      title="Desativar ou remover colaborador"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Desativar</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* VISUALIZAÇÃO EM TABELA */
        <div className={`rounded-2xl border overflow-hidden overflow-x-auto ${
          isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200'
        }`}>
          <table className="w-full text-left text-xs font-sans border-collapse">
            <thead>
              <tr className={`border-b font-mono uppercase text-[10px] ${
                isDark ? 'bg-[#0b0c10] border-[#252A3A] text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-500'
              }`}>
                <th className="p-3.5">COLABORADOR</th>
                <th className="p-3.5">PAPEL</th>
                <th className="p-3.5">GESTOR RESPONSÁVEL</th>
                <th className="p-3.5">MATRÍCULA</th>
                <th className="p-3.5">CARGO / FUNÇÃO</th>
                <th className="p-3.5">DEPARTAMENTO</th>
                <th className="p-3.5">CONTATO</th>
                <th className="p-3.5 text-right">AÇÕES</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-white/5' : 'divide-slate-200'}`}>
              {filteredEmployees.map(emp => {
                const isSelf = activeEmployee?.id === emp.id;
                return (
                  <tr key={emp.id} className={`transition-colors ${isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}`}>
                    <td className="p-3.5">
                      <div className="flex items-center gap-3">
                        <img 
                          src={emp.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80'} 
                          alt={emp.name} 
                          className="w-8 h-8 rounded-lg object-cover border border-white/10 shrink-0"
                        />
                        <div>
                          <span className="font-bold block text-sm">{emp.name}</span>
                        </div>
                      </div>
                    </td>
                    <td className="p-3.5 font-semibold">
                      {emp.isRh || emp.roleType === 'rh' ? (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          isDark ? 'bg-amber-500/20 text-amber-400 border-amber-500/30' : 'bg-amber-100 text-amber-800 border-amber-300'
                        }`}>
                          RH Admin
                        </span>
                      ) : emp.roleType === 'gestor' || (emp.role || '').toLowerCase().includes('gestor') || (emp.role || '').toLowerCase().includes('gerente') ? (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          isDark ? 'bg-[#f89847]/20 text-[#f89847] border-[#f89847]/30' : 'bg-orange-100 text-orange-800 border-orange-300'
                        }`}>
                          Gestor
                        </span>
                      ) : (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          isDark ? 'bg-slate-500/15 text-slate-300 border-slate-500/20' : 'bg-slate-200 text-slate-700 border-slate-300'
                        }`}>
                          Colaborador
                        </span>
                      )}
                    </td>
                    <td className="p-3.5">
                      {(() => {
                        const manager = employees.find(m => emp.managerIds?.includes(m.id));
                        if (manager) {
                          return (
                            <div className="flex items-center gap-2">
                              <img src={manager.avatar} alt={manager.name} className="w-5 h-5 rounded-full object-cover border border-white/10 shrink-0" />
                              <span className="font-bold text-xs">{manager.name}</span>
                            </div>
                          );
                        }
                        if (emp.roleType === 'gestor' || emp.isRh || emp.roleType === 'rh') {
                          return <span className="text-slate-400 italic text-[11px]">— (Próprio Gestor)</span>;
                        }
                        return <span className="text-slate-400 text-[11px]">Sem gestor direto</span>;
                      })()}
                    </td>
                    <td className="p-3.5 font-mono text-slate-400">{emp.registrationId || 'PNT-1000'}</td>
                    <td className="p-3.5 font-semibold">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span>{emp.role}</span>
                        {emp.contractType === 'PJ' ? (
                          <span className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold border ${
                            isDark
                              ? 'bg-[#9F243C]/20 text-[#F9DE97] border-[#F59242]/30'
                              : 'bg-[#96183c]/10 text-[#96183c] border-[#96183c]/25'
                          }`}>
                            PJ
                          </span>
                        ) : emp.contractType === 'TEMPORARIO' ? (
                          <span className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold border ${
                            isDark ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' : 'bg-amber-100 text-amber-800 border-amber-300'
                          }`} title={emp.contractEndDate ? `Até ${formatDateBR(emp.contractEndDate)}` : undefined}>
                            Temporário
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="p-3.5 text-slate-400">{emp.department}</td>
                    <td className="p-3.5 text-slate-400">{emp.email || emp.phone || '—'}</td>
                    <td className="p-3.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => handleOpenEdit(emp)}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            isDark
                              ? 'hover:bg-white/10 text-slate-400 hover:text-white'
                              : 'hover:bg-slate-200 text-slate-600 hover:text-slate-900'
                          }`}
                          title="Editar"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {!isSelf && (
                          <button
                            onClick={() => setDeletingEmployee(emp)}
                            className="p-1.5 rounded-lg hover:bg-rose-500/20 text-rose-400 transition-colors cursor-pointer"
                            title="Desativar"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL DE EDIÇÃO CADASTRAL */}
      {editingEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs animate-in fade-in">
          <div className={`w-full max-w-lg rounded-3xl border p-6 sm:p-7 shadow-2xl space-y-6 max-h-[92vh] overflow-y-auto ${
            isDark ? 'bg-[#0F1117] border-[#252A3A] text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <div className="flex items-center gap-3">
                <div>
                  <h3 className="font-extrabold text-lg">Editar Colaborador</h3>
                  <span className="text-xs text-slate-400 block">{editingEmployee.name}</span>
                </div>
              </div>
              <button onClick={() => setEditingEmployee(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 text-xs font-semibold">
              <div className="space-y-1.5">
                <label className="text-slate-400">Nome Completo</label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                  className={`w-full px-4 py-2.5 rounded-xl border outline-none ${
                    isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-slate-400">Cargo / Função</label>
                  <input
                    type="text"
                    required
                    value={editForm.role}
                    onChange={e => setEditForm({ ...editForm, role: e.target.value })}
                    className={`w-full px-4 py-2.5 rounded-xl border outline-none ${
                      isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-slate-400">Departamento</label>
                  <input
                    type="text"
                    required
                    value={editForm.department}
                    onChange={e => setEditForm({ ...editForm, department: e.target.value })}
                    className={`w-full px-4 py-2.5 rounded-xl border outline-none ${
                      isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-slate-400">Telefone / Celular</label>
                  <input
                    type="text"
                    value={editForm.phone}
                    onChange={e => setEditForm({ ...editForm, phone: e.target.value })}
                    placeholder="(11) 99999-9999"
                    className={`w-full px-4 py-2.5 rounded-xl border outline-none ${
                      isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-slate-400">Jornada Semanal (Horas)</label>
                  <input
                    type="number"
                    value={editForm.standardHoursPerWeek}
                    onChange={e => setEditForm({ ...editForm, standardHoursPerWeek: Number(e.target.value) })}
                    className={`w-full px-4 py-2.5 rounded-xl border outline-none ${
                      isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
              </div>

              {/* Papel & Gestor Responsável */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-slate-400">Papel / Nível de Acesso</label>
                  <select
                    value={editForm.roleType}
                    onChange={e => setEditForm({ ...editForm, roleType: e.target.value as 'rh' | 'gestor' | 'colaborador' })}
                    className={`w-full px-4 py-2.5 rounded-xl border outline-none cursor-pointer ${
                      isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  >
                    <option value="colaborador">Colaborador (Equipe)</option>
                    <option value="gestor">Gestor de Setor</option>
                    {(editingEmployee.isRh || editingEmployee.roleType === "rh") && (
                      <option value="rh">RH (Administrador Geral)</option>
                    )}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-slate-400">Gestor Responsável Direto</label>
                  <select
                    value={editForm.managerId}
                    onChange={e => setEditForm({ ...editForm, managerId: e.target.value })}
                    className={`w-full px-4 py-2.5 rounded-xl border outline-none cursor-pointer ${
                      isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  >
                    <option value="">Sem gestor direto (Nenhum)</option>
                    {gestoresList
                      .filter(g => g.id !== editingEmployee.id)
                      .map(g => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.role || 'Gestor'})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Regime Contratual e Vigência */}
              <div className="space-y-1.5">
                <label className="text-slate-400">Regime Contratual</label>
                <select
                  value={editForm.contractType}
                  onChange={e => setEditForm({ ...editForm, contractType: e.target.value as 'CLT' | 'PJ' | 'TEMPORARIO' })}
                  className={`w-full px-4 py-2.5 rounded-xl border outline-none cursor-pointer ${
                    isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                >
                  <option value="CLT">CLT Integral (44h)</option>
                  <option value="PJ">PJ / Prestador de Serviços</option>
                  <option value="TEMPORARIO">Temporário</option>
                </select>
              </div>

              {editForm.contractType === 'PJ' && (
                <div className={`p-3.5 rounded-2xl border space-y-3 ${
                  isDark ? 'bg-[#9F243C]/10 border-[#F59242]/30' : 'bg-orange-50/70 border-orange-200'
                }`}>
                  <div className={`flex items-center gap-1.5 text-xs font-bold ${isDark ? 'text-[#F9DE97]' : 'text-[#96183c]'}`}>
                    <DollarSign className="w-4 h-4 text-[#f89847]" />
                    <span>Condições Contratuais do Prestador PJ</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className={`text-[11px] block ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                        Valor da Hora Trabalhada (R$ / h)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editForm.hourlyRate}
                        onChange={e => setEditForm({ ...editForm, hourlyRate: e.target.value })}
                        placeholder="0.00"
                        className={`w-full px-3 py-2 rounded-xl border outline-none ${
                          isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-white border-slate-200 text-slate-900'
                        }`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className={`text-[11px] block ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                        Quantidade de Horas (Horas / mês)
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        value={editForm.monthlyHoursQuota}
                        onChange={e => setEditForm({ ...editForm, monthlyHoursQuota: e.target.value })}
                        placeholder="0"
                        className={`w-full px-3 py-2 rounded-xl border outline-none ${
                          isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-white border-slate-200 text-slate-900'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {editForm.contractType === 'TEMPORARIO' && (
                <div className={`p-3.5 rounded-2xl border space-y-3 ${
                  isDark ? 'bg-amber-500/10 border-amber-500/20' : 'bg-amber-50 border-amber-200'
                }`}>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-400">
                    <Clock className="w-4 h-4 text-[#f89847]" />
                    <span>Vigência do Contrato Temporário</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-400 block">Início do Contrato</label>
                      <input
                        type="date"
                        value={editForm.contractStartDate}
                        onChange={e => setEditForm({ ...editForm, contractStartDate: e.target.value })}
                        className={`w-full px-3 py-2 rounded-xl border outline-none ${
                          isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-white border-slate-200 text-slate-900'
                        }`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-400 block">Término do Contrato</label>
                      <input
                        type="date"
                        value={editForm.contractEndDate}
                        min={editForm.contractStartDate}
                        onChange={e => setEditForm({ ...editForm, contractEndDate: e.target.value })}
                        className={`w-full px-3 py-2 rounded-xl border outline-none ${
                          isDark ? 'bg-[#0b0c10] border-[#252A3A] text-white' : 'bg-white border-slate-200 text-slate-900'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setEditingEmployee(null)}
                  className={`px-4 py-2.5 rounded-xl font-bold cursor-pointer ${
                    isDark ? 'bg-white/5 hover:bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl font-bold text-white cursor-pointer shadow-lg"
                  style={{ background: 'linear-gradient(135deg, #96183c, #f89847)' }}
                >
                  Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE INATIVAÇÃO / EXCLUSÃO */}
      {deletingEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs animate-in fade-in">
          <div className={`w-full max-w-md rounded-3xl border p-6 shadow-2xl space-y-5 ${
            isDark ? 'bg-[#0F1117] border-[#252A3A] text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-500/30 text-rose-400 flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl font-black">Desativar Colaborador?</h3>
              <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                Tem certeza que deseja inativar <strong className="text-white">{deletingEmployee.name}</strong>?
                <br />
                Por conformidade trabalhista, o funcionário deixará de aparecer nas escalas ativas, mas seu histórico de pontos e atestados será <strong>preservado com segurança auditável</strong>.
              </p>
            </div>

            <div className={`p-3.5 rounded-2xl border text-xs space-y-1 ${
              isDark ? 'bg-[#0b0c10] border-white/10 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}>
              <div className="font-bold flex items-center gap-1.5 text-amber-400">
                <ShieldCheck className="w-4 h-4" />
                <span>Soft Delete Seguro</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Matrícula: {deletingEmployee.registrationId || 'PNT-1000'} • Cargo: {deletingEmployee.role}
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeletingEmployee(null)}
                className={`px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? 'bg-white/5 hover:bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDeactivate}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer shadow-lg shadow-rose-950/40"
              >
                Confirmar Desativação
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
