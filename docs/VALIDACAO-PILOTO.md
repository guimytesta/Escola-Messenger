# Validação com a escola piloto (E9)

Roteiro para validar o sistema na escola antes da entrega definitiva. Marque cada item; o que falhar vira correção antes de concluir.

## 1. Já validado pelo desenvolvedor (Docker real, Linux)

Executado a partir do pacote entregue, em Docker Engine 29 com PostgreSQL 16 e Node 22 (imagem de produção):

- [x] `install.sh` em instalação nova: `.env` com segredos aleatórios, chaves VAPID válidas (conferidas com a própria biblioteca de push), as 17 migrations em banco limpo, escola e administrador criados, app saudável em `/messenger/api/health`.
- [x] Login por API com a origem correta (e recusa de origem estranha), envio de imagem para o volume `files` (gravável pelo usuário do app), manifest e Service Worker com escopo do subdiretório.
- [x] `backup.sh` (banco + imagens, criptografados) e `restore.sh` com `--confirm`: dado de teste e arquivo de teste voltaram; app saudável depois.
- [x] `update.sh` sobre a instalação existente: backup, migrations idempotentes, reinício e espera pelo `/api/health`.
- [x] **Atualização do banco de uma instalação existente** (versão anterior ao redesenho, migrations até `0016` com dados): `migrate.sh` aplicou `0017`–`0019` sem erro, dados preservados, direção passou a escrever em autorizações, repetir o `migrate.sh` não faz nada. Suítes completas passando na versão atual (unitários, serviços, e2e, isolamento do banco). **Não repetido em Docker** nesta versão (o daemon não estava disponível); o `update.sh` em si foi validado na versão anterior.
- [x] **Atualização do banco repetida na versão atual** (instalação anterior ao redesenho, migrations até `0016` com dados): `migrate.sh` aplicou `0017`–`0022` sem erro; dados preservados; direção passou a escrever em autorizações e a professora a registrar empréstimos (escopo vinculado); repetir o `migrate.sh` não faz nada. Suítes completas passando (unitários, serviços, e2e, isolamento, roteiros no navegador). Docker continua **não repetido** nesta versão (sem serviço do Docker no ambiente de desenvolvimento).
- Observação: neste ambiente a construção da imagem precisou de ajuste de rede/proxy (só do ambiente de teste) e do espelho `mirror.gcr.io` por limite do Docker Hub (429). Num servidor comum isso não ocorre; se ocorrer, veja "Problemas comuns" em `INSTALACAO.md`.

## 2. A validar na escola (não dá para fazer sem servidor com HTTPS e celulares reais)

### 2.1 Instalação
- [ ] Domínio com HTTPS e proxy (`deploy/proxy/`); `install.sh` concluído; página de login abre pelo endereço público.
- [ ] Administrador entra, **ativa o 2FA** e guarda os códigos de recuperação. `BACKUP_PASSPHRASE` guardada **fora** do servidor.
- [ ] Backup agendado (cron) e **uma restauração testada em outra máquina**.
- [ ] **Arquivos em S3** (se a escola usar): bucket privado, enviar uma imagem e abrir; conferir que o bucket não é público; plano de backup do bucket definido.
- [ ] **E-mail de convites** (se a escola usar): SMTP configurado, convite chega à caixa de entrada (não ao spam, SPF/DKIM ok), o link abre e define a senha.
- [ ] `update.sh` executado ao menos uma vez com uma versão nova.

### 2.2 Avisos push e aplicativo (o ponto de maior risco: depende de serviços reais do Google/Apple/Mozilla)
Teste em: [ ] Android/Chrome · [ ] iPhone/Safari com o app **na tela inicial** · [ ] computador (Chrome ou Firefox).
- [ ] Instalar o aplicativo; abrir pelo ícone; escopo e tela inicial corretos. Com o **ícone da escola** enviado, conferir que é ele que aparece na tela do celular (Android e iPhone).
- [ ] Ativar avisos em *Aplicativo e avisos* e receber um **recado do mural**, um **evento**, uma **mensagem de conversa** e um **aviso de ausência**. O texto na tela de bloqueio é genérico (sem nome de aluno).
- [ ] Tocar no aviso abre a página certa. Preferência desligada → não recebe.
- [ ] Sair da conta (Administrativo › Conta) no aparelho → deixa de receber. Servidor sem saída HTTPS → o sistema segue funcionando (sem push).
- [ ] Conversa em tempo real entre dois aparelhos (sem recarregar a página, sem atraso do proxy).

### 2.3 Fluxos com usuários reais (um de cada perfil)
- [ ] Secretaria: estrutura, alunos, responsáveis, **importação CSV** da base real, convites.
- [ ] Famílias: convite → senha → ver filho; vínculo **ver saúde** só onde a escola decidiu.
- [ ] Professor: frequência do dia → rotina → ocorrência. Verificar a **trava**: sem presença nada é aceito; ausente com registros bloqueado.
- [ ] Coordenação: corrigir presença de dia anterior (justificativa), liberar ocorrência.
- [ ] Enfermaria: receber receita, validar, administrar. Família vê. Professor **não** vê medicamento.
- [ ] Cozinha: vê só alertas e alimentação. Biblioteca: empréstimo e devolução.
- [ ] Secretaria: pedido de autorização (passeio) → família responde → totais.
- [ ] Exportar os dados de um aluno e de um responsável de teste: o arquivo abre, tem o que se espera e nada de outro titular.
- [ ] Excluir um aluno de teste (administração): some tudo dele, o responsável permanece, a auditoria registra.
- [ ] **Isolamento**: uma família não vê nada de outro aluno (testar com duas contas).

### 2.3b Novo menu e telas do redesenho (etapas 1 a 4)
- [ ] Menu de baixo e pastas: cada perfil vê só as áreas e pastas que lhe cabem (professor só as suas turmas; família só os filhos). Tema bege aceitável para a escola; cores legíveis também no modo escuro do celular.
- [ ] **Frequência em tabela**: marcar a turma toda, "Selecionar todos presentes", ausente com justificativa, **Salvar** fixo no fim da tela sem cobrir os alunos (testar em celular pequeno).
- [ ] **Rotina em tabela**: tocar nas casas (Café/Almoço/Lanche/Humor) muda a opção; "Mais" (sono, higiene, atividade, observação); observação geral da turma aparece para a família no dia.
- [ ] **Balões de não lido** em Comunicação, nos blocos e nas pastas; abrir o mural limpa o selo. **Caixa de entrada** (botão no alto da tela, no lugar de Avisos): cada pessoa vê só o que é seu (conferir com 2 famílias e 1 professor de turmas diferentes).
- [ ] **Calendário da família**: presença por dia, toque na data mostra rotina, recado e eventos; "Adicionar ao meu calendário" abre no Google Agenda e o arquivo .ics importa no iPhone e no Android.
- [ ] **Botões "+ Novo" em pop-up** (recado, evento, conversa, alerta, livro, retirada, ocorrência, autorização, aluno, turma, convite): abrem, validam, fecham ao salvar e o item aparece; **professor** registra retirada/devolução só de alunos da própria turma e vê as ocorrências só das suas turmas.
- [ ] **Importar** (Gerenciar › Importar): cada perfil vê só as suas áreas; upload só de .csv/.xlsx (um .jpg é recusado); a prévia mostra novas × já existentes × com erro e **não grava**; repetir o mesmo arquivo não inclui nada; histórico com data, área, arquivo e usuário; os arquivos padrão (.csv e .xlsx) de cada área baixam e passam na própria importação.
- [ ] **Correção de resposta pela direção** (autorização encerrada): pedir alteração e registrar resposta de quem não respondeu; chip amarelo + "Aguardando confirmação do responsável"; o responsável recebe aviso, vê o motivo e confirma/recusa; a resposta só muda se confirmar; só o responsável **daquele** aluno decide; tudo na auditoria.
- [ ] **Direção/secretaria — autorizações**: criar com data de encerramento; família responde; após encerrar, **Baixar Excel** abre no Excel/Planilhas com as colunas pedidas; excluir um pedido de teste.
- [ ] **Auditoria em pastas** (Gerenciar): Perfil › Usuário › Aba › Balão › Ação; coordenação só vê alunos das suas turmas; secretaria não entra.

### 2.4 Uso e desempenho
- [ ] Uma semana de uso real por pelo menos 2 turmas; registrar travamentos, telas confusas e perguntas frequentes.
- [ ] Carga: abertura do dia com todos os professores marcando frequência ao mesmo tempo; mural com imagens; tempo de resposta aceitável (< 2 s nas telas comuns) no celular com 4G.
- [ ] Disco: acompanhar o crescimento do volume de imagens por semana para dimensionar.

### 2.5 Jurídico e LGPD (responsabilidade da escola, com assessoria)
- [ ] Revisão jurídica do **contrato de venda do código** e dos papéis de cada parte (controlador/operador).
- [ ] Política de privacidade adaptada (`docs/lgpd/modelo-politica-de-privacidade.md`), base legal definida para cada finalidade, **encarregado (DPO)** designado e divulgado.
- [ ] RIPD preenchido; plano de incidentes adotado e simulado uma vez.
- [ ] Política de **retenção** definida e quem executa exclusões.
- [ ] Comunicação às famílias sobre o aplicativo, os dados tratados e o consentimento de uso de imagem.

## 3. Critérios de aceite (go / no-go)

Aprovado quando: todos os itens 2.1–2.3 passam; push funciona em Android e iPhone; nenhum caso de vazamento entre famílias ou perfis; backup restaurado com sucesso fora do servidor de produção; itens jurídicos de 2.5 concluídos. Pendências de uso (2.4) viram lista priorizada.

## 4. Registro de problemas

| Data | Quem | Onde/Perfil | O que aconteceu | Gravidade | Situação |
|---|---|---|---|---|---|
|  |  |  |  |  |  |

Envie esta tabela ao desenvolvedor; cada correção volta como nova versão aplicada com `update.sh`.

## 5. Decisões pós-piloto

Com base no uso, decidir o que entra na próxima versão: assinatura digital de autorizações.
