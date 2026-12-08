'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/session.ts';
import * as N from '@/lib/services/incidents.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';

type Result = { ok: true } | { ok: false; error: string };

function fail(e: unknown): Result {
  if (e instanceof ValidationError) return { ok: false, error: e.messages.join(' ') };
  if (e instanceof ForbiddenError || e instanceof NotFoundError) return { ok: false, error: e.message };
  console.error('Falha em ocorrências:', e);
  return { ok: false, error: 'Não foi possível salvar agora. Tente de novo em instantes.' };
}

export async function createIncidentAction(studentId: string, data: { kind: string; severity: string; description: string; actionsTaken: string }): Promise<Result> {
  const user = await requireUser();
  try { await N.create(user.actor, studentId, data); revalidatePath(`/ocorrencias/${studentId}`); revalidatePath('/ocorrencias'); return { ok: true }; } catch (e) { return fail(e); }
}
export async function releaseIncidentAction(studentId: string, id: string): Promise<Result> {
  const user = await requireUser();
  try { await N.release(user.actor, id); revalidatePath(`/ocorrencias/${studentId}`); revalidatePath('/ocorrencias'); return { ok: true }; } catch (e) { return fail(e); }
}
