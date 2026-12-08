import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { MAX_PLAINTEXT, decryptPayload, encryptPayload, fromB64u, generateVapid, validateVapid, vapidAuthorization, verifyVapidAuthorization } from './webpush.ts';

// Vetor de teste do Apêndice A da RFC 8291.
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

test('criptografia bate byte a byte com o vetor oficial da RFC 8291', () => {
  const out = encryptPayload(Buffer.from(RFC.plaintext), { p256dh: RFC.uaPublic, auth: RFC.auth }, {
    salt: fromB64u(RFC.salt), ephemeral: { privateKey: fromB64u(RFC.asPrivate), publicKey: fromB64u(RFC.asPublic) },
  });
  assert.equal(out.toString('base64url'), RFC.body);
  // e o lado do navegador lê de volta o que o servidor cifrou
  const plain = decryptPayload(fromB64u(RFC.body), fromB64u(RFC.uaPrivate), fromB64u(RFC.uaPublic), fromB64u(RFC.auth));
  assert.equal(plain.toString(), RFC.plaintext);
});

test('ida e volta com chaves novas; cada envio tem salt e chave efêmera próprios; conteúdo adulterado é recusado', () => {
  const ua = createECDH('prime256v1'); ua.generateKeys();
  const auth = Buffer.from('0123456789abcdef');
  const keys = { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') };
  const msg = Buffer.from(JSON.stringify({ title: 'Escola', body: 'Nova mensagem da escola', url: '/conversas' }));
  const a = encryptPayload(msg, keys);
  const b = encryptPayload(msg, keys);
  assert.notDeepEqual(a, b);
  assert.deepEqual(a.subarray(0, 16).equals(b.subarray(0, 16)), false);
  assert.equal(decryptPayload(a, ua.getPrivateKey(), ua.getPublicKey(), auth).toString(), msg.toString());
  const bad = Buffer.from(a); bad[bad.length - 5]! ^= 1;
  assert.throws(() => decryptPayload(bad, ua.getPrivateKey(), ua.getPublicKey(), auth));
  const wrongAuth = Buffer.from('fedcba9876543210');
  assert.throws(() => decryptPayload(a, ua.getPrivateKey(), ua.getPublicKey(), wrongAuth));
});

test('recusa chaves de assinatura inválidas e conteúdo grande demais', () => {
  const ua = createECDH('prime256v1'); ua.generateKeys();
  const ok = { p256dh: ua.getPublicKey().toString('base64url'), auth: Buffer.alloc(16).toString('base64url') };
  assert.throws(() => encryptPayload(Buffer.from('x'), { ...ok, p256dh: 'curta' }), /p256dh/);
  assert.throws(() => encryptPayload(Buffer.from('x'), { ...ok, auth: 'curta' }), /autenticação/);
  assert.throws(() => encryptPayload(Buffer.alloc(MAX_PLAINTEXT + 1), ok), /grande demais/);
  assert.doesNotThrow(() => encryptPayload(Buffer.alloc(MAX_PLAINTEXT), ok));
});

test('VAPID: o cabeçalho é verificável com a chave pública, no escopo do serviço de push', () => {
  const k = generateVapid('https://escola.exemplo.com.br');
  validateVapid(k);
  const endpoint = 'https://fcm.googleapis.com/fcm/send/abc123';
  const h = vapidAuthorization(k, endpoint);
  assert.deepEqual(verifyVapidAuthorization(h, 'https://fcm.googleapis.com'), { ok: true, sub: 'https://escola.exemplo.com.br' });
  assert.equal(verifyVapidAuthorization(h, 'https://updates.push.services.mozilla.com').ok, false); // outro serviço
  assert.equal(verifyVapidAuthorization(h, 'https://fcm.googleapis.com', Date.now() + 13 * 3600 * 1000).ok, false); // expirado
  const other = generateVapid('https://x.example');
  const tampered = h.replace(/k=.*$/, `k=${other.publicKey}`);
  assert.equal(verifyVapidAuthorization(tampered, 'https://fcm.googleapis.com').ok, false); // chave diferente da que assinou
  assert.equal(verifyVapidAuthorization('Bearer x', 'https://fcm.googleapis.com').ok, false);
});

test('VAPID: valida formato das chaves e do contato', () => {
  const k = generateVapid('mailto:contato@escola.exemplo.com.br');
  assert.doesNotThrow(() => validateVapid(k));
  assert.throws(() => validateVapid({ ...k, publicKey: 'x' }), /VAPID_PUBLIC_KEY/);
  assert.throws(() => validateVapid({ ...k, privateKey: 'x' }), /VAPID_PRIVATE_KEY/);
  assert.throws(() => validateVapid({ ...k, subject: 'ftp://x' }), /VAPID_SUBJECT/);
  assert.throws(() => validateVapid({ ...k, publicKey: generateVapid('https://a.b').publicKey }), /não corresponde/); // par trocado
});
