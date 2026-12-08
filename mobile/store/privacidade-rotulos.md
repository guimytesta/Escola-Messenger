# Respostas de privacidade — modelo

Confira com a política de privacidade da escola (`docs/lgpd/`) antes de enviar. A escola é a controladora dos dados.

## App Store: "Privacidade do app" (App Privacy)
**Rastreamento (tracking): NÃO.** O aplicativo não segue pessoas entre apps e sites, e não tem anúncios nem SDK de analytics.

Dados coletados (todos **vinculados à identidade da pessoa**, usados só para **funcionalidade do app**; nenhum para publicidade ou análise):

| Categoria da Apple | O que é | Por quê |
|---|---|---|
| Informações de contato › Nome, E-mail | conta criada pela escola | login e identificação |
| Conteúdo do usuário › Fotos, Mensagens | anexos e mensagens enviadas | comunicação escola–família |
| Saúde e condicionamento | alertas de saúde e medicamentos informados pela família à enfermaria | cuidado do aluno |
| Identificadores › ID do dispositivo | token de notificação (APNs) | enviar avisos |
| Outros dados | dados do aluno (turma, frequência, rotina, ocorrências) | funcionalidade do app |

Face ID: processado **só no aparelho** (a Apple não entrega a biometria ao app e o servidor não a recebe); não conta como coleta.

## Google Play: "Segurança dos dados" (Data safety)
- **Coleta dados:** sim. **Compartilha dados com terceiros:** não (somente com o prestador de entrega de avisos — Google FCM — o token do aparelho, sem conteúdo).
- **Criptografia em trânsito:** sim (HTTPS). **Pedido de exclusão:** sim (a escola atende, pelo sistema; informe o contato).
- Tipos: Informações pessoais (nome, e-mail), Fotos, Mensagens, Informações de saúde, Identificadores de dispositivo ou outros. Finalidade: **funcionalidade do app**, **gerenciamento de conta**. Nenhum para publicidade ou análise.
- Recursos usados: câmera, notificações, biometria.

## Permissões que o aplicativo pede (explique na ficha, se solicitado)
| Permissão | Quando | Para quê |
|---|---|---|
| Câmera | ao tocar em "Tirar foto" | anexar foto a mensagem/recado |
| Fotos | ao escolher da galeria | anexar imagem |
| Notificações | ao ativar os avisos | avisar que há novidade |
| Face ID / biometria | ao ativar o desbloqueio | abrir o app sem digitar a senha |
