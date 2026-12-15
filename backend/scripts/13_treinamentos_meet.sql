-- ============================================================================
-- SCRIPT 13: TREINAMENTOS AO VIVO (GOOGLE MEET & PRESENCIAL) - MOVEON / CONECTA
-- ============================================================================
-- Modulo de treinamentos corporativos ao vivo e presenciais, com controle
-- estrito de vagas sem lista de espera, janela de inscricao configuravel
-- (padrao 15 dias), fluxo de aprovacao/reprovacao justificada pelo lider,
-- vinculo automatico com TAB_Escala_Turno, apuracao de presenca via Google
-- Meet / manual, penalidade progressiva de No-Show (N faltas -> N bloqueios)
-- e tabela TAB_Treinamento_Disparo preparada para a Parte 2.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. TABELA DE TREINAMENTOS (CURSOS / TURMAS AO VIVO E PRESENCIAIS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public."TAB_Treinamento" (
    "Idf_Treinamento" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "Idf_Empresa" UUID NOT NULL REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
    "Idf_Criado_Por" UUID REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE SET NULL,
    "Nme_Titulo" VARCHAR(160) NOT NULL,
    "Des_Descricao" TEXT,
    "Tpo_Programa" VARCHAR(30) NOT NULL DEFAULT 'MoveOn'
        CHECK ("Tpo_Programa" IN ('MoveOn', 'Conecta', 'Lideranca')),
    "Tpo_Modalidade" VARCHAR(30) NOT NULL DEFAULT 'meet_ao_vivo'
        CHECK ("Tpo_Modalidade" IN ('meet_ao_vivo', 'presencial')),
    "Url_Meet" TEXT,
    "Cod_Meet_Room" VARCHAR(32),
    "Des_Local" VARCHAR(200),
    "Dta_Inicio" TIMESTAMP WITH TIME ZONE NOT NULL,
    "Dta_Fim" TIMESTAMP WITH TIME ZONE NOT NULL,
    "Dta_Inicio_Inscricao" TIMESTAMP WITH TIME ZONE NOT NULL,
    "Dta_Fim_Inscricao" TIMESTAMP WITH TIME ZONE NOT NULL,
    "Num_Max_Vagas" INTEGER NOT NULL CHECK ("Num_Max_Vagas" >= 1),
    "Num_Percentual_Minimo_Presenca" INTEGER NOT NULL DEFAULT 80
        CHECK ("Num_Percentual_Minimo_Presenca" BETWEEN 1 AND 100),
    "Flg_Obrigatorio" BOOLEAN NOT NULL DEFAULT FALSE,
    "Des_Cargos_Obrigatorios_Json" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "Tpo_Status" VARCHAR(20) NOT NULL DEFAULT 'aberto'
        CHECK ("Tpo_Status" IN ('aberto', 'lotado', 'encerrado', 'cancelado')),
    "Flg_Ativo" BOOLEAN NOT NULL DEFAULT TRUE,
    "Dta_Cadastro" TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
    "Dta_Atualizacao" TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
    CONSTRAINT "CK_TAB_Treinamento_Periodo" CHECK ("Dta_Fim" > "Dta_Inicio"),
    CONSTRAINT "CK_TAB_Treinamento_Janela" CHECK ("Dta_Fim_Inscricao" >= "Dta_Inicio_Inscricao")
);

CREATE INDEX IF NOT EXISTS "IX_TAB_Treinamento_Empresa_Inicio"
    ON public."TAB_Treinamento" ("Idf_Empresa", "Dta_Inicio");

CREATE INDEX IF NOT EXISTS "IX_TAB_Treinamento_Status"
    ON public."TAB_Treinamento" ("Idf_Empresa", "Tpo_Status")
    WHERE "Flg_Ativo" = TRUE;

-- ----------------------------------------------------------------------------
-- 2. TABELA DE INSCRICOES, APROVACAO DO LIDER E PRESENCA
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public."TAB_Treinamento_Inscricao" (
    "Idf_Inscricao" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "Idf_Empresa" UUID NOT NULL REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
    "Idf_Treinamento" UUID NOT NULL REFERENCES public."TAB_Treinamento"("Idf_Treinamento") ON DELETE CASCADE,
    "Idf_Colaborador" UUID NOT NULL REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE CASCADE,
    "Idf_Turno_Vinculado" UUID REFERENCES public."TAB_Escala_Turno"("Idf_Turno") ON DELETE SET NULL,
    "Idf_Inscrito_Por" UUID REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE SET NULL,
    "Idf_Lider_Aprovador" UUID REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE SET NULL,
    "Tpo_Status" VARCHAR(30) NOT NULL DEFAULT 'pendente_lider'
        CHECK ("Tpo_Status" IN ('pendente_lider', 'confirmado', 'reprovado', 'cancelado_antecipado', 'presente', 'noshow')),
    "Num_Minutos_Assistidos" INTEGER NOT NULL DEFAULT 0 CHECK ("Num_Minutos_Assistidos" >= 0),
    "Num_Percentual_Assistido" NUMERIC(5, 2) NOT NULL DEFAULT 0.00
        CHECK ("Num_Percentual_Assistido" BETWEEN 0 AND 100),
    "Tpo_Origem_Presenca" VARCHAR(20)
        CHECK ("Tpo_Origem_Presenca" IS NULL OR "Tpo_Origem_Presenca" IN ('meet_api', 'meet_csv', 'manual')),
    "Des_Justificativa_Lider" TEXT,
    "Des_Justificativa_Ausencia" TEXT,
    "Flg_Ciente_Colaborador" BOOLEAN NOT NULL DEFAULT FALSE,
    "Dta_Inscricao" TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
    "Dta_Decisao" TIMESTAMP WITH TIME ZONE,
    "Dta_Presenca_Apurada" TIMESTAMP WITH TIME ZONE,
    CONSTRAINT "UQ_TAB_Treinamento_Inscricao_Colab" UNIQUE ("Idf_Treinamento", "Idf_Colaborador")
);

CREATE INDEX IF NOT EXISTS "IX_TAB_Treinamento_Inscricao_Treinamento_Status"
    ON public."TAB_Treinamento_Inscricao" ("Idf_Treinamento", "Tpo_Status");

CREATE INDEX IF NOT EXISTS "IX_TAB_Treinamento_Inscricao_Colaborador"
    ON public."TAB_Treinamento_Inscricao" ("Idf_Colaborador", "Idf_Empresa");

-- ----------------------------------------------------------------------------
-- 3. TABELA DE PENALIDADES PROGRESSIVAS DE NO-SHOW (N FALTAS -> N BLOQUEIOS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public."TAB_Treinamento_Penalidade" (
    "Idf_Penalidade" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "Idf_Empresa" UUID NOT NULL REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
    "Idf_Colaborador" UUID NOT NULL REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE CASCADE,
    "Idf_Inscricao_Origem" UUID REFERENCES public."TAB_Treinamento_Inscricao"("Idf_Inscricao") ON DELETE SET NULL,
    "Num_Faltas_Acumuladas" INTEGER NOT NULL DEFAULT 1 CHECK ("Num_Faltas_Acumuladas" >= 1),
    "Num_Treinamentos_Suspensos_Restantes" INTEGER NOT NULL DEFAULT 1 CHECK ("Num_Treinamentos_Suspensos_Restantes" >= 0),
    "Des_Motivo" TEXT,
    "Dta_Registro" TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS "IX_TAB_Treinamento_Penalidade_Colaborador"
    ON public."TAB_Treinamento_Penalidade" ("Idf_Colaborador", "Idf_Empresa", "Dta_Registro" DESC);

-- ----------------------------------------------------------------------------
-- 4. TABELA DE DISPAROS MULTICANAL (CHAT + E-MAIL + REENVIO - PARTE 2)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public."TAB_Treinamento_Disparo" (
    "Idf_Disparo" UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    "Idf_Empresa" UUID NOT NULL REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
    "Idf_Treinamento" UUID NOT NULL REFERENCES public."TAB_Treinamento"("Idf_Treinamento") ON DELETE CASCADE,
    "Idf_Enviado_Por" UUID REFERENCES public."TAB_Colaborador"("Idf_Colaborador") ON DELETE SET NULL,
    "Tpo_Canais" JSONB NOT NULL DEFAULT '["chat","email"]'::jsonb,
    "Num_Vagas_Restantes_No_Envio" INTEGER NOT NULL DEFAULT 0 CHECK ("Num_Vagas_Restantes_No_Envio" >= 0),
    "Num_Destinatarios" INTEGER NOT NULL DEFAULT 0 CHECK ("Num_Destinatarios" >= 0),
    "Des_Mensagem" TEXT,
    "Dta_Envio" TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW())
);

CREATE INDEX IF NOT EXISTS "IX_TAB_Treinamento_Disparo_Treinamento"
    ON public."TAB_Treinamento_Disparo" ("Idf_Treinamento", "Dta_Envio" DESC);

-- ----------------------------------------------------------------------------
-- 5. FUNCAO ATOMICA PARA RESERVAR VAGA SEM LISTA DE ESPERA (LOCK CONCORRENTE)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_reservar_vaga_treinamento(
    p_treinamento_id UUID,
    p_colaborador_id UUID,
    p_inscrito_por UUID DEFAULT NULL,
    p_inscricao_direta_gestor BOOLEAN DEFAULT FALSE,
    p_justificativa_lider TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_treinamento public."TAB_Treinamento"%ROWTYPE;
    v_colab_empresa UUID;
    v_ocupadas INTEGER;
    v_suspensos INTEGER := 0;
    v_existente public."TAB_Treinamento_Inscricao"%ROWTYPE;
    v_existe_inscricao BOOLEAN := FALSE;
    v_novo_status VARCHAR(30);
    v_inscricao_id UUID;
    v_now TIMESTAMP WITH TIME ZONE := TIMEZONE('utc', NOW());
BEGIN
    SELECT *
    INTO v_treinamento
    FROM public."TAB_Treinamento"
    WHERE "Idf_Treinamento" = p_treinamento_id
      AND "Flg_Ativo" = TRUE
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Treinamento não encontrado ou inativo.');
    END IF;

    SELECT "Idf_Empresa"
    INTO v_colab_empresa
    FROM public."TAB_Colaborador"
    WHERE "Idf_Colaborador" = p_colaborador_id
      AND "Flg_Ativo" = TRUE;

    IF v_colab_empresa IS NULL OR v_colab_empresa <> v_treinamento."Idf_Empresa" THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Colaborador não pertence à mesma organização do treinamento.');
    END IF;

    IF v_treinamento."Tpo_Status" IN ('cancelado', 'encerrado') THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Este treinamento não está mais recebendo inscrições.');
    END IF;

    IF NOT p_inscricao_direta_gestor THEN
        IF v_now < v_treinamento."Dta_Inicio_Inscricao" THEN
            RETURN jsonb_build_object('ok', FALSE, 'error', 'A janela de inscrição ainda não foi aberta.');
        END IF;
        IF v_now > v_treinamento."Dta_Fim_Inscricao" OR v_now >= v_treinamento."Dta_Inicio" THEN
            RETURN jsonb_build_object('ok', FALSE, 'error', 'A janela de inscrição para este treinamento foi encerrada.');
        END IF;
    END IF;

    -- Verifica suspensao ativa por No-Show (nao bloqueia cursos obrigatorios nem inscricao direta do gestor)
    IF NOT v_treinamento."Flg_Obrigatorio" AND NOT p_inscricao_direta_gestor THEN
        SELECT COALESCE("Num_Treinamentos_Suspensos_Restantes", 0)
        INTO v_suspensos
        FROM public."TAB_Treinamento_Penalidade"
        WHERE "Idf_Colaborador" = p_colaborador_id
          AND "Idf_Empresa" = v_treinamento."Idf_Empresa"
        ORDER BY "Dta_Registro" DESC
        LIMIT 1;

        IF v_suspensos > 0 THEN
            RETURN jsonb_build_object(
                'ok', FALSE,
                'error', format('Inscrição bloqueada por No-Show anterior (%s treinamento(s) de suspensão restante(s)).', v_suspensos)
            );
        END IF;
    END IF;

    SELECT *
    INTO v_existente
    FROM public."TAB_Treinamento_Inscricao"
    WHERE "Idf_Treinamento" = p_treinamento_id
      AND "Idf_Colaborador" = p_colaborador_id
    FOR UPDATE;

    v_existe_inscricao := FOUND;

    IF v_existe_inscricao AND v_existente."Tpo_Status" IN ('pendente_lider', 'confirmado', 'presente', 'noshow') THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Colaborador já possui inscrição registrada neste treinamento.');
    END IF;

    SELECT COUNT(*)
    INTO v_ocupadas
    FROM public."TAB_Treinamento_Inscricao"
    WHERE "Idf_Treinamento" = p_treinamento_id
      AND "Tpo_Status" IN ('pendente_lider', 'confirmado', 'presente', 'noshow');

    IF v_ocupadas >= v_treinamento."Num_Max_Vagas" THEN
        UPDATE public."TAB_Treinamento"
        SET "Tpo_Status" = 'lotado',
            "Dta_Atualizacao" = v_now
        WHERE "Idf_Treinamento" = p_treinamento_id
          AND "Tpo_Status" = 'aberto';

        RETURN jsonb_build_object('ok', FALSE, 'error', 'Vagas esgotadas para esta turma (sem lista de espera).');
    END IF;

    v_novo_status := CASE WHEN p_inscricao_direta_gestor THEN 'confirmado' ELSE 'pendente_lider' END;

    IF v_existe_inscricao THEN
        UPDATE public."TAB_Treinamento_Inscricao"
        SET "Tpo_Status" = v_novo_status,
            "Idf_Inscrito_Por" = COALESCE(p_inscrito_por, p_colaborador_id),
            "Idf_Lider_Aprovador" = CASE WHEN p_inscricao_direta_gestor THEN p_inscrito_por ELSE NULL END,
            "Des_Justificativa_Lider" = CASE WHEN p_inscricao_direta_gestor THEN p_justificativa_lider ELSE NULL END,
            "Des_Justificativa_Ausencia" = NULL,
            "Flg_Ciente_Colaborador" = p_inscricao_direta_gestor,
            "Dta_Inscricao" = v_now,
            "Dta_Decisao" = CASE WHEN p_inscricao_direta_gestor THEN v_now ELSE NULL END
        WHERE "Idf_Inscricao" = v_existente."Idf_Inscricao"
        RETURNING "Idf_Inscricao" INTO v_inscricao_id;
    ELSE
        INSERT INTO public."TAB_Treinamento_Inscricao" (
            "Idf_Empresa",
            "Idf_Treinamento",
            "Idf_Colaborador",
            "Idf_Inscrito_Por",
            "Idf_Lider_Aprovador",
            "Tpo_Status",
            "Des_Justificativa_Lider",
            "Flg_Ciente_Colaborador",
            "Dta_Inscricao",
            "Dta_Decisao"
        )
        VALUES (
            v_treinamento."Idf_Empresa",
            p_treinamento_id,
            p_colaborador_id,
            COALESCE(p_inscrito_por, p_colaborador_id),
            CASE WHEN p_inscricao_direta_gestor THEN p_inscrito_por ELSE NULL END,
            v_novo_status,
            CASE WHEN p_inscricao_direta_gestor THEN p_justificativa_lider ELSE NULL END,
            p_inscricao_direta_gestor,
            v_now,
            CASE WHEN p_inscricao_direta_gestor THEN v_now ELSE NULL END
        )
        RETURNING "Idf_Inscricao" INTO v_inscricao_id;
    END IF;

    IF v_inscricao_id IS NULL THEN
        RETURN jsonb_build_object('ok', FALSE, 'error', 'Não foi possível gravar a inscrição no banco de dados.');
    END IF;

    v_ocupadas := v_ocupadas + 1;
    IF v_ocupadas >= v_treinamento."Num_Max_Vagas" THEN
        UPDATE public."TAB_Treinamento"
        SET "Tpo_Status" = 'lotado',
            "Dta_Atualizacao" = v_now
        WHERE "Idf_Treinamento" = p_treinamento_id;
    END IF;

    RETURN jsonb_build_object(
        'ok', TRUE,
        'inscricao_id', v_inscricao_id,
        'status', v_novo_status,
        'vagas_restantes', GREATEST(0, v_treinamento."Num_Max_Vagas" - v_ocupadas)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.fn_reservar_vaga_treinamento(UUID, UUID, UUID, BOOLEAN, TEXT)
    TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS) MULTI-TENANT COMPATIVEL COM SCRIPTS 07 E 10
-- ----------------------------------------------------------------------------
ALTER TABLE public."TAB_Treinamento" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TAB_Treinamento_Inscricao" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TAB_Treinamento_Penalidade" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TAB_Treinamento_Disparo" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    v_has_strict_rls BOOLEAN := (to_regprocedure('public.fn_rls_company_id()') IS NOT NULL);
BEGIN
    IF v_has_strict_rls THEN
        -- Ambiente com Script 10 aplicado: isolamento estrito via app_metadata + service_role
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'TAB_Treinamento' AND policyname = 'rls_treinamento_company') THEN
            CREATE POLICY "rls_treinamento_company" ON public."TAB_Treinamento"
                FOR ALL TO authenticated
                USING ("Idf_Empresa" = public.fn_rls_company_id())
                WITH CHECK ("Idf_Empresa" = public.fn_rls_company_id());
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'TAB_Treinamento_Inscricao' AND policyname = 'rls_treinamento_inscricao_company') THEN
            CREATE POLICY "rls_treinamento_inscricao_company" ON public."TAB_Treinamento_Inscricao"
                FOR ALL TO authenticated
                USING ("Idf_Empresa" = public.fn_rls_company_id())
                WITH CHECK ("Idf_Empresa" = public.fn_rls_company_id());
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'TAB_Treinamento_Penalidade' AND policyname = 'rls_treinamento_penalidade_company') THEN
            CREATE POLICY "rls_treinamento_penalidade_company" ON public."TAB_Treinamento_Penalidade"
                FOR ALL TO authenticated
                USING ("Idf_Empresa" = public.fn_rls_company_id())
                WITH CHECK ("Idf_Empresa" = public.fn_rls_company_id());
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'TAB_Treinamento_Disparo' AND policyname = 'rls_treinamento_disparo_company') THEN
            CREATE POLICY "rls_treinamento_disparo_company" ON public."TAB_Treinamento_Disparo"
                FOR ALL TO authenticated
                USING ("Idf_Empresa" = public.fn_rls_company_id())
                WITH CHECK ("Idf_Empresa" = public.fn_rls_company_id());
        END IF;
    ELSE
        -- Ambiente compativel com Scripts 01..07 antes da ativacao estrita do Script 10
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'TAB_Treinamento' AND policyname = 'Permitir acesso completo a TAB_Treinamento') THEN
            CREATE POLICY "Permitir acesso completo a TAB_Treinamento" ON public."TAB_Treinamento"
                FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true);
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'TAB_Treinamento_Inscricao' AND policyname = 'Permitir acesso completo a TAB_Treinamento_Inscricao') THEN
            CREATE POLICY "Permitir acesso completo a TAB_Treinamento_Inscricao" ON public."TAB_Treinamento_Inscricao"
                FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true);
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'TAB_Treinamento_Penalidade' AND policyname = 'Permitir acesso completo a TAB_Treinamento_Penalidade') THEN
            CREATE POLICY "Permitir acesso completo a TAB_Treinamento_Penalidade" ON public."TAB_Treinamento_Penalidade"
                FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true);
        END IF;

        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'TAB_Treinamento_Disparo' AND policyname = 'Permitir acesso completo a TAB_Treinamento_Disparo') THEN
            CREATE POLICY "Permitir acesso completo a TAB_Treinamento_Disparo" ON public."TAB_Treinamento_Disparo"
                FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true);
        END IF;
    END IF;
END $$;
