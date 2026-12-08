// Menu por áreas e pastas: cada perfil só recebe os atalhos a que tem direito, e as turmas e filhos certos.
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

const tag = `nav${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2040 + (Date.now() % 9);
const today = schoolToday();

type Mod<T> = T extends Promise<infer U> ? U : never;
let N: Mod<typeof import('../apps/web/src/lib/nav.ts')>;
let NS: Mod<typeof import('../apps/web/src/lib/nav-server.ts')>;
let G: Mod<typeof import('../apps/web/src/lib/nav-groups.ts')>;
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
  [N, NS, G, C, S] = await Promise.all([
    import('../apps/web/src/lib/nav.ts'), import('../apps/web/src/lib/nav-server.ts'), import('../apps/web/src/lib/nav-groups.ts'),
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
  for (const [n, r] of [['admin', 'school_admin'], ['sec', 'secretary'], ['coord', 'coordinator'], ['dir', 'director'], ['tec', 'technical_admin'], ['enf', 'nurse'], ['bib', 'librarian'], ['prof1', 'teacher'], ['prof2', 'teacher'], ['cozinha', 'kitchen'], ['mae', 'guardian'], ['paiB', 'guardian'], ['avo', 'guardian']] as const) await user(n, r);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.prof1, ids.c2, ids.prof2]);
  for (const [n, st] of [['mae', ids.sA], ['paiB', ids.sB], ['avo', ids.sA]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[n], n, mail(`g${n}`)]);
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, st, g]);
    if (n !== 'avo') await owner.query(`UPDATE student_guardians SET permissions = ARRAY['view_health'] WHERE student_id = $1 AND guardian_id = $2`, [st, g]);
  }
  for (const n of ['admin', 'sec', 'coord', 'dir', 'tec', 'enf', 'bib', 'prof1', 'prof2', 'cozinha', 'mae', 'paiB', 'avo']) actors[n] = (await S.loadUser(ids[n]!))!;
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

const groups = async (n: string, kids = false) => {
  const children = kids ? await NS.myChildRefs(act(n)) : [];
  return N.navigation(act(n), children);
};
const labels = (g: { items: { label: string }[] } | undefined) => g?.items.map((i) => i.label) ?? [];
const byKey = (gs: Awaited<ReturnType<typeof groups>>, k: string) => gs.find((g) => g.key === k);

test('áreas por pasta e cores estáveis', { skip }, () => {
  assert.equal(G.groupOfPath('/'), 'home');
  assert.equal(G.groupOfPath('/turma/abc'), 'home');
  assert.equal(G.groupOfPath('/frequencia'), 'dia');
  assert.equal(G.groupOfPath('/dia/xyz'), 'dia');
  assert.equal(G.groupOfPath('/conversas/123'), 'com');
  assert.equal(G.groupOfPath('/saude/xyz'), 'com');
  assert.equal(G.groupOfPath('/autorizacoes'), 'adm');
  assert.equal(G.groupOfPath('/admin/auditoria'), 'ger');
  assert.equal(G.groupOfPath('/alunos/9'), 'ger');
  assert.equal(G.groupOfPath('/frequenciaX'), 'home'); // prefixo de outro caminho não vale
  assert.equal(G.pastelFor('turma-1'), G.pastelFor('turma-1'));
  assert.ok(G.PASTELS.includes(G.pastelFor('qualquer')));
});

test('professor: frequência, rotina, conversas e recados; nada de gerenciar', { skip }, async () => {
  const g = await groups('prof1');
  assert.deepEqual(labels(byKey(g, 'dia')), ['Calendário', 'Rotina', 'Frequência']);
  assert.deepEqual(labels(byKey(g, 'com')), ['Conversas', 'Recados', 'Biblioteca']); // professor lê o acervo
  assert.equal(byKey(g, 'ger'), undefined);
  assert.ok(!labels(byKey(g, 'adm')).includes('Enquetes'));
  assert.ok(labels(byKey(g, 'adm')).includes('Conta'));
});

test('família: sem frequência nem rotina de professor; atalhos por filho e saúde só com a permissão', { skip }, async () => {
  const g = await groups('mae', true);
  const dia = labels(byKey(g, 'dia'));
  assert.ok(!dia.includes('Frequência') && !dia.includes('Rotina'));
  assert.ok(dia.includes('Calendário') && dia.some((l) => l.startsWith('Dia de ')));
  assert.ok(labels(byKey(g, 'com')).some((l) => l.startsWith('Saúde de ')));
  assert.ok(labels(byKey(g, 'adm')).includes('Enquetes'));
  assert.equal(byKey(g, 'ger'), undefined);
  const avo = await groups('avo', true);
  assert.ok(!labels(byKey(avo, 'com')).some((l) => l.startsWith('Saúde de '))); // sem view_health
  assert.ok(labels(byKey(avo, 'dia')).some((l) => l.startsWith('Dia de ')));
  const kids = await NS.myChildRefs(act('mae'));
  assert.deepEqual(kids.map((k) => [k.id, k.viewHealth]), [[ids.sA, true]]); // só o próprio filho
  assert.deepEqual((await NS.myChildRefs(act('paiB'))).map((k) => k.id), [ids.sB]);
});

test('gerenciar: só quem administra; itens por permissão', { skip }, async () => {
  const adm = byKey(await groups('admin'), 'ger')!;
  assert.deepEqual(labels(adm), ['Aparência', 'Segurança', 'Configurações', 'Auditoria', 'Gestão de pessoas']);
  assert.deepEqual(N.peopleItems(act('admin')).map((i) => i.label), ['Alunos', 'Turmas', 'Equipe', 'Responsáveis']);
  assert.deepEqual(N.configItems(act('admin')).map((i) => i.label), ['Aviso de ausência', 'Biblioteca', 'Aplicativo', 'Importar']);
  const sec = byKey(await groups('sec'), 'ger');
  assert.deepEqual(labels(sec), ['Configurações', 'Gestão de pessoas']); // secretaria importa e cadastra alunos, turmas e responsáveis, sem aparência nem auditoria
  assert.deepEqual(N.peopleItems(act('sec')).map((i) => i.label), ['Alunos', 'Turmas', 'Equipe', 'Responsáveis']);
  assert.deepEqual(N.configItems(act('sec')).map((i) => i.label), ['Importar']);
  assert.deepEqual(labels(byKey(await groups('tec'), 'ger')), ['Aparência', 'Segurança', 'Configurações', 'Gestão de pessoas']); // técnico: configurações e a conta de outros técnicos
  assert.deepEqual(N.peopleItems(act('tec')).map((i) => i.label), ['Equipe']);
  assert.deepEqual(labels(byKey(await groups('dir'), 'ger')), ['Configurações', 'Auditoria']); // direção só importa eventos
  for (const n of ['prof1', 'prof2', 'enf', 'cozinha', 'mae']) assert.equal(byKey(await groups(n, n === 'mae'), 'ger'), undefined, n);
  assert.deepEqual(labels(byKey(await groups('bib'), 'ger')), ['Configurações']); // biblioteca importa só o acervo
});

test('outros perfis: enfermagem, cozinha e biblioteca só veem o que usam', { skip }, async () => {
  const enf = await groups('enf');
  assert.ok(labels(byKey(enf, 'com')).includes('Alertas'));
  assert.ok(!labels(byKey(enf, 'dia')).includes('Frequência'));
  const coz = await groups('cozinha');
  assert.ok(labels(byKey(coz, 'com')).includes('Alertas'));
  assert.ok(!labels(byKey(coz, 'com')).includes('Biblioteca'));
  const bib = await groups('bib');
  assert.ok(labels(byKey(bib, 'com')).includes('Biblioteca'));
  assert.ok(!labels(byKey(bib, 'com')).includes('Alertas'));
  const coord = await groups('coord');
  assert.ok(labels(byKey(coord, 'adm')).includes('Ocorrências') && labels(byKey(coord, 'adm')).includes('Enquetes'));
});

test('pastas de turma: a gestão vê todas; o professor, só as dele; família e cozinha, nenhuma', { skip }, async () => {
  const ofAdmin = (await N.myClasses(act('admin'))).map((c) => c.id);
  assert.ok(ofAdmin.includes(ids.c1!) && ofAdmin.includes(ids.c2!));
  assert.ok((await N.myClasses(act('sec'))).some((c) => c.id === ids.c2));
  assert.deepEqual((await N.myClasses(act('prof1'))).map((c) => c.id).filter((x) => [ids.c1, ids.c2].includes(x)), [ids.c1]);
  assert.deepEqual((await N.myClasses(act('prof2'))).map((c) => c.id).filter((x) => [ids.c1, ids.c2].includes(x)), [ids.c2]);
  const p1 = (await N.myClasses(act('prof1'))).find((c) => c.id === ids.c1)!;
  assert.equal(p1.students, 2);
  assert.ok(G.PASTELS.includes(p1.color));
  for (const n of ['mae', 'cozinha', 'bib']) assert.deepEqual(await N.myClasses(act(n)), [], n);
});
