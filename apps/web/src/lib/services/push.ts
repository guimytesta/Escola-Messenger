import { and, eq, sql } from 'drizzle-orm';
import { encryptPayload, validateVapid, vapidAuthorization } from '@escola/core';
import type { VapidKeys } from '@escola/core';
import { db, schema } from '../db.ts';
import { env } from '../env.ts';
import { httpsTransport } from '../push-transport.ts';
import type { PushTransport } from '../push-transport.ts';
import { ForbiddenError, ValidationError } from './context.ts';
import { nativeEnabled, sendNative } from './native-push.ts';
import type { Actor } from './context.ts';

// --------------------------------------------------------------- configuração

let vapidChecked: { keys: VapidKeys | null } | undefined;

// Chaves VAPID da instalação (geradas pelo install.sh). Sem elas o push fica desligado, sem derrubar o app.
export function vapid(): VapidKeys | null {
  if (vapidChecked) return vapidChecked.keys;
  const v = env().vapid;
  let keys: VapidKeys | null = null;
  if (v) {
    try { validateVapid(v); keys = v; } catch (e) { console.error('Push desligado:', e instanceof Error ? e.message : e); }
  }
  vapidChecked = { keys };
  return keys;
}
export const pushEnabled = () => vapid() !== null || nativeEnabled();
export const webPushEnabled = () => vapid() !== null;
export const vapidPublicKey = () => vapid()?.publicKey ?? null;

// O servidor faz POST no endereço que o navegador informa. Aceitar qualquer endereço permitiria usar o
// servidor para atingir a rede interna (SSRF): só os serviços de push conhecidos são aceitos.
const DEFAULT_HOSTS = ['fcm.googleapis.com', '*.push.services.mozilla.com', '*.push.apple.com', '*.notify.windows.com'];
function allowedHosts(): string[] {
  const extra = (process.env.PUSH_ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
  return [...DEFAULT_HOSTS, ...extra];
}
export function validateEndpoint(raw: string): string {
  let u: URL;
  try { u = new URL(raw); } catch { throw new ValidationError('Endereço de notificação inválido.'); }
  const host = u.hostname.toLowerCase();
  const ok = u.protocol === 'https:' && !u.username && !u.password && raw.length <= 2048 && allowedHosts().some((h) =>
    h.startsWith('*.') ? host.endsWith(h.slice(1)) && host.length > h.length - 1 : host === h);
  if (!ok) throw new ValidationError('Este navegador usa um serviço de notificação não aceito.');
  return u.toString();
}

// -------------------------------------------------------------- assinaturas

const MAX_PER_USER = 10;
const requireSession = (a: Actor) => { if (a.subject.roles.length === 0) throw new ForbiddenError(); };

export async function saveSubscription(actor: Actor, input: { endpoint: string; keys: { p256dh: string; auth: string }; userAgent?: string }) {
  requireSession(actor);
  const endpoint = validateEndpoint(String(input.endpoint ?? ''));
  const p256dh = String(input.keys?.p256dh ?? '');
  const auth = String(input.keys?.auth ?? '');
  if (!/^[\w-]{80,128}$/.test(p256dh) || !/^[\w-]{16,64}$/.test(auth)) throw new ValidationError('Chaves de notificação inválidas.');
  const ua = String(input.userAgent ?? '').slice(0, 300) || null;
  await db().transaction(async (t) => {
    // O mesmo aparelho pode trocar de pessoa: a inscrição passa a ser de quem a ativou por último.
    await t.insert(schema.pushSubscriptions).values({ schoolId: actor.subject.schoolId, userId: actor.id, endpoint, p256dh, auth, userAgent: ua })
      .onConflictDoUpdate({ target: schema.pushSubscriptions.endpoint, set: { userId: actor.id, p256dh, auth, userAgent: ua, failureCount: 0 } });
    const [c] = await t.select({ n: sql<number>`count(*)::int` }).from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, actor.id));
    if ((c?.n ?? 0) > MAX_PER_USER) {
      await t.execute(sql`delete from push_subscriptions where id in (select id from push_subscriptions where user_id = ${actor.id}::uuid order by created_at asc limit ${(c!.n) - MAX_PER_USER})`);
    }
  });
}

export async function removeSubscription(actor: Actor, endpoint: string) {
  await db().delete(schema.pushSubscriptions).where(and(eq(schema.pushSubscriptions.endpoint, String(endpoint ?? '')), eq(schema.pushSubscriptions.userId, actor.id)));
}

export async function countSubscriptions(actor: Actor): Promise<number> {
  const [c] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, actor.id));
  return c?.n ?? 0;
}

// -------------------------------------------------------------- preferências

export type PrefKind = 'post' | 'event' | 'message' | 'attendance' | 'health' | 'consent' | 'incident';
export const PREF_KINDS: PrefKind[] = ['post', 'event', 'message', 'attendance', 'health', 'consent', 'incident'];

export async function getPreferences(actor: Actor): Promise<Record<PrefKind, boolean>> {
  const rows = await db().select().from(schema.notificationPreferences).where(eq(schema.notificationPreferences.userId, actor.id));
  const out: Record<PrefKind, boolean> = { post: true, event: true, message: true, attendance: true, health: true, consent: true, incident: true };
  for (const r of rows) out[r.kind] = r.push;
  return out;
}

export async function setPreference(actor: Actor, kind: string, push: boolean) {
  requireSession(actor);
  if (!PREF_KINDS.includes(kind as PrefKind)) throw new ValidationError('Tipo de aviso inválido.');
  await db().insert(schema.notificationPreferences).values({ schoolId: actor.subject.schoolId, userId: actor.id, kind: kind as PrefKind, push })
    .onConflictDoUpdate({ target: [schema.notificationPreferences.userId, schema.notificationPreferences.kind], set: { push } });
}

// ------------------------------------------------------------------- envio

let transport: PushTransport = httpsTransport();
// Só para testes (transporte falso ou com certificado de teste).
export function setPushTransport(t: PushTransport | null) { transport = t ?? httpsTransport(); }

export interface PushMessage { kind: PrefKind; title: string; body: string; url: string }

// Envia a um usuário, em todos os aparelhos dele. Falha de um aparelho não afeta os outros.
export async function sendPush(userId: string, msg: PushMessage): Promise<{ sent: number; removed: number; failed: number }> {
  const keys = vapid();
  const result = { sent: 0, removed: 0, failed: 0 };
  // Aplicativos das lojas (APNs/FCM) primeiro: independem das chaves do Web Push.
  const nat = await sendNative(userId, msg);
  result.sent += nat.sent; result.removed += nat.removed; result.failed += nat.failed;
  if (!keys) return result;
  const subs = await db().select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId));
  const payload = Buffer.from(JSON.stringify({ title: msg.title, body: msg.body, url: msg.url, tag: msg.kind }));
  for (const s of subs) {
    try {
      const r = await transport({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, {
        body: encryptPayload(payload, { p256dh: s.p256dh, auth: s.auth }), authorization: vapidAuthorization(keys, s.endpoint),
        ttl: 3600, urgency: 'normal', topic: msg.kind,
      });
      if (r.status >= 200 && r.status < 300) {
        result.sent++;
        await db().update(schema.pushSubscriptions).set({ failureCount: 0, lastSuccessAt: new Date() }).where(eq(schema.pushSubscriptions.id, s.id));
      } else if (r.status === 404 || r.status === 410) { // aparelho desinstalou ou revogou
        result.removed++;
        await db().delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, s.id));
      } else throw new Error(`HTTP ${r.status}`);
    } catch {
      result.failed++;
      const [u] = await db().update(schema.pushSubscriptions).set({ failureCount: sql`${schema.pushSubscriptions.failureCount} + 1` })
        .where(eq(schema.pushSubscriptions.id, s.id)).returning({ n: schema.pushSubscriptions.failureCount });
      if ((u?.n ?? 0) >= 5) await db().delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, s.id)); // inalcançável há muito tempo
    }
  }
  return result;
}
