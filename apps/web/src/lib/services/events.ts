import { db, schema } from '../db.ts';

type Tx = Pick<ReturnType<typeof db>, 'insert'>;
export type EventType = 'post.published' | 'event.created' | 'message.sent' | 'attendance.absent' | 'health.notice' | 'consent.created' | 'incident.released';

// Fila de eventos (outbox): gravada na mesma transação da mudança, processada depois pelo worker.
// O payload leva só ids; o worker busca o resto com dados atuais.
export async function emit(t: Tx, schoolId: string, type: EventType, payload: Record<string, unknown>, delaySeconds = 0): Promise<void> {
  await t.insert(schema.domainEvents).values({
    schoolId, type, payload, nextAttemptAt: new Date(Date.now() + delaySeconds * 1000),
  });
}
