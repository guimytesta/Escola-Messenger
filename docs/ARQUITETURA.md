# Arquitetura (para quem mantém ou evolui o código)

## Visão geral

Monólito modular em Next.js (App Router) + PostgreSQL 16. Sem Redis, sem serviço externo obrigatório. Tudo roda em Docker Compose: `db`, `migrate` (efêmero), `app` (e `bootstrap`, sob demanda).

```
apps/web        Next.js: páginas, ações de servidor, rotas /api, serviços em src/lib/services
packages/core   TypeScript puro: permissões (can/scopeFilter), regras de presença, rotina, CSV, imagens, Web Push, ícones, datas
packages/db     migrations SQL (0001…) + esquema Drizzle + testes de isolamento (isolation.sh)
packages/theme  tokens de aparência (white-label)
deploy/         Dockerfile, Compose, instalador, backup, restauração, atualização, exemplos de proxy
scripts/        bootstrap da escola, verificação de licenças, geração do NOTICE
tests/          serviços e ponta a ponta (contra PostgreSQL e o app em execução)
```

## Regras que não se quebram

1. **Permissão dentro do serviço**, nunca só na página. Todo serviço recebe um `Actor` e chama `ensure`/`allowed` (`lib/services/context.ts`) com a matriz de `packages/core/src/policy.ts`. Páginas e ações só traduzem erros.
2. **Isolamento por escola**: toda tabela tem `school_id` e RLS (`current_school_id()` vem de `app.school_id`, definido por conexão). O usuário do app não é dono das tabelas.
3. **Trava de presença**: tabelas de registro do dia usam o trigger `daily_requires_presence('<coluna_data>')`; a função `student_has_daily_records` (recriada a cada migration que adiciona tabela) alimenta o bloqueio presente→ausente. Nova tabela do dia = trigger + atualizar essa função.
4. **Registros imutáveis** (mensagens, administrações de medicamento, ocorrências, empréstimos): sem `UPDATE`/`DELETE` para o app e triggers de guarda; correções são novos registros ou transições permitidas.
5. **Auditoria** (`lib/audit.ts`) na mesma transação da ação; nunca com texto de mensagem nem conteúdo clínico.
6. **Avisos**: `notifications` na transação + evento em `domain_events` (outbox); o worker (dentro do app) envia push com texto genérico. Novo tipo de aviso = constraints (`notifications`, `notification_preferences`, `domain_events`), `PrefKind`, `outbox.ts`, `communication.ts` (texto e link), preferências em `/aplicativo`.
7. **Sem dependências com licença não permissiva** (`npm run license:check`); atualize o `NOTICE` (`npm run notice`).

## Modelo de acesso

Perfis (`roles`) → matriz recurso×ação×escopo (`all` | `linked`). Responsável: escopo `linked` pelos vínculos (`student_guardians`), com sinalização `view_health` para saúde, sono e higiene. Ocorrências exigem `visibleToGuardian`. Concessões individuais com validade existem em `grants`.

## Ciclo de desenvolvimento

```bash
npm ci
MIGRATIONS_DIR=packages/db/migrations sh deploy/scripts/migrate.sh   # com PG* do dono do banco
npm test && npm run typecheck && npm run license:check && npm run notice:check
sh packages/db/tests/isolation.sh
npm run test:services     # exige DATABASE_URL, SCHOOL_ID e PG*; roda em série
BASE_PATH=/messenger npm run build   # app em execução para: npm run test:e2e
```

Node só remove tipos nos testes: **sem propriedade de parâmetro em construtor e sem `enum`** em código importado por eles. No Drizzle, dentro de `sql\`\`` qualifique colunas à mão (`"students"."id"`) em subconsultas.

## Migrations

Numeradas, idempotentes e aplicadas em ordem por `deploy/scripts/migrate.sh` (tabela `schema_migrations`). Nunca edite uma migration já distribuída: crie a próxima.

## Fora do escopo atual

Migração automática de arquivos do disco para o S3, e-mail além de convites/redefinição (`lib/mailer.ts`, `services/access-mail.ts`), assinatura digital de autorizações.
