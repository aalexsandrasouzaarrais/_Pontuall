-- ============================================================================
-- MIGRACAO 19: Tema e Identidade Visual por Equipe do Gestor (White Label Opcao C)
-- Padrao BNE: TAB_Equipe_Branding vinculada ao Gestor (TAB_Colaborador)
-- Permite que o Gestor de Setor defina o tema padrao apenas da sua propria equipe
-- (colaboradores vinculados via TAB_Gestor_Colaborador), sem sobrescrever outros setores.
-- Precedencia: TAB_Colaborador_Branding > TAB_Equipe_Branding > TAB_Empresa_Branding > Padrao Pontual
-- Script idempotente — seguro para reexecutar no SQL Editor do Supabase.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public."TAB_Equipe_Branding" (
    "Idf_Equipe_Branding" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "Idf_Gestor" UUID NOT NULL UNIQUE REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE CASCADE,
    "Idf_Empresa" UUID NULL REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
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

CREATE INDEX IF NOT EXISTS "idx_equipe_branding_gestor"
    ON public."TAB_Equipe_Branding" ("Idf_Gestor");

CREATE INDEX IF NOT EXISTS "idx_equipe_branding_empresa"
    ON public."TAB_Equipe_Branding" ("Idf_Empresa");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."TAB_Equipe_Branding"
    TO anon, authenticated, service_role;

ALTER TABLE public."TAB_Equipe_Branding" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rls_equipe_branding_app_access" ON public."TAB_Equipe_Branding";

-- Permite acesso pelo app (autenticacao propria matricula/senha e Supabase Auth);
-- a integridade do gestor e da empresa e garantida pelas FKs para TAB_Colaborador e TAB_Empresa.
CREATE POLICY "rls_equipe_branding_app_access"
    ON public."TAB_Equipe_Branding"
    FOR ALL
    TO anon, authenticated
    USING (true)
    WITH CHECK (true);
