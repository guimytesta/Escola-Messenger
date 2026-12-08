import { and, asc, desc, eq } from 'drizzle-orm';
import { checkDailyRecordAllowed, schoolToday, scopeFilter } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { emit } from './events.ts';
import { ForbiddenError, NotFoundError, ValidationError, allowed, clean, requireUuid, translateDbError } from './context.ts';
import type { Actor } from './context.ts';
import { loadStudentRef } from './student-ref.ts';
import { studentsInScope } from './scope.ts';
import { sql } from 'drizzle-orm';

type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];
async function tx<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
  try { return await db().transaction(fn); } catch (e) { return translateDbError(e); }
}

export const KINDS = { behavior: 'Comportamento', conflict: 'Conflito', accident: 'Acidente', health: 'Mal-estar / saúde', other: 'Outra' } as const;
export const SEVERITIES = { low: 'Leve', medium: 'Média', high: 'Alta' } as const;
type Kind = keyof typeof KINDS;
type Severity = keyof typeof SEVERITIES;

type Target = { studentId: string; classId?: string };
const canWrite = (a: Actor, t: Target) => allowed(a, 'write', 'incidents', t);
const canRelease = (a: Actor, t: Target) => canWrite(a, t) && scopeFilter(a.subject, 'write', 'incidents', { matrix: a.matrix }) === 'all';
const canReadOne = (a: Actor, t: Target, released: boolean) => allowed(a, 'read', 'incidents', { ...t, visibleToGuardian: released });

export async function create(actor: Actor, studentId: string, raw: { kind?: string; severity?: string; description?: string; actionsTaken?: string }): Promise<string> {
  const s = await loadStudentRef(studentId);
  const t = { studentId: s.id, classId: s.classId };
  if (!canWrite(actor, t)) throw new ForbiddenError('Você não pode registrar ocorrências para este aluno.');
  const description = clean(raw.description), actionsTaken = clean(raw.actionsTaken);
  const errors: string[] = [];
  if (!(raw.kind && raw.kind in KINDS)) errors.push('Escolha o tipo.');
  if (!(raw.severity && raw.severity in SEVERITIES)) errors.push('Escolha a gravidade.');
  if (!description || description.length > 2000) errors.push('Descreva a ocorrência (até 2000 caracteres).');
  if (actionsTaken.length > 1000) errors.push('Providências: até 1000 caracteres.');
  if (errors.length) throw new ValidationError(errors);
  const today = schoolToday();
  const [att] = await db().select({ status: schema.attendanceRecords.status }).from(schema.attendanceRecords)
    .where(and(eq(schema.attendanceRecords.studentId, s.id), eq(schema.attendanceRecords.recordDate, today)));
  const check = checkDailyRecordAllowed(att?.status);
  if (!check.ok) throw new ValidationError(check.reason === 'absent' ? 'O aluno está ausente hoje: não é possível registrar a ocorrência.' : 'Registre a presença do aluno hoje antes de registrar a ocorrência.');
  return tx(async (tr) => {
    const [r] = await tr.insert(schema.incidents).values({
      schoolId: actor.subject.schoolId, studentId: s.id, occurredOn: today, kind: raw.kind as Kind, severity: raw.severity as Severity, description, actionsTaken, createdBy: actor.id,
    }).returning({ id: schema.incidents.id });
    await audit({ actorUserId: actor.id, action: 'incident.created', entityType: 'incident', entityId: r!.id, studentId: s.id, after: { kind: raw.kind, severity: raw.severity }, ip: actor.ip }, tr);
    return r!.id;
  });
}

export interface IncidentView {
  id: string; occurredOn: string; kind: Kind; severity: Severity; description: string; actionsTaken: string; authorName: string;
  released: boolean; canRelease: boolean;
}

export async function listForStudent(actor: Actor, studentId: string) {
  const s = await loadStudentRef(studentId);
  const t = { studentId: s.id, classId: s.classId };
  if (!canReadOne(actor, t, true)) throw new ForbiddenError('Você não pode ver as ocorrências deste aluno.');
  const rows = await db().select({
    id: schema.incidents.id, occurredOn: schema.incidents.occurredOn, kind: schema.incidents.kind, severity: schema.incidents.severity,
    description: schema.incidents.description, actionsTaken: schema.incidents.actionsTaken, releasedAt: schema.incidents.releasedAt, authorName: schema.users.displayName,
  }).from(schema.incidents).innerJoin(schema.users, eq(schema.users.id, schema.incidents.createdBy))
    .where(eq(schema.incidents.studentId, s.id)).orderBy(desc(schema.incidents.occurredOn), desc(schema.incidents.createdAt)).limit(200);
  const items: IncidentView[] = rows.filter((r) => canReadOne(actor, t, !!r.releasedAt)).map((r) => ({
    id: r.id, occurredOn: r.occurredOn, kind: r.kind, severity: r.severity, description: r.description, actionsTaken: r.actionsTaken, authorName: r.authorName,
    released: !!r.releasedAt, canRelease: !r.releasedAt && canRelease(actor, t),
  }));
  return { student: { id: s.id, name: s.name }, items, canCreate: canWrite(actor, t) };
}

export async function release(actor: Actor, id: string) {
  requireUuid(id, 'Ocorrência');
  const [i] = await db().select().from(schema.incidents).where(eq(schema.incidents.id, id));
  if (!i) throw new NotFoundError('Ocorrência não encontrada.');
  const s = await loadStudentRef(i.studentId);
  if (!canRelease(actor, { studentId: s.id, classId: s.classId })) throw new ForbiddenError('Só a coordenação libera ocorrências para o responsável.');
  if (i.releasedAt) throw new ValidationError('Esta ocorrência já foi liberada.');
  await tx(async (tr) => {
    await tr.update(schema.incidents).set({ releasedBy: actor.id, releasedAt: new Date() }).where(eq(schema.incidents.id, id));
    await audit({ actorUserId: actor.id, action: 'incident.released', entityType: 'incident', entityId: id, studentId: s.id, ip: actor.ip }, tr);
    const g = await tr.execute(sql`
      select distinct g.user_id as id from student_guardians sg join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id
      where sg.student_id = ${s.id}::uuid and g.user_id is not null and u.status = 'active'`);
    const userIds = (g.rows as { id: string }[]).map((x) => x.id);
    if (userIds.length) {
      await tr.insert(schema.notifications).values(userIds.map((userId) => ({ schoolId: actor.subject.schoolId, userId, kind: 'incident' as const, entityId: s.id })));
      await emit(tr, actor.subject.schoolId, 'incident.released', { userIds });
    }
  });
}

// Ocorrências recentes, com as ainda não liberadas primeiro: de toda a escola (coordenação, direção, administração)
// ou só dos alunos das turmas do professor. A família não usa esta lista (vê só as liberadas, por aluno).
export async function overview(actor: Actor) {
  const scope = scopeFilter(actor.subject, 'read', 'incidents', { matrix: actor.matrix });
  if (scope === 'none' || (scope !== 'all' && scope.classIds.length === 0)) throw new ForbiddenError();
  return db().select({
    id: schema.incidents.id, studentId: schema.incidents.studentId, student: schema.students.fullName, occurredOn: schema.incidents.occurredOn,
    kind: schema.incidents.kind, severity: schema.incidents.severity, releasedAt: schema.incidents.releasedAt,
  }).from(schema.incidents).innerJoin(schema.students, eq(schema.students.id, schema.incidents.studentId))
    .where(scope === 'all' ? undefined : studentsInScope(scope, schema.incidents.studentId))
    .orderBy(asc(sql`${schema.incidents.releasedAt} is not null`), desc(schema.incidents.occurredOn), desc(schema.incidents.createdAt)).limit(100);
}
