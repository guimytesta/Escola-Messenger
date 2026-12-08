import https from 'node:https';
import type { Agent } from 'node:https';

export interface PushTarget { endpoint: string; p256dh: string; auth: string }
export interface PushRequest { body: Buffer; authorization: string; ttl: number; urgency: 'very-low' | 'low' | 'normal' | 'high'; topic?: string }
export type PushTransport = (target: PushTarget, req: PushRequest) => Promise<{ status: number; retryAfter?: number }>;

// Envio HTTP ao serviço de push do navegador (FCM, Mozilla, Apple, Windows). O endereço já foi
// validado contra a lista de serviços permitidos antes de chegar aqui.
export function httpsTransport(agent?: Agent): PushTransport {
  return (target, req) => new Promise((resolve, reject) => {
    const url = new URL(target.endpoint);
    const r = https.request({
      method: 'POST', hostname: url.hostname, port: url.port || 443, path: `${url.pathname}${url.search}`, agent, timeout: 10_000,
      headers: {
        authorization: req.authorization, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream',
        'content-length': req.body.length, ttl: String(req.ttl), urgency: req.urgency, ...(req.topic ? { topic: req.topic } : {}),
      },
    }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode ?? 0, retryAfter: Number(res.headers['retry-after']) || undefined }));
    });
    r.on('timeout', () => r.destroy(new Error('Tempo esgotado no serviço de push.')));
    r.on('error', reject);
    r.end(req.body);
  });
}
