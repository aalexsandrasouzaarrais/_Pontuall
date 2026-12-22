import { supabase } from '@/shared/services/supabase';
import { safeStorage } from '@/shared/utils/safeStorage';
import { validateUploadFile, validateUploadMagicBytes } from '@/shared/utils/security';
import { BrandingSource, CompanyBrandingConfig, ManagerLinkCandidate } from '../types/branding';
import {
  DEFAULT_PONTUAL_BRANDING,
  resolveEffectiveBranding,
  sanitizeBrandingConfig,
  selectEffectiveManagerTeamBranding,
} from '../domain/brandingDomain';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BRANDING_TABLE = 'TAB_Colaborador_Branding';
const TEAM_BRANDING_TABLE = 'TAB_Empresa_Branding';
const MANAGER_TEAM_BRANDING_TABLE = 'TAB_Equipe_Branding';
const LAST_USER_KEY = 'pontual_last_branding_user';

function isValidUuid(value?: string | null): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function getBrandingStorageKey(userId?: string | null): string {
  const clean = String(userId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `pontual_branding_user_${clean}`;
}

export function getTeamBrandingStorageKey(companyId?: string | null): string {
  const clean = String(companyId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `pontual_branding_company_${clean}`;
}

export function getManagerTeamBrandingStorageKey(managerId?: string | null): string {
  const clean = String(managerId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `pontual_branding_manager_team_${clean}`;
}

export function getUserInheritedManagerBrandingStorageKey(userId?: string | null): string {
  const clean = String(userId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `pontual_branding_inherited_team_${clean}`;
}

export function loadCachedManagerTeamBranding(
  managerId?: string | null
): CompanyBrandingConfig | null {
  if (!managerId) return null;
  try {
    const raw = safeStorage.getItem(getManagerTeamBrandingStorageKey(managerId));
    if (!raw) return null;
    const sanitized = sanitizeBrandingConfig(JSON.parse(raw));
    return { ...sanitized, managerId };
  } catch {
    return null;
  }
}

export function saveCachedManagerTeamBranding(
  managerId: string | null | undefined,
  config: CompanyBrandingConfig
): void {
  if (!managerId) return;
  try {
    const sanitized = sanitizeBrandingConfig({ ...config, managerId });
    safeStorage.setItem(getManagerTeamBrandingStorageKey(managerId), JSON.stringify(sanitized));
  } catch {
    // Ignora falhas de quota do storage
  }
}

export function clearCachedManagerTeamBranding(managerId?: string | null): void {
  if (!managerId) return;
  try {
    safeStorage.removeItem(getManagerTeamBrandingStorageKey(managerId));
  } catch {
    // Ignora falhas de storage
  }
}

export function loadCachedUserInheritedManagerBranding(
  userId?: string | null
): CompanyBrandingConfig | null {
  if (!userId) return null;
  try {
    const raw = safeStorage.getItem(getUserInheritedManagerBrandingStorageKey(userId));
    if (!raw) return null;
    return sanitizeBrandingConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveCachedUserInheritedManagerBranding(
  userId: string | null | undefined,
  config: CompanyBrandingConfig
): void {
  if (!userId) return;
  try {
    safeStorage.setItem(
      getUserInheritedManagerBrandingStorageKey(userId),
      JSON.stringify(sanitizeBrandingConfig(config))
    );
  } catch {
    // Ignora falhas de quota do storage
  }
}

export function clearCachedUserInheritedManagerBranding(userId?: string | null): void {
  if (!userId) return;
  try {
    safeStorage.removeItem(getUserInheritedManagerBrandingStorageKey(userId));
  } catch {
    // Ignora falhas de storage
  }
}

export function loadCachedTeamBranding(companyId?: string | null): CompanyBrandingConfig | null {
  if (!companyId) return null;
  try {
    const raw = safeStorage.getItem(getTeamBrandingStorageKey(companyId));
    if (!raw) return null;
    return sanitizeBrandingConfig(JSON.parse(raw), companyId);
  } catch {
    return null;
  }
}

export function saveCachedTeamBranding(
  companyId: string | null | undefined,
  config: CompanyBrandingConfig
): void {
  if (!companyId) return;
  try {
    safeStorage.setItem(
      getTeamBrandingStorageKey(companyId),
      JSON.stringify(sanitizeBrandingConfig(config, companyId))
    );
  } catch {
    // Ignora falhas de quota do storage
  }
}

export function clearCachedTeamBranding(companyId?: string | null): void {
  if (!companyId) return;
  try {
    safeStorage.removeItem(getTeamBrandingStorageKey(companyId));
  } catch {
    // Ignora falhas de storage
  }
}

export function loadCachedCompanyBranding(userId?: string | null): CompanyBrandingConfig | null {
  try {
    const resolvedUser = userId || safeStorage.getItem(LAST_USER_KEY);
    if (!resolvedUser) return null;
    const raw = safeStorage.getItem(getBrandingStorageKey(resolvedUser));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return sanitizeBrandingConfig(parsed, resolvedUser);
  } catch {
    return null;
  }
}

export function saveCachedCompanyBranding(
  userId: string | null | undefined,
  config: CompanyBrandingConfig
): void {
  try {
    const cleanUser = userId || config.companyId || 'default';
    safeStorage.setItem(LAST_USER_KEY, cleanUser);
    safeStorage.setItem(
      getBrandingStorageKey(cleanUser),
      JSON.stringify(sanitizeBrandingConfig(config, cleanUser))
    );
  } catch {
    // Ignora falhas de quota do storage
  }
}

export function clearCachedCompanyBranding(userId?: string | null): void {
  try {
    const cleanUser = userId || safeStorage.getItem(LAST_USER_KEY) || 'default';
    safeStorage.removeItem(getBrandingStorageKey(cleanUser));
  } catch {
    // Ignora falhas de storage
  }
}

function mapDbRowToBranding(row: any, scopeId: string, managerId?: string): CompanyBrandingConfig {
  const rawPalette =
    row?.Des_Paleta_Json && typeof row.Des_Paleta_Json === 'object'
      ? row.Des_Paleta_Json
      : {};
  return sanitizeBrandingConfig(
    {
      companyId: scopeId,
      ...(managerId ? { managerId } : {}),
      presetId: row?.Cod_Tema_Preset || null,
      appName: row?.Nme_App_Custom || 'Pontual',
      palette: rawPalette,
      logoLightUrl: row?.Des_Logo_Claro_Url || null,
      logoDarkUrl: row?.Des_Logo_Escuro_Url || null,
      faviconUrl: row?.Des_Favicon_Url || null,
      fontFamily: row?.Nme_Fonte || 'default',
      updatedAt: row?.Dta_Atualizacao || undefined,
    },
    scopeId
  );
}

export async function fetchCompanyBrandingSupabase(
  userId?: string | null
): Promise<CompanyBrandingConfig | null> {
  const cached = loadCachedCompanyBranding(userId);
  if (!isValidUuid(userId)) {
    return cached;
  }

  try {
    const { data, error } = await supabase
      .from(BRANDING_TABLE)
      .select(
        'Idf_Colaborador, Nme_App_Custom, Cod_Tema_Preset, Des_Paleta_Json, Des_Logo_Claro_Url, Des_Logo_Escuro_Url, Des_Favicon_Url, Nme_Fonte, Dta_Atualizacao'
      )
      .eq('Idf_Colaborador', userId)
      .maybeSingle();

    if (error) {
      return cached;
    }

    if (!data) {
      clearCachedCompanyBranding(userId);
      return null;
    }

    const mapped = mapDbRowToBranding(data, userId);
    saveCachedCompanyBranding(userId, mapped);
    return mapped;
  } catch {
    return cached;
  }
}

export async function saveCompanyBrandingSupabase(params: {
  companyId?: string | null;
  config: CompanyBrandingConfig;
  updatedById?: string | null;
}): Promise<{
  ok: boolean;
  persistedToDb: boolean;
  config: CompanyBrandingConfig;
  warning?: string;
}> {
  const userId = params.updatedById || params.companyId || null;
  const sanitized = sanitizeBrandingConfig(params.config, userId || undefined);
  const nowIso = new Date().toISOString();
  const withTimestamp: CompanyBrandingConfig = { ...sanitized, updatedAt: nowIso };

  saveCachedCompanyBranding(userId, withTimestamp);

  if (!isValidUuid(userId)) {
    return {
      ok: true,
      persistedToDb: false,
      config: withTimestamp,
    };
  }

  try {
    const { error } = await supabase.from(BRANDING_TABLE).upsert(
      {
        Idf_Colaborador: userId,
        Nme_App_Custom: withTimestamp.appName,
        Cod_Tema_Preset: withTimestamp.presetId,
        Des_Paleta_Json: withTimestamp.palette,
        Des_Logo_Claro_Url: withTimestamp.logoLightUrl,
        Des_Logo_Escuro_Url: withTimestamp.logoDarkUrl,
        Des_Favicon_Url: withTimestamp.faviconUrl,
        Nme_Fonte: withTimestamp.fontFamily,
        Dta_Atualizacao: nowIso,
      },
      { onConflict: 'Idf_Colaborador' }
    );

    if (error) {
      console.warn('[branding] Falha ao sincronizar com Supabase:', error.message);
      return {
        ok: true,
        persistedToDb: false,
        config: withTimestamp,
        warning:
          'Salvo neste navegador. Para sincronizar em outros dispositivos, rode o SQL 17_white_label_branding.sql atualizado no Supabase.',
      };
    }

    return {
      ok: true,
      persistedToDb: true,
      config: withTimestamp,
    };
  } catch {
    return {
      ok: true,
      persistedToDb: false,
      config: withTimestamp,
      warning: 'Personalização salva localmente. Não foi possível sincronizar com o banco agora.',
    };
  }
}

export async function resetCompanyBrandingSupabase(
  userId?: string | null
): Promise<{ ok: boolean; persistedToDb: boolean; config: CompanyBrandingConfig }> {
  clearCachedCompanyBranding(userId);
  const defaultConfig: CompanyBrandingConfig = {
    ...DEFAULT_PONTUAL_BRANDING,
    ...(userId ? { companyId: userId } : {}),
  };

  if (!isValidUuid(userId)) {
    return { ok: true, persistedToDb: false, config: defaultConfig };
  }

  try {
    const { error } = await supabase
      .from(BRANDING_TABLE)
      .delete()
      .eq('Idf_Colaborador', userId);

    return {
      ok: true,
      persistedToDb: !error,
      config: defaultConfig,
    };
  } catch {
    return { ok: true, persistedToDb: false, config: defaultConfig };
  }
}

export async function fetchTeamBrandingSupabase(
  companyId?: string | null
): Promise<CompanyBrandingConfig | null> {
  const cached = loadCachedTeamBranding(companyId);
  if (!isValidUuid(companyId)) {
    return cached;
  }

  try {
    const { data, error } = await supabase
      .from(TEAM_BRANDING_TABLE)
      .select(
        'Idf_Empresa, Nme_App_Custom, Cod_Tema_Preset, Des_Paleta_Json, Des_Logo_Claro_Url, Des_Logo_Escuro_Url, Des_Favicon_Url, Nme_Fonte, Dta_Atualizacao'
      )
      .eq('Idf_Empresa', companyId)
      .maybeSingle();

    if (error) {
      return cached;
    }

    if (!data) {
      clearCachedTeamBranding(companyId);
      return null;
    }

    const mapped = mapDbRowToBranding(data, companyId);
    saveCachedTeamBranding(companyId, mapped);
    return mapped;
  } catch {
    return cached;
  }
}

export async function saveTeamBrandingSupabase(params: {
  companyId?: string | null;
  updatedByUserId?: string | null;
  config: CompanyBrandingConfig;
  overwriteIndividualOverrides?: boolean;
}): Promise<{
  ok: boolean;
  persistedToDb: boolean;
  config: CompanyBrandingConfig;
  overridesCleared?: number;
  warning?: string;
}> {
  const { companyId, updatedByUserId, overwriteIndividualOverrides = false } = params;
  const sanitized = sanitizeBrandingConfig(params.config, companyId || undefined);
  const nowIso = new Date().toISOString();
  const withTimestamp: CompanyBrandingConfig = { ...sanitized, updatedAt: nowIso };

  saveCachedTeamBranding(companyId, withTimestamp);
  // Limpa o override local do próprio RH para que ele herde imediatamente o tema da equipe
  if (updatedByUserId) {
    clearCachedCompanyBranding(updatedByUserId);
  }

  if (!isValidUuid(companyId)) {
    return {
      ok: true,
      persistedToDb: false,
      config: withTimestamp,
      warning:
        'Empresa local/demo sem UUID válido. Tema salvo apenas neste navegador para visualização.',
    };
  }

  try {
    const { error } = await supabase.from(TEAM_BRANDING_TABLE).upsert(
      {
        Idf_Empresa: companyId,
        Nme_App_Custom: withTimestamp.appName,
        Cod_Tema_Preset: withTimestamp.presetId,
        Des_Paleta_Json: withTimestamp.palette,
        Des_Logo_Claro_Url: withTimestamp.logoLightUrl,
        Des_Logo_Escuro_Url: withTimestamp.logoDarkUrl,
        Des_Favicon_Url: withTimestamp.faviconUrl,
        Nme_Fonte: withTimestamp.fontFamily,
        Idf_Atualizado_Por: isValidUuid(updatedByUserId) ? updatedByUserId : null,
        Dta_Atualizacao: nowIso,
      },
      { onConflict: 'Idf_Empresa' }
    );

    if (error) {
      console.warn('[branding] Falha ao salvar tema da empresa no Supabase:', error.message);
      return {
        ok: true,
        persistedToDb: false,
        config: withTimestamp,
        warning:
          'Salvo neste navegador. Para aplicar para toda a equipe em todos os dispositivos, execute o SQL 18_empresa_branding.sql no Supabase.',
      };
    }

    let overridesCleared = 0;

    if (overwriteIndividualOverrides) {
      const { data: teamRows, error: teamErr } = await supabase
        .from('TAB_Colaborador')
        .select('Idf_Colaborador')
        .eq('Idf_Empresa', companyId);

      if (!teamErr && Array.isArray(teamRows) && teamRows.length > 0) {
        const ids = teamRows
          .map((row: any) => row?.Idf_Colaborador)
          .filter((id: unknown): id is string => isValidUuid(id as string));

        if (ids.length > 0) {
          const { error: delErr } = await supabase
            .from(BRANDING_TABLE)
            .delete()
            .in('Idf_Colaborador', ids);
          if (!delErr) {
            overridesCleared = ids.length;
          }

          // Também limpa temas de equipe de gestores da empresa (ignora caso migração 19 ainda não tenha sido executada)
          try {
            await supabase
              .from(MANAGER_TEAM_BRANDING_TABLE)
              .delete()
              .in('Idf_Gestor', ids);
          } catch {
            // Ignora ausência opcional da tabela TAB_Equipe_Branding
          }
        }
      }
    } else if (isValidUuid(updatedByUserId)) {
      // Remove apenas o override do próprio RH para que ele já visualize exatamente o tema da equipe
      await supabase
        .from(BRANDING_TABLE)
        .delete()
        .eq('Idf_Colaborador', updatedByUserId);
    }

    return {
      ok: true,
      persistedToDb: true,
      config: withTimestamp,
      overridesCleared,
    };
  } catch {
    return {
      ok: true,
      persistedToDb: false,
      config: withTimestamp,
      warning: 'Tema da equipe salvo localmente. Não foi possível sincronizar com o banco agora.',
    };
  }
}

export async function resetTeamBrandingSupabase(
  companyId?: string | null
): Promise<{ ok: boolean; persistedToDb: boolean }> {
  clearCachedTeamBranding(companyId);

  if (!isValidUuid(companyId)) {
    return { ok: true, persistedToDb: false };
  }

  try {
    const { error } = await supabase
      .from(TEAM_BRANDING_TABLE)
      .delete()
      .eq('Idf_Empresa', companyId);

    return { ok: true, persistedToDb: !error };
  } catch {
    return { ok: true, persistedToDb: false };
  }
}

export async function fetchManagerTeamBrandingSupabase(
  managerId?: string | null
): Promise<CompanyBrandingConfig | null> {
  const cached = loadCachedManagerTeamBranding(managerId);
  if (!isValidUuid(managerId)) {
    return cached;
  }

  try {
    const { data, error } = await supabase
      .from(MANAGER_TEAM_BRANDING_TABLE)
      .select(
        'Idf_Gestor, Idf_Empresa, Nme_App_Custom, Cod_Tema_Preset, Des_Paleta_Json, Des_Logo_Claro_Url, Des_Logo_Escuro_Url, Des_Favicon_Url, Nme_Fonte, Dta_Atualizacao'
      )
      .eq('Idf_Gestor', managerId)
      .maybeSingle();

    if (error) {
      return cached;
    }

    if (!data) {
      clearCachedManagerTeamBranding(managerId);
      return null;
    }

    const mapped = mapDbRowToBranding(data, data.Idf_Empresa || managerId, managerId);
    saveCachedManagerTeamBranding(managerId, mapped);
    return mapped;
  } catch {
    return cached;
  }
}

export async function fetchInheritedManagerTeamBrandingSupabase(params: {
  userId?: string | null;
  isSectorManager?: boolean;
  fallbackManagerIds?: string[];
}): Promise<CompanyBrandingConfig | null> {
  if (params.isSectorManager) {
    return fetchManagerTeamBrandingSupabase(params.userId);
  }

  const cachedUserInherited = loadCachedUserInheritedManagerBranding(params.userId);
  const fallbackIds = Array.from(
    new Set((params.fallbackManagerIds || []).filter((id) => typeof id === 'string' && id.trim()))
  );

  if (!isValidUuid(params.userId)) {
    for (const mgrId of fallbackIds) {
      const localMgrBranding = loadCachedManagerTeamBranding(mgrId);
      if (localMgrBranding) return localMgrBranding;
    }
    return cachedUserInherited;
  }

  try {
    let managerLinks: ManagerLinkCandidate[] = [];

    const fullQuery = await supabase
      .from('TAB_Gestor_Colaborador')
      .select('Idf_Gestor, Flg_Gestor_Principal, Dat_Vinculo')
      .eq('Idf_Colaborador', params.userId);

    if (!fullQuery.error && Array.isArray(fullQuery.data)) {
      managerLinks = fullQuery.data
        .filter((row: any) => isValidUuid(row?.Idf_Gestor))
        .map((row: any) => ({
          managerId: row.Idf_Gestor,
          isPrimary: Boolean(row.Flg_Gestor_Principal),
          linkedAt: row.Dat_Vinculo || null,
        }));
    } else if (fullQuery.error) {
      // Fallback para instâncias antigas sem Flg_Gestor_Principal / Dat_Vinculo
      const minimalQuery = await supabase
        .from('TAB_Gestor_Colaborador')
        .select('Idf_Gestor')
        .eq('Idf_Colaborador', params.userId);

      if (!minimalQuery.error && Array.isArray(minimalQuery.data)) {
        managerLinks = minimalQuery.data
          .filter((row: any) => isValidUuid(row?.Idf_Gestor))
          .map((row: any) => ({
            managerId: row.Idf_Gestor,
            isPrimary: false,
            linkedAt: null,
          }));
      }
    }

    if (managerLinks.length === 0 && fallbackIds.length > 0) {
      managerLinks = fallbackIds
        .filter(isValidUuid)
        .map((mgrId, idx) => ({
          managerId: mgrId,
          isPrimary: idx === 0,
          linkedAt: null,
        }));
    }

    const uniqueManagerIds = Array.from(new Set(managerLinks.map((l) => l.managerId)));
    if (uniqueManagerIds.length === 0) {
      clearCachedUserInheritedManagerBranding(params.userId);
      return null;
    }

    const { data, error } = await supabase
      .from(MANAGER_TEAM_BRANDING_TABLE)
      .select(
        'Idf_Gestor, Idf_Empresa, Nme_App_Custom, Cod_Tema_Preset, Des_Paleta_Json, Des_Logo_Claro_Url, Des_Logo_Escuro_Url, Des_Favicon_Url, Nme_Fonte, Dta_Atualizacao'
      )
      .in('Idf_Gestor', uniqueManagerIds);

    if (error) {
      return cachedUserInherited;
    }

    const managerBrandings = (Array.isArray(data) ? data : [])
      .filter((row: any) => isValidUuid(row?.Idf_Gestor))
      .map((row: any) => mapDbRowToBranding(row, row.Idf_Empresa || row.Idf_Gestor, row.Idf_Gestor));

    const winner = selectEffectiveManagerTeamBranding({
      managerLinks,
      managerBrandings,
    });

    if (!winner) {
      clearCachedUserInheritedManagerBranding(params.userId);
      return null;
    }

    saveCachedUserInheritedManagerBranding(params.userId, winner);
    return winner;
  } catch {
    return cachedUserInherited;
  }
}

export async function saveManagerTeamBrandingSupabase(params: {
  managerId?: string | null;
  companyId?: string | null;
  config: CompanyBrandingConfig;
  overwriteIndividualOverrides?: boolean;
}): Promise<{
  ok: boolean;
  persistedToDb: boolean;
  config: CompanyBrandingConfig;
  overridesCleared?: number;
  warning?: string;
}> {
  const { managerId, companyId, overwriteIndividualOverrides = false } = params;
  const sanitized = sanitizeBrandingConfig(
    {
      ...params.config,
      ...(managerId ? { managerId } : {}),
    },
    companyId || undefined
  );
  const nowIso = new Date().toISOString();
  const withTimestamp: CompanyBrandingConfig = {
    ...sanitized,
    ...(managerId ? { managerId } : {}),
    updatedAt: nowIso,
  };

  saveCachedManagerTeamBranding(managerId, withTimestamp);
  // Limpa override individual local do próprio gestor para que ele herde imediatamente o tema da sua equipe
  if (managerId) {
    clearCachedCompanyBranding(managerId);
  }

  if (!isValidUuid(managerId)) {
    return {
      ok: true,
      persistedToDb: false,
      config: withTimestamp,
      warning:
        'Gestor local/demo sem UUID válido. Tema da equipe salvo apenas neste navegador para visualização.',
    };
  }

  try {
    const { error } = await supabase.from(MANAGER_TEAM_BRANDING_TABLE).upsert(
      {
        Idf_Gestor: managerId,
        Idf_Empresa: isValidUuid(companyId) ? companyId : null,
        Nme_App_Custom: withTimestamp.appName,
        Cod_Tema_Preset: withTimestamp.presetId,
        Des_Paleta_Json: withTimestamp.palette,
        Des_Logo_Claro_Url: withTimestamp.logoLightUrl,
        Des_Logo_Escuro_Url: withTimestamp.logoDarkUrl,
        Des_Favicon_Url: withTimestamp.faviconUrl,
        Nme_Fonte: withTimestamp.fontFamily,
        Dta_Atualizacao: nowIso,
      },
      { onConflict: 'Idf_Gestor' }
    );

    if (error) {
      console.warn('[branding] Falha ao salvar tema da equipe do gestor no Supabase:', error.message);
      return {
        ok: true,
        persistedToDb: false,
        config: withTimestamp,
        warning:
          'Salvo neste navegador. Para aplicar para a sua equipe em todos os dispositivos, execute o SQL 19_equipe_branding.sql no Supabase.',
      };
    }

    let overridesCleared = 0;

    if (overwriteIndividualOverrides) {
      // Escopo estrito: apenas o próprio gestor e os colaboradores vinculados a ele em TAB_Gestor_Colaborador
      const { data: linkRows, error: linkErr } = await supabase
        .from('TAB_Gestor_Colaborador')
        .select('Idf_Colaborador')
        .eq('Idf_Gestor', managerId);

      const scopedIds = new Set<string>([managerId]);
      if (!linkErr && Array.isArray(linkRows)) {
        for (const row of linkRows) {
          if (isValidUuid(row?.Idf_Colaborador)) {
            scopedIds.add(row.Idf_Colaborador);
          }
        }
      }

      const idsToClear = Array.from(scopedIds);
      if (idsToClear.length > 0) {
        const { error: delErr } = await supabase
          .from(BRANDING_TABLE)
          .delete()
          .in('Idf_Colaborador', idsToClear);
        if (!delErr) {
          overridesCleared = idsToClear.length;
        }
      }
    } else {
      // Remove apenas o override individual do próprio gestor para que ele visualize o tema da sua equipe
      await supabase
        .from(BRANDING_TABLE)
        .delete()
        .eq('Idf_Colaborador', managerId);
    }

    return {
      ok: true,
      persistedToDb: true,
      config: withTimestamp,
      overridesCleared,
    };
  } catch {
    return {
      ok: true,
      persistedToDb: false,
      config: withTimestamp,
      warning: 'Tema da equipe salvo localmente. Não foi possível sincronizar com o banco agora.',
    };
  }
}

export async function resetManagerTeamBrandingSupabase(
  managerId?: string | null
): Promise<{ ok: boolean; persistedToDb: boolean }> {
  clearCachedManagerTeamBranding(managerId);

  if (!isValidUuid(managerId)) {
    return { ok: true, persistedToDb: false };
  }

  try {
    const { error } = await supabase
      .from(MANAGER_TEAM_BRANDING_TABLE)
      .delete()
      .eq('Idf_Gestor', managerId);

    return { ok: true, persistedToDb: !error };
  } catch {
    return { ok: true, persistedToDb: false };
  }
}

export async function resolveUserBrandingSupabase(params: {
  userId?: string | null;
  companyId?: string | null;
  isSectorManager?: boolean;
  isRhOrMaster?: boolean;
  managerIds?: string[];
}): Promise<{
  config: CompanyBrandingConfig;
  source: BrandingSource;
  individual: CompanyBrandingConfig | null;
  managerTeam: CompanyBrandingConfig | null;
  company: CompanyBrandingConfig | null;
}> {
  const [individual, managerTeam, company] = await Promise.all([
    fetchCompanyBrandingSupabase(params.userId),
    params.isRhOrMaster
      ? Promise.resolve(null)
      : fetchInheritedManagerTeamBrandingSupabase({
          userId: params.userId,
          isSectorManager: params.isSectorManager,
          fallbackManagerIds: params.managerIds,
        }),
    params.companyId ? fetchTeamBrandingSupabase(params.companyId) : Promise.resolve(null),
  ]);

  const effective = resolveEffectiveBranding({
    individual,
    managerTeam,
    company,
    userId: params.userId || undefined,
  });

  return {
    config: effective.config,
    source: effective.source,
    individual,
    managerTeam,
    company,
  };
}

/**
 * Valida (extensão, MIME e magic bytes) e otimiza imagem de logo/favicon para PNG/WEBP seguro.
 */
export async function processBrandImageUpload(
  file: File,
  options?: { maxDimension?: number; square?: boolean }
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  const maxSizeBytes = 2 * 1024 * 1024; // 2 MB
  const extValidation = validateUploadFile(file, { mode: 'image', maxSizeBytes });
  if (!extValidation.valid) {
    return {
      ok: false,
      error: extValidation.error || 'Envie uma imagem PNG, JPG ou WEBP com até 2 MB.',
    };
  }

  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
    return {
      ok: false,
      error: 'Por segurança, utilize arquivos PNG, JPG ou WEBP para logo e favicon.',
    };
  }

  const magicCheck = await validateUploadMagicBytes(file, { mode: 'image' });
  if (!magicCheck.valid) {
    return {
      ok: false,
      error: magicCheck.error || 'Assinatura do arquivo de imagem inválida.',
    };
  }

  const maxDim = options?.maxDimension || 512;

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const rawUrl = event.target?.result;
      if (typeof rawUrl !== 'string') {
        resolve({ ok: false, error: 'Não foi possível ler o arquivo selecionado.' });
        return;
      }

      const img = new Image();
      img.onload = () => {
        try {
          let targetW = img.width;
          let targetH = img.height;

          if (options?.square) {
            const side = Math.min(maxDim, Math.max(img.width, img.height));
            targetW = side;
            targetH = side;
          } else if (targetW > maxDim || targetH > maxDim) {
            if (targetW > targetH) {
              targetH = Math.max(1, Math.round((targetH * maxDim) / targetW));
              targetW = maxDim;
            } else {
              targetW = Math.max(1, Math.round((targetW * maxDim) / targetH));
              targetH = maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({ ok: true, dataUrl: rawUrl });
            return;
          }

          ctx.clearRect(0, 0, targetW, targetH);
          if (options?.square) {
            const scale = Math.min(targetW / img.width, targetH / img.height);
            const drawW = img.width * scale;
            const drawH = img.height * scale;
            const offsetX = (targetW - drawW) / 2;
            const offsetY = (targetH - drawH) / 2;
            ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
          } else {
            ctx.drawImage(img, 0, 0, targetW, targetH);
          }

          const optimized = canvas.toDataURL('image/png');
          resolve({ ok: true, dataUrl: optimized });
        } catch {
          resolve({ ok: true, dataUrl: rawUrl });
        }
      };
      img.onerror = () => {
        resolve({ ok: false, error: 'Arquivo de imagem inválido ou corrompido.' });
      };
      img.src = rawUrl;
    };
    reader.onerror = () => {
      resolve({ ok: false, error: 'Falha ao ler a imagem selecionada.' });
    };
    reader.readAsDataURL(file);
  });
}
