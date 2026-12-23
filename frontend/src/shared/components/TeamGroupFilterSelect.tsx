import React, { useMemo } from 'react';
import { TeamGroupFilterOption } from '@/shared/utils/teamGroupUtils';

interface TeamGroupFilterSelectProps {
  value: string;
  onChange: (nextValue: string) => void;
  options: TeamGroupFilterOption[];
  isDark: boolean;
  allLabel?: string;
  className?: string;
  ariaLabel?: string;
  showCounts?: boolean;
}

export const TeamGroupFilterSelect: React.FC<TeamGroupFilterSelectProps> = ({
  value,
  onChange,
  options,
  isDark,
  allLabel = 'Todos os Grupos / Equipes',
  className = '',
  ariaLabel = 'Filtrar por grupo ou equipe',
  showCounts = true,
}) => {
  const { managerOptions, subTeamOptions, unassignedOptions } = useMemo(() => {
    const managers: TeamGroupFilterOption[] = [];
    const subTeams: TeamGroupFilterOption[] = [];
    const unassigned: TeamGroupFilterOption[] = [];
    for (const opt of options || []) {
      if (opt.kind === 'manager') managers.push(opt);
      else if (opt.kind === 'subteam') subTeams.push(opt);
      else unassigned.push(opt);
    }
    return {
      managerOptions: managers,
      subTeamOptions: subTeams,
      unassignedOptions: unassigned,
    };
  }, [options]);

  if (!options || options.length === 0) {
    return null;
  }

  const formatLabel = (opt: TeamGroupFilterOption) =>
    showCounts ? `${opt.label} (${opt.memberCount})` : opt.label;

  const optionBgClass = isDark
    ? 'bg-[#0e0f12] text-white'
    : 'bg-white text-slate-900';

  const hasBothKinds = managerOptions.length > 0 && subTeamOptions.length > 0;

  return (
    <select
      aria-label={ariaLabel}
      value={value || 'all'}
      onChange={(e) => onChange(e.target.value)}
      className={
        className ||
        `max-w-full truncate px-3 py-2 rounded-xl text-xs font-semibold border outline-none cursor-pointer transition-colors ${
          isDark
            ? 'bg-[#0e0f12] border-[#282a33] text-slate-200 focus:border-[#F59242]'
            : 'bg-slate-50 border-slate-200 text-slate-800 focus:border-[#9F243C]'
        }`
      }
      style={{ colorScheme: isDark ? 'dark' : 'light' }}
    >
      <option value="all" className={optionBgClass}>
        {allLabel}
      </option>

      {hasBothKinds ? (
        <>
          <optgroup label="Grupos por Gestor" className={optionBgClass}>
            {managerOptions.map((opt) => (
              <option key={opt.value} value={opt.value} className={optionBgClass}>
                {formatLabel(opt)}
              </option>
            ))}
          </optgroup>
          <optgroup label="Sub-equipes / Turmas" className={optionBgClass}>
            {subTeamOptions.map((opt) => (
              <option key={opt.value} value={opt.value} className={optionBgClass}>
                {formatLabel(opt)}
              </option>
            ))}
          </optgroup>
        </>
      ) : (
        <>
          {managerOptions.map((opt) => (
            <option key={opt.value} value={opt.value} className={optionBgClass}>
              {formatLabel(opt)}
            </option>
          ))}
          {subTeamOptions.map((opt) => (
            <option key={opt.value} value={opt.value} className={optionBgClass}>
              {formatLabel(opt)}
            </option>
          ))}
        </>
      )}

      {unassignedOptions.map((opt) => (
        <option key={opt.value} value={opt.value} className={optionBgClass}>
          {formatLabel(opt)}
        </option>
      ))}
    </select>
  );
};
