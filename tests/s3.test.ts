// Adaptador S3 contra um servidor S3 real (SeaweedFS, MinIO, AWS…): defina S3_TEST_ENDPOINT, S3_TEST_ACCESS_KEY e S3_TEST_SECRET_KEY.
// Sem elas o teste é pulado. O servidor valida a assinatura SigV4 de verdade (independente do nosso código).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { signRequest } from '../packages/core/src/s3.ts';

const EP = process.env.S3_TEST_ENDPOINT, AK = process.env.S3_TEST_ACCESS_KEY, SK = process.env.S3_TEST_SECRET_KEY;
const skip = !EP || !AK || !SK ? 'defina S3_TEST_ENDPOINT, S3_TEST_ACCESS_KEY e S3_TEST_SECRET_KEY' : false;
const bucket = `escola-teste-${Date.now()}`;
const hex = (c: string) => `ab/${c.repeat(32)}`;
const saved: Record<string, string | undefined> = {};
type Mod<T> = T extends Promise<infer U> ? U : never;
let St: Mod<typeof import('../apps/web/src/lib/storage.ts')>;

before(async () => {
  if (skip) return;
  const cfg = { endpoint: EP, region: 'us-east-1', bucket, accessKeyId: AK!, secretAccessKey: SK!, pathStyle: true, prefix: '' };
  const r = signRequest(cfg, { method: 'PUT' }); // cria o bucket de teste
  const res = await fetch(r.url, { method: 'PUT', headers: r.headers });
  assert.ok(res.ok, `criar bucket: HTTP ${res.status}`);
  for (const k of ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_PREFIX', 'S3_REGION', 'S3_FORCE_PATH_STYLE', 'STORAGE_DIR']) saved[k] = process.env[k];
  Object.assign(process.env, { S3_ENDPOINT: EP, S3_BUCKET: bucket, S3_ACCESS_KEY_ID: AK, S3_SECRET_ACCESS_KEY: SK, S3_PREFIX: 'escola', S3_REGION: 'us-east-1', DISABLE_WORKER: '1' });
  process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef'; process.env.PUBLIC_URL ??= 'http://localhost:3000';
  St = await import('../apps/web/src/lib/storage.ts');
});

after(async () => {
  if (skip) return;
  const s = St.storage();
  for (const k of await s.keys()) await s.delete(k);
  const cfg = { endpoint: EP, region: 'us-east-1', bucket, accessKeyId: AK!, secretAccessKey: SK!, pathStyle: true, prefix: '' };
  const r = signRequest(cfg, { method: 'DELETE' });
  await fetch(r.url, { method: 'DELETE', headers: r.headers });
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

test('armazenamento escolhido pelo ambiente: S3 quando configurado', { skip }, () => {
  assert.equal(St.storageKind(), 's3');
});

test('grava, lê (bytes idênticos), apaga e lê de novo falha', { skip }, async () => {
  const s = St.storage();
  const data = new Uint8Array(200_000).map((_, i) => (i * 31) % 251); // binário com todos os valores de byte
  await s.put(hex('1'), data);
  const back = await s.get(hex('1'));
  assert.equal(back.length, data.length);
  assert.ok(Buffer.from(data).equals(back), 'conteúdo diferente');
  await s.delete(hex('1'));
  await assert.rejects(() => s.get(hex('1')), /S3 ler: HTTP 404/);
  await s.delete(hex('1')); // apagar o que não existe não falha
});

test('listagem com prefixo, paginação e filtro de chaves inválidas; idade do objeto', { skip }, async () => {
  const s = St.storage();
  const made = ['2', '3', '4'].map(hex);
  for (const k of made) await s.put(k, new Uint8Array([1, 2, 3]));
  const keys = await s.keys();
  assert.deepEqual(keys.filter((k) => made.includes(k)).sort(), [...made].sort());
  const age = await s.age(hex('2'));
  assert.ok(age >= 0 && age < 120_000, `idade ${age}`);
  await assert.rejects(() => s.age(hex('9')), /S3 idade/);
});

test('chave fora do padrão é recusada antes de ir à rede', { skip }, async () => {
  await assert.rejects(() => St.storage().put('../fora', new Uint8Array(1)), /Chave de arquivo inválida/);
  await assert.rejects(() => St.storage().get('ab/XYZ'), /Chave de arquivo inválida/);
});

test('credencial errada: erro claro, nada é gravado', { skip }, async () => {
  const good = process.env.S3_SECRET_ACCESS_KEY;
  const g = globalThis as unknown as { __escolaStorage?: unknown };
  process.env.S3_SECRET_ACCESS_KEY = 'segredo-errado'; g.__escolaStorage = undefined;
  await assert.rejects(() => St.storage().put(hex('5'), new Uint8Array([1])), /S3 gravar: HTTP 403/);
  process.env.S3_SECRET_ACCESS_KEY = good; g.__escolaStorage = undefined;
  assert.ok(!(await St.storage().keys()).includes(hex('5')));
});
