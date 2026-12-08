// Rotina diária contra o PostgreSQL: trava de presença (serviço e banco), permissões por categoria, apagar e auditoria.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { schoolToday, addDays } from '../packages/core/src/dates.ts';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID e DATABASE_URL' : false;
process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH ??= '/messenger';
process.env.DISABLE_WORKER = '1';

const tag = `rot${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2040 + (Date.now() % 9);
const today = schoolToday();

type Mod<T> = T extends Promise<infer U> ? U : never;
let R: Mod<typeof import('../apps/web/src/lib/services/routine.ts')>;
let A: Mod<typeof import('../apps/web/src/lib/services/attendance.ts')>;
let C: Mod<typeof import('../apps/web/src/lib/services/context.ts')>;
let S: Mod<typeof import('../apps/web/src/lib/services/subject.ts')>;
let owner: pg.Client;
let originalSecurity: unknown;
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
const meal = { meal: 'lunch', amount: 'all' };

before(async () => {
  if (skip) return;
  [R, A, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/routine.ts'), import('../apps/web/src/lib/services/attendance.ts'),
    import('../apps/web/src/lib/services/context.ts'), import('../apps/web/src/lib/services/subject.ts'),
  ]);
  owner = new pg.Client();
  await owner.connect();
  originalSecurity = (await owner.query(`SELECT security FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0]?.security;
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}' WHERE school_id = $1`, [SCHOOL]);
  ids.c1 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C1 ${tag}`, YEAR]);
  ids.c2 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C2 ${tag}`, YEAR]);
  for (const [k, name, cls] of [['sA', 'Ana', 'c1'], ['sB', 'Bia', 'c2'], ['sC', 'Caio', 'c1']] as const) {
    ids[k] = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `${name} ${tag}`]);
    await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3)`, [SCHOOL, ids[cls], ids[k]]);
  }
  for (const [n, r] of [['admin', 'school_admin'], ['coord', 'coordinator'], ['prof1', 'teacher'], ['prof2', 'teacher'], ['cozinha', 'kitchen'], ['mae', 'guardian'], ['paiB', 'guardian']] as const) await user(n, r);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.prof1, ids.c2, ids.prof2]);
  for (const [n, st] of [['mae', ids.sA], ['paiB', ids.sB]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[n], n, mail(`g${n}`)]);
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, st, g]);
  }
  for (const n of ['admin', 'coord', 'prof1', 'prof2', 'cozinha', 'mae', 'paiB']) actors[n] = (await S.loadUser(ids[n]!))!;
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
  await owner.query('COMMIT');
  await owner.query(`UPDATE school_settings SET security = $2 WHERE school_id = $1`, [SCHOOL, JSON.stringify(originalSecurity)]);
  await owner.end();
  const { pool } = await import('../apps/web/src/lib/db.ts');
  await pool().end();
});

test('sem presença registrada ou com ausência: serviço recusa com mensagem clara', { skip }, async () => {
  await rejects(() => R.addEntry(act('prof1'), ids.sA!, 'meal', meal), C.ValidationError, /Registre a presença/);
  await A.setAttendance(act('prof1'), { studentId: ids.sC!, date: today, status: 'absent' });
  await rejects(() => R.addEntry(act('prof1'), ids.sC!, 'meal', meal), C.ValidationError, /ausente/);
});

test('banco recusa inserção direta sem presença (defesa em profundidade)', { skip }, async () => {
  await assert.rejects(
    owner.query(`INSERT INTO routine_entries (school_id, student_id, record_date, category, data, created_by) VALUES ($1, $2, $3, 'note', '{"text":"x"}', $4)`, [SCHOOL, ids.sB, today, ids.prof2]),
    /presença não registrada/);
});

test('com presença: lançar, validar dados, permissões por turma e categoria', { skip }, async () => {
  await A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today, status: 'present' });
  const id = await R.addEntry(act('prof1'), ids.sA!, 'meal', meal);
  assert.ok(id);
  await R.addEntry(act('prof1'), ids.sA!, 'sleep', { from: '13:00', to: '14:00' });
  await rejects(() => R.addEntry(act('prof1'), ids.sA!, 'meal', { meal: 'lunch' }), C.ValidationError);
  await rejects(() => R.addEntry(act('prof1'), ids.sA!, 'xyz', {}), C.ValidationError);
  await rejects(() => R.addEntry(act('prof2'), ids.sA!, 'meal', meal), C.ForbiddenError); // outra turma
  await rejects(() => R.addEntry(act('mae'), ids.sA!, 'note', { text: 'oi' }), C.ForbiddenError);
  await rejects(() => R.addEntry(act('cozinha'), ids.sA!, 'meal', meal), C.ForbiddenError);
  const day = await R.listDay(act('prof1'), ids.sA!, today);
  assert.equal(day.entries.length, 2);
  assert.ok(day.writable.includes('meal'));
  assert.ok(day.entries.every((e) => e.canDelete));
  await rejects(() => R.listDay(act('prof2'), ids.sA!, today), C.ForbiddenError);
  await rejects(() => R.listDay(act('paiB'), ids.sA!, today), C.ForbiddenError); // responsável de outro aluno
  const fam = await R.listDay(act('mae'), ids.sA!, today);
  assert.ok(fam.entries.length >= 1);
  assert.equal(fam.writable.length, 0);
  assert.ok(fam.entries.every((e) => !e.canDelete));
  await rejects(() => R.listDay(act('mae'), ids.sA!, '2020-13-45'), C.ValidationError);
});

test('apagar: autor no mesmo dia ou administração; auditoria', { skip }, async () => {
  const id = await R.addEntry(act('prof1'), ids.sA!, 'note', { text: 'brincou bastante' });
  await rejects(() => R.deleteEntry(act('prof2'), id), C.ForbiddenError);
  await rejects(() => R.deleteEntry(act('mae'), id), C.ForbiddenError);
  await R.deleteEntry(act('prof1'), id);
  await rejects(() => R.deleteEntry(act('prof1'), id), C.NotFoundError);
  const a = (await owner.query(`SELECT action FROM audit_log WHERE student_id = $1 AND action LIKE 'routine.%' ORDER BY id`, [ids.sA])).rows.map((r) => r.action);
  assert.ok(a.includes('routine.created') && a.includes('routine.deleted'));
});

test('trava: presente→ausente com rotina é bloqueado; coordenação desfaz com justificativa', { skip }, async () => {
  await rejects(() => A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today, status: 'absent' }), C.ValidationError, /registros do dia/);
  await assert.rejects(owner.query(`UPDATE attendance_records SET status = 'absent' WHERE student_id = $1 AND record_date = $2`, [ids.sA, today]), /presença com registros do dia/);
  await A.setAttendance(act('admin'), { studentId: ids.sA!, date: today, status: 'absent', justification: 'Registro lançado por engano' });
  assert.equal((await owner.query(`SELECT status FROM attendance_records WHERE student_id = $1 AND record_date = $2`, [ids.sA, today])).rows[0].status, 'absent');
});

test('sem presença não há rotina em dia passado', { skip }, async () => {
  await assert.rejects(
    owner.query(`INSERT INTO routine_entries (school_id, student_id, record_date, category, data, created_by) VALUES ($1, $2, $3, 'note', '{"text":"x"}', $4)`, [SCHOOL, ids.sB, addDays(today, -3), ids.prof2]),
    /presença não registrada/);
});

test('visão da turma: contagens e presença; sem acesso a outra turma', { skip }, async () => {
  const ov = await R.classOverview(act('prof2'), ids.c2!, today);
  assert.equal(ov.students.length, 1);
  await rejects(() => R.classOverview(act('prof2'), ids.c1!, today), C.ForbiddenError);
  assert.ok((await R.classesForRoutine(act('prof2'))).some((c) => c.id === ids.c2));
});
