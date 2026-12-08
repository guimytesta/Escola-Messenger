import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { storage } from '../storage.ts';
import { NotFoundError, ValidationError, clean, ensure, requireUuid, translateDbError } from './context.ts';
import type { Actor } from './context.ts';

// Exclusão definitiva de um aluno (LGPD: eliminação a pedido do titular ou fim do prazo de retenção).
// Só a administração da escola, com o nome digitado e o motivo. Apaga em cascata tudo que é do aluno
// (frequência, rotina, saúde, ocorrências, empréstimos, respostas de autorização, conversas e anexos) e os arquivos de imagem.
// Permanecem: os responsáveis (são titulares próprios; podem ter outros filhos) e a auditoria, que guarda só o id, o
// motivo e quem excluiu — sem o nome. Não há como desfazer, exceto restaurando um backup.
export const COUNTED = ['attendance_records', 'routine_entries', 'medications', 'medication_administrations', 'health_alerts', 'incidents', 'book_loans', 'consent_responses', 'conversations'] as const;

export async function deleteStudent(actor: Actor, studentId: string, input: { confirmName?: string; reason?: string }) {
  ensure(actor, 'admin', 'registry');
  requireUuid(studentId, 'Aluno');
  const [s] = await db().select({ id: schema.students.id, name: schema.students.fullName, classId: sql<string | null>`(select cs.class_id from class_students cs where cs.student_id = "students"."id" order by cs.school_year desc limit 1)` })
    .from(schema.students).where(eq(schema.students.id, studentId));
  if (!s) throw new NotFoundError('Aluno não encontrado.');
  const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
  if (norm(clean(input.confirmName)) !== norm(s.name)) throw new ValidationError('O nome digitado não confere com o do aluno. Nada foi excluído.');
  const reason = clean(input.reason);
  if (reason.length < 5 || reason.length > 300) throw new ValidationError('Informe o motivo da exclusão (de 5 a 300 caracteres).');

  const files: string[] = [];
  const counts: Record<string, number> = {};
  try {
    await db().transaction(async (t) => {
      for (const table of COUNTED) {
        const r = await t.execute(sql`select count(*)::int as n from ${sql.raw(table)} where student_id = ${studentId}::uuid`);
        counts[table] = (r.rows[0] as { n: number }).n;
      }
      // Arquivos ligados ao aluno (mensagens das conversas dele e receitas): saem do disco depois da exclusão.
      const msgIds = t.select({ id: schema.messages.id }).from(schema.messages)
        .innerJoin(schema.conversations, eq(schema.conversations.id, schema.messages.conversationId)).where(eq(schema.conversations.studentId, studentId));
      const medIds = t.select({ id: schema.medications.id }).from(schema.medications).where(eq(schema.medications.studentId, studentId));
      const att = await t.select({ key: schema.attachments.storageKey }).from(schema.attachments)
        .where(or(inArray(schema.attachments.messageId, msgIds), inArray(schema.attachments.medicationId, medIds)));
      files.push(...att.map((a) => a.key));
      // Referências sem chave estrangeira.
      await t.execute(sql`delete from notifications where entity_id = ${studentId}::uuid and kind in ('attendance', 'health', 'incident')`);
      await t.execute(sql`delete from post_audiences where kind = 'student' and ref_id = ${studentId}::uuid`);
      await t.execute(sql`delete from event_audiences where kind = 'student' and ref_id = ${studentId}::uuid`);
      await t.delete(schema.students).where(and(eq(schema.students.id, studentId)));
      await audit({
        actorUserId: actor.id, action: 'student.deleted', entityType: 'student', entityId: studentId, studentId,
        after: { reason, counts }, ip: actor.ip,
      }, t);
    });
  } catch (e) { return translateDbError(e); }
  for (const key of files) await storage().delete(key).catch(() => {});
  return { counts, files: files.length };
}
