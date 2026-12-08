import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { ForbiddenError, NotFoundError, ValidationError, allowed, clean, ensure, requireUuid, translateDbError } from './context.ts';
import type { Actor } from './context.ts';
import { loadStudentRef } from './student-ref.ts';

export const ALERT_KINDS = { allergy: 'Alergia', food_restriction: 'Restrição alimentar', condition: 'Condição de saúde' } as const;
export type AlertKind = keyof typeof ALERT_KINDS;
export type Severity = 'attention' | 'severe';

type Target = { studentId: string; classId?: string };
const isKind = (v: unknown): v is AlertKind => typeof v === 'string' && v in ALERT_KINDS;

// Equipe (enfermaria, cozinha, professor da turma) lê pelo resumo; responsável, pela enfermaria (exige view_health).
const canRead = (a: Actor, t: Target) => allowed(a, 'read', 'infirmary_summary', t) || allowed(a, 'read', 'infirmary', t);
// Enfermaria valida e cadastra direto; responsável (view_health) só informa.
const canValidate = (a: Actor, t: Target) => allowed(a, 'write', 'infirmary_summary', t);
const canSubmit = (a: Actor, t: Target) => canValidate(a, t) || allowed(a, 'write', 'infirmary', t);

export interface AlertView { id: string; kind: AlertKind; severity: Severity; description: string; validated: boolean; createdAt: Date; canArchive: boolean; canValidate: boolean }

export async function listForStudent(actor: Actor, studentId: string) {
  const s = await loadStudentRef(studentId);
  const t = { studentId: s.id, classId: s.classId };
  if (!canRead(actor, t)) throw new ForbiddenError('Você não pode ver os alertas de saúde deste aluno.');
  const rows = await db().select().from(schema.healthAlerts)
    .where(and(eq(schema.healthAlerts.studentId, s.id), eq(schema.healthAlerts.active, true)))
    .orderBy(desc(schema.healthAlerts.severity), asc(schema.healthAlerts.createdAt));
  const staff = canValidate(actor, t);
  const alerts: AlertView[] = rows.map((r) => ({
    id: r.id, kind: r.kind, severity: r.severity, description: r.description, validated: !!r.validatedAt, createdAt: r.createdAt,
    canArchive: staff || (r.createdBy === actor.id && !r.validatedAt), canValidate: staff && !r.validatedAt,
  }));
  return { student: { id: s.id, name: s.name }, alerts, canSubmit: canSubmit(actor, t) };
}

export async function addAlert(actor: Actor, studentId: string, raw: { kind?: string; severity?: string; description?: string }): Promise<string> {
  const s = await loadStudentRef(studentId);
  const t = { studentId: s.id, classId: s.classId };
  if (!canSubmit(actor, t)) throw new ForbiddenError('Você não pode registrar alertas de saúde para este aluno.');
  const description = clean(raw.description);
  if (!isKind(raw.kind)) throw new ValidationError('Escolha o tipo de alerta.');
  if (raw.severity !== 'attention' && raw.severity !== 'severe') throw new ValidationError('Escolha a gravidade.');
  if (!description || description.length > 300) throw new ValidationError('Descreva o alerta (até 300 caracteres).');
  const direct = canValidate(actor, t);
  try {
    return await db().transaction(async (tx) => {
      const [r] = await tx.insert(schema.healthAlerts).values({
        schoolId: actor.subject.schoolId, studentId: s.id, kind: raw.kind as AlertKind, severity: raw.severity as Severity, description, createdBy: actor.id,
        validatedBy: direct ? actor.id : null, validatedAt: direct ? new Date() : null,
      }).returning({ id: schema.healthAlerts.id });
      await audit({ actorUserId: actor.id, action: 'health.alert_created', entityType: 'health_alert', entityId: r!.id, studentId: s.id, after: { kind: raw.kind, severity: raw.severity, validated: direct }, ip: actor.ip }, tx);
      return r!.id;
    });
  } catch (e) { return translateDbError(e); }
}

async function load(actor: Actor, id: string) {
  requireUuid(id, 'Alerta');
  const [a] = await db().select().from(schema.healthAlerts).where(and(eq(schema.healthAlerts.id, id), eq(schema.healthAlerts.active, true)));
  if (!a) throw new NotFoundError('Alerta não encontrado.');
  const s = await loadStudentRef(a.studentId);
  return { a, t: { studentId: s.id, classId: s.classId } };
}

export async function validateAlert(actor: Actor, id: string) {
  const { a, t } = await load(actor, id);
  if (!canValidate(actor, t)) throw new ForbiddenError('Só a enfermaria valida alertas.');
  if (a.validatedAt) return;
  await db().transaction(async (tx) => {
    await tx.update(schema.healthAlerts).set({ validatedBy: actor.id, validatedAt: new Date() }).where(eq(schema.healthAlerts.id, id));
    await audit({ actorUserId: actor.id, action: 'health.alert_validated', entityType: 'health_alert', entityId: id, studentId: a.studentId, ip: actor.ip }, tx);
  });
}

// Arquivar: enfermaria sempre; o responsável só o que ele mesmo informou e ainda não foi validado.
export async function archiveAlert(actor: Actor, id: string) {
  const { a, t } = await load(actor, id);
  const ok = canValidate(actor, t) || (a.createdBy === actor.id && !a.validatedAt && canSubmit(actor, t));
  if (!ok) throw new ForbiddenError('Você não pode arquivar este alerta.');
  await db().transaction(async (tx) => {
    await tx.update(schema.healthAlerts).set({ active: false }).where(eq(schema.healthAlerts.id, id));
    await audit({ actorUserId: actor.id, action: 'health.alert_archived', entityType: 'health_alert', entityId: id, studentId: a.studentId, before: { kind: a.kind, severity: a.severity }, ip: actor.ip }, tx);
  });
}

// Alertas de uma turma para a cozinha e a equipe (só estes dados do aluno: nome, turma e alerta).
export async function alertsForStudents(actor: Actor, studentIds: string[]) {
  if (studentIds.length === 0) return new Map<string, { kind: AlertKind; severity: Severity; description: string; validated: boolean }[]>();
  const rows = await db().select().from(schema.healthAlerts).where(and(inArray(schema.healthAlerts.studentId, studentIds), eq(schema.healthAlerts.active, true)));
  const out = new Map<string, { kind: AlertKind; severity: Severity; description: string; validated: boolean }[]>();
  for (const r of rows) {
    const s = await loadStudentRef(r.studentId);
    if (!allowed(actor, 'read', 'infirmary_summary', { studentId: s.id, classId: s.classId })) continue;
    (out.get(r.studentId) ?? out.set(r.studentId, []).get(r.studentId)!).push({ kind: r.kind, severity: r.severity, description: r.description, validated: !!r.validatedAt });
  }
  return out;
}

// Visão da cozinha/enfermaria: todos os alunos com alerta ativo.
export async function overview(actor: Actor) {
  ensure(actor, 'read', 'infirmary_summary');
  const rows = await db().select({
    studentId: schema.healthAlerts.studentId, name: schema.students.fullName, kind: schema.healthAlerts.kind, severity: schema.healthAlerts.severity,
    description: schema.healthAlerts.description, validatedAt: schema.healthAlerts.validatedAt,
  }).from(schema.healthAlerts).innerJoin(schema.students, eq(schema.students.id, schema.healthAlerts.studentId))
    .where(and(eq(schema.healthAlerts.active, true), eq(schema.students.status, 'active')))
    .orderBy(asc(schema.students.fullName), desc(schema.healthAlerts.severity));
  return rows.map((r) => ({ ...r, validated: !!r.validatedAt }));
}
