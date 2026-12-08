import { eq, sql } from 'drizzle-orm';
import { db, schema } from '../db.ts';
import { NotFoundError, requireUuid } from './context.ts';

// Turma atual do aluno (ano letivo mais recente). Coluna qualificada à mão (ver nota em communication.ts).
export const currentClassSql = sql`(select cs.class_id from class_students cs where cs.student_id = "students"."id" order by cs.school_year desc limit 1)`;

export interface StudentRef { id: string; name: string; classId?: string }

export async function loadStudentRef(studentId: string): Promise<StudentRef> {
  const [s] = await db().select({ id: schema.students.id, name: schema.students.fullName, classId: sql<string | null>`${currentClassSql}` })
    .from(schema.students).where(eq(schema.students.id, requireUuid(studentId, 'Aluno')));
  if (!s) throw new NotFoundError('Aluno não encontrado.');
  return { id: s.id, name: s.name, classId: s.classId ?? undefined };
}
