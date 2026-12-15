-- ============================================================================
-- SCRIPT 14: HOTFIX RPC fn_reservar_vaga_treinamento (BUG PL/pgSQL FOUND)
-- ============================================================================
-- Corrige o bug onde "SELECT COUNT(*) INTO v_ocupadas" sobrescrevia a flag
-- implicita FOUND em PL/pgSQL para TRUE, fazendo "IF FOUND THEN UPDATE ..."
-- tentar atualizar WHERE "Idf_Inscricao" = NULL e retornar inscricao_id NULL
-- sem gravar a nova inscricao em "TAB_Treinamento_Inscricao".
-- Idempotente: pode ser executado a qualquer momento no SQL Editor do Supabase.
-- ============================================================================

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

NOTIFY pgrst, 'reload schema';
