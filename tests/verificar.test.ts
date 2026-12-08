// Script de verificação pós-instalação (deploy/scripts/verificar.sh): comportamento sem depender do aplicativo no ar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = new URL('../deploy/scripts/verificar.sh', import.meta.url).pathname;
const run = (args: string[], env: Record<string, string> = {}) =>
  spawnSync('sh', [SCRIPT, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH!, ...env } });

test('sintaxe do script e ajuda', () => {
  assert.equal(spawnSync('sh', ['-n', SCRIPT]).status, 0);
  const h = run(['--help']);
  assert.equal(h.status, 0);
  assert.match(h.stdout, /Verificação pós-instalação/);
});

test('argumento desconhecido: código 2', () => {
  const r = run(['--xyz']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Argumento desconhecido/);
});

test('sem .env: falha clara e código 1, sem tentar o resto', () => {
  const r = run(['--sem-docker'], { ENV_FILE: join(tmpdir(), 'nao-existe-' + Date.now() + '.env') });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\[FALHA\] Não há .* nesta pasta/);
  assert.match(r.stdout, /1 falha\(s\)/);
  assert.ok(!r.stdout.includes('3. Aplicativo'));
});

test('.env com valores de exemplo, HTTP e aplicativo fora do ar: aponta cada problema e sai com 1', () => {
  const dir = mkdtempSync(join(tmpdir(), 'verif-'));
  const env = join(dir, '.env');
  writeFileSync(env, ['DB_OWNER_PASSWORD=troque-me', 'APP_DB_PASSWORD=x', 'BACKUP_PASSPHRASE=y', 'AUTH_SECRET=curto', 'PUBLIC_URL=http://escola.exemplo/m', 'SCHOOL_ID=', 'APP_PORT=1', 'BASE_PATH=/m', 'VAPID_SUBJECT=mailto:alguem@exemplo.com', ''].join('\n'));
  chmodSync(env, 0o644);
  const r = run(['--sem-docker', '--url', 'http://127.0.0.1:1/m'], { ENV_FILE: env });
  assert.equal(r.status, 1);
  for (const re of [/\.env legível por outros usuários/, /DB_OWNER_PASSWORD ainda tem o valor de exemplo/, /SCHOOL_ID está vazio/, /AUTH_SECRET curto demais/, /PUBLIC_URL usa HTTP sem criptografia/, /saúde local respondeu/, /chaves de push \(VAPID\) ausentes/]) {
    assert.match(r.stdout, re);
  }
  assert.match(r.stdout, /Confira à mão/);
});

test('avisos do aplicativo nas lojas: chaves ausentes ou erradas falham; corretas passam', () => {
  const dir = mkdtempSync(join(tmpdir(), 'verif-app-'));
  const secrets = join(dir, 'secrets');
  mkdirSync(secrets);
  const env = join(dir, '.env');
  const base = ['DB_OWNER_PASSWORD=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'APP_DB_PASSWORD=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'BACKUP_PASSPHRASE=cccccccccccccccccccccccc', `AUTH_SECRET=${'d'.repeat(48)}`,
    'PUBLIC_URL=https://escola.exemplo/m', 'SCHOOL_ID=', 'APP_PORT=1', 'BASE_PATH=/m'];
  const check = (extra: string[], files: Record<string, string> = {}) => {
    for (const [n, c] of Object.entries(files)) writeFileSync(join(secrets, n), c);
    writeFileSync(env, [...base, ...extra].join('\n') + '\n'); chmodSync(env, 0o600);
    return run(['--sem-docker', '--url', 'http://127.0.0.1:1/m'], { ENV_FILE: env, SECRETS_DIR: secrets }).stdout;
  };
  assert.match(check([]), /avisos nativos desligados/);
  assert.match(check(['FCM_SERVICE_ACCOUNT_FILE=fb.json']), /\[FALHA\] FCM_SERVICE_ACCOUNT_FILE aponta para fb.json, mas .*fb.json não existe/);
  assert.match(check(['FCM_SERVICE_ACCOUNT_FILE=fb.json'], { 'fb.json': '{"type": "authorized_user"}' }), /\[FALHA\] .*fb.json não é uma conta de serviço/);
  assert.match(check(['FCM_SERVICE_ACCOUNT_FILE=fb.json'], { 'fb.json': '{"type": "service_account", "project_id": "x"}' }), /\[ OK \] avisos do aplicativo Android \(FCM\) configurados/);
  assert.match(check(['APNS_KEY_FILE=k.p8'], { 'k.p8': 'lixo' }), /\[FALHA\] .*k.p8 não parece uma chave/);
  assert.match(check(['APNS_KEY_FILE=k.p8'], { 'k.p8': '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----' }), /\[FALHA\] APNS_KEY_FILE definido sem APNS_KEY_ID/);
  assert.match(check(['APNS_KEY_FILE=k.p8', 'APNS_KEY_ID=ABCDE12345', 'APNS_TEAM_ID=TEAM123456', 'APNS_BUNDLE_ID=br.com.escola.app']), /\[ OK \] avisos do aplicativo iPhone \(APNs\) configurados/);
});
