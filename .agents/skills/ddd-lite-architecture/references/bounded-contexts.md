# Bounded Contexts e Mapa Arquitetural — Pontuall (DDD-Lite)

Documento de referência vinculado à skill [DDD-Lite Architecture](../SKILL.md).

---

## 1. Mapa de Bounded Contexts Atuais

| Bounded Context | Responsabilidade de Negócio | Frontend (`frontend/src/modules/`) | Backend / Serverless | Tabelas Principais (`TAB_`) |
| :--- | :--- | :--- | :--- | :--- |
| **`auth`** | Login (e-mail/matrícula), cadastro de gestor, reset de senha, colaboradores e perfis RBAC | `auth/` (`domain`, `components`, `services`, `assets`, `__tests__`) | `backend/src/modules/auth/authRoutes.ts`, `frontend/api/auth/*.js` | `TAB_Colaborador`, `TAB_Empresa`, `TAB_Colaborador_Empresa`, `TAB_Gestor_Colaborador`, `TAB_Password_Reset_Token` |
| **`attendance`** | Batida de ponto digital, geofence/GPS, jornada do colaborador, horas/notas/entregas PJ | `attendance/` (`components`, `services`) | `backend/src/modules/attendance/attendanceRoutes.ts`, `frontend/api/attendance/check-in.js` | `TAB_Registro_Ponto`, `TAB_Relatorio_Pj`, `TAB_Nota_Pessoal_Pj`, `TAB_Escala_Pessoal_Pj` |
| **`shifts`** | Escalas, turnos, templates, calendário Orbit, matriz gerencial, KPIs e relatórios consolidados | `shifts/` (`components`, `services`) | `backend/src/modules/shifts/shiftRoutes.ts` | `TAB_Escala_Turno`, `TAB_Lembrete`, `TAB_Lembrete_Colaborador` |
| **`justifications`** | Envio e análise de atestados médicos e justificativas de atraso/HE/esquecimento | `justifications/` (`components`) | `frontend/src/modules/requests/services/requestService.ts` | `TAB_Justificativa_Ausencia`, `TAB_Justificativa_Falta` |
| **`requests`** | Solicitações de folga, trocas de turno e fluxo de homologação | `requests/` (`components`, `services`) | `backend/src/modules/requests/requestRoutes.ts` | `TAB_Solicitacao_Folga`, `TAB_Solicitacao_Colaborador` |
| **`manager`** | Consolidação gerencial, dashboard analítico (`dashboard/`), gestão de colaboradores, folha e aprovação PJ | `manager/` (`components`, `components/dashboard`) | Consome rotas de `auth`, `shifts`, `requests`, `attendance` | `TAB_Colaborador`, `TAB_Escala_Turno`, `TAB_Relatorio_Pj` |
| **`chat`** | Mensageria interna e canais de equipe escopados por empresa/usuário | `chat/` (`components`, `services`) | `chatService.ts` + sanitização em `shared/utils/chatUtils.ts` | `TAB_Mensagem_Chat`, `messages`, `chat_channels` |
| **`notifications`** | Avisos operacionais com soft-delete e retenção de 60 dias | `notifications/` (`components`, `services`) | Queries e regras em `notifications/services/` | `TAB_Notificacao` |
| **`contracts`** | Gestão de contratos PJ | `contracts/` (`components`) | `TAB_Contrato_Pj` | `TAB_Contrato_Pj` |
| **`storage`** | Buckets privados e URLs assinadas temporárias para atestados e documentos | `frontend/src/shared/services/storageService.ts` | `backend/src/modules/storage/storageRoutes.ts`, `frontend/api/storage/*.js` | Buckets privados Supabase Storage (`atestados`, `documentos`) |
| **`shared`** | Shared Kernel (segurança, datas, geolocalização, sanitização XSS/CSV/PostgREST, UI base, PWA) | `frontend/src/shared/` (`components`, `hooks`, `services`, `utils`, `context`) | `backend/src/shared/` (`authSecurity.ts`, `supabase.ts`) | Transversal (sem posse exclusiva de entidades) |

---

## 2. Estrutura Canônica de um Módulo

### Frontend (`frontend/src/modules/<contexto>/`)

Diretórios permitidos:
- `domain/` — regras de negócio puras, validações, cálculos e invariantes de domínio (sem React/Supabase/DOM)
- `application/` — casos de uso complexos que coordenam múltiplas entidades ou serviços (opcional)
- `services/` — repositórios Supabase, chamadas HTTP e mapeadores DTO (`TAB_*`) ↔ Domínio
- `components/` — componentes React finos (UI e interação)
- `hooks/` — hooks específicos do contexto (opcional)
- `types/` — tipos locais do contexto quando não forem globais em `frontend/src/types/` (opcional)
- `utils/` — helpers estritamente específicos da apresentação do módulo (opcional)
- `assets/` — CSS/imagens locais do módulo (opcional)
- `__tests__/` — testes unitários e de regressão do módulo (opcional)

### Backend (`backend/src/modules/<contexto>/`)

- `<contexto>Routes.ts` (ou diretório `routes/`) — validação HTTP, autenticação (`requireAuth` / `requireRole`), isolamento multi-tenant e resposta JSON padronizada
- `domain/` — regras puras compartilhadas no servidor (opcional)
- `application/` / `services/` / `repositories/` — casos de uso e acesso ao PostgreSQL/Supabase (opcional)
- `types/` / `utils/` / `__tests__/` — contratos, utilitários locais e testes (opcional)
- Toda rota `*Routes.ts` deve estar registrada em `backend/src/server.ts`.

---

## 3. Convenção BNE (`TAB_`) para Tabelas e Colunas

| Prefixo | Significado | Exemplos |
| :--- | :--- | :--- |
| **`TAB_`** | Tabela relacional no PostgreSQL/Supabase | `TAB_Colaborador`, `TAB_Escala_Turno`, `TAB_Registro_Ponto` |
| **`Idf_`** | Identificador / chave primária ou estrangeira | `Idf_Colaborador`, `Idf_Empresa`, `Idf_Turno`, `Idf_Lembrete` |
| **`Nme_`** | Nome próprio ou título nominal | `Nme_Colaborador`, `Nme_Empresa` |
| **`Eml_`** | Endereço de e-mail | `Eml_Corporativo`, `Eml_Secundario` |
| **`Cod_`** | Código, matrícula ou hash de token | `Cod_Matricula`, `Cod_Token_Hash` |
| **`Dta_`** | Data ou carimbo data/hora | `Dta_Hora_Registro`, `Dta_Ausencia`, `Dta_Expira_Em` |
| **`Tpo_`** | Tipo, categoria ou status enumerado | `Tpo_Perfil`, `Tpo_Registro`, `Tpo_Status` |
| **`Flg_`** | Booleano (bandeira verdadeira/falsa) | `Flg_Ativo`, `Flg_Gestor_Master`, `Flg_Gps_Validado`, `Flg_Utilizado` |
| **`Des_`** | Descrição textual ou endereço | `Des_Endereco`, `Des_Motivo` |
| **`Num_`** | Valor numérico / métrica / coordenada | `Num_Latitude`, `Num_Longitude` |

---

## 4. Evolução Arquitetural Contínua (DDD-Lite Estrito Ativo)

Todas as 5 violações anteriores de fronteira (`ProfileEditModal.tsx` importando `modules/`, e acesso direto ao cliente `supabase` em `EmployeeMainView.tsx`, `LoginView.tsx`, `ChatModal.tsx` e `ManagerMatrixGrid.tsx`) foram **eliminadas**, e o validador [check-ddd-lite.mjs](../scripts/check-ddd-lite.mjs) opera sem allowlist legada (**0 erros e 0 avisos mesmo em `--strict`**).

Pontos opcionais de evolução gradual ao mexer em arquivos grandes:
1. **Regras puras de domínio hospedadas em `shared/utils/`:**
   - Regras de negócio específicas de ponto/escala/analytics (`attendanceUtils.ts`, `attendanceAnalytics.ts`, `shiftValidation.ts`, regras CLT em `dateUtils.ts`) podem permanecer acessíveis em `shared/utils/` enquanto múltiplos contextos as consomem, ou migrar gradualmente para `modules/<ctx>/domain/` (como já feito em `auth/domain/passwordVerification.ts`).
2. **Modularização de arquivos legados extensos:**
   - Quebrar gradualmente blocos extensos de UI/orquestração em `ManagerMatrixGrid.tsx`, `EmployeeMainView.tsx` e `backend/src/modules/auth/authRoutes.ts` em subcomponentes, hooks e serviços menores dentro dos respectivos módulos.
