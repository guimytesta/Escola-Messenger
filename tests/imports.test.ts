// Importação por planilha de todas as áreas contra o PostgreSQL: prévia, comparação, permissões e histórico. Requer DATABASE_URL, SCHOOL_ID e PG* do dono.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pngSmall } from './fixtures.ts';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID e DATABASE_URL' : false;
process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH ??= '/messenger';
process.env.STORAGE_DIR = mkdtempSync(join(tmpdir(), 'escola-files-'));

const tag = `imp${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2080 + (Date.now() % 9);

type Comm = typeof import('../apps/web/src/lib/services/communication.ts');
type Imp = typeof import('../apps/web/src/lib/services/imports.ts');
type Ctx = typeof import('../apps/web/src/lib/services/context.ts');
type Subj = typeof import('../apps/web/src/lib/services/subject.ts');
let M: Comm, C: Ctx, S: Subj, I: Imp;
let owner: pg.Client;
let originalSecurity: unknown;
const ids: Record<string, string> = {};
const actors: Record<string, NonNullable<Awaited<ReturnType<Subj['loadUser']>>>> = {};
const act = (n: string) => actors[n]!.actor;

async function user(name: string, role: string) {
  const u = await owner.query(`INSERT INTO users (school_id, email, display_name, status) VALUES ($1, $2, $3, 'active') RETURNING id`, [SCHOOL, mail(name), name]);
  ids[name] = u.rows[0].id;
  await owner.query(`INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = $3`, [ids[name], SCHOOL, role]);
  await owner.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2)`, [ids[name], SCHOOL]);
  return ids[name]!;
}
const reload = async (n: string) => { actors[n] = (await S.loadUser(ids[n]!))!; };

async function rejects(fn: () => Promise<unknown>, ctor: abstract new (...a: never[]) => Error, msg?: RegExp) {
  await assert.rejects(fn, (e: unknown) => {
    assert.ok(e instanceof ctor, `esperava ${ctor.name}, veio ${e instanceof Error ? `${e.constructor.name}: ${e.message}` : e}`);
    if (msg) assert.match((e as Error).message, msg);
    return true;
  });
}
const titles = async (n: string, opts = {}) => (await M.listPosts(act(n), opts)).map((p) => p.title);
const notes = async (n: string) => (await owner.query(`SELECT kind, entity_id FROM notifications WHERE user_id = $1`, [ids[n]])).rows;

async function mk(q: string, params: unknown[]) { return (await owner.query(q, params)).rows[0].id as string; }

before(async () => {
  if (skip) return;
  [M, C, S, I] = await Promise.all([
    import('../apps/web/src/lib/services/communication.ts'),
    import('../apps/web/src/lib/services/context.ts'),
    import('../apps/web/src/lib/services/subject.ts'),
    import('../apps/web/src/lib/services/imports.ts'),
  ]);
  owner = new pg.Client();
  await owner.connect();
  originalSecurity = (await owner.query(`SELECT security FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0]?.security;
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}' WHERE school_id = $1`, [SCHOOL]);

  // Estrutura: duas turmas de níveis/turnos diferentes; alunos A (turma 1) e B (turma 2).
  ids.levelA = await mk(`INSERT INTO education_levels (school_id, name) VALUES ($1, $2) RETURNING id`, [SCHOOL, `NivA ${tag}`]);
  ids.levelB = await mk(`INSERT INTO education_levels (school_id, name) VALUES ($1, $2) RETURNING id`, [SCHOOL, `NivB ${tag}`]);
  ids.shiftM = await mk(`INSERT INTO shifts (school_id, name) VALUES ($1, $2) RETURNING id`, [SCHOOL, `Manhã ${tag}`]);
  ids.shiftT = await mk(`INSERT INTO shifts (school_id, name) VALUES ($1, $2) RETURNING id`, [SCHOOL, `Tarde ${tag}`]);
  ids.c1 = await mk(`INSERT INTO classes (school_id, name, school_year, education_level_id, shift_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [SCHOOL, `C1 ${tag}`, YEAR, ids.levelA, ids.shiftM]);
  ids.c2 = await mk(`INSERT INTO classes (school_id, name, school_year, education_level_id, shift_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [SCHOOL, `C2 ${tag}`, YEAR, ids.levelB, ids.shiftT]);
  ids.sA = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Aluno A ${tag}`]);
  ids.sB = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Aluno B ${tag}`]);
  await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.sA, ids.c2, ids.sB]);

  await user('admin', 'school_admin');
  await user('sec', 'secretary');
  await user('bib', 'librarian');
  await user('prof', 'teacher');
  await user('mae', 'guardian');
  for (const n of ['admin', 'sec', 'bib', 'prof', 'mae']) await reload(n);
});

after(async () => {
  if (skip) return;
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`DELETE FROM audit_log WHERE actor_user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM calendar_events WHERE author_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM posts WHERE author_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM import_runs WHERE user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM books WHERE title LIKE $1`, [`%${tag}%`]);
  await owner.query(`DELETE FROM student_guardians WHERE student_id IN (SELECT id FROM students WHERE full_name LIKE $1)`, [`%${tag}%`]);
  await owner.query(`DELETE FROM students WHERE school_id = $1 AND full_name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM classes WHERE school_id = $1 AND name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM attachments WHERE uploader_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM guardians WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM users WHERE email LIKE $1`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM education_levels WHERE name LIKE $1`, [`%${tag}%`]);
  await owner.query(`DELETE FROM shifts WHERE name LIKE $1`, [`%${tag}%`]);
  await owner.query('COMMIT');
  await owner.query(`UPDATE school_settings SET security = $2 WHERE school_id = $1`, [SCHOOL, JSON.stringify(originalSecurity)]);
  await owner.end();
  const { pool } = await import('../apps/web/src/lib/db.ts');
  await pool().end();
});


const T = (rows: string[][]) => rows;
const created = async (q: string, p: unknown[]) => (await owner.query(q, p)).rowCount;

test('quem importa o quê (mesma permissão de criar na tela)', { skip }, async () => {
  assert.deepEqual(I.availableAreas(act('admin')).sort(), ['alunos', 'equipe', 'eventos', 'livros', 'responsaveis', 'turmas']);
  assert.deepEqual(I.availableAreas(act('sec')).sort(), ['alunos', 'equipe', 'eventos', 'responsaveis', 'turmas']);
  assert.deepEqual(I.availableAreas(act('bib')), ['livros']);
  assert.deepEqual(I.availableAreas(act('prof')), []);
  assert.deepEqual(I.availableAreas(act('mae')), []);
  await rejects(() => I.run(act('bib'), 'turmas', 'a.csv', T([['nome', 'ano'], ['X', '2030']]), false), C.ForbiddenError);
  await rejects(() => I.run(act('prof'), 'livros', 'a.csv', T([['titulo'], ['X']]), false), C.ForbiddenError);
  await rejects(() => I.history(act('mae')), C.ForbiddenError);
});

test('livros: prévia não grava; confirmação grava; repetidos (sistema e arquivo) ignorados; histórico', { skip }, async () => {
  const rows = T([['titulo', 'autor', 'codigo', 'exemplares'], [`Livro A ${tag}`, 'X', `C1${tag}`, '2'], [`Livro B ${tag}`, '', '', ''], [`Livro A ${tag}`, 'X', `C1${tag}`, '2'], ['', '', '', ''], [`Livro C ${tag}`, '', '', 'zero']]);
  const prev = await I.run(act('bib'), 'livros', 'acervo.csv', rows, false);
  assert.deepEqual([prev.read, prev.created, prev.skipped, prev.failed, prev.committed], [4, 2, 1, 1, false]);
  assert.equal(await created(`SELECT 1 FROM books WHERE title LIKE $1`, [`%${tag}%`]), 0);
  assert.equal((await I.history(act('bib'))).filter((h) => h.fileName === 'acervo.csv').length, 0);
  const done = await I.run(act('bib'), 'livros', 'acervo.csv', rows, true);
  assert.deepEqual([done.created, done.skipped, done.failed], [2, 1, 1]);
  assert.equal(await created(`SELECT 1 FROM books WHERE title LIKE $1`, [`%${tag}%`]), 2);
  // Segunda vez: tudo já existe.
  const again = await I.run(act('bib'), 'livros', 'acervo2.csv', rows, true);
  assert.deepEqual([again.created, again.skipped], [0, 3]);
  const h = (await I.history(act('bib'))).filter((x) => x.fileName.startsWith('acervo'));
  assert.deepEqual(h.map((x) => [x.fileName, x.areaLabel, x.userName, x.created]), [['acervo2.csv', 'Livros', 'bib', 0], ['acervo.csv', 'Livros', 'bib', 2]]);
  assert.equal((await owner.query(`SELECT 1 FROM audit_log WHERE action = 'import.completed' AND actor_user_id = $1`, [ids.bib])).rowCount, 2);
  // Nome de arquivo com caminho é reduzido ao nome.
  await I.run(act('bib'), 'livros', 'C:\\pasta\\sub\\x.csv', T([['titulo'], [`Livro D ${tag}`]]), true);
  assert.equal((await I.history(act('bib')))[0]!.fileName, 'x.csv');
});

test('turmas: nível e turno precisam existir; mesma turma e ano é ignorada', { skip }, async () => {
  const lvl = await mk(`INSERT INTO education_levels (school_id, name) VALUES ($1, $2) RETURNING id`, [SCHOOL, `Nivel ${tag}`]);
  const rows = T([['nome', 'ano', 'nivel', 'turno'], [`T1 ${tag}`, '2090', `Nivel ${tag}`, ''], [`T2 ${tag}`, '2090', 'Inexistente', ''], [`T1 ${tag}`, '2090', '', ''], [`T3 ${tag}`, '2091', '', '']]);
  const r = await I.run(act('sec'), 'turmas', 't.csv', rows, true);
  assert.deepEqual([r.created, r.skipped, r.failed], [2, 1, 1]);
  assert.match(r.issues.find((i) => i.line === 3)!.message, /nível “Inexistente” não existe/);
  assert.equal((await owner.query(`SELECT education_level_id FROM classes WHERE name = $1`, [`T1 ${tag}`])).rows[0].education_level_id, lvl);
  assert.equal((await I.run(act('sec'), 'turmas', 't.csv', rows, true)).created, 0);
});

test('alunos e responsáveis: aluno existente e vínculo comparados; aluno não encontrado vira erro da linha', { skip }, async () => {
  const alunos = T([['nome', 'data_nascimento', 'responsavel', 'email_responsavel', 'parentesco'], [`Ana ${tag}`, '05/03/2018', 'Mãe da Ana', `mae.${tag}@teste.invalid`, 'Mãe'], [`Bia ${tag}`, '10/10/2017', '', '', '']]);
  const prev = await I.run(act('sec'), 'alunos', 'alunos.csv', alunos, false);
  assert.equal(prev.created, 2);
  assert.equal(await created(`SELECT 1 FROM students WHERE full_name = ANY($1)`, [[`Ana ${tag}`, `Bia ${tag}`]]), 0);
  const done = await I.run(act('sec'), 'alunos', 'alunos.csv', alunos, true);
  assert.deepEqual([done.created, done.skipped], [2, 0]);
  assert.equal((await I.run(act('sec'), 'alunos', 'alunos.csv', alunos, true)).created, 0);
  // Arquivo com erro bloqueia a confirmação (a prévia mostra).
  const bad = T([['nome', 'data_nascimento'], ['Sem data', 'x']]);
  assert.equal((await I.run(act('sec'), 'alunos', 'b.csv', bad, false)).failed, 1);
  await rejects(() => I.run(act('sec'), 'alunos', 'b.csv', bad, true), C.ValidationError);
  // Responsáveis: Bia ganha um responsável; repetir ignora; aluno inexistente falha só a linha.
  const resp = T([['aluno', 'data_nascimento_aluno', 'nome', 'email', 'parentesco'], [`Bia ${tag}`, '10/10/2017', `Pai da Bia`, `pai.${tag}@teste.invalid`, 'Pai'], [`Ninguém ${tag}`, '', 'X', '', 'Mãe']]);
  const r1 = await I.run(act('sec'), 'responsaveis', 'r.csv', resp, true);
  assert.deepEqual([r1.created, r1.failed], [1, 1]);
  assert.match(r1.issues.find((i) => i.line === 3)!.message, /não encontrado/);
  const r2 = await I.run(act('sec'), 'responsaveis', 'r.csv', resp, true);
  assert.deepEqual([r2.created, r2.skipped, r2.failed], [0, 1, 1]);
  assert.equal(await created(`SELECT 1 FROM student_guardians sg JOIN students s ON s.id = sg.student_id WHERE s.full_name = $1`, [`Bia ${tag}`]), 1);
});

test('equipe: cria convites com o perfil; e-mail existente ignorado; perfil fora do alcance falha só a linha', { skip }, async () => {
  const rows = T([['nome', 'email', 'perfil'], [`Paulo ${tag}`, `paulo.${tag}@teste.invalid`, 'Professor'], [`Dir ${tag}`, `dir.${tag}@teste.invalid`, 'Direção'], [`Adm ${tag}`, `adm.${tag}@teste.invalid`, 'Administração'], ['Duplicado', mail('sec'), 'Professor']]);
  const bySec = await I.run(act('sec'), 'equipe', 'e.csv', rows, true);
  // A secretaria só atribui professor, auxiliar, biblioteca, cozinha, enfermagem e responsável.
  assert.deepEqual([bySec.created, bySec.skipped, bySec.failed], [1, 1, 2]);
  assert.equal((await owner.query(`SELECT status FROM users WHERE email = $1`, [`paulo.${tag}@teste.invalid`])).rows[0].status, 'invited');
  assert.equal((await owner.query(`SELECT r.key FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE u.email = $1`, [`paulo.${tag}@teste.invalid`])).rows[0].key, 'teacher');
  const byAdmin = await I.run(act('admin'), 'equipe', 'e2.csv', rows, true);
  assert.deepEqual([byAdmin.created, byAdmin.skipped], [2, 2]); // Direção e Administração agora; Paulo e Duplicado já existem
});

test('eventos: valem para a escola toda; mesmo título e data ignorado; data passada é erro', { skip }, async () => {
  const d = new Date(Date.now() + 40 * 86400000);
  const br = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  const rows = T([['titulo', 'data', 'hora', 'local'], [`Feira ${tag}`, br, '09:00', 'Pátio'], [`Dia livre ${tag}`, br, '', ''], [`Velho ${tag}`, '01/01/2020', '', '']]);
  const r = await I.run(act('sec'), 'eventos', 'ev.csv', rows, true);
  assert.deepEqual([r.created, r.skipped, r.failed], [2, 0, 1]);
  const ev = (await owner.query(`SELECT e.title, e.all_day, a.kind FROM calendar_events e JOIN event_audiences a ON a.event_id = e.id WHERE e.title LIKE $1 ORDER BY e.title`, [`%${tag}`])).rows;
  assert.deepEqual(ev, [{ title: `Dia livre ${tag}`, all_day: true, kind: 'school' }, { title: `Feira ${tag}`, all_day: false, kind: 'school' }]);
  assert.equal((await I.run(act('sec'), 'eventos', 'ev.csv', rows, true)).created, 0);
});

test('arquivo vazio ou sem as colunas obrigatórias: relatório com o erro, nada gravado', { skip }, async () => {
  const r = await I.run(act('bib'), 'livros', 'v.csv', T([['autor'], ['x']]), true);
  assert.deepEqual([r.read, r.created], [0, 0]);
  assert.match(r.issues[0]!.message, /Faltam colunas: titulo/);
  assert.equal((await I.history(act('bib'))).some((h) => h.fileName === 'v.csv'), false); // arquivo inválido não é uma importação: fora do histórico
});
