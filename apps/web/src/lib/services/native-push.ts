import { readFileSync } from 'node:fs';
import { and, eq, sql } from 'drizzle-orm';
import { isAppId, isValidDeviceToken, parseFcmServiceAccount, safeAppPath, validateApnsConfig } from '@escola/core';
import type { NativePlatform } from '@escola/core';
import { db, schema } from '../db.ts';
import { env } from '../env.ts';
import { createNativeSender } from '../native-push-transport.ts';
import type { NativeConfig, NativeSender } from '../native-push-transport.ts';
import { ForbiddenError, ValidationError } from './context.ts';
import type { Actor } from './context.ts';

// Push nativo dos aplicativos das lojas. FCM (Android) e APNs (iPhone) são configurados por escola, com as
// credenciais da conta Firebase e da conta Apple Developer dela (nada passa por servidores do desenvolvedor).

export interface NativeStatus { android: string; ios: string }
let loaded: { cfg: NativeConfig; status: NativeStatus } | undefined;

// Arquivo (recomendado: volume somente leitura) ou valor direto no ambiente. Chave PEM em uma linha usa \n literal.
const readSecret = (inline: string | undefined, file: string | undefined, pem = false): string | null => {
  if (file) return readFileSync(file, 'utf8');
  return inline ? (pem ? inline.replace(/\\n/g, '\n') : inline) : null;
};

function load() {
  if (loaded) return loaded;
  const cfg: NativeConfig = { fcm: null, apns: null };
  const status: NativeStatus = { android: 'desligado', ios: 'desligado' };
  const e = process.env;
  try {
    const raw = readSecret(e.FCM_SERVICE_ACCOUNT_JSON, e.FCM_SERVICE_ACCOUNT_FILE?.trim());
    if (raw) { cfg.fcm = parseFcmServiceAccount(raw); status.android = 'ativo'; }
  } catch (err) { status.android = `erro: ${err instanceof Error ? err.message : err}`; console.error('Push Android desligado:', status.android); }
  try {
    const key = readSecret(e.APNS_KEY, e.APNS_KEY_FILE?.trim(), true);
    if (key) {
      const c = { keyId: e.APNS_KEY_ID?.trim() ?? '', teamId: e.APNS_TEAM_ID?.trim() ?? '', bundleId: e.APNS_BUNDLE_ID?.trim() ?? '', privateKey: key, production: e.APNS_SANDBOX !== '1' };
      validateApnsConfig(c);
      cfg.apns = c; status.ios = c.production ? 'ativo' : 'ativo (sandbox)';
    }
  } catch (err) { status.ios = `erro: ${err instanceof Error ? err.message : err}`; console.error('Push iPhone desligado:', status.ios); }
  loaded = { cfg, status };
  return loaded;
}

export const nativeStatus = (): NativeStatus => load().status;
export const nativeEnabled = (): boolean => { const c = load().cfg; return !!(c.fcm || c.apns); };
export const nativeConfigured = (platform: NativePlatform): boolean => !!load().cfg[platform === 'ios' ? 'apns' : 'fcm'];

let sender: NativeSender | null = null;
const getSender = () => (sender ??= createNativeSender(load().cfg));
// Só para testes (remetente falso).
export function setNativeSender(s: NativeSender | null) { sender = s; }
export function resetNativeConfig() { loaded = undefined; sender = null; }

// ---------------------------------------------------------------- tokens dos aparelhos

const MAX_PER_USER = 10;
const requireSession = (a: Actor) => { if (a.subject.roles.length === 0) throw new ForbiddenError(); };

export async function registerToken(actor: Actor, input: { platform: string; token: string; appId: string }) {
  requireSession(actor);
  const platform = String(input.platform ?? '');
  const token = String(input.token ?? '').trim();
  const appId = String(input.appId ?? '').trim();
  if (platform !== 'ios' && platform !== 'android') throw new ValidationError('Plataforma inválida.');
  if (!isValidDeviceToken(platform, token)) throw new ValidationError('Token de notificação inválido.');
  if (!isAppId(appId)) throw new ValidationError('Identificador do aplicativo inválido.');
  await db().transaction(async (t) => {
    // O mesmo aparelho pode trocar de pessoa: o token passa a ser de quem o registrou por último.
    await t.insert(schema.nativePushTokens).values({ schoolId: actor.subject.schoolId, userId: actor.id, platform, token, appId })
      .onConflictDoUpdate({ target: schema.nativePushTokens.token, set: { userId: actor.id, platform, appId, failureCount: 0 } });
    const [c] = await t.select({ n: sql<number>`count(*)::int` }).from(schema.nativePushTokens).where(eq(schema.nativePushTokens.userId, actor.id));
    if ((c?.n ?? 0) > MAX_PER_USER) {
      await t.execute(sql`delete from native_push_tokens where id in (select id from native_push_tokens where user_id = ${actor.id}::uuid order by created_at asc limit ${c!.n - MAX_PER_USER})`);
    }
  });
}

export async function removeToken(actor: Actor, token: string) {
  await db().delete(schema.nativePushTokens).where(and(eq(schema.nativePushTokens.token, String(token ?? '')), eq(schema.nativePushTokens.userId, actor.id)));
}

export async function countTokens(actor: Actor): Promise<number> {
  const [c] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.nativePushTokens).where(eq(schema.nativePushTokens.userId, actor.id));
  return c?.n ?? 0;
}

// ------------------------------------------------------------------------ envio

export interface NativeNotice { kind: string; title: string; body: string; url: string }

// O servidor guarda o endereço com o caminho base (/messenger/mural); o aplicativo navega sem ele.
export function appPathFromUrl(url: string, basePath = env().basePath): string {
  const p = basePath && url.startsWith(basePath) ? url.slice(basePath.length) : url;
  return safeAppPath(p || '/') ?? '/';
}

export async function sendNative(userId: string, msg: NativeNotice): Promise<{ sent: number; removed: number; failed: number }> {
  const result = { sent: 0, removed: 0, failed: 0 };
  if (!nativeEnabled()) return result;
  const rows = await db().select().from(schema.nativePushTokens).where(eq(schema.nativePushTokens.userId, userId));
  const notice = { kind: msg.kind, title: msg.title, body: msg.body, path: appPathFromUrl(msg.url) };
  for (const r of rows) {
    if (!nativeConfigured(r.platform)) continue; // plataforma sem credenciais: não é falha do aparelho
    const outcome = await getSender()(r.platform, r.token, notice);
    if (outcome === 'ok') {
      result.sent++;
      await db().update(schema.nativePushTokens).set({ failureCount: 0, lastSuccessAt: new Date() }).where(eq(schema.nativePushTokens.id, r.id));
    } else if (outcome === 'invalid') {
      result.removed++;
      await db().delete(schema.nativePushTokens).where(eq(schema.nativePushTokens.id, r.id));
    } else {
      result.failed++;
      const [u] = await db().update(schema.nativePushTokens).set({ failureCount: sql`${schema.nativePushTokens.failureCount} + 1` })
        .where(eq(schema.nativePushTokens.id, r.id)).returning({ n: schema.nativePushTokens.failureCount });
      if ((u?.n ?? 0) >= 5) await db().delete(schema.nativePushTokens).where(eq(schema.nativePushTokens.id, r.id));
    }
  }
  return result;
}

// Situação para a administração (Configurações › Aplicativo): configuração e aparelhos registrados por plataforma.
export async function nativeOverview(actor: Actor) {
  if (!actor.subject.roles.some((r) => r === 'school_admin' || r === 'technical_admin')) throw new ForbiddenError();
  const rows = await db().select({ p: schema.nativePushTokens.platform, n: sql<number>`count(*)::int` }).from(schema.nativePushTokens).groupBy(schema.nativePushTokens.platform);
  const n = (p: NativePlatform) => rows.find((r) => r.p === p)?.n ?? 0;
  const { status, cfg } = load();
  return { android: { status: status.android, devices: n('android'), project: cfg.fcm?.projectId ?? null }, ios: { status: status.ios, devices: n('ios'), bundleId: cfg.apns?.bundleId ?? null } };
}
