-- ============================================================================
-- MIGRACAO 17: White Label e Personalizacao Visual por Empresa (Multi-Tenant)
-- Padrao BNE: TAB_Empresa_Branding vinculada a TAB_Empresa (Idf_Empresa)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public."TAB_Empresa_Branding" (
    "Idf_Empresa_Branding" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "Idf_Empresa" UUID NOT NULL UNIQUE REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
    "Nme_App_Custom" VARCHAR(40) NOT NULL DEFAULT 'Pontual',
    "Cod_Tema_Preset" VARCHAR(60),
    "Des_Paleta_Json" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "Des_Logo_Claro_Url" TEXT,
    "Des_Logo_Escuro_Url" TEXT,
    "Des_Favicon_Url" TEXT,
    "Nme_Fonte" VARCHAR(60) NOT NULL DEFAULT 'default',
    "Idf_Atualizado_Por" UUID REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE SET NULL,
    "Dta_Cadastro" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW()),
    "Dta_Atualizacao" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS "idx_empresa_branding_empresa"
    ON public."TAB_Empresa_Branding" ("Idf_Empresa");

ALTER TABLE public."TAB_Empresa_Branding" ENABLE ROW LEVEL SECURITY;

-- Leitura: colaboradores ativos da propria empresa (quando RLS estrito estiver ativo)
DROP POLICY IF EXISTS "rls_branding_select_tenant" ON public."TAB_Empresa_Branding";
CREATE POLICY "rls_branding_select_tenant"
    ON public."TAB_Empresa_Branding"
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public."TAB_Colaborador" c
            WHERE c."Idf_Empresa" = "TAB_Empresa_Branding"."Idf_Empresa"
              AND c."Flg_Ativo" = TRUE
              AND (
                  LOWER(c."Eml_Corporativo") = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
                  OR LOWER(COALESCE(c."Eml_Secundario", '')) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
              )
        )
    );

-- Escrita: somente RH ou Gestor Master ativo da propria empresa
DROP POLICY IF EXISTS "rls_branding_write_rh" ON public."TAB_Empresa_Branding";
CREATE POLICY "rls_branding_write_rh"
    ON public."TAB_Empresa_Branding"
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public."TAB_Colaborador" c
            WHERE c."Idf_Empresa" = "TAB_Empresa_Branding"."Idf_Empresa"
              AND c."Flg_Ativo" = TRUE
              AND (LOWER(c."Tpo_Perfil") = 'rh' OR c."Flg_Gestor_Master" = TRUE)
              AND (
                  LOWER(c."Eml_Corporativo") = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
                  OR LOWER(COALESCE(c."Eml_Secundario", '')) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
              )
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public."TAB_Colaborador" c
            WHERE c."Idf_Empresa" = "TAB_Empresa_Branding"."Idf_Empresa"
              AND c."Flg_Ativo" = TRUE
              AND (LOWER(c."Tpo_Perfil") = 'rh' OR c."Flg_Gestor_Master" = TRUE)
              AND (
                  LOWER(c."Eml_Corporativo") = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
                  OR LOWER(COALESCE(c."Eml_Secundario", '')) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
              )
        )
    );
