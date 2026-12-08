import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { ImageError, sanitizeImage } from '@escola/core';
import { db, schema } from '../db.ts';
import { newKey, storage } from '../storage.ts';
import { ForbiddenError, ValidationError, requireUuid } from './context.ts';
import type { Actor } from './context.ts';

type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];
export const MAX_ATTACHMENTS = 4;
const MAX_UNLINKED = 20; // envios ainda não usados, por pessoa
const ORPHAN_AGE_MS = 24 * 3600 * 1000;

export interface AttachmentView { id: string; mime: string }

const sent = new Map<string, number[]>();
function rateLimit(userId: string) {
  const now = Date.now();
  const recent = (sent.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 20) throw new ValidationError('Muitos envios em pouco tempo. Aguarde um instante.');
  recent.push(now);
  sent.set(userId, recent);
}

// Valida, limpa os metadados e grava. A imagem só passa a existir para os outros ao ser vinculada.
export async function saveUpload(actor: Actor, bytes: Uint8Array): Promise<{ id: string; mime: string; size: number }> {
  if (actor.subject.roles.length === 0) throw new ForbiddenError();
  rateLimit(actor.id);
  let clean;
  try { clean = sanitizeImage(bytes); } catch (e) {
    if (e instanceof ImageError) throw new ValidationError(e.message);
    throw e;
  }
  const [q] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.attachments)
    .where(and(eq(schema.attachments.uploaderId, actor.id), isNull(schema.attachments.messageId), isNull(schema.attachments.postId), isNull(schema.attachments.medicationId)));
  if ((q?.n ?? 0) >= MAX_UNLINKED) throw new ValidationError('Você tem imagens enviadas e ainda não usadas. Use ou aguarde antes de enviar mais.');
  const key = newKey();
  await storage().put(key, clean.bytes);
  try {
    const [row] = await db().insert(schema.attachments).values({
      schoolId: actor.subject.schoolId, uploaderId: actor.id, mime: clean.mime, size: clean.bytes.length, storageKey: key,
    }).returning({ id: schema.attachments.id });
    return { id: row!.id, mime: clean.mime, size: clean.bytes.length };
  } catch (e) {
    await storage().delete(key).catch(() => {});
    throw e;
  }
}

function parseIds(ids: string[] | undefined): string[] {
  const list = [...new Set((ids ?? []).filter(Boolean))];
  if (list.length > MAX_ATTACHMENTS) throw new ValidationError(`No máximo ${MAX_ATTACHMENTS} imagens por envio.`);
  return list.map((i) => requireUuid(i, 'Anexo'));
}

export const countIds = (ids: string[] | undefined) => parseIds(ids).length;

// Vincula os anexos enviados pela própria pessoa e ainda não usados. Tudo ou nada.
async function link(t: Tx, actor: Actor, ids: string[], target: { messageId?: string; postId?: string; medicationId?: string }) {
  if (ids.length === 0) return;
  const rows = await t.update(schema.attachments)
    .set({ messageId: target.messageId ?? null, postId: target.postId ?? null, medicationId: target.medicationId ?? null })
    .where(and(inArray(schema.attachments.id, ids), eq(schema.attachments.uploaderId, actor.id),
      isNull(schema.attachments.messageId), isNull(schema.attachments.postId), isNull(schema.attachments.medicationId)))
    .returning({ id: schema.attachments.id });
  if (rows.length !== ids.length) throw new ValidationError('Uma das imagens não está mais disponível. Envie de novo.');
}
export const linkToMessage = (t: Tx, actor: Actor, messageId: string, ids: string[] | undefined) => link(t, actor, parseIds(ids), { messageId });
export const linkToMedication = (t: Tx, actor: Actor, medicationId: string, ids: string[] | undefined) => link(t, actor, parseIds(ids), { medicationId });
export const linkToPost = (t: Tx, actor: Actor, postId: string, ids: string[] | undefined) => link(t, actor, parseIds(ids), { postId });

export async function attachmentsFor(kind: 'message' | 'post' | 'medication', entityIds: string[]): Promise<Map<string, AttachmentView[]>> {
  const out = new Map<string, AttachmentView[]>();
  if (entityIds.length === 0) return out;
  const col = kind === 'message' ? schema.attachments.messageId : kind === 'post' ? schema.attachments.postId : schema.attachments.medicationId;
  const rows = await db().select({ id: schema.attachments.id, mime: schema.attachments.mime, entity: col })
    .from(schema.attachments).where(inArray(col, entityIds)).orderBy(schema.attachments.createdAt);
  for (const r of rows) out.set(r.entity!, [...(out.get(r.entity!) ?? []), { id: r.id, mime: r.mime }]);
  return out;
}

export async function loadAttachment(id: string) {
  const [a] = await db().select().from(schema.attachments).where(eq(schema.attachments.id, requireUuid(id, 'Anexo')));
  return a ?? null;
}

// Limpeza: envios que nunca foram usados (mais de 24 h) e arquivos no disco sem registro no banco.
// Rodar de tempos em tempos (o worker da E4 fará isso; até lá, scripts/purge-files.ts ou o próprio envio).
export async function purgeOrphans(): Promise<{ rows: number; files: number }> {
  const d = db();
  const old = await d.select({ id: schema.attachments.id, key: schema.attachments.storageKey }).from(schema.attachments)
    .where(and(isNull(schema.attachments.messageId), isNull(schema.attachments.postId), isNull(schema.attachments.medicationId),
      lt(schema.attachments.createdAt, new Date(Date.now() - ORPHAN_AGE_MS))));
  for (const r of old) { await storage().delete(r.key).catch(() => {}); await d.delete(schema.attachments).where(eq(schema.attachments.id, r.id)); }
  const known = new Set((await d.select({ key: schema.attachments.storageKey }).from(schema.attachments)).map((r) => r.key));
  for (const k of await (await import('./branding.ts')).brandKeys()) known.add(k); // logotipo e ícone da escola
  let files = 0;
  for (const key of await storage().keys()) {
    // 1 h de folga: um arquivo recém-gravado ainda pode estar prestes a ganhar o registro.
    if (!known.has(key) && (await storage().age(key)) > 3600_000) { await storage().delete(key); files++; }
  }
  return { rows: old.length, files };
}
