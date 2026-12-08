import { storage } from '../storage.ts';
import { NotFoundError } from './context.ts';
import type { Actor } from './context.ts';
import { loadAttachment } from './files.ts';
import { assertCanReadConversation, conversationOfMessage } from './chat.ts';
import { canSeePost } from './communication.ts';
import { canSeeMedicationDoc } from './medication.ts';

// Entrega de arquivo: só quem pode ver a mensagem ou o recado a que o anexo pertence.
// Anexo ainda não usado só é visível a quem enviou. Sem acesso, o resultado é sempre "não encontrado".
export async function openAttachment(actor: Actor, id: string): Promise<{ mime: string; size: number; data: Buffer }> {
  if (actor.subject.roles.length === 0) throw new NotFoundError('Arquivo não encontrado.');
  const a = await loadAttachment(id);
  if (!a) throw new NotFoundError('Arquivo não encontrado.');
  if (a.messageId) {
    const conv = await conversationOfMessage(a.messageId);
    if (!conv) throw new NotFoundError('Arquivo não encontrado.');
    await assertCanReadConversation(actor, conv);
  } else if (a.postId) {
    if (!(await canSeePost(actor, a.postId))) throw new NotFoundError('Arquivo não encontrado.');
  } else if (a.medicationId) {
    if (!(await canSeeMedicationDoc(actor, a.medicationId))) throw new NotFoundError('Arquivo não encontrado.');
  } else if (a.uploaderId !== actor.id) {
    throw new NotFoundError('Arquivo não encontrado.');
  }
  let data: Buffer;
  try { data = await storage().get(a.storageKey); } catch { throw new NotFoundError('Arquivo não encontrado.'); }
  return { mime: a.mime, size: a.size, data };
}
