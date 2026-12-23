-- ============================================================================
-- SCRIPT 20: GRUPOS / EQUIPES E SUB-EQUIPES (TURMAS) — PADRÃO BNE
-- ============================================================================
-- Permite:
-- 1) Ao RH nomear/renomear o grupo principal de cada gestor (Tpo_Escopo = 'grupo_gestor').
-- 2) Ao RH e ao Gestor criar sub-equipes/turmas entre os liderados (ex.: Equipe Manhã,
--    Equipe Noite, Turma A 12x36) via Tpo_Escopo = 'subequipe' e TAB_Grupo_Equipe_Colaborador.
-- Script idempotente — seguro para reexecutar no SQL Editor do Supabase.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Tabela de Grupos e Sub-equipes
CREATE TABLE IF NOT EXISTS public."TAB_Grupo_Equipe" (
  "Idf_Grupo_Equipe" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "Idf_Empresa" UUID NOT NULL REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
  "Idf_Gestor" UUID NOT NULL REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE CASCADE,
  "Tpo_Escopo" VARCHAR(20) NOT NULL DEFAULT 'subequipe' CHECK (
    "Tpo_Escopo" IN ('grupo_gestor', 'subequipe')
  ),
  "Nme_Grupo" VARCHAR(80) NOT NULL,
  "Des_Grupo" VARCHAR(240) NULL,
  "Cod_Cor" VARCHAR(20) NULL,
  "Idf_Criado_Por" UUID NULL REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE SET NULL,
  "Dta_Cadastro" TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
  "Dta_Atualizacao" TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW())
);

COMMENT ON TABLE public."TAB_Grupo_Equipe" IS
  'Nomes personalizados de grupos por gestor (grupo_gestor) e sub-equipes/turmas (subequipe) para filtros, relatórios e templates de escala.';

-- No máximo 1 nome principal por gestor em cada empresa
CREATE UNIQUE INDEX IF NOT EXISTS "UX_TAB_Grupo_Equipe_Gestor_Principal"
  ON public."TAB_Grupo_Equipe" ("Idf_Empresa", "Idf_Gestor")
  WHERE "Tpo_Escopo" = 'grupo_gestor';

CREATE INDEX IF NOT EXISTS "IX_TAB_Grupo_Equipe_Empresa"
  ON public."TAB_Grupo_Equipe" ("Idf_Empresa");

CREATE INDEX IF NOT EXISTS "IX_TAB_Grupo_Equipe_Gestor"
  ON public."TAB_Grupo_Equipe" ("Idf_Gestor");

-- 2. Tabela associativa M:N entre Sub-equipe e Colaboradores
CREATE TABLE IF NOT EXISTS public."TAB_Grupo_Equipe_Colaborador" (
  "Idf_Grupo_Equipe" UUID NOT NULL REFERENCES public."TAB_Grupo_Equipe"("Idf_Grupo_Equipe") ON DELETE CASCADE,
  "Idf_Colaborador" UUID NOT NULL REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE CASCADE,
  "Dta_Vinculo" TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc', NOW()),
  PRIMARY KEY ("Idf_Grupo_Equipe", "Idf_Colaborador")
);

CREATE INDEX IF NOT EXISTS "IX_TAB_Grupo_Equipe_Colab_Colaborador"
  ON public."TAB_Grupo_Equipe_Colaborador" ("Idf_Colaborador");

-- 3. Permissões
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."TAB_Grupo_Equipe"
  TO anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."TAB_Grupo_Equipe_Colaborador"
  TO anon, authenticated, service_role;

-- 4. Row Level Security (compatível com ambiente pré e pós Script 10)
ALTER TABLE public."TAB_Grupo_Equipe" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TAB_Grupo_Equipe_Colaborador" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  v_has_strict_rls BOOLEAN := (to_regprocedure('public.fn_rls_company_id()') IS NOT NULL);
BEGIN
  DROP POLICY IF EXISTS "rls_grupo_equipe_tenant" ON public."TAB_Grupo_Equipe";
  DROP POLICY IF EXISTS "rls_grupo_equipe_app_access" ON public."TAB_Grupo_Equipe";
  DROP POLICY IF EXISTS "rls_grupo_equipe_colab_tenant" ON public."TAB_Grupo_Equipe_Colaborador";
  DROP POLICY IF EXISTS "rls_grupo_equipe_colab_app_access" ON public."TAB_Grupo_Equipe_Colaborador";

  IF v_has_strict_rls THEN
    CREATE POLICY "rls_grupo_equipe_tenant" ON public."TAB_Grupo_Equipe"
      FOR ALL TO authenticated
      USING ("Idf_Empresa" = public.fn_rls_company_id())
      WITH CHECK ("Idf_Empresa" = public.fn_rls_company_id());

    CREATE POLICY "rls_grupo_equipe_colab_tenant" ON public."TAB_Grupo_Equipe_Colaborador"
      FOR ALL TO authenticated
      USING (
        EXISTS (
          SELECT 1
          FROM public."TAB_Grupo_Equipe" g
          WHERE g."Idf_Grupo_Equipe" = "TAB_Grupo_Equipe_Colaborador"."Idf_Grupo_Equipe"
            AND g."Idf_Empresa" = public.fn_rls_company_id()
        )
      )
      WITH CHECK (
        EXISTS (
          SELECT 1
          FROM public."TAB_Grupo_Equipe" g
          WHERE g."Idf_Grupo_Equipe" = "TAB_Grupo_Equipe_Colaborador"."Idf_Grupo_Equipe"
            AND g."Idf_Empresa" = public.fn_rls_company_id()
        )
      );
  ELSE
    CREATE POLICY "rls_grupo_equipe_app_access" ON public."TAB_Grupo_Equipe"
      FOR ALL TO anon, authenticated
      USING (true)
      WITH CHECK (true);

    CREATE POLICY "rls_grupo_equipe_colab_app_access" ON public."TAB_Grupo_Equipe_Colaborador"
      FOR ALL TO anon, authenticated
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
