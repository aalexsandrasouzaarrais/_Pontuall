-- ============================================================================
-- SCRIPT 15: PERÍODOS MULTI-DIA, TIPOS DE FOLGA/AFASTAMENTO E ANEXO OPCIONAL
-- ============================================================================
-- Adiciona suporte a período (Dta_Fim, Num_Dias_Folga), catálogo tipado
-- (Tpo_Folga), autor do lançamento (Idf_Criado_Por) e comprovante opcional
-- (Nme_Documento, Tpo_Documento, Des_Url_Documento) na TAB_Solicitacao_Colaborador.
-- Script idempotente — seguro para reexecutar no SQL Editor do Supabase.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public."TAB_Solicitacao_Colaborador"') IS NOT NULL THEN
    ALTER TABLE public."TAB_Solicitacao_Colaborador"
      ADD COLUMN IF NOT EXISTS "Dta_Fim" DATE NULL,
      ADD COLUMN IF NOT EXISTS "Tpo_Folga" VARCHAR(50) NULL,
      ADD COLUMN IF NOT EXISTS "Num_Dias_Folga" INTEGER NULL,
      ADD COLUMN IF NOT EXISTS "Idf_Criado_Por" UUID NULL REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS "Nme_Documento" VARCHAR(255) NULL,
      ADD COLUMN IF NOT EXISTS "Tpo_Documento" VARCHAR(100) NULL,
      ADD COLUMN IF NOT EXISTS "Des_Url_Documento" TEXT NULL;

    -- Backfill seguro para solicitações de folga legadas
    UPDATE public."TAB_Solicitacao_Colaborador"
    SET
      "Dta_Fim" = COALESCE("Dta_Fim", "Dta_Solicitada"),
      "Tpo_Folga" = COALESCE(NULLIF(TRIM("Tpo_Folga"), ''), 'folga_compensatoria'),
      "Num_Dias_Folga" = COALESCE(
        "Num_Dias_Folga",
        GREATEST(1, (COALESCE("Dta_Fim", "Dta_Solicitada") - "Dta_Solicitada") + 1)
      )
    WHERE LOWER(COALESCE("Tpo_Solicitacao", '')) IN ('folga', 'time_off');

    -- Constraint garantindo Data Fim >= Data Início
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'CK_TAB_Solicitacao_Dta_Fim'
        AND conrelid = 'public."TAB_Solicitacao_Colaborador"'::regclass
    ) THEN
      ALTER TABLE public."TAB_Solicitacao_Colaborador"
        ADD CONSTRAINT "CK_TAB_Solicitacao_Dta_Fim"
        CHECK ("Dta_Fim" IS NULL OR "Dta_Fim" >= "Dta_Solicitada");
    END IF;

    -- Constraint garantindo Num_Dias_Folga >= 1
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'CK_TAB_Solicitacao_Num_Dias'
        AND conrelid = 'public."TAB_Solicitacao_Colaborador"'::regclass
    ) THEN
      ALTER TABLE public."TAB_Solicitacao_Colaborador"
        ADD CONSTRAINT "CK_TAB_Solicitacao_Num_Dias"
        CHECK ("Num_Dias_Folga" IS NULL OR "Num_Dias_Folga" >= 1);
    END IF;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "IX_TAB_Solicitacao_Colab_Periodo"
  ON public."TAB_Solicitacao_Colaborador" ("Idf_Colaborador_Solicitante", "Dta_Solicitada", "Dta_Fim");

-- Policy RLS adicional: permite Gestor/RH lançar folgas/afastamentos diretamente para sua equipe
DO $$
BEGIN
  IF to_regclass('public."TAB_Solicitacao_Colaborador"') IS NOT NULL
     AND to_regprocedure('public.fn_rls_is_gestor()') IS NOT NULL
     AND to_regprocedure('public.fn_rls_company_id()') IS NOT NULL THEN
    DROP POLICY IF EXISTS "rls_solicitacao_insert_gestor" ON public."TAB_Solicitacao_Colaborador";

    CREATE POLICY "rls_solicitacao_insert_gestor" ON public."TAB_Solicitacao_Colaborador"
      FOR INSERT TO authenticated
      WITH CHECK (
        public.fn_rls_is_gestor()
        AND EXISTS (
          SELECT 1 FROM public."TAB_Colaborador" c
          WHERE c."Idf_Colaborador" = "TAB_Solicitacao_Colaborador"."Idf_Colaborador_Solicitante"
            AND c."Idf_Empresa" = public.fn_rls_company_id()
        )
      );
  END IF;
END $$;
