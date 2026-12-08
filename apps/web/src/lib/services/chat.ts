import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { can, scopeFilter } from '@escola/core';
import type { Resource } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { ForbiddenError, NotFoundError, ValidationError, clean, requireUuid, translateDbError } from './context.ts';
import type { Actor } from './context.ts';
import { attachmentsFor, countIds, linkToMessage } from './files.ts';
import { emit } from './events.ts';
import type { AttachmentView } from './files.ts';

type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];
export type ConvKind = 'classroom' | 'coordination';
export type ConvStatus = 'open' | 'in_progress' | 'waiting' | 'done';

// Quem acessa vem da matriz de permissões, por aluno: responsáveis do aluno, equipe da turma dele e a gestão.
const RES: Record<ConvKind, Resource> = { classroom: 'chat_classroom', coordination: 'coordination' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY = 2000;

// ------------------------------------------------------------------ limite

const sent = new Map<string, number[]>();
function rateLimit(userId: string) {
  const now = Date.now();
  const recent = (sent.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 30) throw new ValidationError('Muitas mensagens em pouco tempo. Aguarde um instante.');
  recent.push(now);
  sent.set(userId, recent);
}

// ------------------------------------------------------------------ acesso

// Turma do ano letivo mais recente do aluno (coluna qualificada à mão: ver nota em communication.ts).
const currentClass = (studentExpr: ReturnType<typeof sql>) => sql`(select cs.class_id from class_students cs
  where cs.student_id = ${studentExpr} order by cs.school_year desc limit 1)`;

async function classOf(d: Pick<ReturnType<typeof db>, 'execute'>, studentId: string): Promise<string | undefined> {
  const r = await d.execute(sql`select ${currentClass(sql`${studentId}::uuid`)} as id`);
  return (r.rows[0] as { id: string | null } | undefined)?.id ?? undefined;
}

interface Conv {
  id: string; kind: ConvKind; studentId: string; classId?: string; subject: string | null;
  status: ConvStatus; studentName: string; schoolId: string;
}

async function loadConv(actor: Actor, id: string, need: 'read' | 'write'): Promise<Conv> {
  if (!UUID_RE.test(id)) throw new NotFoundError('Conversa não encontrada.');
  const [c] = await db().select({
    id: schema.conversations.id, kind: schema.conversations.kind, studentId: schema.conversations.studentId,
    subject: schema.conversations.subject, status: schema.conversations.status, studentName: schema.students.fullName,
    schoolId: schema.conversations.schoolId,
  }).from(schema.conversations).innerJoin(schema.students, eq(schema.students.id, schema.conversations.studentId))
    .where(eq(schema.conversations.id, id));
  if (!c) throw new NotFoundError('Conversa não encontrada.');
  const classId = await classOf(db(), c.studentId);
  const target = { schoolId: actor.subject.schoolId, studentId: c.studentId, classId };
  const ok = can(actor.subject, need, RES[c.kind], target, { matrix: actor.matrix });
  if (!ok) {
    // Quem não pode nem ler não deve saber que a conversa existe.
    if (need === 'read' || !can(actor.subject, 'read', RES[c.kind], target, { matrix: actor.matrix })) throw new NotFoundError('Conversa não encontrada.');
    throw new ForbiddenError('Você só pode ler esta conversa.');
  }
  return { ...c, classId };
}


async function actorIsGuardianOf(actor: Actor, studentId: string): Promise<boolean> {
  return (actor.subject.guardianLinks ?? []).some((l) => l.studentId === studentId);
}

// Condição SQL das conversas que o ator pode ver; null = nenhuma.
function visible(actor: Actor): ReturnType<typeof sql> | null {
  const parts: ReturnType<typeof sql>[] = [];
  for (const kind of ['classroom', 'coordination'] as ConvKind[]) {
    const f = scopeFilter(actor.subject, 'read', RES[kind], { matrix: actor.matrix });
    if (f === 'none') continue;
    if (f === 'all') { parts.push(sql`("conversations"."kind" = ${kind})`); continue; }
    const studs = `{${[...f.studentIds].join(',')}}`;
    const clss = `{${[...f.classIds].join(',')}}`;
    parts.push(sql`("conversations"."kind" = ${kind} and (
      "conversations"."student_id" = any(${studs}::uuid[])
      or ${currentClass(sql.raw('"conversations"."student_id"'))} = any(${clss}::uuid[])))`);
  }
  if (parts.length === 0) return null;
  return sql.join(parts, sql` or `);
}

const unreadExpr = (userId: string) => sql`(select count(*)::int from messages m where m.conversation_id = "conversations"."id"
  and m.sender_id <> ${userId}::uuid
  and m.seq > coalesce((select r.last_read_seq from conversation_reads r where r.conversation_id = "conversations"."id" and r.user_id = ${userId}::uuid), 0))`;

export async function listConversations(actor: Actor) {
  const cond = visible(actor);
  if (!cond) { if (actor.subject.roles.length === 0) throw new ForbiddenError(); return []; }
  const rows = await db().select({
    id: schema.conversations.id, kind: schema.conversations.kind, subject: schema.conversations.subject,
    status: schema.conversations.status, studentName: schema.students.fullName,
    lastMessageAt: schema.conversations.lastMessageAt, studentId: schema.conversations.studentId,
    unread: sql<number>`${unreadExpr(actor.id)}`,
    preview: sql<string | null>`(select coalesce(nullif(left(m.body, 80), ''), 'Imagem') from messages m where m.conversation_id = "conversations"."id" order by m.seq desc limit 1)`,
  }).from(schema.conversations).innerJoin(schema.students, eq(schema.students.id, schema.conversations.studentId))
    .where(cond).orderBy(desc(schema.conversations.lastMessageAt)).limit(100);
  return rows;
}

export async function unreadConversations(actor: Actor): Promise<number> {
  const cond = visible(actor);
  if (!cond) return 0;
  const r = await db().execute(sql`select count(*)::int as n from conversations where (${cond}) and ${unreadExpr(actor.id)} > 0`);
  return (r.rows[0] as { n: number }).n;
}

// ----------------------------------------------------------------- criação

async function tx<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
  try { return await db().transaction(fn); } catch (e) { return translateDbError(e); }
}

function checkBody(v: unknown, hasAttachments = false): string {
  const body = clean(v);
  if (!body && !hasAttachments) throw new ValidationError('Escreva a mensagem ou anexe uma imagem.');
  if (body.length > MAX_BODY) throw new ValidationError(`Mensagem longa demais (máximo ${MAX_BODY} caracteres).`);
  return body;
}

export async function openClassroom(actor: Actor, studentId: string): Promise<string> {
  requireUuid(studentId, 'Aluno');
  const [stu] = await db().select({ id: schema.students.id }).from(schema.students).where(eq(schema.students.id, studentId));
  if (!stu) throw new NotFoundError('Aluno não encontrado.');
  const classId = await classOf(db(), studentId);
  if (!can(actor.subject, 'write', RES.classroom, { schoolId: actor.subject.schoolId, studentId, classId }, { matrix: actor.matrix })) {
    throw new ForbiddenError('Você não pode conversar sobre este aluno.');
  }
  return tx(async (t) => {
    const [existing] = await t.select({ id: schema.conversations.id }).from(schema.conversations)
      .where(and(eq(schema.conversations.studentId, studentId), eq(schema.conversations.kind, 'classroom')));
    if (existing) return existing.id;
    const [row] = await t.insert(schema.conversations).values({
      schoolId: actor.subject.schoolId, kind: 'classroom', studentId, createdBy: actor.id,
    }).onConflictDoNothing().returning({ id: schema.conversations.id });
    if (!row) { // criada ao mesmo tempo por outra pessoa
      const [again] = await t.select({ id: schema.conversations.id }).from(schema.conversations)
        .where(and(eq(schema.conversations.studentId, studentId), eq(schema.conversations.kind, 'classroom')));
      return again!.id;
    }
    await audit({ actorUserId: actor.id, action: 'conversation.created', entityType: 'conversation', entityId: row.id, studentId, after: { kind: 'classroom' }, ip: actor.ip }, t);
    return row.id;
  });
}

export async function createCoordination(actor: Actor, input: { studentId: string; subject: string; body: string }): Promise<string> {
  const studentId = requireUuid(clean(input.studentId), 'Aluno');
  const subject = clean(input.subject);
  if (!subject) throw new ValidationError('Informe o assunto.');
  if (subject.length > 100) throw new ValidationError('Assunto longo demais (máximo 100 caracteres).');
  const body = checkBody(input.body);
  const [stu] = await db().select({ id: schema.students.id }).from(schema.students).where(eq(schema.students.id, studentId));
  if (!stu) throw new NotFoundError('Aluno não encontrado.');
  const classId = await classOf(db(), studentId);
  if (!can(actor.subject, 'write', RES.coordination, { schoolId: actor.subject.schoolId, studentId, classId }, { matrix: actor.matrix })) {
    throw new ForbiddenError('Você não pode abrir um atendimento sobre este aluno.');
  }
  rateLimit(actor.id);
  return tx(async (t) => {
    const [c] = await t.insert(schema.conversations).values({
      schoolId: actor.subject.schoolId, kind: 'coordination', studentId, subject, createdBy: actor.id,
    }).returning({ id: schema.conversations.id });
    const id = c!.id;
    await insertMessage(t, actor, { id, kind: 'coordination', studentId }, body);
    await audit({ actorUserId: actor.id, action: 'conversation.created', entityType: 'conversation', entityId: id, studentId, after: { kind: 'coordination', subject }, ip: actor.ip }, t);
    return id;
  });
}

// ---------------------------------------------------------------- mensagens

export interface MessageView {
  seq: number; id: string; senderId: string; senderName: string; senderRole: 'guardian' | 'staff';
  body: string; createdAt: Date; mine: boolean; attachments: AttachmentView[];
}

export async function getConversation(actor: Actor, id: string) {
  const c = await loadConv(actor, id, 'read');
  const canWrite = can(actor.subject, 'write', RES[c.kind], { schoolId: actor.subject.schoolId, studentId: c.studentId, classId: c.classId }, { matrix: actor.matrix });
  const staffOnly = { ...actor.subject, roles: actor.subject.roles.filter((r) => r !== 'guardian') };
  const canSetStatus = c.kind === 'coordination'
    && can(staffOnly, 'write', 'coordination', { schoolId: actor.subject.schoolId, studentId: c.studentId, classId: c.classId }, { matrix: actor.matrix });
  return { id: c.id, kind: c.kind, studentId: c.studentId, studentName: c.studentName, subject: c.subject, status: c.status, canWrite, canSetStatus };
}

export async function listMessages(actor: Actor, id: string, opts: { after?: number; before?: number; limit?: number } = {}): Promise<MessageView[]> {
  const c = await loadConv(actor, id, 'read');
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const filters = [sql`m.conversation_id = ${c.id}::uuid`];
  if (opts.after !== undefined) filters.push(sql`m.seq > ${Math.floor(opts.after)}`);
  if (opts.before !== undefined) filters.push(sql`m.seq < ${Math.floor(opts.before)}`);
  // Sem cursor "after" pega as mais recentes (e devolve em ordem cronológica).
  const newestFirst = opts.after === undefined;
  const rows = (await db().execute(sql`
    select m.seq::bigint as seq, m.id, m.sender_id, u.display_name as sender_name, m.body, m.created_at,
      exists (select 1 from guardians g join student_guardians sg on sg.guardian_id = g.id
        where g.user_id = m.sender_id and sg.student_id = ${c.studentId}::uuid) as sender_guardian
    from messages m join users u on u.id = m.sender_id
    where ${sql.join(filters, sql` and `)}
    order by m.seq ${newestFirst ? sql`desc` : sql`asc`} limit ${limit}`)).rows as {
      seq: string; id: string; sender_id: string; sender_name: string; body: string; created_at: Date; sender_guardian: boolean }[];
  const ordered = newestFirst ? rows.reverse() : rows;
  const files = await attachmentsFor('message', ordered.map((r) => r.id));
  return ordered.map((r) => ({
    seq: Number(r.seq), id: r.id, senderId: r.sender_id, senderName: r.sender_name,
    senderRole: r.sender_guardian ? 'guardian' : 'staff', body: r.body, createdAt: new Date(r.created_at), mine: r.sender_id === actor.id,
    attachments: files.get(r.id) ?? [],
  }));
}

async function insertMessage(t: Tx, actor: Actor, c: { id: string; kind: ConvKind; studentId: string }, body: string, attachmentIds: string[] = []) {
  const [m] = await t.insert(schema.messages).values({
    schoolId: actor.subject.schoolId, conversationId: c.id, senderId: actor.id, body,
  }).returning({ id: schema.messages.id, seq: schema.messages.seq });
  await linkToMessage(t, actor, m!.id, attachmentIds);
  await t.update(schema.conversations).set({ lastMessageAt: new Date() }).where(eq(schema.conversations.id, c.id));
  await t.execute(sql`insert into conversation_reads (school_id, conversation_id, user_id, last_read_seq)
    values (${actor.subject.schoolId}::uuid, ${c.id}::uuid, ${actor.id}::uuid, ${m!.seq})
    on conflict (conversation_id, user_id) do update set last_read_seq = greatest(conversation_reads.last_read_seq, excluded.last_read_seq)`);
  // Avisa quem está conectado (entrega ao confirmar a transação). Só ids: o conteúdo é buscado com permissão.
  await t.execute(sql`select pg_notify('chat', ${JSON.stringify({ s: actor.subject.schoolId, c: c.id, k: c.kind, q: Number(m!.seq) })})`);
  // O push sai pelo worker; 3 s de espera deixam quem está com a conversa aberta marcar como lido (e dispensar o aviso).
  await emit(t, actor.subject.schoolId, 'message.sent', { conversationId: c.id, senderId: actor.id, seq: Number(m!.seq) }, 3);
  return m!;
}

export async function sendMessage(actor: Actor, id: string, rawBody: string, attachmentIds: string[] = []): Promise<{ id: string; seq: number }> {
  const body = checkBody(rawBody, countIds(attachmentIds) > 0);
  const c = await loadConv(actor, id, 'write');
  rateLimit(actor.id);
  const guardianSide = await actorIsGuardianOf(actor, c.studentId);
  return tx(async (t) => {
    const m = await insertMessage(t, actor, c, body, attachmentIds);
    if (c.kind === 'coordination') {
      // Resposta do responsável reabre ou retoma; resposta da equipe passa a "em atendimento".
      const next: ConvStatus | null = guardianSide
        ? (c.status === 'done' ? 'open' : c.status === 'waiting' ? 'in_progress' : null)
        : (c.status === 'open' ? 'in_progress' : null);
      if (next) {
        await t.update(schema.conversations).set({ status: next }).where(eq(schema.conversations.id, c.id));
        await audit({ actorUserId: actor.id, action: 'conversation.status_changed', entityType: 'conversation', entityId: c.id, studentId: c.studentId, before: { status: c.status }, after: { status: next }, ip: actor.ip }, t);
      }
    }
    return { id: m.id, seq: Number(m.seq) };
  });
}

export async function markRead(actor: Actor, id: string, seq: number) {
  const c = await loadConv(actor, id, 'read');
  if (!Number.isFinite(seq) || seq < 0) throw new ValidationError('Posição inválida.');
  await db().execute(sql`insert into conversation_reads (school_id, conversation_id, user_id, last_read_seq)
    values (${actor.subject.schoolId}::uuid, ${c.id}::uuid, ${actor.id}::uuid,
      least(${Math.floor(seq)}, coalesce((select max(m.seq) from messages m where m.conversation_id = ${c.id}::uuid), 0)))
    on conflict (conversation_id, user_id) do update set last_read_seq = greatest(conversation_reads.last_read_seq, excluded.last_read_seq)`);
}

export async function setStatus(actor: Actor, id: string, status: ConvStatus) {
  if (!['open', 'in_progress', 'waiting', 'done'].includes(status)) throw new ValidationError('Situação inválida.');
  const info = await getConversation(actor, id);
  if (info.kind !== 'coordination') throw new ValidationError('Só atendimentos da coordenação têm situação.');
  if (!info.canSetStatus) throw new ForbiddenError('Só a equipe altera a situação do atendimento.');
  if (info.status === status) return;
  await tx(async (t) => {
    await t.update(schema.conversations).set({ status }).where(eq(schema.conversations.id, id));
    await audit({ actorUserId: actor.id, action: 'conversation.status_changed', entityType: 'conversation', entityId: id, studentId: info.studentId, before: { status: info.status }, after: { status }, ip: actor.ip }, t);
  });
}

// ------------------------------------------------------------ tempo real

// Quem deve receber o aviso de mensagem nova: responsáveis do aluno, equipe da turma (sala de aula)
// e perfis com acesso total ao recurso na matriz da escola. Usa dados atuais; o conteúdo é sempre
// buscado depois, com a verificação de permissão normal.
export async function conversationRecipients(conversationId: string): Promise<Set<string>> {
  if (!UUID_RE.test(conversationId)) return new Set();
  const r = await db().execute(sql`
    with conv as (select c.id, c.kind, c.student_id from conversations c where c.id = ${conversationId}::uuid),
    cls as (select ${currentClass(sql.raw('(select student_id from conv)'))} as id)
    select distinct u.id from users u where u.status = 'active' and u.id in (
      select g.user_id from student_guardians sg join guardians g on g.id = sg.guardian_id
        where g.user_id is not null and sg.student_id = (select student_id from conv)
      union
      select cst.user_id from class_staff cst where (select kind from conv) = 'classroom' and cst.class_id = (select id from cls)
      union
      select ur.user_id from user_roles ur join roles ro on ro.id = ur.role_id
        join role_permissions rp on rp.role_id = ro.id
        where ro.key <> 'guardian' and rp.scope = 'all' and rp.level in ('read', 'write', 'admin')
          and rp.resource = (select case kind when 'classroom' then 'chat_classroom' else 'coordination' end from conv))`);
  return new Set((r.rows as { id: string }[]).map((x) => x.id));
}

// Famílias para o seletor de "falar com a coordenação" / "falar com a sala de aula".
export async function chatStudents(actor: Actor) {
  const ids = (actor.subject.guardianLinks ?? []).map((l) => l.studentId);
  if (ids.length === 0) return [];
  const rows = await db().select({ id: schema.students.id, fullName: schema.students.fullName })
    .from(schema.students).where(and(sql`${schema.students.id} = any(${`{${ids.join(',')}}`}::uuid[])`, eq(schema.students.status, 'active')))
    .orderBy(asc(schema.students.fullName));
  return rows;
}

// Para a rota de arquivos: leitura permitida a quem pode ler a conversa (404 se não puder).
export async function assertCanReadConversation(actor: Actor, id: string): Promise<void> {
  await loadConv(actor, id, 'read');
}

export async function conversationOfMessage(messageId: string): Promise<string | null> {
  const [m] = await db().select({ c: schema.messages.conversationId }).from(schema.messages).where(eq(schema.messages.id, messageId));
  return m?.c ?? null;
}
