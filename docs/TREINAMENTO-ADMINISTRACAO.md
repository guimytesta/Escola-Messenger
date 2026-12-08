# Roteiro de treinamento — administração da escola

Para quem **opera** o sistema: administrador(a) da escola e, quando houver, administrador técnico (TI). É o treinamento mais longo, em **duas sessões de 2 horas** (uma de **instalação e operação**, outra de **gestão do dia a dia e LGPD**). Faça com o servidor de **homologação** (cópia sem dados reais) e as contas de teste dos outros roteiros. Sessão 1 é só para quem mexe no servidor; sessão 2 é para toda a administração.

**Dois perfis, duas responsabilidades**
| | Administração da escola | Administrador técnico |
|---|---|---|
| Alunos, responsáveis, turmas, equipe | sim | **não** (só convida/gerencia contas técnicas) |
| Aparência, logotipo, 2FA por perfil, aviso de ausência | sim | sim |
| Auditoria, exportação e exclusão de dados do titular | sim | **não** (nunca vê dados de alunos) |
| Servidor, backup, atualização | apoia | **responsável** |

Regra de ouro: **ninguém gerencia conta de perfil que não poderia atribuir, nem a própria situação**. O administrador técnico enxerga configurações, nunca dados de alunos.

---

## Sessão 1 — Instalação e operação (2 h, com a TI)

### 1. O que está instalado (15 min)
- Um servidor com Docker: banco **PostgreSQL**, o aplicativo e o proxy (Caddy ou Nginx) com **HTTPS**. Arquivos (imagens) no volume `files` ou, opcionalmente, em **S3**.
- Tudo é da escola: nenhum dado, conta ou chave fica com o desenvolvedor. As chaves de push e a `AUTH_SECRET` são geradas na instalação e ficam no `deploy/.env`.
- **Guardar fora do servidor** (cofre da escola): `deploy/.env` e a **`BACKUP_PASSPHRASE`**. Sem elas não há restauração.

### 2. Instalar e conferir (25 min, em homologação)
- `docs/INSTALACAO.md`: `install.sh`, endereço público, subdiretório (`/messenger`) ou subdomínio, exemplo de proxy em `deploy/proxy/`. **Proxy: desligar o buffering em `/api/stream`** (tempo real das conversas).
- Rodar **`sh scripts/verificar.sh`** e entender cada linha (`[OK]`, `[AVISO]`, `[FALHA]`); conferir `/api/health`; abrir o login; entrar com o primeiro administrador e **ativar o 2FA** (guardar os códigos de recuperação).
- Opcionais: **e-mail de convites** (SMTP) e **S3**; testar cada um (convite chega ao e-mail; imagem enviada abre e o bucket **não** é público).
- *Prática:* instalar do zero em homologação e abrir o aplicativo pelo celular.

### 3. Backup e restauração (30 min)
- `sh scripts/backup.sh ./backups 14`: gera banco + imagens **criptografados**; **agendar no cron** (ex.: 2h da manhã).
- Com S3: o backup cobre só o banco; **versionamento/replicação do bucket** é com o provedor.
- `sh scripts/restore.sh <arquivo> --confirm` **apaga os dados atuais**: o **primeiro teste é em outra máquina**; repetir **a cada semestre** e registrar a data.
- *Prática:* criar um dado de teste, fazer backup, apagar, restaurar e conferir que o dado voltou e o aplicativo respondeu.

### 4. Atualizar e voltar atrás (20 min)
- Substituir o código mantendo `deploy/.env` e `deploy/backups/`; rodar `sh scripts/update.sh` (backup → reconstrução → migrations → reinício → espera o `/api/health`).
- Fazer **sempre fora do horário de aula**, avisar a coordenação e conferir o login depois.
- **Voltar atrás:** código da versão anterior + restaurar o backup que o próprio `update.sh` fez.
- *Prática:* atualizar a homologação com uma versão nova e simular o retorno.

### 5. Saúde, logs e problemas comuns (20 min)
- `/api/health`, `docker compose logs app`, espaço em disco (**acompanhar o crescimento do volume de imagens**), certificado HTTPS (renovação).
- **Acesso perdido:** `sh scripts/recuperar-acesso.sh <e-mail> [--reset-2fa]` gera um link de senha de uso único (fica na auditoria). Treinar uma vez em homologação.
- Push precisa de **saída HTTPS** do servidor para os serviços do Google/Apple/Mozilla; sem isso o sistema funciona, só não há avisos no celular.
- Quando acionar o desenvolvedor: falha de migration, erro persistente em `logs`, suspeita de vazamento (siga o plano de incidentes **antes** de qualquer coisa).

### 6. Avaliação (10 min)
Sem ajuda: localizar e conferir o `.env` e a passphrase, executar um backup, agendá-lo, dizer qual é o primeiro passo ao restaurar.

---

## Sessão 2 — Gestão do dia a dia e LGPD (2 h, administração da escola)

### 1. Estrutura e pessoas (35 min)
- **Gerenciar › Gestão de pessoas** — ordem recomendada: **Turmas** (níveis, turnos, turmas do ano) → **Alunos** e **Responsáveis** (ou **Importar CSV**, com prévia) → **Equipe** (convites) → famílias.
- Cada responsável tem a marca **"ver saúde"** por filho: só liberar onde a escola decidiu e registrar quem decidiu.
- **Equipe:** convidar, **trocar perfil**, **suspender** (quem tem mensagens não se exclui), **remover 2FA** quando alguém perde o celular. Vincular professores às turmas (sem isso ele não vê a turma).
- **Aluno que sai:** marcar **Inativo** (histórico preservado). Não excluir.
- *Prática:* criar turma, importar 5 alunos, convidar professor e família, trocar o perfil de uma conta de teste e suspendê-la.

### 2. Identidade e configurações (20 min)
- **Logotipo e ícone** (imagens **públicas**, aparecem antes do login; quem já instalou o app pode precisar reinstalar para ver o ícone novo), **Aparência** (cores e tema, com verificação de contraste).
- **Segurança:** quais perfis exigem **2FA** (padrão: administração, direção, coordenação e enfermagem). Perfil que exige 2FA e não ativou **fica sem nenhuma permissão** até ativar — avisar antes de endurecer a regra.
- **Aviso de ausência:** configuração do aviso às famílias quando o aluno é marcado ausente (no máximo 1 aviso a cada 6 h por aluno; texto genérico, sem nome).
- **Biblioteca** (*Gerenciar › Biblioteca*): prazo de devolução (padrão 7 dias) e limite de livros por aluno (padrão 2); combine os valores com a bibliotecária e a coordenação. Vale para os próximos empréstimos; os em aberto mantêm o prazo antigo.

### 3. Auditoria (15 min)
- **Gerenciar › Auditoria**: Perfil › Usuário › Aba › Balão › Ação, com data e hora. Exemplos de uso: quem desfez uma ausência, quem liberou uma ocorrência, quem baixou a planilha de uma autorização, quem exportou os dados de um aluno.
- O registro **não é apagável** pelo aplicativo; leituras **não** são registradas.
- *Prática:* reconstruir, só pela auditoria, as ações feitas na sessão.

### 4. Pedidos de titulares (LGPD) (30 min)
- **Acesso e portabilidade:** na ficha do aluno ou do responsável, **Exportar dados** (arquivo JSON completo, incluindo receitas e conversas). Entregar **somente** a quem tem direito, com identificação; a exportação fica auditada.
- **Exclusão:** *Excluir aluno definitivamente* — digitar o nome completo e o **motivo**; irreversível; apaga em cascata (mensagens, anexos, saúde, frequência), **mantém** responsáveis e a auditoria (sem o nome). Antes: confirmar a base legal e a **retenção** definida pela escola, e **exportar** se a família quiser levar os dados.
- Backups antigos mantêm os dados até vencerem (**política de retenção** da escola).
- Fluxos e modelos em `docs/SEGURANCA-E-LGPD.md` e `docs/lgpd/`. **A revisão jurídica** dos modelos e do contrato é da escola, antes de usar com famílias.
- *Prática:* exportar os dados do aluno de teste e conferir que nada de outra família entrou; excluir o aluno de teste e ver a trilha na auditoria.

### 5. Incidente de segurança (15 min)
- Passos: **conter** (suspender contas, trocar senhas/chaves), **preservar** (auditoria e logs), **avaliar** (quais dados, quantas pessoas), **comunicar** (encarregado/DPO, titulares e ANPD quando couber), **corrigir**.
- Simular: "um professor perdeu o celular desbloqueado" → suspender a conta, remover 2FA/redefinir o acesso quando a pessoa tiver aparelho novo, conferir na auditoria o que a conta fez.

### 6. Avaliação (5 min, sem ajuda)
Convidar uma família, suspender uma conta, achar na auditoria uma exportação de dados e dizer a diferença entre **Inativo** e **Excluir definitivamente**.

---

## Calendário anual do administrador
| Quando | O quê |
|---|---|
| **Início do ano** | Criar turmas do ano, matricular, atualizar vínculos de equipe, revisar marcas "ver saúde", convidar famílias novas |
| **Todo dia** | (TI) confirmar que o backup noturno rodou |
| **Toda semana** | Conferir convites vencidos, contas a suspender, espaço em disco |
| **Todo semestre** | **Testar a restauração** em outra máquina; revisar perfis e acessos; revisar a retenção de dados |
| **Antes de atualizar** | Backup conferido, aviso à coordenação, fora do horário de aula |
| **Fim do ano** | Marcar alunos que saíram como inativos, arquivar o que não for mais necessário, aplicar a política de retenção |

## Perguntas frequentes
- **"Esqueci a senha do administrador."** Outro administrador da escola gera novo link de acesso (o técnico não gerencia contas da administração). Se for o único administrador, a TI recupera no servidor com `sh scripts/recuperar-acesso.sh <e-mail> [--reset-2fa]` (`docs/OPERACAO.md`); mesmo assim, mantenha **ao menos dois** administradores.
- **"Um professor não vê a turma."** Falta o vínculo da equipe com a turma (Turmas › equipe).
- **"A coordenação não vê a ação X na auditoria."** O escopo dela é só ações sobre alunos das suas turmas; a administração e a direção veem tudo.
- **"Posso trocar o logotipo no meio do ano?"** Sim; as imagens são públicas e o ícone no celular só muda após reinstalar.
- **"Posso alterar ou apagar um registro de auditoria?"** Não pelo aplicativo; é intencional.

## Material de apoio
`INSTALACAO.md` · `OPERACAO.md` · `SEGURANCA-E-LGPD.md` · `lgpd/` · `VALIDACAO-PILOTO.md` (checklist e tabela de problemas) · `ARQUITETURA.md` (para a TI ou o desenvolvedor).
