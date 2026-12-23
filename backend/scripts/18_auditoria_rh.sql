-- ============================================================================
-- SCRIPT 18: TRILHA DE AUDITORIA DO RH (APPEND-ONLY & RETENÇÃO DE 365 DIAS)
-- ============================================================================
-- Cria a tabela imutável TAB_Auditoria_Evento no padrão BNE para registrar
-- ações operacionais e administrativas relevantes (equipe, escalas, aprovações,
-- banco de horas, entregas PJ e treinamentos) visíveis exclusivamente ao RH.
-- Script idempotente — seguro para reexecutar no SQL Editor do Supabase.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Tabela de Eventos de Auditoria (Append-Only)
CREATE TABLE IF NOT EXISTS public."TAB_Auditoria_Evento" (
  "Idf_Auditoria" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "Idf_Empresa" UUID NOT NULL REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
  "Idf_Autor" UUID NULL REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE SET NULL,
  "Nme_Autor" VARCHAR(160) NOT NULL,
  "Eml_Autor" VARCHAR(200) NULL,
  "Tpo_Perfil_Autor" VARCHAR(30) NOT NULL CHECK (
    "Tpo_Perfil_Autor" IN ('rh', 'gestor', 'colaborador', 'sistema')
  ),
  "Tpo_Modulo" VARCHAR(40) NOT NULL CHECK (
    "Tpo_Modulo" IN ('equipe', 'escalas', 'aprovacoes', 'banco_horas', 'pj', 'treinamentos')
  ),
  "Tpo_Acao" VARCHAR(40) NOT NULL CHECK (
    "Tpo_Acao" IN (
      'criar',
      'editar',
      'excluir',
      'inativar',
      'desvincular',
      'aprovar',
      'recusar',
      'lancar',
      'exportar'
    )
  ),
  "Nme_Entidade" VARCHAR(60) NOT NULL,
  "Idf_Entidade" VARCHAR(120) NULL,
  "Nme_Alvo" VARCHAR(200) NOT NULL,
  "Des_Resumo" TEXT NOT NULL,
  "Des_Antes_Json" JSONB NULL,
  "Des_Depois_Json" JSONB NULL,
  "Des_Metadados_Json" JSONB NULL,
  "Dta_Criacao" TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

COMMENT ON TABLE public."TAB_Auditoria_Evento" IS
  'Trilha de auditoria append-only do RH. Não permite UPDATE ou DELETE pela aplicação.';

-- 2. Índices de consulta paginada por empresa, módulo e autor
CREATE INDEX IF NOT EXISTS "IX_TAB_Auditoria_Empresa_Data"
  ON public."TAB_Auditoria_Evento" ("Idf_Empresa", "Dta_Criacao" DESC);

CREATE INDEX IF NOT EXISTS "IX_TAB_Auditoria_Empresa_Modulo_Data"
  ON public."TAB_Auditoria_Evento" ("Idf_Empresa", "Tpo_Modulo", "Dta_Criacao" DESC);

CREATE INDEX IF NOT EXISTS "IX_TAB_Auditoria_Empresa_Autor_Data"
  ON public."TAB_Auditoria_Evento" ("Idf_Empresa", "Idf_Autor", "Dta_Criacao" DESC);

-- 3. Permissões Append-Only (sem UPDATE e sem DELETE para anon/authenticated)
REVOKE ALL ON TABLE public."TAB_Auditoria_Evento" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public."TAB_Auditoria_Evento" TO anon, authenticated;
GRANT ALL ON TABLE public."TAB_Auditoria_Evento" TO service_role;

-- 4. Row Level Security (compatível com ambiente pré e pós Script 10)
ALTER TABLE public."TAB_Auditoria_Evento" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  v_has_strict_rls BOOLEAN := (to_regprocedure('public.fn_rls_company_id()') IS NOT NULL);
BEGIN
  DROP POLICY IF EXISTS "rls_auditoria_select_rh" ON public."TAB_Auditoria_Evento";
  DROP POLICY IF EXISTS "rls_auditoria_insert_tenant" ON public."TAB_Auditoria_Evento";
  DROP POLICY IF EXISTS "Permitir leitura auditoria app" ON public."TAB_Auditoria_Evento";
  DROP POLICY IF EXISTS "Permitir insercao auditoria app" ON public."TAB_Auditoria_Evento";

  IF v_has_strict_rls THEN
    -- Ambiente com Script 10 aplicado: leitura restrita ao RH/Admin/Master da própria empresa
    CREATE POLICY "rls_auditoria_select_rh" ON public."TAB_Auditoria_Evento"
      FOR SELECT TO authenticated
      USING (
        "Idf_Empresa" = public.fn_rls_company_id()
        AND (
          LOWER(COALESCE(auth.jwt() -> 'app_metadata' ->> 'perfil', '')) IN ('rh', 'admin')
          OR LOWER(COALESCE(auth.jwt() -> 'app_metadata' ->> 'is_master_manager', '')) = 'true'
        )
      );

    CREATE POLICY "rls_auditoria_insert_tenant" ON public."TAB_Auditoria_Evento"
      FOR INSERT TO authenticated
      WITH CHECK ("Idf_Empresa" = public.fn_rls_company_id());
  ELSE
    -- Ambiente compatível com Scripts 01..07 antes da ativação estrita do Script 10
    CREATE POLICY "Permitir leitura auditoria app" ON public."TAB_Auditoria_Evento"
      FOR SELECT TO anon, authenticated
      USING (true);

    CREATE POLICY "Permitir insercao auditoria app" ON public."TAB_Auditoria_Evento"
      FOR INSERT TO anon, authenticated
      WITH CHECK (true);
  END IF;
END $$;

-- 5. Retenção automática: expurgo de registros com mais de 365 dias
CREATE OR REPLACE FUNCTION public.fn_expurgar_auditoria_antiga_365_dias()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_deletados integer;
BEGIN
  DELETE FROM public."TAB_Auditoria_Evento"
  WHERE "Dta_Criacao" < (NOW() - INTERVAL '365 days');

  GET DIAGNOSTICS v_deletados = ROW_COUNT;
  RETURN v_deletados;
END;
$$;

COMMENT ON FUNCTION public.fn_expurgar_auditoria_antiga_365_dias() IS
  'Expurga registros de auditoria do RH com mais de 365 dias para manter o banco enxuto.';

-- 6. Agendamento automático via pg_cron (quando disponível no Supabase)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('expurgo-auditoria-rh-365-dias');

    PERFORM cron.schedule(
      'expurgo-auditoria-rh-365-dias',
      '45 3 * * *',
      'SELECT public.fn_expurgar_auditoria_antiga_365_dias();'
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    NULL;
END $$;
