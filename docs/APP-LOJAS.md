# Aplicativo nas lojas (App Store e Google Play)

Cada escola tem **o seu aplicativo**, com o nome, o ícone e o endereço dela. O aplicativo é um "casco" nativo que abre o sistema da escola (o mesmo que roda no navegador) e acrescenta o que só o celular faz:

- **Avisos nativos** (push) do iPhone e do Android, sem texto de aluno ou de mensagem (só "Nova mensagem da escola").
- **Câmera** para tirar uma foto e anexar a mensagens e recados.
- **Face ID / Touch ID / impressão digital** para abrir o aplicativo sem digitar a senha.
- **Downloads** (planilhas Excel, arquivo de calendário) pela folha de compartilhamento do celular.

Tudo o mais é o próprio sistema: **atualizações do sistema chegam ao aplicativo sem publicar nova versão nas lojas.** Só é preciso publicar de novo para mudar nome, ícone, identificador, plugins nativos ou a versão do Capacitor.

> **Estado desta entrega.** O código do aplicativo, a configuração por escola, o envio dos avisos (APNs e FCM) e as telas foram testados aqui (testes automáticos e o aplicativo simulado no navegador). **Não foram feitos aqui:** compilar no Xcode/Android Studio, instalar num aparelho real, receber um aviso real da Apple/Google e passar pela revisão das lojas. Esses passos estão descritos abaixo e devem ser validados na primeira escola (veja "Validação no aparelho").

## 1. Contas necessárias (em nome da escola)

| Conta | Custo | Para quê |
|---|---|---|
| Apple Developer Program | US$ 99 por ano | publicar no iPhone e emitir a chave de avisos (APNs) |
| Google Play Console | US$ 25, uma vez | publicar no Android |
| Firebase (Google) | gratuito | enviar avisos ao Android (FCM) |

Recomendação: abrir as contas **no nome da escola** (a escola é a controladora dos dados). Organizações precisam de número D-U-N-S (Apple) e verificação de empresa (Google); contas pessoais novas na Play Store têm regras de teste antes de publicar: confira as regras vigentes. Se a escola preferir, o desenvolvedor publica na conta dele, mas aí o aplicativo e as chaves ficam sob a conta dele.

## 2. Computador de build

- **Android:** qualquer sistema com Node 22+ e o Android Studio atual (com o JDK que ele traz).
- **iPhone:** **um Mac** com o Xcode atual. Não há como gerar o aplicativo do iPhone no Windows ou Linux.
- Os dois: abrir `mobile/` no terminal e rodar `npm ci` uma vez.

## 3. Passo a passo por escola

### 3.1 Identificador do aplicativo

Escolha o identificador (não muda depois de publicado), por exemplo `br.com.escolamodelo.messenger`: minúsculas, números e `_`, com pelo menos dois trechos separados por ponto. Ele é o mesmo no Android (applicationId) e no iPhone (Bundle ID).

### 3.2 Avisos do Android (Firebase / FCM)

1. Em [console.firebase.google.com](https://console.firebase.google.com), crie um projeto para a escola (o Google Analytics pode ficar desligado).
2. **Adicionar app › Android**, com o identificador do passo 3.1. Baixe o **`google-services.json`**.
3. **Configurações do projeto › Contas de serviço › Gerar nova chave privada.** Baixe o arquivo JSON (é a chave que o servidor usa para enviar os avisos).
4. Confirme que a "Firebase Cloud Messaging API (V1)" está ativada (vem ativada em projetos novos).

### 3.3 Avisos do iPhone (APNs)

1. Em [developer.apple.com](https://developer.apple.com/account) › **Certificates, Identifiers & Profiles › Identifiers**: crie o App ID com o identificador do passo 3.1 e marque a capacidade **Push Notifications**.
2. **Keys › +**: nome livre, marque **Apple Push Notifications service (APNs)**, continue e **baixe o `.p8` (só dá para baixar uma vez!)**. Anote o **Key ID** (10 caracteres).
3. Anote o **Team ID** (Membership, 10 caracteres).

### 3.4 Servidor da escola

1. Copie os dois arquivos para **`deploy/secrets/`** no servidor (o arquivo JSON do passo 3.2.3 e o `.p8`). Ajuste a permissão: `chmod 644 deploy/secrets/*` e proteja a pasta `deploy` (`chmod 700 deploy`).
2. No `deploy/.env`, preencha:
   ```
   FCM_SERVICE_ACCOUNT_FILE=nome-do-arquivo.json
   APNS_KEY_FILE=AuthKey_XXXXXXXXXX.p8
   APNS_KEY_ID=XXXXXXXXXX
   APNS_TEAM_ID=YYYYYYYYYY
   APNS_BUNDLE_ID=br.com.escolamodelo.messenger
   ```
   (Só os nomes dos arquivos, sem caminho.) Use `APNS_SANDBOX=1` apenas para testar um build instalado direto pelo Xcode; TestFlight e App Store usam o servidor normal.
3. Aplique: `sh scripts/update.sh` (ou `docker compose up -d app`, dentro de `deploy/`; a migration `0026` cria a tabela de tokens).
4. Confira: `sh scripts/verificar.sh` (seção 6 mostra o FCM/APNs) e, no sistema, **Gerenciar › Configurações › Aplicativo** (mostra "Avisos ativos" por plataforma e quantos aparelhos já se registraram).

### 3.5 Preparar o aplicativo da escola

```bash
cd mobile
npm ci
cp -r schools/exemplo schools/escola-modelo      # uma pasta por escola
```

Em `schools/escola-modelo/`:

- `school.config.json`: nome (até 30 caracteres, aparece sob o ícone), `appId`, `serverUrl` (endereço **https** do sistema, sem barra no final, ex.: `https://escola.com.br/messenger`), cor de abertura, versão, `privacyPolicyUrl` e `supportUrl` (as lojas exigem). `"ipad": true` só se quiser publicar também para iPad (a App Store passa a exigir capturas de iPad).
- `icon.png`: **1024 × 1024, sem transparência** (use o logotipo da escola sobre fundo sólido).
- `google-services.json`: o arquivo do passo 3.2.2 (renomeie o `.example`).

Gerar os projetos nativos:

```bash
npm run school -- escola-modelo            # Android e iPhone
npm run school -- escola-modelo --android  # só Android (no Windows/Linux)
```

O comando valida tudo (mostra o que falta), cria `android/` e `ios/`, aplica permissões (câmera, notificações, biometria), entitlements de push, textos de uso exigidos pela Apple, ícones e abertura, e sincroniza. Rodar de novo recria os projetos do zero (os ajustes feitos à mão em `android/` ou `ios/` são perdidos: guarde cada escola em sua pasta `schools/`).

### 3.6 Compilar e enviar

**Android** (Android Studio):
1. `File › Open` na pasta `mobile/android`.
2. `Build › Generate Signed App Bundle / APK › Android App Bundle`. Crie a **chave de assinatura** (keystore) e **guarde-a com a senha em local seguro: sem ela não há como atualizar o aplicativo**. Recomenda-se usar "Play App Signing".
3. Na Play Console: criar o app, enviar o `.aab` primeiro em **Teste interno**, instalar num aparelho real e só depois promover para produção.

**iPhone** (Xcode, no Mac):
1. Abra `mobile/ios/App/App.xcodeproj`. Em **Signing & Capabilities**, escolha o **Team** da escola (a capacidade "Push Notifications" já vem ligada pelo arquivo de entitlements).
2. Selecione "Any iOS Device" › **Product › Archive** › **Distribute App › App Store Connect**.
3. No App Store Connect: criar o app (mesmo Bundle ID), esperar o build aparecer, testar pelo **TestFlight** num aparelho real, preencher a ficha e **Enviar para revisão**.

### 3.7 Ficha das lojas

Modelos prontos em `mobile/store/`: textos (nome, descrição, palavras-chave), respostas de privacidade (rótulos da Apple e "Segurança dos dados" do Google), notas para a revisão e tamanhos das capturas de tela. Substitua os trechos `{{entre chaves}}`.

## 4. Revisão da Apple: o que evita recusa

- **Conta de teste** (obrigatória para app com login): crie um responsável de demonstração com um aluno fictício e um recado, e informe e-mail e senha nas "Notas para revisão". Se o administrador exige 2FA, use um perfil sem 2FA para a conta de revisão.
- **Diretriz 4.2 (app que só abre um site):** o aplicativo tem funções nativas reais (avisos push, câmera, Face ID, compartilhamento de arquivos). Cite-as nas notas (o modelo já faz isso).
- **Privacidade:** URL pública da política de privacidade e respostas de dados coerentes com `docs/SEGURANCA-E-LGPD.md`. O aplicativo **não rastreia** pessoas e não tem anúncios.
- **Exclusão de conta:** as contas são criadas pela escola (convite), não pelo próprio usuário. Deixe no texto da revisão o caminho: *"as contas são administradas pela escola; o responsável pede a exclusão dos dados à escola, que a executa pelo sistema"*. Se a Apple pedir exclusão dentro do app, o próximo passo é um botão "Solicitar exclusão" que abre o contato da escola.
- **Menor de idade:** o público do aplicativo são responsáveis e equipe; **não** marque a categoria "Crianças" (Kids). Classificação etária 4+ (sem conteúdo gerado por estranhos: a comunicação é só entre a escola e as famílias).

## 5. Como o aplicativo funciona por dentro (para manutenção)

- `mobile/`: projeto Capacitor (sem código da escola). `capacitor.config.json` é **gerado** por `npm run school` com `server.url` = endereço do sistema e `allowNavigation` = só o domínio da escola; qualquer outro endereço abre no navegador do celular.
- No sistema web: `apps/web/src/lib/native.ts` (ponte com os plugins; só age dentro do aplicativo), `components/native-bridge.tsx` (bloqueio por biometria), `components/native-push-sync.tsx` (token de push e toque no aviso), `app/(app)/aplicativo/native-settings.tsx` (ajustes), `components/download-link.tsx` (downloads) e câmera em `components/attachment-picker.tsx`.
- Servidor: `packages/core/src/native-push.ts` (APNs e FCM sem dependências), `lib/native-push-transport.ts`, `lib/services/native-push.ts`, `POST/DELETE /api/push/native`, tabela `native_push_tokens`. O envio é o mesmo do Web Push (`sendPush`): quem tem o PWA e o aplicativo recebe nos dois.
- O token do aparelho é removido ao **sair da conta** e quando a Apple/Google informam que ele é inválido; após 5 falhas seguidas, também.
- **Face ID:** o aplicativo guarda só um "ligado/desligado" no aparelho; a biometria nunca sai do celular e o servidor não a vê. O bloqueio cobre a tela ao ir para segundo plano e pede de novo após 30 segundos fora.

## 6. Validação no aparelho (primeira escola)

Faça com um iPhone e um Android reais, com build de teste (TestFlight / teste interno):

- [ ] Abre o sistema da escola; login; sair da conta.
- [ ] **Aplicativo e avisos › Ativar avisos** (aceitar a permissão) e **Enviar aviso de teste**: o aviso chega com o app aberto e fechado; tocar abre a tela certa.
- [ ] Gerenciar › Configurações › Aplicativo mostra o aparelho registrado.
- [ ] Mensagem ou recado: **Tirar foto** e **Escolher da galeria** anexam e enviam.
- [ ] **Ativar Face ID**: fechar o app e abrir; voltar de outro app em menos de 30 s (não pede) e depois de 1 min (pede).
- [ ] Baixar Excel (Enquetes) e arquivo de calendário: abrem a folha de compartilhamento.
- [ ] Girar a tela, teclado sobre o campo de mensagem, barra de gestos/entalhe sem cortar o menu.
- [ ] Sem internet: abre a página "Não foi possível abrir o aplicativo".

## 7. Problemas comuns

| Sintoma | Causa provável |
|---|---|
| Painel Aplicativo mostra "Com erro" | arquivo errado em `deploy/secrets` ou permissão (precisa ser legível pelo usuário `node`); veja a mensagem na tela |
| iPhone não recebe, Android recebe | `APNS_BUNDLE_ID` diferente do Bundle ID do app; build de teste do Xcode exige `APNS_SANDBOX=1`; faltou a capacidade Push Notifications no App ID |
| Android não recebe | `google-services.json` de outro app/pacote (o `npm run school` confere); permissão de notificações negada nos Ajustes |
| "Enviar aviso de teste" diz que o servidor não conseguiu entregar | sem saída HTTPS do servidor para `api.push.apple.com` ou `fcm.googleapis.com` / `oauth2.googleapis.com` |
| Tela branca ao abrir | `serverUrl` errado ou certificado do site inválido (o app só aceita HTTPS válido) |
| Foto não abre a câmera | permissão negada nos Ajustes do aparelho |
