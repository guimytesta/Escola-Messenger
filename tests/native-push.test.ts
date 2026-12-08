// Push nativo dos aplicativos das lojas: registro de tokens, envio com texto genérico, limpeza de tokens
// inválidos, integração com a fila e os transportes (FCM com fetch falso, APNs com servidor HTTP/2 local).
// Requer DATABASE_URL, SCHOOL_ID e PG* do dono.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import http2 from 'node:http2';
import { generateKeyPairSync, createPublicKey, verify } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID e DATABASE_URL' : false;
const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.APNS_KEY = ec.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().replace(/\n/g, '\\n');
process.env.APNS_KEY_ID = 'ABCDE12345';
process.env.APNS_TEAM_ID = 'TEAM123456';
process.env.APNS_BUNDLE_ID = 'br.com.escola.modelo';
process.env.FCM_SERVICE_ACCOUNT_JSON = JSON.stringify({ type: 'service_account', project_id: 'escola-modelo-123', client_email: 'fcm@escola-modelo-123.iam.gserviceaccount.com',
  private_key: rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), token_uri: 'https://oauth2.googleapis.com/token' });
process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH = '/messenger';
process.env.BASE_PATH = '/messenger';
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'escola-files-'));
process.env.DISABLE_WORKER = '1';
delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY; // só o push nativo

const tag = `npx${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
type Mod<T> = T extends Promise<infer U> ? U : never;
let N: Mod<typeof import('../apps/web/src/lib/services/native-push.ts')>;
let P: Mod<typeof import('../apps/web/src/lib/services/push.ts')>;
let O: Mod<typeof import('../apps/web/src/lib/outbox.ts')>;
let C: Mod<typeof import('../apps/web/src/lib/services/context.ts')>;
let S: Mod<typeof import('../apps/web/src/lib/services/subject.ts')>;
let T: Mod<typeof import('../apps/web/src/lib/native-push-transport.ts')>;
let owner: pg.Client;
let originalSecurity: unknown;
const ids: Record<string, string> = {};
const actors: Record<string, NonNullable<Awaited<ReturnType<typeof S.loadUser>>>> = {};
const act = (n: string) => actors[n]!.actor;
const mk = async (q: string, p: unknown[]) => (await owner.query(q, p)).rows[0].id as string;
const iosTok = (n: number) => String(n).padStart(2, '0').repeat(32);          // 64 hex
const andTok = (n: number) => `fcm-${n}-`.padEnd(80, 'x');                      // token longo do FCM

async function rejects(fn: () => Promise<unknown>, ctor: abstract new (...a: never[]) => Error, msg?: RegExp) {
  await assert.rejects(fn, (e: unknown) => {
    assert.ok(e instanceof ctor, `esperava ${ctor.name}, veio ${e instanceof Error ? `${e.constructor.name}: ${e.message}` : e}`);
    if (msg) assert.match((e as Error).message, msg);
    return true;
  });
}

before(async () => {
  if (skip) return;
  [N, P, O, C, S, T] = await Promise.all([
    import('../apps/web/src/lib/services/native-push.ts'), import('../apps/web/src/lib/services/push.ts'), import('../apps/web/src/lib/outbox.ts'),
    import('../apps/web/src/lib/services/context.ts'), import('../apps/web/src/lib/services/subject.ts'), import('../apps/web/src/lib/native-push-transport.ts'),
  ]);
  owner = new pg.Client();
  await owner.connect();
  originalSecurity = (await owner.query(`SELECT security FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0]?.security;
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}' WHERE school_id = $1`, [SCHOOL]);
  await owner.query(`DELETE FROM domain_events WHERE processed_at IS NULL`);
  for (const [n, r] of [['admin', 'school_admin'], ['mae', 'guardian'], ['paiB', 'guardian']] as const) {
    ids[n] = await mk(`INSERT INTO users (school_id, email, display_name, status) VALUES ($1, $2, $3, 'active') RETURNING id`, [SCHOOL, mail(n), n]);
    await owner.query(`INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = $3`, [ids[n], SCHOOL, r]);
    actors[n] = (await S.loadUser(ids[n]!))!;
  }
});

after(async () => {
  if (skip) return;
  N.setNativeSender(null);
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`DELETE FROM users WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query('COMMIT');
  await owner.query(`UPDATE school_settings SET security = $2 WHERE school_id = $1`, [SCHOOL, JSON.stringify(originalSecurity)]);
  await owner.end();
  const { pool } = await import('../apps/web/src/lib/db.ts');
  await pool().end();
});

test('configuração: FCM e APNs reconhecidos a partir do ambiente', { skip }, () => {
  assert.deepEqual(N.nativeStatus(), { android: 'ativo', ios: 'ativo' });
  assert.ok(N.nativeEnabled() && P.pushEnabled());
});

test('painel da administração: só quem administra vê; mostra plataformas e aparelhos', { skip }, async () => {
  const o = await N.nativeOverview(act('admin'));
  assert.equal(o.ios.status, 'ativo'); assert.equal(o.ios.bundleId, 'br.com.escola.modelo');
  assert.equal(o.android.project, 'escola-modelo-123');
  assert.equal(typeof o.ios.devices, 'number');
  await rejects(() => N.nativeOverview(act('mae')), C.ForbiddenError);
});

test('registro: validações, troca de dono, limite por pessoa e remoção só do próprio token', { skip }, async () => {
  await rejects(() => N.registerToken(act('mae'), { platform: 'windows', token: iosTok(1), appId: 'br.com.escola.modelo' }), C.ValidationError, /Plataforma/);
  await rejects(() => N.registerToken(act('mae'), { platform: 'ios', token: 'curto', appId: 'br.com.escola.modelo' }), C.ValidationError, /Token/);
  await rejects(() => N.registerToken(act('mae'), { platform: 'ios', token: andTok(1), appId: 'br.com.escola.modelo' }), C.ValidationError, /Token/); // formato de Android no iPhone
  await rejects(() => N.registerToken(act('mae'), { platform: 'android', token: andTok(1), appId: 'sem ponto' }), C.ValidationError, /aplicativo/);
  await N.registerToken(act('mae'), { platform: 'ios', token: iosTok(1), appId: 'br.com.escola.modelo' });
  await N.registerToken(act('mae'), { platform: 'android', token: andTok(1), appId: 'br.com.escola.modelo' });
  assert.equal(await N.countTokens(act('mae')), 2);
  // O aparelho troca de pessoa: o token passa a ser de quem registrou por último.
  await N.registerToken(act('paiB'), { platform: 'ios', token: iosTok(1), appId: 'br.com.escola.modelo' });
  assert.equal(await N.countTokens(act('mae')), 1);
  assert.equal(await N.countTokens(act('paiB')), 1);
  // Remover token de outra pessoa não faz nada.
  await N.removeToken(act('mae'), iosTok(1));
  assert.equal(await N.countTokens(act('paiB')), 1);
  await N.removeToken(act('paiB'), iosTok(1));
  assert.equal(await N.countTokens(act('paiB')), 0);
  // Limite de 10 por pessoa: os mais antigos saem.
  for (let i = 10; i < 23; i++) await N.registerToken(act('admin'), { platform: 'ios', token: iosTok(i), appId: 'br.com.escola.modelo' });
  assert.equal(await N.countTokens(act('admin')), 10);
  const left = (await owner.query(`SELECT token FROM native_push_tokens WHERE user_id = $1`, [ids.admin])).rows.map((r) => r.token as string);
  assert.ok(left.includes(iosTok(22)) && !left.includes(iosTok(10)));
  await owner.query(`DELETE FROM native_push_tokens WHERE user_id = $1`, [ids.admin]);
});

test('envio: texto genérico, caminho sem o prefixo, remoção de token inválido e contagem de falhas', { skip }, async () => {
  await owner.query(`DELETE FROM native_push_tokens WHERE user_id = $1`, [ids.mae]);
  await N.registerToken(act('mae'), { platform: 'ios', token: iosTok(31), appId: 'br.com.escola.modelo' });
  await N.registerToken(act('mae'), { platform: 'android', token: andTok(31), appId: 'br.com.escola.modelo' });
  await N.registerToken(act('mae'), { platform: 'android', token: andTok(32), appId: 'br.com.escola.modelo' });
  const calls: { platform: string; token: string; msg: object }[] = [];
  const outcomes: Record<string, 'ok' | 'invalid' | 'retry'> = { [iosTok(31)]: 'ok', [andTok(31)]: 'ok', [andTok(32)]: 'invalid' };
  N.setNativeSender(async (platform, token, msg) => { calls.push({ platform, token, msg }); return outcomes[token]!; });
  const r = await P.sendPush(ids.mae!, { kind: 'message', title: 'Escola Modelo', body: 'Nova mensagem da escola', url: '/messenger/conversas' });
  assert.deepEqual(r, { sent: 2, removed: 1, failed: 0 });
  assert.equal(calls.length, 3);
  for (const c of calls) assert.deepEqual(c.msg, { kind: 'message', title: 'Escola Modelo', body: 'Nova mensagem da escola', path: '/conversas' });
  assert.equal(await N.countTokens(act('mae')), 2); // o inválido saiu
  // Falha repetida: sai depois de 5 tentativas.
  outcomes[andTok(31)] = 'retry';
  for (let i = 0; i < 4; i++) await P.sendPush(ids.mae!, { kind: 'message', title: 'x', body: 'y', url: '/messenger/mural' });
  assert.equal(await N.countTokens(act('mae')), 2);
  const r5 = await P.sendPush(ids.mae!, { kind: 'message', title: 'x', body: 'y', url: '/messenger/mural' });
  assert.equal(r5.failed, 1);
  assert.equal(await N.countTokens(act('mae')), 1);
  assert.equal(N.appPathFromUrl('/messenger/autorizacoes', '/messenger'), '/autorizacoes');
  assert.equal(N.appPathFromUrl('https://evil.example/x', '/messenger'), '/');
});

test('fila: o evento vira push nativo respeitando a preferência de cada pessoa', { skip }, async () => {
  await owner.query(`DELETE FROM native_push_tokens WHERE user_id = ANY($1)`, [[ids.mae, ids.paiB]]);
  await N.registerToken(act('mae'), { platform: 'ios', token: iosTok(41), appId: 'br.com.escola.modelo' });
  await N.registerToken(act('paiB'), { platform: 'android', token: andTok(41), appId: 'br.com.escola.modelo' });
  await P.setPreference(act('paiB'), 'consent', false); // paiB desligou este tipo
  const sent: string[] = [];
  N.setNativeSender(async (_p, token) => { sent.push(token); return 'ok'; });
  await owner.query(`INSERT INTO domain_events (school_id, type, payload) VALUES ($1, 'consent.created', $2)`, [SCHOOL, JSON.stringify({ userIds: [ids.mae, ids.paiB] })]);
  for (let i = 0; i < 5; i++) if ((await O.processBatch(50)) === 0) break;
  assert.deepEqual(sent, [iosTok(41)]);
});

test('transporte FCM: token OAuth em cache, renovação em 401 e classificação das respostas', { skip }, async () => {
  const cfg = { fcm: (await import('@escola/core')).parseFcmServiceAccount(process.env.FCM_SERVICE_ACCOUNT_JSON!), apns: null };
  const log: { url: string; auth?: string; body?: string }[] = [];
  let tokens = 0; let mode: 'ok' | 'expire' | 'unregistered' | 'quota' = 'ok';
  const fake = (async (url: string, init?: RequestInit) => {
    const h = init?.headers as Record<string, string> | undefined;
    log.push({ url, auth: h?.authorization, body: String(init?.body ?? '') });
    if (url === 'https://oauth2.googleapis.com/token') { tokens++; return Response.json({ access_token: `at-${tokens}`, expires_in: 3600 }); }
    if (mode === 'expire' && h?.authorization === 'Bearer at-1') return Response.json({ error: { status: 'UNAUTHENTICATED' } }, { status: 401 });
    if (mode === 'unregistered') return Response.json({ error: { status: 'UNREGISTERED' } }, { status: 404 });
    if (mode === 'quota') return Response.json({ error: { status: 'QUOTA_EXCEEDED' } }, { status: 429 });
    return Response.json({ name: 'projects/x/messages/1' });
  }) as unknown as typeof fetch;
  const send = T.createNativeSender(cfg, { fetch: fake });
  const msg = { kind: 'post', title: 'Escola Modelo', body: 'Novo recado no mural', path: '/mural' };
  assert.equal(await send('android', andTok(51), msg), 'ok');
  assert.equal(await send('android', andTok(51), msg), 'ok');
  assert.equal(tokens, 1); // token reaproveitado
  const sendCall = log.find((l) => l.url.includes('messages:send'))!;
  assert.equal(sendCall.url, 'https://fcm.googleapis.com/v1/projects/escola-modelo-123/messages:send');
  assert.equal(JSON.parse(sendCall.body!).message.token, andTok(51));
  mode = 'expire';
  assert.equal(await send('android', andTok(51), msg), 'ok'); // 401 → novo token → ok
  assert.equal(tokens, 2);
  mode = 'unregistered'; assert.equal(await send('android', andTok(51), msg), 'invalid');
  mode = 'quota'; assert.equal(await send('android', andTok(51), msg), 'retry');
  assert.equal(await send('ios', iosTok(1), msg), 'retry'); // sem APNs configurado
});

test('transporte APNs: HTTP/2 com token do provedor ES256, cabeçalhos e classificação', { skip }, async () => {
  const seen: { path: string; headers: http2.IncomingHttpHeaders; body: string }[] = [];
  let reply: { status: number; reason?: string } = { status: 200 };
  const server = http2.createServer();
  const open = new Set<http2.ServerHttp2Session>();
  server.on('session', (s) => { open.add(s); s.on('close', () => open.delete(s)); });
  server.on('stream', (stream, headers) => {
    let body = '';
    stream.on('data', (d) => { body += d; });
    stream.on('end', () => {
      seen.push({ path: String(headers[':path']), headers, body });
      stream.respond({ ':status': reply.status, 'content-type': 'application/json' });
      stream.end(reply.reason ? JSON.stringify({ reason: reply.reason }) : '');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  const core = await import('@escola/core');
  const cfg = { fcm: null, apns: { keyId: 'ABCDE12345', teamId: 'TEAM123456', bundleId: 'br.com.escola.modelo', production: true, privateKey: ec.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() } };
  const connect = ((origin: string) => { assert.equal(origin, 'https://api.push.apple.com'); return http2.connect(`http://127.0.0.1:${port}`); }) as unknown as typeof http2.connect;
  try {
    const send = T.createNativeSender(cfg, { connect });
    const msg = { kind: 'consent', title: 'Escola Modelo', body: 'Aviso sobre uma autorização do seu filho', path: '/autorizacoes' };
    const dev = 'ab'.repeat(32);
    assert.equal(await send('ios', dev, msg), 'ok');
    const q = seen[0]!;
    assert.equal(q.path, `/3/device/${dev}`);
    assert.equal(q.headers['apns-topic'], 'br.com.escola.modelo');
    assert.equal(q.headers['apns-push-type'], 'alert');
    const [h, c, s] = String(q.headers.authorization).replace('bearer ', '').split('.') as [string, string, string];
    assert.ok(verify('sha256', Buffer.from(`${h}.${c}`), { key: createPublicKey(ec.privateKey), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
    assert.deepEqual(JSON.parse(q.body).aps.alert, { title: 'Escola Modelo', body: 'Aviso sobre uma autorização do seu filho' });
    assert.equal(JSON.parse(q.body).path, '/autorizacoes');
    reply = { status: 410, reason: 'Unregistered' }; assert.equal(await send('ios', dev, msg), 'invalid');
    reply = { status: 400, reason: 'BadDeviceToken' }; assert.equal(await send('ios', dev, msg), 'invalid');
    reply = { status: 503 }; assert.equal(await send('ios', dev, msg), 'retry');
    // Token do provedor vencido: renova e tenta uma vez mais.
    let n = 0; reply = { status: 403, reason: 'ExpiredProviderToken' };
    server.removeAllListeners('stream');
    server.on('stream', (stream) => { n++; stream.respond({ ':status': n === 1 ? 403 : 200 }); stream.end(n === 1 ? JSON.stringify({ reason: 'ExpiredProviderToken' }) : ''); });
    assert.equal(await send('android', 'x', msg), 'retry'); // sem FCM
    assert.equal(await send('ios', dev, msg), 'ok');
    assert.equal(n, 2);
    void core;
  } finally { for (const s of open) s.destroy(); server.close(); }
});
