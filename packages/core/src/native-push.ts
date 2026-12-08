// Push nativo dos aplicativos das lojas: APNs (iPhone) e FCM HTTP v1 (Android), sem dependências (node:crypto).
// O conteúdo é sempre genérico (nome da escola + texto fixo); nada de aluno ou mensagem vai para a Apple ou o Google.
import { createPrivateKey, sign as cryptoSign } from 'node:crypto';

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const json = (o: unknown) => b64url(JSON.stringify(o));

export type NativePlatform = 'ios' | 'android';
export interface NativeMessage { kind: string; title: string; body: string; path: string }
export type SendOutcome = 'ok' | 'invalid' | 'auth' | 'retry';

// Hosts fixos: o servidor nunca contata um endereço informado por usuário.
export const APNS_HOST = { production: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com' } as const;
export const FCM_SEND_HOST = 'https://fcm.googleapis.com';
export const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';

// ----------------------------------------------------------------------------- tokens de aparelho

// O Capacitor entrega no iPhone o token do APNs em hexadecimal e no Android o token do FCM.
export const isApnsToken = (t: string) => /^[0-9a-f]{64,200}$/i.test(t);
export const isFcmToken = (t: string) => /^[A-Za-z0-9_:.\-]{50,4096}$/.test(t);
export const isValidDeviceToken = (platform: string, token: string) =>
  platform === 'ios' ? isApnsToken(token) : platform === 'android' ? isFcmToken(token) : false;
export const isAppId = (s: string) => /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_-]*)+$/.test(s) && s.length <= 200;

// Caminho dentro do aplicativo (vem do servidor e volta do aparelho): só caminho relativo seguro, sem protocolo.
export function safeAppPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  if (!/^\/[A-Za-z0-9/_\-.]*(\?[A-Za-z0-9=&_\-.%]*)?$/.test(raw) || raw.startsWith('//') || raw.includes('..')) return null;
  return raw;
}

// ------------------------------------------------------------------------------------------ APNs

export interface ApnsConfig { keyId: string; teamId: string; bundleId: string; privateKey: string; production: boolean }

export function validateApnsConfig(c: ApnsConfig): void {
  if (!/^[A-Z0-9]{10}$/.test(c.keyId)) throw new Error('APNS_KEY_ID inválido (10 letras e números).');
  if (!/^[A-Z0-9]{10}$/.test(c.teamId)) throw new Error('APNS_TEAM_ID inválido (10 letras e números).');
  if (!isAppId(c.bundleId)) throw new Error('APNS_BUNDLE_ID inválido.');
  try { apnsProviderToken(c, Math.floor(Date.now() / 1000)); } catch { throw new Error('Chave .p8 do APNs inválida (precisa ser a chave privada EC P-256 em PEM).'); }
}

// Token JWT (ES256) do provedor. O APNs aceita o mesmo token por até 60 min e recusa renovações a cada menos de 20 min.
export function apnsProviderToken(c: ApnsConfig, nowSec: number): string {
  const data = `${json({ alg: 'ES256', kid: c.keyId, typ: 'JWT' })}.${json({ iss: c.teamId, iat: nowSec })}`;
  const sig = cryptoSign('sha256', Buffer.from(data), { key: createPrivateKey(c.privateKey), dsaEncoding: 'ieee-p1363' });
  return `${data}.${b64url(sig)}`;
}

export function apnsRequest(c: ApnsConfig, deviceToken: string, msg: NativeMessage, nowSec: number) {
  if (!isApnsToken(deviceToken)) throw new Error('Token do APNs inválido.');
  const path = safeAppPath(msg.path);
  const body = JSON.stringify({
    aps: { alert: { title: msg.title, body: msg.body }, sound: 'default', 'thread-id': msg.kind },
    ...(path ? { path } : {}),
  });
  return {
    origin: c.production ? APNS_HOST.production : APNS_HOST.sandbox,
    path: `/3/device/${deviceToken}`,
    body,
    headers: {
      'apns-topic': c.bundleId, 'apns-push-type': 'alert', 'apns-priority': '10',
      'apns-expiration': String(nowSec + 3600), 'apns-collapse-id': msg.kind.slice(0, 64),
      'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)),
    } as Record<string, string>,
  };
}

// 200 ok; 410 e alguns 400 = aparelho/token inválido; 403 = token do provedor vencido; 429 e 5xx = tentar depois.
export function classifyApns(status: number, reason?: string): SendOutcome {
  if (status === 200) return 'ok';
  if (status === 410 || (status === 400 && (reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic' || reason === 'Unregistered'))) return 'invalid';
  if (status === 403 && (reason === 'ExpiredProviderToken' || reason === 'InvalidProviderToken')) return 'auth';
  return 'retry';
}

// ------------------------------------------------------------------------------------------ FCM

export interface FcmServiceAccount { projectId: string; clientEmail: string; privateKey: string; tokenUri: string }

export function parseFcmServiceAccount(raw: string): FcmServiceAccount {
  let j: Record<string, unknown>;
  try { j = JSON.parse(raw) as Record<string, unknown>; } catch { throw new Error('Conta de serviço do Firebase: JSON inválido.'); }
  const projectId = String(j.project_id ?? ''), clientEmail = String(j.client_email ?? ''), privateKey = String(j.private_key ?? '');
  const tokenUri = String(j.token_uri ?? GOOGLE_TOKEN_URI);
  if (j.type !== 'service_account' || !projectId || !clientEmail || !privateKey) throw new Error('Arquivo não é uma conta de serviço do Firebase (faltam project_id, client_email ou private_key).');
  if (!/^[a-z][a-z0-9-]{4,60}$/.test(projectId)) throw new Error('project_id do Firebase inválido.');
  if (tokenUri !== GOOGLE_TOKEN_URI) throw new Error('token_uri inesperado na conta de serviço.');
  try { createPrivateKey(privateKey); } catch { throw new Error('private_key da conta de serviço inválida.'); }
  return { projectId, clientEmail, privateKey, tokenUri };
}

// Pedido de token OAuth (jwt-bearer) para o escopo do FCM.
export function fcmAssertion(sa: FcmServiceAccount, nowSec: number): string {
  const data = `${json({ alg: 'RS256', typ: 'JWT' })}.${json({ iss: sa.clientEmail, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: sa.tokenUri, iat: nowSec, exp: nowSec + 3600 })}`;
  return `${data}.${b64url(cryptoSign('RSA-SHA256', Buffer.from(data), createPrivateKey(sa.privateKey)))}`;
}

export function fcmTokenRequestBody(sa: FcmServiceAccount, nowSec: number): string {
  return new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: fcmAssertion(sa, nowSec) }).toString();
}

export function fcmSendRequest(sa: FcmServiceAccount, deviceToken: string, msg: NativeMessage) {
  if (!isFcmToken(deviceToken)) throw new Error('Token do FCM inválido.');
  const path = safeAppPath(msg.path);
  return {
    url: `${FCM_SEND_HOST}/v1/projects/${sa.projectId}/messages:send`,
    body: {
      message: {
        token: deviceToken,
        notification: { title: msg.title, body: msg.body },
        data: { kind: msg.kind, ...(path ? { path } : {}) },
        android: { priority: 'HIGH', ttl: '3600s', notification: { channel_id: 'avisos', tag: msg.kind } },
      },
    },
  };
}

export function classifyFcm(status: number, errorStatus?: string): SendOutcome {
  if (status === 200) return 'ok';
  if (status === 404 || errorStatus === 'UNREGISTERED' || errorStatus === 'SENDER_ID_MISMATCH' || errorStatus === 'INVALID_ARGUMENT') return 'invalid';
  if (status === 401) return 'auth';
  return 'retry';
}
