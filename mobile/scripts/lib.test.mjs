import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  capacitorConfig, fallbackPage, patchAndroidGradle, patchAndroidManifest, patchAndroidStrings, patchAppDelegate, patchInfoPlist, patchPbxproj, validateConfig,
} from './lib.mjs';

const ok = {
  slug: 'escola-modelo', appName: 'Escola Modelo', appId: 'br.com.escolamodelo.messenger', serverUrl: 'https://escola.com.br/messenger',
  backgroundColor: '#f6f1e9', versionName: '1.0.0', versionCode: 1, iosBuild: '1',
  privacyPolicyUrl: 'https://escola.com.br/privacidade', supportUrl: 'https://escola.com.br/contato',
};

test('configuração válida passa; cada erro é apontado', () => {
  assert.deepEqual(validateConfig(ok), []);
  const bad = (o) => validateConfig({ ...ok, ...o });
  assert.match(bad({ appId: 'BR.com.Escola' })[0], /appId/);
  assert.match(bad({ appId: 'semponto' })[0], /appId/);
  assert.match(bad({ appId: 'br.com.escola-modelo' })[0], /appId/); // hífen não vale no Android
  assert.match(bad({ serverUrl: 'http://escola.com.br' })[0], /https/);
  assert.match(bad({ serverUrl: 'https://escola.com.br/messenger/' })[0], /barra/);
  assert.match(bad({ serverUrl: 'escola.com.br' })[0], /serverUrl/);
  assert.match(bad({ appName: 'x' })[0], /appName/);
  assert.match(bad({ backgroundColor: 'red' })[0], /backgroundColor/);
  assert.match(bad({ versionName: '1.0' })[0], /versionName/);
  assert.match(bad({ versionCode: 0 })[0], /versionCode/);
  assert.match(bad({ privacyPolicyUrl: 'http://x.com' })[0], /privacyPolicyUrl/);
  assert.match(bad({ slug: 'Escola Modelo' })[0], /slug/);
  assert.match(bad({ ipad: 'sim' })[0], /ipad/);
  assert.equal(validateConfig({ ...ok, serverUrl: 'https://escola.com.br' }).length, 0); // raiz do domínio também vale
});

test('configuração do Capacitor: abre o sistema da escola e só navega dentro dele', () => {
  const c = capacitorConfig(ok);
  assert.equal(c.server.url, 'https://escola.com.br/messenger');
  assert.deepEqual(c.server.allowNavigation, ['escola.com.br']);
  assert.equal(c.server.cleartext, false);
  assert.equal(c.android.webContentsDebuggingEnabled, false);
  assert.deepEqual(c.plugins.PushNotifications.presentationOptions, ['badge', 'sound', 'alert']);
  assert.match(fallbackPage({ ...ok, appName: 'A<b>"x' }), /<title>Abx<\/title>/); // nome sem HTML
});

const MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher">
        <activity android:name=".MainActivity" android:exported="true"/>
    </application>

    <!-- Permissions -->

    <uses-permission android:name="android.permission.INTERNET" />
</manifest>`;

test('AndroidManifest: permissões, câmera opcional, sem backup, canal do FCM; idempotente', () => {
  const m = patchAndroidManifest(MANIFEST);
  for (const p of ['CAMERA', 'POST_NOTIFICATIONS', 'USE_BIOMETRIC']) assert.match(m, new RegExp(`android.permission.${p}`));
  assert.match(m, /android.hardware.camera" android:required="false"/);
  assert.match(m, /allowBackup="false"/);
  assert.match(m, /usesCleartextTraffic="false"/);
  assert.match(m, /default_notification_channel_id" android:value="avisos"/);
  assert.match(m, /default_notification_icon" android:resource="@drawable\/ic_stat_notify"/);
  assert.equal(patchAndroidManifest(m), m);
  assert.equal((m.match(/android.permission.INTERNET/g) ?? []).length, 1);
});

test('Gradle e strings do Android recebem versão e nome', () => {
  const g = patchAndroidGradle('    versionCode 1\n    versionName "1.0"\n', { versionCode: 7, versionName: '2.3.1' });
  assert.match(g, /versionCode 7/); assert.match(g, /versionName "2.3.1"/);
  const s = patchAndroidStrings('<string name="app_name">Velho</string><string name="title_activity_main">Velho</string>', { appName: 'Escola & Cia' });
  assert.match(s, /app_name">Escola &amp; Cia</); assert.match(s, /title_activity_main">Escola &amp; Cia</);
});

const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
\t<key>CFBundleDisplayName</key>
        <string>Velho</string>
\t<key>UIRequiredDeviceCapabilities</key>
\t<array>
\t\t<string>armv7</string>
\t</array>
</dict>
</plist>`;

test('Info.plist: textos de uso (câmera, fotos, Face ID), push em segundo plano, criptografia; idempotente', () => {
  const p = patchInfoPlist(PLIST, ok);
  for (const k of ['NSCameraUsageDescription', 'NSPhotoLibraryUsageDescription', 'NSPhotoLibraryAddUsageDescription', 'NSFaceIDUsageDescription']) assert.match(p, new RegExp(`<key>${k}</key>`));
  assert.match(p, /<string>remote-notification<\/string>/);
  assert.match(p, /ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
  assert.match(p, /CFBundleDisplayName<\/key>\s*<string>Escola Modelo</);
  assert.match(p, /<string>arm64<\/string>/);
  assert.equal(patchInfoPlist(p, ok), p);
});

test('projeto Xcode: versão, build e entitlements nos dois ambientes; AppDelegate recebe o token do APNs', () => {
  const pbx = `\n\t\t\t\tTARGETED_DEVICE_FAMILY = "1,2";\n\t\t\t\tCODE_SIGN_STYLE = Automatic;\n\t\t\t\tCURRENT_PROJECT_VERSION = 1;\n\t\t\t\tMARKETING_VERSION = 1.0;\n\t\t\t\tPRODUCT_BUNDLE_IDENTIFIER = x;\n` +
    `\t\t\t\tCODE_SIGN_STYLE = Automatic;\n\t\t\t\tCURRENT_PROJECT_VERSION = 1;\n\t\t\t\tMARKETING_VERSION = 1.0;\n`;
  const out = patchPbxproj(pbx, { versionName: '2.0.1', iosBuild: '14' });
  assert.equal((out.match(/CODE_SIGN_ENTITLEMENTS = App\/App.entitlements;/g) ?? []).length, 2);
  assert.equal((out.match(/MARKETING_VERSION = 2.0.1;/g) ?? []).length, 2);
  assert.equal((out.match(/CURRENT_PROJECT_VERSION = 14;/g) ?? []).length, 2);
  assert.match(out, /TARGETED_DEVICE_FAMILY = "1";/); // só iPhone
  assert.match(patchPbxproj(pbx, { versionName: '1.0.0', iosBuild: '1', ipad: true }), /TARGETED_DEVICE_FAMILY = "1,2";/);
  assert.equal(patchPbxproj(out, { versionName: '2.0.1', iosBuild: '14' }), out);
  const swift = 'import UIKit\nclass AppDelegate {\n    func a() {}\n}\n';
  const d = patchAppDelegate(swift);
  assert.match(d, /didRegisterForRemoteNotificationsWithDeviceToken/);
  assert.match(d, /capacitorDidRegisterForRemoteNotifications/);
  assert.match(d, /capacitorDidFailToRegisterForRemoteNotifications/);
  assert.equal(patchAppDelegate(d), d);
  assert.ok(d.trimEnd().endsWith('}'));
});
