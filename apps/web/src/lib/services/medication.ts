import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { checkDailyRecordAllowed, isIsoDate, schoolToday, scopeFilter } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { emit } from './events.ts';
import { ForbiddenError, NotFoundError, ValidationError, allowed, clean, requireUuid, translateDbError } from './context.ts';
import type { Actor } from './context.ts';
import { attachmentsFor, countIds, linkToMedication } from './files.ts';
import { loadStudentRef } from './student-ref.ts';

type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];
async function tx<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
  try { return await db().transaction(fn); } catch (e) { return translateDbError(e); }
}

type Target = { studentId: string; classId?: string };
// Enfermaria = escrita com escopo total; responsável escreve só no vínculo (e com view_health).
const isStaff = (a: Actor) => scopeFilter(a.subject, 'write', 'infirmary', { matrix: a.matrix }) === 'all';
const canRead = (a: Actor, t: Target) => allowed(a, 'read', 'infirmary', t);
const canSubmit = (a: Actor, t: Target) => allowed(a, 'write', 'infirmary', t);
const canDecide = (a: Actor, t: Target) => isStaff(a) && canSubmit(a, t);

// Avisa só os responsáveis com a sinalização de saúde; texto genérico (ver outbox).
async function notifyGuardians(t: Tx, actor: Actor, studentId: string) {
  const r = await t.execute(sql`
    select distinct g.user_id as id from student_guardians sg join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id
    where sg.student_id = ${studentId}::uuid and g.user_id is not null and u.status = 'active' and sg.permissions @> array['view_health']::text[]
      and g.user_id <> ${actor.id}::uuid`);
  const userIds = (r.rows as { id: string }[]).map((x) => x.id);
  if (userIds.length === 0) return;
  await t.insert(schema.notifications).values(userIds.map((userId) => ({ schoolId: actor.subject.schoolId, userId, kind: 'health' as const, entityId: studentId })));
  await emit(t, actor.subject.schoolId, 'health.notice', { userIds });
}

export interface MedInput { name?: string; dose?: string; schedule?: string; startDate?: string; endDate?: string; attachmentIds?: string[] }

export async function submit(actor: Actor, studentId: string, raw: MedInput): Promise<string> {
  const s = await loadStudentRef(studentId);
  const t = { studentId: s.id, classId: s.classId };
  if (!canSubmit(actor, t)) throw new ForbiddenError('Você não pode enviar medicamento para este aluno.');
  const name = clean(raw.name), dose = clean(raw.dose), schedule = clean(raw.schedule);
  const errors: string[] = [];
  if (!name || name.length > 120) errors.push('Informe o medicamento (até 120 caracteres).');
  if (!dose || dose.length > 120) errors.push('Informe a dose (até 120 caracteres).');
  if (!schedule || schedule.length > 300) errors.push('Informe os horários e orientações (até 300 caracteres).');
  if (!isIsoDate(raw.startDate ?? '') || !isIsoDate(raw.endDate ?? '')) errors.push('Informe as datas de início e fim.');
  else if (raw.endDate! < raw.startDate!) errors.push('O fim não pode ser antes do início.');
  else if (raw.endDate! < schoolToday()) errors.push('O período já terminou.');
  if (countIds(raw.attachmentIds) < 1) errors.push('Anexe a foto da receita ou do laudo.');
  if (errors.length) throw new ValidationError(errors);
  return tx(async (tr) => {
    const [m] = await tr.insert(schema.medications).values({
      schoolId: actor.subject.schoolId, studentId: s.id, name, dose, schedule, startDate: raw.startDate!, endDate: raw.endDate!, submittedBy: actor.id,
    }).returning({ id: schema.medications.id });
    await linkToMedication(tr, actor, m!.id, raw.attachmentIds);
    await audit({ actorUserId: actor.id, action: 'medication.submitted', entityType: 'medication', entityId: m!.id, studentId: s.id, after: { name, start: raw.startDate, end: raw.endDate }, ip: actor.ip }, tr);
    return m!.id;
  });
}

async function load(id: string) {
  requireUuid(id, 'Medicamento');
  const [m] = await db().select().from(schema.medications).where(eq(schema.medications.id, id));
  if (!m) throw new NotFoundError('Medicamento não encontrado.');
  const s = await loadStudentRef(m.studentId);
  return { m, t: { studentId: s.id, classId: s.classId } as Target, studentName: s.name };
}

export type MedState = 'pending' | 'validated' | 'rejected' | 'cancelled' | 'expired' | 'upcoming';
export const stateOf = (m: { status: string; startDate: string; endDate: string }, today = schoolToday()): MedState =>
  m.status === 'validated' ? (m.endDate < today ? 'expired' : m.startDate > today ? 'upcoming' : 'validated') : (m.status as MedState);

export async function listForStudent(actor: Actor, studentId: string) {
  const s = await loadStudentRef(studentId);
  const t = { studentId: s.id, classId: s.classId };
  if (!canRead(actor, t)) throw new ForbiddenError('Você não pode ver os medicamentos deste aluno.');
  const today = schoolToday();
  const rows = await db().select().from(schema.medications).where(eq(schema.medications.studentId, s.id)).orderBy(desc(schema.medications.createdAt));
  const docs = await attachmentsFor('medication', rows.map((r) => r.id));
  const given = await db().select({ medicationId: schema.medicationAdministrations.medicationId, at: schema.medicationAdministrations.administeredAt, dose: schema.medicationAdministrations.doseGiven,
    note: schema.medicationAdministrations.note, by: schema.users.displayName })
    .from(schema.medicationAdministrations).innerJoin(schema.users, eq(schema.users.id, schema.medicationAdministrations.administeredBy))
    .where(and(eq(schema.medicationAdministrations.studentId, s.id), eq(schema.medicationAdministrations.administeredOn, today))).orderBy(asc(schema.medicationAdministrations.administeredAt));
  const staff = canDecide(actor, t);
  const [att] = await db().select({ status: schema.attendanceRecords.status }).from(schema.attendanceRecords)
    .where(and(eq(schema.attendanceRecords.studentId, s.id), eq(schema.attendanceRecords.recordDate, today)));
  return {
    student: { id: s.id, name: s.name }, today, present: att?.status === 'present', canSubmit: canSubmit(actor, t), staff,
    items: rows.map((r) => {
      const state = stateOf(r, today);
      return {
        id: r.id, name: r.name, dose: r.dose, schedule: r.schedule, startDate: r.startDate, endDate: r.endDate, state, rejectReason: r.rejectReason,
        docs: docs.get(r.id) ?? [], canDecide: staff && r.status === 'pending', canCancel: (staff || (r.submittedBy === actor.id)) && (r.status === 'pending' || r.status === 'validated'),
        canAdminister: staff && state === 'validated', givenToday: given.filter((g) => g.medicationId === r.id),
      };
    }),
  };
}

export async function decide(actor: Actor, id: string, decision: 'validate' | 'reject', reason?: string) {
  const { m, t } = await load(id);
  if (!canDecide(actor, t)) throw new ForbiddenError('Só a enfermaria valida autorizações de medicamento.');
  if (m.status !== 'pending') throw new ValidationError('Esta autorização já foi decidida.');
  const why = clean(reason);
  if (decision === 'reject' && (!why || why.length > 300)) throw new ValidationError('Informe o motivo da recusa (até 300 caracteres).');
  if (decision === 'validate' && m.endDate < schoolToday()) throw new ValidationError('O período já terminou.');
  await tx(async (tr) => {
    await tr.update(schema.medications).set(decision === 'validate'
      ? { status: 'validated', decidedBy: actor.id, decidedAt: new Date() }
      : { status: 'rejected', decidedBy: actor.id, decidedAt: new Date(), rejectReason: why }).where(eq(schema.medications.id, id));
    await audit({ actorUserId: actor.id, action: decision === 'validate' ? 'medication.validated' : 'medication.rejected', entityType: 'medication', entityId: id, studentId: m.studentId, ip: actor.ip }, tr);
    await notifyGuardians(tr, actor, m.studentId);
  });
}

export async function cancel(actor: Actor, id: string) {
  const { m, t } = await load(id);
  if (!(canDecide(actor, t) || (m.submittedBy === actor.id && canSubmit(actor, t)))) throw new ForbiddenError('Você não pode cancelar esta autorização.');
  if (m.status !== 'pending' && m.status !== 'validated') throw new ValidationError('Esta autorização não está ativa.');
  await tx(async (tr) => {
    await tr.update(schema.medications).set({ status: 'cancelled' }).where(eq(schema.medications.id, id));
    await audit({ actorUserId: actor.id, action: 'medication.cancelled', entityType: 'medication', entityId: id, studentId: m.studentId, before: { status: m.status }, ip: actor.ip }, tr);
  });
}

// Administração: só a enfermaria, só hoje, medicamento validado e dentro do período, aluno presente (serviço e banco).
export async function administer(actor: Actor, id: string, raw: { dose?: string; note?: string } = {}): Promise<string> {
  const { m, t } = await load(id);
  if (!canDecide(actor, t)) throw new ForbiddenError('Só a enfermaria registra a administração de medicamentos.');
  const today = schoolToday();
  if (stateOf(m, today) !== 'validated') throw new ValidationError('Este medicamento não está autorizado para hoje.');
  const [att] = await db().select({ status: schema.attendanceRecords.status }).from(schema.attendanceRecords)
    .where(and(eq(schema.attendanceRecords.studentId, m.studentId), eq(schema.attendanceRecords.recordDate, today)));
  const check = checkDailyRecordAllowed(att?.status);
  if (!check.ok) throw new ValidationError(check.reason === 'absent' ? 'O aluno está ausente hoje.' : 'Registre a presença do aluno hoje antes de administrar.');
  const dose = clean(raw.dose) || m.dose, note = clean(raw.note);
  if (dose.length > 120 || note.length > 300) throw new ValidationError('Texto longo demais.');
  return tx(async (tr) => {
    const [a] = await tr.insert(schema.medicationAdministrations).values({
      schoolId: actor.subject.schoolId, medicationId: id, studentId: m.studentId, administeredOn: today, doseGiven: dose, note, administeredBy: actor.id,
    }).returning({ id: schema.medicationAdministrations.id });
    await audit({ actorUserId: actor.id, action: 'medication.administered', entityType: 'medication_administration', entityId: a!.id, studentId: m.studentId, after: { medicationId: id, dose }, ip: actor.ip }, tr);
    await notifyGuardians(tr, actor, m.studentId);
    return a!.id;
  });
}

// Pendências para a enfermaria.
export async function pending(actor: Actor) {
  if (!isStaff(actor)) throw new ForbiddenError();
  return db().select({ id: schema.medications.id, studentId: schema.medications.studentId, student: schema.students.fullName, name: schema.medications.name, createdAt: schema.medications.createdAt })
    .from(schema.medications).innerJoin(schema.students, eq(schema.students.id, schema.medications.studentId))
    .where(eq(schema.medications.status, 'pending')).orderBy(asc(schema.medications.createdAt)).limit(100);
}

// Documento: quem lê a enfermaria do aluno.
export async function canSeeMedicationDoc(actor: Actor, medicationId: string): Promise<boolean> {
  const [m] = await db().select({ studentId: schema.medications.studentId }).from(schema.medications).where(eq(schema.medications.id, medicationId));
  if (!m) return false;
  const s = await loadStudentRef(m.studentId);
  return canRead(actor, { studentId: s.id, classId: s.classId });
}
