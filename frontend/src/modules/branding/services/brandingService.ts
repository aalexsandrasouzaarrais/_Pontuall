import { supabase } from '@/shared/services/supabase';
import { safeStorage } from '@/shared/utils/safeStorage';
import { validateUploadFile, validateUploadMagicBytes } from '@/shared/utils/security';
import { CompanyBrandingConfig } from '../types/branding';
import {
  DEFAULT_PONTUAL_BRANDING,
  sanitizeBrandingConfig,
} from '../domain/brandingDomain';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BRANDING_TABLE = 'TAB_Empresa_Branding';
const LAST_COMPANY_KEY = 'pontual_last_branding_company';

function isValidUuid(value?: string | null): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function getBrandingStorageKey(companyId?: string | null): string {
  const clean = String(companyId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `pontual_branding_${clean}`;
}

export function loadCachedCompanyBranding(companyId?: string | null): CompanyBrandingConfig | null {
  try {
    const resolvedCompany = companyId || safeStorage.getItem(LAST_COMPANY_KEY);
    if (!resolvedCompany) return null;
    const raw = safeStorage.getItem(getBrandingStorageKey(resolvedCompany));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return sanitizeBrandingConfig(parsed, resolvedCompany);
  } catch {
    return null;
  }
}

export function saveCachedCompanyBranding(
  companyId: string | null | undefined,
  config: CompanyBrandingConfig
): void {
  try {
    const cleanCompany = companyId || config.companyId || 'default';
    safeStorage.setItem(LAST_COMPANY_KEY, cleanCompany);
    safeStorage.setItem(
      getBrandingStorageKey(cleanCompany),
      JSON.stringify(sanitizeBrandingConfig(config, cleanCompany))
    );
  } catch {
    // Ignora falhas de quota do storage
  }
}

export function clearCachedCompanyBranding(companyId?: string | null): void {
  try {
    const cleanCompany = companyId || safeStorage.getItem(LAST_COMPANY_KEY) || 'default';
    safeStorage.removeItem(getBrandingStorageKey(cleanCompany));
  } catch {
    // Ignora falhas de storage
  }
}

function mapDbRowToBranding(row: any, companyId: string): CompanyBrandingConfig {
  const rawPalette =
    row?.Des_Paleta_Json && typeof row.Des_Paleta_Json === 'object'
      ? row.Des_Paleta_Json
      : {};
  return sanitizeBrandingConfig(
    {
      companyId,
      presetId: row?.Cod_Tema_Preset || null,
      appName: row?.Nme_App_Custom || 'Pontual',
      palette: rawPalette,
      logoLightUrl: row?.Des_Logo_Claro_Url || null,
      logoDarkUrl: row?.Des_Logo_Escuro_Url || null,
      faviconUrl: row?.Des_Favicon_Url || null,
      fontFamily: row?.Nme_Fonte || 'default',
      updatedAt: row?.Dta_Atualizacao || undefined,
    },
    companyId
  );
}

export async function fetchCompanyBrandingSupabase(
  companyId?: string | null
): Promise<CompanyBrandingConfig | null> {
  const cached = loadCachedCompanyBranding(companyId);
  if (!isValidUuid(companyId)) {
    return cached;
  }

  try {
    const { data, error } = await supabase
      .from(BRANDING_TABLE)
      .select(
        'Idf_Empresa, Nme_App_Custom, Cod_Tema_Preset, Des_Paleta_Json, Des_Logo_Claro_Url, Des_Logo_Escuro_Url, Des_Favicon_Url, Nme_Fonte, Dta_Atualizacao'
      )
      .eq('Idf_Empresa', companyId)
      .maybeSingle();

    if (error) {
      return cached;
    }

    if (!data) {
      clearCachedCompanyBranding(companyId);
      return null;
    }

    const mapped = mapDbRowToBranding(data, companyId);
    saveCachedCompanyBranding(companyId, mapped);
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
  const sanitized = sanitizeBrandingConfig(params.config, params.companyId || undefined);
  const nowIso = new Date().toISOString();
  const withTimestamp: CompanyBrandingConfig = { ...sanitized, updatedAt: nowIso };

  saveCachedCompanyBranding(params.companyId, withTimestamp);

  if (!isValidUuid(params.companyId)) {
    return {
      ok: true,
      persistedToDb: false,
      config: withTimestamp,
    };
  }

  try {
    const { error } = await supabase.from(BRANDING_TABLE).upsert(
      {
        Idf_Empresa: params.companyId,
        Nme_App_Custom: withTimestamp.appName,
        Cod_Tema_Preset: withTimestamp.presetId,
        Des_Paleta_Json: withTimestamp.palette,
        Des_Logo_Claro_Url: withTimestamp.logoLightUrl,
        Des_Logo_Escuro_Url: withTimestamp.logoDarkUrl,
        Des_Favicon_Url: withTimestamp.faviconUrl,
        Nme_Fonte: withTimestamp.fontFamily,
        Idf_Atualizado_Por: isValidUuid(params.updatedById) ? params.updatedById : null,
        Dta_Atualizacao: nowIso,
      },
      { onConflict: 'Idf_Empresa' }
    );

    if (error) {
      return {
        ok: true,
        persistedToDb: false,
        config: withTimestamp,
        warning:
          'Personalização aplicada neste navegador. Execute a migração 17_white_label_branding.sql no Supabase para sincronizar com toda a empresa.',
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
  companyId?: string | null
): Promise<{ ok: boolean; persistedToDb: boolean; config: CompanyBrandingConfig }> {
  clearCachedCompanyBranding(companyId);
  const defaultConfig: CompanyBrandingConfig = {
    ...DEFAULT_PONTUAL_BRANDING,
    ...(companyId ? { companyId } : {}),
  };

  if (!isValidUuid(companyId)) {
    return { ok: true, persistedToDb: false, config: defaultConfig };
  }

  try {
    const { error } = await supabase
      .from(BRANDING_TABLE)
      .delete()
      .eq('Idf_Empresa', companyId);

    return {
      ok: true,
      persistedToDb: !error,
      config: defaultConfig,
    };
  } catch {
    return { ok: true, persistedToDb: false, config: defaultConfig };
  }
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
