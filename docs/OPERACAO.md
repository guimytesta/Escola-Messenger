# Operação

Rotina de quem mantém o sistema no ar. Todos os comandos são executados dentro de `deploy/`.

## Backup

> Com arquivos em **S3** (`docs/INSTALACAO.md`), o `backup.sh` protege só o banco; proteja o bucket pelo versionamento/replicação do provedor.

```bash
sh scripts/backup.sh ./backups 14
```

Gera dois arquivos com a mesma data — banco (`escola-AAAAMMDD-HHMMSS.sql.gz.enc`) e imagens (`….files.tar.gz.enc`) —, criptografados com `BACKUP_PASSPHRASE`, e apaga os mais antigos que 14 dias. **Agende** (cron, diário) e **copie para fora do servidor**:

```
0 2 * * * cd /caminho/deploy && sh scripts/backup.sh ./backups 14
```

Sem `BACKUP_PASSPHRASE` o backup sai sem criptografia (e avisa). Dados de saúde de crianças: mantenha as cópias criptografadas e com acesso restrito.

## Restauração (teste pelo menos uma vez por semestre)

```bash
sh scripts/restore.sh backups/escola-AAAAMMDD-HHMMSS.sql.gz.enc --confirm
```

**Apaga os dados atuais** e restaura banco e imagens (procura o par de imagens pela data). Faça o primeiro teste em outro servidor.

## Atualização

Substitua o código pela nova versão (mantendo `deploy/.env` e `deploy/backups/`) e rode:

```bash
sh scripts/update.sh
```

Faz backup, reconstrói a imagem, aplica as migrations (idempotentes) e reinicia, aguardando o aplicativo responder. **Para voltar atrás**: coloque o código da versão anterior e restaure o backup feito pelo próprio `update.sh`.

## Contas

- **Convite / redefinição de senha**: Equipe → gerar link de uso único (7 dias). Com SMTP configurado (`docs/INSTALACAO.md`), o link também é enviado por e-mail à pessoa; sem SMTP, ou se o envio falhar, a tela mostra o link e a escola o entrega. Convite de responsável (ficha do aluno) funciona do mesmo jeito.
- **Ninguém consegue entrar (administrador único sem senha ou sem o 2FA)**: no servidor, em `deploy/`, rode `sh scripts/recuperar-acesso.sh email@da-escola.com.br` (acrescente `--reset-2fa` se o celular também foi perdido). Imprime um link de definição de senha de uso único (7 dias), invalida links anteriores, encerra as sessões da conta e grava `user.access_recovered` na auditoria (sem o link). Exige acesso ao servidor e ao `.env`; recusa conta suspensa. Entregue o link só à pessoa dona da conta. Mesmo assim, mantenha **ao menos dois** administradores.
- **Celular perdido (2FA)**: um administrador remove o 2FA da pessoa; ela ativa de novo no próximo acesso.
- **Desligamento**: suspender a conta (histórico preservado). Quem tem mensagens não é excluído.
- **Aluno que sai**: marcar como inativo (Alunos → situação). **Excluir definitivamente** (só administração da escola): na ficha do aluno, seção *Excluir aluno definitivamente* — exige digitar o nome completo e informar o motivo. Apaga cadastro, frequência, rotina, saúde e medicamentos (com as receitas), ocorrências, empréstimos, respostas de autorização e conversas com anexos, inclusive os arquivos de imagem. **Permanecem** os responsáveis (podem ter outros filhos) e a auditoria, que guarda só o identificador, o motivo, quem excluiu, quando e as contagens — não o nome. Registros de auditoria antigos do aluno (ex.: alterações de cadastro) também permanecem; se a lei exigir removê-los, o dono do banco faz o expurgo consciente (`app.audit_purge`). **Não há como desfazer**, exceto restaurando um backup — e backups antigos continuam com os dados: defina na política de retenção por quanto tempo são guardados. Para sair da escola sem apagar, use *Inativo*.

## Auditoria

Administração, direção e coordenação consultam Quem fez o quê (login, cadastros, frequência, saúde, ocorrências, autorizações). O registro **não é apagável pelo aplicativo**; o expurgo é só do dono do banco, conscientemente (`SET LOCAL app.audit_purge = 'on'`).

## Saúde do sistema

Rotina: `sh scripts/verificar.sh` (dentro de `deploy/`) confere tudo de uma vez: configuração, contêineres, aplicativo e HTTPS, banco, backup recente, disco e saída para o push. Rode depois de instalar, depois de cada atualização e uma vez por semana; para ver só falhas em automação, use o código de saída (1 = há falha; `--estrito` também para avisos).

- `GET <PUBLIC_URL>/api/health` responde `{"status":"ok"}` (use em monitoramento).
- Espaço em disco: o volume `files` cresce com as imagens; acompanhe o disco do servidor.
- A fila de avisos e o envio de push rodam **dentro** do aplicativo (`DISABLE_WORKER=1` desliga). Eventos antigos e imagens soltas são limpos sozinhos.

## Identidade visual

Logotipo e ícone ficam no mesmo volume `files` (e entram no backup). Troca e remoção pela tela *Logotipo e ícone*; a limpeza automática de arquivos nunca os apaga.

## O que **não** está incluído

E-mail além de convites e redefinições (avisos continuam por push e dentro do aplicativo) e assinatura digital das autorizações.


## Perdi o `.env` (a pasta da instalação foi substituída)

O `deploy/.env` guarda as senhas do banco e as chaves do sistema e **não vai no zip de atualização**. Ao atualizar, copie o código **por cima** da pasta atual (ou copie o `.env` antigo para a pasta nova); nunca apague a pasta antes.

Se o `.env` foi perdido e o sistema continua no ar, os contêineres `db` e `app` ainda guardam os valores. Dentro de `deploy/`:

```bash
sh scripts/recuperar-env.sh
```

O script recria o `.env` (permissão 600) a partir deles. A `BACKUP_PASSPHRASE` não fica nos contêineres: é gerada uma nova, e backups antigos só abrem com a senha antiga. Depois rode `sh scripts/update.sh`. **Não rode `install.sh` sem o `.env` antigo:** ele geraria senhas diferentes das do banco existente.
