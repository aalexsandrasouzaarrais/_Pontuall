import React, { useEffect, useMemo, useState } from 'react';
import { Check, Search, Users, X } from 'lucide-react';
import { Employee } from '@/types';
import { TeamSubGroup, sanitizeGroupDescription, sanitizeGroupName } from '@/shared/utils/teamGroupUtils';

const COLOR_PRESETS = [
  { id: 'wine', hex: '#9F243C', label: 'Vinho' },
  { id: 'amber', hex: '#D97706', label: 'Âmbar' },
  { id: 'emerald', hex: '#059669', label: 'Esmeralda' },
  { id: 'sky', hex: '#0284C7', label: 'Azul' },
  { id: 'violet', hex: '#7C3AED', label: 'Violeta' },
  { id: 'slate', hex: '#475569', label: 'Neutro' },
];

export interface SubTeamEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  manager: Employee;
  candidateMembers: Employee[];
  editingSubTeam?: TeamSubGroup | null;
  isDark: boolean;
  onSave: (payload: {
    id?: string;
    managerId: string;
    name: string;
    description?: string;
    color?: string;
    memberIds: string[];
  }) => Promise<void> | void;
}

export const SubTeamEditorModal: React.FC<SubTeamEditorModalProps> = ({
  isOpen,
  onClose,
  manager,
  candidateMembers,
  editingSubTeam,
  isDark,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(COLOR_PRESETS[0].hex);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editingSubTeam) {
      setName(editingSubTeam.name || '');
      setDescription(editingSubTeam.description || '');
      setColor(editingSubTeam.color || COLOR_PRESETS[0].hex);
      const validIds = new Set(candidateMembers.map((m) => m.id));
      setSelectedIds((editingSubTeam.memberIds || []).filter((id) => validIds.has(id)));
    } else {
      setName('');
      setDescription('');
      setColor(COLOR_PRESETS[0].hex);
      setSelectedIds([]);
    }
    setSearch('');
  }, [isOpen, editingSubTeam, candidateMembers]);

  const filteredCandidates = useMemo(() => {
    const q = search.toLowerCase().trim();
    const sorted = [...(candidateMembers || [])].sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR')
    );
    if (!q) return sorted;
    return sorted.filter(
      (emp) =>
        (emp.name || '').toLowerCase().includes(q) ||
        (emp.role || '').toLowerCase().includes(q) ||
        (emp.department || '').toLowerCase().includes(q) ||
        (emp.registrationId || '').toLowerCase().includes(q)
    );
  }, [candidateMembers, search]);

  if (!isOpen) return null;

  const toggleMember = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const allFilteredSelected =
    filteredCandidates.length > 0 &&
    filteredCandidates.every((c) => selectedIds.includes(c.id));

  const toggleAllFiltered = () => {
    if (allFilteredSelected) {
      const removeSet = new Set(filteredCandidates.map((c) => c.id));
      setSelectedIds((prev) => prev.filter((id) => !removeSet.has(id)));
    } else {
      setSelectedIds((prev) =>
        Array.from(new Set([...prev, ...filteredCandidates.map((c) => c.id)]))
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = sanitizeGroupName(name);
    if (!cleanName || saving) return;
    setSaving(true);
    try {
      await onSave({
        id: editingSubTeam?.id,
        managerId: manager.id,
        name: cleanName,
        description: sanitizeGroupDescription(description) || undefined,
        color,
        memberIds: selectedIds,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-3xl border shadow-2xl p-6 space-y-4 max-h-[90vh] flex flex-col overflow-hidden ${
          isDark
            ? 'bg-[#151822] border-[#252A3A] text-white'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1">
            <h3 className="text-base font-black tracking-tight flex items-center gap-2">
              <Users className="w-4 h-4 text-[#F59242]" />
              <span>{editingSubTeam ? 'Editar Sub-equipe / Turma' : 'Nova Sub-equipe / Turma'}</span>
            </h3>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Líder: <strong>{manager.name}</strong> • Disponível em filtros, relatórios e templates de escala.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
              isDark ? 'text-slate-400 hover:bg-white/10 hover:text-white' : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto pr-1 flex-1">
          <div className="space-y-1.5">
            <label className={`block text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              Nome da Equipe / Turma *
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Equipe Manhã, Equipe Noite, Turma A 12x36..."
              className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-semibold border outline-none transition-colors ${
                isDark
                  ? 'bg-[#0b0c10] border-[#252A3A] text-white placeholder:text-slate-500 focus:border-[#F59242]'
                  : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-[#9F243C]'
              }`}
            />
          </div>

          <div className="space-y-1.5">
            <label className={`block text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              Descrição (opcional)
            </label>
            <input
              type="text"
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex: Turno das 07h às 16h — atendimento presencial"
              className={`w-full px-3.5 py-2.5 rounded-xl text-xs border outline-none transition-colors ${
                isDark
                  ? 'bg-[#0b0c10] border-[#252A3A] text-white placeholder:text-slate-500 focus:border-[#F59242]'
                  : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-[#9F243C]'
              }`}
            />
          </div>

          <div className="space-y-1.5">
            <label className={`block text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              Cor de Identificação
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_PRESETS.map((preset) => {
                const active = color === preset.hex;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setColor(preset.hex)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                      active
                        ? isDark
                          ? 'border-white text-white bg-white/10'
                          : 'border-slate-900 text-slate-900 bg-slate-100'
                        : isDark
                          ? 'border-white/10 text-slate-400 hover:text-white'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: preset.hex }}
                    />
                    <span>{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className={`block text-[11px] font-bold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                Membros da Equipe ({selectedIds.length}/{candidateMembers.length})
              </label>
              {filteredCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={toggleAllFiltered}
                  className={`text-[11px] font-bold cursor-pointer ${
                    isDark ? 'text-[#F59242] hover:underline' : 'text-[#9F243C] hover:underline'
                  }`}
                >
                  {allFilteredSelected ? 'Limpar visíveis' : 'Selecionar todos'}
                </button>
              )}
            </div>

            {candidateMembers.length > 4 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar colaborador..."
                  className={`w-full pl-8 pr-3 py-2 rounded-xl text-xs border outline-none ${
                    isDark
                      ? 'bg-[#0b0c10] border-[#252A3A] text-white placeholder:text-slate-500'
                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                  }`}
                />
              </div>
            )}

            {candidateMembers.length === 0 ? (
              <div
                className={`p-4 rounded-xl border border-dashed text-center text-xs ${
                  isDark ? 'border-white/10 text-slate-400' : 'border-slate-300 text-slate-500'
                }`}
              >
                Nenhum colaborador liderado vinculado a este gestor ainda.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {filteredCandidates.map((emp) => {
                  const checked = selectedIds.includes(emp.id);
                  return (
                    <button
                      key={emp.id}
                      type="button"
                      onClick={() => toggleMember(emp.id)}
                      className={`w-full p-2.5 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                        checked
                          ? isDark
                            ? 'bg-white/10 border-[#F59242]/60 text-white'
                            : 'bg-rose-50/70 border-[#9F243C]/40 text-slate-900'
                          : isDark
                            ? 'bg-[#0b0c10]/80 border-white/10 text-slate-300 hover:border-white/25'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                            checked
                              ? 'border-transparent text-white'
                              : isDark
                                ? 'border-white/25 bg-black/30'
                                : 'border-slate-300 bg-white'
                          }`}
                          style={checked ? { backgroundColor: color } : undefined}
                        >
                          {checked && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{emp.name}</div>
                          <div className={`text-[10.5px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {emp.role} • {emp.department || 'Geral'}
                            {emp.contractType ? ` • ${emp.contractType}` : ''}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              isDark ? 'bg-white/5 hover:bg-white/10 text-slate-300' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving || !sanitizeGroupName(name)}
            className="px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer disabled:opacity-40 shadow-sm"
            style={{ backgroundColor: color }}
          >
            {saving ? 'Salvando...' : editingSubTeam ? 'Salvar alterações' : 'Criar equipe'}
          </button>
        </div>
      </form>
    </div>
  );
};
