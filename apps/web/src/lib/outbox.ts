import { eq, lt, and, isNotNull, sql } from 'drizzle-orm';
import { db, schema } from './db.ts';
import { env } from './env.ts';
import { conversationRecipients } from './services/chat.ts';
import { purgeOrphans } from './services/files.ts';
import { sendPush } from './services/push.ts';
import type { PrefKind } from './services/push.ts';

// Processa a fila de eventos (outbox). Cada evento é reservado por 5 minutos com SKIP LOCKED, então
// várias instâncias podem rodar juntas sem enviar em duplicidade; se o processo morrer, o evento volta.
const MAX_ATTEMPTS = 8;
const TEXT: Record<PrefKind, { body: string; path: string }> = {
  post: { body: 'Novo recado no mural', path: '/mural' },
  event: { body: 'Novo evento no calendário', path: '/calendario' },
  message: { body: 'Nova mensagem da escola', path: '/conversas' },
  attendance: { body: 'Aviso sobre a frequência do seu filho', path: '/notificacoes' }, // sem aluno na mensagem nem no endereço
  health: { body: 'Aviso de saúde do seu filho', path: '/notificacoes' },
  consent: { body: 'Aviso sobre uma autorização do seu filho', path: '/autorizacoes' },
  incident: { body: 'Aviso da escola sobre o seu filho', path: '/notificacoes' },
};

// No máximo um push por pessoa e conversa a cada 60 s (a pessoa já foi avisada; o resto fica no app).
const lastMessagePush = new Map<string, number>();

interface Claimed { id: number; type: string; payload: Record<string, string | number>; attempts: number }

async function schoolName(): Promise<string> {
  const [s] = await db().select({ name: schema.schools.name }).from(schema.schools).where(eq(schema.schools.id, env().schoolId));
  return s?.name ?? 'Escola';
}

async function withoutOptOut(userIds: string[], kind: PrefKind): Promise<string[]> {
  if (userIds.length === 0) return [];
  const off = await db().execute(sql`select user_id from notification_preferences where kind = ${kind} and push = false and user_id = any(${`{${userIds.join(',')}}`}::uuid[])`);
  const blocked = new Set((off.rows as { user_id: string }[]).map((r) => r.user_id));
  return userIds.filter((u) => !blocked.has(u));
}

async function deliver(kind: PrefKind, userIds: string[]): Promise<number> {
  const targets = await withoutOptOut(userIds, kind);
  if (targets.length === 0) return 0;
  const title = await schoolName();
  const url = `${env().basePath}${TEXT[kind].path}`;
  let sent = 0;
  for (const u of targets) sent += (await sendPush(u, { kind, title, body: TEXT[kind].body, url })).sent;
  return sent;
}

async function handle(e: Claimed): Promise<void> {
  if (e.type === 'post.published' || e.type === 'event.created') {
    const kind: PrefKind = e.type === 'post.published' ? 'post' : 'event';
    const id = String(e.payload[kind === 'post' ? 'postId' : 'eventId']);
    const r = await db().select({ u: schema.notifications.userId }).from(schema.notifications)
      .where(and(eq(schema.notifications.kind, kind), eq(schema.notifications.entityId, id)));
    await deliver(kind, r.map((x) => x.u));
    return;
  }
  if (e.type === 'attendance.absent') {
    await deliver('attendance', (e.payload.userIds as unknown as string[]) ?? []);
    return;
  }
  if (e.type === 'health.notice') {
    await deliver('health', (e.payload.userIds as unknown as string[]) ?? []);
    return;
  }
  if (e.type === 'consent.created') {
    await deliver('consent', (e.payload.userIds as unknown as string[]) ?? []);
    return;
  }
  if (e.type === 'incident.released') {
    await deliver('incident', (e.payload.userIds as unknown as string[]) ?? []);
    return;
  }
  if (e.type === 'message.sent') {
    const conv = String(e.payload.conversationId);
    const sender = String(e.payload.senderId);
    const seq = Number(e.payload.seq);
    const recipients = [...(await conversationRecipients(conv))].filter((u) => u !== sender);
    if (recipients.length === 0) return;
    // Quem já leu até aqui (estava com a conversa aberta) não precisa de push.
    const read = await db().execute(sql`select user_id from conversation_reads where conversation_id = ${conv}::uuid and last_read_seq >= ${seq}`);
    const seen = new Set((read.rows as { user_id: string }[]).map((r) => r.user_id));
    const now = Date.now();
    const targets = recipients.filter((u) => !seen.has(u) && now - (lastMessagePush.get(`${u}:${conv}`) ?? 0) > 60_000);
    for (const u of targets) lastMessagePush.set(`${u}:${conv}`, now);
    await deliver('message', targets);
  }
}

export async function processBatch(limit = 20): Promise<number> {
  const claimed = (await db().execute(sql`
    update domain_events set attempts = attempts + 1, next_attempt_at = now() + interval '5 minutes'
    where id in (select id from domain_events where processed_at is null and next_attempt_at <= now() order by id limit ${limit} for update skip locked)
    returning id, type, payload, attempts`)).rows as unknown as Claimed[];
  for (const e of claimed) {
    try {
      await handle(e);
      await db().update(schema.domainEvents).set({ processedAt: new Date(), lastError: null }).where(eq(schema.domainEvents.id, e.id));
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      if (e.attempts >= MAX_ATTEMPTS) {
        await db().update(schema.domainEvents).set({ processedAt: new Date(), lastError: `descartado: ${msg}` }).where(eq(schema.domainEvents.id, e.id));
      } else {
        const wait = Math.min(30 * 2 ** (e.attempts - 1), 3600); // 30 s, 1 min, 2 min... até 1 h
        await db().update(schema.domainEvents).set({ nextAttemptAt: new Date(Date.now() + wait * 1000), lastError: msg }).where(eq(schema.domainEvents.id, e.id));
      }
    }
  }
  return claimed.length;
}

// Tarefas periódicas: eventos antigos já processados e arquivos abandonados.
export async function housekeeping(): Promise<void> {
  await db().delete(schema.domainEvents).where(and(isNotNull(schema.domainEvents.processedAt), lt(schema.domainEvents.processedAt, new Date(Date.now() - 14 * 24 * 3600 * 1000))));
  await purgeOrphans();
}
