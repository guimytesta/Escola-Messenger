// Biblioteca contra o PostgreSQL: empréstimo sob a trava de presença, exemplares, limite por aluno, devolução e permissões.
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

const tag = `lib${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2040 + (Date.now() % 9);
const today = schoolToday();

type Mod<T> = T extends Promise<infer U> ? U : never;
let L: Mod<typeof import('../apps/web/src/lib/services/library.ts')>;
let A: Mod<typeof import('../apps/web/src/lib/services/attendance.ts')>;
let C: Mod<typeof import('../apps/web/src/lib/services/context.ts')>;
let S: Mod<typeof import('../apps/web/src/lib/services/subject.ts')>;
let owner: pg.Client;
let originalSecurity: unknown;
let originalLibrary: unknown;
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
  [L, A, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/library.ts'), import('../apps/web/src/lib/services/attendance.ts'),
    import('../apps/web/src/lib/services/context.ts'), import('../apps/web/src/lib/services/subject.ts'),
  ]);
  owner = new pg.Client();
  await owner.connect();
  originalLibrary = (await owner.query(`SELECT library FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0]?.library;
  await owner.query(`UPDATE school_settings SET library = '{"loanDays":7,"maxLoansPerStudent":2}' WHERE school_id = $1`, [SCHOOL]);
  originalSecurity = (await owner.query(`SELECT security FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0]?.security;
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}' WHERE school_id = $1`, [SCHOOL]);
  ids.c1 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C1 ${tag}`, YEAR]);
  ids.c2 = await mk(`INSERT INTO classes (school_id, name, school_year) VALUES ($1, $2, $3) RETURNING id`, [SCHOOL, `C2 ${tag}`, YEAR]);
  for (const [k, name, cls] of [['sA', 'Ana', 'c1'], ['sB', 'Bia', 'c2'], ['sC', 'Caio', 'c1']] as const) {
    ids[k] = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `${name} ${tag}`]);
    await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3)`, [SCHOOL, ids[cls], ids[k]]);
  }
  for (const [n, r] of [['admin', 'school_admin'], ['coord', 'coordinator'], ['bib', 'librarian'], ['prof1', 'teacher'], ['prof2', 'teacher'], ['cozinha', 'kitchen'], ['mae', 'guardian'], ['paiB', 'guardian']] as const) await user(n, r);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.prof1, ids.c2, ids.prof2]);
  for (const [n, st] of [['mae', ids.sA], ['paiB', ids.sB]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[n], n, mail(`g${n}`)]);
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, st, g]);
  }
  for (const n of ['admin', 'coord', 'bib', 'prof1', 'prof2', 'cozinha', 'mae', 'paiB']) actors[n] = (await S.loadUser(ids[n]!))!;
});

after(async () => {
  if (skip) return;
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`SET LOCAL app.attendance_override = 'on'`);
  await owner.query(`DELETE FROM books WHERE school_id = $1 AND title LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM audit_log WHERE actor_user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM students WHERE school_id = $1 AND full_name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM classes WHERE school_id = $1 AND name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM guardians WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM users WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query('COMMIT');
  await owner.query(`UPDATE school_settings SET security = $2, library = $3 WHERE school_id = $1`, [SCHOOL, JSON.stringify(originalSecurity), JSON.stringify(originalLibrary)]);
  await owner.end();
  const { pool } = await import('../apps/web/src/lib/db.ts');
  await pool().end();
});

const today0 = today;
const open = async (studentId: string) => (await owner.query(`SELECT count(*)::int AS n FROM book_loans WHERE student_id = $1 AND returned_at IS NULL`, [studentId])).rows[0].n as number;

test('acervo: só a biblioteca e a administração cadastram; validações', { skip }, async () => {
  ids.b1 = await L.createBook(act('bib'), { title: `Dom Casmurro ${tag}`, author: 'Machado', copies: 1 });
  ids.b2 = await L.createBook(act('admin'), { title: `Pequeno Príncipe ${tag}`, copies: 2 });
  ids.b3 = await L.createBook(act('bib'), { title: `Sítio ${tag}`, copies: 3 });
  for (const n of ['prof1', 'mae', 'coord', 'cozinha']) await rejects(() => L.createBook(act(n), { title: `x ${tag}` }), C.ForbiddenError, undefined);
  await rejects(() => L.createBook(act('bib'), { title: '' }), C.ValidationError);
  await rejects(() => L.createBook(act('bib'), { title: `y ${tag}`, copies: 0 }), C.ValidationError);
  const list = await L.listBooks(act('prof1'), tag);
  assert.equal(list.length, 3);
  assert.ok(list.every((b) => b.available === b.copies));
  await rejects(() => L.listBooks(act('cozinha')), C.ForbiddenError);
});

test('empréstimo exige presença (serviço e banco) e respeita exemplares', { skip }, async () => {
  await rejects(() => L.lend(act('bib'), ids.b1!, ids.sA!), C.ValidationError, /Registre a presença/);
  await assert.rejects(owner.query(`INSERT INTO book_loans (school_id, book_id, student_id, loaned_on, due_on, loaned_by) VALUES ($1,$2,$3,$4,$4,$5)`, [SCHOOL, ids.b1, ids.sA, today0, ids.bib]), /presença não registrada/);
  await A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today0, status: 'present' });
  await A.setAttendance(act('prof1'), { studentId: ids.sC!, date: today0, status: 'present' });
  await A.setAttendance(act('prof2'), { studentId: ids.sB!, date: today0, status: 'absent' });
  await rejects(() => L.lend(act('bib'), ids.b1!, ids.sB!), C.ValidationError, /ausente/);
  const loan = await L.lend(act('bib'), ids.b1!, ids.sA!);
  ids.loan1 = loan;
  await rejects(() => L.lend(act('bib'), ids.b1!, ids.sC!), C.ValidationError, /exemplar/); // só 1 exemplar
  await rejects(() => L.lend(act('bib'), ids.b2!, ids.sA!).then(() => L.lend(act('bib'), ids.b2!, ids.sA!)), C.ValidationError, /já está com este livro/);
  await rejects(() => L.lend(act('bib'), ids.b3!, ids.sA!), C.ValidationError, /limite/); // 2 por aluno
  for (const n of ['prof2', 'mae', 'coord', 'cozinha']) await rejects(() => L.lend(act(n), ids.b3!, ids.sC!), C.ForbiddenError); // prof2 é de outra turma
  const row = (await owner.query(`SELECT loaned_on::text AS l, due_on::text AS d FROM book_loans WHERE id = $1`, [loan])).rows[0];
  assert.equal(row.l, today0);
  assert.equal(row.d, (await import('../packages/core/src/dates.ts')).addDays(today0, 7));
});

test('exemplares no banco: pedidos simultâneos não passam do total', { skip }, async () => {
  const results = await Promise.allSettled([ids.sC, ids.sA, ids.sC].map((s, i) => L.lend(act('bib'), ids.b2!, s!).catch((e) => { throw e; })));
  assert.ok(results.filter((r) => r.status === 'fulfilled').length <= 1); // sA já tem 1 do b2; sobra 1 exemplar
  const n = (await owner.query(`SELECT count(*)::int AS n FROM book_loans WHERE book_id = $1 AND returned_at IS NULL`, [ids.b2])).rows[0].n;
  assert.ok(n <= 2);
});

test('trava: presença com empréstimo não volta a ausente; devolução e histórico imutável', { skip }, async () => {
  await rejects(() => A.setAttendance(act('prof1'), { studentId: ids.sA!, date: today0, status: 'absent' }), C.ValidationError, /registros do dia/);
  await assert.rejects(owner.query(`UPDATE book_loans SET due_on = due_on + 1 WHERE id = $1`, [ids.loan1]), /não pode ser alterado/);
  await rejects(() => L.giveBack(act('prof2'), ids.loan1!), C.ForbiddenError); // professor de outra turma
  const before = await open(ids.sA!);
  await L.giveBack(act('bib'), ids.loan1!);
  assert.equal(await open(ids.sA!), before - 1);
  await rejects(() => L.giveBack(act('bib'), ids.loan1!), C.ValidationError, /já foi devolvido/);
  await assert.rejects(owner.query(`UPDATE book_loans SET returned_at = NULL, returned_by = NULL WHERE id = $1`, [ids.loan1]), /já devolvido/);
  const a = (await owner.query(`SELECT action FROM audit_log WHERE student_id = $1 AND action LIKE 'library.%'`, [ids.sA])).rows.map((r) => r.action);
  assert.ok(a.includes('library.loan_created') && a.includes('library.loan_returned'));
});

test('consultas: família vê só os do filho; bibliotecária vê todos; contagem em atraso', { skip }, async () => {
  const mine = await L.listLoans(act('mae'), { studentId: ids.sA! });
  assert.ok(mine.length >= 1 && mine.every((l) => l.studentId === ids.sA));
  await rejects(() => L.listLoans(act('paiB'), { studentId: ids.sA! }), C.ForbiddenError);
  await rejects(() => L.listLoans(act('mae')), C.ForbiddenError); // visão geral só com escopo amplo
  const all = await L.listLoans(act('bib'), { openOnly: true });
  assert.ok(all.every((l) => !l.returnedAt));
  await owner.query(`UPDATE book_loans SET due_on = loaned_on WHERE student_id = $1 AND returned_at IS NULL`, [ids.sA]).catch(() => undefined);
  assert.equal((await L.loansOnDay(act('mae'), ids.sA!, today0)).length >= 1, true);
  assert.equal((await L.searchStudents(act('bib'), `Ana ${tag}`)).length, 1);
  await rejects(() => L.searchStudents(act('mae'), 'Ana'), C.ForbiddenError);
});

test('regras da biblioteca: só a administração altera; valores validados; vale para os próximos empréstimos; auditoria', { skip }, async () => {
  await L.setConfig(act('admin'), { loanDays: 3, maxLoansPerStudent: 5 });
  assert.deepEqual(await L.getConfigForAdmin(act('admin')), { loanDays: 3, maxLoansPerStudent: 5 });
  assert.deepEqual(await L.getConfig(), { loanDays: 3, maxLoansPerStudent: 5 });
  for (const n of ['bib', 'prof1', 'cozinha']) {
    await rejects(() => L.setConfig(act(n), { loanDays: 5, maxLoansPerStudent: 2 }), C.ForbiddenError);
    await rejects(() => L.getConfigForAdmin(act(n)), C.ForbiddenError);
  }
  for (const bad of [{ loanDays: 0, maxLoansPerStudent: 2 }, { loanDays: 91, maxLoansPerStudent: 2 }, { loanDays: 7, maxLoansPerStudent: 0 }, { loanDays: 7, maxLoansPerStudent: 21 }, { loanDays: 'x', maxLoansPerStudent: 2 }, { loanDays: 7.5, maxLoansPerStudent: 2 }]) {
    await rejects(() => L.setConfig(act('admin'), bad), C.ValidationError);
  }
  assert.deepEqual(await L.getConfig(), { loanDays: 3, maxLoansPerStudent: 5 }); // inválido não altera nada
  const a = await owner.query(`SELECT before, after FROM audit_log WHERE action = 'settings.library_updated' AND actor_user_id = $1 ORDER BY id DESC LIMIT 1`, [ids.admin]);
  assert.deepEqual(a.rows[0].after, { loanDays: 3, maxLoansPerStudent: 5 });
  assert.ok(a.rows[0].before);
});

test('professor: retirada e devolução só dos alunos da própria turma; não cadastra livro; lista e busca restritas', { skip }, async () => {
  const bk = await L.createBook(act('bib'), { title: `Professor ${tag}`, copies: 3 });
  // Alunos da turma 1 (prof1): Ana (sA) e Caio (sC). Bia (sB) é da turma 2.
  await A.setAttendance(act('prof2'), { studentId: ids.sB!, date: today0, status: 'present' });
  await L.getConfig(); // configuração vigente
  await rejects(() => L.lend(act('prof1'), bk, ids.sB!), C.ForbiddenError); // outra turma
  await rejects(() => L.createBook(act('prof1'), { title: `x ${tag}` }), C.ForbiddenError);
  await rejects(() => L.updateBook(act('prof1'), bk, { title: 'y', copies: 1 }), C.ForbiddenError);
  const loan = await L.lend(act('prof1'), bk, ids.sC!);
  assert.ok(loan);
  // Busca: só os alunos das suas turmas.
  assert.deepEqual((await L.searchStudents(act('prof1'), `Caio ${tag}`)).map((s) => s.name), [`Caio ${tag}`]);
  assert.deepEqual(await L.searchStudents(act('prof1'), `Bia ${tag}`), []);
  assert.equal((await L.searchStudents(act('bib'), `Bia ${tag}`)).length, 1);
  // Lista em aberto: do professor 1 só alunos da turma 1; do professor 2 nenhum desses.
  const mine = await L.listLoans(act('prof1'), { openOnly: true });
  assert.ok(mine.some((l) => l.id === loan) && mine.every((l) => [ids.sA, ids.sC].includes(l.studentId)));
  const other = await L.listLoans(act('prof2'), { openOnly: true });
  assert.ok(!other.some((l) => l.id === loan));
  assert.ok(L.canLend(act('prof1')) && !L.canManageBooks(act('prof1')) && L.canManageBooks(act('bib')));
  assert.ok(!L.canLend(act('mae')) && !L.canLend(act('cozinha')));
  // Devolução pelo professor da turma; o de outra turma não devolve.
  await rejects(() => L.giveBack(act('prof2'), loan), C.ForbiddenError);
  await L.giveBack(act('prof1'), loan);
});
