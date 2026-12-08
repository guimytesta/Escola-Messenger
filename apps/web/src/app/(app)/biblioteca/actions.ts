'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/session.ts';
import * as L from '@/lib/services/library.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';

type Result = { ok: true } | { ok: false; error: string };
type Students = { ok: true; students: { id: string; name: string }[] } | { ok: false; error: string };

function fail(e: unknown): { ok: false; error: string } {
  if (e instanceof ValidationError) return { ok: false, error: e.messages.join(' ') };
  if (e instanceof ForbiddenError || e instanceof NotFoundError) return { ok: false, error: e.message };
  console.error('Falha na biblioteca:', e);
  return { ok: false, error: 'Não foi possível salvar agora. Tente de novo em instantes.' };
}

export async function createBookAction(data: { title: string; author: string; code: string; copies: number }): Promise<Result> {
  const user = await requireUser();
  try { await L.createBook(user.actor, data); revalidatePath('/biblioteca'); return { ok: true }; } catch (e) { return fail(e); }
}

export async function lendAction(bookId: string, studentId: string): Promise<Result> {
  const user = await requireUser();
  try { await L.lend(user.actor, bookId, studentId); revalidatePath('/biblioteca'); return { ok: true }; } catch (e) { return fail(e); }
}

export async function returnAction(loanId: string): Promise<Result> {
  const user = await requireUser();
  try { await L.giveBack(user.actor, loanId); revalidatePath('/biblioteca'); return { ok: true }; } catch (e) { return fail(e); }
}

export async function searchStudentsAction(q: string): Promise<Students> {
  const user = await requireUser();
  try { return { ok: true, students: await L.searchStudents(user.actor, q) }; } catch (e) { return fail(e); }
}
