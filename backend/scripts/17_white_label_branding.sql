-- ============================================================================
-- MIGRACAO 17: Personalizacao Visual e White Label Individual por Perfil
-- Padrao BNE: TAB_Colaborador_Branding vinculada a TAB_Colaborador
-- Disponivel para todos os perfis (RH, Gestor, Colaborador, PJ, etc.)
-- Script idempotente — seguro para reexecutar no SQL Editor do Supabase.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public."TAB_Colaborador_Branding" (
    "Idf_Colaborador_Branding" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "Idf_Colaborador" UUID NOT NULL UNIQUE REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE CASCADE,
    "Nme_App_Custom" VARCHAR(40) NOT NULL DEFAULT 'Pontual',
    "Cod_Tema_Preset" VARCHAR(60),
    "Des_Paleta_Json" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "Des_Logo_Claro_Url" TEXT,
    "Des_Logo_Escuro_Url" TEXT,
    "Des_Favicon_Url" TEXT,
    "Nme_Fonte" VARCHAR(60) NOT NULL DEFAULT 'default',
    "Dta_Cadastro" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    "Dta_Atualizacao" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS "idx_colaborador_branding_colaborador"
    ON public."TAB_Colaborador_Branding" ("Idf_Colaborador");

ALTER TABLE public."TAB_Colaborador_Branding" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    DROP POLICY IF EXISTS "rls_colab_branding_own" ON public."TAB_Colaborador_Branding";
    DROP POLICY IF EXISTS "rls_colab_branding_app_access" ON public."TAB_Colaborador_Branding";

    IF to_regprocedure('public.fn_rls_colaborador_id()') IS NOT NULL THEN
        -- Ambiente com RLS estrito via Supabase Auth
        CREATE POLICY "rls_colab_branding_own"
            ON public."TAB_Colaborador_Branding"
            FOR ALL
            TO authenticated
            USING ("Idf_Colaborador" = public.fn_rls_colaborador_id())
            WITH CHECK ("Idf_Colaborador" = public.fn_rls_colaborador_id());
    END IF;

    -- Permite acesso autenticado pelo app (login proprio via matricula/senha)
    CREATE POLICY "rls_colab_branding_app_access"
        ON public."TAB_Colaborador_Branding"
        FOR ALL
        TO anon, authenticated
        USING (
            EXISTS (
                SELECT 1
                FROM public."TAB_Colaborador" c
                WHERE c."Idf_Colaborador" = "TAB_Colaborador_Branding"."Idf_Colaborador"
                  AND c."Flg_Ativo" = TRUE
            )
        )
        WITH CHECK (
            EXISTS (
                SELECT 1
                FROM public."TAB_Colaborador" c
                WHERE c."Idf_Colaborador" = "TAB_Colaborador_Branding"."Idf_Colaborador"
                  AND c."Flg_Ativo" = TRUE
            )
        );
END $$;
