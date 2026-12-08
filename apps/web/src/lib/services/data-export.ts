import { sql } from 'drizzle-orm';
import { db } from '../db.ts';
import { audit } from '../audit.ts';
import { storage } from '../storage.ts';
import { NotFoundError, ensure, requireUuid } from './context.ts';
import type { Actor } from './context.ts';

// Exportação de dados de um titular (LGPD, art. 18: acesso e portabilidade) em JSON legível por máquina.
// Só a administração da escola (registry admin). Cada exportação é auditada (sem o conteúdo).
// Imagens (receitas e anexos de conversa) vão embutidas em base64 até o limite total; acima dele, só os metadados.
const MAX_FILES_BYTES = 30 * 1024 * 1024;

async function rows(query: ReturnType<typeof sql>): Promise<unknown[]> {
  const r = await db().execute(sql`select coalesce(json_agg(t), '[]'::json) as j from (${query}) t`);
  return (r.rows[0] as { j: unknown[] }).j;
}

async function embed(files: { id: string; mime: string; size: number; storage_key: string; created_at: string }[], budget: { left: number }) {
  const out = [];
  for (const f of files) {
    let data: string | null = null;
    if (f.size <= budget.left) {
      try { data = (await storage().get(f.storage_key)).toString('base64'); budget.left -= f.size; } catch { data = null; }
    }
    out.push({ id: f.id, mime: f.mime, size: f.size, created_at: f.created_at, base64: data, omitted: data === null });
  }
  return out;
}

export async function exportStudent(actor: Actor, studentId: string) {
  ensure(actor, 'admin', 'registry');
  requireUuid(studentId, 'Aluno');
  const id = sql`${studentId}::uuid`;
  const [student] = await rows(sql`select id, full_name, birth_date::text, registration, status, created_at from students where id = ${id}`) as Record<string, unknown>[];
  if (!student) throw new NotFoundError('Aluno não encontrado.');
  const budget = { left: MAX_FILES_BYTES };
  const medFiles = await rows(sql`select a.id, a.mime, a.size, a.storage_key, a.created_at, a.medication_id from attachments a join medications m on m.id = a.medication_id where m.student_id = ${id}`) as (Parameters<typeof embed>[0][number] & { medication_id: string })[];
  const msgFiles = await rows(sql`select a.id, a.mime, a.size, a.storage_key, a.created_at, a.message_id from attachments a join messages ms on ms.id = a.message_id join conversations c on c.id = ms.conversation_id where c.student_id = ${id}`) as (Parameters<typeof embed>[0][number] & { message_id: string })[];
  const medDocs = await embed(medFiles, budget);
  const msgDocs = await embed(msgFiles, budget);
  const byMed = new Map<string, unknown[]>(), byMsg = new Map<string, unknown[]>();
  medFiles.forEach((f, i) => byMed.set(f.medication_id, [...(byMed.get(f.medication_id) ?? []), medDocs[i]]));
  msgFiles.forEach((f, i) => byMsg.set(f.message_id, [...(byMsg.get(f.message_id) ?? []), msgDocs[i]]));

  const medications = (await rows(sql`select m.id, m.name, m.dose, m.schedule, m.start_date::text, m.end_date::text, m.status, m.reject_reason, m.created_at, m.decided_at,
      (select coalesce(json_agg(json_build_object('date', a.administered_on::text, 'at', a.administered_at, 'dose', a.dose_given, 'note', a.note, 'by', u.display_name) order by a.administered_at), '[]'::json)
         from medication_administrations a join users u on u.id = a.administered_by where a.medication_id = m.id) as administrations
      from medications m where m.student_id = ${id} order by m.created_at`) as { id: string }[]).map((m) => ({ ...m, documents: byMed.get(m.id) ?? [] }));
  const messages = (await rows(sql`select ms.id, ms.created_at, ms.body, u.display_name as sender, c.kind as conversation_kind, c.subject as conversation_subject
      from messages ms join conversations c on c.id = ms.conversation_id join users u on u.id = ms.sender_id where c.student_id = ${id} order by ms.created_at`) as { id: string }[])
    .map((m) => ({ ...m, attachments: byMsg.get(m.id) ?? [] }));

  const data = {
    format: 'escola-messenger/exportacao-aluno', version: 1, exported_at: new Date().toISOString(),
    student,
    class_history: await rows(sql`select c.name as class, c.school_year, cs.created_at from class_students cs join classes c on c.id = cs.class_id where cs.student_id = ${id} order by c.school_year`),
    guardians: await rows(sql`select g.full_name, sg.relationship, sg.permissions, sg.emergency_contact from student_guardians sg join guardians g on g.id = sg.guardian_id where sg.student_id = ${id}`),
    attendance: await rows(sql`select record_date::text as date, status, justification, changed_at from attendance_records where student_id = ${id} order by record_date`),
    routine: await rows(sql`select r.record_date::text as date, r.category, r.data, r.created_at, u.display_name as author from routine_entries r join users u on u.id = r.created_by where r.student_id = ${id} order by r.created_at`),
    health_alerts: await rows(sql`select kind, severity, description, active, created_at, validated_at from health_alerts where student_id = ${id} order by created_at`),
    medications,
    incidents: await rows(sql`select i.occurred_on::text as date, i.kind, i.severity, i.description, i.actions_taken, i.created_at, (i.released_at is not null) as released_to_guardians, u.display_name as author from incidents i join users u on u.id = i.created_by where i.student_id = ${id} order by i.occurred_on`),
    library_loans: await rows(sql`select b.title, l.loaned_on::text, l.due_on::text, l.returned_at from book_loans l join books b on b.id = l.book_id where l.student_id = ${id} order by l.loaned_on`),
    authorizations: await rows(sql`select r.kind, r.title, r.description, p.answer, (select o.label from consent_options o where o.id = p.option_id) as option, p.answered_at from consent_responses p join consent_requests r on r.id = p.request_id where p.student_id = ${id} order by p.answered_at`),
    conversations_messages: messages,
    audit_trail: await rows(sql`select action, entity_type, created_at from audit_log where student_id = ${id} order by created_at`),
  };
  await audit({ actorUserId: actor.id, action: 'data.exported', entityType: 'student', entityId: studentId, studentId, after: { subject: 'student' }, ip: actor.ip });
  return data;
}

export async function exportGuardian(actor: Actor, guardianId: string) {
  ensure(actor, 'admin', 'registry');
  requireUuid(guardianId, 'Responsável');
  const id = sql`${guardianId}::uuid`;
  const [guardian] = await rows(sql`select id, user_id, full_name, email, phone, created_at from guardians where id = ${id}`) as { user_id: string | null }[];
  if (!guardian) throw new NotFoundError('Responsável não encontrado.');
  const uid = guardian.user_id ? sql`${guardian.user_id}::uuid` : sql`null::uuid`;
  const data = {
    format: 'escola-messenger/exportacao-responsavel', version: 1, exported_at: new Date().toISOString(),
    guardian,
    account: guardian.user_id ? (await rows(sql`select email, display_name, status, created_at from users where id = ${uid}`))[0] ?? null : null,
    students: await rows(sql`select s.full_name as student, sg.relationship, sg.permissions, sg.emergency_contact from student_guardians sg join students s on s.id = sg.student_id where sg.guardian_id = ${id}`),
    messages_sent: await rows(sql`select ms.created_at, ms.body, c.kind as conversation_kind, s.full_name as student from messages ms join conversations c on c.id = ms.conversation_id join students s on s.id = c.student_id where ms.sender_id = ${uid} order by ms.created_at`),
    authorizations_answered: await rows(sql`select r.title, r.kind, p.answer, (select o.label from consent_options o where o.id = p.option_id) as option, p.answered_at, s.full_name as student from consent_responses p join consent_requests r on r.id = p.request_id join students s on s.id = p.student_id where p.answered_by = ${uid} order by p.answered_at`),
    medications_submitted: await rows(sql`select m.name, m.dose, m.status, m.created_at, s.full_name as student from medications m join students s on s.id = m.student_id where m.submitted_by = ${uid} order by m.created_at`),
    access_and_actions: await rows(sql`select action, entity_type, created_at from audit_log where actor_user_id = ${uid} order by created_at desc limit 1000`),
  };
  await audit({ actorUserId: actor.id, action: 'data.exported', entityType: 'guardian', entityId: guardianId, after: { subject: 'guardian' }, ip: actor.ip });
  return data;
}
