---
name: ddd-lite-architecture
description: >-
  Enforces and guides the DDD-Lite architecture across the Pontuall codebase
  (frontend React/Vite modules, Express backend modules, Vercel serverless APIs,
  and BNE TAB_ database conventions). Use whenever creating new features, modules,
  services, routes, database tables, refactoring existing code, or reviewing PRs
  to keep bounded contexts isolated and domain logic pure.
---

# Arquitetura DDD-Lite — Pontuall

Esta skill define as regras arquiteturais oficiais do **Pontuall** baseadas em **DDD-Lite** e na convenção de dados **BNE (`TAB_`)**. Use este guia como critério obrigatório ao criar módulos, funcionalidades, endpoints, consultas ao banco, refatorações ou revisões de Pull Request.

---

## 1. Objetivo e Camadas DDD-Lite

O sistema organiza funcionalidades por **Bounded Contexts** (domínios de negócio) sob `frontend/src/modules/<contexto>/`, `backend/src/modules/<contexto>/` e `frontend/api/<contexto>/`, com um **Shared Kernel** transversal em `shared/`.

Cada módulo deve manter separação pragmática em **4 camadas** (sem over-engineering):

1. **Domínio (`domain/` ou regras puras dedicadas):**
   - Contém regras de negócio puras (cálculo de jornada CLT, tolerância de ponto, validação de conflitos, Entities/Value Objects).
   - **Proibido:** importar React, Express, `@supabase/supabase-js`, `window`, `document`, `fetch` ou bibliotecas de UI.
2. **Aplicação e Infraestrutura do Módulo (`application/` / `services/` / `repositories/`):**
   - Orquestra casos de uso, persistência no Supabase/API e mapeamento **DTO (`TAB_*`) ↔ Modelo de Domínio**.
   - Garante autenticação, RBAC e isolamento multi-tenant (`Idf_Empresa`) antes de persistir ou retornar dados.
3. **Apresentação / Transporte (`components/`, `hooks/`, `routes/`):**
   - Componentes React, hooks de tela, rotas Express (`backend/src/modules/<ctx>/*Routes.ts`) e handlers Vercel (`frontend/api/<ctx>/`).
   - Devem permanecer **finos**: validam entrada, controlam estado de UI/HTTP e delegam regras para `domain/` e I/O para `services/`.
   - Em código novo, **nunca** importar `supabase` diretamente em componentes nem duplicar cálculos de negócio entre telas e exports CSV.
4. **Shared Kernel (`frontend/src/shared/`, `backend/src/shared/`):**
   - Utilitários transversais, clientes de infra, helpers de segurança/sanitização, componentes genéricos de UI e hooks globais sem dependência de regras específicas de módulo.

---

## 2. Regras Obrigatórias de Dependência

| Camada de Origem | Pode Importar | Proibido Importar |
| :--- | :--- | :--- |
| **`components/` / `routes/`** | `domain/`, `services/`, `hooks/`, `types/` do próprio módulo; `shared/` | Acesso direto ao `supabase` em componentes UI novos; lógica de domínio duplicada |
| **`services/` / `application/`** | `domain/`, `types/` do próprio módulo; `shared/` | `components/` (nunca depender da camada de UI) |
| **`domain/`** | `domain/` do mesmo contexto, utilitários puros e `types/` | `react`, `express`, `supabase`, DOM (`window`/`document`), rede (`fetch`) |
| **`shared/`** | Bibliotecas base, `shared/`, `types/` globais | **Qualquer arquivo em `modules/`** (direção única: `modules` → `shared`) |

### Regras Complementares

- **Fronteira entre Bounded Contexts:** evite importar componentes internos ou serviços privados de outro módulo sem necessidade clara; prefira contratos/tipos em `frontend/src/types/index.ts` ou utilitários promovidos para `shared/`.
- **Fonte Única de Verdade (Single Source of Truth):** qualquer regra de negócio (cálculo de horas, tolerância CLT ±10 min, saldo de banco de horas, validação de escala) deve existir em **uma única função pura testada**, reutilizada pela tela do colaborador, painel do gestor e exportações CSV/PDF.
- **Paridade Backend & Serverless:** quando uma mesma regra existir em `backend/src/modules/` e `frontend/api/`, extrair a lógica pura para helpers compartilháveis de segurança/domínio e manter validações idênticas.

---

## 3. Convenção de Dados e Linguagem Ubíqua (Padrão BNE `TAB_`)

- Tabelas no PostgreSQL/Supabase usam prefixo `TAB_` em Pascal_Snake_Case (ex.: `TAB_Colaborador`, `TAB_Escala_Turno`, `TAB_Registro_Ponto`).
- Colunas seguem prefixos semânticos padronizados (`Idf_`, `Nme_`, `Dta_`, `Flg_`, `Tpo_`, `Des_`, `Cod_`, `Eml_`, `Num_`).
- **Isolamento do Schema:** nomes `TAB_*` e prefixos de coluna ficam confinados a `services/`, `repositories/`, rotas de API e scripts SQL. O domínio e os componentes React trabalham exclusivamente com modelos tipados de negócio.

Para consultar o mapa completo de contextos, tabelas e dívida legada do repositório, leia [Bounded Contexts e Mapa Arquitetural](./references/bounded-contexts.md).

---

## 4. Fluxo Passo a Passo para Qualquer Mudança

1. **Identificar o Bounded Context:** consulte [bounded-contexts.md](./references/bounded-contexts.md) e localize o módulo dono do conceito (`auth`, `attendance`, `shifts`, `justifications`, `requests`, `manager`, `chat`, `notifications`, `contracts`, `storage`). Só crie um novo módulo para um domínio realmente independente.
2. **Isolar a Regra no Domínio:** escreva ou atualize a lógica pura em `domain/` (ou utilitário puro equivalente) sem dependências de React/Supabase e adicione testes unitários em Vitest.
3. **Implementar Persistência no Serviço / Rota:** isole queries Supabase, mapeamento `TAB_*` ↔ domínio e validação multi-tenant (`Idf_Empresa`) na camada de serviço ou rota backend/serverless.
4. **Manter Interface / Endpoints Finos:** consuma as funções puras do domínio e os serviços nos componentes React ou rotas HTTP, sem duplicar fórmulas entre visualizações e exportações.
5. **Validar Arquitetura e Qualidade:** execute o validador DDD-Lite junto às verificações de tipo, testes e build antes de abrir PR:

```bash
node .agents/skills/ddd-lite-architecture/scripts/check-ddd-lite.mjs
```

Ao refatorar arquivos legados, valide também em modo estrito:

```bash
node .agents/skills/ddd-lite-architecture/scripts/check-ddd-lite.mjs --strict
```

Em seguida confirme:
- Backend (`backend/`): `npx tsc --noEmit` e `npm run build`
- Frontend (`frontend/`): `npx tsc --noEmit`, `npm test` e `npm run build`

---

## 5. Checklist de Anti-Patterns (Bloqueantes em Code Review)

- [ ] `shared/` importando arquivos de `modules/`
- [ ] Novo componente React em `modules/*/components/` importando `supabase` diretamente
- [ ] Camada `services/` importando de `components/`
- [ ] Camada `domain/` com imports de `react`, `express`, `supabase` ou acesso a DOM/rede
- [ ] Regra de cálculo ou validação duplicada em dois componentes/exportadores diferentes
- [ ] Arquivos de negócio soltos diretamente na raiz de `frontend/src/` fora de `modules/` ou `shared/`
- [ ] Módulo de rotas `backend/src/modules/*/*Routes.ts` criado sem montagem em `backend/src/server.ts`
