-- ============================================================================
-- MIGRACAO 18: Tema e Identidade Visual Corporativa (White Label por Empresa)
-- Padrao BNE: TAB_Empresa_Branding vinculada a TAB_Empresa
-- Permite que o RH defina o tema padrao da sua equipe inteira, mantendo
-- TAB_Colaborador_Branding para preferencias individuais de cada pessoa.
-- Precedencia: TAB_Colaborador_Branding > TAB_Empresa_Branding > Padrao Pontual
-- Script idempotente — seguro para reexecutar no SQL Editor do Supabase.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public."TAB_Empresa_Branding" (
    "Idf_Empresa_Branding" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "Idf_Empresa" UUID NOT NULL UNIQUE REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
    "Nme_App_Custom" VARCHAR(40) NOT NULL DEFAULT 'Pontual',
    "Cod_Tema_Preset" VARCHAR(60),
    "Des_Paleta_Json" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "Des_Logo_Claro_Url" TEXT,
    "Des_Logo_Escuro_Url" TEXT,
    "Des_Favicon_Url" TEXT,
    "Nme_Fonte" VARCHAR(60) NOT NULL DEFAULT 'default',
    "Idf_Atualizado_Por" UUID NULL REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE SET NULL,
    "Dta_Cadastro" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    "Dta_Atualizacao" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS "idx_empresa_branding_empresa"
    ON public."TAB_Empresa_Branding" ("Idf_Empresa");

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."TAB_Empresa_Branding"
    TO anon, authenticated, service_role;

ALTER TABLE public."TAB_Empresa_Branding" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rls_empresa_branding_app_access" ON public."TAB_Empresa_Branding";

-- Permite acesso pelo app (autenticacao propria matricula/senha e Supabase Auth);
-- a integridade da empresa e do autor e garantida pelas FKs para TAB_Empresa e TAB_Colaborador.
CREATE POLICY "rls_empresa_branding_app_access"
    ON public."TAB_Empresa_Branding"
    FOR ALL
    TO anon, authenticated
    USING (true)
    WITH CHECK (true);
