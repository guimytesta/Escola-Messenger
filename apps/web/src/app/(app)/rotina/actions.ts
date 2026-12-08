'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/session.ts';
import * as R from '@/lib/services/routine.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';

type Result = { ok: true } | { ok: false; error: string };

function fail(e: unknown): Result {
  if (e instanceof ValidationError) return { ok: false, error: e.messages.join(' ') };
  if (e instanceof ForbiddenError || e instanceof NotFoundError) return { ok: false, error: e.message };
  console.error('Falha na rotina:', e);
  return { ok: false, error: 'Não foi possível salvar agora. Tente de novo em instantes.' };
}

export async function addRoutineAction(studentId: string, category: string, data: Record<string, string>): Promise<Result> {
  const user = await requireUser();
  try {
    await R.addEntry(user.actor, studentId, category, data);
    revalidatePath(`/rotina/${studentId}`);
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function deleteRoutineAction(studentId: string, entryId: string): Promise<Result> {
  const user = await requireUser();
  try {
    await R.deleteEntry(user.actor, entryId);
    revalidatePath(`/rotina/${studentId}`);
    return { ok: true };
  } catch (e) { return fail(e); }
}

import * as RR from '@/lib/services/routine.ts';

export async function saveRoutineBatchAction(classId: string, payload: { students: RR.BatchStudent[]; classNote?: string | null }):
  Promise<{ ok: true; saved: string[]; errors: Record<string, string>; noteSaved?: boolean } | { ok: false; error: string }> {
  const user = await requireUser();
  try {
    const r = await RR.saveRoutineBatch(user.actor, classId, payload);
    revalidatePath('/rotina');
    return { ok: true, ...r };
  } catch (e) { const f = fail(e); return f.ok ? { ok: false, error: 'Erro inesperado.' } : f; }
}
