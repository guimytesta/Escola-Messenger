import { and, asc, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { can, scopeFilter } from '@escola/core';
import type { Resource } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { ForbiddenError, NotFoundError, ValidationError, clean, requireUuid, translateDbError } from './context.ts';
import type { Actor } from './context.ts';
import { attachmentsFor, linkToPost } from './files.ts';
import { emit } from './events.ts';
import type { AttachmentView } from './files.ts';

type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];
type Kind = 'school' | 'level' | 'shift' | 'class' | 'student';
export interface Audience { kind: Kind; refId?: string }

const KINDS: Kind[] = ['school', 'level', 'shift', 'class', 'student'];
const NIL = '00000000-0000-0000-0000-000000000000';

async function tx<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
  try { return await db().transaction(fn); } catch (e) { return translateDbError(e); }
}

// ---------------------------------------------------------------- escopo

interface Keys { classIds: string[]; levelIds: string[]; shiftIds: string[]; studentIds: string[] }

// null = vê tudo (equipe com escopo total). Responsável e equipe vinculada só veem o público a que pertencem:
// um responsável tem escopo "all" na matriz, mas isso nunca vale para o público (regra do módulo).
async function viewerKeys(actor: Actor, resource: Resource): Promise<Keys | null> {
  const s = actor.subject;
  if (scopeFilter(s, 'read', resource, { matrix: actor.matrix }) === 'none') throw new ForbiddenError();
  const staffOnly = { ...s, roles: s.roles.filter((r) => r !== 'guardian') };
  // Mural: quem lê com escopo total vê tudo. Calendário: só a gestão (quem edita) vê tudo; os demais veem
  // os eventos do seu público (a matriz dá leitura total, mas o plano manda filtrar por público).
  const unrestricted = resource === 'calendar'
    ? can(staffOnly, 'write', 'calendar', { schoolId: s.schoolId }, { matrix: actor.matrix })
    : can(staffOnly, 'read', resource, { schoolId: s.schoolId }, { matrix: actor.matrix });
  if (unrestricted) return null;

  const studentIds = new Set<string>([...(s.studentIds ?? []), ...(s.guardianLinks ?? []).map((l) => l.studentId)]);
  const classIds = new Set<string>(s.classIds ?? []);
  if (studentIds.size) {
    const rows = await db().select({ id: schema.classStudents.classId }).from(schema.classStudents)
      .innerJoin(schema.classes, eq(schema.classes.id, schema.classStudents.classId))
      .where(and(inArray(schema.classStudents.studentId, [...studentIds]), eq(schema.classes.active, true)));
    rows.forEach((r) => classIds.add(r.id));
  }
  const levelIds = new Set<string>();
  const shiftIds = new Set<string>();
  if (classIds.size) {
    const rows = await db().select({ level: schema.classes.educationLevelId, shift: schema.classes.shiftId })
      .from(schema.classes).where(inArray(schema.classes.id, [...classIds]));
    for (const r of rows) { if (r.level) levelIds.add(r.level); if (r.shift) shiftIds.add(r.shift); }
  }
  return { classIds: [...classIds], levelIds: [...levelIds], shiftIds: [...shiftIds], studentIds: [...studentIds] };
}

// Lista de UUIDs como um único parâmetro (literal de array do PostgreSQL), validada antes.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const arr = (v: string[]) => {
  if (v.some((x) => !UUID_RE.test(x))) throw new ValidationError('Identificador inválido.');
  return sql`${`{${(v.length ? v : [NIL]).join(',')}}`}::uuid[]`;
};

function audiencePredicate(table: 'post_audiences' | 'event_audiences', idCol: 'post_id' | 'event_id', entityId: ReturnType<typeof sql.raw>, k: Keys) {
  return sql`exists (select 1 from ${sql.raw(table)} a where a.${sql.raw(idCol)} = ${entityId} and (
    a.kind = 'school'
    or (a.kind = 'class' and a.ref_id = any(${arr(k.classIds)}))
    or (a.kind = 'level' and a.ref_id = any(${arr(k.levelIds)}))
    or (a.kind = 'shift' and a.ref_id = any(${arr(k.shiftIds)}))
    or (a.kind = 'student' and a.ref_id = any(${arr(k.studentIds)}))))`;
}

// Quem pode escrever e para quem. Escopo total: qualquer público. Escopo vinculado (professor): só suas turmas e alunos.
function validateAudiences(actor: Actor, resource: 'mural' | 'calendar', input: Audience[]): Audience[] {
  const s = actor.subject;
  const target = { schoolId: s.schoolId };
  if (scopeFilter(s, 'write', resource, { matrix: actor.matrix }) === 'none') throw new ForbiddenError();
  const all = can(s, 'write', resource, target, { matrix: actor.matrix });
  const seen = new Set<string>();
  const out: Audience[] = [];
  for (const a of input) {
    if (!KINDS.includes(a.kind)) throw new ValidationError('Público inválido.');
    const refId = a.kind === 'school' ? undefined : requireUuid(clean(a.refId), 'Público');
    const key = `${a.kind}:${refId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!all) {
      const ok = (a.kind === 'class' && s.classIds?.has(refId!) && can(s, 'write', resource, { ...target, classId: refId }, { matrix: actor.matrix }))
        || (a.kind === 'student' && s.studentIds?.has(refId!) && can(s, 'write', resource, { ...target, studentId: refId }, { matrix: actor.matrix }));
      if (!ok) throw new ForbiddenError('Você só pode publicar para as suas turmas e alunos.');
    }
    out.push({ kind: a.kind, refId });
  }
  if (out.length === 0) throw new ValidationError('Escolha para quem é.');
  return out;
}

const canWriteAll = (actor: Actor, resource: 'mural' | 'calendar') =>
  can(actor.subject, 'write', resource, { schoolId: actor.subject.schoolId }, { matrix: actor.matrix });

// -------------------------------------------------------------- públicos

async function audienceLabels(table: 'post_audiences' | 'event_audiences', ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (ids.length === 0) return out;
  const col = table === 'post_audiences' ? 'post_id' : 'event_id';
  const rows = (await db().execute(sql`
    select a.${sql.raw(col)} as entity, a.kind,
      case a.kind when 'class' then (select c.name from classes c where c.id = a.ref_id)
                  when 'level' then (select l.name from education_levels l where l.id = a.ref_id)
                  when 'shift' then (select h.name from shifts h where h.id = a.ref_id) end as name
    from ${sql.raw(table)} a where a.${sql.raw(col)} = any(${arr(ids)})`)).rows as { entity: string; kind: Kind; name: string | null }[];
  for (const r of rows) {
    const label = r.kind === 'school' ? 'Toda a escola' : r.kind === 'student' ? 'Aluno específico' : r.name ?? '—';
    out.set(r.entity, [...(out.get(r.entity) ?? []), label]);
  }
  return out;
}

// --------------------------------------------------------------- notificações

async function notify(t: Tx, schoolId: string, kind: 'post' | 'event', entityId: string, audiences: Audience[], authorId: string) {
  const ids = (k: Kind) => audiences.filter((a) => a.kind === k).map((a) => a.refId!);
  const school = audiences.some((a) => a.kind === 'school');
  await t.execute(sql`
    with tgt_classes as (
      select c.id from classes c where c.active and (c.id = any(${arr(ids('class'))})
        or c.education_level_id = any(${arr(ids('level'))}) or c.shift_id = any(${arr(ids('shift'))}))
      union select cs.class_id from class_students cs where cs.student_id = any(${arr(ids('student'))})
    ), tgt_students as (
      select cs.student_id from class_students cs where cs.class_id in (select id from tgt_classes)
      union select unnest(${arr(ids('student'))})
    ), recipients as (
      select u.id as user_id from users u where ${school}::boolean
      union select g.user_id from student_guardians sg join guardians g on g.id = sg.guardian_id
        where g.user_id is not null and sg.student_id in (select student_id from tgt_students)
      union select cst.user_id from class_staff cst where cst.class_id in (select id from tgt_classes)
    )
    insert into notifications (school_id, user_id, kind, entity_id)
    select ${schoolId}::uuid, r.user_id, ${kind}, ${entityId}::uuid
    from recipients r join users u on u.id = r.user_id
    where u.status = 'active' and r.user_id <> ${authorId}::uuid`);
}

// -------------------------------------------------------------------- mural

export interface PostView {
  id: string; title: string; body: string; pinned: boolean; archived: boolean; createdAt: Date;
  authorId: string; authorName: string; audiences: string[]; canManage: boolean; attachments: AttachmentView[];
}

export async function listPosts(actor: Actor, opts: { limit?: number; before?: Date; includeArchived?: boolean } = {}): Promise<PostView[]> {
  const keys = await viewerKeys(actor, 'mural');
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
  const manageAll = canWriteAll(actor, 'mural');
  const filters = [];
  if (!opts.includeArchived) filters.push(eq(schema.posts.status, 'published'));
  // Arquivados só aparecem para o autor e para quem gerencia tudo.
  else if (!manageAll) filters.push(sql`(${schema.posts.status} = 'published' or ${schema.posts.authorId} = ${actor.id})`);
  // Páginas seguintes (cursor por data) não repetem os fixados, que já abriram a primeira.
  if (opts.before) filters.push(lt(schema.posts.createdAt, opts.before), eq(schema.posts.pinned, false));
  if (keys) {
    filters.push(sql`(${schema.posts.authorId} = ${actor.id} or ${audiencePredicate('post_audiences', 'post_id', sql.raw('"posts"."id"'), keys)})`);
  }
  const rows = await db().select({
    id: schema.posts.id, title: schema.posts.title, body: schema.posts.body, pinned: schema.posts.pinned,
    status: schema.posts.status, createdAt: schema.posts.createdAt, authorId: schema.posts.authorId, authorName: schema.users.displayName,
  }).from(schema.posts).innerJoin(schema.users, eq(schema.users.id, schema.posts.authorId))
    .where(and(...filters.filter(Boolean)))
    .orderBy(desc(schema.posts.pinned), desc(schema.posts.createdAt)).limit(limit);
  const labels = await audienceLabels('post_audiences', rows.map((r) => r.id));
  const files = await attachmentsFor('post', rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id, title: r.title, body: r.body, pinned: r.pinned, archived: r.status === 'archived', createdAt: r.createdAt,
    authorId: r.authorId, authorName: r.authorName, audiences: labels.get(r.id) ?? [],
    canManage: manageAll || r.authorId === actor.id, attachments: files.get(r.id) ?? [],
  }));
}

export interface EventInput {
  title: string; description?: string; location?: string; startsAt: Date; endsAt?: Date | null; allDay?: boolean;
}

function validateEvent(e: EventInput) {
  const title = clean(e.title);
  if (!title) throw new ValidationError('Informe o título do evento.');
  if (title.length > 150) throw new ValidationError('Título longo demais (máximo 150 caracteres).');
  if (!(e.startsAt instanceof Date) || Number.isNaN(e.startsAt.getTime())) throw new ValidationError('Data de início inválida.');
  if (e.endsAt && (Number.isNaN(e.endsAt.getTime()) || e.endsAt < e.startsAt)) throw new ValidationError('O término não pode ser antes do início.');
  const description = clean(e.description) || null;
  const location = clean(e.location) || null;
  if (description && description.length > 2000) throw new ValidationError('Descrição longa demais.');
  if (location && location.length > 500) throw new ValidationError('Local longo demais.');
  return { title, description, location, startsAt: e.startsAt, endsAt: e.endsAt ?? null, allDay: !!e.allDay };
}

async function insertEvent(t: Tx, actor: Actor, ev: ReturnType<typeof validateEvent>, audiences: Audience[], postId: string | null) {
  const [row] = await t.insert(schema.calendarEvents).values({
    schoolId: actor.subject.schoolId, authorId: actor.id, postId, ...ev,
  }).returning({ id: schema.calendarEvents.id });
  const id = row!.id;
  await t.insert(schema.eventAudiences).values(audiences.map((a) => ({
    schoolId: actor.subject.schoolId, eventId: id, kind: a.kind, refId: a.refId ?? null,
  })));
  // Evento criado junto de um recado já é anunciado pelo aviso do recado.
  if (!postId) { await notify(t, actor.subject.schoolId, 'event', id, audiences, actor.id); await emit(t, actor.subject.schoolId, 'event.created', { eventId: id }); }
  await audit({
    actorUserId: actor.id, action: 'event.created', entityType: 'calendar_event', entityId: id,
    after: { title: ev.title, startsAt: ev.startsAt, audiences }, ip: actor.ip,
  }, t);
  return id;
}

export async function createPost(actor: Actor, input: {
  title: string; body: string; audiences: Audience[]; pinned?: boolean; event?: EventInput; attachmentIds?: string[];
}): Promise<string> {
  const audiences = validateAudiences(actor, 'mural', input.audiences);
  const title = clean(input.title);
  const body = clean(input.body);
  if (!title) throw new ValidationError('Informe o título.');
  if (title.length > 150) throw new ValidationError('Título longo demais (máximo 150 caracteres).');
  if (!body) throw new ValidationError('Escreva o recado.');
  if (body.length > 5000) throw new ValidationError('Recado longo demais (máximo 5000 caracteres).');
  if (input.pinned && !canWriteAll(actor, 'mural')) throw new ForbiddenError('Só a gestão pode fixar recados.');
  let event: ReturnType<typeof validateEvent> | null = null;
  let eventAudiences: Audience[] = [];
  if (input.event) {
    eventAudiences = validateAudiences(actor, 'calendar', input.audiences);
    event = validateEvent({ ...input.event, title: input.event.title || title });
  }
  return tx(async (t) => {
    const [p] = await t.insert(schema.posts).values({
      schoolId: actor.subject.schoolId, authorId: actor.id, title, body, pinned: !!input.pinned,
    }).returning({ id: schema.posts.id });
    const id = p!.id;
    await t.insert(schema.postAudiences).values(audiences.map((a) => ({
      schoolId: actor.subject.schoolId, postId: id, kind: a.kind, refId: a.refId ?? null,
    })));
    await linkToPost(t, actor, id, input.attachmentIds);
    if (event) await insertEvent(t, actor, event, eventAudiences, id);
    await notify(t, actor.subject.schoolId, 'post', id, audiences, actor.id);
    await emit(t, actor.subject.schoolId, 'post.published', { postId: id });
    await audit({
      actorUserId: actor.id, action: 'post.created', entityType: 'post', entityId: id,
      after: { title, audiences, pinned: !!input.pinned, withEvent: !!event }, ip: actor.ip,
    }, t);
    return id;
  });
}

async function ownPost(t: Tx, actor: Actor, id: string) {
  const [p] = await t.select().from(schema.posts).where(eq(schema.posts.id, requireUuid(id, 'Recado')));
  if (!p) throw new NotFoundError('Recado não encontrado.');
  if (p.authorId !== actor.id && !canWriteAll(actor, 'mural')) throw new ForbiddenError('Só o autor ou a gestão altera este recado.');
  return p;
}

export async function updatePost(actor: Actor, id: string, input: { title: string; body: string }) {
  const title = clean(input.title);
  const body = clean(input.body);
  if (!title || !body) throw new ValidationError('Informe o título e o recado.');
  if (title.length > 150 || body.length > 5000) throw new ValidationError('Texto longo demais.');
  await tx(async (t) => {
    const before = await ownPost(t, actor, id);
    await t.update(schema.posts).set({ title, body }).where(eq(schema.posts.id, id));
    await audit({
      actorUserId: actor.id, action: 'post.updated', entityType: 'post', entityId: id,
      before: { title: before.title, body: before.body }, after: { title, body }, ip: actor.ip,
    }, t);
  });
}

export async function setPostStatus(actor: Actor, id: string, status: 'published' | 'archived') {
  await tx(async (t) => {
    await ownPost(t, actor, id);
    await t.update(schema.posts).set({ status }).where(eq(schema.posts.id, id));
    await audit({ actorUserId: actor.id, action: status === 'archived' ? 'post.archived' : 'post.restored', entityType: 'post', entityId: id, ip: actor.ip }, t);
  });
}

export async function setPostPinned(actor: Actor, id: string, pinned: boolean) {
  if (!canWriteAll(actor, 'mural')) throw new ForbiddenError('Só a gestão pode fixar recados.');
  await tx(async (t) => {
    await ownPost(t, actor, id);
    await t.update(schema.posts).set({ pinned }).where(eq(schema.posts.id, id));
    await audit({ actorUserId: actor.id, action: pinned ? 'post.pinned' : 'post.unpinned', entityType: 'post', entityId: id, ip: actor.ip }, t);
  });
}

// ----------------------------------------------------------------- calendário

export interface EventView {
  id: string; title: string; description: string | null; location: string | null;
  startsAt: Date; endsAt: Date | null; allDay: boolean; audiences: string[]; canManage: boolean;
}

export async function listEvents(actor: Actor, range: { from: Date; to?: Date; limit?: number }): Promise<EventView[]> {
  const keys = await viewerKeys(actor, 'calendar');
  const manage = canWriteAll(actor, 'calendar');
  const filters = [gte(sql`coalesce(${schema.calendarEvents.endsAt}, ${schema.calendarEvents.startsAt})`, range.from)];
  if (range.to) filters.push(lt(schema.calendarEvents.startsAt, range.to));
  if (keys) {
    filters.push(sql`(${schema.calendarEvents.authorId} = ${actor.id} or ${audiencePredicate('event_audiences', 'event_id', sql.raw('"calendar_events"."id"'), keys)})`);
  }
  const rows = await db().select().from(schema.calendarEvents).where(and(...filters))
    .orderBy(asc(schema.calendarEvents.startsAt)).limit(Math.min(range.limit ?? 100, 200));
  const labels = await audienceLabels('event_audiences', rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id, title: r.title, description: r.description, location: r.location, startsAt: r.startsAt, endsAt: r.endsAt,
    allDay: r.allDay, audiences: labels.get(r.id) ?? [], canManage: manage || r.authorId === actor.id,
  }));
}

// Um evento, só se a pessoa pode vê-lo (mesmo filtro de público da listagem). Usado na exportação para a agenda pessoal.
export async function getEvent(actor: Actor, id: string): Promise<EventView | null> {
  requireUuid(id, 'Evento');
  const keys = await viewerKeys(actor, 'calendar');
  const filters = [eq(schema.calendarEvents.id, id)];
  if (keys) filters.push(sql`(${schema.calendarEvents.authorId} = ${actor.id} or ${audiencePredicate('event_audiences', 'event_id', sql.raw('"calendar_events"."id"'), keys)})`);
  const [r] = await db().select().from(schema.calendarEvents).where(and(...filters));
  if (!r) return null;
  const labels = await audienceLabels('event_audiences', [r.id]);
  return { id: r.id, title: r.title, description: r.description, location: r.location, startsAt: r.startsAt, endsAt: r.endsAt, allDay: r.allDay, audiences: labels.get(r.id) ?? [], canManage: canWriteAll(actor, 'calendar') || r.authorId === actor.id };
}

export async function createEvent(actor: Actor, input: EventInput & { audiences: Audience[] }): Promise<string> {
  const audiences = validateAudiences(actor, 'calendar', input.audiences);
  const ev = validateEvent(input);
  return tx((t) => insertEvent(t, actor, ev, audiences, null));
}

export async function deleteEvent(actor: Actor, id: string) {
  requireUuid(id, 'Evento');
  await tx(async (t) => {
    const [e] = await t.select().from(schema.calendarEvents).where(eq(schema.calendarEvents.id, id));
    if (!e) throw new NotFoundError('Evento não encontrado.');
    if (e.authorId !== actor.id && !canWriteAll(actor, 'calendar')) throw new ForbiddenError('Só o autor ou a gestão remove este evento.');
    await t.delete(schema.calendarEvents).where(eq(schema.calendarEvents.id, id));
    await audit({
      actorUserId: actor.id, action: 'event.deleted', entityType: 'calendar_event', entityId: id,
      before: { title: e.title, startsAt: e.startsAt }, ip: actor.ip,
    }, t);
  });
}

// ------------------------------------------------------------ notificações

function requireSession(actor: Actor) {
  // 2FA pendente ou conta sem perfil: sem acesso.
  if (actor.subject.roles.length === 0) throw new ForbiddenError();
}

const TEXT = { post: 'Novo recado no mural', event: 'Novo evento no calendário', message: 'Nova mensagem da escola', attendance: 'Aviso sobre a frequência do seu filho', health: 'Aviso de saúde do seu filho', consent: 'Aviso sobre uma autorização do seu filho', incident: 'Aviso da escola sobre o seu filho' } as const;
const LINK = (kind: keyof typeof TEXT, entityId: string | null): string =>
  kind === 'post' ? '/mural' : kind === 'event' ? '/calendario' : kind === 'attendance' && entityId ? `/dia/${entityId}` : kind === 'health' && entityId ? `/saude/${entityId}` : kind === 'consent' ? '/autorizacoes' : kind === 'incident' && entityId ? `/ocorrencias/${entityId}` : '/conversas';

export async function listNotifications(actor: Actor, limit = 50) {
  requireSession(actor);
  const rows = await db().select().from(schema.notifications).where(eq(schema.notifications.userId, actor.id))
    .orderBy(desc(schema.notifications.createdAt)).limit(Math.min(limit, 100));
  return rows.map((n) => ({
    id: n.id, kind: n.kind, text: TEXT[n.kind], href: LINK(n.kind, n.entityId), createdAt: n.createdAt, read: n.readAt !== null,
  }));
}

export async function unreadCount(actor: Actor): Promise<number> {
  if (actor.subject.roles.length === 0) return 0;
  const [r] = await db().select({ n: sql<number>`count(*)::int` }).from(schema.notifications)
    .where(and(eq(schema.notifications.userId, actor.id), sql`${schema.notifications.readAt} is null`));
  return r?.n ?? 0;
}

export async function markRead(actor: Actor, id: string) {
  requireSession(actor);
  await db().update(schema.notifications).set({ readAt: new Date() })
    .where(and(eq(schema.notifications.id, requireUuid(id, 'Notificação')), eq(schema.notifications.userId, actor.id), sql`${schema.notifications.readAt} is null`));
}

export async function markAllRead(actor: Actor) {
  requireSession(actor);
  await db().update(schema.notifications).set({ readAt: new Date() })
    .where(and(eq(schema.notifications.userId, actor.id), sql`${schema.notifications.readAt} is null`));
}

// ---------------------------------------------------------------- responsável

// Filhos do responsável: autorizado por construção (só os vínculos do próprio usuário).
export async function listMyChildren(actor: Actor) {
  const ids = (actor.subject.guardianLinks ?? []).map((l) => l.studentId);
  if (ids.length === 0) return [];
  return db().select({
    id: schema.students.id, fullName: schema.students.fullName,
    className: sql<string | null>`(select c.name from class_students cs join classes c on c.id = cs.class_id
      where cs.student_id = "students"."id" order by cs.school_year desc limit 1)`,
  }).from(schema.students).where(and(inArray(schema.students.id, ids), eq(schema.students.status, 'active')))
    .orderBy(asc(schema.students.fullName));
}

// Públicos que o ator pode escolher ao publicar (gestão: tudo; professor: só as próprias turmas).
export async function audienceOptions(actor: Actor, resource: 'mural' | 'calendar') {
  const all = canWriteAll(actor, resource);
  if (!all && scopeFilter(actor.subject, 'write', resource, { matrix: actor.matrix }) === 'none') {
    return { school: false, levels: [], shifts: [], classes: [] };
  }
  const d = db();
  const classes = (await d.select({ id: schema.classes.id, name: schema.classes.name, year: schema.classes.schoolYear })
    .from(schema.classes).where(eq(schema.classes.active, true)).orderBy(desc(schema.classes.schoolYear), asc(schema.classes.name)))
    .filter((c) => all || actor.subject.classIds?.has(c.id));
  if (!all) return { school: false, levels: [], shifts: [], classes };
  const [levels, shifts] = await Promise.all([
    d.select({ id: schema.educationLevels.id, name: schema.educationLevels.name }).from(schema.educationLevels).orderBy(asc(schema.educationLevels.name)),
    d.select({ id: schema.shifts.id, name: schema.shifts.name }).from(schema.shifts).orderBy(asc(schema.shifts.name)),
  ]);
  return { school: true, levels, shifts, classes };
}

export const canPublish = (actor: Actor, resource: 'mural' | 'calendar') =>
  canWriteAll(actor, resource) || scopeFilter(actor.subject, 'write', resource, { matrix: actor.matrix }) !== 'none';

// O ator pode ver este recado? (mesma regra da listagem; usada na entrega de anexos)
export async function canSeePost(actor: Actor, postId: string): Promise<boolean> {
  const keys = await viewerKeys(actor, 'mural');
  const manageAll = canWriteAll(actor, 'mural');
  const filters = [eq(schema.posts.id, requireUuid(postId, 'Recado'))];
  if (!manageAll) filters.push(sql`(${schema.posts.status} = 'published' or ${schema.posts.authorId} = ${actor.id})`);
  if (keys) filters.push(sql`(${schema.posts.authorId} = ${actor.id} or ${audiencePredicate('post_audiences', 'post_id', sql.raw('"posts"."id"'), keys)})`);
  const rows = await db().select({ id: schema.posts.id }).from(schema.posts).where(and(...filters)).limit(1);
  return rows.length > 0;
}
