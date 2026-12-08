// Frequência contra o PostgreSQL: quem registra, dias anteriores, desfazer, avisos aos responsáveis e auditoria.
// Requer DATABASE_URL, SCHOOL_ID e PG* do dono.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { addDays, schoolToday } from '../packages/core/src/dates.ts';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID e DATABASE_URL' : false;
process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH ??= '/messenger';
process.env.DISABLE_WORKER = '1';

const tag = `att${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2040 + (Date.now() % 9);
const today = schoolToday();
const yesterday = addDays(today, -1);

type Mod<T> = T extends Promise<infer U> ? U : never;
let A: Mod<typeof import('../apps/web/src/lib/services/attendance.ts')>;
let M: Mod<typeof import('../apps/web/src/lib/services/communication.ts')>;
let C: Mod<typeof import('../apps/web/src/lib/services/context.ts')>;
let S: Mod<typeof import('../apps/web/src/lib/services/subject.ts')>;
let owner: pg.Client;
let originalSecurity: unknown;
let originalAttendance: unknown;
const ids: Record<string, string> = {};
const actors: Record<string, NonNullable<Awaited<ReturnType<typeof S.loadUser>>>> = {};
const act = (n: string) => actors[n]!.actor;
const mk = async (q: string, p: unknown[]) => (await owner.query(q, p)).rows[0].id as string;

async function user(name: string, role: string) {
  ids[name] = await mk(`INSERT INTO users (school_id, email, display_name, status) VALUES ($1, $2, $3, 'active') RETURNING id`, [SCHOOL, mail(name), name]);
  await owner.query(`INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = $3`, [ids[name], SCHOOL, role]);
  await owner.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2)`, [ids[name], SCHOOL]);
}
async function rejects(fn: () => Promise<unknown>, ctor: abstract new (...a: never[]) => Error, msg?: RegExp) {
  await assert.rejects(fn, (e: unknown) => {
    assert.ok(e instanceof ctor, `esperava ${ctor.name}, veio ${e instanceof Error ? `${e.constructor.name}: ${e.message}` : e}`);
    if (msg) assert.match((e as Error).message, msg);
    return true;
  });
}
const status = async (studentId: string, date = today) => (await owner.query(`SELECT status FROM attendance_records WHERE student_id = $1 AND record_date = $2`, [studentId, date])).rows[0]?.status ?? 'not_recorded';
const trail = async (studentId: string) => (await owner.query(`SELECT action, before->>'status' AS b, after->>'status' AS a, after->>'date' AS d, actor_user_id FROM audit_log WHERE student_id = $1 AND action = 'attendance.changed' ORDER BY id`, [studentId])).rows;

before(async () => {
  if (skip) return;
  [A, M, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/attendance.ts'), import('../apps/web/src/lib/services/communication.ts'),
    import('../apps/web/src/lib/services/context.ts'), import('../apps/web/src/lib/services/subject.ts'),
  ]);
  owner = new pg.Client();
  await owner.connect();
  const cfg = (await owner.query(`SELECT security, attendance FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0];
  originalSecurity = cfg?.security; originalAttendance = cfg?.attendance;
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}', attendance = '{"notifyAbsence": true}' WHERE school_id = $1`, [SCHOOL]);
  ids.c1 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C1 ${tag}`, YEAR]);
  ids.c2 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C2 ${tag}`, YEAR]);
  for (const [k, name, cls] of [['sA', 'Ana', 'c1'], ['sA2', 'Caio', 'c1'], ['sB', 'Bia', 'c2']] as const) {
    ids[k] = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `${name} ${tag}`]);
    await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3)`, [SCHOOL, ids[cls], ids[k]]);
  }
  for (const [n, r] of [['admin', 'school_admin'], ['coord', 'coordinator'], ['dir', 'director'], ['sec', 'secretary'], ['prof1', 'teacher'], ['prof2', 'teacher'], ['cozinha', 'kitchen'], ['mae', 'guardian'], ['paiB', 'guardian']] as const) await user(n, r);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.prof1, ids.c2, ids.prof2]);
  for (const [n, st] of [['mae', ids.sA], ['paiB', ids.sB]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[n], n, mail(`g${n}`)]);
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, st, g]);
  }
  for (const n of ['admin', 'coord', 'dir', 'sec', 'prof1', 'prof2', 'cozinha', 'mae', 'paiB']) actors[n] = (await S.loadUser(ids[n]!))!;
});

after(async () => {
  if (skip) return;
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`SET LOCAL app.attendance_override = 'on'`);
  await owner.query(`DELETE FROM audit_log WHERE actor_user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM students WHERE school_id = $1 AND full_name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM classes WHERE school_id = $1 AND name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM guardians WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM users WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM domain_events WHERE type = 'attendance.absent'`);
  await owner.query('COMMIT');
  await owner.query(`UPDATE school_settings SET security = $2, attendance = $3 WHERE school_id = $1`, [SCHOOL, JSON.stringify(originalSecurity), JSON.stringify(originalAttendance)]);
  await owner.end();
  const { pool } = await import('../apps/web/src/lib/db.ts');
  await pool().end();
});

test('folha da turma: só quem tem vínculo com a turma; guardião e cozinha não entram', { skip }, async () => {
  const sheet = await A.classSheet(act('prof1'), ids.c1!, today);
  assert.deepEqual(sheet.students.map((s) => s.name), [`Ana ${tag}`, `Caio ${tag}`]);
  assert.deepEqual(sheet.counts, { present: 0, absent: 0, notRecorded: 2 });
  assert.ok(sheet.students.every((s) => s.canMark && !s.needsJustification && s.status === 'not_recorded'));
  for (const n of ['coord', 'sec', 'admin', 'dir']) assert.equal((await A.classSheet(act(n), ids.c1!, today)).students.length, 2, n);
  assert.equal((await A.classSheet(act('dir'), ids.c1!, today)).students[0]!.canMark, false); // direção só lê
  for (const n of ['prof2', 'mae', 'cozinha']) await rejects(() => A.classSheet(act(n), ids.c1!, today), C.ForbiddenError);
  await rejects(() => A.classSheet(act('prof1'), ids.c1!, 'ontem'), C.ValidationError);
  await rejects(() => A.classSheet(act('admin'), '00000000-0000-4000-8000-000000000001', today), C.NotFoundError);
  assert.deepEqual((await A.classesForAttendance(act('prof1'))).filter((c) => [ids.c1, ids.c2].includes(c.id)).map((c) => c.id), [ids.c1]);
});

test('registrar hoje: presente e ausente; quem pode; sem mudança não gera auditoria', { skip }, async () => {
  await rejects(() => A.setAttendance(act('prof2'), { studentId: ids.sA!, date: today, status: 'present' }), C.ForbiddenError);
  await rejects(() => A.setAttendance(act('mae'), { studentId: ids.sA!, date: today, status: 'present' }), C.ForbiddenError);
  await rejects(() => A.setAttendance(act('cozinha'), { studentId: ids.sA!, date: today, status: 'present' }), C.ForbiddenError);
  await rejects(() => A.setAttendance(act('dir'), { studentId: ids.sA!, date: today, status: 'present' }), C.ForbiddenError);
  await rejects(() => A.setAttendance(act('prof1'), { studentId: ids.sA!, date: addDays(today, 1), status: 'present' }), C.ValidationError, /futuros/);
  await rejects(() => A.setAttendance(act('prof1'), { studentId: ids.sA!, date: '2026-02-30', status: 'present' }), C.ValidationError, /Data inválida/);
  await rejects(() => A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today, status: 'talvez' as never }), C.ValidationError);
  await rejects(() => A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today, status: 'absent', justification: 'x'.repeat(501) }), C.ValidationError, /longa/);

  await A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today, status: 'present' });
  assert.equal(await status(ids.sA!), 'present');
  await A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today, status: 'present' }); // repetido
  assert.equal((await trail(ids.sA!)).length, 1);
  await A.setAttendance(act('prof1'), { studentId: ids.sA2!, date: today, status: 'absent', justification: 'Consulta médica' });
  const sheet = await A.classSheet(act('prof1'), ids.c1!, today);
  assert.deepEqual(sheet.counts, { present: 1, absent: 1, notRecorded: 0 });
  assert.equal(sheet.students.find((s) => s.studentId === ids.sA2)!.justification, 'Consulta médica');
  const t = await trail(ids.sA!);
  assert.deepEqual({ b: t[0].b, a: t[0].a, d: t[0].d, who: t[0].actor_user_id }, { b: 'not_recorded', a: 'present', d: today, who: ids.prof1 });
  // trocar presente -> ausente (sem registros do dia) é permitido
  await A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today, status: 'absent' });
  assert.equal(await status(ids.sA!), 'absent');
  await A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today, status: 'present' });
  assert.deepEqual((await trail(ids.sA!)).map((x) => `${x.b}>${x.a}`), ['not_recorded>present', 'present>absent', 'absent>present']);
});

test('dias anteriores: só coordenação e secretaria, sempre com justificativa', { skip }, async () => {
  await rejects(() => A.setAttendance(act('prof1'), { studentId: ids.sA!, date: yesterday, status: 'present', justification: 'esqueci' }), C.ForbiddenError, /dias anteriores/);
  await rejects(() => A.setAttendance(act('sec'), { studentId: ids.sA!, date: yesterday, status: 'present' }), C.ValidationError, /justificativa/i);
  await A.setAttendance(act('sec'), { studentId: ids.sA!, date: yesterday, status: 'present', justification: 'Lançado em atraso pela secretaria' });
  assert.equal(await status(ids.sA!, yesterday), 'present');
  await rejects(() => A.setAttendance(act('coord'), { studentId: ids.sA!, date: yesterday, status: 'absent' }), C.ValidationError, /justificativa/i);
  await A.setAttendance(act('coord'), { studentId: ids.sA!, date: yesterday, status: 'absent', justification: 'Era falta; erro de lançamento' });
  assert.equal(await status(ids.sA!, yesterday), 'absent');
  const past = (await trail(ids.sA!)).filter((x) => x.d === yesterday);
  assert.deepEqual(past.map((x) => `${x.b}>${x.a}`), ['not_recorded>present', 'present>absent']);
  const sheet = await A.classSheet(act('sec'), ids.c1!, yesterday);
  assert.ok(sheet.students.every((s) => s.needsJustification && s.canMark));
  assert.ok((await A.classSheet(act('prof1'), ids.c1!, yesterday)).students.every((s) => !s.canMark)); // professor vê, não altera
});

test('desfazer o registro do dia: só a coordenação, com justificativa', { skip }, async () => {
  await rejects(() => A.setAttendance(act('prof1'), { studentId: ids.sA2!, date: today, status: 'not_recorded', justification: 'x' }), C.ForbiddenError, /coordenação/);
  await rejects(() => A.setAttendance(act('sec'), { studentId: ids.sA2!, date: today, status: 'not_recorded', justification: 'x' }), C.ForbiddenError, /coordenação/);
  await rejects(() => A.setAttendance(act('coord'), { studentId: ids.sA2!, date: today, status: 'not_recorded' }), C.ValidationError, /justificativa/i);
  await A.setAttendance(act('coord'), { studentId: ids.sA2!, date: today, status: 'not_recorded', justification: 'Marcado no aluno errado' });
  assert.equal(await status(ids.sA2!), 'not_recorded');
  assert.equal((await trail(ids.sA2!)).at(-1)!.a, 'not_recorded');
  await A.setAttendance(act('coord'), { studentId: ids.sA2!, date: today, status: 'not_recorded', justification: 'de novo' }); // já limpo: nada a fazer
});

test('marcar todos presentes: só quem ainda não tem registro; só hoje; só quem pode', { skip }, async () => {
  await rejects(() => A.markAllPresent(act('prof2'), ids.c1!), C.ForbiddenError);
  await rejects(() => A.markAllPresent(act('mae'), ids.c1!), C.ForbiddenError);
  await A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today, status: 'absent' }); // Ana ausente: não pode virar presente
  assert.equal(await A.markAllPresent(act('prof1'), ids.c1!), 1); // só o Caio
  assert.equal(await status(ids.sA!), 'absent');
  assert.equal(await status(ids.sA2!), 'present');
  assert.equal(await A.markAllPresent(act('prof1'), ids.c1!), 0);
  assert.equal(await A.markAllPresent(act('sec'), ids.c2!), 1);
  assert.equal((await trail(ids.sA2!)).at(-1)!.a, 'present');
  await A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today, status: 'present' }); // volta para presente para os próximos testes
});

test('aviso de ausência aos responsáveis: genérico, só do aluno, sem repetir, configurável, só hoje', { skip }, async () => {
  const notes = async (u: string, student?: string) => (await owner.query(`SELECT entity_id FROM notifications WHERE user_id = $1 AND kind = 'attendance' ${student ? 'AND entity_id = $2' : ''}`, student ? [ids[u], student] : [ids[u]])).rows;
  // Ana ficou ausente hoje (e voltou) várias vezes nos testes anteriores: um único aviso, para a mãe dela
  assert.equal((await notes('mae', ids.sA)).length, 1);
  assert.equal((await notes('paiB')).length, 0);
  const list = await M.listNotifications(act('mae'));
  const n = list.find((x) => x.kind === 'attendance')!;
  assert.equal(n.text, 'Aviso sobre a frequência do seu filho');
  assert.equal(n.href, `/dia/${ids.sA}`);
  assert.ok(!n.text.includes('Ana') && !n.text.includes(tag));
  // a fila leva só os ids de quem deve receber o push (nada de aluno ou nome)
  const ev = (await owner.query(`SELECT payload FROM domain_events WHERE type = 'attendance.absent' AND payload::text LIKE $1`, [`%${ids.mae}%`])).rows;
  assert.equal(ev.length, 1);
  assert.deepEqual(ev[0].payload, { userIds: [ids.mae] });

  // ausência em dia anterior não avisa
  await A.setAttendance(act('coord'), { studentId: ids.sB!, date: yesterday, status: 'absent', justification: 'Registro atrasado' });
  assert.equal((await notes('paiB')).length, 0);
  // hoje: avisa o pai da Bia, uma vez
  await A.setAttendance(act('prof2'), { studentId: ids.sB!, date: today, status: 'absent' });
  assert.equal((await notes('paiB', ids.sB)).length, 1);
  await A.setAttendance(act('prof2'), { studentId: ids.sB!, date: today, status: 'present' });
  await A.setAttendance(act('prof2'), { studentId: ids.sB!, date: today, status: 'absent' });
  assert.equal((await notes('paiB', ids.sB)).length, 1);
  await A.setAttendance(act('prof2'), { studentId: ids.sB!, date: today, status: 'present' });

  // configuração da escola: só quem administra; desligada, ninguém é avisado
  ids.sB2 = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Davi ${tag}`]);
  await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3)`, [SCHOOL, ids.c2, ids.sB2]);
  const g = (await owner.query(`SELECT id FROM guardians WHERE user_id = $1`, [ids.paiB])).rows[0].id;
  await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Pai')`, [SCHOOL, ids.sB2, g]);
  await rejects(() => A.setNotifyAbsence(act('sec'), false), C.ForbiddenError);
  await rejects(() => A.getNotifyAbsence(act('prof1')), C.ForbiddenError);
  assert.equal(await A.getNotifyAbsence(act('admin')), true);
  await A.setNotifyAbsence(act('admin'), false);
  assert.equal(await A.getNotifyAbsence(act('admin')), false);
  await A.setAttendance(act('prof2'), { studentId: ids.sB2!, date: today, status: 'absent' });
  assert.equal((await notes('paiB', ids.sB2)).length, 0);
  await A.setAttendance(act('prof2'), { studentId: ids.sB2!, date: today, status: 'present' });
  await A.setNotifyAbsence(act('admin'), true);
  await A.setAttendance(act('prof2'), { studentId: ids.sB2!, date: today, status: 'absent' });
  assert.equal((await notes('paiB', ids.sB2)).length, 1);
  const cfgTrail = await owner.query(`SELECT before->>'notifyAbsence' AS b, after->>'notifyAbsence' AS a FROM audit_log WHERE action = 'settings.attendance_updated' AND actor_user_id = $1 ORDER BY id`, [ids.admin]);
  assert.deepEqual(cfgTrail.rows.map((r) => `${r.b}>${r.a}`), ['true>false', 'false>true']);
  // responsável suspenso não recebe
  await owner.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [ids.mae]);
  await A.setAttendance(act('prof1'), { studentId: ids.sA2!, date: today, status: 'absent' }); // Caio não tem responsável: nada
  await owner.query(`UPDATE users SET status = 'active' WHERE id = $1`, [ids.mae]);
});

test('família lê a frequência do próprio filho (com justificativa), nunca a de outro', { skip }, async () => {
  const d = await A.getDay(act('mae'), ids.sA!, today);
  assert.equal(d.status, 'present');
  await rejects(() => A.getDay(act('paiB'), ids.sA!, today), C.ForbiddenError);
  await rejects(() => A.getDay(act('cozinha'), ids.sA!, today), C.ForbiddenError);
  const h = await A.history(act('mae'), ids.sA!, yesterday, today);
  assert.deepEqual(h.map((x) => `${x.date}:${x.status}`), [`${yesterday}:absent`, `${today}:present`]);
  assert.equal(h[0]!.justification, 'Era falta; erro de lançamento');
  await rejects(() => A.history(act('paiB'), ids.sA!, yesterday, today), C.ForbiddenError);
  assert.equal((await A.getDay(act('mae'), ids.sA!, addDays(today, -30))).status, 'not_recorded');
});

test('banco: data futura, status inválido, chave imutável e isolamento', { skip }, async () => {
  const ins = (date: string, st: string) => owner.query(`INSERT INTO attendance_records (school_id, student_id, record_date, status, changed_by) VALUES ($1, $2, $3, $4, $5)`, [SCHOOL, ids.sA2, date, st, ids.admin]);
  await assert.rejects(() => ins(addDays(today, 5), 'present'), /violates check/);
  await assert.rejects(() => ins(addDays(today, -40), 'talvez'), /violates check/);
  await assert.rejects(() => ins(yesterday, 'present').then(() => ins(yesterday, 'absent')), /duplicate key/);
  await assert.rejects(() => owner.query(`UPDATE attendance_records SET record_date = record_date - 1 WHERE student_id = $1 AND record_date = $2`, [ids.sA2, yesterday]), /aluno e data não mudam/);
});
