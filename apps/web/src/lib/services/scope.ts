import { sql } from 'drizzle-orm';
import type { AnyColumn } from 'drizzle-orm';
import { requireUuid } from './context.ts';

// Alunos de um escopo vinculado (professor): os das turmas do ator ou os vinculados individualmente.
// Usado em listagens que, para quem tem escopo total, não filtram nada.
export function studentsInScope(scope: { classIds: string[]; studentIds: string[] }, col: AnyColumn) {
  const arr = (v: string[]) => sql.raw(`'{${v.map((x) => requireUuid(x, 'Identificador')).join(',')}}'::uuid[]`);
  return sql`(${col} = any(${arr(scope.studentIds)}) or ${col} in (select cs.student_id from class_students cs where cs.class_id = any(${arr(scope.classIds)})))`;
}
