import { db, schema } from './db.ts';
import { env } from './env.ts';

export interface AuditEntry {
  actorUserId: string | null;
  action: string; // ex.: 'auth.login', 'student.created'
  entityType: string;
  entityId?: string;
  studentId?: string;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
}

// Aceita o banco ou uma transação, para gravar a auditoria junto da alteração.
export type Executor = Pick<ReturnType<typeof db>, 'insert'>;

const IP = /^[0-9a-fA-F:.]{2,45}$/;

// Primeiro IP de X-Forwarded-For (definido pelo proxy reverso), se for um endereço válido.
export function clientIp(headers: Headers): string | null {
  const first = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return first && IP.test(first) ? first : null;
}

export async function audit(entry: AuditEntry | AuditEntry[], tx: Executor = db()): Promise<void> {
  const entries = Array.isArray(entry) ? entry : [entry];
  if (entries.length === 0) return;
  await tx.insert(schema.auditLog).values(entries.map((e) => ({
    schoolId: env().schoolId,
    actorUserId: e.actorUserId,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId,
    studentId: e.studentId,
    before: e.before ?? null,
    after: e.after ?? null,
    ip: e.ip && IP.test(e.ip) ? e.ip : null,
  })));
}
