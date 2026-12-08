# escola-messenger (nome provisório)

Plataforma self-hosted de comunicação e acompanhamento escolar (PWA, white-label).

## Estado

Funcional (E1–E8): cadastros, mural, calendário, conversas, aplicativo com avisos push, frequência, rotina diária, biblioteca, enfermaria (alertas, medicamentos), autorizações digitais, ocorrências e perfil 360º. Histórico de decisões e estado do código em `CLAUDE.md`.

## Documentação

- `docs/INSTALACAO.md` — instalar no servidor da escola.
- `docs/OPERACAO.md` — backup, restauração, atualização, contas, monitoramento.
- `docs/MANUAL-DO-USUARIO.md` — uso por perfil.
- `docs/TREINAMENTO.md` — roteiro de treinamento para professores e secretaria.
- `docs/TREINAMENTO-GESTAO.md` — roteiro de treinamento para coordenação e direção.
- `docs/TREINAMENTO-APOIO.md` — roteiro de treinamento para enfermaria, cozinha e biblioteca.
- `docs/TREINAMENTO-FAMILIAS.md` — reunião, plantão de instalação, cartilha e mensagens para as famílias.
- `docs/TREINAMENTO-ADMINISTRACAO.md` — roteiro de treinamento para a administração da escola e a TI.
- `docs/PILOTO-PASSO-A-PASSO.md` — plano de 4 semanas do piloto na escola.
- `docs/SEGURANCA-E-LGPD.md` e `docs/lgpd/` — controles técnicos, responsabilidades da escola e modelos (política de privacidade, RIPD, plano de incidentes) **sujeitos a revisão jurídica**.
- `docs/VALIDACAO-PILOTO.md` — roteiro de validação com a escola piloto (E9).
- `docs/ARQUITETURA.md` — para quem evolui o código.
- `NOTICE` — licenças de terceiros.

## Instalação (servidor com Docker)

```bash
cd deploy
```

```bash
sh scripts/install.sh --public-url https://escola.com.br/messenger --base-path /messenger \
  --school-name "Nome da Escola" --school-slug nome-da-escola \
  --admin-name "Nome" --admin-email admin@escola.com.br
```

O instalador gera os segredos em `deploy/.env`, aplica as migrations, cria a escola e o primeiro administrador (a senha inicial aparece uma única vez) e sobe o app em `127.0.0.1:3000`. O proxy reverso da escola (Caddy ou Nginx) publica esse endereço com TLS e deve repassar `X-Forwarded-For` e `X-Forwarded-Proto`. Mudar o caminho base exige rodar o instalador de novo (a imagem é reconstruída). Para atualizar para uma nova versão: `sh scripts/update.sh` (faz backup antes). Exemplos de proxy em `deploy/proxy/`.

## Desenvolvimento

Requer Node >= 22.18 e PostgreSQL 16 com o papel `escola_app` criado (ver `deploy/db-init`).

```bash
npm ci
```

```bash
npm test
```

```bash
MIGRATIONS_DIR=packages/db/migrations sh deploy/scripts/migrate.sh
```

```bash
sh packages/db/tests/isolation.sh
```

Crie a escola com `node scripts/bootstrap.ts` (variáveis no cabeçalho do arquivo) e ponha em `apps/web/.env.local`: `DATABASE_URL`, `SCHOOL_ID`, `AUTH_SECRET`, `PUBLIC_URL`.

```bash
BASE_PATH=/messenger npm run dev
```

Testes de ponta a ponta, com o app em execução:

```bash
E2E_BASE_URL=http://localhost:3000/messenger npm run test:e2e
```

## Backup

`backup.sh` criptografa com `BACKUP_PASSPHRASE` (gerada pelo `install.sh` no `.env`). Guarde uma cópia da senha fora do servidor: sem ela o backup não é restaurável. `restore.sh arquivo --confirm` substitui todos os dados.

## Decisões de permissão que a escola pode alterar

A matriz padrão está em `packages/core/src/policy.ts` e é gravada por escola em `role_permissions`. O papel `technical_admin` só alcança configurações, nunca dados de alunos.
