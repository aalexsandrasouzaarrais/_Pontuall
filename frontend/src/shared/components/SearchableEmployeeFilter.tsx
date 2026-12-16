import React, { useMemo, useRef, useState } from 'react';
import { Check, Search, User, Users, X } from 'lucide-react';
import { Employee } from '@/types';

interface SearchableEmployeeFilterProps {
  employees: Employee[];
  selectedEmployeeId: string;
  onChange: (employeeId: string) => void;
  isDark?: boolean;
  label?: string;
  allowAll?: boolean;
  listMaxHeightClass?: string;
}

function normalizeSearchText(value?: string | null): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export const SearchableEmployeeFilter: React.FC<SearchableEmployeeFilterProps> = ({
  employees,
  selectedEmployeeId,
  onChange,
  isDark = true,
  label = 'Colaborador',
  allowAll = true,
  listMaxHeightClass = 'max-h-40',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isSelecting, setIsSelecting] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const sortedEmployees = useMemo(
    () => [...(employees || [])].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR')),
    [employees]
  );

  const selectedEmployee = useMemo(
    () =>
      selectedEmployeeId && selectedEmployeeId !== 'all'
        ? sortedEmployees.find((e) => e.id === selectedEmployeeId) || null
        : null,
    [sortedEmployees, selectedEmployeeId]
  );

  const filteredEmployees = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    if (!q) return sortedEmployees;
    return sortedEmployees.filter((emp) => {
      const haystack = [emp.name, emp.registrationId, emp.department, emp.role, emp.email]
        .map(normalizeSearchText)
        .join(' ');
      return haystack.includes(q);
    });
  }, [sortedEmployees, searchQuery]);

  const showPicker = !selectedEmployee || isSelecting;

  const handleOpenSearch = () => {
    setIsSelecting(true);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
  };

  const handleSelect = (id: string) => {
    onChange(id);
    setIsSelecting(false);
    setSearchQuery('');
  };

  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center justify-between gap-2">
        <label
          className={`block text-xs font-semibold uppercase tracking-wider ${
            isDark ? 'text-slate-300' : 'text-slate-600'
          }`}
        >
          {label}
        </label>
        {allowAll && selectedEmployee && !isSelecting && (
          <button
            type="button"
            onClick={() => handleSelect('all')}
            className={`text-[11px] font-semibold cursor-pointer transition-colors ${
              isDark ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Mostrar todos
          </button>
        )}
      </div>

      {!showPicker && selectedEmployee ? (
        <div
          className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 transition-colors ${
            isDark
              ? 'bg-[#0e0f12] border-[#F59242]/50 text-white'
              : 'bg-amber-50/70 border-[#9F243C]/40 text-slate-900'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                isDark ? 'bg-[#F59242]/20 text-[#F59242]' : 'bg-[#9F243C]/10 text-[#9F243C]'
              }`}
            >
              <User className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold truncate flex items-center gap-1.5">
                <span className="truncate">{selectedEmployee.name}</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded ${
                    isDark ? 'bg-white/10 text-slate-300' : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {selectedEmployee.contractType || 'CLT'}
                </span>
              </div>
              <div className={`text-[10.5px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {selectedEmployee.registrationId ? `Mat. ${selectedEmployee.registrationId} • ` : ''}
                {selectedEmployee.department || 'Geral'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleOpenSearch}
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                isDark
                  ? 'text-[#F59242] hover:bg-white/10'
                  : 'text-[#9F243C] hover:bg-slate-200/60'
              }`}
            >
              Trocar
            </button>
            <button
              type="button"
              onClick={() => handleSelect('all')}
              className={`p-1 rounded-lg cursor-pointer transition-colors ${
                isDark ? 'text-slate-400 hover:text-rose-400 hover:bg-white/10' : 'text-slate-400 hover:text-rose-600 hover:bg-slate-200/60'
              }`}
              title="Limpar filtro de colaborador"
              aria-label="Limpar filtro de colaborador"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`rounded-xl border overflow-hidden ${
            isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-50 border-slate-200'
          }`}
        >
          {/* Barra de pesquisa */}
          <div
            className={`relative flex items-center border-b ${
              isDark ? 'border-[#282a33]' : 'border-slate-200 bg-white'
            }`}
          >
            <Search
              className={`w-3.5 h-3.5 absolute left-3 pointer-events-none ${
                isDark ? 'text-slate-400' : 'text-slate-400'
              }`}
            />
            <input
              ref={inputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar colaborador por nome, matrícula ou setor..."
              className={`w-full pl-8 pr-8 py-2 text-xs bg-transparent outline-none ${
                isDark ? 'text-white placeholder:text-slate-500' : 'text-slate-900 placeholder:text-slate-400'
              }`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className={`p-1 absolute right-2 rounded-md cursor-pointer ${
                  isDark ? 'text-slate-400 hover:text-white' : 'text-slate-400 hover:text-slate-700'
                }`}
                title="Limpar pesquisa"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Lista rolável */}
          <div className={`${listMaxHeightClass} overflow-y-auto divide-y divide-black/5 dark:divide-white/5`}>
            {allowAll && (
              <button
                type="button"
                onClick={() => handleSelect('all')}
                className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  selectedEmployeeId === 'all'
                    ? isDark
                      ? 'bg-[#F59242]/15 text-[#F9DE97] font-bold'
                      : 'bg-[#9F243C]/10 text-[#9F243C] font-bold'
                    : isDark
                      ? 'text-slate-300 hover:bg-white/5'
                      : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span>Todos os colaboradores ({sortedEmployees.length})</span>
                </span>
                {selectedEmployeeId === 'all' && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            )}

            {filteredEmployees.length === 0 ? (
              <div className={`px-3 py-3 text-[11px] text-center ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                Nenhum colaborador encontrado para "{searchQuery.trim()}".
              </div>
            ) : (
              filteredEmployees.map((emp) => {
                const isSelected = selectedEmployeeId === emp.id;
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => handleSelect(emp.id)}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected
                        ? isDark
                          ? 'bg-[#F59242]/15 text-white font-semibold'
                          : 'bg-amber-50 text-slate-900 font-semibold'
                        : isDark
                          ? 'text-slate-200 hover:bg-white/5'
                          : 'text-slate-800 hover:bg-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate flex items-center gap-1.5">
                        <span className="font-medium truncate">{emp.name}</span>
                        <span
                          className={`text-[9.5px] font-mono px-1.5 py-0.2 rounded shrink-0 ${
                            isDark ? 'bg-white/10 text-slate-300' : 'bg-slate-200/80 text-slate-600'
                          }`}
                        >
                          {emp.contractType || 'CLT'}
                        </span>
                      </div>
                      <div className={`text-[10px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        {emp.registrationId ? `Mat. ${emp.registrationId} • ` : ''}
                        {emp.department || 'Geral'}
                        {emp.role ? ` • ${emp.role}` : ''}
                      </div>
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-[#F59242]" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
