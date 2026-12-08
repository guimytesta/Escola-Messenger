# Segurança e LGPD — o que o sistema faz e o que cabe à escola

> Este documento descreve controles técnicos. **Não é parecer jurídico.** A escola é a **controladora** dos dados; a base legal, o aviso aos titulares e os contratos são decisões dela, com assessoria jurídica. Modelos em `docs/lgpd/` precisam de revisão antes do uso.

## Controles técnicos implementados

| Tema | Como está |
|---|---|
| Autenticação | Senhas com Argon2id; limite de tentativas; sessão em cookie `httpOnly`/`Secure`/`SameSite` restrito ao caminho do sistema; 2FA (TOTP) obrigatório por perfil, com códigos de recuperação. |
| Autorização | Permissões por perfil e por vínculo (RBAC com escopo), conferidas **dentro dos serviços** e, nos pontos críticos, **também no banco** (triggers). Perfil com 2FA pendente não tem nenhuma permissão. |
| Isolamento | Cada registro tem `school_id`; o PostgreSQL aplica *row-level security* por escola. O administrador técnico só alcança configurações, nunca dados de alunos. |
| Saúde | Visível só à enfermaria, à família com a sinalização *ver saúde* no vínculo e, em resumo (alertas), à cozinha e à equipe da turma. Receitas entregues por rota autenticada (nunca URL pública) e sem metadados da imagem. |
| Regra de presença | Rotina, medicamento, livro e ocorrência só são aceitos com o aluno presente — aplicada no aplicativo e no banco; correções com justificativa e auditoria. |
| Auditoria | Registro append-only (quem, qual aluno, quando, antes e depois); texto de mensagens e conteúdo clínico **não** vão para a auditoria. |
| Avisos push | Só texto genérico; sem nome de aluno nem conteúdo. Envio apenas a serviços de push conhecidos (proteção contra SSRF). |
| Aplicativo nas lojas | Avisos nativos (APNs/FCM) com o mesmo texto genérico; o servidor só contata os endereços fixos da Apple e do Google; o token do aparelho (identificador sem dado pessoal) é apagado ao sair da conta e quando a loja o invalida. Biometria: processada **só no aparelho** (o servidor não recebe nem guarda). O aplicativo só navega dentro do domínio da escola (os demais endereços abrem no navegador). As chaves (`deploy/secrets`) são montadas somente leitura. |
| Arquivos | Só imagens JPEG/PNG/WebP, tipo conferido pelos bytes, 5 MB, metadados removidos. |
| Transporte | Exige HTTPS no proxy; cabeçalhos CSP restritivos, `nosniff`, sem `unsafe-inline`. |
| Backup | Criptografado (AES-256, PBKDF2) com senha que fica fora do servidor. |
| Dependências | Só licenças permissivas (verificação automática); lista no `NOTICE`. |

## O que a escola precisa fazer

1. **Definir a base legal** e publicar a política de privacidade (modelo em `docs/lgpd/modelo-politica-de-privacidade.md`). Dados de crianças (art. 14) e de saúde (art. 11) têm regras reforçadas; o consentimento dos responsáveis não deve ser a única base presumida.
2. **Designar o encarregado (DPO)** e divulgar o canal de contato.
3. **Elaborar o RIPD** (modelo em `docs/lgpd/modelo-ripd.md`) e manter o **plano de resposta a incidentes** (`docs/lgpd/plano-resposta-incidentes.md`).
4. **Contratos**: com quem opera o servidor (se terceiro) e com o desenvolvedor, definindo papéis (controlador/operador) — pendente de revisão jurídica.
5. **Retenção**: o sistema não apaga dados sozinho por prazo. Defina a política (ex.: guardar registros do aluno por X anos após a saída) e execute a exclusão pela administração.
6. **Treinar a equipe**: não compartilhar senhas, usar 2FA, não fotografar telas com dados de alunos.

## Atendimento a pedidos dos titulares

- **Correção**: pelos cadastros do sistema.
- **Exclusão**: a administração da escola usa *Excluir aluno definitivamente* na ficha do aluno (nome digitado + motivo; ver `docs/OPERACAO.md`). Apaga os registros e os arquivos do aluno; a auditoria guarda só id, motivo, autor e data. Os backups anteriores continuam com os dados até vencerem pela política de retenção — a escola precisa definir esse prazo.
- **Cópia dos dados (acesso e portabilidade)**: a administração da escola gera um arquivo **JSON** na ficha do aluno (*Exportar dados do aluno*) e na de cada responsável (*Exportar dados do responsável*). O arquivo do aluno traz cadastro, histórico de turmas, responsáveis, frequência, rotina, alertas e medicamentos (com as **receitas embutidas em base64**, até 30 MB no total; acima disso só os metadados), ocorrências (inclusive as ainda não liberadas à família — a escola decide o que entregar), empréstimos, autorizações, conversas e o histórico de auditoria (ação e data). O do responsável traz cadastro, conta, filhos vinculados, mensagens que enviou, autorizações que respondeu, medicamentos que enviou e as ações dele no sistema. Cada exportação fica na auditoria (sem o conteúdo). **O arquivo contém dados sensíveis**: confirme a identidade de quem pede, entregue por canal seguro e não guarde cópias. Para consultas fora do que o arquivo cobre, o procedimento manual com o dono do banco continua possível:

```sql
-- tabelas que guardam dados por aluno
SELECT table_name FROM information_schema.columns WHERE column_name = 'student_id' AND table_schema = 'public';
-- exemplo: \copy (SELECT * FROM attendance_records WHERE student_id = '<id>') TO 'frequencia.csv' CSV HEADER
```

  Entregue o resultado ao titular de forma segura e registre o atendimento.

## Incidente de segurança

Siga `docs/lgpd/plano-resposta-incidentes.md`. Em suspeita de vazamento: troque `AUTH_SECRET` (encerra todas as sessões), suspenda as contas envolvidas, preserve logs e backups, e acione o encarregado.
