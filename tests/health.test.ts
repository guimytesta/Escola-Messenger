// Alertas de saúde contra o PostgreSQL: quem vê, quem informa, quem valida, cozinha só vê alertas, auditoria.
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

const tag = `hlt${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2040 + (Date.now() % 9);
const today = schoolToday();

type Mod<T> = T extends Promise<infer U> ? U : never;
let H: Mod<typeof import('../apps/web/src/lib/services/health.ts')>;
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
before(async () => {
  if (skip) return;
  [H, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/health.ts'),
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
  for (const [n, r] of [['admin', 'school_admin'], ['enf', 'nurse'], ['prof1', 'teacher'], ['prof2', 'teacher'], ['cozinha', 'kitchen'], ['mae', 'guardian'], ['paiB', 'guardian'], ['avo', 'guardian']] as const) await user(n, r);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.prof1, ids.c2, ids.prof2]);
  for (const [n, st] of [['mae', ids.sA], ['paiB', ids.sB], ['avo', ids.sA]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[n], n, mail(`g${n}`)]);
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, st, g]);
    if (n !== 'avo') await owner.query(`UPDATE student_guardians SET permissions = ARRAY['view_health'] WHERE student_id = $1 AND guardian_id = $2`, [st, g]);
  }
  for (const n of ['admin', 'enf', 'prof1', 'prof2', 'cozinha', 'mae', 'paiB', 'avo']) actors[n] = (await S.loadUser(ids[n]!))!;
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

test('responsável com view_health informa; sem a sinalização não vê nem informa', { skip }, async () => {
  const id = await H.addAlert(act('mae'), ids.sA!, { kind: 'allergy', severity: 'severe', description: 'Amendoim' });
  ids.al1 = id;
  await rejects(() => H.addAlert(act('avo'), ids.sA!, { kind: 'allergy', severity: 'severe', description: 'x' }), C.ForbiddenError);
  await rejects(() => H.listForStudent(act('avo'), ids.sA!), C.ForbiddenError);
  await rejects(() => H.addAlert(act('paiB'), ids.sA!, { kind: 'allergy', severity: 'severe', description: 'x' }), C.ForbiddenError);
  await rejects(() => H.addAlert(act('prof1'), ids.sA!, { kind: 'allergy', severity: 'severe', description: 'x' }), C.ForbiddenError);
  await rejects(() => H.addAlert(act('cozinha'), ids.sA!, { kind: 'allergy', severity: 'severe', description: 'x' }), C.ForbiddenError);
  await rejects(() => H.addAlert(act('mae'), ids.sA!, { kind: 'xyz', severity: 'severe', description: 'x' }), C.ValidationError);
  await rejects(() => H.addAlert(act('mae'), ids.sA!, { kind: 'allergy', severity: 'severe', description: '' }), C.ValidationError);
  const list = await H.listForStudent(act('mae'), ids.sA!);
  assert.equal(list.alerts.length, 1);
  assert.equal(list.alerts[0]!.validated, false);
  assert.equal(list.alerts[0]!.canValidate, false);
  assert.equal(list.alerts[0]!.canArchive, true); // ainda não validado: pode retirar
});

test('enfermaria valida; depois o responsável não arquiva mais; cadastro da enfermaria já nasce validado', { skip }, async () => {
  await rejects(() => H.validateAlert(act('mae'), ids.al1!), C.ForbiddenError);
  await rejects(() => H.validateAlert(act('prof1'), ids.al1!), C.ForbiddenError);
  await H.validateAlert(act('enf'), ids.al1!);
  const l = await H.listForStudent(act('mae'), ids.sA!);
  assert.equal(l.alerts[0]!.validated, true);
  assert.equal(l.alerts[0]!.canArchive, false);
  await rejects(() => H.archiveAlert(act('mae'), ids.al1!), C.ForbiddenError);
  ids.al2 = await H.addAlert(act('enf'), ids.sA!, { kind: 'food_restriction', severity: 'attention', description: 'Sem lactose' });
  assert.equal((await H.listForStudent(act('enf'), ids.sA!)).alerts.find((a) => a.id === ids.al2)!.validated, true);
});

test('equipe e cozinha leem alertas; outra turma e outra família não', { skip }, async () => {
  assert.equal((await H.listForStudent(act('prof1'), ids.sA!)).alerts.length, 2);
  assert.equal((await H.listForStudent(act('cozinha'), ids.sA!)).alerts.length, 2);
  assert.equal((await H.listForStudent(act('prof1'), ids.sA!)).canSubmit, false);
  await rejects(() => H.listForStudent(act('prof2'), ids.sA!), C.ForbiddenError);
  await rejects(() => H.listForStudent(act('paiB'), ids.sA!), C.ForbiddenError);
  const ov = (await H.overview(act('cozinha'))).filter((r) => r.name.includes(tag));
  assert.equal(ov.length, 2);
  await rejects(() => H.overview(act('mae')), C.ForbiddenError);
  const map = await H.alertsForStudents(act('prof2'), [ids.sA!, ids.sB!]);
  assert.equal(map.has(ids.sA!), false); // professor da outra turma não recebe alertas do aluno A
});

test('arquivar: enfermaria; sai das listas; auditoria completa', { skip }, async () => {
  await H.archiveAlert(act('enf'), ids.al2!);
  assert.equal((await H.listForStudent(act('cozinha'), ids.sA!)).alerts.length, 1);
  await rejects(() => H.archiveAlert(act('enf'), ids.al2!), C.NotFoundError);
  const a = (await owner.query(`SELECT action FROM audit_log WHERE student_id = $1 AND action LIKE 'health.%' ORDER BY id`, [ids.sA])).rows.map((r) => r.action);
  assert.deepEqual(a, ['health.alert_created', 'health.alert_validated', 'health.alert_created', 'health.alert_archived']);
});
