// Ocorrências contra o PostgreSQL: trava de presença, quem registra, liberação ao responsável, imutabilidade, auditoria.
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

const tag = `inc${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2040 + (Date.now() % 9);
const today = schoolToday();

type Mod<T> = T extends Promise<infer U> ? U : never;
let N: Mod<typeof import('../apps/web/src/lib/services/incidents.ts')>;
let P: Mod<typeof import('../apps/web/src/lib/services/profile.ts')>;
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
  [N, P, A, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/incidents.ts'), import('../apps/web/src/lib/services/profile.ts'), import('../apps/web/src/lib/services/attendance.ts'),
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
  for (const [n, r] of [['admin', 'school_admin'], ['sec', 'secretary'], ['coord', 'coordinator'], ['dir', 'director'], ['prof1', 'teacher'], ['prof2', 'teacher'], ['cozinha', 'kitchen'], ['mae', 'guardian'], ['paiB', 'guardian'], ['avo', 'guardian']] as const) await user(n, r);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.prof1, ids.c2, ids.prof2]);
  for (const [n, st] of [['mae', ids.sA], ['paiB', ids.sB], ['avo', ids.sA]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[n], n, mail(`g${n}`)]);
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, st, g]);
    if (n !== 'avo') await owner.query(`UPDATE student_guardians SET permissions = ARRAY['view_health'] WHERE student_id = $1 AND guardian_id = $2`, [st, g]);
  }
  for (const n of ['admin', 'sec', 'coord', 'dir', 'prof1', 'prof2', 'cozinha', 'mae', 'paiB', 'avo']) actors[n] = (await S.loadUser(ids[n]!))!;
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

const today0 = today;
const inc = (o: object = {}) => ({ kind: 'conflict', severity: 'medium', description: 'Discussão no pátio', actionsTaken: 'Conversa com os envolvidos', ...o });

test('trava: sem presença ou com ausência não registra (serviço e banco)', { skip }, async () => {
  await rejects(() => N.create(act('prof1'), ids.sA!, inc()), C.ValidationError, /Registre a presença/);
  await assert.rejects(owner.query(`INSERT INTO incidents (school_id, student_id, occurred_on, kind, severity, description, created_by) VALUES ($1,$2,$3,'other','low','x',$4)`, [SCHOOL, ids.sA, today0, ids.prof1]), /presença não registrada/);
  await A.setAttendance(act('prof2'), { studentId: ids.sB!, date: today0, status: 'absent' });
  await rejects(() => N.create(act('prof2'), ids.sB!, inc()), C.ValidationError, /ausente/);
});

test('quem registra: equipe da turma e gestão; família, cozinha e outra turma não; validações', { skip }, async () => {
  await A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today0, status: 'present' });
  ids.i1 = await N.create(act('prof1'), ids.sA!, inc());
  ids.i2 = await N.create(act('coord'), ids.sA!, inc({ severity: 'high', description: 'Queda no recreio' }));
  for (const n of ['mae', 'cozinha', 'prof2', 'sec']) await rejects(() => N.create(act(n), ids.sA!, inc()), C.ForbiddenError);
  await rejects(() => N.create(act('prof1'), ids.sA!, inc({ kind: 'xyz' })), C.ValidationError);
  await rejects(() => N.create(act('prof1'), ids.sA!, inc({ description: '' })), C.ValidationError);
  await rejects(() => A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today0, status: 'absent' }), C.ValidationError, /registros do dia/);
});

test('visibilidade: família só vê a liberada; equipe vê as da turma; outras turmas e cozinha não', { skip }, async () => {
  assert.equal((await N.listForStudent(act('prof1'), ids.sA!)).items.length, 2);
  assert.equal((await N.listForStudent(act('coord'), ids.sA!)).items.length, 2);
  assert.equal((await N.listForStudent(act('mae'), ids.sA!)).items.length, 0);
  for (const n of ['prof2', 'cozinha', 'paiB']) await rejects(() => N.listForStudent(act(n), ids.sA!), C.ForbiddenError);
  assert.equal((await N.listForStudent(act('prof1'), ids.sA!)).items.some((i) => i.canRelease), false);
  assert.equal((await N.listForStudent(act('coord'), ids.sA!)).items.every((i) => i.canRelease), true);
});

test('liberação: só gestão; avisa os responsáveis; depois a família lê; não se repete', { skip }, async () => {
  for (const n of ['prof1', 'mae', 'sec']) await rejects(() => N.release(act(n), ids.i1!), C.ForbiddenError);
  await N.release(act('coord'), ids.i1!);
  await rejects(() => N.release(act('dir'), ids.i1!), C.ValidationError, /já foi liberada/);
  const fam = await N.listForStudent(act('mae'), ids.sA!);
  assert.deepEqual(fam.items.map((i) => i.id), [ids.i1]);
  assert.equal(fam.items[0]!.canRelease, false);
  assert.equal(fam.canCreate, false);
  assert.equal((await owner.query(`SELECT 1 FROM notifications WHERE kind = 'incident' AND user_id = $1 AND entity_id = $2`, [ids.mae, ids.sA])).rowCount, 1);
  assert.equal((await owner.query(`SELECT 1 FROM notifications WHERE kind = 'incident' AND user_id = $1`, [ids.paiB])).rowCount, 0);
  const raw = JSON.stringify(await owner.query(`SELECT payload FROM domain_events WHERE type = 'incident.released' ORDER BY id DESC LIMIT 1`));
  assert.ok(!raw.includes('Discussão'), 'texto da ocorrência na fila');
});

test('conteúdo imutável no banco; visão geral da coordenação; auditoria', { skip }, async () => {
  await assert.rejects(owner.query(`UPDATE incidents SET description = 'outra' WHERE id = $1`, [ids.i1]), /não pode ser alterada/);
  await assert.rejects(owner.query(`UPDATE incidents SET released_at = now() - interval '1 day', released_by = $2 WHERE id = $1`, [ids.i1, ids.coord]), /já liberada/);
  const ov = (await N.overview(act('coord'))).filter((r) => r.student.includes(tag));
  assert.equal(ov.length, 2);
  assert.equal(ov[0]!.releasedAt, null); // não liberadas primeiro
  for (const n of ['mae', 'cozinha']) await rejects(() => N.overview(act(n)), C.ForbiddenError);
  // Professor: só os alunos das próprias turmas (prof1 vê as de Ana; prof2, que é de outra turma, não).
  const mine = (await N.overview(act('prof1'))).filter((r) => r.student.includes(tag));
  assert.equal(mine.length, 2);
  assert.equal((await N.overview(act('prof2'))).filter((r) => r.student.includes(tag)).length, 0);
  const a = (await owner.query(`SELECT action FROM audit_log WHERE student_id = $1 AND action LIKE 'incident.%' ORDER BY id`, [ids.sA])).rows.map((r) => r.action);
  assert.deepEqual(a, ['incident.created', 'incident.created', 'incident.released']);
});

test('perfil 360º: cada perfil vê só os blocos que pode ler; sem acesso, não abre', { skip }, async () => {
  const prof = await P.studentProfile(act('prof1'), ids.sA!);
  assert.ok(prof.attendance && prof.routine && prof.alerts && prof.incidents);
  assert.equal(prof.medications, null); // equipe da turma não vê medicamentos
  assert.equal(prof.incidents!.length, 2);
  const fam = await P.studentProfile(act('mae'), ids.sA!);
  assert.equal(fam.attendance!.present, 1);
  assert.deepEqual(fam.incidents!.map((i) => i.id), [ids.i1]); // só a liberada
  assert.ok(fam.medications && fam.alerts); // mae tem view_health
  const avo = await P.studentProfile(act('avo'), ids.sA!);
  assert.equal(avo.medications, null); assert.equal(avo.alerts, null); // sem view_health
  assert.ok(avo.attendance);
  const coz = await P.studentProfile(act('cozinha'), ids.sA!);
  assert.ok(coz.alerts); assert.equal(coz.attendance, null); assert.equal(coz.incidents, null); assert.equal(coz.library, null);
  for (const n of ['paiB', 'prof2']) await rejects(() => P.studentProfile(act(n), ids.sA!), C.ForbiddenError);
  const full = await P.studentProfile(act('admin'), ids.sA!);
  assert.ok(full.attendance && full.routine && full.alerts && full.medications && full.library && full.incidents && full.consents);
});
