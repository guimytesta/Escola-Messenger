import { and, asc, eq, ilike } from 'drizzle-orm';
import { scopeFilter } from '@escola/core';
import { db, schema } from '../db.ts';
import { ForbiddenError, clean } from './context.ts';
import type { Actor } from './context.ts';

// Busca de aluno pelo nome para os formulários "Novo …" da equipe (ocorrência, conversa, alerta de saúde).
// Só localiza (diretório: nome); quem salva confere de novo a permissão sobre aquele aluno.
export async function searchStudents(actor: Actor, q: string): Promise<{ id: string; name: string }[]> {
  if (scopeFilter(actor.subject, 'read', 'directory', { matrix: actor.matrix }) === 'none') throw new ForbiddenError();
  const term = clean(q).slice(0, 80).replace(/[%_\\]/g, '\\$&');
  if (term.length < 2) return [];
  return db().select({ id: schema.students.id, name: schema.students.fullName }).from(schema.students)
    .where(and(eq(schema.students.status, 'active'), ilike(schema.students.fullName, `%${term}%`)))
    .orderBy(asc(schema.students.fullName)).limit(15);
}
