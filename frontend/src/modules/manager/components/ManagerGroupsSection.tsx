import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  Filter,
  Layers,
  MessageSquare,
  Palmtree,
  Plus,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AbsenceJustification, Employee, TimeOffRequest } from '@/types';
import { getTodayDateString } from '@/shared/utils/dateUtils';
import {
  ManagerGroupMetaMap,
  TeamSubGroup,
  resolveGroupDisplayName,
  sanitizeGroupDescription,
  sanitizeGroupName,
} from '@/shared/utils/teamGroupUtils';
import {
  ManagerGroupsBuildResult,
  ManagerGroupsStatusFilter,
  ManagerTeamGroup,
  buildAddBackupManagerUpdates,
  buildAssignMembersUpdates,
  buildManagerGroupsCsv,
  buildRemoveMemberFromGroupUpdate,
  buildTransferTeamUpdates,
  filterManagerGroups,
} from '../domain/managerGroupsDomain';
import { SubTeamEditorModal } from './SubTeamEditorModal';

interface ManagerGroupsSectionProps {
  employees: Employee[];
  groupsResult: ManagerGroupsBuildResult;
  requests?: TimeOffRequest[];
  justifications?: AbsenceJustification[];
  searchQuery: string;
  selectedDept: string;
  departments?: string[];
  onSearchChange?: (val: string) => void;
  onDeptChange?: (val: string) => void;
  isDark: boolean;
  groupMetaByManagerId?: ManagerGroupMetaMap;
  subTeams?: TeamSubGroup[];
  usingLocalFallback?: boolean;
  onEditEmployee: (emp: Employee) => void;
  onUpdateEmployee: (updated: Employee) => void;
  onUpdateEmployeesBatch?: (
    updates: Employee[],
    toastInfo?: { title: string; description: string }
  ) => Promise<void> | void;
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

function getInitials(name?: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '—';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const AvatarThumb: React.FC<{ emp: Employee; sizeClass?: string; isDark: boolean }> = ({
  emp,
  sizeClass = 'w-10 h-10',
  isDark,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (emp.avatar && !imgFailed) {
    return (
      <img
        src={emp.avatar}
        alt={emp.name}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-xl object-cover border shrink-0 ${
          isDark ? 'border-white/10' : 'border-slate-200'
        }`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-xl flex items-center justify-center text-xs font-black shrink-0 border ${
        isDark
          ? 'bg-white/10 border-white/10 text-white'
          : 'bg-slate-200 border-slate-300 text-slate-700'
      }`}
    >
      {getInitials(emp.name)}
    </div>
  );
};

export const ManagerGroupsSection: React.FC<ManagerGroupsSectionProps> = ({
  employees,
  groupsResult,
  searchQuery,
  selectedDept,
  departments = [],
  onSearchChange,
  onDeptChange,
  isDark,
  groupMetaByManagerId = {},
  subTeams = [],
  usingLocalFallback = false,
  onEditEmployee,
  onUpdateEmployee,
  onUpdateEmployeesBatch,
  onOpenTeamChat,
  onNavigateToApprovals,
  onSaveGroupMeta,
  onSaveSubTeam,
  onDeleteSubTeam,
}) => {
  const [statusFilter, setStatusFilter] = useState<ManagerGroupsStatusFilter>('all');
  const [expandedManagerIds, setExpandedManagerIds] = useState<Record<string, boolean>>({});
  const [isUnassignedCollapsed, setIsUnassignedCollapsed] = useState(true);
  const [isSubTeamsCollapsed, setIsSubTeamsCollapsed] = useState(true);
  const [dismissedFallbackNotice, setDismissedFallbackNotice] = useState(false);

  // Modal 5: Nomear / Renomear Grupo Principal do Gestor
  const [renameModalGroup, setRenameModalGroup] = useState<ManagerTeamGroup | null>(null);
  const [renameGroupName, setRenameGroupName] = useState('');
  const [renameGroupDesc, setRenameGroupDesc] = useState('');

  // Modal 6: Criar / Editar Sub-equipe (Turma) dentro do Grupo
  const [subTeamModalState, setSubTeamModalState] = useState<{
    manager: Employee;
    members: Employee[];
    editingSubTeam?: TeamSubGroup | null;
  } | null>(null);

  // Modal 1: Adicionar colaboradores em lote ao grupo
  const [addModalManager, setAddModalManager] = useState<Employee | null>(null);
  const [addModalSearch, setAddModalSearch] = useState('');
  const [addModalSelectedIds, setAddModalSelectedIds] = useState<string[]>([]);
  const [addModalMode, setAddModalMode] = useState<'transfer' | 'co_manage'>('transfer');

  // Modal 2: Adicionar co-gestor / backup de férias
  const [backupModalGroup, setBackupModalGroup] = useState<ManagerTeamGroup | null>(null);
  const [backupManagerId, setBackupManagerId] = useState('');
  const [backupMemberIds, setBackupMemberIds] = useState<string[]>([]);

  // Modal 3: Transferir equipe inteira
  const [transferTeamGroup, setTransferTeamGroup] = useState<ManagerTeamGroup | null>(null);
  const [transferTeamTargetId, setTransferTeamTargetId] = useState('');

  // Modal 4: Vincular / Transferir colaborador individual
  const [singleTransferMember, setSingleTransferMember] = useState<{
    member: Employee;
    sourceManagerId?: string;
  } | null>(null);
  const [singleTargetManagerId, setSingleTargetManagerId] = useState('');
  const [singleKeepCurrentAsCoManager, setSingleKeepCurrentAsCoManager] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);

  const allLeaders = useMemo(
    () => groupsResult.groups.map((g) => g.manager),
    [groupsResult.groups]
  );

  const employeeNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const emp of employees || []) {
      map.set(emp.id, emp.name);
    }
    return map;
  }, [employees]);

  const employeeById = useMemo(() => {
    const map = new Map<string, Employee>();
    for (const emp of employees || []) {
      if (emp?.id) map.set(emp.id, emp);
    }
    return map;
  }, [employees]);

  const visibleSubTeams = useMemo(() => {
    const q = String(searchQuery || '').trim().toLowerCase();
    return (subTeams || [])
      .filter((st) => st && st.id && sanitizeGroupName(st.name))
      .map((st) => {
        const manager = employeeById.get(st.managerId);
        const managerDisplay = manager
          ? resolveGroupDisplayName(manager, groupMetaByManagerId)
          : 'Gestor não localizado';
        const managerName = manager?.name || 'Gestor';
        const activeMemberIds = (st.memberIds || []).filter(
          (id) => Boolean(id) && id !== st.managerId && employeeById.has(id)
        );
        const groupForManager = groupsResult.groups.find((g) => g.manager.id === st.managerId);
        const candidateMembers = groupForManager?.members?.length
          ? groupForManager.members
          : (employees || []).filter((e) => e && e.id !== st.managerId);
        return {
          subTeam: { ...st, name: sanitizeGroupName(st.name), memberIds: activeMemberIds },
          manager,
          managerName,
          managerDisplay,
          candidateMembers,
        };
      })
      .filter((entry) => {
        if (!q) return true;
        return (
          entry.subTeam.name.toLowerCase().includes(q) ||
          entry.managerName.toLowerCase().includes(q) ||
          entry.managerDisplay.toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        a.subTeam.name.localeCompare(b.subTeam.name, 'pt-BR', { sensitivity: 'base' })
      );
  }, [subTeams, employeeById, groupMetaByManagerId, groupsResult.groups, employees, searchQuery]);

  const filtered = useMemo(
    () =>
      filterManagerGroups(groupsResult, {
        searchQuery,
        department: selectedDept,
        statusFilter,
      }),
    [groupsResult, searchQuery, selectedDept, statusFilter]
  );

  const allVisibleExpanded = useMemo(() => {
    if (filtered.groups.length === 0) return false;
    return filtered.groups.every((g) => Boolean(expandedManagerIds[g.manager.id]));
  }, [filtered.groups, expandedManagerIds]);

  const applyBatchUpdates = async (
    updates: Employee[],
    toastInfo?: { title: string; description: string }
  ) => {
    if (updates.length === 0) return;
    setIsSubmitting(true);
    try {
      if (onUpdateEmployeesBatch) {
        await onUpdateEmployeesBatch(updates, toastInfo);
      } else {
        for (const emp of updates) {
          onUpdateEmployee(emp);
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleAllCards = () => {
    if (allVisibleExpanded) {
      const next: Record<string, boolean> = { ...expandedManagerIds };
      for (const g of filtered.groups) {
        next[g.manager.id] = false;
      }
      setExpandedManagerIds(next);
    } else {
      const next: Record<string, boolean> = { ...expandedManagerIds };
      for (const g of filtered.groups) {
        next[g.manager.id] = true;
      }
      setExpandedManagerIds(next);
    }
  };

  const handleExportCsv = () => {
    const csv = buildManagerGroupsCsv(filtered.groups, filtered.unassignedEmployees);
    const todayIso = getTodayDateString();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `grupos_por_gestor_${todayIso}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const openAddMembersModal = (manager: Employee) => {
    setAddModalManager(manager);
    setAddModalSearch('');
    setAddModalSelectedIds([]);
    setAddModalMode('transfer');
  };

  const addModalCandidates = useMemo(() => {
    if (!addModalManager) return [];
    const q = addModalSearch.toLowerCase().trim();
    return (employees || [])
      .filter((emp) => {
        if (!emp || emp.id === addModalManager.id) return false;
        const alreadyInGroup = (emp.managerIds || []).includes(addModalManager.id);
        if (alreadyInGroup) return false;
        if (!q) return true;
        return (
          (emp.name || '').toLowerCase().includes(q) ||
          (emp.role || '').toLowerCase().includes(q) ||
          (emp.department || '').toLowerCase().includes(q) ||
          (emp.registrationId || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR'));
  }, [addModalManager, addModalSearch, employees]);

  const handleConfirmAddMembers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addModalManager || addModalSelectedIds.length === 0) return;

    const updates = buildAssignMembersUpdates({
      employees,
      targetManagerId: addModalManager.id,
      memberIds: addModalSelectedIds,
      mode: addModalMode,
    });

    await applyBatchUpdates(updates, {
      title: addModalMode === 'co_manage' ? 'Co-gestão atualizada' : 'Equipe atualizada',
      description:
        addModalMode === 'co_manage'
          ? `${updates.length} colaborador(es) adicionado(s) em co-gestão com ${addModalManager.name}.`
          : `${updates.length} colaborador(es) vinculado(s) a ${addModalManager.name}.`,
    });

    setExpandedManagerIds((prev) => ({ ...prev, [addModalManager.id]: true }));
    setAddModalManager(null);
  };

  const openBackupModal = (group: ManagerTeamGroup) => {
    const otherLeaders = allLeaders.filter((l) => l.id !== group.manager.id);
    setBackupModalGroup(group);
    setBackupManagerId(otherLeaders[0]?.id || '');
    setBackupMemberIds(group.members.map((m) => m.id));
  };

  const handleConfirmBackupManager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backupModalGroup || !backupManagerId || backupMemberIds.length === 0) return;

    const updates = buildAddBackupManagerUpdates({
      employees,
      primaryManagerId: backupModalGroup.manager.id,
      backupManagerId,
      memberIds: backupMemberIds,
    });

    const backupName = employeeNameById.get(backupManagerId) || 'Gestor';
    await applyBatchUpdates(updates, {
      title: 'Co-gestor adicionado',
      description: `${backupName} foi adicionado como backup em ${updates.length} colaborador(es) de ${backupModalGroup.manager.name}.`,
    });
    setBackupModalGroup(null);
  };

  const openTransferTeamModal = (group: ManagerTeamGroup) => {
    const otherLeaders = allLeaders.filter((l) => l.id !== group.manager.id);
    setTransferTeamGroup(group);
    setTransferTeamTargetId(otherLeaders[0]?.id || '');
  };

  const handleConfirmTransferTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTeamGroup || !transferTeamTargetId) return;

    const updates = buildTransferTeamUpdates({
      employees,
      fromManagerId: transferTeamGroup.manager.id,
      toManagerId: transferTeamTargetId,
    });

    const targetName = employeeNameById.get(transferTeamTargetId) || 'Gestor';
    await applyBatchUpdates(updates, {
      title: 'Equipe transferida',
      description: `${updates.length} colaborador(es) transferido(s) de ${transferTeamGroup.manager.name} para ${targetName}.`,
    });
    setExpandedManagerIds((prev) => ({ ...prev, [transferTeamTargetId]: true }));
    setTransferTeamGroup(null);
  };

  const openSingleTransferModal = (member: Employee, sourceManagerId?: string) => {
    const otherLeaders = allLeaders.filter(
      (l) => l.id !== member.id && l.id !== sourceManagerId
    );
    setSingleTransferMember({ member, sourceManagerId });
    setSingleTargetManagerId(otherLeaders[0]?.id || '');
    setSingleKeepCurrentAsCoManager(false);
  };

  const handleConfirmSingleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleTransferMember || !singleTargetManagerId) return;

    const { member } = singleTransferMember;
    const hasExistingManager = (member.managerIds || []).some(
      (id) => id && id !== member.id && allLeaders.some((l) => l.id === id)
    );
    const mode: 'transfer' | 'co_manage' =
      hasExistingManager && singleKeepCurrentAsCoManager ? 'co_manage' : 'transfer';

    const updates = buildAssignMembersUpdates({
      employees,
      targetManagerId: singleTargetManagerId,
      memberIds: [member.id],
      mode,
    });

    const targetName = employeeNameById.get(singleTargetManagerId) || 'Gestor';
    await applyBatchUpdates(updates, {
      title: mode === 'co_manage' ? 'Co-gestor vinculado' : 'Gestor atualizado',
      description:
        mode === 'co_manage'
          ? `${member.name} agora também responde a ${targetName}.`
          : `${member.name} foi vinculado a ${targetName}.`,
    });

    setExpandedManagerIds((prev) => ({ ...prev, [singleTargetManagerId]: true }));
    setSingleTransferMember(null);
  };

  const handleRemoveMemberFromGroup = async (member: Employee, manager: Employee) => {
    const updated = buildRemoveMemberFromGroupUpdate(member, manager.id);
    if (!updated) return;

    await applyBatchUpdates([updated], {
      title: 'Vínculo removido',
      description: `${member.name} foi desvinculado do grupo de ${manager.name}.`,
    });
  };

  const surfaceCardClass = isDark
    ? 'bg-[#151822] border-[#252A3A]'
    : 'bg-white border-slate-200 shadow-xs';
  const subtleBoxClass = isDark
    ? 'bg-[#0b0c10] border-white/10'
    : 'bg-slate-50 border-slate-200';
  const inputClass = isDark
    ? 'bg-[#0b0c10] border-[#252A3A] text-white placeholder-slate-500'
    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400';

  const pillFilters: Array<{
    id: ManagerGroupsStatusFilter;
    label: string;
    count: number;
    highlightAmber?: boolean;
  }> = [
    { id: 'all', label: 'Todos', count: groupsResult.stats.totalGroups },
    { id: 'with_members', label: 'Com equipe', count: groupsResult.stats.groupsWithMembers },
    { id: 'empty', label: 'Sem liderados', count: groupsResult.stats.emptyGroups },
    {
      id: 'unassigned',
      label: 'Sem gestor',
      count: groupsResult.stats.unassignedCount,
      highlightAmber: groupsResult.stats.unassignedCount > 0,
    },
  ];

  const getContractBadge = (emp: Employee) => {
    if (emp.contractType === 'PJ') {
      return (
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
            isDark
              ? 'bg-[#9F243C]/20 text-[#F9DE97] border-[#F59242]/30'
              : 'bg-[#96183c]/10 text-[#96183c] border-[#96183c]/25'
          }`}
        >
          PJ
        </span>
      );
    }
    if (emp.contractType === 'TEMPORARIO') {
      return (
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
            isDark
              ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
              : 'bg-amber-100 text-amber-800 border-amber-300'
          }`}
        >
          Temp
        </span>
      );
    }
    return (
      <span
        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
          isDark
            ? 'bg-blue-500/10 text-blue-400 border-blue-500/20'
            : 'bg-blue-50 text-blue-700 border-blue-200'
        }`}
      >
        CLT
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {usingLocalFallback && !dismissedFallbackNotice && (
        <div
          className={`p-3.5 rounded-2xl border flex items-start justify-between gap-3 text-xs ${
            isDark
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong>Modo local ativo:</strong> A tabela <code className="font-mono">TAB_Grupo_Equipe</code> ainda não foi criada no Supabase, então grupos e sub-equipes estão salvos apenas neste navegador. Execute <code className="font-mono">backend/scripts/20_grupos_equipes.sql</code> no SQL Editor do Supabase para sincronizar entre Gestor e RH.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDismissedFallbackNotice(true)}
            title="Ocultar aviso"
            aria-label="Ocultar aviso de modo local"
            className={`p-1 rounded-lg shrink-0 cursor-pointer transition-colors ${
              isDark ? 'text-amber-300/70 hover:bg-white/10 hover:text-amber-100' : 'text-amber-700/70 hover:bg-amber-200/70 hover:text-amber-950'
            }`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Barra unificada: busca + departamento + ações | pílulas de status */}
      <div className={`p-4 rounded-2xl border space-y-3 ${surfaceCardClass}`}>
        {(onSearchChange || onDeptChange || filtered.groups.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
              {onSearchChange && (
                <div className="relative flex-1 min-w-[200px]">
                  <Search className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${isDark ? 'text-slate-400' : 'text-slate-400'}`} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder="Buscar gestor, grupo, sub-equipe ou colaborador..."
                    className={`w-full pl-10 pr-4 py-2 rounded-xl text-xs font-semibold border outline-none transition-all ${
                      isDark
                        ? 'bg-[#0b0c10] border-[#252A3A] text-white placeholder:text-slate-500 focus:border-[#f89642]'
                        : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-[#96183c]'
                    }`}
                  />
                </div>
              )}

              {onDeptChange && (
                <div className="relative w-full sm:w-52">
                  <Filter className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${isDark ? 'text-slate-400' : 'text-slate-400'}`} />
                  <select
                    value={selectedDept}
                    onChange={(e) => onDeptChange(e.target.value)}
                    className={`w-full pl-10 pr-4 py-2 rounded-xl text-xs font-semibold border outline-none appearance-none cursor-pointer ${
                      isDark
                        ? 'bg-[#0b0c10] border-[#252A3A] text-white focus:border-[#f89642]'
                        : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#96183c]'
                    }`}
                  >
                    <option value="all">Todos os Departamentos</option>
                    {departments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {filtered.groups.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleAllCards}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isDark
                      ? 'border-[#252A3A] bg-[#0b0c10] text-slate-300 hover:bg-white/5 hover:text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {allVisibleExpanded ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" />
                      <span>Recolher todos</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" />
                      <span>Expandir todos</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={handleExportCsv}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  isDark
                    ? 'border-white/15 bg-white/5 text-white hover:bg-white/10'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar CSV</span>
              </button>
            </div>
          </div>
        )}

        <div
          className={`flex flex-wrap items-center justify-between gap-2 ${
            onSearchChange || onDeptChange || filtered.groups.length > 0
              ? `pt-3 border-t ${isDark ? 'border-white/5' : 'border-slate-100'}`
              : ''
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {pillFilters.map((pill) => {
              const isActive = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(pill.id);
                    if (pill.id === 'unassigned') setIsUnassignedCollapsed(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer ${
                    isActive
                      ? 'text-white border-transparent shadow-xs'
                      : pill.highlightAmber
                        ? isDark
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/20'
                          : 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                        : isDark
                          ? 'bg-[#0b0c10] border-[#252A3A] text-slate-300 hover:bg-white/5'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                  style={
                    isActive
                      ? {
                          backgroundColor: 'var(--brand-primary)',
                          color: 'var(--brand-on-primary)',
                        }
                      : undefined
                  }
                >
                  <span>{pill.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      isActive
                        ? 'bg-black/20 text-current'
                        : pill.highlightAmber
                          ? isDark
                            ? 'bg-amber-500/25 text-amber-200'
                            : 'bg-amber-200/80 text-amber-900'
                          : isDark
                            ? 'bg-white/10 text-slate-300'
                            : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>

          {(searchQuery || selectedDept !== 'all' || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                onSearchChange?.('');
                onDeptChange?.('all');
                setStatusFilter('all');
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                isDark
                  ? 'border-white/10 text-slate-300 hover:bg-white/5 hover:text-white'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <X className="w-3.5 h-3.5" />
              <span>Limpar filtros</span>
            </button>
          )}
        </div>
      </div>

      {/* Visão consolidada das Sub-equipes / Turmas criadas (recolhida por padrão) */}
      {visibleSubTeams.length > 0 && (
        <div className={`rounded-2xl border overflow-hidden ${surfaceCardClass}`}>
          <button
            type="button"
            onClick={() => setIsSubTeamsCollapsed((prev) => !prev)}
            className="w-full px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <Layers className="w-4 h-4 text-[#F59242] shrink-0" />
              <h3 className="text-sm font-black tracking-tight">
                Equipes / Turmas criadas ({visibleSubTeams.length})
              </h3>
              {isSubTeamsCollapsed && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {visibleSubTeams.slice(0, 3).map(({ subTeam }) => (
                    <span
                      key={subTeam.id}
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border max-w-[160px] ${
                        isDark
                          ? 'bg-white/5 border-white/10 text-slate-200'
                          : 'bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: subTeam.color || '#9F243C' }}
                      />
                      <span className="truncate">{subTeam.name}</span>
                    </span>
                  ))}
                  {visibleSubTeams.length > 3 && (
                    <span className={`text-[10.5px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      +{visibleSubTeams.length - 3}
                    </span>
                  )}
                </div>
              )}
            </div>
            {isSubTeamsCollapsed ? (
              <ChevronDown className="w-4 h-4 shrink-0 opacity-70" />
            ) : (
              <ChevronUp className="w-4 h-4 shrink-0 opacity-70" />
            )}
          </button>

          {!isSubTeamsCollapsed && (
            <div className={`px-5 pb-4 pt-3 border-t grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 ${isDark ? 'border-white/5' : 'border-slate-100'}`}>
              {visibleSubTeams.map(({ subTeam, manager, managerDisplay, candidateMembers }) => (
                <div
                  key={subTeam.id}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-2.5 ${subtleBoxClass}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: subTeam.color || '#9F243C' }}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold truncate">{subTeam.name}</p>
                      <p className={`text-[10.5px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        {managerDisplay} • {subTeam.memberIds.length}{' '}
                        {subTeam.memberIds.length === 1 ? 'integrante' : 'integrantes'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {onSaveSubTeam && manager && (
                      <button
                        type="button"
                        onClick={() =>
                          setSubTeamModalState({
                            manager,
                            members: candidateMembers,
                            editingSubTeam: subTeam,
                          })
                        }
                        title="Editar sub-equipe"
                        className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                          isDark
                            ? 'text-slate-400 hover:bg-white/10 hover:text-white'
                            : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900'
                        }`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onDeleteSubTeam && (
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Deseja excluir a sub-equipe "${subTeam.name}"?`)) {
                            void onDeleteSubTeam(subTeam.id);
                          }
                        }}
                        title="Excluir sub-equipe"
                        className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                          isDark
                            ? 'text-slate-400 hover:bg-rose-500/15 hover:text-rose-400'
                            : 'text-slate-500 hover:bg-rose-50 hover:text-rose-600'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Bloco de Alerta: Colaboradores sem gestor vinculado */}
      {filtered.unassignedEmployees.length > 0 && (
        <div
          className={`rounded-2xl border overflow-hidden ${
            isDark
              ? 'bg-amber-500/[0.06] border-amber-500/30'
              : 'bg-amber-50 border-amber-300'
          }`}
        >
          <button
            type="button"
            onClick={() => setIsUnassignedCollapsed((prev) => !prev)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                  isDark
                    ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                    : 'bg-amber-100 border-amber-300 text-amber-700'
                }`}
              >
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3
                  className={`text-sm font-black leading-tight ${
                    isDark ? 'text-amber-200' : 'text-amber-900'
                  }`}
                >
                  Sem Gestor Vinculado ({filtered.unassignedEmployees.length})
                </h3>
                <p
                  className={`text-[11px] mt-0.5 ${
                    isDark ? 'text-amber-300/80' : 'text-amber-800/80'
                  }`}
                >
                  Estes colaboradores podem ficar fora das escalas, aprovações e alertas de ponto até serem vinculados a um gestor.
                </p>
              </div>
            </div>
            {isUnassignedCollapsed ? (
              <ChevronDown className="w-4 h-4 shrink-0 opacity-70" />
            ) : (
              <ChevronUp className="w-4 h-4 shrink-0 opacity-70" />
            )}
          </button>

          {!isUnassignedCollapsed && (
            <div className="px-5 pb-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {filtered.unassignedEmployees.map((emp) => (
                <div
                  key={emp.id}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-2.5 ${
                    isDark
                      ? 'bg-[#0b0c10]/80 border-amber-500/20'
                      : 'bg-white border-amber-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AvatarThumb emp={emp} sizeClass="w-9 h-9" isDark={isDark} />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{emp.name}</p>
                      <p className={`text-[10px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        {emp.role} • {emp.department}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openSingleTransferModal(emp)}
                      disabled={allLeaders.length === 0}
                      className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                        isDark
                          ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                          : 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                      }`}
                    >
                      <UserPlus className="w-3 h-3" />
                      <span>Vincular</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditEmployee(emp)}
                      title="Editar cadastro"
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                        isDark
                          ? 'hover:bg-white/10 text-slate-400 hover:text-white'
                          : 'hover:bg-slate-100 text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lista de Grupos por Gestor */}
      {filtered.groups.length === 0 ? (
        statusFilter !== 'unassigned' && (
          <div className={`p-10 rounded-3xl border text-center space-y-2 ${surfaceCardClass}`}>
            <Users className="w-8 h-8 mx-auto opacity-40" />
            <h3 className="text-sm font-bold">Nenhum grupo encontrado</h3>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Ajuste a busca, o departamento ou o filtro de status acima para visualizar os grupos.
            </p>
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
          {filtered.groups.map((group) => {
            const { manager, members, contractBreakdown, departments, operational } = group;
            const isExpanded = Boolean(expandedManagerIds[manager.id]);
            const otherLeaders = allLeaders.filter((l) => l.id !== manager.id);
            const isManagerRh = Boolean(
              manager.isRh || manager.roleType === 'rh' || manager.isMasterManager
            );

            return (
              <div
                key={manager.id}
                className={`rounded-2xl border overflow-hidden transition-all ${surfaceCardClass}`}
              >
                {/* Cabeçalho do Grupo */}
                <div className="p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <AvatarThumb emp={manager} sizeClass="w-12 h-12" isDark={isDark} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 className="font-extrabold text-sm sm:text-base truncate">
                            {group.customName ? group.customName : manager.name}
                          </h4>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${
                              isManagerRh
                                ? isDark
                                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                                  : 'bg-amber-100 text-amber-800 border-amber-300'
                                : isDark
                                  ? 'bg-[#f89847]/20 text-[#f89847] border-[#f89847]/30'
                                  : 'bg-orange-100 text-orange-800 border-orange-300'
                            }`}
                          >
                            {isManagerRh ? 'RH Admin' : 'Gestor'}
                          </span>
                        </div>
                        <p
                          className={`text-xs truncate ${
                            isDark ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          {group.customName
                            ? `Líder: ${manager.name} • ${manager.role} • ${manager.department}`
                            : `${manager.role} • ${manager.department}`}
                        </p>
                        {group.description && (
                          <p
                            className={`text-[11px] truncate mt-0.5 ${
                              isDark ? 'text-slate-400/90' : 'text-slate-500'
                            }`}
                          >
                            {group.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {onSaveGroupMeta && (
                        <button
                          type="button"
                          onClick={() => {
                            setRenameModalGroup(group);
                            setRenameGroupName(group.customName || '');
                            setRenameGroupDesc(group.description || '');
                          }}
                          title={group.customName ? 'Renomear grupo/equipe' : 'Dar nome ao grupo/equipe'}
                          className={`px-2.5 py-2 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                            isDark
                              ? 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <Tag className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">
                            {group.customName ? 'Renomear' : 'Nomear grupo'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedManagerIds((prev) => ({
                            ...prev,
                            [manager.id]: !prev[manager.id],
                          }))
                        }
                        title={isExpanded ? 'Recolher equipe' : 'Expandir equipe'}
                        className={`p-2 rounded-xl border transition-colors cursor-pointer shrink-0 ${
                          isDark
                            ? 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Resumo Numérico + Indicadores Operacionais */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-semibold">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-bold ${
                        isDark
                          ? 'bg-white/5 border-white/10 text-white'
                          : 'bg-slate-100 border-slate-200 text-slate-800'
                      }`}
                    >
                      <Users className="w-3 h-3" />
                      {members.length} {members.length === 1 ? 'liderado' : 'liderados'}
                    </span>

                    {group.subTeams && group.subTeams.length > 0 && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-bold ${
                          isDark
                            ? 'bg-[#F59242]/15 border-[#F59242]/30 text-[#F9DE97]'
                            : 'bg-orange-50 border-orange-200 text-orange-800'
                        }`}
                      >
                        <Layers className="w-3 h-3" />
                        {group.subTeams.length}{' '}
                        {group.subTeams.length === 1 ? 'sub-equipe' : 'sub-equipes'}
                      </span>
                    )}

                    {contractBreakdown.clt > 0 && (
                      <span
                        className={`px-2.5 py-1 rounded-full border ${
                          isDark
                            ? 'bg-white/5 border-white/10 text-white'
                            : 'bg-slate-100 border-slate-200 text-slate-800'
                        }`}
                      >
                        {contractBreakdown.clt} CLT
                      </span>
                    )}
                    {contractBreakdown.pj > 0 && (
                      <span
                        className={`px-2.5 py-1 rounded-full border ${
                          isDark
                            ? 'bg-white/5 border-white/10 text-white'
                            : 'bg-slate-100 border-slate-200 text-slate-800'
                        }`}
                      >
                        {contractBreakdown.pj} PJ
                      </span>
                    )}
                    {contractBreakdown.temporario > 0 && (
                      <span
                        className={`px-2.5 py-1 rounded-full border ${
                          isDark
                            ? 'bg-white/5 border-white/10 text-white'
                            : 'bg-slate-100 border-slate-200 text-slate-800'
                        }`}
                      >
                        {contractBreakdown.temporario} Temp
                      </span>
                    )}

                    {operational.onTimeOffTodayCount > 0 && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-bold ${
                          isDark
                            ? 'bg-white/5 border-white/10 text-white'
                            : 'bg-slate-100 border-slate-200 text-slate-800'
                        }`}
                      >
                        <Palmtree className="w-3 h-3" />
                        {operational.onTimeOffTodayCount} em férias/folga hoje
                      </span>
                    )}

                    {operational.totalPendingCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onNavigateToApprovals?.()}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-bold transition-colors cursor-pointer ${
                          isDark
                            ? 'bg-white/5 border-white/10 text-white hover:bg-white/10'
                            : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                        }`}
                        title="Ir para Aprovações & Faltas"
                      >
                        <AlertTriangle className="w-3 h-3" />
                        {operational.totalPendingCount}{' '}
                        {operational.totalPendingCount === 1 ? 'pendência' : 'pendências'}
                      </button>
                    )}
                  </div>

                  {departments.length > 0 && (
                    <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Setores: <span className={isDark ? 'text-slate-200' : 'text-slate-700'}>{departments.join(' • ')}</span>
                    </p>
                  )}

                  {/* Barra de Ações do Grupo */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => openAddMembersModal(manager)}
                      className="px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 shadow-xs transition-all hover:opacity-95 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--brand-primary)',
                        color: 'var(--brand-on-primary)',
                      }}
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Adicionar</span>
                    </button>

                    {members.length > 0 && otherLeaders.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => openBackupModal(group)}
                          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border inline-flex items-center gap-1 transition-colors cursor-pointer ${
                            isDark
                              ? 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                          title="Adicionar segundo gestor (backup de férias) mantendo o gestor principal"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Co-gestor</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openTransferTeamModal(group)}
                          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border inline-flex items-center gap-1 transition-colors cursor-pointer ${
                            isDark
                              ? 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                          title="Transferir toda a equipe para outro gestor"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          <span>Transferir equipe</span>
                        </button>
                      </>
                    )}

                    {onOpenTeamChat && (
                      <button
                        type="button"
                        onClick={() => onOpenTeamChat(manager, members, group.customName || undefined)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border inline-flex items-center gap-1 transition-colors cursor-pointer ${
                          isDark
                            ? 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                        title="Abrir ou criar grupo no Chat da Equipe com este gestor e seus liderados"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Chat da equipe</span>
                      </button>
                    )}

                    {onSaveSubTeam && members.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSubTeamModalState({
                            manager,
                            members,
                            editingSubTeam: null,
                          })
                        }
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border inline-flex items-center gap-1 transition-colors cursor-pointer ${
                          isDark
                            ? 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                        title="Criar sub-equipe/turma entre os liderados deste gestor (ex.: Manhã, Noite)"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Nova Sub-equipe</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Corpo Expandido: Sub-equipes + Lista de Membros */}
                {isExpanded && (
                  <div
                    className={`border-t px-4 sm:px-5 py-3.5 space-y-3 ${
                      isDark ? 'border-white/5 bg-[#0e1017]/60' : 'border-slate-100 bg-slate-50/70'
                    }`}
                  >
                    {group.subTeams && group.subTeams.length > 0 && (
                      <div className="space-y-1.5">
                        <span
                          className={`block text-[10px] font-bold uppercase tracking-wider ${
                            isDark ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        >
                          Sub-equipes / Turmas ({group.subTeams.length})
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {group.subTeams.map((st) => (
                            <div
                              key={st.id}
                              className={`inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-full border text-[10.5px] font-bold ${
                                isDark
                                  ? 'bg-[#151822] border-white/10 text-slate-200'
                                  : 'bg-white border-slate-200 text-slate-700'
                              }`}
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: st.color || '#9F243C' }}
                              />
                              <span>
                                {st.name} ({st.memberIds.length})
                              </span>
                              {onSaveSubTeam && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSubTeamModalState({
                                      manager,
                                      members,
                                      editingSubTeam: st,
                                    })
                                  }
                                  title="Editar sub-equipe"
                                  className="p-0.5 rounded-full hover:bg-white/15 cursor-pointer opacity-75 hover:opacity-100"
                                >
                                  <Edit3 className="w-2.5 h-2.5" />
                                </button>
                              )}
                              {onDeleteSubTeam && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (window.confirm(`Deseja excluir a sub-equipe "${st.name}"?`)) {
                                      void onDeleteSubTeam(st.id);
                                    }
                                  }}
                                  title="Excluir sub-equipe"
                                  className="p-0.5 rounded-full hover:bg-rose-500/20 hover:text-rose-400 cursor-pointer opacity-75 hover:opacity-100"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {members.length === 0 ? (
                      <div
                        className={`p-4 rounded-xl border border-dashed text-center space-y-2 ${
                          isDark ? 'border-white/10 text-slate-400' : 'border-slate-300 text-slate-500'
                        }`}
                      >
                        <p className="text-xs font-medium">
                          Nenhum colaborador vinculado a este gestor ainda.
                        </p>
                        <button
                          type="button"
                          onClick={() => openAddMembersModal(manager)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 border cursor-pointer ${
                            isDark
                              ? 'border-white/15 bg-white/5 text-white hover:bg-white/10'
                              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                          }`}
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Montar equipe</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {members.map((member) => {
                          const isOnLeaveToday = operational.onTimeOffTodayIds.includes(member.id);
                          const otherManagers = group.backupManagersByMemberId[member.id] || [];
                          const isShared = group.sharedMemberIds.includes(member.id);
                          const isPrimaryHere = (member.managerIds || [])[0] === manager.id;

                          return (
                            <div
                              key={member.id}
                              className={`p-2.5 sm:p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                                isDark
                                  ? 'bg-[#151822] border-white/5 hover:border-white/15'
                                  : 'bg-white border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <AvatarThumb emp={member} sizeClass="w-9 h-9" isDark={isDark} />
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-xs font-bold truncate">
                                      {member.name}
                                    </span>
                                    {getContractBadge(member)}
                                    {isOnLeaveToday && (
                                      <span
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold border ${
                                          isDark
                                            ? 'bg-teal-500/15 border-teal-500/30 text-teal-300'
                                            : 'bg-teal-50 border-teal-300 text-teal-800'
                                        }`}
                                      >
                                        <Palmtree className="w-2.5 h-2.5" />
                                        Férias/Folga hoje
                                      </span>
                                    )}
                                    {isShared && otherManagers.length > 0 && (
                                      <span
                                        title={`Também vinculado a: ${otherManagers
                                          .map((o) => o.name)
                                          .join(', ')}`}
                                        className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold border ${
                                          isDark
                                            ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-300'
                                            : 'bg-indigo-50 border-indigo-200 text-indigo-700'
                                        }`}
                                      >
                                        {isPrimaryHere
                                          ? `+${otherManagers.length} gestor`
                                          : 'Backup'}
                                      </span>
                                    )}
                                  </div>
                                  <p
                                    className={`text-[10.5px] truncate ${
                                      isDark ? 'text-slate-400' : 'text-slate-500'
                                    }`}
                                  >
                                    {member.role} • {member.department}
                                    {member.registrationId ? ` • ${member.registrationId}` : ''}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-1 shrink-0">
                                {otherLeaders.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => openSingleTransferModal(member, manager.id)}
                                    title="Transferir para outro gestor ou adicionar co-gestor"
                                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                      isDark
                                        ? 'hover:bg-white/10 text-slate-400 hover:text-white'
                                        : 'hover:bg-slate-100 text-slate-500 hover:text-slate-900'
                                    }`}
                                  >
                                    <ArrowRightLeft className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onEditEmployee(member)}
                                  title="Editar cadastro"
                                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                    isDark
                                      ? 'hover:bg-white/10 text-slate-400 hover:text-white'
                                      : 'hover:bg-slate-100 text-slate-500 hover:text-slate-900'
                                  }`}
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isSubmitting}
                                  onClick={() => handleRemoveMemberFromGroup(member, manager)}
                                  title="Remover deste grupo"
                                  className={`p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-40 ${
                                    isDark
                                      ? 'hover:bg-rose-500/20 text-slate-400 hover:text-rose-400'
                                      : 'hover:bg-rose-50 text-slate-500 hover:text-rose-600'
                                  }`}
                                >
                                  <UserMinus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL 1: Adicionar Colaboradores ao Grupo (Lote) */}
      {addModalManager && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          onClick={() => setAddModalManager(null)}
        >
          <form
            onSubmit={handleConfirmAddMembers}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-lg rounded-3xl border p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col ${
              isDark ? 'bg-[#0F1117] border-[#252A3A] text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black">Adicionar colaboradores ao grupo</h3>
                <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Gestor destino: <strong>{addModalManager.name}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalManager(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modo: Transferir vs Co-gestão */}
            <div className={`grid grid-cols-2 gap-1.5 p-1 rounded-xl border ${subtleBoxClass}`}>
              <button
                type="button"
                onClick={() => setAddModalMode('transfer')}
                className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  addModalMode === 'transfer'
                    ? 'shadow-xs'
                    : isDark
                      ? 'text-slate-400 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
                style={
                  addModalMode === 'transfer'
                    ? {
                        backgroundColor: 'var(--brand-primary)',
                        color: 'var(--brand-on-primary)',
                      }
                    : undefined
                }
              >
                Transferir para este gestor
              </button>
              <button
                type="button"
                onClick={() => setAddModalMode('co_manage')}
                className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  addModalMode === 'co_manage'
                    ? 'shadow-xs'
                    : isDark
                      ? 'text-slate-400 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
                style={
                  addModalMode === 'co_manage'
                    ? {
                        backgroundColor: 'var(--brand-primary)',
                        color: 'var(--brand-on-primary)',
                      }
                    : undefined
                }
              >
                Manter atual (co-gestão)
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={addModalSearch}
                onChange={(e) => setAddModalSearch(e.target.value)}
                placeholder="Buscar colaborador por nome, cargo ou setor..."
                className={`w-full pl-9 pr-3 py-2.5 rounded-xl text-xs font-semibold border outline-none ${inputClass}`}
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 min-h-[140px] max-h-[300px] pr-1">
              {addModalCandidates.length === 0 ? (
                <p className={`text-xs text-center py-6 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Nenhum colaborador disponível para adicionar.
                </p>
              ) : (
                addModalCandidates.map((cand) => {
                  const checked = addModalSelectedIds.includes(cand.id);
                  const currentManagers = (cand.managerIds || [])
                    .map((id) => employeeNameById.get(id))
                    .filter(Boolean) as string[];

                  return (
                    <label
                      key={cand.id}
                      className={`p-2.5 rounded-xl border flex items-center gap-2.5 cursor-pointer transition-colors ${
                        checked
                          ? isDark
                            ? 'bg-white/10 border-white/25'
                            : 'bg-slate-100 border-slate-400'
                          : isDark
                            ? 'bg-[#0b0c10] border-white/5 hover:border-white/15'
                            : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAddModalSelectedIds((prev) =>
                            prev.includes(cand.id)
                              ? prev.filter((id) => id !== cand.id)
                              : [...prev, cand.id]
                          )
                        }
                        className="w-4 h-4 rounded cursor-pointer"
                      />
                      <AvatarThumb emp={cand} sizeClass="w-8 h-8" isDark={isDark} />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold truncate">{cand.name}</p>
                        <p className={`text-[10px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          {cand.role} • {cand.department}
                          {currentManagers.length > 0
                            ? ` • Atual: ${currentManagers.join(', ')}`
                            : ' • Sem gestor'}
                        </p>
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/10">
              <span className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {addModalSelectedIds.length} selecionado(s)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddModalManager(null)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    isDark ? 'bg-white/5 hover:bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || addModalSelectedIds.length === 0}
                  className="px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--brand-primary)',
                    color: 'var(--brand-on-primary)',
                  }}
                >
                  {isSubmitting ? 'Salvando...' : 'Confirmar vínculo'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 2: Adicionar Co-gestor (Backup de Férias) */}
      {backupModalGroup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          onClick={() => setBackupModalGroup(null)}
        >
          <form
            onSubmit={handleConfirmBackupManager}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col ${
              isDark ? 'bg-[#0F1117] border-[#252A3A] text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black">Adicionar co-gestor (backup)</h3>
                <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Mantém <strong>{backupModalGroup.manager.name}</strong> como gestor principal e adiciona um segundo gestor para cobrir férias/ausências.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBackupModalGroup(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider opacity-75">
                Co-gestor / Backup
              </label>
              <select
                value={backupManagerId}
                onChange={(e) => setBackupManagerId(e.target.value)}
                className={`w-full px-3 py-2.5 rounded-xl text-xs font-semibold border outline-none cursor-pointer ${inputClass}`}
              >
                {allLeaders
                  .filter((l) => l.id !== backupModalGroup.manager.id)
                  .map((leader) => (
                    <option key={leader.id} value={leader.id}>
                      {leader.name} ({leader.role})
                    </option>
                  ))}
              </select>
            </div>

            <div className="space-y-1.5 flex-1 overflow-y-auto max-h-[220px]">
              <label className="text-[11px] font-bold uppercase tracking-wider opacity-75">
                Membros abrangidos ({backupMemberIds.length})
              </label>
              {backupModalGroup.members.map((m) => (
                <label
                  key={m.id}
                  className={`p-2 rounded-xl border flex items-center gap-2.5 cursor-pointer text-xs ${subtleBoxClass}`}
                >
                  <input
                    type="checkbox"
                    checked={backupMemberIds.includes(m.id)}
                    disabled={m.id === backupManagerId}
                    onChange={() =>
                      setBackupMemberIds((prev) =>
                        prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                      )
                    }
                    className="w-4 h-4 rounded cursor-pointer"
                  />
                  <span className="font-semibold truncate">{m.name}</span>
                </label>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setBackupModalGroup(null)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? 'bg-white/5 hover:bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !backupManagerId || backupMemberIds.length === 0}
                className="px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--brand-primary)',
                  color: 'var(--brand-on-primary)',
                }}
              >
                {isSubmitting ? 'Salvando...' : 'Adicionar co-gestor'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 3: Transferir Equipe Inteira */}
      {transferTeamGroup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          onClick={() => setTransferTeamGroup(null)}
        >
          <form
            onSubmit={handleConfirmTransferTeam}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border p-5 sm:p-6 shadow-2xl space-y-4 ${
              isDark ? 'bg-[#0F1117] border-[#252A3A] text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black">Transferir equipe inteira</h3>
                <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Move todos os <strong>{transferTeamGroup.members.length}</strong> colaborador(es) de{' '}
                  <strong>{transferTeamGroup.manager.name}</strong> para o novo gestor selecionado.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTransferTeamGroup(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider opacity-75">
                Novo gestor responsável
              </label>
              <select
                value={transferTeamTargetId}
                onChange={(e) => setTransferTeamTargetId(e.target.value)}
                className={`w-full px-3 py-2.5 rounded-xl text-xs font-semibold border outline-none cursor-pointer ${inputClass}`}
              >
                {allLeaders
                  .filter((l) => l.id !== transferTeamGroup.manager.id)
                  .map((leader) => (
                    <option key={leader.id} value={leader.id}>
                      {leader.name} ({leader.role})
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setTransferTeamGroup(null)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? 'bg-white/5 hover:bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !transferTeamTargetId}
                className="px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--brand-primary)',
                  color: 'var(--brand-on-primary)',
                }}
              >
                {isSubmitting ? 'Transferindo...' : 'Confirmar transferência'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 4: Vincular / Transferir Colaborador Individual */}
      {singleTransferMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          onClick={() => setSingleTransferMember(null)}
        >
          <form
            onSubmit={handleConfirmSingleTransfer}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border p-5 sm:p-6 shadow-2xl space-y-4 ${
              isDark ? 'bg-[#0F1117] border-[#252A3A] text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black">
                  {singleTransferMember.sourceManagerId
                    ? 'Transferir ou co-gerir colaborador'
                    : 'Vincular colaborador a um gestor'}
                </h3>
                <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Colaborador: <strong>{singleTransferMember.member.name}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSingleTransferMember(null)}
                className="p-1 rounded-lg opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider opacity-75">
                Gestor destino
              </label>
              <select
                value={singleTargetManagerId}
                onChange={(e) => setSingleTargetManagerId(e.target.value)}
                className={`w-full px-3 py-2.5 rounded-xl text-xs font-semibold border outline-none cursor-pointer ${inputClass}`}
              >
                {allLeaders
                  .filter(
                    (l) =>
                      l.id !== singleTransferMember.member.id &&
                      l.id !== singleTransferMember.sourceManagerId
                  )
                  .map((leader) => (
                    <option key={leader.id} value={leader.id}>
                      {leader.name} ({leader.role})
                    </option>
                  ))}
              </select>
            </div>

            {(singleTransferMember.member.managerIds || []).some(
              (id) =>
                id &&
                id !== singleTransferMember.member.id &&
                allLeaders.some((l) => l.id === id)
            ) && (
              <label className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs cursor-pointer ${subtleBoxClass}`}>
                <input
                  type="checkbox"
                  checked={singleKeepCurrentAsCoManager}
                  onChange={(e) => setSingleKeepCurrentAsCoManager(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded cursor-pointer"
                />
                <span>Manter gestor atual como co-gestor (backup)</span>
              </label>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setSingleTransferMember(null)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? 'bg-white/5 hover:bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !singleTargetManagerId}
                className="px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--brand-primary)',
                  color: 'var(--brand-on-primary)',
                }}
              >
                {isSubmitting ? 'Salvando...' : 'Salvar vínculo'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 5: Nomear / Renomear Grupo Principal do Gestor */}
      {renameModalGroup && onSaveGroupMeta && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200"
          onClick={() => setRenameModalGroup(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setIsSubmitting(true);
              try {
                await onSaveGroupMeta({
                  managerId: renameModalGroup.manager.id,
                  name: sanitizeGroupName(renameGroupName),
                  description: sanitizeGroupDescription(renameGroupDesc) || undefined,
                });
                setRenameModalGroup(null);
              } finally {
                setIsSubmitting(false);
              }
            }}
            className={`w-full max-w-md rounded-3xl border shadow-2xl p-6 space-y-4 ${
              isDark
                ? 'bg-[#151822] border-[#252A3A] text-white'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-black tracking-tight flex items-center gap-2">
                  <Tag className="w-4 h-4 text-[#F59242]" />
                  <span>Nomear Grupo / Equipe</span>
                </h3>
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Gestor líder: <strong>{renameModalGroup.manager.name}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRenameModalGroup(null)}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  isDark ? 'text-slate-400 hover:bg-white/10 hover:text-white' : 'text-slate-500 hover:bg-slate-100'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className={`block text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  Nome do Grupo / Equipe
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={renameGroupName}
                  onChange={(e) => setRenameGroupName(e.target.value)}
                  placeholder={`Ex: Operação Loja Centro (padrão: Equipe de ${renameModalGroup.manager.name})`}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold border outline-none ${
                    isDark
                      ? 'bg-[#0b0c10] border-[#252A3A] text-white placeholder:text-slate-500 focus:border-[#F59242]'
                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-[#9F243C]'
                  }`}
                />
              </div>

              <div className="space-y-1">
                <label className={`block text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                  Descrição (opcional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={renameGroupDesc}
                  onChange={(e) => setRenameGroupDesc(e.target.value)}
                  placeholder="Ex: Atendimento presencial e suporte regional"
                  className={`w-full px-3.5 py-2.5 rounded-xl text-xs border outline-none ${
                    isDark
                      ? 'bg-[#0b0c10] border-[#252A3A] text-white placeholder:text-slate-500 focus:border-[#F59242]'
                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-[#9F243C]'
                  }`}
                />
              </div>

              <div className={`p-3 rounded-xl border text-[11px] ${subtleBoxClass}`}>
                Prévia nos filtros e relatórios:{' '}
                <strong>
                  {sanitizeGroupName(renameGroupName)
                    ? `${sanitizeGroupName(renameGroupName)} (${renameModalGroup.manager.name})`
                    : `Equipe de ${renameModalGroup.manager.name}`}
                </strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
              {renameModalGroup.customName ? (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={async () => {
                    setIsSubmitting(true);
                    try {
                      await onSaveGroupMeta({
                        managerId: renameModalGroup.manager.id,
                        name: '',
                      });
                      setRenameModalGroup(null);
                    } finally {
                      setIsSubmitting(false);
                    }
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    isDark ? 'text-rose-300 hover:bg-rose-500/15' : 'text-rose-600 hover:bg-rose-50'
                  }`}
                >
                  Remover nome
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRenameModalGroup(null)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    isDark ? 'bg-white/5 hover:bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--brand-primary)',
                    color: 'var(--brand-on-primary)',
                  }}
                >
                  {isSubmitting ? 'Salvando...' : 'Salvar nome'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal 6: Criar / Editar Sub-equipe / Turma */}
      {subTeamModalState && onSaveSubTeam && (
        <SubTeamEditorModal
          isOpen={Boolean(subTeamModalState)}
          onClose={() => setSubTeamModalState(null)}
          manager={subTeamModalState.manager}
          candidateMembers={subTeamModalState.members}
          editingSubTeam={subTeamModalState.editingSubTeam}
          isDark={isDark}
          onSave={onSaveSubTeam}
        />
      )}
    </div>
  );
};
