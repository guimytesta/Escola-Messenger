// Web Push sem dependências: criptografia de conteúdo (RFC 8291, aes128gcm) e autenticação VAPID (RFC 8292).
// Só usa o node:crypto. O envio HTTP fica em apps/web (lib/push-transport.ts).
import { createCipheriv, createDecipheriv, createECDH, createPrivateKey, createPublicKey, hkdfSync, randomBytes, sign, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';

export const b64u = (b: Uint8Array): string => Buffer.from(b).toString('base64url');
export const fromB64u = (s: string): Buffer => Buffer.from(s, 'base64url');

const RECORD_SIZE = 4096;
export const MAX_PLAINTEXT = RECORD_SIZE - 16 - 1; // tag de 16 bytes + delimitador

export interface PushKeys { p256dh: string; auth: string } // base64url, como o navegador entrega

// ---------------------------------------------------------------- conteúdo

// salt e chave efêmera só são informados nos testes (vetor da RFC); em produção são aleatórios.
export function encryptPayload(
  plaintext: Uint8Array, keys: PushKeys, opts: { salt?: Buffer; ephemeral?: { privateKey: Buffer; publicKey: Buffer } } = {},
): Buffer {
  if (plaintext.length > MAX_PLAINTEXT) throw new Error('Conteúdo grande demais para um push.');
  const uaPublic = fromB64u(keys.p256dh);
  const authSecret = fromB64u(keys.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) throw new Error('Chave p256dh inválida.');
  if (authSecret.length !== 16) throw new Error('Segredo de autenticação inválido.');

  const ecdh = createECDH('prime256v1');
  if (opts.ephemeral) ecdh.setPrivateKey(opts.ephemeral.privateKey); else ecdh.generateKeys();
  const asPublic = opts.ephemeral ? opts.ephemeral.publicKey : ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const salt = opts.salt ?? randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));

  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([0x02])])), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, body]);
}

// Só para testes e verificação: o que o navegador faz com a chave privada da assinatura.
export function decryptPayload(body: Buffer, uaPrivate: Buffer, uaPublic: Buffer, authSecret: Buffer): Buffer {
  const salt = body.subarray(0, 16);
  const idLen = body[20]!;
  const asPublic = body.subarray(21, 21 + idLen);
  const data = body.subarray(21 + idLen);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(uaPrivate);
  const shared = ecdh.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(data.subarray(data.length - 16));
  const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
  let end = plain.length;
  while (end > 0 && plain[end - 1] === 0) end--; // padding
  if (plain[end - 1] !== 0x02) throw new Error('Delimitador de registro inválido.');
  return plain.subarray(0, end - 1);
}

// ------------------------------------------------------------------- VAPID

export interface VapidKeys { publicKey: string; privateKey: string; subject: string } // base64url; subject: mailto: ou https://

export function validateVapid(k: VapidKeys): void {
  if (fromB64u(k.publicKey).length !== 65 || fromB64u(k.publicKey)[0] !== 0x04) throw new Error('VAPID_PUBLIC_KEY inválida (esperado ponto P-256 de 65 bytes).');
  if (fromB64u(k.privateKey).length !== 32) throw new Error('VAPID_PRIVATE_KEY inválida (esperado 32 bytes).');
  if (!/^(mailto:|https:\/\/)/.test(k.subject) && !/^http:\/\/localhost(:\d+)?/.test(k.subject)) throw new Error('VAPID_SUBJECT deve começar com mailto: ou https://.');
  vapidPrivateKey(k); // confere que a chave pública corresponde à privada
}

function vapidPrivateKey(k: VapidKeys): KeyObject {
  const pub = fromB64u(k.publicKey);
  // A pública precisa ser a derivada da privada (o JWK aceitaria um par trocado sem reclamar).
  const e = createECDH('prime256v1');
  e.setPrivateKey(fromB64u(k.privateKey));
  if (!e.getPublicKey().equals(pub)) throw new Error('A chave pública VAPID não corresponde à privada.');
  return createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: k.privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
    format: 'jwk',
  });
}

export function vapidAuthorization(k: VapidKeys, endpoint: string, now = Date.now()): string {
  const aud = new URL(endpoint).origin;
  const head = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(Buffer.from(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: k.subject })));
  const sig = sign('sha256', Buffer.from(`${head}.${claims}`), { key: vapidPrivateKey(k), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${k.publicKey}`;
}

// Só para testes: confere uma assinatura VAPID como o serviço de push faz.
export function verifyVapidAuthorization(header: string, expectedAud: string, now = Date.now()): { ok: boolean; sub?: string; reason?: string } {
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header);
  if (!m) return { ok: false, reason: 'formato' };
  const [, h, c, s, k] = m as unknown as [string, string, string, string, string];
  const claims = JSON.parse(fromB64u(c).toString()) as { aud: string; exp: number; sub: string };
  if (claims.aud !== expectedAud) return { ok: false, reason: 'aud' };
  if (claims.exp * 1000 < now || claims.exp * 1000 > now + 24 * 3600 * 1000) return { ok: false, reason: 'exp' };
  const pub = fromB64u(k);
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
  const ok = verify('sha256', Buffer.from(`${h}.${c}`), { key, dsaEncoding: 'ieee-p1363' }, fromB64u(s));
  return { ok, sub: claims.sub };
}

// Gera um par de chaves VAPID (o install.sh usa openssl; isto serve a testes e a scripts).
export function generateVapid(subject: string): VapidKeys {
  const e = createECDH('prime256v1');
  e.generateKeys();
  return { publicKey: b64u(e.getPublicKey()), privateKey: b64u(e.getPrivateKey()), subject };
}
