// Logotipo e ícone da escola: quem pode, validação do arquivo, troca e remoção, e a limpeza de órfãos não os apaga.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { mkdtempSync, utimesSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultIconPng } from '../packages/core/src/icon.ts';
import { jpegWithGps, pngSmall, svgBomb } from './fixtures.ts';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID e DATABASE_URL' : false;
process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH ??= '/messenger';
process.env.DISABLE_WORKER = '1';
const root = mkdtempSync(join(tmpdir(), 'brand-'));
process.env.STORAGE_DIR = root;

const tag = `brd${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();

type Mod<T> = T extends Promise<infer U> ? U : never;
let B: Mod<typeof import('../apps/web/src/lib/services/branding.ts')>;
let F: Mod<typeof import('../apps/web/src/lib/services/files.ts')>;
let C: Mod<typeof import('../apps/web/src/lib/services/context.ts')>;
let S: Mod<typeof import('../apps/web/src/lib/services/subject.ts')>;
let owner: pg.Client;
let originalSecurity: unknown, originalPwa: unknown;
const ids: Record<string, string> = {};
const actors: Record<string, NonNullable<Awaited<ReturnType<typeof S.loadUser>>>> = {};
const act = (n: string) => actors[n]!.actor;

async function rejects(fn: () => Promise<unknown>, ctor: abstract new (...a: never[]) => Error, msg?: RegExp) {
  await assert.rejects(fn, (e: unknown) => {
    assert.ok(e instanceof ctor, `esperava ${ctor.name}, veio ${e instanceof Error ? `${e.constructor.name}: ${e.message}` : e}`);
    if (msg) assert.match((e as Error).message, msg);
    return true;
  });
}

before(async () => {
  if (skip) return;
  [B, F, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/branding.ts'), import('../apps/web/src/lib/services/files.ts'),
    import('../apps/web/src/lib/services/context.ts'), import('../apps/web/src/lib/services/subject.ts'),
  ]);
  owner = new pg.Client();
  await owner.connect();
  const cfg = (await owner.query(`SELECT security, pwa FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0];
  originalSecurity = cfg?.security; originalPwa = cfg?.pwa;
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}', pwa = '{}' WHERE school_id = $1`, [SCHOOL]);
  for (const [n, r] of [['admin', 'school_admin'], ['tec', 'technical_admin'], ['sec', 'secretary'], ['prof', 'teacher'], ['mae', 'guardian']] as const) {
    ids[n] = (await owner.query(`INSERT INTO users (school_id, email, display_name, status) VALUES ($1, $2, $3, 'active') RETURNING id`, [SCHOOL, mail(n), n])).rows[0].id;
    await owner.query(`INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = $3`, [ids[n], SCHOOL, r]);
    actors[n] = (await S.loadUser(ids[n]!))!;
  }
});

after(async () => {
  if (skip) return;
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`DELETE FROM audit_log WHERE actor_user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM users WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query('COMMIT');
  await owner.query(`UPDATE school_settings SET security = $2, pwa = $3 WHERE school_id = $1`, [SCHOOL, JSON.stringify(originalSecurity), JSON.stringify(originalPwa ?? {})]);
  await owner.end();
  const { pool } = await import('../apps/web/src/lib/db.ts');
  await pool().end();
});

const icon = (size: number) => new Uint8Array(defaultIconPng(size, '#0a6b4f', '#ffffff'));
const fileOf = (key: string) => join(root, key);

test('só quem administra as configurações envia; secretaria, professor e família não', { skip }, async () => {
  for (const n of ['sec', 'prof', 'mae']) {
    await rejects(() => B.setBrand(act(n), 'logo', pngSmall()), C.ForbiddenError);
    await rejects(() => B.clearBrand(act(n), 'logo'), C.ForbiddenError);
  }
  await B.setBrand(act('tec'), 'logo', pngSmall()); // administrador técnico tem as configurações
  await B.clearBrand(act('tec'), 'logo');
  assert.deepEqual(await B.getBrand(), {});
});

test('logotipo: aceita JPEG/PNG/WebP, limpa metadados, recusa SVG, texto e arquivo grande', { skip }, async () => {
  await rejects(() => B.setBrand(act('admin'), 'logo', svgBomb()), C.ValidationError, /Formato não aceito/);
  await rejects(() => B.setBrand(act('admin'), 'logo', new TextEncoder().encode('<html>')), C.ValidationError);
  await rejects(() => B.setBrand(act('admin'), 'logo', new Uint8Array(1024 * 1024 + 1)), C.ValidationError, /grande demais/);
  await B.setBrand(act('admin'), 'logo', jpegWithGps());
  const got = await B.readBrand('logo');
  assert.equal(got!.mime, 'image/jpeg');
  const stored = Buffer.from(got!.data).toString('latin1');
  assert.ok(!stored.includes('GPS') && !stored.includes('modelo-do-celular'), 'metadados no arquivo gravado');
});

test('ícone: PNG quadrado de 512 a 2048; recusa JPEG, retangular, pequeno e grande demais', { skip }, async () => {
  await rejects(() => B.setBrand(act('admin'), 'icon', jpegWithGps()), C.ValidationError, /PNG/);
  await rejects(() => B.setBrand(act('admin'), 'icon', pngSmall()), C.ValidationError, /entre 512 e 2048/); // 1x1
  await rejects(() => B.setBrand(act('admin'), 'icon', icon(256)), C.ValidationError, /entre 512 e 2048/);
  await B.setBrand(act('admin'), 'icon', icon(512));
  const got = await B.readBrand('icon');
  assert.equal(got!.mime, 'image/png');
});

test('trocar apaga o arquivo antigo; remover volta ao padrão; auditoria', { skip }, async () => {
  const before = (await B.getBrand()).icon!;
  assert.ok(existsSync(fileOf(before.key)));
  await B.setBrand(act('admin'), 'icon', icon(1024));
  const after = (await B.getBrand()).icon!;
  assert.notEqual(after.key, before.key);
  assert.ok(!existsSync(fileOf(before.key)), 'arquivo antigo ficou no disco');
  await B.clearBrand(act('admin'), 'icon');
  assert.equal((await B.getBrand()).icon, undefined);
  assert.equal(await B.readBrand('icon'), null);
  assert.ok(!existsSync(fileOf(after.key)));
  const a = (await owner.query(`SELECT action FROM audit_log WHERE actor_user_id = $1 AND action LIKE 'settings.brand_%'`, [ids.admin])).rows.map((r) => r.action);
  assert.ok(a.includes('settings.brand_updated') && a.includes('settings.brand_removed'));
});

test('a limpeza de arquivos órfãos não apaga o logotipo nem o ícone', { skip }, async () => {
  await B.setBrand(act('admin'), 'icon', icon(512));
  const logo = (await B.getBrand()).logo!, ic = (await B.getBrand()).icon!;
  const old = new Date(Date.now() - 3 * 3600_000);
  for (const k of [logo.key, ic.key]) utimesSync(fileOf(k), old, old); // mais velhos que a folga de 1 h
  await F.purgeOrphans();
  assert.ok(existsSync(fileOf(logo.key)) && existsSync(fileOf(ic.key)), 'marca apagada pela limpeza');
  assert.ok(await B.readBrand('logo') && await B.readBrand('icon'));
});
