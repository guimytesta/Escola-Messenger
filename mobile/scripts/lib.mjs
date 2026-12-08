// Regras do app por escola: validação da configuração e ajustes nos projetos nativos gerados pelo Capacitor.
// Tudo aqui são funções puras (texto entra, texto sai), testadas em lib.test.mjs.

const APP_ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/; // Android não aceita maiúsculas nem hífen; o iOS aceita o mesmo formato.
const HEX = /^#[0-9a-fA-F]{6}$/;

export function validateConfig(c) {
  const e = [];
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(c.slug ?? '')) e.push('slug: use letras minúsculas, números e hífens (ex.: escola-modelo).');
  if (typeof c.appName !== 'string' || c.appName.trim().length < 2 || c.appName.length > 30) e.push('appName: de 2 a 30 caracteres (aparece sob o ícone).');
  if (!APP_ID.test(c.appId ?? '') || c.appId.length > 150) e.push('appId: formato br.com.escola.messenger (minúsculas, números e _; ao menos dois trechos). Não muda depois de publicado.');
  try {
    const u = new URL(c.serverUrl);
    if (u.protocol !== 'https:') e.push('serverUrl: precisa ser https:// (as lojas e o Android recusam http).');
    if (u.search || u.hash) e.push('serverUrl: sem ? nem #.');
    if (c.serverUrl.endsWith('/') && u.pathname !== '/') e.push('serverUrl: sem barra no final (ex.: https://escola.com.br/messenger).');
  } catch { e.push('serverUrl: endereço público do sistema da escola (ex.: https://escola.com.br/messenger).'); }
  if (!HEX.test(c.backgroundColor ?? '')) e.push('backgroundColor: cor #RRGGBB (fundo da abertura).');
  if (!/^\d+\.\d+\.\d+$/.test(c.versionName ?? '')) e.push('versionName: formato 1.0.0.');
  if (c.ipad !== undefined && typeof c.ipad !== 'boolean') e.push('ipad: true ou false (padrão false: só iPhone).');
  if (!Number.isInteger(c.versionCode) || c.versionCode < 1) e.push('versionCode: número inteiro maior que zero (sobe a cada envio à Play Store).');
  if (!/^\d+(\.\d+){0,2}$/.test(String(c.iosBuild ?? ''))) e.push('iosBuild: número de compilação (ex.: 1; sobe a cada envio à App Store).');
  for (const k of ['privacyPolicyUrl', 'supportUrl']) {
    try { if (new URL(c[k]).protocol !== 'https:') throw 0; } catch { e.push(`${k}: endereço https:// (exigido pelas lojas).`); }
  }
  return e;
}

export function capacitorConfig(c) {
  const u = new URL(c.serverUrl);
  return {
    appId: c.appId,
    appName: c.appName,
    webDir: 'www',
    backgroundColor: c.backgroundColor,
    server: {
      url: c.serverUrl,
      cleartext: false,
      androidScheme: 'https',
      // O app só navega dentro do sistema da escola; qualquer outro endereço abre no navegador do celular.
      allowNavigation: [u.hostname],
    },
    ios: { contentInset: 'always' },
    android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
    plugins: {
      PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
      SplashScreen: { launchShowDuration: 0 },
    },
  };
}

// Página local (só aparece se o app não consegue abrir o sistema): sem conexão ou servidor fora do ar.
export function fallbackPage(c) {
  const name = c.appName.replace(/[<>&"]/g, '');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${name}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:${c.backgroundColor};color:#1c1a17;font:16px system-ui,sans-serif;text-align:center;padding:24px}
h1{font-size:22px;margin:0 0 8px}p{margin:0 0 20px;color:#555}button{border:0;border-radius:999px;background:#1c1a17;color:#fff;font:600 16px system-ui;padding:14px 28px}</style></head>
<body><main><h1>${name}</h1><p>Não foi possível abrir o aplicativo agora. Confira a conexão com a internet.</p>
<button onclick="location.href='${c.serverUrl}'">Tentar de novo</button></main></body></html>`;
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------------------------------------------------------------------------------------- Android

const ANDROID_PERMS = ['android.permission.CAMERA', 'android.permission.POST_NOTIFICATIONS', 'android.permission.USE_BIOMETRIC'];

export function patchAndroidManifest(xml) {
  let out = xml;
  // Permissões e câmera opcional (aparelhos sem câmera continuam instalando).
  const add = ANDROID_PERMS.filter((p) => !out.includes(`"${p}"`)).map((p) => `    <uses-permission android:name="${p}" />`).join('\n');
  if (add) out = out.replace('</manifest>', `${add}\n</manifest>`);
  if (!out.includes('android.hardware.camera')) out = out.replace('</manifest>', '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n</manifest>');
  // Sem backup automático (guarda cookies de sessão) e sem tráfego sem criptografia.
  out = out.replace('android:allowBackup="true"', 'android:allowBackup="false"');
  if (!out.includes('usesCleartextTraffic')) out = out.replace('<application', '<application\n        android:usesCleartextTraffic="false"');
  // Canal e ícone padrão das notificações do FCM.
  if (!out.includes('default_notification_channel_id')) {
    out = out.replace('</application>', `        <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="avisos" />
        <meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_notify" />
    </application>`);
  }
  return out;
}

export function patchAndroidGradle(gradle, c) {
  return gradle
    .replace(/versionCode\s+\d+/, `versionCode ${c.versionCode}`)
    .replace(/versionName\s+"[^"]*"/, `versionName "${c.versionName}"`);
}

export const androidNotifyIcon = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFFFF" android:pathData="M12,2C6.48,2 2,5.92 2,10.75c0,2.55 1.27,4.84 3.3,6.43L4.5,21.5l4.2,-2.2c0.43,0.07 0.86,0.1 1.3,0.1 5.52,0 10,-3.92 10,-8.65S17.52,2 12,2z" />
</vector>
`;

export function patchAndroidStrings(xml, c) {
  return xml.replace(/(<string name="app_name">)[^<]*(<\/string>)/, `$1${esc(c.appName)}$2`)
    .replace(/(<string name="title_activity_main">)[^<]*(<\/string>)/, `$1${esc(c.appName)}$2`);
}

// ------------------------------------------------------------------------------------------- iOS

export function patchInfoPlist(plist, c) {
  const keys = {
    NSCameraUsageDescription: `${c.appName} usa a câmera para você tirar uma foto e anexá-la a uma mensagem ou recado.`,
    NSPhotoLibraryUsageDescription: `${c.appName} acessa suas fotos só para você escolher uma imagem e anexá-la a uma mensagem ou recado.`,
    NSPhotoLibraryAddUsageDescription: `${c.appName} salva no seu aparelho os arquivos que você baixar.`,
    NSFaceIDUsageDescription: `${c.appName} usa o Face ID para desbloquear o aplicativo, sem digitar a senha.`,
  };
  let out = plist;
  const lines = [];
  for (const [k, v] of Object.entries(keys)) if (!out.includes(`<key>${k}</key>`)) lines.push(`\t<key>${k}</key>\n\t<string>${esc(v)}</string>`);
  if (!out.includes('<key>UIBackgroundModes</key>')) lines.push('\t<key>UIBackgroundModes</key>\n\t<array>\n\t\t<string>remote-notification</string>\n\t</array>');
  if (!out.includes('<key>ITSAppUsesNonExemptEncryption</key>')) lines.push('\t<key>ITSAppUsesNonExemptEncryption</key>\n\t<false/>'); // só HTTPS padrão: sem exportação de criptografia própria
  if (lines.length) out = out.replace(/<\/dict>\s*<\/plist>/, `${lines.join('\n')}\n</dict>\n</plist>`);
  out = out.replace(/(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/, `$1${esc(c.appName)}$2`);
  out = out.replace(/(<key>UIRequiredDeviceCapabilities<\/key>\s*<array>\s*<string>)armv7(<\/string>)/, '$1arm64$2');
  return out;
}

export const iosEntitlements = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>aps-environment</key>
\t<string>development</string>
</dict>
</plist>
`;

// Liga o arquivo de entitlements ao alvo "App" (o Xcode troca "development" por "production" ao distribuir).
export function patchPbxproj(pbx, c) {
  // Só iPhone por padrão (a App Store exige capturas de tela de iPad se o app aceitar iPad).
  let out = pbx.replace(/TARGETED_DEVICE_FAMILY = "1,2";/g, `TARGETED_DEVICE_FAMILY = "${c.ipad ? '1,2' : '1'}";`).replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${c.versionName};`)
    .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${c.iosBuild};`);
  if (!out.includes('CODE_SIGN_ENTITLEMENTS')) {
    out = out.replace(/(\n(\t+))(CODE_SIGN_STYLE = Automatic;)/g, '$1CODE_SIGN_ENTITLEMENTS = App/App.entitlements;$1$3');
  }
  return out;
}

// O APNs entrega o token ao AppDelegate; sem estes dois métodos o plugin de push nunca recebe o token no iPhone.
const APNS_METHODS = `
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
`;
export function patchAppDelegate(swift) {
  if (swift.includes('capacitorDidRegisterForRemoteNotifications')) return swift;
  const i = swift.lastIndexOf('}');
  if (i < 0) throw new Error('AppDelegate.swift inesperado.');
  return `${swift.slice(0, i).trimEnd()}\n${APNS_METHODS}\n}\n`;
}
