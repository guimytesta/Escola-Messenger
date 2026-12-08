'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/session.ts';
import * as H from '@/lib/services/health.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';

type Result = { ok: true } | { ok: false; error: string };

function fail(e: unknown): Result {
  if (e instanceof ValidationError) return { ok: false, error: e.messages.join(' ') };
  if (e instanceof ForbiddenError || e instanceof NotFoundError) return { ok: false, error: e.message };
  console.error('Falha em saúde:', e);
  return { ok: false, error: 'Não foi possível salvar agora. Tente de novo em instantes.' };
}
const done = (studentId: string): Result => { revalidatePath(`/saude/${studentId}`); revalidatePath('/saude'); return { ok: true }; };

export async function addAlertAction(studentId: string, data: { kind: string; severity: string; description: string }): Promise<Result> {
  const user = await requireUser();
  try { await H.addAlert(user.actor, studentId, data); return done(studentId); } catch (e) { return fail(e); }
}
export async function validateAlertAction(studentId: string, id: string): Promise<Result> {
  const user = await requireUser();
  try { await H.validateAlert(user.actor, id); return done(studentId); } catch (e) { return fail(e); }
}
export async function archiveAlertAction(studentId: string, id: string): Promise<Result> {
  const user = await requireUser();
  try { await H.archiveAlert(user.actor, id); return done(studentId); } catch (e) { return fail(e); }
}

import * as Med from '@/lib/services/medication.ts';

export async function submitMedicationAction(studentId: string, data: Med.MedInput): Promise<Result> {
  const user = await requireUser();
  try { await Med.submit(user.actor, studentId, data); return done(studentId); } catch (e) { return fail(e); }
}
export async function decideMedicationAction(studentId: string, id: string, decision: 'validate' | 'reject', reason?: string): Promise<Result> {
  const user = await requireUser();
  try { await Med.decide(user.actor, id, decision, reason); return done(studentId); } catch (e) { return fail(e); }
}
export async function cancelMedicationAction(studentId: string, id: string): Promise<Result> {
  const user = await requireUser();
  try { await Med.cancel(user.actor, id); return done(studentId); } catch (e) { return fail(e); }
}
export async function administerMedicationAction(studentId: string, id: string, note: string): Promise<Result> {
  const user = await requireUser();
  try { await Med.administer(user.actor, id, { note }); return done(studentId); } catch (e) { return fail(e); }
}
