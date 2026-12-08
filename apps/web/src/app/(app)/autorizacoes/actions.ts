'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/session.ts';
import * as K from '@/lib/services/consent.ts';
import { run, str } from '@/lib/form.ts';
import type { FormState } from '@/lib/form-state.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';

type Result = { ok: true } | { ok: false; error: string };

function fail(e: unknown): Result {
  if (e instanceof ValidationError) return { ok: false, error: e.messages.join(' ') };
  if (e instanceof ForbiddenError || e instanceof NotFoundError) return { ok: false, error: e.message };
  console.error('Falha em autorizações:', e);
  return { ok: false, error: 'Não foi possível salvar agora. Tente de novo em instantes.' };
}

export async function createConsentAction(data: K.CreateInput): Promise<Result> {
  const user = await requireUser();
  try { await K.create(user.actor, data); revalidatePath('/autorizacoes'); return { ok: true }; } catch (e) { return fail(e); }
}
export async function closeConsentAction(id: string): Promise<Result> {
  const user = await requireUser();
  try { await K.close(user.actor, id); revalidatePath('/autorizacoes'); revalidatePath(`/autorizacoes/${id}`); return { ok: true }; } catch (e) { return fail(e); }
}
export async function deleteConsentAction(id: string): Promise<Result> {
  const user = await requireUser();
  try { await K.remove(user.actor, id); revalidatePath('/autorizacoes'); return { ok: true }; } catch (e) { return fail(e); }
}
export async function answerConsentAction(requestId: string, studentId: string, value: string): Promise<Result> {
  const user = await requireUser();
  try { await K.answer(user.actor, requestId, studentId, value); revalidatePath('/autorizacoes'); return { ok: true }; } catch (e) { return fail(e); }
}

export async function requestChangeAction(_p: FormState, d: FormData): Promise<FormState> {
  return run(async (u) => {
    await K.requestChange(u.actor, str(d, 'requestId'), str(d, 'studentId'), str(d, 'answer'), str(d, 'reason'));
    return { message: 'Solicitação enviada ao responsável.', revalidate: [`/autorizacoes/${str(d, 'requestId')}`, '/autorizacoes'] };
  });
}
export async function decideChangeAction(changeId: string, confirm: boolean): Promise<Result> {
  const user = await requireUser();
  try { await K.decideChange(user.actor, changeId, confirm); revalidatePath('/autorizacoes'); return { ok: true }; } catch (e) { return fail(e); }
}
