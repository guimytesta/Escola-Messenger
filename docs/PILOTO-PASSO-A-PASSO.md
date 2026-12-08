# Piloto na escola — passo a passo

Plano de 4 semanas, do servidor ao fechamento. Os roteiros de treinamento estão em `TREINAMENTO*.md`; o checklist de aceite e a tabela de problemas, em `VALIDACAO-PILOTO.md`.

## Semana -1 (preparação)
- [ ] **Escola escolhe** 2 turmas piloto, 1 responsável pelo piloto (decide e fala com o desenvolvedor), 1 pessoa de TI e o **encarregado (DPO)**.
- [ ] **Servidor**: Docker, domínio com HTTPS, proxy (`deploy/proxy/`), saída HTTPS liberada (push). Veja `INSTALACAO.md`.
- [ ] **Jurídico** em paralelo: contrato, política de privacidade adaptada, RIPD, plano de incidentes (`lgpd/`). **Sem política publicada, não convidar famílias.**
- [ ] Planilhas da base: alunos, responsáveis, equipe, turmas (arquivos padrão em *Gerenciar › Importar*).

## Dia 0 (instalação e dados) — 1 dia, fora do horário de aula
1. `install.sh`; abrir o login pelo endereço público; **`sh scripts/verificar.sh` sem nenhuma `[FALHA]`** (e os `[AVISO]` entendidos).
2. Primeiro administrador **ativa o 2FA**; guardar códigos de recuperação e `BACKUP_PASSPHRASE` **fora do servidor**. Criar um **segundo administrador**.
3. **Backup agendado** (cron) e **uma restauração testada em outra máquina**.
4. Cadastrar: turmas (níveis e turnos) → **Importar** alunos → responsáveis → equipe (convites). Conferir 10 alunos por amostragem contra a lista da secretaria.
5. Definir quem tem a marca **"ver saúde"** (só onde a escola decidiu).
6. Ajustes: logotipo e ícone, aparência, regras da biblioteca (prazo e limite), aviso de ausência.
7. **Teste de ponta a ponta** com contas de teste (um de cada perfil): `VALIDACAO-PILOTO.md` §2.3.

## Semana 1 (equipe)
- [ ] Treinamentos: professores e secretaria (`TREINAMENTO.md`), coordenação e direção (`-GESTAO`), enfermaria, cozinha e biblioteca (`-APOIO`), administração e TI (`-ADMINISTRACAO`).
- [ ] Equipe **instala o aplicativo e ativa os avisos** (Android e iPhone): primeiro teste de push real.
- [ ] Uso real **só da equipe** por 3 a 5 dias: frequência, rotina, recados internos. Corrigir o que travar antes de abrir para as famílias.

## Semana 2 (famílias das 2 turmas)
- [ ] Reunião de apresentação e plantão de instalação (`TREINAMENTO-FAMILIAS.md`); convites **depois** da reunião (link vale 7 dias).
- [ ] Acompanhar por dia: famílias que entraram, avisos ativados, conversas sem resposta, dúvidas repetidas.

## Semanas 3 e 4 (uso e medição)
- [ ] Rotina diária da TI (5 min): `sh scripts/verificar.sh` (backup noturno rodou, espaço em disco, saúde do aplicativo e do HTTPS).
- [ ] Reunião semanal de 20 min (responsável do piloto + coordenação + TI): tabela de problemas, decisões, o que sobe na próxima versão.
- [ ] Medir: % de famílias com acesso e com avisos ativos; tempo da chamada + rotina por turma; incidentes de acesso (esperado: zero entre famílias).
- [ ] Uma atualização de versão com `update.sh` (ensaio real).

## Quando parar ou voltar atrás
- **Parar de convidar famílias**: qualquer vazamento entre famílias ou perfis; push que mostra nome ou conteúdo de aluno; perda de dados.
- **Voltar atrás**: código da versão anterior + restaurar o backup feito pelo `update.sh` (`OPERACAO.md`).
- **Incidente de segurança**: siga `lgpd/modelo-plano-de-incidentes` antes de qualquer outra ação.
- **Ninguém consegue entrar**: `sh scripts/recuperar-acesso.sh <e-mail> [--reset-2fa]` (`OPERACAO.md`).

## Fechamento (fim da semana 4)
- Aceite pelos critérios de `VALIDACAO-PILOTO.md` §3 (go / no-go).
- Lista priorizada do que ficou (tabela de problemas) enviada ao desenvolvedor; decidir o que entra na próxima versão (por exemplo, assinatura digital de autorizações).
- Decisão da escola: ampliar para todas as turmas, manter o piloto ou pausar.

## O que depende de pessoas (não de código)
Servidor com HTTPS, celulares reais, famílias dispostas a testar, política de privacidade e DPO. O sistema está pronto para o piloto; o que pode atrasar é a infraestrutura e o jurídico.
