import { supabase } from '@/shared/services/supabase';
import { safeStorage } from '@/shared/utils/safeStorage';
import {
  ManagerGroupMeta,
  ManagerGroupMetaMap,
  TeamSubGroup,
  sanitizeGroupDescription,
  sanitizeGroupName,
} from '@/shared/utils/teamGroupUtils';

const GROUPS_TABLE = 'TAB_Grupo_Equipe';
const GROUP_MEMBERS_TABLE = 'TAB_Grupo_Equipe_Colaborador';
const CACHE_KEY_PREFIX = 'pontual_manager_groups_v1_';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface StoredGroupsPayload {
  groupMetaByManagerId: ManagerGroupMetaMap;
  subTeams: TeamSubGroup[];
}

export interface CompanyTeamGroupsResult extends StoredGroupsPayload {
  usingLocalFallback: boolean;
}

let hasWarnedMissingTable = false;

function isUuid(value?: string | null): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export function getTeamGroupsCacheKey(companyId?: string | null): string {
  const safe = String(companyId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
  return `${CACHE_KEY_PREFIX}${safe || 'default'}`;
}

function getCacheKey(companyId?: string | null): string {
  return getTeamGroupsCacheKey(companyId);
}

function isMissingGroupTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('tab_grupo_equipe') ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

function warnMissingTableOnce(): void {
  if (hasWarnedMissingTable) return;
  hasWarnedMissingTable = true;
  console.warn(
    '[Grupos/Equipes] Tabela TAB_Grupo_Equipe ainda não criada no Supabase. Usando cache local. Execute backend/scripts/20_grupos_equipes.sql no SQL Editor.'
  );
}

function readLocalCache(companyId?: string | null): StoredGroupsPayload {
  const key = getCacheKey(companyId);
  let raw: string | null = null;
  try {
    if (typeof window !== 'undefined' && 'localStorage' in window && window.localStorage) {
      raw = window.localStorage.getItem(key);
    }
  } catch {
    raw = null;
  }
  if (raw === null) {
    try {
      raw = safeStorage.getItem(key);
    } catch {
      raw = null;
    }
  }
  try {
    if (!raw) return { groupMetaByManagerId: {}, subTeams: [] };
    const parsed = JSON.parse(raw);
    const meta =
      parsed?.groupMetaByManagerId && typeof parsed.groupMetaByManagerId === 'object'
        ? (parsed.groupMetaByManagerId as ManagerGroupMetaMap)
        : {};
    const subTeams = Array.isArray(parsed?.subTeams)
      ? (parsed.subTeams as TeamSubGroup[])
      : [];
    return { groupMetaByManagerId: meta, subTeams };
  } catch {
    return { groupMetaByManagerId: {}, subTeams: [] };
  }
}

function writeLocalCache(companyId: string | null | undefined, payload: StoredGroupsPayload): void {
  const key = getCacheKey(companyId);
  const serialized = JSON.stringify(payload);
  let wroteLocal = false;
  try {
    if (typeof window !== 'undefined' && 'localStorage' in window && window.localStorage) {
      window.localStorage.setItem(key, serialized);
      wroteLocal = true;
    }
    if (typeof window !== 'undefined' && 'sessionStorage' in window && window.sessionStorage) {
      // Remove eventuais cópias por aba para que localStorage seja sempre a fonte única no fallback local
      window.sessionStorage.removeItem(key);
    }
  } catch {
    wroteLocal = false;
  }
  if (!wroteLocal) {
    try {
      safeStorage.setItem(key, serialized);
    } catch {
      // Cache local é melhor esforço
    }
  }
}

function sortSubTeams(subTeams: TeamSubGroup[]): TeamSubGroup[] {
  return [...subTeams].sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR', {
      sensitivity: 'base',
    })
  );
}

function generateLocalSubTeamId(): string {
  return `subteam-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function fetchCompanyTeamGroups(
  companyId?: string | null
): Promise<CompanyTeamGroupsResult> {
  const local = readLocalCache(companyId);

  if (!isUuid(companyId)) {
    return {
      groupMetaByManagerId: local.groupMetaByManagerId,
      subTeams: sortSubTeams(local.subTeams),
      usingLocalFallback: true,
    };
  }

  try {
    const { data: rows, error } = await supabase
      .from(GROUPS_TABLE)
      .select('Idf_Grupo_Equipe, Idf_Empresa, Idf_Gestor, Tpo_Escopo, Nme_Grupo, Des_Grupo, Cod_Cor')
      .eq('Idf_Empresa', companyId);

    if (error) {
      if (isMissingGroupTableError(error)) {
        warnMissingTableOnce();
      } else {
        console.warn('[Grupos/Equipes] Aviso ao consultar TAB_Grupo_Equipe:', error.message);
      }
      return {
        groupMetaByManagerId: local.groupMetaByManagerId,
        subTeams: sortSubTeams(local.subTeams),
        usingLocalFallback: true,
      };
    }

    const groupMetaByManagerId: ManagerGroupMetaMap = {};
    const rawSubTeams: TeamSubGroup[] = [];
    const subTeamIds: string[] = [];

    for (const row of rows || []) {
      const id = String(row.Idf_Grupo_Equipe || '');
      const managerId = String(row.Idf_Gestor || '');
      const name = sanitizeGroupName(row.Nme_Grupo);
      const description = sanitizeGroupDescription(row.Des_Grupo) || null;
      if (!managerId || !name) continue;

      if (row.Tpo_Escopo === 'grupo_gestor') {
        groupMetaByManagerId[managerId] = {
          id,
          managerId,
          name,
          description,
        };
      } else {
        rawSubTeams.push({
          id,
          companyId: String(row.Idf_Empresa || companyId),
          managerId,
          name,
          description,
          color: row.Cod_Cor ? String(row.Cod_Cor) : null,
          memberIds: [],
        });
        if (isUuid(id)) subTeamIds.push(id);
      }
    }

    if (subTeamIds.length > 0) {
      const { data: memberRows, error: memberErr } = await supabase
        .from(GROUP_MEMBERS_TABLE)
        .select('Idf_Grupo_Equipe, Idf_Colaborador')
        .in('Idf_Grupo_Equipe', subTeamIds);

      if (!memberErr && Array.isArray(memberRows)) {
        const membersByGroup = new Map<string, string[]>();
        for (const m of memberRows) {
          const gId = String(m.Idf_Grupo_Equipe || '');
          const cId = String(m.Idf_Colaborador || '');
          if (!gId || !cId) continue;
          const list = membersByGroup.get(gId) || [];
          if (!list.includes(cId)) list.push(cId);
          membersByGroup.set(gId, list);
        }
        for (const st of rawSubTeams) {
          st.memberIds = membersByGroup.get(st.id) || [];
        }
      } else if (memberErr) {
        console.warn(
          '[Grupos/Equipes] Aviso ao consultar membros em TAB_Grupo_Equipe_Colaborador:',
          memberErr.message
        );
      }
    }

    const sorted = sortSubTeams(rawSubTeams);
    writeLocalCache(companyId, { groupMetaByManagerId, subTeams: sorted });
    return {
      groupMetaByManagerId,
      subTeams: sorted,
      usingLocalFallback: false,
    };
  } catch (err: any) {
    console.warn('[Grupos/Equipes] Exceção ao carregar grupos:', err?.message || err);
    return {
      groupMetaByManagerId: local.groupMetaByManagerId,
      subTeams: sortSubTeams(local.subTeams),
      usingLocalFallback: true,
    };
  }
}

export async function saveManagerGroupMeta(params: {
  companyId?: string | null;
  managerId: string;
  name: string;
  description?: string | null;
  updatedById?: string | null;
}): Promise<{
  ok: boolean;
  meta: ManagerGroupMeta | null;
  usingLocalFallback: boolean;
}> {
  const cleanName = sanitizeGroupName(params.name);
  const cleanDesc = sanitizeGroupDescription(params.description) || null;
  const cached = readLocalCache(params.companyId);

  const persistLocal = (meta: ManagerGroupMeta | null) => {
    const nextMetaMap = { ...cached.groupMetaByManagerId };
    if (meta) {
      nextMetaMap[params.managerId] = meta;
    } else {
      delete nextMetaMap[params.managerId];
    }
    writeLocalCache(params.companyId, {
      groupMetaByManagerId: nextMetaMap,
      subTeams: cached.subTeams,
    });
  };

  if (!isUuid(params.companyId) || !isUuid(params.managerId)) {
    const meta = cleanName
      ? {
          id: cached.groupMetaByManagerId[params.managerId]?.id || `local-mgr-group-${params.managerId}`,
          managerId: params.managerId,
          name: cleanName,
          description: cleanDesc,
        }
      : null;
    persistLocal(meta);
    return { ok: true, meta, usingLocalFallback: true };
  }

  try {
    if (!cleanName) {
      const { error } = await supabase
        .from(GROUPS_TABLE)
        .delete()
        .eq('Idf_Empresa', params.companyId)
        .eq('Idf_Gestor', params.managerId)
        .eq('Tpo_Escopo', 'grupo_gestor');

      if (error && !isMissingGroupTableError(error)) {
        console.warn('[Grupos/Equipes] Erro ao remover nome do grupo:', error.message);
      } else if (error) {
        warnMissingTableOnce();
      }
      persistLocal(null);
      return { ok: true, meta: null, usingLocalFallback: Boolean(error) };
    }

    const { data: existing, error: selectErr } = await supabase
      .from(GROUPS_TABLE)
      .select('Idf_Grupo_Equipe')
      .eq('Idf_Empresa', params.companyId)
      .eq('Idf_Gestor', params.managerId)
      .eq('Tpo_Escopo', 'grupo_gestor')
      .maybeSingle();

    if (selectErr) {
      if (isMissingGroupTableError(selectErr)) warnMissingTableOnce();
      const meta: ManagerGroupMeta = {
        id: cached.groupMetaByManagerId[params.managerId]?.id || `local-mgr-group-${params.managerId}`,
        managerId: params.managerId,
        name: cleanName,
        description: cleanDesc,
      };
      persistLocal(meta);
      return { ok: true, meta, usingLocalFallback: true };
    }

    const nowIso = new Date().toISOString();
    const actorUuid = isUuid(params.updatedById) ? params.updatedById : null;

    if (existing?.Idf_Grupo_Equipe) {
      const { error: updErr } = await supabase
        .from(GROUPS_TABLE)
        .update({
          Nme_Grupo: cleanName,
          Des_Grupo: cleanDesc,
          Idf_Criado_Por: actorUuid,
          Dta_Atualizacao: nowIso,
        })
        .eq('Idf_Grupo_Equipe', existing.Idf_Grupo_Equipe);

      if (updErr) {
        console.warn('[Grupos/Equipes] Aviso ao atualizar nome do grupo:', updErr.message);
        const meta: ManagerGroupMeta = {
          id: String(existing.Idf_Grupo_Equipe),
          managerId: params.managerId,
          name: cleanName,
          description: cleanDesc,
        };
        persistLocal(meta);
        return { ok: true, meta, usingLocalFallback: true };
      }

      const meta: ManagerGroupMeta = {
        id: String(existing.Idf_Grupo_Equipe),
        managerId: params.managerId,
        name: cleanName,
        description: cleanDesc,
      };
      persistLocal(meta);
      return { ok: true, meta, usingLocalFallback: false };
    }

    const { data: inserted, error: insErr } = await supabase
      .from(GROUPS_TABLE)
      .insert({
        Idf_Empresa: params.companyId,
        Idf_Gestor: params.managerId,
        Tpo_Escopo: 'grupo_gestor',
        Nme_Grupo: cleanName,
        Des_Grupo: cleanDesc,
        Idf_Criado_Por: actorUuid,
        Dta_Cadastro: nowIso,
        Dta_Atualizacao: nowIso,
      })
      .select('Idf_Grupo_Equipe')
      .maybeSingle();

    if (insErr) {
      if (isMissingGroupTableError(insErr)) warnMissingTableOnce();
      else console.warn('[Grupos/Equipes] Aviso ao inserir nome do grupo:', insErr.message);
      const meta: ManagerGroupMeta = {
        id: `local-mgr-group-${params.managerId}`,
        managerId: params.managerId,
        name: cleanName,
        description: cleanDesc,
      };
      persistLocal(meta);
      return { ok: true, meta, usingLocalFallback: true };
    }

    const meta: ManagerGroupMeta = {
      id: inserted?.Idf_Grupo_Equipe ? String(inserted.Idf_Grupo_Equipe) : undefined,
      managerId: params.managerId,
      name: cleanName,
      description: cleanDesc,
    };
    persistLocal(meta);
    return { ok: true, meta, usingLocalFallback: false };
  } catch (err: any) {
    console.warn('[Grupos/Equipes] Exceção ao salvar nome do grupo:', err?.message || err);
    const meta: ManagerGroupMeta = {
      id: `local-mgr-group-${params.managerId}`,
      managerId: params.managerId,
      name: cleanName,
      description: cleanDesc,
    };
    persistLocal(meta);
    return { ok: true, meta, usingLocalFallback: true };
  }
}

export async function saveTeamSubGroup(params: {
  id?: string;
  companyId?: string | null;
  managerId: string;
  name: string;
  description?: string | null;
  color?: string | null;
  memberIds: string[];
  actorId?: string | null;
}): Promise<{
  ok: boolean;
  subTeam: TeamSubGroup | null;
  usingLocalFallback: boolean;
}> {
  const cleanName = sanitizeGroupName(params.name);
  if (!cleanName) {
    return { ok: false, subTeam: null, usingLocalFallback: false };
  }
  const cleanDesc = sanitizeGroupDescription(params.description) || null;
  const cleanColor = params.color ? String(params.color).trim().slice(0, 20) : null;
  const cleanMembers = Array.from(
    new Set((params.memberIds || []).filter((id) => Boolean(id) && id !== params.managerId))
  );

  const cached = readLocalCache(params.companyId);
  const persistLocal = (subTeam: TeamSubGroup) => {
    const existsIdx = cached.subTeams.findIndex((s) => s.id === subTeam.id);
    const nextList =
      existsIdx >= 0
        ? cached.subTeams.map((s) => (s.id === subTeam.id ? subTeam : s))
        : [...cached.subTeams, subTeam];
    writeLocalCache(params.companyId, {
      groupMetaByManagerId: cached.groupMetaByManagerId,
      subTeams: sortSubTeams(nextList),
    });
  };

  if (!isUuid(params.companyId) || !isUuid(params.managerId)) {
    const subTeam: TeamSubGroup = {
      id: params.id || generateLocalSubTeamId(),
      companyId: params.companyId || undefined,
      managerId: params.managerId,
      name: cleanName,
      description: cleanDesc,
      color: cleanColor,
      memberIds: cleanMembers,
    };
    persistLocal(subTeam);
    return { ok: true, subTeam, usingLocalFallback: true };
  }

  try {
    const nowIso = new Date().toISOString();
    const actorUuid = isUuid(params.actorId) ? params.actorId : null;
    let groupId = params.id && isUuid(params.id) ? params.id : '';

    if (groupId) {
      const { error: updErr } = await supabase
        .from(GROUPS_TABLE)
        .update({
          Nme_Grupo: cleanName,
          Des_Grupo: cleanDesc,
          Cod_Cor: cleanColor,
          Dta_Atualizacao: nowIso,
        })
        .eq('Idf_Grupo_Equipe', groupId)
        .eq('Idf_Empresa', params.companyId);

      if (updErr) {
        if (isMissingGroupTableError(updErr)) warnMissingTableOnce();
        else console.warn('[Grupos/Equipes] Aviso ao atualizar sub-equipe:', updErr.message);
        const fallbackTeam: TeamSubGroup = {
          id: params.id || generateLocalSubTeamId(),
          companyId: params.companyId,
          managerId: params.managerId,
          name: cleanName,
          description: cleanDesc,
          color: cleanColor,
          memberIds: cleanMembers,
        };
        persistLocal(fallbackTeam);
        return { ok: true, subTeam: fallbackTeam, usingLocalFallback: true };
      }
    } else {
      const { data: inserted, error: insErr } = await supabase
        .from(GROUPS_TABLE)
        .insert({
          Idf_Empresa: params.companyId,
          Idf_Gestor: params.managerId,
          Tpo_Escopo: 'subequipe',
          Nme_Grupo: cleanName,
          Des_Grupo: cleanDesc,
          Cod_Cor: cleanColor,
          Idf_Criado_Por: actorUuid,
          Dta_Cadastro: nowIso,
          Dta_Atualizacao: nowIso,
        })
        .select('Idf_Grupo_Equipe')
        .single();

      if (insErr || !inserted?.Idf_Grupo_Equipe) {
        if (isMissingGroupTableError(insErr)) warnMissingTableOnce();
        else if (insErr) console.warn('[Grupos/Equipes] Aviso ao criar sub-equipe:', insErr.message);
        const fallbackTeam: TeamSubGroup = {
          id: params.id || generateLocalSubTeamId(),
          companyId: params.companyId,
          managerId: params.managerId,
          name: cleanName,
          description: cleanDesc,
          color: cleanColor,
          memberIds: cleanMembers,
        };
        persistLocal(fallbackTeam);
        return { ok: true, subTeam: fallbackTeam, usingLocalFallback: true };
      }
      groupId = String(inserted.Idf_Grupo_Equipe);
    }

    // Reconcilia os membros da sub-equipe
    await supabase
      .from(GROUP_MEMBERS_TABLE)
      .delete()
      .eq('Idf_Grupo_Equipe', groupId);

    const uuidMembers = cleanMembers.filter(isUuid);
    if (uuidMembers.length > 0) {
      const { error: memErr } = await supabase.from(GROUP_MEMBERS_TABLE).insert(
        uuidMembers.map((memberId) => ({
          Idf_Grupo_Equipe: groupId,
          Idf_Colaborador: memberId,
          Dta_Vinculo: nowIso,
        }))
      );
      if (memErr) {
        console.warn('[Grupos/Equipes] Aviso ao vincular membros na sub-equipe:', memErr.message);
      }
    }

    const subTeam: TeamSubGroup = {
      id: groupId,
      companyId: params.companyId,
      managerId: params.managerId,
      name: cleanName,
      description: cleanDesc,
      color: cleanColor,
      memberIds: cleanMembers,
    };
    persistLocal(subTeam);
    return { ok: true, subTeam, usingLocalFallback: false };
  } catch (err: any) {
    console.warn('[Grupos/Equipes] Exceção ao salvar sub-equipe:', err?.message || err);
    const fallbackTeam: TeamSubGroup = {
      id: params.id || generateLocalSubTeamId(),
      companyId: params.companyId,
      managerId: params.managerId,
      name: cleanName,
      description: cleanDesc,
      color: cleanColor,
      memberIds: cleanMembers,
    };
    persistLocal(fallbackTeam);
    return { ok: true, subTeam: fallbackTeam, usingLocalFallback: true };
  }
}

export async function deleteTeamSubGroup(params: {
  companyId?: string | null;
  subTeamId: string;
}): Promise<{ ok: boolean; usingLocalFallback: boolean }> {
  const cached = readLocalCache(params.companyId);
  const nextSubTeams = cached.subTeams.filter((s) => s.id !== params.subTeamId);
  writeLocalCache(params.companyId, {
    groupMetaByManagerId: cached.groupMetaByManagerId,
    subTeams: nextSubTeams,
  });

  if (!isUuid(params.companyId) || !isUuid(params.subTeamId)) {
    return { ok: true, usingLocalFallback: true };
  }

  try {
    const { error } = await supabase
      .from(GROUPS_TABLE)
      .delete()
      .eq('Idf_Grupo_Equipe', params.subTeamId)
      .eq('Idf_Empresa', params.companyId);

    if (error) {
      if (isMissingGroupTableError(error)) warnMissingTableOnce();
      else console.warn('[Grupos/Equipes] Aviso ao excluir sub-equipe:', error.message);
      return { ok: true, usingLocalFallback: true };
    }
    return { ok: true, usingLocalFallback: false };
  } catch {
    return { ok: true, usingLocalFallback: true };
  }
}
