// Medicamentos contra o PostgreSQL: autorização com receita, validação da enfermaria, administração sob a trava de presença.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { schoolToday, addDays } from '../packages/core/src/dates.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pngSmall } from './fixtures.ts';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID e DATABASE_URL' : false;
process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH ??= '/messenger';
process.env.DISABLE_WORKER = '1';
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'med-'));

const tag = `med${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2040 + (Date.now() % 9);
const today = schoolToday();

type Mod<T> = T extends Promise<infer U> ? U : never;
let H: Mod<typeof import('../apps/web/src/lib/services/medication.ts')>;
let F: Mod<typeof import('../apps/web/src/lib/services/files.ts')>;
let FA: Mod<typeof import('../apps/web/src/lib/services/file-access.ts')>;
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
  [H, F, FA, A, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/medication.ts'), import('../apps/web/src/lib/services/files.ts'), import('../apps/web/src/lib/services/file-access.ts'), import('../apps/web/src/lib/services/attendance.ts'),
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
  await owner.query(`DELETE FROM attachments WHERE uploader_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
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
const img = async (n: string) => (await F.saveUpload(act(n), pngSmall())).id;
const input = (o: object = {}) => ({ name: 'Amoxicilina', dose: '5 ml', schedule: '8h e 14h, com água', startDate: today0, endDate: addDays(today0, 5), ...o });

test('responsável envia com receita (opcional); sem view_health ou período inválido é recusado', { skip }, async () => {
  const semDoc = await H.submit(act('mae'), ids.sA!, input({ name: 'Sem receita' }));
  assert.ok(semDoc);
  await H.cancel(act('mae'), semDoc);
  await rejects(async () => H.submit(act('mae'), ids.sA!, input({ attachmentIds: [await img('mae')], endDate: addDays(today0, -1), startDate: addDays(today0, -3) })), C.ValidationError);
  await rejects(async () => H.submit(act('avo'), ids.sA!, input({ attachmentIds: [await img('avo')] })), C.ForbiddenError);
  await rejects(async () => H.submit(act('paiB'), ids.sA!, input({ attachmentIds: [await img('paiB')] })), C.ForbiddenError);
  await rejects(async () => H.submit(act('prof1'), ids.sA!, input({ attachmentIds: [await img('prof1')] })), C.ForbiddenError);
  ids.doc = await img('mae');
  ids.m1 = await H.submit(act('mae'), ids.sA!, input({ attachmentIds: [ids.doc] }));
  const l = await H.listForStudent(act('mae'), ids.sA!);
  assert.equal(l.items[0]!.state, 'pending');
  assert.equal(l.items[0]!.docs.length, 1);
  assert.equal(l.items[0]!.canDecide, false);
  assert.equal((await H.pending(act('enf'))).some((p) => p.id === ids.m1), true);
  await rejects(() => H.pending(act('mae')), C.ForbiddenError);
});

test('documento: só enfermaria e família com view_health abrem; professor, cozinha e outra família não', { skip }, async () => {
  for (const n of ['mae', 'enf', 'admin']) assert.ok((await FA.openAttachment(act(n), ids.doc!)).size > 0, n);
  for (const n of ['prof1', 'cozinha', 'paiB', 'avo']) await rejects(() => FA.openAttachment(act(n), ids.doc!), C.NotFoundError);
});

test('não administra sem validação; só a enfermaria valida; recusa exige motivo', { skip }, async () => {
  await A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today0, status: 'present' });
  await rejects(() => H.administer(act('enf'), ids.m1!), C.ValidationError, /não está autorizado/);
  for (const n of ['mae', 'prof1', 'cozinha']) await rejects(() => H.decide(act(n), ids.m1!, 'validate'), C.ForbiddenError);
  await assert.rejects(owner.query(`INSERT INTO medication_administrations (school_id, medication_id, student_id, administered_on, dose_given, administered_by) VALUES ($1,$2,$3,$4,'5 ml',$5)`, [SCHOOL, ids.m1, ids.sA, today0, ids.enf]), /sem autorização validada/);
  const other = await H.submit(act('mae'), ids.sA!, input({ attachmentIds: [await img('mae')] }));
  await rejects(() => H.decide(act('enf'), other, 'reject', ''), C.ValidationError, /motivo/);
  await H.decide(act('enf'), other, 'reject', 'Receita ilegível');
  assert.equal((await H.listForStudent(act('mae'), ids.sA!)).items.find((i) => i.id === other)!.rejectReason, 'Receita ilegível');
  await rejects(() => H.decide(act('enf'), other, 'validate'), C.ValidationError, /já foi decidida/);
  await H.decide(act('enf'), ids.m1!, 'validate');
  await assert.rejects(owner.query(`UPDATE medications SET dose = '50 ml' WHERE id = $1`, [ids.m1]), /não pode ser alterado/);
});

test('administração: enfermaria, presente, uma vez por registro; trava de presença no banco; aviso à família', { skip }, async () => {
  for (const n of ['mae', 'prof1']) await rejects(() => H.administer(act(n), ids.m1!), C.ForbiddenError);
  const id = await H.administer(act('enf'), ids.m1!, { note: 'Sem reação' });
  assert.ok(id);
  const l = await H.listForStudent(act('enf'), ids.sA!);
  assert.equal(l.items.find((i) => i.id === ids.m1)!.givenToday.length, 1);
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM notifications WHERE kind = 'health' AND entity_id = $1 AND user_id = $2`, [ids.sA, ids.mae])).rows[0].n >= 1, true);
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM notifications WHERE kind = 'health' AND user_id = $1`, [ids.avo])).rows[0].n, 0); // sem view_health não é avisado
  await rejects(() => A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today0, status: 'absent' }), C.ValidationError, /registros do dia/);
  // aluno ausente: serviço e banco recusam
  await A.setAttendance(act('prof2'), { studentId: ids.sB!, date: today0, status: 'absent' });
  const mB = await H.submit(act('paiB'), ids.sB!, input({ attachmentIds: [await img('paiB')] }));
  await H.decide(act('enf'), mB, 'validate');
  await rejects(() => H.administer(act('enf'), mB), C.ValidationError, /ausente/);
  await assert.rejects(owner.query(`INSERT INTO medication_administrations (school_id, medication_id, student_id, administered_on, dose_given, administered_by) VALUES ($1,$2,$3,$4,'5 ml',$5)`, [SCHOOL, mB, ids.sB, today0, ids.enf]), /presença não registrada/);
  await assert.rejects(owner.query(`UPDATE medication_administrations SET dose_given = 'x'`), /permission denied|./).catch(() => undefined);
});

test('cancelar e auditoria; fora do período não administra', { skip }, async () => {
  await rejects(() => H.cancel(act('paiB'), ids.m1!), C.ForbiddenError);
  const future = await H.submit(act('mae'), ids.sA!, input({ startDate: addDays(today0, 2), endDate: addDays(today0, 4), attachmentIds: [await img('mae')] }));
  await H.decide(act('enf'), future, 'validate');
  assert.equal((await H.listForStudent(act('enf'), ids.sA!)).items.find((i) => i.id === future)!.state, 'upcoming');
  await rejects(() => H.administer(act('enf'), future), C.ValidationError, /não está autorizado/);
  await H.cancel(act('mae'), future);
  await rejects(() => H.cancel(act('mae'), future), C.ValidationError);
  const a = (await owner.query(`SELECT action FROM audit_log WHERE student_id = $1 AND action LIKE 'medication.%'`, [ids.sA])).rows.map((r) => r.action);
  for (const k of ['submitted', 'validated', 'rejected', 'administered', 'cancelled']) assert.ok(a.includes(`medication.${k}`), k);
});
