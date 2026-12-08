# Plano de resposta a incidentes de segurança (MODELO)

> Modelo para adaptação pela escola. Revisão jurídica necessária. Preencha os campos entre [colchetes].

**Responsáveis**: Encarregado (DPO): [nome, contato] · Coordenação do incidente: [nome] · Técnico: [nome/empresa] · Direção: [nome].

## 1. O que é um incidente

Acesso, perda, alteração, divulgação ou indisponibilidade indevidos de dados pessoais: conta invadida, celular perdido com sessão aberta, backup extraviado, erro que mostra dados de um aluno a outra família, servidor comprometido.

## 2. Fluxo

1. **Detectar e comunicar** (qualquer pessoa → encarregado, imediatamente). Registrar data/hora, quem relatou e o que foi visto.
2. **Conter** (técnico, em até [2] horas):
   - suspender as contas envolvidas e remover o 2FA/gerar novas credenciais depois;
   - em suspeita de roubo de sessões ou do segredo: trocar `AUTH_SECRET` em `deploy/.env` e reiniciar (todas as sessões caem);
   - isolar o servidor se houver comprometimento; preservar logs (`docker compose logs`), a auditoria e os backups — **não apagar evidências**.
3. **Avaliar**: quais dados (saúde? crianças?), quantos titulares, por quanto tempo, se houve acesso real. A auditoria do sistema mostra quem acessou/alterou o quê.
4. **Decidir a comunicação** (encarregado + direção + assessoria jurídica): havendo risco ou dano relevante aos titulares, comunicar a **ANPD** e os **titulares** em prazo razoável (a regulamentação da ANPD define prazo — confirmar o vigente) com: natureza dos dados, titulares envolvidos, medidas tomadas, riscos e como se proteger.
5. **Corrigir e recuperar**: remover a causa, restaurar de backup se necessário (`docs/OPERACAO.md`), reforçar controles.
6. **Registrar e aprender**: relatório com linha do tempo, causa, impacto, medidas e melhorias; guardar pelo prazo definido pela escola.

## 3. Contatos úteis

ANPD: [canal oficial atual] · Técnico: [telefone] · Assessoria jurídica: [contato] · Provedor do servidor: [contato].

## 4. Testes

Simular um incidente ao menos uma vez por ano (conta comprometida e restauração de backup) e atualizar este plano.
