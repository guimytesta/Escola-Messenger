# Roteiro de treinamento — coordenação e direção

Complementa `TREINAMENTO.md` (professores e secretaria). Uma sessão de **90 minutos**, com o aplicativo aberto no celular de cada participante, na turma "Treino" (alunos fictícios). Quem conduz precisa de contas de teste: coordenação, direção, professor, secretaria e um responsável vinculado a um aluno.

**Antes (30 min do condutor):** além do preparo do outro roteiro, deixar na turma Treino: um aluno **ausente** com registro de rotina lançado no mesmo dia (para o exercício de desfazer), uma ocorrência **não liberada**, uma conversa de coordenação aberta pelo responsável de teste e um pedido de autorização já respondido. Confirmar que coordenação e direção **já ativaram o 2FA** (é obrigatório por padrão para esses perfis).

## Abertura (10 min) — o que cada perfil pode
| | Coordenação | Direção |
|---|---|---|
| Frequência | corrige dia anterior e **desfaz** ausência com registros do dia | só consulta |
| Ocorrências | registra e **libera à família** | registra e **libera à família** |
| Conversas de coordenação | responde e muda a situação | responde e muda a situação |
| Recados e calendário | publica para qualquer público | publica para qualquer público |
| Autorizações | cria, acompanha, encerra, exclui, baixa Excel | idem |
| Auditoria (Gerenciar) | só ações sobre alunos das **suas turmas** | **tudo** |
| Rotina, saúde, perfil 360º | lê (saúde: só o resumo permitido) | lê |
| Cadastros, aparência, segurança | não | não (isso é da administração da escola) |

Combinados: tudo que muda dado fica na **auditoria**; leituras não são registradas; **ocorrência não se edita nem se apaga** e, liberada, não volta a ficar oculta; decisões que afetam famílias (liberar, excluir, desfazer) são conscientes, com justificativa.

---

## Bloco 1 — Presença e correções (20 min) *(coordenação)*
- **Regra central:** sem aluno *presente* não há rotina, remédio, empréstimo nem ocorrência. Isso vale no sistema e no banco de dados, não só na tela.
- Frequência › escolher a **data anterior**: a **justificativa é obrigatória** para corrigir.
- **Desfazer ausência com registros do dia:** aparece "Desfazer o registro" na linha do aluno; pede justificativa; fica na auditoria. Quando usar: erro de chamada que já gerou lançamentos; quando **não** usar: o aluno realmente faltou (nesse caso o lançamento do dia estava errado — corrigir o lançamento, não a presença).
- Ausência avisa a família com texto genérico (no máx. 1 aviso a cada 6 h); a administração ajusta isso em *Gerenciar › Aviso de ausência*.
- *Prática:* corrigir a presença de ontem com justificativa; desfazer a ausência do aluno de teste e ver a rotina dele reaparecer; conferir os dois registros na auditoria.

## Bloco 2 — Ocorrências (15 min) *(coordenação e direção)*
- Administrativo › **Ocorrências**: a coordenação vê **primeiro as não liberadas**.
- Ler, decidir e **Liberar à família**: a família recebe um aviso genérico e passa a ver o texto. **Não se desfaz.** Antes de liberar, revisar a descrição e as providências.
- Registrar uma ocorrência nova (só com o aluno presente, só do dia). Erro = nova ocorrência; a anterior permanece no histórico.
- *Prática:* liberar a ocorrência de teste e abrir como responsável; tentar registrar ocorrência de aluno ausente e ler a mensagem.

## Bloco 3 — Conversas com as famílias (10 min) *(coordenação e direção)*
- Comunicação › **Conversas**: atendimentos de coordenação são **um por assunto**, com situação: *aberto → em atendimento → aguardando retorno → concluído*. Responder já passa a "em atendimento"; a resposta da família reabre.
- A **sala de aula** (professor + família) a gestão só **lê**: não escreve ali, para não atropelar o professor.
- A **Caixa de entrada** (botão no alto da tela) junta tudo que é seu; os balões de não lido também aparecem em *Comunicação*.
- *Prática:* responder ao atendimento de teste, concluir, ver o balão sumir; abrir uma sala de aula e confirmar que não há campo para escrever.

## Bloco 4 — Recados, calendário e autorizações (20 min) *(ambos)*
- **Recados:** público por escola, nível, turno, turma ou aluno; **fixar** no topo (só a gestão); criar o **evento junto** (a família adiciona ao próprio calendário). Excluir/arquivar tem confirmação.
- **Autorizações:** criar com **data de encerramento obrigatória** (fecha sozinha). Cada cartão mostra a barra (verde = Sim, coral = Não, cinza = sem resposta) e "N alunos: X Sim · Y Não · Z sem resposta", com só **Ver respostas** à vista; o menu **⋯** guarda **Encerrar agora** (antes do prazo, com confirmação), **Baixar Excel** (só depois de encerrada) e **Excluir** (apaga também as respostas; baixe o Excel antes se o passeio ainda precisar). **Corrigir resposta (direção e administração, só depois de encerrada):** em *Ver respostas*, toque na resposta do aluno (também em "Sem resposta"), escolha a nova resposta se não havia, informe o **motivo** e solicite. A nova resposta aparece em **amarelo**, com o status no formato "[data] - [perfil]: Aguardando confirmação do responsável"; **até ele confirmar vale a resposta anterior**. O responsável recebe um aviso e confirma ou não; o resultado fica no status e na auditoria (pedido, confirmação ou recusa).
- Recomendação de rotina: baixar o Excel **antes** de excluir qualquer pedido encerrado que o passeio ainda precise.
- *Prática:* criar um pedido para a turma Treino com prazo, responder como família, encerrar, baixar e abrir o Excel; publicar um recado fixado com evento.

## Bloco 5 — Auditoria (15 min) *(coordenação e direção)*
- Gerenciar › **Auditoria**, em pastas: **Perfil › Usuário › Aba › Balão › Ação**, cada ação com **data e hora** (e o aluno, quando houver).
- Exemplo guiado: "quem desfez a ausência do aluno X?" → Perfil *Coordenação* › usuário › aba *Dia a dia* › balão *Frequência*.
- Direção vê tudo; coordenação só vê o que se refere a alunos das suas turmas (por isso uma ação sem aluno, como entrar no sistema, não aparece para ela).
- **Limites a conhecer:** só gravações, entradas e exportações são registradas; leitura de dados não; ação nova do sistema que não esteja na tabela aparece em *Outros*; o registro não pode ser alterado nem apagado pelo sistema.
- *Prática:* achar, só navegando, as ações feitas no Bloco 1, 2 e 4.

## Bloco 6 — Privacidade e incidentes (10 min) *(direção; coordenação ouve)*
- A escola é a **controladora** dos dados; o **encarregado (DPO)** deve estar designado e divulgado. Pedidos de titulares (exportar, excluir dados de aluno/responsável) são executados pela **administração da escola**; a direção decide e registra.
- Aviso de segurança suspeita (acesso indevido, celular perdido de equipe): suspender a conta e redefinir acesso com a administração; seguir o **plano de incidentes** (`docs/lgpd/`), que precisa de revisão jurídica antes do uso.
- Atenção ao pedir **uso de imagem** às famílias: só quem respondeu "Autorizo" pode ter foto divulgada; conferir o Excel antes de publicar.

---

## Avaliação rápida (10 min, sem ajuda)
- **Coordenação:** corrigir a presença de ontem com justificativa; liberar uma ocorrência; responder e concluir um atendimento; achar na auditoria quem desfez uma ausência.
- **Direção:** criar uma autorização com prazo e baixar o Excel; publicar um recado fixado com evento; localizar na auditoria quem criou a autorização.

## Perguntas frequentes
- **"Por que não consigo alterar a frequência?"** Direção só consulta; peça à coordenação.
- **"Liberei a ocorrência sem querer."** Não volta atrás; se a descrição estava incorreta, registre uma nova ocorrência explicando e converse com a família.
- **"A coordenação não vê a ação de um professor na auditoria."** A ação não se refere a aluno das turmas dela (ou não tem aluno); a direção vê tudo.
- **"O Excel não aparece."** O pedido ainda está aberto; encerre ou espere o prazo.
- **"Perdi o código do 2FA."** A administração da escola remove o 2FA e a pessoa ativa de novo no próximo acesso.

## Material de apoio
`TREINAMENTO.md` · `MANUAL-DO-USUARIO.md` · `SEGURANCA-E-LGPD.md` e `lgpd/` (para a direção e o DPO) · `VALIDACAO-PILOTO.md` (tabela de problemas).
