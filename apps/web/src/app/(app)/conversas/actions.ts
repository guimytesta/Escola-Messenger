'use server';

import { requireUser } from '@/lib/session.ts';
import { run, str } from '@/lib/form.ts';
import * as H from '@/lib/services/chat.ts';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/services/context.ts';
import type { FormState } from '@/lib/form-state.ts';

type Act = (prev: FormState, d: FormData) => Promise<FormState>;

export const openClassroomAction: Act = async (_p, d) => run(async (u) => {
  const id = await H.openClassroom(u.actor, str(d, 'studentId'));
  return { redirectTo: `/conversas/${id}` };
});

export const createCoordinationAction: Act = async (_p, d) => run(async (u) => {
  const id = await H.createCoordination(u.actor, { studentId: str(d, 'studentId'), subject: str(d, 'subject'), body: str(d, 'body') });
  return { redirectTo: `/conversas/${id}` };
});

export const setStatusAction: Act = async (_p, d) => run(async (u) => {
  await H.setStatus(u.actor, str(d, 'id'), str(d, 'status') as H.ConvStatus);
  return { message: 'Situação atualizada.', revalidate: [`/conversas/${str(d, 'id')}`, '/conversas'] };
});

// Chamadas pelo componente da conversa (não são formulários): devolvem o resultado em vez de redirecionar.
export async function sendMessageAction(conversationId: string, body: string, attachmentIds: string[] = []): Promise<{ ok: true; seq: number } | { ok: false; error: string }> {
  const user = await requireUser();
  try {
    const m = await H.sendMessage(user.actor, conversationId, body, attachmentIds);
    return { ok: true, seq: m.seq };
  } catch (e) {
    if (e instanceof ValidationError) return { ok: false, error: e.messages.join(' ') };
    if (e instanceof ForbiddenError || e instanceof NotFoundError) return { ok: false, error: e.message };
    console.error('Falha ao enviar mensagem:', e);
    return { ok: false, error: 'Não foi possível enviar agora. Tente de novo em instantes.' };
  }
}

export async function markReadAction(conversationId: string, seq: number): Promise<void> {
  const user = await requireUser();
  try { await H.markRead(user.actor, conversationId, seq); } catch { /* conversa removida ou sem acesso: ignora */ }
}
