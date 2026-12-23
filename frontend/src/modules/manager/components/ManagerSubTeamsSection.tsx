import React, { useMemo, useState } from 'react';
import { AlertTriangle, Edit3, Layers, Plus, Trash2, Users, X } from 'lucide-react';
import { Employee } from '@/types';
import { TeamSubGroup } from '@/shared/utils/teamGroupUtils';
import { SubTeamEditorModal } from './SubTeamEditorModal';

interface ManagerSubTeamsSectionProps {
  manager: Employee;
  employees: Employee[];
  subTeams: TeamSubGroup[];
  isDark: boolean;
  usingLocalFallback?: boolean;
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

export const ManagerSubTeamsSection: React.FC<ManagerSubTeamsSectionProps> = ({
  manager,
  employees,
  subTeams,
  isDark,
  usingLocalFallback = false,
  onSaveSubTeam,
  onDeleteSubTeam,
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<TeamSubGroup | null>(null);
  const [dismissedFallbackNotice, setDismissedFallbackNotice] = useState(false);

  const myMembers = useMemo(
    () =>
      (employees || [])
        .filter((e) => e && e.id !== manager.id)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR')),
    [employees, manager.id]
  );

  const myMemberById = useMemo(
    () => new Map(myMembers.map((m) => [m.id, m])),
    [myMembers]
  );

  const mySubTeams = useMemo(
    () =>
      (subTeams || [])
        .filter((st) => st && st.managerId === manager.id)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR')),
    [subTeams, manager.id]
  );

  const openCreate = () => {
    setEditingTeam(null);
    setIsModalOpen(true);
  };

  const openEdit = (team: TeamSubGroup) => {
    setEditingTeam(team);
    setIsModalOpen(true);
  };

  const handleDelete = async (team: TeamSubGroup) => {
    if (!onDeleteSubTeam) return;
    if (!window.confirm(`Deseja excluir a equipe "${team.name}"? Os colaboradores continuarão vinculados normalmente a você.`)) {
      return;
    }
    await onDeleteSubTeam(team.id);
  };

  return (
    <div className="space-y-4">
      <div
        className={`p-4 sm:p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200 shadow-sm'
        }`}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#F59242]" />
            <h2 className="text-sm sm:text-base font-black tracking-tight">
              Minhas Equipes / Turmas
            </h2>
          </div>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Divida seus liderados em turmas (ex.: <strong>Equipe Manhã</strong>, <strong>Equipe Noite</strong>, <strong>Turma A 12x36</strong>) para aplicar <strong>Templates de Escala</strong> com 1 clique e filtrar relatórios.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          disabled={!onSaveSubTeam}
          className="px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer shrink-0 disabled:opacity-40"
          style={{
            backgroundColor: 'var(--brand-primary)',
            color: 'var(--brand-on-primary)',
          }}
        >
          <Plus className="w-4 h-4" />
          <span>Nova Equipe</span>
        </button>
      </div>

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
              <strong>Modo local ativo:</strong> A tabela <code className="font-mono">TAB_Grupo_Equipe</code> ainda não foi criada no Supabase, então as equipes estão salvas apenas neste navegador. Execute <code className="font-mono">backend/scripts/20_grupos_equipes.sql</code> no SQL Editor do Supabase para sincronizar entre Gestor e RH.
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

      {mySubTeams.length === 0 ? (
        <div
          className={`p-10 rounded-3xl border border-dashed text-center space-y-3 ${
            isDark ? 'bg-[#151822] border-white/15 text-slate-300' : 'bg-white border-slate-300 text-slate-600'
          }`}
        >
          <Users className="w-8 h-8 mx-auto opacity-40" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold">Nenhuma sub-equipe criada ainda</h3>
            <p className={`text-xs max-w-md mx-auto ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Crie turmas como &ldquo;Equipe Manhã&rdquo; e &ldquo;Equipe Noite&rdquo; para agilizar o preenchimento da grade usando os Templates de Escala e facilitar suas análises.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            disabled={!onSaveSubTeam}
            className={`px-4 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
              isDark
                ? 'border-white/15 bg-white/5 text-white hover:bg-white/10'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Criar primeira equipe</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {mySubTeams.map((team) => {
            const members = (team.memberIds || [])
              .map((id) => myMemberById.get(id))
              .filter((e): e is Employee => Boolean(e));
            const accentColor = team.color || '#9F243C';

            return (
              <div
                key={team.id}
                className={`p-5 rounded-2xl border flex flex-col justify-between gap-4 ${
                  isDark ? 'bg-[#151822] border-[#252A3A]' : 'bg-white border-slate-200 shadow-sm'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: accentColor }}
                      />
                      <div className="min-w-0">
                        <h3 className="text-sm font-black truncate">{team.name}</h3>
                        {team.description && (
                          <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {team.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(team)}
                        title="Editar equipe"
                        className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                          isDark ? 'text-slate-400 hover:bg-white/10 hover:text-white' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {onDeleteSubTeam && (
                        <button
                          type="button"
                          onClick={() => handleDelete(team)}
                          title="Excluir equipe"
                          className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                            isDark ? 'text-slate-400 hover:bg-rose-500/15 hover:text-rose-400' : 'text-slate-500 hover:bg-rose-50 hover:text-rose-600'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-bold border ${
                        isDark
                          ? 'bg-white/5 border-white/10 text-slate-200'
                          : 'bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      <Users className="w-3 h-3" />
                      {members.length} {members.length === 1 ? 'integrante' : 'integrantes'}
                    </span>
                  </div>

                  {members.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {members.slice(0, 6).map((m) => (
                        <span
                          key={m.id}
                          className={`px-2 py-0.5 rounded-lg text-[10.5px] font-medium border truncate max-w-[160px] ${
                            isDark
                              ? 'bg-[#0b0c10] border-white/10 text-slate-300'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          {m.name}
                        </span>
                      ))}
                      {members.length > 6 && (
                        <span className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          +{members.length - 6} mais
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className={`text-[11px] italic ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                      Nenhum integrante selecionado. Clique em editar para vincular membros.
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {onSaveSubTeam && (
        <SubTeamEditorModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setEditingTeam(null);
          }}
          manager={manager}
          candidateMembers={myMembers}
          editingSubTeam={editingTeam}
          isDark={isDark}
          onSave={onSaveSubTeam}
        />
      )}
    </div>
  );
};
