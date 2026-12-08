import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import {
  apnsProviderToken, apnsRequest, classifyApns, classifyFcm, fcmAssertion, fcmSendRequest, fcmTokenRequestBody, isAppId, isApnsToken,
  isFcmToken, parseFcmServiceAccount, safeAppPath, validateApnsConfig,
} from './native-push.ts';

const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const apns = { keyId: 'ABCDE12345', teamId: 'TEAM123456', bundleId: 'br.com.escola.messenger', privateKey: ec.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), production: true };
const part = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString());
const msg = { kind: 'message', title: 'Escola Modelo', body: 'Nova mensagem da escola', path: '/conversas' };

test('APNs: token do provedor é ES256 verificável e leva key id, time e emissão', () => {
  const t = apnsProviderToken(apns, 1_700_000_000);
  const [h, c, s] = t.split('.') as [string, string, string];
  assert.deepEqual(part(h), { alg: 'ES256', kid: 'ABCDE12345', typ: 'JWT' });
  assert.deepEqual(part(c), { iss: 'TEAM123456', iat: 1_700_000_000 });
  assert.ok(verify('sha256', Buffer.from(`${h}.${c}`), { key: ec.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  assert.equal(Buffer.from(s, 'base64url').length, 64); // r||s, não DER
});

test('APNs: pedido leva só o texto genérico e o caminho; sandbox x produção; token inválido', () => {
  const dev = 'a'.repeat(64);
  const r = apnsRequest(apns, dev, msg, 1000);
  assert.equal(r.origin, 'https://api.push.apple.com');
  assert.equal(r.path, `/3/device/${dev}`);
  assert.equal(r.headers['apns-topic'], 'br.com.escola.messenger');
  assert.equal(r.headers['apns-push-type'], 'alert');
  assert.equal(r.headers['apns-expiration'], '4600');
  assert.deepEqual(JSON.parse(r.body), { aps: { alert: { title: 'Escola Modelo', body: 'Nova mensagem da escola' }, sound: 'default', 'thread-id': 'message' }, path: '/conversas' });
  assert.equal(apnsRequest({ ...apns, production: false }, dev, msg, 1).origin, 'https://api.sandbox.push.apple.com');
  assert.throws(() => apnsRequest(apns, 'curto', msg, 1), /inválido/);
  assert.ok(!JSON.parse(apnsRequest(apns, dev, { ...msg, path: 'https://evil.example' }, 1).body).path); // caminho inseguro é descartado
});

test('APNs: configuração é validada (ids e chave)', () => {
  validateApnsConfig(apns);
  assert.throws(() => validateApnsConfig({ ...apns, keyId: 'x' }), /KEY_ID/);
  assert.throws(() => validateApnsConfig({ ...apns, teamId: 'x' }), /TEAM_ID/);
  assert.throws(() => validateApnsConfig({ ...apns, bundleId: 'sem ponto' }), /BUNDLE_ID/);
  assert.throws(() => validateApnsConfig({ ...apns, privateKey: 'lixo' }), /p8/);
});

const sa = () => JSON.stringify({ type: 'service_account', project_id: 'escola-modelo-123', client_email: 'fcm@escola-modelo-123.iam.gserviceaccount.com',
  private_key: rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), token_uri: 'https://oauth2.googleapis.com/token' });

test('FCM: conta de serviço validada; pedido de token é RS256 verificável', () => {
  const acct = parseFcmServiceAccount(sa());
  assert.equal(acct.projectId, 'escola-modelo-123');
  const a = fcmAssertion(acct, 2_000_000_000);
  const [h, c, s] = a.split('.') as [string, string, string];
  assert.deepEqual(part(h), { alg: 'RS256', typ: 'JWT' });
  assert.deepEqual(part(c), { iss: acct.clientEmail, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: 2_000_000_000, exp: 2_000_003_600 });
  assert.ok(verify('RSA-SHA256', Buffer.from(`${h}.${c}`), rsa.publicKey, Buffer.from(s, 'base64url')));
  const form = new URLSearchParams(fcmTokenRequestBody(acct, 5));
  assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  assert.ok(form.get('assertion')!.split('.').length === 3);
  assert.throws(() => parseFcmServiceAccount('{'), /JSON/);
  assert.throws(() => parseFcmServiceAccount(JSON.stringify({ type: 'authorized_user' })), /conta de serviço/);
  assert.throws(() => parseFcmServiceAccount(JSON.stringify({ ...JSON.parse(sa()), token_uri: 'https://evil.example/token' })), /token_uri/);
  assert.throws(() => parseFcmServiceAccount(JSON.stringify({ ...JSON.parse(sa()), private_key: 'lixo' })), /private_key/);
});

test('FCM: mensagem genérica, canal "avisos", prioridade alta; só host do Google', () => {
  const acct = parseFcmServiceAccount(sa());
  const tok = 'f'.repeat(152);
  const r = fcmSendRequest(acct, tok, msg);
  assert.equal(r.url, 'https://fcm.googleapis.com/v1/projects/escola-modelo-123/messages:send');
  assert.deepEqual(r.body.message.notification, { title: 'Escola Modelo', body: 'Nova mensagem da escola' });
  assert.deepEqual(r.body.message.data, { kind: 'message', path: '/conversas' });
  assert.equal(r.body.message.android.priority, 'HIGH');
  assert.equal(r.body.message.android.notification.channel_id, 'avisos');
  assert.throws(() => fcmSendRequest(acct, 'x', msg), /inválido/);
});

test('classificação das respostas e validações de entrada', () => {
  assert.equal(classifyApns(200), 'ok');
  assert.equal(classifyApns(410, 'Unregistered'), 'invalid');
  assert.equal(classifyApns(400, 'BadDeviceToken'), 'invalid');
  assert.equal(classifyApns(400, 'PayloadEmpty'), 'retry');
  assert.equal(classifyApns(403, 'ExpiredProviderToken'), 'auth');
  assert.equal(classifyApns(503), 'retry');
  assert.equal(classifyFcm(200), 'ok');
  assert.equal(classifyFcm(404, 'UNREGISTERED'), 'invalid');
  assert.equal(classifyFcm(400, 'INVALID_ARGUMENT'), 'invalid');
  assert.equal(classifyFcm(401), 'auth');
  assert.equal(classifyFcm(429, 'QUOTA_EXCEEDED'), 'retry');
  assert.ok(isApnsToken('0'.repeat(64)) && !isApnsToken('xyz') && !isApnsToken('g'.repeat(64)));
  assert.ok(isFcmToken('a'.repeat(60)) && !isFcmToken('curto') && !isFcmToken(`${'a'.repeat(60)} x`));
  assert.ok(isAppId('br.com.escola.app') && !isAppId('semponto') && !isAppId('br..x'));
  assert.equal(safeAppPath('/mural'), '/mural');
  assert.equal(safeAppPath('/autorizacoes?x=1'), '/autorizacoes?x=1');
  for (const bad of ['//evil.com', 'https://evil.com', '/a/../b', 'javascript:1', '', null, 5, '/a b']) assert.equal(safeAppPath(bad), null, String(bad));
});
