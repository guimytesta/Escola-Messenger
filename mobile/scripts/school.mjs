#!/usr/bin/env node
// Prepara o app de UMA escola: valida a configuração, gera os projetos Android e iOS, aplica os ajustes
// (push, câmera, biometria, entitlements, ícones) e sincroniza. Uso:
//   node scripts/school.mjs <slug> [--android] [--ios]      (sem opção: os dois)
// A configuração fica em schools/<slug>/ (school.config.json, icon.png, google-services.json).
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  androidNotifyIcon, capacitorConfig, fallbackPage, iosEntitlements, patchAndroidGradle, patchAndroidManifest, patchAndroidStrings,
  patchAppDelegate, patchInfoPlist, patchPbxproj, validateConfig,
} from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith('--'));
const only = args.filter((a) => a === '--android' || a === '--ios').map((a) => a.slice(2));
const platforms = only.length ? only : ['android', 'ios'];
const fail = (msg) => { console.error(`\n✖ ${msg}\n`); process.exit(1); };
const run = (cmd, a) => execFileSync(cmd, a, { cwd: root, stdio: 'inherit' });
const read = (p) => readFileSync(join(root, p), 'utf8');
const write = (p, t) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), t); };

if (!slug) fail('Informe a escola: node scripts/school.mjs <slug>   (a pasta schools/<slug>/ precisa existir; veja schools/exemplo/).');
const dir = join(root, 'schools', slug);
if (!existsSync(join(dir, 'school.config.json'))) fail(`Não encontrei schools/${slug}/school.config.json.`);
const cfg = { slug, ...JSON.parse(readFileSync(join(dir, 'school.config.json'), 'utf8')) };
const errors = validateConfig(cfg);
if (errors.length) fail(`Configuração inválida:\n  - ${errors.join('\n  - ')}`);

// Ícone: PNG quadrado de 1024 px, sem transparência (a App Store recusa ícone com transparência).
const iconPath = join(dir, 'icon.png');
if (!existsSync(iconPath)) fail(`Falta schools/${slug}/icon.png (PNG 1024x1024, sem transparência).`);
const png = readFileSync(iconPath);
if (png.length < 33 || png.readUInt32BE(0) !== 0x89504e47 || png.readUInt32BE(16) !== 1024 || png.readUInt32BE(20) !== 1024) fail('icon.png precisa ser um PNG de 1024x1024 pixels.');
if (png[25] === 6 || png[25] === 4) fail('icon.png não pode ter transparência (canal alfa): exporte com fundo sólido.');

if (platforms.includes('android')) {
  const gs = join(dir, 'google-services.json');
  if (!existsSync(gs)) fail(`Falta schools/${slug}/google-services.json (Firebase › Configurações do projeto › seu app Android). Sem ele o push Android não funciona.`);
  const j = JSON.parse(readFileSync(gs, 'utf8'));
  const pkgs = (j.client ?? []).map((c) => c?.client_info?.android_client_info?.package_name);
  if (!pkgs.includes(cfg.appId)) fail(`google-services.json é de outro aplicativo (pacotes: ${pkgs.join(', ') || 'nenhum'}); o appId desta escola é ${cfg.appId}.`);
}

console.log(`\n▶ ${cfg.appName} (${cfg.appId}) → ${cfg.serverUrl}\n`);
write('capacitor.config.json', `${JSON.stringify(capacitorConfig(cfg), null, 2)}\n`);
write('www/index.html', fallbackPage(cfg));

for (const p of platforms) {
  rmSync(join(root, p), { recursive: true, force: true });
  run('npx', ['cap', 'add', p]);
}

if (platforms.includes('android')) {
  const res = 'android/app/src/main/res';
  write('android/app/src/main/AndroidManifest.xml', patchAndroidManifest(read('android/app/src/main/AndroidManifest.xml')));
  write('android/app/build.gradle', patchAndroidGradle(read('android/app/build.gradle'), cfg));
  write(`${res}/values/strings.xml`, patchAndroidStrings(read(`${res}/values/strings.xml`), cfg));
  write(`${res}/drawable/ic_stat_notify.xml`, androidNotifyIcon);
  cpSync(join(dir, 'google-services.json'), join(root, 'android/app/google-services.json'));
}
if (platforms.includes('ios')) {
  write('ios/App/App/Info.plist', patchInfoPlist(read('ios/App/App/Info.plist'), cfg));
  write('ios/App/App/App.entitlements', iosEntitlements);
  write('ios/App/App.xcodeproj/project.pbxproj', patchPbxproj(read('ios/App/App.xcodeproj/project.pbxproj'), cfg));
  write('ios/App/App/AppDelegate.swift', patchAppDelegate(read('ios/App/App/AppDelegate.swift')));
}

// Ícones e abertura a partir do ícone da escola.
mkdirSync(join(root, 'assets'), { recursive: true });
cpSync(iconPath, join(root, 'assets/logo.png'));
try {
  run('npx', ['capacitor-assets', 'generate', ...platforms.map((p) => `--${p}`), '--iconBackgroundColor', cfg.backgroundColor, '--splashBackgroundColor', cfg.backgroundColor]);
} finally { rmSync(join(root, 'assets'), { recursive: true, force: true }); }

run('npx', ['cap', 'sync', ...platforms]);

console.log(`\n✔ Pronto: ${cfg.appName}.\n`);
if (platforms.includes('android')) console.log('  Android: abra a pasta "android" no Android Studio › Build › Generate Signed App Bundle.');
if (platforms.includes('ios')) console.log('  iPhone:  abra "ios/App/App.xcodeproj" no Xcode (Mac) › selecione seu Team em Signing & Capabilities › Product › Archive.');
console.log('  Passo a passo completo: docs/APP-LOJAS.md\n');
