-- ============================================================================
-- SCRIPT 16: BANCO DE HORAS E POLÍTICA HÍBRIDA DE HORA EXTRA
-- ============================================================================
-- Adiciona configuração opcional de política de hora extra e prazo de banco
-- na TAB_Colaborador, cria o extrato auditável TAB_Banco_Horas_Movimento
-- (créditos de HE, débitos de atraso/saída, compensação por Folga Compensatória,
-- fechamento/pagamento em folha e ajustes) com índices idempotentes e RLS.
-- Script idempotente — seguro para reexecutar no SQL Editor do Supabase.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Configuração opcional por colaborador em TAB_Colaborador
DO $$
BEGIN
  IF to_regclass('public."TAB_Colaborador"') IS NOT NULL THEN
    ALTER TABLE public."TAB_Colaborador"
      ADD COLUMN IF NOT EXISTS "Tpo_Politica_Hora_Extra" VARCHAR(30) NULL,
      ADD COLUMN IF NOT EXISTS "Num_Prazo_Banco_Meses" INTEGER NULL;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'CK_TAB_Colaborador_Politica_HE'
        AND conrelid = 'public."TAB_Colaborador"'::regclass
    ) THEN
      ALTER TABLE public."TAB_Colaborador"
        ADD CONSTRAINT "CK_TAB_Colaborador_Politica_HE"
        CHECK (
          "Tpo_Politica_Hora_Extra" IS NULL
          OR "Tpo_Politica_Hora_Extra" IN ('hibrido', 'banco_horas', 'pagamento')
        );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'CK_TAB_Colaborador_Prazo_Banco'
        AND conrelid = 'public."TAB_Colaborador"'::regclass
    ) THEN
      ALTER TABLE public."TAB_Colaborador"
        ADD CONSTRAINT "CK_TAB_Colaborador_Prazo_Banco"
        CHECK (
          "Num_Prazo_Banco_Meses" IS NULL
          OR ("Num_Prazo_Banco_Meses" BETWEEN 1 AND 12)
        );
    END IF;
  END IF;
END $$;

-- 2. Extrato de Banco de Horas (Ledger auditável)
CREATE TABLE IF NOT EXISTS public."TAB_Banco_Horas_Movimento" (
  "Idf_Movimento" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "Idf_Empresa" UUID NULL REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
  "Idf_Colaborador" UUID NOT NULL REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE CASCADE,
  "Idf_Turno" UUID NULL REFERENCES public."TAB_Escala_Turno"("Idf_Turno") ON DELETE SET NULL,
  "Idf_Solicitacao" UUID NULL REFERENCES public."TAB_Solicitacao_Colaborador"("Idf_Solicitacao") ON DELETE SET NULL,
  "Dta_Referencia" DATE NOT NULL,
  "Tpo_Movimento" VARCHAR(40) NOT NULL CHECK (
    "Tpo_Movimento" IN (
      'credito_he',
      'debito_atraso',
      'debito_saida_antecipada',
      'compensacao_folga',
      'pagamento_folha',
      'ajuste_manual',
      'expiracao'
    )
  ),
  "Num_Minutos" INTEGER NOT NULL,
  "Tpo_Destino_He" VARCHAR(30) NULL CHECK (
    "Tpo_Destino_He" IS NULL
    OR "Tpo_Destino_He" IN ('banco_horas', 'pagamento_50', 'pagamento_100')
  ),
  "Num_Fator_Multiplicador" NUMERIC(4, 2) NOT NULL DEFAULT 1.00,
  "Dta_Vencimento" DATE NULL,
  "Des_Motivo" TEXT NULL,
  "Idf_Criado_Por" UUID NULL REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE SET NULL,
  "Dta_Criacao" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Índices de consulta e unicidade idempotente por origem
CREATE INDEX IF NOT EXISTS "IX_TAB_Banco_Horas_Colab_Data"
  ON public."TAB_Banco_Horas_Movimento" ("Idf_Colaborador", "Dta_Referencia" DESC);

CREATE INDEX IF NOT EXISTS "IX_TAB_Banco_Horas_Empresa_Data"
  ON public."TAB_Banco_Horas_Movimento" ("Idf_Empresa", "Dta_Referencia" DESC);

CREATE UNIQUE INDEX IF NOT EXISTS "UX_TAB_Banco_Horas_Turno_Tipo"
  ON public."TAB_Banco_Horas_Movimento" ("Idf_Turno", "Tpo_Movimento")
  WHERE "Idf_Turno" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "UX_TAB_Banco_Horas_Solic_Tipo"
  ON public."TAB_Banco_Horas_Movimento" ("Idf_Solicitacao", "Tpo_Movimento")
  WHERE "Idf_Solicitacao" IS NOT NULL;

-- 4. RLS Multi-Tenant Estrito
ALTER TABLE IF EXISTS public."TAB_Banco_Horas_Movimento" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF to_regclass('public."TAB_Banco_Horas_Movimento"') IS NOT NULL
     AND to_regprocedure('public.fn_rls_colaborador_id()') IS NOT NULL
     AND to_regprocedure('public.fn_rls_is_gestor()') IS NOT NULL
     AND to_regprocedure('public.fn_rls_company_id()') IS NOT NULL THEN

    DROP POLICY IF EXISTS "rls_banco_horas_select_own" ON public."TAB_Banco_Horas_Movimento";
    DROP POLICY IF EXISTS "rls_banco_horas_select_gestor" ON public."TAB_Banco_Horas_Movimento";
    DROP POLICY IF EXISTS "rls_banco_horas_insert_gestor" ON public."TAB_Banco_Horas_Movimento";
    DROP POLICY IF EXISTS "rls_banco_horas_update_gestor" ON public."TAB_Banco_Horas_Movimento";
    DROP POLICY IF EXISTS "rls_banco_horas_delete_gestor" ON public."TAB_Banco_Horas_Movimento";

    CREATE POLICY "rls_banco_horas_select_own" ON public."TAB_Banco_Horas_Movimento"
      FOR SELECT TO authenticated
      USING ("Idf_Colaborador" = public.fn_rls_colaborador_id());

    CREATE POLICY "rls_banco_horas_select_gestor" ON public."TAB_Banco_Horas_Movimento"
      FOR SELECT TO authenticated
      USING (
        public.fn_rls_is_gestor()
        AND EXISTS (
          SELECT 1 FROM public."TAB_Colaborador" c
          WHERE c."Idf_Colaborador" = "TAB_Banco_Horas_Movimento"."Idf_Colaborador"
            AND c."Idf_Empresa" = public.fn_rls_company_id()
        )
      );

    CREATE POLICY "rls_banco_horas_insert_gestor" ON public."TAB_Banco_Horas_Movimento"
      FOR INSERT TO authenticated
      WITH CHECK (
        public.fn_rls_is_gestor()
        AND EXISTS (
          SELECT 1 FROM public."TAB_Colaborador" c
          WHERE c."Idf_Colaborador" = "TAB_Banco_Horas_Movimento"."Idf_Colaborador"
            AND c."Idf_Empresa" = public.fn_rls_company_id()
        )
      );

    CREATE POLICY "rls_banco_horas_update_gestor" ON public."TAB_Banco_Horas_Movimento"
      FOR UPDATE TO authenticated
      USING (
        public.fn_rls_is_gestor()
        AND EXISTS (
          SELECT 1 FROM public."TAB_Colaborador" c
          WHERE c."Idf_Colaborador" = "TAB_Banco_Horas_Movimento"."Idf_Colaborador"
            AND c."Idf_Empresa" = public.fn_rls_company_id()
        )
      )
      WITH CHECK (
        public.fn_rls_is_gestor()
        AND EXISTS (
          SELECT 1 FROM public."TAB_Colaborador" c
          WHERE c."Idf_Colaborador" = "TAB_Banco_Horas_Movimento"."Idf_Colaborador"
            AND c."Idf_Empresa" = public.fn_rls_company_id()
        )
      );

    CREATE POLICY "rls_banco_horas_delete_gestor" ON public."TAB_Banco_Horas_Movimento"
      FOR DELETE TO authenticated
      USING (
        public.fn_rls_is_gestor()
        AND EXISTS (
          SELECT 1 FROM public."TAB_Colaborador" c
          WHERE c."Idf_Colaborador" = "TAB_Banco_Horas_Movimento"."Idf_Colaborador"
            AND c."Idf_Empresa" = public.fn_rls_company_id()
        )
      );
  END IF;
END $$;
