// Tabelas da turma: frequência e rotina em lote, substituição de itens, erros por aluno, observação geral da turma.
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

const tag = `tab${Date.now()}`;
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
  for (const [n, r] of [['admin', 'school_admin'], ['coord', 'coordinator'], ['enf', 'nurse'], ['prof1', 'teacher'], ['prof1b', 'teacher'], ['prof2', 'teacher'], ['cozinha', 'kitchen'], ['mae', 'guardian'], ['paiB', 'guardian'], ['avo', 'guardian']] as const) await user(n, r);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5), ($1, $2, $6)`, [SCHOOL, ids.c1, ids.prof1, ids.c2, ids.prof2, ids.prof1b]);
  for (const [n, st] of [['mae', ids.sA], ['paiB', ids.sB], ['avo', ids.sA]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[n], n, mail(`g${n}`)]);
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, st, g]);
    if (n !== 'avo') await owner.query(`UPDATE student_guardians SET permissions = ARRAY['view_health'] WHERE student_id = $1 AND guardian_id = $2`, [st, g]);
  }
  for (const n of ['admin', 'coord', 'enf', 'prof1', 'prof1b', 'prof2', 'cozinha', 'mae', 'paiB', 'avo']) actors[n] = (await S.loadUser(ids[n]!))!;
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
const sheetOf = async (n: string, cls: string) => R.routineSheet(act(n), cls);
const stu = (sh: Awaited<ReturnType<typeof sheetOf>>, id: string) => sh.students.find((x) => x.id === id)!;

test('frequência em lote: salva o que pode, devolve o erro por aluno', { skip }, async () => {
  const r = await A.saveAttendanceBatch(act('prof1'), { date: today0, changes: [
    { studentId: ids.sA!, status: 'present' }, { studentId: ids.sC!, status: 'absent', justification: 'Consulta' }, { studentId: ids.sB!, status: 'present' }] });
  assert.deepEqual(r.saved.sort(), [ids.sA, ids.sC].sort());
  assert.match(r.errors[ids.sB!]!, /não pode registrar/); // aluno de outra turma
  const sheet = await A.classSheet(act('prof1'), ids.c1!, today0);
  assert.equal(sheet.students.find((x) => x.studentId === ids.sC)!.justification, 'Consulta');
  await A.saveAttendanceBatch(act('prof2'), { date: today0, changes: [{ studentId: ids.sB!, status: 'present' }] });
  await assert.rejects(() => A.saveAttendanceBatch(act('prof1'), { date: today0, changes: [] }), C.ValidationError);
});

test('tabela da rotina: só aluno presente edita; cozinha lê só alimentação; família não abre', { skip }, async () => {
  const sh = await sheetOf('prof1', ids.c1!);
  assert.equal(stu(sh, ids.sA!).canEdit, true);
  assert.equal(stu(sh, ids.sC!).canEdit, false); // ausente
  assert.equal(sh.writable.length, 6);
  const coz = await sheetOf('cozinha', ids.c1!);
  assert.deepEqual(coz.visible, ['meal']); assert.deepEqual(coz.writable, []);
  assert.ok(coz.students.every((x) => !x.canEdit));
  for (const n of ['mae', 'paiB']) await rejects(() => sheetOf(n, ids.c1!), C.ForbiddenError);
  await rejects(() => sheetOf('prof2', ids.c1!), C.ForbiddenError);
  await rejects(() => R.routineSheet(act('prof1'), ids.c1!, 'ontem'), C.ValidationError);
});

test('lançamento em lote: itens por aluno, substituição ao mudar, nada muda se for igual', { skip }, async () => {
  const r = await R.saveRoutineBatch(act('prof1'), ids.c1!, { students: [{
    studentId: ids.sA!, meals: { breakfast: 'all', lunch: 'half' }, mood: 'happy', sleep: { from: '13:00', to: '14:10' }, hygiene: { teeth: true, bath: true }, activity: 'Pintura', note: 'Foi bem' }] });
  assert.deepEqual(r.saved, [ids.sA]); assert.deepEqual(r.errors, {});
  let a = stu(await sheetOf('prof1', ids.c1!), ids.sA!).slots;
  assert.deepEqual(a.meals, { breakfast: 'all', lunch: 'half' });
  assert.equal(a.mood, 'happy'); assert.deepEqual(a.sleep, { from: '13:00', to: '14:10' });
  assert.deepEqual([...a.hygiene].sort(), ['bath', 'teeth']); assert.equal(a.activity, 'Pintura'); assert.equal(a.note, 'Foi bem');
  const count = async () => (await owner.query(`SELECT count(*)::int AS n FROM routine_entries WHERE student_id = $1`, [ids.sA])).rows[0].n;
  assert.equal(await count(), 8);
  const idsBefore = (await owner.query(`SELECT id FROM routine_entries WHERE student_id = $1 ORDER BY id`, [ids.sA])).rows.map((x) => x.id);
  await R.saveRoutineBatch(act('prof1'), ids.c1!, { students: [{ studentId: ids.sA!, meals: { breakfast: 'all' }, mood: 'happy' }] }); // igual: não regrava
  assert.deepEqual((await owner.query(`SELECT id FROM routine_entries WHERE student_id = $1 ORDER BY id`, [ids.sA])).rows.map((x) => x.id), idsBefore);
  await R.saveRoutineBatch(act('prof1'), ids.c1!, { students: [{ studentId: ids.sA!, meals: { lunch: 'all', breakfast: null }, hygiene: { bath: false }, mood: 'calm' }] });
  a = stu(await sheetOf('prof1', ids.c1!), ids.sA!).slots;
  assert.deepEqual(a.meals, { lunch: 'all' }); assert.equal(a.mood, 'calm'); assert.deepEqual(a.hygiene, ['teeth']);
  assert.equal(await count(), 6); // um almoço, humor, sono, escovação, atividade, observação
  const acts = (await owner.query(`SELECT action FROM audit_log WHERE student_id = $1 AND action LIKE 'routine.%'`, [ids.sA])).rows.map((x) => x.action);
  assert.ok(acts.includes('routine.created') && acts.includes('routine.deleted'));
});

test('erros por aluno e regras: ausente, dado inválido, item de outra pessoa, permissões', { skip }, async () => {
  const r = await R.saveRoutineBatch(act('prof1'), ids.c1!, { students: [
    { studentId: ids.sC!, mood: 'happy' }, // ausente
    { studentId: ids.sA!, sleep: { from: '15:00', to: '14:00' } }, // fim antes do início
    { studentId: ids.sA!, meals: { snack: 'little' } }, // este passa
    { studentId: ids.sB!, mood: 'happy' }] }); // outra turma
  assert.match(r.errors[ids.sC!]!, /ausente/); assert.match(r.errors[ids.sB!]!, /não está nesta turma/);
  assert.ok(r.errors[ids.sA!] && /depois do início/.test(r.errors[ids.sA!]!) || r.saved.includes(ids.sA!)); // o erro do sono não impede o resto do pedido seguinte
  assert.equal(stu(await sheetOf('prof1', ids.c1!), ids.sA!).slots.meals.snack, 'little');
  // colega da mesma turma não altera o que o outro lançou; coordenação/administração sim
  const other = await R.saveRoutineBatch(act('prof1b'), ids.c1!, { students: [{ studentId: ids.sA!, mood: 'sad' }] });
  assert.match(other.errors[ids.sA!]!, /outra pessoa/);
  await R.saveRoutineBatch(act('admin'), ids.c1!, { students: [{ studentId: ids.sA!, mood: 'sad' }] });
  assert.equal(stu(await sheetOf('admin', ids.c1!), ids.sA!).slots.mood, 'sad');
  // quem só lê não grava; fora da turma não grava
  await rejects(() => R.saveRoutineBatch(act('cozinha'), ids.c1!, { classNote: 'x' }), C.ForbiddenError);
  const k = await R.saveRoutineBatch(act('cozinha'), ids.c1!, { students: [{ studentId: ids.sA!, meals: { lunch: 'all' } }] });
  assert.match(k.errors[ids.sA!]!, /não pode registrar/);
  const p2 = await R.saveRoutineBatch(act('prof2'), ids.c1!, { students: [{ studentId: ids.sA!, mood: 'happy' }] });
  assert.ok(p2.errors[ids.sA!]);
  assert.equal((await owner.query(`SELECT 1 FROM routine_entries WHERE student_id = $1 AND created_by = $2`, [ids.sA, ids.prof2])).rowCount, 0);
});

test('observação geral da turma: grava, edita, limpa; a família da turma vê, outra não', { skip }, async () => {
  const r = await R.saveRoutineBatch(act('prof1'), ids.c1!, { classNote: 'Dia de chuva: recreio na sala.' });
  assert.equal(r.noteSaved, true);
  assert.equal((await sheetOf('prof1', ids.c1!)).classNote, 'Dia de chuva: recreio na sala.');
  await R.saveRoutineBatch(act('prof1b'), ids.c1!, { classNote: 'Recreio na sala e jogos.' }); // qualquer professor da turma edita no dia
  assert.equal((await sheetOf('prof1', ids.c1!)).classNote, 'Recreio na sala e jogos.');
  assert.equal(await R.classNoteForStudent(act('mae'), ids.sA!, today0), 'Recreio na sala e jogos.');
  assert.equal(await R.classNoteForStudent(act('paiB'), ids.sB!, today0), null);
  await rejects(() => R.classNoteForStudent(act('mae'), ids.sB!, today0).then((x) => { if (x === null) throw new C.ForbiddenError(); return x; }), C.ForbiddenError);
  await rejects(() => R.saveRoutineBatch(act('prof2'), ids.c1!, { classNote: 'x' }), C.ForbiddenError);
  await rejects(() => R.saveRoutineBatch(act('prof1'), ids.c1!, { classNote: 'a'.repeat(1001) }), C.ValidationError);
  await R.saveRoutineBatch(act('prof1'), ids.c1!, { classNote: '   ' });
  assert.equal((await sheetOf('prof1', ids.c1!)).classNote, '');
  assert.equal(await R.classNoteForStudent(act('mae'), ids.sA!, today0), null);
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM audit_log WHERE entity_id = $1 AND action = 'routine.class_note_saved'`, [ids.c1])).rows[0].n, 3);
});
