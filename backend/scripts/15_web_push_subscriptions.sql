-- ============================================================================
-- SCRIPT 15: INSCRICOES WEB PUSH (PWA / VAPID) - BNE STANDARD
-- ============================================================================
-- Armazena as assinaturas PushSubscription (endpoint, p256dh, auth) vinculadas
-- ao colaborador e empresa para entrega real de notificacoes mesmo com o app
-- ou navegador fechados. Gerenciada exclusivamente via backend/serverless com
-- service_role (sem exposicao de chaves para papel anon).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS public."TAB_Push_Subscription" (
    "Idf_Push_Subscription" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "Idf_Empresa" UUID REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
    "Idf_Colaborador" UUID NOT NULL REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE CASCADE,
    "Des_Endpoint" TEXT NOT NULL,
    "Cod_P256dh" TEXT NOT NULL,
    "Cod_Auth" TEXT NOT NULL,
    "Des_User_Agent" VARCHAR(255),
    "Dta_Cadastro" TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
    "Dta_Atualizacao" TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
    CONSTRAINT "UQ_TAB_Push_Subscription_Endpoint" UNIQUE ("Des_Endpoint")
);

CREATE INDEX IF NOT EXISTS "IX_TAB_Push_Subscription_Colaborador"
    ON public."TAB_Push_Subscription" ("Idf_Colaborador");

CREATE INDEX IF NOT EXISTS "IX_TAB_Push_Subscription_Empresa_Colaborador"
    ON public."TAB_Push_Subscription" ("Idf_Empresa", "Idf_Colaborador");

ALTER TABLE public."TAB_Push_Subscription" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public."TAB_Push_Subscription" FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."TAB_Push_Subscription" TO service_role;

DO $$
DECLARE
    v_has_colab_fn BOOLEAN := (to_regprocedure('public.fn_rls_colaborador_id()') IS NOT NULL);
BEGIN
    IF v_has_colab_fn THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename = 'TAB_Push_Subscription'
              AND policyname = 'rls_push_subscription_own'
        ) THEN
            CREATE POLICY "rls_push_subscription_own" ON public."TAB_Push_Subscription"
                FOR ALL TO authenticated
                USING ("Idf_Colaborador" = public.fn_rls_colaborador_id())
                WITH CHECK ("Idf_Colaborador" = public.fn_rls_colaborador_id());
        END IF;
    END IF;
END $$;
