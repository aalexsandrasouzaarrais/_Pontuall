-- ============================================================================
-- SCRIPT 12: RECONCILIAÇÃO IDEMPOTENTE DE SCHEMA (schema_bne.sql <-> Scripts 01..07)
-- ============================================================================
-- Este script uniformiza divergências entre ambientes inicializados pelo
-- backend/database/schema_bne.sql e ambientes que receberam scripts 01..07.
-- Pode ser executado com segurança várias vezes no SQL Editor do Supabase.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Reconciliação de TAB_Empresa
DO $$
BEGIN
  IF to_regclass('public."TAB_Empresa"') IS NOT NULL THEN
    -- Renomeia Num_Cnpj -> Num_CNPJ caso criado pelo schema_bne.sql antigo
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'TAB_Empresa' AND column_name = 'Num_Cnpj'
    ) AND NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'TAB_Empresa' AND column_name = 'Num_CNPJ'
    ) THEN
      ALTER TABLE public."TAB_Empresa" RENAME COLUMN "Num_Cnpj" TO "Num_CNPJ";
    END IF;

    -- Garante colunas de empresa esperadas pelo backend/frontend
    ALTER TABLE public."TAB_Empresa"
      ADD COLUMN IF NOT EXISTS "Num_CNPJ" VARCHAR(20),
      ADD COLUMN IF NOT EXISTS "Nme_Razao_Social" VARCHAR(200),
      ADD COLUMN IF NOT EXISTS "Nme_Fantasia" VARCHAR(200),
      ADD COLUMN IF NOT EXISTS "Nme_Empresa" VARCHAR(200),
      ADD COLUMN IF NOT EXISTS "Cod_Codigo_Convite" VARCHAR(20),
      ADD COLUMN IF NOT EXISTS "Dat_Criacao" TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
      ADD COLUMN IF NOT EXISTS "Dta_Cadastro" TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW()),
      ADD COLUMN IF NOT EXISTS "Flg_Ativa" BOOLEAN DEFAULT TRUE;

    -- Permite inserts modernos que gravam Nme_Razao_Social/Nme_Fantasia sem Nme_Empresa
    ALTER TABLE public."TAB_Empresa" ALTER COLUMN "Nme_Empresa" DROP NOT NULL;

    UPDATE public."TAB_Empresa"
    SET "Nme_Fantasia" = COALESCE("Nme_Fantasia", "Nme_Empresa", "Nme_Razao_Social"),
        "Nme_Razao_Social" = COALESCE("Nme_Razao_Social", "Nme_Empresa", "Nme_Fantasia")
    WHERE "Nme_Fantasia" IS NULL OR "Nme_Razao_Social" IS NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "UX_TAB_Empresa_Num_CNPJ"
  ON public."TAB_Empresa" ("Num_CNPJ")
  WHERE "Num_CNPJ" IS NOT NULL;

-- 2. Reconciliação de TAB_Colaborador
ALTER TABLE IF EXISTS public."TAB_Colaborador"
  ADD COLUMN IF NOT EXISTS "Idf_Empresa" UUID REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS "Flg_Gestor_Master" BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "Tpo_Contrato" VARCHAR(30) DEFAULT 'CLT',
  ADD COLUMN IF NOT EXISTS "Dta_Inicio_Contrato" DATE,
  ADD COLUMN IF NOT EXISTS "Dta_Fim_Contrato" DATE,
  ADD COLUMN IF NOT EXISTS "Num_Cota_Horas_Mensal" INTEGER DEFAULT 160,
  ADD COLUMN IF NOT EXISTS "Vlr_Hora_Pj" NUMERIC(10, 2) DEFAULT 0.00;

-- 3. Reconciliação de TAB_Gestor_Colaborador
ALTER TABLE IF EXISTS public."TAB_Gestor_Colaborador"
  ADD COLUMN IF NOT EXISTS "Idf_Empresa" UUID REFERENCES public."TAB_Empresa"("Idf_Empresa") ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS "Flg_Gestor_Principal" BOOLEAN DEFAULT TRUE;

UPDATE public."TAB_Gestor_Colaborador" gc
SET "Idf_Empresa" = g."Idf_Empresa"
FROM public."TAB_Colaborador" g
WHERE gc."Idf_Gestor" = g."Idf_Colaborador"
  AND gc."Idf_Empresa" IS NULL
  AND g."Idf_Empresa" IS NOT NULL;

-- 4. Reconciliação de TAB_Relatorio_Pj
ALTER TABLE IF EXISTS public."TAB_Relatorio_Pj"
  ADD COLUMN IF NOT EXISTS "Des_Timesheet_Json" JSONB DEFAULT '[]'::jsonb;

-- 5. Reconciliação de TAB_Nota_Pessoal_Pj (padroniza PK Idf_Nota_Pj e campos extras)
DO $$
BEGIN
  IF to_regclass('public."TAB_Nota_Pessoal_Pj"') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'TAB_Nota_Pessoal_Pj' AND column_name = 'Idf_Nota'
    ) AND NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'TAB_Nota_Pessoal_Pj' AND column_name = 'Idf_Nota_Pj'
    ) THEN
      ALTER TABLE public."TAB_Nota_Pessoal_Pj" RENAME COLUMN "Idf_Nota" TO "Idf_Nota_Pj";
    END IF;

    ALTER TABLE public."TAB_Nota_Pessoal_Pj"
      ADD COLUMN IF NOT EXISTS "Des_Data_Exibicao" VARCHAR(80),
      ADD COLUMN IF NOT EXISTS "Dta_Cadastro" TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc', NOW());
  END IF;
END $$;

-- 6. Reconciliação de TAB_Escala_Pessoal_Pj (alinhada ao pjNotesService.ts / schema_bne.sql)
DO $$
BEGIN
  IF to_regclass('public."TAB_Escala_Pessoal_Pj"') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'TAB_Escala_Pessoal_Pj' AND column_name = 'Idf_Escala_Pessoal_Pj'
    ) AND NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'TAB_Escala_Pessoal_Pj' AND column_name = 'Idf_Escala_Pj'
    ) THEN
      ALTER TABLE public."TAB_Escala_Pessoal_Pj" RENAME COLUMN "Idf_Escala_Pessoal_Pj" TO "Idf_Escala_Pj";
    END IF;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'TAB_Escala_Pessoal_Pj' AND column_name = 'Dta_Agenda'
    ) AND NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'TAB_Escala_Pessoal_Pj' AND column_name = 'Dta_Bloco'
    ) THEN
      ALTER TABLE public."TAB_Escala_Pessoal_Pj" RENAME COLUMN "Dta_Agenda" TO "Dta_Bloco";
    END IF;

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'TAB_Escala_Pessoal_Pj' AND column_name = 'Titulo_Atividade'
    ) AND NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'TAB_Escala_Pessoal_Pj' AND column_name = 'Titulo_Bloco'
    ) THEN
      ALTER TABLE public."TAB_Escala_Pessoal_Pj" RENAME COLUMN "Titulo_Atividade" TO "Titulo_Bloco";
    END IF;

    ALTER TABLE public."TAB_Escala_Pessoal_Pj"
      ADD COLUMN IF NOT EXISTS "Num_Minutos_Intervalo" INTEGER DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "Des_Local_Ou_Cliente" VARCHAR(150);
  END IF;
END $$;

-- 7. Colunas opcionais para metadados/avatares/anexos no chat realtime (quando tabelas existirem)
DO $$
BEGIN
  IF to_regclass('public.chat_channels') IS NOT NULL THEN
    ALTER TABLE public.chat_channels
      ADD COLUMN IF NOT EXISTS badge VARCHAR(60),
      ADD COLUMN IF NOT EXISTS members JSONB,
      ADD COLUMN IF NOT EXISTS avatar TEXT;
  END IF;

  IF to_regclass('public.messages') IS NOT NULL THEN
    ALTER TABLE public.messages
      ADD COLUMN IF NOT EXISTS attachment TEXT,
      ADD COLUMN IF NOT EXISTS channel TEXT,
      ADD COLUMN IF NOT EXISTS recipient_id TEXT;
  END IF;
END $$;

-- 8. Reconciliação de TAB_Solicitacao_Colaborador (períodos, tipos de folga e comprovante)
ALTER TABLE IF EXISTS public."TAB_Solicitacao_Colaborador"
  ADD COLUMN IF NOT EXISTS "Dta_Fim" DATE NULL,
  ADD COLUMN IF NOT EXISTS "Tpo_Folga" VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS "Num_Dias_Folga" INTEGER NULL,
  ADD COLUMN IF NOT EXISTS "Idf_Criado_Por" UUID NULL,
  ADD COLUMN IF NOT EXISTS "Nme_Documento" VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS "Tpo_Documento" VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS "Des_Url_Documento" TEXT NULL;
