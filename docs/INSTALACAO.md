# Instalação

Para quem instala e mantém o servidor da escola. Tempo previsto: cerca de 30 minutos, mais a configuração do domínio.

## O que é necessário

- Um servidor Linux (2 vCPU, 4 GB de RAM e 20 GB de disco bastam para uma escola; as imagens enviadas crescem com o uso).
- **Docker** com o plugin Compose (`docker compose version` deve funcionar) e `openssl`.
- Um domínio com **HTTPS** (obrigatório para o aplicativo no celular e para os avisos push) e um proxy reverso (Caddy ou Nginx) — exemplos em `deploy/proxy/`.
- Saída HTTPS do servidor para os serviços de push (FCM, Apple, Mozilla, Windows). Sem isso o aplicativo funciona, mas sem avisos push.

## Passo a passo

1. Copie esta pasta para o servidor e entre em `deploy/`.
2. Escolha **onde o sistema vai morar**:
   - subdiretório do site da escola (`https://escola.com.br/messenger`) → `--base-path /messenger`;
   - domínio próprio (`https://comunicacao.escola.com.br`) → `--base-path /`.
   O caminho é fixado na construção da imagem; mudar depois exige rodar o instalador de novo.
3. Rode o instalador:

```bash
sh scripts/install.sh --public-url https://escola.com.br/messenger --base-path /messenger \
  --school-name "Nome da Escola" --school-slug nome-da-escola \
  --admin-name "Nome do Administrador" --admin-email admin@escola.com.br
```

   O instalador: gera `deploy/.env` com segredos aleatórios (permissão 600), gera as chaves de avisos push (VAPID), sobe o banco, aplica as migrations, cria a escola e o primeiro administrador, constrói a imagem e sobe o aplicativo em `127.0.0.1:3000`.
   **A senha inicial do administrador aparece uma única vez** no final: anote-a.
4. Configure o proxy reverso (`deploy/proxy/Caddyfile.exemplo` ou `nginx.conf.exemplo`). Pontos que não podem faltar: repassar `X-Forwarded-For` e `X-Forwarded-Proto`; **sem buffer** em `/api/stream` (tempo real); aceitar corpo de até 6 MB (imagens).
5. Abra o endereço no navegador e entre com o administrador. Perfis de gestão **exigem verificação em duas etapas**: o primeiro acesso leva à ativação (aplicativo autenticador no celular). Guarde os códigos de recuperação.
6. **Guarde a `BACKUP_PASSPHRASE`** (está em `deploy/.env`) em um lugar fora do servidor. Sem ela, os backups criptografados não podem ser restaurados.

## Depois de instalar

**Confira a instalação** (dentro de `deploy/`): `sh scripts/verificar.sh`. Ele só lê e mostra `[ OK ]`, `[AVISO]` e `[FALHA]` para o `.env` (segredos, HTTPS, chaves de push), os contêineres, o aplicativo (saúde local e pelo endereço público, cabeçalhos de segurança, Service Worker, manifesto, tempo real, cadastro público recusado, validade do certificado), o banco (migrations, isolamento por escola, usuário sem superpoderes, administradores e 2FA), backup e disco, e a saída para o serviço de push. Termina com a lista do que só dá para conferir à mão. Código de saída 1 se houver falha (`--estrito` conta os avisos também). Sem Docker, use `--sem-docker` com as variáveis `PGHOST/PGUSER/PGPASSWORD/PGDATABASE`.

Ordem sugerida de uso: **Aparência** (cores, cantos e tema) → **Turmas** (níveis, turnos, turmas) → **Alunos** e **Responsáveis** (ou **Importar** por CSV) → **Equipe** (convites) → convidar as famílias. Detalhes em `docs/MANUAL-DO-USUARIO.md`.

## Variáveis (`deploy/.env`)

| Variável | Para que serve |
|---|---|
| `DB_OWNER_USER`, `DB_OWNER_PASSWORD` | Dono do banco (migrations e bootstrap). |
| `APP_DB_PASSWORD` | Senha do usuário restrito que o aplicativo usa. |
| `BACKUP_PASSPHRASE` | Criptografa os backups. **Guarde fora do servidor.** |
| `AUTH_SECRET` | Assina sessões e cifra os segredos do 2FA. **Não troque** depois de em uso (as pessoas teriam de reativar o 2FA). |
| `PUBLIC_URL`, `BASE_PATH` | Endereço público e caminho base (ver acima). |
| `APP_PORT` | Porta local do aplicativo (padrão 3000, só em 127.0.0.1). |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Avisos push. Gerados pelo instalador; `VAPID_SUBJECT` é a `PUBLIC_URL`. **Não compartilhe a chave privada nem troque** (as inscrições existentes deixam de valer). |
| `FCM_SERVICE_ACCOUNT_FILE`, `APNS_KEY_FILE`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID`, `APNS_SANDBOX` | **Aplicativo nas lojas (opcional)**: avisos nativos do Android (Firebase) e do iPhone (Apple). Os arquivos ficam em `deploy/secrets/`. Passo a passo: `docs/APP-LOJAS.md`. |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PREFIX`, `S3_FORCE_PATH_STYLE` | **Arquivos em S3 (opcional)**, ver abaixo. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | **E-mail de convites (opcional)**, ver abaixo. |
| `SCHOOL_ID` | Preenchido pelo instalador. |

O banco **não** publica porta para fora; o aplicativo escuta só em `127.0.0.1`.

## Arquivos em S3 (opcional)

Por padrão as imagens enviadas ficam no disco do servidor (volume `files`). Para guardá-las em um serviço **S3** (AWS S3, MinIO, Backblaze B2, Wasabi, Cloudflare R2 ou outro compatível), crie um **bucket privado** e uma chave de acesso com permissão de ler, gravar, apagar e listar nele, e preencha no `deploy/.env`:

```
S3_BUCKET=escola-arquivos
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
S3_REGION=us-east-1
S3_ENDPOINT=            # vazio = AWS; outros provedores: https://s3.exemplo.com
S3_PREFIX=escola        # opcional: pasta dentro do bucket (permite um bucket para várias instalações)
```

Depois rode `sh scripts/install.sh` (ou `docker compose up -d app`). Pontos importantes:

- **Bucket privado, sempre.** O aplicativo entrega os arquivos só depois de conferir a permissão; um bucket público expõe receitas e fotos de crianças.
- Com `S3_ENDPOINT` o endereçamento é por caminho (`endpoint/bucket/chave`); sem ele, AWS com o bucket no nome do servidor. Ajuste com `S3_FORCE_PATH_STYLE=true|false` se o provedor exigir o outro.
- **Quem já tem arquivos no disco**: eles **não são movidos sozinhos**. Antes de trocar, copie o conteúdo do volume para o bucket com o prefixo configurado (por exemplo `rclone copy /caminho/do/volume s3:escola-arquivos/escola`) e só então reinicie com o S3 ligado; sem isso as imagens antigas deixam de abrir.
- **Backup**: o `backup.sh` continua protegendo o banco, mas **não inclui o bucket**. Use o versionamento/replicação do próprio provedor (ou `rclone sync` agendado para outro bucket). O `restore.sh` restaura o banco; os arquivos voltam do bucket.
- A limpeza automática de arquivos soltos também varre o bucket (apenas o prefixo configurado e chaves no formato do sistema); não coloque outros arquivos nesse prefixo.
- O servidor precisa alcançar o endpoint S3 por HTTPS (ou pela rede interna, se o S3 for seu).

## E-mail de convites (opcional)

Sem configuração, o link de convite/redefinição aparece na tela e a administração o entrega (WhatsApp, pessoalmente…). Para o sistema **enviar o link por e-mail** ao criar o convite ou gerar um novo link, preencha no `deploy/.env` os dados do servidor de e-mail da escola (provedor ou Google Workspace/Microsoft 365 com senha de aplicativo):

```
SMTP_HOST=smtp.exemplo.com.br
SMTP_PORT=587
SMTP_USER=nao-responda@escola.com.br
SMTP_PASS=senha-ou-token-de-aplicativo
SMTP_FROM="Nome da Escola <nao-responda@escola.com.br>"
```

Porta 587 usa STARTTLS (**exigido**: a senha não trafega em texto puro); porta 465, defina `SMTP_SECURE=true`. Depois rode `sh scripts/install.sh` (ou `docker compose up -d app`) para aplicar. O e-mail traz só o nome da escola e o link (nada de aluno), no máximo um por pessoa por minuto; se o envio falhar, a tela avisa e o link continua valendo para entrega manual. Configure SPF/DKIM do domínio remetente para não cair no spam. O token do link nunca vai para logs nem para a auditoria (só "e-mail enviado/falhou").

## Problemas comuns

- *Página em branco ou erros de CSP*: confira `PUBLIC_URL` e `BASE_PATH` (precisam combinar com o endereço real) e reconstrua com o instalador.
- *Login falha logo depois de funcionar*: relógio do servidor fora de hora (use NTP) ou proxy sem `X-Forwarded-Proto`.
- *Mensagens só aparecem ao recarregar*: o proxy está com buffer em `/api/stream`.
- *Aplicativo das lojas sem avisos*: veja **Gerenciar › Configurações › Aplicativo** (mostra o erro de configuração) e `docs/APP-LOJAS.md`, seção "Problemas comuns".
- *Sem avisos push*: confira HTTPS, as três variáveis VAPID e a saída do servidor. No iPhone/iPad, o aplicativo precisa estar instalado na tela inicial.
- *Construção da imagem falha ao baixar (erro 429 do Docker Hub, ou "unexpected status")*: limite de downloads anônimos. Entre com `docker login` ou baixe a imagem base por um espelho (`docker pull mirror.gcr.io/library/node:22-alpine && docker tag mirror.gcr.io/library/node:22-alpine node:22-alpine`) e repita o instalador.
- *Servidor atrás de proxy corporativo*: o `npm ci` da construção precisa de acesso ao registro npm; libere `registry.npmjs.org` ou configure o proxy do Docker.
- Logs: `docker compose logs -f app` (dentro de `deploy/`).
