// Testes dos serviços contra o PostgreSQL: permissões por perfil, cadastros, convites e importação.
// Requer DATABASE_URL (papel escola_app), SCHOOL_ID e as variáveis PG* do dono do banco.
// Os dados criados (marcados com uma etiqueta única) são removidos ao final.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { can } from '../packages/core/src/policy.ts';
import { parseStudentImport } from '../packages/core/src/csv.ts';

const SCHOOL = process.env.SCHOOL_ID;
const skip = !SCHOOL || !process.env.DATABASE_URL ? 'defina SCHOOL_ID e DATABASE_URL' : false;
process.env.AUTH_SECRET ??= 'teste-0123456789abcdef0123456789abcdef';
process.env.PUBLIC_URL ??= 'http://localhost:3000/messenger';
process.env.NEXT_PUBLIC_BASE_PATH ??= '/messenger';

const tag = `svc${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`;
const YEAR = 2090 + (Date.now() % 9); // evita colidir com turmas reais

type Registry = typeof import('../apps/web/src/lib/services/registry.ts');
type Access = typeof import('../apps/web/src/lib/services/access.ts');
type Ctx = typeof import('../apps/web/src/lib/services/context.ts');
type Subj = typeof import('../apps/web/src/lib/services/subject.ts');
let R: Registry, A: Access, C: Ctx, S: Subj;
let owner: pg.Client;
let originalSecurity: unknown;
const ids: Record<string, string> = {};
const actors: Record<string, Awaited<ReturnType<Subj['loadUser']>>> = {};
const act = (name: string) => actors[name]!.actor;

async function user(name: string, role: string, status = 'active') {
  const u = await owner.query(
    `INSERT INTO users (school_id, email, display_name, status) VALUES ($1, $2, $3, $4) RETURNING id`,
    [SCHOOL, mail(name), name, status]);
  const id: string = u.rows[0].id;
  await owner.query(`INSERT INTO user_roles SELECT $1, id FROM roles WHERE school_id = $2 AND key = $3`, [id, SCHOOL, role]);
  await owner.query(`INSERT INTO staff (user_id, school_id) VALUES ($1, $2)`, [id, SCHOOL]);
  ids[name] = id;
  actors[name] = await S.loadUser(id);
  return id;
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
    import('../apps/web/src/lib/services/registry.ts'),
    import('../apps/web/src/lib/services/access.ts'),
    import('../apps/web/src/lib/services/context.ts'),
    import('../apps/web/src/lib/services/subject.ts'),
  ]);
  owner = new pg.Client();
  await owner.connect();
  originalSecurity = (await owner.query(`SELECT security FROM school_settings WHERE school_id = $1`, [SCHOOL])).rows[0]?.security;
  await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}' WHERE school_id = $1`, [SCHOOL]);
  await user('admin', 'school_admin');
  await user('secretaria', 'secretary');
  await user('professor', 'teacher');
  await user('professor2', 'teacher');
  await user('enfermeira', 'nurse');
  await user('cozinha', 'kitchen');
  await user('tecnico', 'technical_admin');
  await user('direcao', 'director');
});

after(async () => {
  if (skip) return;
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`DELETE FROM audit_log WHERE actor_user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM students WHERE school_id = $1 AND full_name LIKE $2`, [SCHOOL, `%${tag}%`]);
  await owner.query(`DELETE FROM classes WHERE school_id = $1 AND school_year >= 2090`, [SCHOOL]);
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

test('estrutura: só quem tem escrita no cadastro cria nível, turno e turma', { skip }, async () => {
  ids.level = await R.createLevel(act('secretaria'), { name: `Infantil ${tag}` });
  ids.shift = await R.createShift(act('admin'), { name: `Manhã ${tag}` });
  ids.classA = await R.createClass(act('secretaria'), { name: `A ${tag}`, schoolYear: YEAR, levelId: ids.level, shiftId: ids.shift });
  ids.classB = await R.createClass(act('secretaria'), { name: `B ${tag}`, schoolYear: YEAR });
  await rejects(() => R.createClass(act('professor'), { name: 'X', schoolYear: YEAR }), C.ForbiddenError);
  await rejects(() => R.createLevel(act('direcao'), { name: 'X' }), C.ForbiddenError);
  await rejects(() => R.createShift(act('enfermeira'), { name: 'X' }), C.ForbiddenError);
  await rejects(() => R.createClass(act('secretaria'), { name: `A ${tag}`, schoolYear: YEAR }), C.ValidationError, /já existe uma turma/i);
  await rejects(() => R.createClass(act('secretaria'), { name: 'Y', schoolYear: 1999 }), C.ValidationError, /Ano letivo/);
  await rejects(() => R.createLevel(act('secretaria'), { name: '   ' }), C.ValidationError, /Informe o nome/);
  const s = await R.listStructure(act('professor'));
  assert.ok(s.classes.some((c) => c.id === ids.classA));
});

test('aluno: validação, matrícula única e auditoria com o aluno afetado', { skip }, async () => {
  const input = { fullName: `Aluno Um ${tag}`, birthDate: '05/03/2018', registration: `R1-${tag}`, classId: ids.classA };
  ids.s1 = await R.createStudent(act('secretaria'), input);
  await rejects(() => R.createStudent(act('secretaria'), { ...input, fullName: `Outro ${tag}` }), C.ValidationError, /matrícula/);
  await rejects(() => R.createStudent(act('secretaria'), { fullName: `X ${tag}`, birthDate: '31/02/2018' }), C.ValidationError, /Data de nascimento/);
  await rejects(() => R.createStudent(act('secretaria'), { fullName: `X ${tag}`, birthDate: '01/01/2999' }), C.ValidationError, /futuro/);
  await rejects(() => R.createStudent(act('professor'), { fullName: `X ${tag}`, birthDate: '01/01/2018' }), C.ForbiddenError);
  const a = await owner.query(`SELECT action, student_id, actor_user_id FROM audit_log WHERE student_id = $1`, [ids.s1]);
  assert.deepEqual(a.rows.map((r) => r.action), ['student.created']);
  assert.equal(a.rows[0].actor_user_id, ids.secretaria);
});

test('cadastro completo só para quem tem vínculo: turma do professor, não a de outro', { skip }, async () => {
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3)`, [SCHOOL, ids.classA, ids.professor]);
  actors.professor = await S.loadUser(ids.professor!);
  const mine = await R.getStudent(act('professor'), ids.s1!);
  assert.equal(mine.canRegistry, true);
  assert.equal(mine.canEdit, false); // professor lê, não edita
  assert.equal(mine.detail?.registration, `R1-${tag}`);

  const other = await R.getStudent(act('professor2'), ids.s1!);
  assert.equal(other.canRegistry, false);
  assert.equal(other.detail, null);
  assert.equal(other.fullName, `Aluno Um ${tag}`); // diretório: nome e turma
  assert.equal(other.className, `A ${tag}`);

  for (const who of ['enfermeira', 'cozinha']) {
    const v = await R.getStudent(act(who), ids.s1!);
    assert.equal(v.detail, null, who);
  }
  const adm = await R.getStudent(act('secretaria'), ids.s1!);
  assert.equal(adm.canEdit, true);
});

test('listagem e busca; inativos ficam fora por padrão', { skip }, async () => {
  const hit = await R.listStudents(act('cozinha'), { q: `um ${tag}` });
  assert.deepEqual(hit.map((s) => s.id), [ids.s1]);
  assert.equal(hit[0]!.className, `A ${tag}`);
  assert.deepEqual(await R.listStudents(act('cozinha'), { q: '%' }), []); // % é literal, não curinga
  await R.updateStudent(act('secretaria'), ids.s1!, { fullName: `Aluno Um ${tag}`, birthDate: '2018-03-05', registration: `R1-${tag}`, status: 'inactive' });
  assert.deepEqual(await R.listStudents(act('secretaria'), { q: tag }), []);
  assert.equal((await R.listStudents(act('secretaria'), { q: tag, includeInactive: true })).length, 1);
  await rejects(() => R.updateStudent(act('professor'), ids.s1!, { fullName: 'X', birthDate: '2018-03-05', status: 'active' }), C.ForbiddenError);
  await R.updateStudent(act('secretaria'), ids.s1!, { fullName: `Aluno Um ${tag}`, birthDate: '2018-03-05', registration: `R1-${tag}`, status: 'active' });
  const log = await owner.query(`SELECT before, after FROM audit_log WHERE student_id = $1 AND action = 'student.updated' ORDER BY id`, [ids.s1]);
  assert.equal(log.rows[0].before.status, 'active');
  assert.equal(log.rows[0].after.status, 'inactive');
});

test('matrícula: uma turma por ano letivo; transferir substitui; turma inativa é recusada', { skip }, async () => {
  await R.enrollStudent(act('secretaria'), ids.s1!, ids.classB!);
  const v = await R.getStudent(act('secretaria'), ids.s1!);
  assert.equal(v.className, `B ${tag}`);
  const n = await owner.query(`SELECT count(*)::int AS n FROM class_students WHERE student_id = $1`, [ids.s1]);
  assert.equal(n.rows[0].n, 1);
  await R.setClassActive(act('secretaria'), ids.classB!, false);
  await rejects(() => R.enrollStudent(act('secretaria'), ids.s1!, ids.classB!), C.ValidationError, /inativa/);
  await R.setClassActive(act('secretaria'), ids.classB!, true);
  await rejects(() => R.enrollStudent(act('professor'), ids.s1!, ids.classA!), C.ForbiddenError);
  await R.enrollStudent(act('secretaria'), ids.s1!, ids.classA!);
});

test('responsáveis: vínculo com sinalização de saúde, reaproveitamento por e-mail e acesso', { skip }, async () => {
  const gid = await R.addGuardian(act('secretaria'), ids.s1!, {
    fullName: `Maria ${tag}`, email: mail('maria').toUpperCase(), phone: '11999990000', relationship: 'Mãe', viewHealth: true, emergencyContact: true,
  });
  ids.maria = gid;
  const again = await R.addGuardian(act('secretaria'), ids.s1!, { fullName: 'Outro nome', email: mail('maria'), relationship: 'Tia' }).catch((e) => e);
  assert.ok(again instanceof Error); // mesmo aluno e mesmo responsável: vínculo já existe
  await rejects(() => R.addGuardian(act('secretaria'), ids.s1!, { fullName: 'Sem parentesco', relationship: '' }), C.ValidationError, /parentesco/);
  await rejects(() => R.addGuardian(act('secretaria'), ids.s1!, { fullName: 'Mail', email: 'x', relationship: 'Pai' }), C.ValidationError, /E-mail/);
  await rejects(() => R.addGuardian(act('professor'), ids.s1!, { fullName: 'X', relationship: 'Pai' }), C.ForbiddenError);

  // Lista de responsáveis: com alunos e situação de acesso; só quem escreve no cadastro.
  const gl = await R.listGuardians(act('secretaria'), { q: `Maria ${tag}` });
  assert.equal(gl.length, 1);
  assert.equal(gl[0]!.id, gid);
  assert.deepEqual(gl[0]!.students.map((x) => [x.id, x.relationship]), [[ids.s1!, 'Mãe']]);
  assert.equal(gl[0]!.hasAccess, false);
  assert.deepEqual((await R.listGuardians(act('secretaria'), { q: 'zzz-inexistente' })), []);
  await rejects(() => R.listGuardians(act('professor')), C.ForbiddenError);

  const v = await R.getStudent(act('secretaria'), ids.s1!);
  const link = v.detail!.guardians.find((g) => g.guardianId === gid)!;
  assert.equal(link.email, mail('maria'));
  assert.equal(link.viewHealth, true);
  assert.equal(link.hasAccess, false);

  await rejects(() => A.grantGuardianAccess(act('professor'), gid), C.ForbiddenError);
  const { link: url } = await A.grantGuardianAccess(act('secretaria'), gid);
  assert.match(url, /^http:\/\/localhost:3000\/messenger\/definir-senha\?token=[\w-]{40,}$/);
  const token = url.split('token=')[1]!;
  const row = await owner.query(`SELECT value FROM auth_verifications WHERE identifier = $1`, [`reset-password:${token}`]);
  assert.equal(row.rowCount, 1);
  // Conta criada como convidada; ainda não entra.
  const u = await owner.query(`SELECT status FROM users WHERE id = $1`, [row.rows[0].value]);
  assert.equal(u.rows[0].status, 'invited');
  assert.equal(await S.loadUser(row.rows[0].value), null);
  ids.mariaUser = row.rows[0].value;
  // Novo link invalida o anterior.
  const { link: url2 } = await A.grantGuardianAccess(act('secretaria'), gid);
  const old = await owner.query(`SELECT 1 FROM auth_verifications WHERE identifier = $1`, [`reset-password:${token}`]);
  assert.equal(old.rowCount, 0);
  assert.notEqual(url2, url);
  const logged = await owner.query(`SELECT after FROM audit_log WHERE action = 'user.access_link_issued' AND actor_user_id = $1`, [ids.secretaria]);
  assert.ok(logged.rows.every((r) => !JSON.stringify(r.after).includes(token)), 'o token não pode ir para a auditoria');
});

test('responsável ativo: só enxerga o próprio filho e saúde conforme o vínculo', { skip }, async () => {
  await owner.query(`UPDATE users SET status = 'active' WHERE id = $1`, [ids.mariaUser]);
  const g = (await S.loadUser(ids.mariaUser!))!;
  assert.equal(g.actor.subject.guardianLinks?.length, 1);
  const t = { schoolId: SCHOOL!, studentId: ids.s1 };
  const other = { schoolId: SCHOOL!, studentId: '00000000-0000-4000-8000-000000000000' };
  const p = (action: 'read' | 'write', res: Parameters<typeof can>[2], target = t) => can(g.actor.subject, action, res, target, { matrix: g.actor.matrix });
  assert.equal(p('read', 'routine'), true);
  assert.equal(p('read', 'routine', other), false);
  assert.equal(p('read', 'infirmary'), true); // view_health
  await R.updateGuardianLink(act('secretaria'), ids.s1!, ids.maria!, { relationship: 'Mãe', viewHealth: false, emergencyContact: true });
  const g2 = (await S.loadUser(ids.mariaUser!))!;
  assert.equal(can(g2.actor.subject, 'read', 'infirmary', t, { matrix: g2.actor.matrix }), false);
  // Responsável não acessa o cadastro nem a lista de alunos.
  await rejects(() => R.listStudents(g.actor), C.ForbiddenError);
  await rejects(() => R.createStudent(g.actor, { fullName: 'X', birthDate: '01/01/2018' }), C.ForbiddenError);
  await rejects(() => A.issueAccessLink(g.actor, ids.admin!), C.ForbiddenError);
  const aud = await owner.query(`SELECT before, after FROM audit_log WHERE action = 'guardian.link_updated' AND student_id = $1`, [ids.s1]);
  assert.equal(aud.rows[0].before.viewHealth, true);
  assert.equal(aud.rows[0].after.viewHealth, false);
  await R.removeGuardianLink(act('secretaria'), ids.s1!, ids.maria!);
  assert.equal((await S.loadUser(ids.mariaUser!))!.actor.subject.guardianLinks?.length, 0);
});

test('convite de equipe: perfis atribuíveis conforme quem convida', { skip }, async () => {
  const base = { name: `Prof Novo ${tag}`, email: mail('novo'), roleKeys: ['teacher'], classIds: [ids.classA!] };
  await rejects(() => A.inviteStaff(act('professor'), base), C.ForbiddenError);
  await rejects(() => A.inviteStaff(act('enfermeira'), base), C.ForbiddenError);
  await rejects(() => A.inviteStaff(act('secretaria'), { ...base, roleKeys: ['coordinator'] }), C.ForbiddenError);
  await rejects(() => A.inviteStaff(act('secretaria'), { ...base, roleKeys: ['school_admin'] }), C.ForbiddenError);
  await rejects(() => A.inviteStaff(act('secretaria'), { ...base, roleKeys: ['guardian'] }), C.ValidationError);
  await rejects(() => A.inviteStaff(act('tecnico'), base), C.ForbiddenError); // técnico não cria perfis escolares
  await rejects(() => A.inviteStaff(act('secretaria'), { ...base, email: 'sem-arroba' }), C.ValidationError, /E-mail/);
  await rejects(() => A.inviteStaff(act('secretaria'), { ...base, roleKeys: [] }), C.ValidationError, /perfil/);
  const ok = await A.inviteStaff(act('secretaria'), base);
  ids.novo = ok.userId;
  assert.match(ok.link, /definir-senha\?token=/);
  await rejects(() => A.inviteStaff(act('secretaria'), base), C.ValidationError, /já existe um usuário/i);
  const cs = await owner.query(`SELECT class_id FROM class_staff WHERE user_id = $1`, [ids.novo]);
  assert.deepEqual(cs.rows.map((r) => r.class_id), [ids.classA]);
  // Administração da escola atribui qualquer perfil; técnico só cria técnico.
  const c = await A.inviteStaff(act('admin'), { name: `Coord ${tag}`, email: mail('coord'), roleKeys: ['coordinator'] });
  ids.coord = c.userId;
  const t = await A.inviteStaff(act('tecnico'), { name: `Tec ${tag}`, email: mail('tec2'), roleKeys: ['technical_admin'] });
  ids.tec2 = t.userId;
  assert.deepEqual(A.assignableRoles(act('tecnico')), ['technical_admin']);
  assert.ok(!A.assignableRoles(act('secretaria')).includes('director'));
  assert.deepEqual(A.assignableRoles(act('professor')), []);
});

test('gestão de contas: não mexe em conta de perfil superior, nem em si mesmo; suspensão derruba sessão', { skip }, async () => {
  await rejects(() => A.issueAccessLink(act('secretaria'), ids.coord!), C.ForbiddenError); // coordenação é perfil superior
  await rejects(() => A.issueAccessLink(act('secretaria'), ids.admin!), C.ForbiddenError);
  await rejects(() => A.setUserStatus(act('admin'), ids.admin!, 'suspended'), C.ValidationError, /própria conta/);
  await rejects(() => A.setUserStatus(act('tecnico'), ids.professor!, 'suspended'), C.ForbiddenError);
  await rejects(() => A.setUserRoles(act('secretaria'), ids.professor2!, ['director']), C.ForbiddenError);
  await rejects(() => A.setUserStatus(act('admin'), ids.novo!, 'suspended'), C.ValidationError, /ainda não definiu/);

  await owner.query(`INSERT INTO auth_sessions (school_id, user_id, token, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')`, [SCHOOL, ids.professor2, `tok-${tag}`]);
  await A.setUserStatus(act('secretaria'), ids.professor2!, 'suspended');
  assert.equal(await S.loadUser(ids.professor2!), null);
  assert.equal((await owner.query(`SELECT 1 FROM auth_sessions WHERE user_id = $1`, [ids.professor2])).rowCount, 0);
  await rejects(() => A.issueAccessLink(act('secretaria'), ids.professor2!), C.ValidationError, /suspensa/);
  await A.setUserStatus(act('secretaria'), ids.professor2!, 'active');
  assert.ok(await S.loadUser(ids.professor2!));

  await A.setUserRoles(act('secretaria'), ids.professor2!, ['assistant']);
  const roles = await owner.query(`SELECT r.key FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1`, [ids.professor2]);
  assert.deepEqual(roles.rows.map((r) => r.key), ['assistant']);
  await A.setStaffClasses(act('secretaria'), ids.professor2!, [ids.classB!]);
  assert.deepEqual([...(await S.loadUser(ids.professor2!))!.actor.subject.classIds!], [ids.classB]);
  const trail = await owner.query(`SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY id`, [ids.professor2]);
  assert.deepEqual(trail.rows.map((r) => r.action), ['user.suspended', 'user.reactivated', 'user.roles_changed', 'staff.classes_changed']);
  assert.ok((await A.listStaff(act('secretaria'))).some((u) => u.id === ids.professor2));
  await rejects(() => A.listStaff(act('professor')), C.ForbiddenError);
});

test('importação: prévia não grava; confirmação grava; reimportar ignora repetidos', { skip }, async () => {
  const csv = [
    'nome;data_nascimento;matricula;turma;responsavel;email_responsavel;parentesco',
    `Ana ${tag};01/02/2017;I1-${tag};A ${tag};Pai da Ana ${tag};pai.${tag}@teste.invalid;Pai`,
    `Ana ${tag};01/02/2017;I1-${tag};A ${tag};Mãe da Ana ${tag};mae.${tag}@teste.invalid;Mãe`,
    `Bia ${tag};03/04/2016;I2-${tag};Turma Que Nao Existe;;;`,
    `Caio ${tag};05/06/2015;;;Pai da Ana ${tag};pai.${tag}@teste.invalid;Tio`,
  ].join('\n');
  const parsed = parseStudentImport(csv);
  assert.deepEqual(parsed.issues, []);

  await rejects(() => R.importStudents(act('professor'), parsed.students, true), C.ForbiddenError);
  const preview = await R.importStudents(act('secretaria'), parsed.students, false);
  assert.equal(preview.students, 2);
  assert.equal(preview.enrolled, 1);
  assert.equal(preview.guardiansCreated, 2); // o pai é reaproveitado pelo e-mail
  assert.equal(preview.guardiansLinked, 3);
  assert.match(preview.issues.map((i) => i.message).join('|'), /turma "Turma Que Nao Existe"/);
  assert.equal((await owner.query(`SELECT 1 FROM students WHERE full_name LIKE $1`, [`%${tag}%`])).rowCount, 1); // só o Aluno Um

  const done = await R.importStudents(act('secretaria'), parsed.students, true);
  assert.equal(done.students, 2);
  assert.equal((await owner.query(`SELECT 1 FROM students WHERE full_name LIKE $1`, [`%${tag}%`])).rowCount, 3);
  const logs = await owner.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'student.created' AND actor_user_id = $1 AND after->>'source' = 'csv'`, [ids.secretaria]);
  assert.equal(logs.rows[0].n, 2);
  assert.equal((await owner.query(`SELECT 1 FROM audit_log WHERE action = 'students.imported' AND actor_user_id = $1`, [ids.secretaria])).rowCount, 1);

  const again = await R.importStudents(act('secretaria'), parsed.students, true);
  assert.equal(again.students, 0);
  assert.equal(again.skipped, 2);
});

test('2FA: política por perfil bloqueia o ator até ativar; administração remove 2FA de quem perdeu o celular', { skip }, async () => {
  const Sec = await import('../apps/web/src/lib/services/security.ts');
  await rejects(() => Sec.setTwoFactorRoles(act('secretaria'), ['nurse']), C.ForbiddenError);
  await rejects(() => Sec.setTwoFactorRoles(act('admin'), ['inexistente']), C.ValidationError);
  await Sec.setTwoFactorRoles(act('admin'), ['nurse', 'teacher']);
  assert.deepEqual((await Sec.getTwoFactorRoles(act('admin'))).sort(), ['nurse', 'teacher']);
  try {
    const nurse = (await S.loadUser(ids.enfermeira!))!;
    assert.equal(nurse.twoFactor.pending, true);
    assert.deepEqual(nurse.actor.subject.roles, []);
    await rejects(() => R.listStudents(nurse.actor), C.ForbiddenError); // sem permissões até ativar

    await owner.query(`UPDATE users SET two_factor_enabled = true WHERE id = $1`, [ids.enfermeira]);
    await owner.query(`INSERT INTO auth_two_factor (school_id, user_id, secret, backup_codes) VALUES ($1, $2, 'x', 'y')`, [SCHOOL, ids.enfermeira]);
    const ok = (await S.loadUser(ids.enfermeira!))!;
    assert.equal(ok.twoFactor.pending, false);
    assert.deepEqual(ok.actor.subject.roles, ['nurse']);
    await R.listStudents(ok.actor);

    await rejects(() => Sec.resetTwoFactor(act('professor'), ids.enfermeira!), C.ForbiddenError);
    await rejects(() => Sec.resetTwoFactor(act('admin'), ids.admin!), C.ValidationError);
    await rejects(() => Sec.resetTwoFactor(act('secretaria'), ids.coord ?? ids.direcao!), C.ForbiddenError); // perfil superior
    await owner.query(`INSERT INTO auth_sessions (school_id, user_id, token, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')`, [SCHOOL, ids.enfermeira, `t2-${tag}`]);
    await Sec.resetTwoFactor(act('secretaria'), ids.enfermeira!);
    assert.equal((await owner.query(`SELECT 1 FROM auth_two_factor WHERE user_id = $1`, [ids.enfermeira])).rowCount, 0);
    assert.equal((await owner.query(`SELECT 1 FROM auth_sessions WHERE user_id = $1`, [ids.enfermeira])).rowCount, 0);
    assert.equal((await S.loadUser(ids.enfermeira!))!.twoFactor.pending, true); // volta a ser exigido
    await rejects(() => Sec.resetTwoFactor(act('secretaria'), ids.enfermeira!), C.ValidationError, /não usa 2FA/);
    const trail = await owner.query(`SELECT action FROM audit_log WHERE action IN ('settings.two_factor_policy_updated', 'user.two_factor_reset') AND actor_user_id = ANY($1) ORDER BY id`, [[ids.admin, ids.secretaria]]);
    assert.deepEqual(trail.rows.map((r) => r.action), ['settings.two_factor_policy_updated', 'user.two_factor_reset']);
  } finally {
    await owner.query(`UPDATE school_settings SET security = '{"twoFactorRoles": []}' WHERE school_id = $1`, [SCHOOL]);
  }
});
