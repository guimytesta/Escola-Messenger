'use server';

import { requireUser } from '@/lib/session.ts';
import { searchStudents } from '@/lib/services/directory.ts';
import { ForbiddenError } from '@/lib/services/context.ts';

export type StudentSearch = (q: string) => Promise<{ ok: true; students: { id: string; name: string }[] } | { ok: false; error: string }>;

export const searchDirectoryAction: StudentSearch = async (q) => {
  const user = await requireUser();
  try { return { ok: true, students: await searchStudents(user.actor, q) }; } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, error: 'Você não pode buscar alunos.' };
    console.error('Falha na busca de alunos:', e);
    return { ok: false, error: 'Não foi possível buscar agora.' };
  }
};
