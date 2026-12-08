# Relatório de Impacto à Proteção de Dados — RIPD (MODELO)

> Modelo para a escola preencher com o encarregado e a assessoria jurídica. Os controles técnicos estão descritos em `docs/SEGURANCA-E-LGPD.md`.

**Controlador**: [escola] · **Encarregado**: [nome] · **Versão/data**: [..] · **Operação**: aplicativo de comunicação e acompanhamento escolar.

## 1. Descrição do tratamento
- **Natureza**: coleta, registro, consulta, compartilhamento interno e eliminação de dados de alunos, responsáveis e equipe, por aplicativo web/PWA.
- **Escopo**: dados de crianças e adolescentes; dados de saúde (alergias, medicamentos, receitas); imagens (documentos e fotos em conversas); registros de comportamento e ocorrências.
- **Contexto**: relação escola–família; titulares vulneráveis; volume estimado: [nº de alunos/famílias/funcionários].
- **Finalidades**: ver `modelo-politica-de-privacidade.md`, seção 3.

## 2. Necessidade e proporcionalidade
Para cada categoria de dado, justifique por que é necessário: [tabela: dado → finalidade → base legal → prazo]. Dados evitados de propósito: hora de entrada/saída e controle de retirada de alunos (removidos do produto); conteúdo de mensagens e dados clínicos fora da auditoria e dos avisos push.

## 3. Riscos identificados (preencher gravidade × probabilidade)
| Risco | Exemplo | Medidas do sistema | Risco residual |
|---|---|---|---|
| Acesso indevido a dados de saúde | Professor ou outra família vê receita | Permissão por perfil/vínculo + sinalização *ver saúde*; arquivos por rota autenticada; 404 sem acesso; testes automatizados | [baixo/médio] |
| Vazamento entre famílias | Conversa ou autorização de outro aluno | Conversas sempre de um único aluno; filtros por vínculo; RLS por escola | [..] |
| Conta comprometida | Senha roubada | Argon2id, limite de tentativas, 2FA para gestão/saúde, suspensão imediata | [..] |
| Perda de dados | Falha de disco | Backup criptografado agendado + teste de restauração | [..] |
| Aviso push expõe informação | Notificação na tela bloqueada | Texto genérico, sem nome nem conteúdo | [baixo] |
| Alteração de registro | Frequência/ocorrência adulterada | Auditoria append-only; ocorrências e administrações imutáveis | [..] |
| Retenção excessiva | Dados antigos guardados sem prazo | Política de retenção da escola + exclusão pelo dono do banco | [..] |
| Terceiros | Provedor do servidor | Contrato de operação; acesso mínimo; backups criptografados | [..] |

## 4. Medidas organizacionais (a escola)
Política de privacidade publicada; treinamento; procedimento de pedidos de titulares; plano de incidentes (`plano-resposta-incidentes.md`); revisão periódica de acessos (equipe desligada → suspender).

## 5. Parecer e aprovação
Encarregado: [..] · Direção: [..] · Data: [..] · Próxima revisão: [..].
