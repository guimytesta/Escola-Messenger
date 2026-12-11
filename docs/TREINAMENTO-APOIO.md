# Roteiro de treinamento — enfermaria, cozinha e biblioteca

Complementa `TREINAMENTO.md` e `TREINAMENTO-GESTAO.md`. Três sessões curtas e independentes (cada equipe faz a sua), com o aplicativo aberto no celular, na turma "Treino" (alunos fictícios). Quem conduz precisa de contas de teste: enfermagem, cozinha, biblioteca, professor e um responsável **com a marca "ver saúde"** no vínculo.

**Combinados comuns (5 min no início de cada sessão):**
- A **presença manda**: sem o aluno *presente* hoje, não se registra administração de remédio nem empréstimo de livro (vale no sistema e no banco de dados).
- Cada perfil vê **só o que precisa**: a cozinha não vê ficha de saúde; a equipe da turma não vê medicamentos; a biblioteca não vê saúde.
- Tudo que se grava fica na auditoria. **Avisos no celular não mostram nome de aluno nem texto**: o conteúdo só aparece dentro do aplicativo.
- Perdeu o celular ou o código do 2FA: avisar a administração. Enfermagem tem **2FA obrigatório** por padrão.

---

## Sessão A — Enfermaria (60 min)

### 1. Alertas de saúde (15 min)
- **Saúde** mostra os alertas ativos dos alunos (alergia, restrição alimentar, condição), com **GRAVE** destacado e "não validado" quando veio da família.
- Abrir o aluno: **Registrar alerta** (tipo, gravidade, descrição). A enfermagem cadastra **já validado**; o que a família informa fica **aguardando validação** até a enfermagem validar.
- Alerta não se apaga: **arquiva-se** (mantém o histórico).
- *Prática:* registrar uma alergia grave; como responsável de teste, informar uma restrição e validá-la como enfermagem.

### 2. Autorização de medicamento (20 min)
- A família envia: nome, dose, horários, período e, se tiver, a **foto da receita ou do laudo** (opcional). Na tela *Saúde*, o quadro **Medicamentos aguardando validação** lista os pedidos.
- Abrir o aluno › conferir a receita › **Validar** ou **Recusar** (o motivo é obrigatório e a família o vê).
- O conteúdo **não muda** depois de enviado: se a dose mudou, a família envia **nova** autorização (a antiga se cancela).
- *Prática:* enviar um pedido como família com foto, validar um, recusar outro com motivo e ver como a família enxerga.

### 3. Administrar o remédio (15 min)
- Só **hoje**, só **aluno presente**, só com autorização **validada** e **dentro do período**. Botão **Registrar administração** (com observação opcional).
- O registro é **imutável** (não se edita nem se apaga). Errou? Registrar uma observação clara na próxima entrada e avisar a coordenação.
- A família com "ver saúde" recebe um aviso genérico e vê o registro depois.
- *Prática:* administrar para o aluno presente; tentar com o aluno ausente e ler a mensagem; tentar fora do período.

### 4. Privacidade (10 min)
- Receita e ficha de saúde são **dado sensível** (LGPD art. 11): não fotografar a tela, não compartilhar por aplicativos pessoais.
- O professor vê só o **resumo de alertas** do aluno na rotina; nunca os medicamentos.

**Avaliação (10 min, sem ajuda):** registrar um alerta grave; validar uma receita; administrar um remédio; recusar um pedido com motivo.

---

## Sessão B — Cozinha (30 min)

### 1. O que a cozinha vê (10 min)
- **Alertas** (Comunicação/Saúde): alergias e restrições dos alunos **ativos** — com GRAVE em destaque. **Nunca** a ficha nem medicamentos.
- **Alimentação lançada** pelos professores no dia (Café, Almoço, Lanche: Tudo, Metade, Pouco, Nada), só para leitura.
- Conferir o alerta **antes de cada refeição**, principalmente para alunos "GRAVE".

### 2. Rotina de uso (10 min)
- Alerta "não validado" ainda **vale como cuidado**: tratar como verdadeiro até a enfermagem validar ou arquivar.
- Dúvida sobre um alerta: falar com a enfermagem/coordenação; a cozinha **não edita** alertas.
- Recados da escola (por exemplo, cardápio especial para um passeio) aparecem em **Recados** e na **Caixa de entrada**.

### 3. Prática (10 min)
- Achar o aluno de teste com alergia grave; abrir a alimentação do dia de uma turma; tentar abrir `Medicamentos` (não deve ter acesso).

**Avaliação (5 min):** dizer, olhando o aplicativo, quais alunos da turma Treino têm restrição e de que tipo.

---

## Sessão C — Biblioteca (45 min)

### 1. Acervo (15 min)
- Biblioteca › **Cadastrar livro** (título, autor, número de **exemplares**) e editar quando preciso. A lista **Acervo** mostra quantos estão disponíveis.
- O banco **não deixa emprestar além dos exemplares existentes**.

### 2. Empréstimo e devolução (20 min)
- **Emprestar**: escolher o aluno **presente** e o livro. Regras da escola: **limite de livros por aluno** (padrão 2) e **prazo** (padrão 7 dias).
- **Registrar devolução** na lista **Empréstimos em aberto**; atrasos aparecem ali. O histórico **não se apaga nem se altera**: só se registra a devolução.
- Aluno ausente: o empréstimo é **recusado** (mensagem na tela). Combinar com a escola o que fazer (esperar o aluno vir).
- A família vê o **acervo** e os livros **do próprio filho** no "dia do filho"; nunca os empréstimos de outros alunos.
- *Prática:* cadastrar 2 livros; emprestar um ao aluno presente; tentar emprestar ao ausente e ao aluno que já está no limite; devolver e conferir o estoque.

### 3. Dia a dia e dúvidas (10 min)
| Situação | Faça |
|---|---|
| Livro devolvido danificado/perdido | Registrar a devolução e comunicar a coordenação (não há multa no sistema) |
| Exemplares não batem com o físico | Corrigir o cadastro do livro (número de exemplares); conferir os empréstimos em aberto |
| Aluno diz que devolveu | Conferir em *Empréstimos em aberto*: se o livro ainda consta, a devolução não foi registrada; registrar agora |
| Limite ou prazo inadequados | A administração ajusta em *Gerenciar › Biblioteca* (padrão 2 livros e 7 dias) |

**Avaliação (10 min, sem ajuda):** cadastrar um livro, emprestar, receber a devolução e achar um atraso na lista.

---

## Perguntas frequentes (as três equipes)
- **"Não consigo registrar/emprestar."** Aluno sem presença hoje, ou fora do período/limite. Falar com o professor ou a coordenação para a presença.
- **"Não vejo um aluno."** Aluno inativo, ou a equipe não tem esse acesso; falar com a secretaria.
- **"Recebi aviso no celular sem nome."** É proposital; abrir o aplicativo para ver o conteúdo.
- **"Preciso corrigir um registro."** Registros de remédio, empréstimo e ocorrência são imutáveis: registrar o ajuste como nova entrada e avisar a coordenação.

## Material de apoio
`MANUAL-DO-USUARIO.md` · `SEGURANCA-E-LGPD.md` · `VALIDACAO-PILOTO.md` (tabela de problemas).
