import http2 from 'node:http2';
import {
  apnsProviderToken, apnsRequest, classifyApns, classifyFcm, fcmSendRequest, fcmTokenRequestBody, GOOGLE_TOKEN_URI,
} from '@escola/core';
import type { ApnsConfig, FcmServiceAccount, NativeMessage, NativePlatform, SendOutcome } from '@escola/core';

// Envio aos serviços da Apple (APNs, HTTP/2) e do Google (FCM HTTP v1). Os endereços são fixos (ver @escola/core):
// nada que o aparelho informe decide para onde o servidor conecta.
export type NativeSender = (platform: NativePlatform, token: string, msg: NativeMessage) => Promise<SendOutcome>;
export interface NativeConfig { fcm: FcmServiceAccount | null; apns: ApnsConfig | null }

interface Deps { fetch?: typeof fetch; connect?: typeof http2.connect; now?: () => number; timeoutMs?: number }

export function createNativeSender(cfg: NativeConfig, deps: Deps = {}): NativeSender {
  const doFetch = deps.fetch ?? fetch;
  const connect = deps.connect ?? http2.connect;
  const now = deps.now ?? (() => Date.now());
  const timeoutMs = deps.timeoutMs ?? 10_000;

  // ---- FCM: token OAuth em cache até 5 min antes de vencer.
  let fcmToken: { value: string; until: number } | null = null;
  async function fcmAccessToken(sa: FcmServiceAccount, force = false): Promise<string | null> {
    if (!force && fcmToken && fcmToken.until > now()) return fcmToken.value;
    const res = await doFetch(GOOGLE_TOKEN_URI, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: fcmTokenRequestBody(sa, Math.floor(now() / 1000)), signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) { await res.text().catch(() => ''); return null; }
    const j = await res.json() as { access_token?: string; expires_in?: number };
    if (!j.access_token) return null;
    fcmToken = { value: j.access_token, until: now() + Math.max(60, (j.expires_in ?? 3600) - 300) * 1000 };
    return j.access_token;
  }
  async function sendFcm(sa: FcmServiceAccount, token: string, msg: NativeMessage, retried = false): Promise<SendOutcome> {
    const access = await fcmAccessToken(sa, retried);
    if (!access) return 'retry';
    const req = fcmSendRequest(sa, token, msg);
    const res = await doFetch(req.url, {
      method: 'POST', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
      body: JSON.stringify(req.body), signal: AbortSignal.timeout(timeoutMs),
    });
    const j = await res.json().catch(() => null) as { error?: { status?: string } } | null;
    const out = classifyFcm(res.status, j?.error?.status);
    if (out === 'auth') { fcmToken = null; return retried ? 'retry' : sendFcm(sa, token, msg, true); }
    return out;
  }

  // ---- APNs: uma sessão HTTP/2 por servidor, reaproveitada; token do provedor renovado a cada 40 min.
  const sessions = new Map<string, http2.ClientHttp2Session>();
  let provider: { value: string; at: number } | null = null;
  function session(origin: string): http2.ClientHttp2Session {
    const cur = sessions.get(origin);
    if (cur && !cur.closed && !cur.destroyed) return cur;
    const s = connect(origin);
    s.on('error', () => { sessions.delete(origin); });
    s.on('close', () => { sessions.delete(origin); });
    s.unref();
    sessions.set(origin, s);
    return s;
  }
  function providerToken(c: ApnsConfig, force: boolean): string {
    if (force || !provider || now() - provider.at > 40 * 60_000) provider = { value: apnsProviderToken(c, Math.floor(now() / 1000)), at: now() };
    return provider.value;
  }
  function apnsPost(c: ApnsConfig, token: string, msg: NativeMessage, forceProvider: boolean): Promise<{ status: number; reason?: string }> {
    const req = apnsRequest(c, token, msg, Math.floor(now() / 1000));
    return new Promise((resolve, reject) => {
      const stream = session(req.origin).request({
        ':method': 'POST', ':path': req.path, authorization: `bearer ${providerToken(c, forceProvider)}`, ...req.headers,
      });
      let status = 0; const chunks: Buffer[] = [];
      const timer = setTimeout(() => stream.close(http2.constants.NGHTTP2_CANCEL), timeoutMs);
      stream.on('response', (h) => { status = Number(h[':status'] ?? 0); });
      stream.on('data', (d: Buffer) => chunks.push(d));
      stream.on('end', () => {
        clearTimeout(timer);
        let reason: string | undefined;
        try { reason = (JSON.parse(Buffer.concat(chunks).toString() || '{}') as { reason?: string }).reason; } catch { /* corpo vazio */ }
        resolve({ status, reason });
      });
      stream.on('error', (e) => { clearTimeout(timer); reject(e); });
      stream.on('close', () => { clearTimeout(timer); if (!status) reject(new Error('APNs: conexão encerrada sem resposta.')); });
      stream.end(req.body);
    });
  }
  async function sendApns(c: ApnsConfig, token: string, msg: NativeMessage): Promise<SendOutcome> {
    let r = await apnsPost(c, token, msg, false);
    let out = classifyApns(r.status, r.reason);
    if (out === 'auth') { r = await apnsPost(c, token, msg, true); out = classifyApns(r.status, r.reason); if (out === 'auth') return 'retry'; }
    return out;
  }

  return async (platform, token, msg) => {
    try {
      if (platform === 'android') return cfg.fcm ? await sendFcm(cfg.fcm, token, msg) : 'retry';
      return cfg.apns ? await sendApns(cfg.apns, token, msg) : 'retry';
    } catch {
      return 'retry';
    }
  };
}
