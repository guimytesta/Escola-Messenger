'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/session.ts';
import * as A from '@/lib/services/attendance.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';

type Result = { ok: true; count?: number } | { ok: false; error: string };

function fail(e: unknown): Result {
  if (e instanceof ValidationError) return { ok: false, error: e.messages.join(' ') };
  if (e instanceof ForbiddenError || e instanceof NotFoundError) return { ok: false, error: e.message };
  console.error('Falha na frequência:', e);
  return { ok: false, error: 'Não foi possível salvar agora. Tente de novo em instantes.' };
}

export async function markAttendanceAction(studentId: string, date: string, status: 'present' | 'absent' | 'not_recorded', justification?: string): Promise<Result> {
  const user = await requireUser();
  try {
    await A.setAttendance(user.actor, { studentId, date, status, justification });
    revalidatePath('/frequencia');
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function markAllPresentAction(classId: string): Promise<Result> {
  const user = await requireUser();
  try {
    const count = await A.markAllPresent(user.actor, classId);
    revalidatePath('/frequencia');
    return { ok: true, count };
  } catch (e) { return fail(e); }
}

export async function saveAttendanceBatchAction(date: string, changes: { studentId: string; status: string; justification?: string }[]):
  Promise<{ ok: true; saved: string[]; errors: Record<string, string> } | { ok: false; error: string }> {
  const user = await requireUser();
  try {
    const r = await A.saveAttendanceBatch(user.actor, { date, changes });
    revalidatePath('/frequencia');
    return { ok: true, ...r };
  } catch (e) { const f = fail(e); return f.ok ? { ok: false, error: 'Erro inesperado.' } : f; }
}
