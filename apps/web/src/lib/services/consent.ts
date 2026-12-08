import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { buildXlsx, isIsoDate, schoolToday, scopeFilter } from '@escola/core';
import { db, schema } from '../db.ts';
import { audit } from '../audit.ts';
import { emit } from './events.ts';
import { ForbiddenError, NotFoundError, ValidationError, allowed, clean, requireUuid, translateDbError } from './context.ts';
import type { Actor } from './context.ts';
import { loadStudentRef } from './student-ref.ts';

type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];
async function tx<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
  try { return await db().transaction(fn); } catch (e) { return translateDbError(e); }
}

export const KINDS = { outing: 'Passeio', image: 'Uso de imagem', general: 'Autorização', poll: 'Enquete' } as const;
export const MAX_OPTIONS = 8;
type Kind = keyof typeof KINDS;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isStaff = (a: Actor, action: 'read' | 'write') => scopeFilter(a.subject, action, 'authorizations', { matrix: a.matrix }) === 'all';
const isOpen = (r: { closed: boolean; deadline: string | null }, today = schoolToday()) => !r.closed && (!r.deadline || r.deadline >= today);

export interface CreateInput { kind?: string; title?: string; description?: string; eventDate?: string; deadline?: string; classId?: string; options?: string[] }

// Alunos ativos a quem o pedido se aplica.
const targetsSql = (classId: string | null) => classId
  ? sql`select s.id from students s join class_students cs on cs.student_id = s.id where cs.class_id = ${classId}::uuid and s.status = 'active'`
  : sql`select s.id from students s where s.status = 'active'`;

export async function create(actor: Actor, raw: CreateInput): Promise<string> {
  if (!isStaff(actor, 'write')) throw new ForbiddenError('Só a secretaria, a coordenação, a direção e a administração criam autorizações e enquetes.');
  const errors: string[] = [];
  const title = clean(raw.title), description = clean(raw.description);
  if (raw.kind !== 'outing' && raw.kind !== 'image' && raw.kind !== 'general' && raw.kind !== 'poll') errors.push('Escolha o tipo.');
  if (!title || title.length > 120) errors.push('Informe o título (até 120 caracteres).');
  if (!description || description.length > 2000) errors.push(raw.kind === 'poll' ? 'Escreva a pergunta (até 2000 caracteres).' : 'Descreva o pedido (até 2000 caracteres).');
  const options = raw.kind === 'poll' ? (raw.options ?? []).map((o) => clean(o)).filter(Boolean) : [];
  if (raw.kind === 'poll') {
    if (options.length < 2) errors.push('Informe pelo menos 2 opções de resposta.');
    if (options.length > MAX_OPTIONS) errors.push(`No máximo ${MAX_OPTIONS} opções de resposta.`);
    if (options.some((o) => o.length > 80)) errors.push('Cada opção tem até 80 caracteres.');
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) errors.push('As opções de resposta não podem se repetir.');
  }
  const opt = (v?: string) => (v ? (isIsoDate(v) ? v : (errors.push('Data inválida.'), null)) : null);
  const eventDate = opt(raw.eventDate), deadline = opt(raw.deadline);
  if (raw.kind === 'outing' && !eventDate) errors.push('Informe a data do passeio.');
  if (!deadline) errors.push('Informe a data de encerramento (o pedido fecha sozinho nesse dia).');
  if (deadline && deadline < schoolToday()) errors.push('O prazo já passou.');
  if (deadline && eventDate && deadline > eventDate) errors.push('O prazo não pode ser depois do passeio.');
  if (errors.length) throw new ValidationError(errors);
  const classId = raw.classId ? requireUuid(raw.classId, 'Turma') : null;
  return tx(async (t) => {
    if (classId) {
      const [c] = await t.select({ id: schema.classes.id }).from(schema.classes).where(eq(schema.classes.id, classId));
      if (!c) throw new ValidationError('Turma não encontrada.');
    }
    const [r] = await t.insert(schema.consentRequests).values({
      schoolId: actor.subject.schoolId, kind: raw.kind as Kind, title, description, eventDate: raw.kind === 'poll' ? null : eventDate, deadline, classId, createdBy: actor.id,
    }).returning({ id: schema.consentRequests.id });
    if (options.length) {
      await t.insert(schema.consentOptions).values(options.map((label, i) => ({ schoolId: actor.subject.schoolId, requestId: r!.id, position: i + 1, label })));
    }
    await audit({ actorUserId: actor.id, action: 'consent.created', entityType: 'consent_request', entityId: r!.id, after: { kind: raw.kind, title, classId, ...(options.length ? { options } : {}) }, ip: actor.ip }, t);
    const g = await t.execute(sql`
      select distinct g.user_id as id from student_guardians sg join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id
      where sg.student_id in (${targetsSql(classId)}) and g.user_id is not null and u.status = 'active'`);
    const userIds = (g.rows as { id: string }[]).map((x) => x.id);
    if (userIds.length) {
      await t.insert(schema.notifications).values(userIds.map((userId) => ({ schoolId: actor.subject.schoolId, userId, kind: 'consent' as const, entityId: r!.id })));
      await emit(t, actor.subject.schoolId, 'consent.created', { userIds });
    }
    return r!.id;
  });
}

export async function close(actor: Actor, id: string) {
  if (!isStaff(actor, 'write')) throw new ForbiddenError();
  requireUuid(id, 'Autorização');
  await tx(async (t) => {
    const [r] = await t.update(schema.consentRequests).set({ closed: true }).where(and(eq(schema.consentRequests.id, id), eq(schema.consentRequests.closed, false))).returning({ id: schema.consentRequests.id });
    if (!r) throw new NotFoundError('Autorização não encontrada ou já encerrada.');
    await audit({ actorUserId: actor.id, action: 'consent.closed', entityType: 'consent_request', entityId: id, ip: actor.ip }, t);
  });
}

async function appliesTo(studentId: string, req: { classId: string | null }): Promise<boolean> {
  const r = await db().execute(sql`select 1 from (${targetsSql(req.classId)}) t where t.id = ${studentId}::uuid`);
  return r.rows.length > 0;
}

// Autorização: value = 'yes' | 'no'. Enquete: value = id da opção escolhida.
export async function answer(actor: Actor, requestId: string, studentId: string, value: string) {
  if (value !== 'yes' && value !== 'no' && !UUID_RE.test(value)) throw new ValidationError('Resposta inválida.');
  requireUuid(requestId, 'Autorização');
  const s = await loadStudentRef(studentId);
  if (!allowed(actor, 'write', 'authorizations', { studentId: s.id, classId: s.classId }) || isStaff(actor, 'write')) throw new ForbiddenError('Só o responsável do aluno responde.');
  const [req] = await db().select().from(schema.consentRequests).where(eq(schema.consentRequests.id, requestId));
  if (!req || !(await appliesTo(s.id, req))) throw new NotFoundError('Autorização não encontrada.');
  if (!isOpen(req)) throw new ValidationError(req.kind === 'poll' ? 'Esta enquete está encerrada.' : 'Esta autorização está encerrada.');
  if (req.kind === 'poll') return answerPoll(actor, req.id, s.id, value);
  if (value !== 'yes' && value !== 'no') throw new ValidationError('Resposta inválida.');
  await tx(async (t) => {
    const [cur] = await t.select().from(schema.consentResponses).where(and(eq(schema.consentResponses.requestId, requestId), eq(schema.consentResponses.studentId, s.id)));
    if (cur?.answer === value) return;
    if (cur) await t.update(schema.consentResponses).set({ answer: value, answeredBy: actor.id }).where(eq(schema.consentResponses.id, cur.id));
    else await t.insert(schema.consentResponses).values({ schoolId: actor.subject.schoolId, requestId, studentId: s.id, answer: value, answeredBy: actor.id });
    await audit({ actorUserId: actor.id, action: 'consent.answered', entityType: 'consent_request', entityId: requestId, studentId: s.id, before: { answer: cur?.answer ?? null }, after: { answer: value }, ip: actor.ip }, t);
  });
}

async function answerPoll(actor: Actor, requestId: string, studentId: string, optionId: string) {
  if (!UUID_RE.test(optionId)) throw new ValidationError('Escolha uma das opções da enquete.');
  await tx(async (t) => {
    const [opt] = await t.select().from(schema.consentOptions).where(and(eq(schema.consentOptions.id, optionId), eq(schema.consentOptions.requestId, requestId)));
    if (!opt) throw new ValidationError('Escolha uma das opções da enquete.');
    const [cur] = await t.select().from(schema.consentResponses).where(and(eq(schema.consentResponses.requestId, requestId), eq(schema.consentResponses.studentId, studentId)));
    if (cur?.optionId === optionId) return;
    if (cur) await t.update(schema.consentResponses).set({ optionId, answeredBy: actor.id }).where(eq(schema.consentResponses.id, cur.id));
    else await t.insert(schema.consentResponses).values({ schoolId: actor.subject.schoolId, requestId, studentId, optionId, answeredBy: actor.id });
    await audit({ actorUserId: actor.id, action: 'consent.answered', entityType: 'consent_request', entityId: requestId, studentId, before: { option: cur?.optionId ?? null }, after: { option: opt.label }, ip: actor.ip }, t);
  });
}

// Opções (em ordem) dos pedidos que são enquete.
async function optionsOf(requestIds: string[]): Promise<Map<string, { id: string; label: string }[]>> {
  const out = new Map<string, { id: string; label: string }[]>();
  if (requestIds.length === 0) return out;
  const rows = await db().select().from(schema.consentOptions).where(inArray(schema.consentOptions.requestId, requestIds)).orderBy(asc(schema.consentOptions.position));
  for (const o of rows) out.set(o.requestId, [...(out.get(o.requestId) ?? []), { id: o.id, label: o.label }]);
  return out;
}

// Visão da família: um item por filho e pedido.
export async function listForGuardian(actor: Actor) {
  const ids = (actor.subject.guardianLinks ?? []).map((l) => l.studentId);
  if (ids.length === 0 || isStaff(actor, 'write')) return [];
  const kids = await db().select({ id: schema.students.id, name: schema.students.fullName }).from(schema.students)
    .where(and(inArray(schema.students.id, ids), eq(schema.students.status, 'active'))).orderBy(asc(schema.students.fullName));
  const today = schoolToday();
  const out: { requestId: string; kind: Kind; title: string; description: string; eventDate: string | null; deadline: string | null; open: boolean; studentId: string; studentName: string; answer: 'yes' | 'no' | null; optionId: string | null; options: { id: string; label: string }[] | null; change: { id: string; proposed: 'yes' | 'no'; reason: string } | null }[] = [];
  for (const k of kids) {
    const pend = (await db().select().from(schema.consentResponseChanges)
      .where(and(eq(schema.consentResponseChanges.studentId, k.id), eq(schema.consentResponseChanges.status, 'pending')))).map((c) => [c.requestId, c] as const);
    const pendBy = new Map(pend);
    const rows = await db().execute(sql`
      select r.id, r.kind, r.title, r.description, r.event_date::text as event_date, r.deadline::text as deadline, r.closed, r.created_at, p.answer, p.option_id
      from consent_requests r left join consent_responses p on p.request_id = r.id and p.student_id = ${k.id}::uuid
      where r.class_id is null or exists (select 1 from class_students cs where cs.class_id = r.class_id and cs.student_id = ${k.id}::uuid)
      order by r.created_at desc limit 100`);
    const opts = await optionsOf((rows.rows as { id: string; kind: Kind }[]).filter((r) => r.kind === 'poll').map((r) => r.id));
    for (const r of rows.rows as { id: string; kind: Kind; title: string; description: string; event_date: string | null; deadline: string | null; closed: boolean; answer: 'yes' | 'no' | null; option_id: string | null }[]) {
      out.push({ requestId: r.id, kind: r.kind, title: r.title, description: r.description, eventDate: r.event_date, deadline: r.deadline, open: isOpen({ closed: r.closed, deadline: r.deadline }, today), studentId: k.id, studentName: k.name, answer: r.answer, optionId: r.option_id, options: opts.get(r.id) ?? null,
        change: pendBy.get(r.id) ? { id: pendBy.get(r.id)!.id, proposed: pendBy.get(r.id)!.proposedAnswer, reason: pendBy.get(r.id)!.reason } : null });
    }
  }
  return out;
}

// Visão da gestão: pedidos com totais.
export async function listForStaff(actor: Actor) {
  if (!isStaff(actor, 'read')) throw new ForbiddenError();
  const rows = await db().select().from(schema.consentRequests).orderBy(desc(schema.consentRequests.createdAt)).limit(100);
  const out = [];
  for (const r of rows) {
    const [tot] = (await db().execute(sql`select count(*)::int as n from (${targetsSql(r.classId)}) t`)).rows as { n: number }[];
    const ans = await db().select({ a: schema.consentResponses.answer, n: sql<number>`count(*)::int` }).from(schema.consentResponses)
      .where(eq(schema.consentResponses.requestId, r.id)).groupBy(schema.consentResponses.answer);
    const yes = ans.find((x) => x.a === 'yes')?.n ?? 0, no = ans.find((x) => x.a === 'no')?.n ?? 0;
    let choices: { id: string; label: string; n: number }[] | null = null;
    if (r.kind === 'poll') {
      const per = await db().select({ o: schema.consentResponses.optionId, n: sql<number>`count(*)::int` }).from(schema.consentResponses)
        .where(eq(schema.consentResponses.requestId, r.id)).groupBy(schema.consentResponses.optionId);
      choices = ((await optionsOf([r.id])).get(r.id) ?? []).map((o) => ({ ...o, n: per.find((x) => x.o === o.id)?.n ?? 0 }));
    }
    const answered = choices ? choices.reduce((a, c) => a + c.n, 0) : yes + no;
    out.push({ ...r, open: isOpen(r), total: tot!.n, yes, no, choices, pending: Math.max(0, tot!.n - answered) });
  }
  return out;
}

export async function detail(actor: Actor, id: string) {
  if (!isStaff(actor, 'read')) throw new ForbiddenError();
  requireUuid(id, 'Autorização');
  const [r] = await db().select().from(schema.consentRequests).where(eq(schema.consentRequests.id, id));
  if (!r) throw new NotFoundError('Autorização não encontrada.');
  const students = (await db().execute(sql`
    select s.id, s.full_name as name, p.answer, p.option_id, po.label as option_label, p.answered_at, u.display_name as answered_by,
      ch.id as change_id, ch.status as change_status, ch.proposed_answer as change_to, ch.requested_at as change_requested_at, ch.decided_at as change_decided_at, ch.requester_role as change_role,
      (select c.name from class_students cs join classes c on c.id = cs.class_id where cs.student_id = s.id order by c.school_year desc limit 1) as class_name
    from students s
    left join consent_responses p on p.student_id = s.id and p.request_id = ${id}::uuid
    left join consent_options po on po.id = p.option_id
    left join users u on u.id = p.answered_by
    left join lateral (select c.id, c.status, c.proposed_answer, c.requested_at, c.decided_at,
        (select r.name from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = c.requested_by order by r.name limit 1) as requester_role
      from consent_response_changes c where c.request_id = ${id}::uuid and c.student_id = s.id order by c.requested_at desc limit 1) ch on true
    where s.id in (${targetsSql(r.classId)}) order by s.full_name`)).rows as { id: string; name: string; answer: 'yes' | 'no' | null; option_id: string | null; option_label: string | null; answered_at: Date | null; answered_by: string | null; class_name: string | null; change_id: string | null; change_status: 'pending' | 'confirmed' | 'declined' | null; change_to: 'yes' | 'no' | null; change_requested_at: Date | null; change_decided_at: Date | null; change_role: string | null }[];
  const options = r.kind === 'poll' ? ((await optionsOf([r.id])).get(r.id) ?? []) : null;
  return { request: { ...r, open: isOpen(r) }, options, students };
}

// Exclui o pedido e todas as respostas (cascata). Fica na auditoria com o título e as contagens.
export async function remove(actor: Actor, id: string) {
  if (!isStaff(actor, 'write')) throw new ForbiddenError('Só a secretaria, a coordenação, a direção e a administração excluem autorizações.');
  requireUuid(id, 'Autorização');
  await tx(async (t) => {
    const [r] = await t.select().from(schema.consentRequests).where(eq(schema.consentRequests.id, id));
    if (!r) throw new NotFoundError('Autorização não encontrada.');
    const [n] = await t.select({ n: sql<number>`count(*)::int` }).from(schema.consentResponses).where(eq(schema.consentResponses.requestId, id));
    await t.delete(schema.consentRequests).where(eq(schema.consentRequests.id, id));
    await audit({ actorUserId: actor.id, action: 'consent.deleted', entityType: 'consent_request', entityId: id, before: { kind: r.kind, title: r.title, classId: r.classId, responses: n?.n ?? 0 }, ip: actor.ip }, t);
  });
}

const fmtDate = (d: Date | null) => (d ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(d) : '');
const ANSWER_LABEL = { yes: 'Autoriza', no: 'Não autoriza' } as const;

// Planilha das respostas de um pedido já encerrado (por prazo ou manualmente).
export async function exportXlsx(actor: Actor, id: string): Promise<{ file: Buffer; name: string }> {
  const d = await detail(actor, id); // confere o acesso
  if (d.request.open) throw new ValidationError(d.request.kind === 'poll' ? 'A planilha só fica disponível depois que a enquete for encerrada.' : 'A planilha só fica disponível depois que a autorização for encerrada.');
  const rows = [['NOME DO ALUNO', 'TURMA', 'NOME DO RESPONSÁVEL', 'DATA DA ÚLTIMA RESPOSTA', 'RESPOSTA'],
    ...d.students.map((s) => [s.name, s.class_name ?? '', s.answered_by ?? '', fmtDate(s.answered_at ? new Date(s.answered_at) : null), s.option_label ?? (s.answer ? ANSWER_LABEL[s.answer] : 'Sem resposta')])];
  await audit({ actorUserId: actor.id, action: 'consent.exported', entityType: 'consent_request', entityId: id, after: { rows: d.students.length }, ip: actor.ip });
  const slug = d.request.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'autorizacao';
  return { file: buildXlsx('Respostas', rows, [36, 18, 32, 26, 16]), name: `${d.request.kind === 'poll' ? 'enquete' : 'autorizacao'}-${slug}.xlsx` };
}

// ------------------------------------------------------- correção de resposta (direção) com confirmação do responsável

// Só a direção e a administração corrigem respostas de autorizações já encerradas.
export const canCorrect = (actor: Actor) => isStaff(actor, 'write') && actor.subject.roles.some((r) => r === 'director' || r === 'school_admin');

// Pede a alteração (ou o registro, se não havia resposta). A resposta só muda quando o responsável confirma;
// até lá vale a anterior. O responsável é avisado (aviso genérico) e tudo fica na auditoria.
export async function requestChange(actor: Actor, requestId: string, studentId: string, answerRaw: string, reasonRaw: string) {
  if (!canCorrect(actor)) throw new ForbiddenError('Só a direção e a administração corrigem respostas de autorizações.');
  requireUuid(requestId, 'Autorização');
  requireUuid(studentId, 'Aluno');
  if (answerRaw !== 'yes' && answerRaw !== 'no') throw new ValidationError('Escolha a resposta (Autoriza ou Não autoriza).');
  const reason = clean(reasonRaw);
  if (reason.length < 3 || reason.length > 300) throw new ValidationError('Informe o motivo da alteração (3 a 300 caracteres).');
  const [req] = await db().select().from(schema.consentRequests).where(eq(schema.consentRequests.id, requestId));
  if (!req) throw new NotFoundError('Autorização não encontrada.');
  if (req.kind === 'poll') throw new ValidationError('Enquetes não têm correção de resposta: a família muda a própria resposta até o encerramento.');
  if (isOpen(req)) throw new ValidationError('Enquanto a autorização está aberta, o responsável responde sozinho. Encerre-a antes de corrigir respostas.');
  if (!(await appliesTo(studentId, req))) throw new NotFoundError('Este aluno não faz parte da autorização.');
  const [cur] = await db().select({ answer: schema.consentResponses.answer }).from(schema.consentResponses)
    .where(and(eq(schema.consentResponses.requestId, requestId), eq(schema.consentResponses.studentId, studentId)));
  if (cur?.answer === answerRaw) throw new ValidationError('Esta já é a resposta registrada.');
  const g = await db().execute(sql`
    select distinct g.user_id as id from student_guardians sg join guardians g on g.id = sg.guardian_id join users u on u.id = g.user_id
    where sg.student_id = ${studentId}::uuid and g.user_id is not null and u.status = 'active'`);
  const userIds = (g.rows as { id: string }[]).map((x) => x.id);
  if (userIds.length === 0) throw new ValidationError('Este aluno não tem responsável com acesso ao aplicativo para confirmar a alteração.');
  await tx(async (t) => {
    const [c] = await t.insert(schema.consentResponseChanges).values({
      schoolId: actor.subject.schoolId, requestId, studentId, previousAnswer: cur?.answer ?? null, proposedAnswer: answerRaw, reason, requestedBy: actor.id,
    }).returning({ id: schema.consentResponseChanges.id }).catch((e: unknown) => {
      const code = (e as { code?: string; cause?: { code?: string } })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
      if (code === '23505') throw new ValidationError('Já há uma alteração aguardando a confirmação do responsável.');
      throw e;
    });
    await t.insert(schema.notifications).values(userIds.map((userId) => ({ schoolId: actor.subject.schoolId, userId, kind: 'consent' as const, entityId: requestId })));
    await emit(t, actor.subject.schoolId, 'consent.created', { userIds });
    await audit({ actorUserId: actor.id, action: 'consent.change_requested', entityType: 'consent_request', entityId: requestId, studentId,
      before: { answer: cur?.answer ?? null }, after: { proposed: answerRaw, reason, changeId: c!.id }, ip: actor.ip }, t);
  });
}

// O responsável confirma ou recusa. Confirmar grava a resposta (em nome do responsável) mesmo com o pedido encerrado.
export async function decideChange(actor: Actor, changeId: string, confirm: boolean) {
  requireUuid(changeId, 'Alteração');
  const [ch] = await db().select().from(schema.consentResponseChanges).where(eq(schema.consentResponseChanges.id, changeId));
  if (!ch || ch.status !== 'pending') throw new NotFoundError('Alteração não encontrada ou já decidida.');
  const s = await loadStudentRef(ch.studentId);
  if (!allowed(actor, 'write', 'authorizations', { studentId: s.id, classId: s.classId }) || isStaff(actor, 'write')) throw new ForbiddenError('Só o responsável do aluno confirma esta alteração.');
  await tx(async (t) => {
    const done = await t.update(schema.consentResponseChanges)
      .set({ status: confirm ? 'confirmed' : 'declined', decidedBy: actor.id, decidedAt: new Date() })
      .where(and(eq(schema.consentResponseChanges.id, changeId), eq(schema.consentResponseChanges.status, 'pending')))
      .returning({ id: schema.consentResponseChanges.id });
    if (done.length === 0) throw new NotFoundError('Alteração já decidida.');
    if (confirm) {
      await t.execute(sql`select set_config('app.consent_override', 'on', true)`);
      const [cur] = await t.select().from(schema.consentResponses).where(and(eq(schema.consentResponses.requestId, ch.requestId), eq(schema.consentResponses.studentId, ch.studentId)));
      if (cur) await t.update(schema.consentResponses).set({ answer: ch.proposedAnswer, answeredBy: actor.id }).where(eq(schema.consentResponses.id, cur.id));
      else await t.insert(schema.consentResponses).values({ schoolId: actor.subject.schoolId, requestId: ch.requestId, studentId: ch.studentId, answer: ch.proposedAnswer, answeredBy: actor.id });
    }
    await audit({ actorUserId: actor.id, action: confirm ? 'consent.change_confirmed' : 'consent.change_declined', entityType: 'consent_request', entityId: ch.requestId, studentId: ch.studentId,
      before: { answer: ch.previousAnswer }, after: { answer: confirm ? ch.proposedAnswer : ch.previousAnswer, changeId }, ip: actor.ip }, t);
  });
}
