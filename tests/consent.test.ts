// Autorizações digitais contra o PostgreSQL: quem cria, quem responde, público do pedido, prazo, auditoria.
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

const tag = `con${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2040 + (Date.now() % 9);
const today = schoolToday();

type Mod<T> = T extends Promise<infer U> ? U : never;
let K: Mod<typeof import('../apps/web/src/lib/services/consent.ts')>;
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
  [K, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/consent.ts'),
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
  await owner.query(`DELETE FROM consent_requests WHERE created_by IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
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

const tomorrow = addDays(today, 1), nextWeek = addDays(today, 7);
const outing = (o: object = {}) => ({ kind: 'outing', title: 'Zoológico', description: 'Saída às 8h', eventDate: nextWeek, deadline: tomorrow, ...o });

test('quem cria: secretaria, coordenação e administração; validações', { skip }, async () => {
  ids.r1 = await K.create(act('sec'), outing({ classId: ids.c1 }));
  await K.create(act('coord'), { kind: 'image', title: `Fotos ${tag}`, description: 'Uso de imagem no site', deadline: tomorrow });
  await K.create(act('admin'), outing({ title: `Museu ${tag}`, classId: ids.c2 }));
  for (const n of ['prof1', 'mae', 'cozinha']) await rejects(() => K.create(act(n), outing()), C.ForbiddenError);
  ids.rDir = await K.create(act('dir'), outing({ title: `Dir ${tag}`, classId: ids.c1 })); // a direção também cria
  await rejects(() => K.create(act('sec'), outing({ deadline: undefined })), C.ValidationError, /encerramento/);
  await rejects(() => K.create(act('sec'), outing({ kind: 'xyz' })), C.ValidationError);
  await rejects(() => K.create(act('sec'), outing({ title: '' })), C.ValidationError);
  await rejects(() => K.create(act('sec'), outing({ eventDate: undefined })), C.ValidationError, /data do passeio/);
  await rejects(() => K.create(act('sec'), outing({ deadline: addDays(today, -1) })), C.ValidationError, /prazo/);
  // Sem "tipo": pedido genérico, data do evento opcional.
  const gen = await K.create(act('sec'), { kind: 'general', title: `Geral ${tag}`, description: 'Texto', deadline: tomorrow, classId: ids.c1 });
  assert.ok(gen);
  await K.remove(act('admin'), gen);
  await rejects(() => K.create(act('sec'), outing({ classId: '00000000-0000-4000-8000-000000000001' })), C.ValidationError);
});

test('família vê só os pedidos aplicáveis ao filho e responde; outra família e equipe não respondem', { skip }, async () => {
  const mine = await K.listForGuardian(act('mae'));
  assert.ok(mine.some((r) => r.requestId === ids.r1 && r.studentId === ids.sA && r.answer === null));
  assert.ok(!mine.some((r) => r.title.includes('Museu'))); // pedido da turma 2
  assert.ok(mine.some((r) => r.title.includes('Fotos'))); // pedido para todos
  assert.ok((await K.listForGuardian(act('paiB'))).some((r) => r.title.includes('Museu')));
  await K.answer(act('mae'), ids.r1!, ids.sA!, 'yes');
  await rejects(() => K.answer(act('paiB'), ids.r1!, ids.sA!, 'yes'), C.ForbiddenError);
  await rejects(() => K.answer(act('paiB'), ids.r1!, ids.sB!, 'yes'), C.NotFoundError); // aluno B não está na turma do pedido
  for (const n of ['sec', 'prof1', 'cozinha']) await rejects(() => K.answer(act(n), ids.r1!, ids.sA!, 'yes'), C.ForbiddenError);
  await rejects(() => K.answer(act('mae'), ids.r1!, ids.sA!, 'talvez'), C.ValidationError);
  assert.equal((await K.listForGuardian(act('mae'))).find((r) => r.requestId === ids.r1)!.answer, 'yes');
  assert.deepEqual(await K.listForGuardian(act('sec')), []);
});

test('responsável muda de ideia até o prazo; histórico na auditoria; avisos genéricos', { skip }, async () => {
  await K.answer(act('mae'), ids.r1!, ids.sA!, 'no');
  await K.answer(act('mae'), ids.r1!, ids.sA!, 'no'); // repetido não gera auditoria
  const a = (await owner.query(`SELECT before->>'answer' AS b, after->>'answer' AS a FROM audit_log WHERE student_id = $1 AND action = 'consent.answered' ORDER BY id`, [ids.sA])).rows;
  assert.deepEqual(a, [{ b: null, a: 'yes' }, { b: 'yes', a: 'no' }]);
  assert.ok((await owner.query(`SELECT 1 FROM notifications WHERE kind = 'consent' AND user_id = $1`, [ids.mae])).rowCount! >= 1);
  assert.equal((await owner.query(`SELECT 1 FROM notifications WHERE kind = 'consent' AND user_id = $1 AND entity_id = $2`, [ids.paiB, ids.r1])).rowCount, 0);
});

test('visão da gestão: totais e detalhe; professor e família sem acesso', { skip }, async () => {
  const row = (await K.listForStaff(act('coord'))).find((r) => r.id === ids.r1)!;
  assert.deepEqual([row.total, row.yes, row.no, row.pending], [2, 0, 1, 1]);
  const d = await K.detail(act('dir'), ids.r1!);
  assert.deepEqual(d.students.map((s) => s.answer).sort(), ['no', null]);
  for (const n of ['prof1', 'mae', 'cozinha']) await rejects(() => K.listForStaff(act(n)), C.ForbiddenError);
  await rejects(() => K.detail(act('mae'), ids.r1!), C.ForbiddenError);
});

test('encerrar e vencer: serviço e banco recusam respostas; pedido não se altera', { skip }, async () => {
  await K.close(act('sec'), ids.r1!);
  await rejects(() => K.close(act('sec'), ids.r1!), C.NotFoundError);
  await rejects(() => K.answer(act('mae'), ids.r1!, ids.sA!, 'yes'), C.ValidationError, /encerrada/);
  await assert.rejects(owner.query(`UPDATE consent_responses SET answer = 'yes' WHERE request_id = $1`, [ids.r1]), /autorização encerrada/);
  await assert.rejects(owner.query(`UPDATE consent_requests SET title = 'outro' WHERE id = $1`, [ids.r1]), /não pode ser alterado/);
  const r2 = await K.create(act('sec'), outing({ title: `Vence ${tag}`, classId: ids.c1 }));
  await owner.query(`ALTER TABLE consent_requests DISABLE TRIGGER guard`);
  await owner.query(`UPDATE consent_requests SET deadline = (now() AT TIME ZONE 'America/Sao_Paulo')::date - 1 WHERE id = $1`, [r2]);
  await owner.query(`ALTER TABLE consent_requests ENABLE TRIGGER guard`);
  await rejects(() => K.answer(act('mae'), r2, ids.sA!, 'yes'), C.ValidationError, /encerrada/);
});

test('direção exclui; planilha só depois de encerrada, com as colunas pedidas; quem não é gestão não baixa', { skip }, async () => {
  const id = await K.create(act('dir'), outing({ title: `Planilha ${tag}`, classId: ids.c1 }));
  await K.answer(act('mae'), id, ids.sA!, 'yes');
  await rejects(() => K.exportXlsx(act('dir'), id), C.ValidationError, /encerrada/);
  await K.close(act('dir'), id);
  const { file, name } = await K.exportXlsx(act('dir'), id);
  assert.match(name, /^autorizacao-Planilha-.*\.xlsx$/);
  assert.equal(file.subarray(0, 2).toString(), 'PK');
  const xml = file.toString('latin1');
  for (const h of ['NOME DO ALUNO', 'TURMA', 'NOME DO RESPONSÁVEL', 'DATA DA ÚLTIMA RESPOSTA', 'RESPOSTA']) assert.ok(file.toString('utf8').includes(h), h);
  assert.ok(xml.includes('Autoriza') && xml.includes('Sem resposta'));
  assert.ok((await owner.query(`SELECT 1 FROM audit_log WHERE action = 'consent.exported' AND entity_id = $1`, [id])).rowCount === 1);
  for (const n of ['prof1', 'mae', 'cozinha']) await rejects(() => K.exportXlsx(act(n), id), C.ForbiddenError);
  // Exclusão: família e professor não excluem; a direção sim, com as respostas.
  for (const n of ['prof1', 'mae']) await rejects(() => K.remove(act(n), id), C.ForbiddenError);
  await K.remove(act('dir'), id);
  assert.equal((await owner.query(`SELECT 1 FROM consent_requests WHERE id = $1`, [id])).rowCount, 0);
  assert.equal((await owner.query(`SELECT 1 FROM consent_responses WHERE request_id = $1`, [id])).rowCount, 0);
  const a = (await owner.query(`SELECT before->>'title' AS t, (before->>'responses')::int AS n FROM audit_log WHERE action = 'consent.deleted' AND entity_id = $1`, [id])).rows;
  assert.deepEqual(a, [{ t: `Planilha ${tag}`, n: 1 }]);
  await rejects(() => K.remove(act('dir'), id), C.NotFoundError);
});

test('direção corrige resposta após o encerramento; vale a anterior até o responsável confirmar', { skip }, async () => {
  const id = await K.create(act('dir'), outing({ title: `Correção ${tag}`, classId: ids.c1 }));
  // Aberta: o responsável responde sozinho.
  await rejects(() => K.requestChange(act('dir'), id, ids.sA!, 'no', 'Família pediu'), C.ValidationError, /aberta/);
  await K.answer(act('mae'), id, ids.sA!, 'yes');
  await K.close(act('dir'), id);
  // Quem pode pedir: só direção e administração.
  for (const n of ['sec', 'coord', 'prof1', 'mae', 'cozinha']) await rejects(() => K.requestChange(act(n), id, ids.sA!, 'no', 'Família pediu'), C.ForbiddenError);
  await rejects(() => K.requestChange(act('dir'), id, ids.sA!, 'yes', 'Igual'), C.ValidationError, /já é a resposta/);
  await rejects(() => K.requestChange(act('dir'), id, ids.sA!, 'no', 'x'), C.ValidationError, /motivo/);
  await rejects(() => K.requestChange(act('dir'), id, ids.sB!, 'no', 'Outra turma'), C.NotFoundError);
  await rejects(() => K.requestChange(act('dir'), id, ids.sA!, 'talvez', 'Motivo válido'), C.ValidationError);
  const before = (await owner.query(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND entity_id = $2`, [ids.mae, id])).rows[0].n;
  await K.requestChange(act('dir'), id, ids.sA!, 'no', 'Família pediu a correção por telefone');
  await rejects(() => K.requestChange(act('admin'), id, ids.sA!, 'no', 'Outra tentativa'), C.ValidationError, /aguardando/);
  // Vale a resposta anterior; o responsável (e só os da família do aluno) é avisado e vê o pedido, com o motivo.
  assert.equal((await K.detail(act('dir'), id)).students.find((s) => s.id === ids.sA)!.answer, 'yes');
  const d1 = (await K.detail(act('dir'), id)).students.find((s) => s.id === ids.sA)!;
  assert.deepEqual([d1.change_status, d1.change_to], ['pending', 'no']);
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND entity_id = $2`, [ids.mae, id])).rows[0].n, before + 1);
  assert.equal((await owner.query(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND entity_id = $2`, [ids.paiB, id])).rows[0].n, 0);
  const mine = (await K.listForGuardian(act('mae'))).find((r) => r.requestId === id)!;
  assert.deepEqual([mine.answer, mine.change?.proposed, mine.change?.reason], ['yes', 'no', 'Família pediu a correção por telefone']);
  assert.equal((await K.listForGuardian(act('paiB'))).find((r) => r.requestId === id), undefined);
  // Só o responsável do aluno decide.
  for (const n of ['paiB', 'dir', 'sec', 'prof1']) await rejects(() => K.decideChange(act(n), mine.change!.id, true), C.ForbiddenError);
  await K.decideChange(act('mae'), mine.change!.id, true);
  const after = (await K.detail(act('dir'), id)).students.find((s) => s.id === ids.sA)!;
  assert.deepEqual([after.answer, after.answered_by, after.change_status], ['no', 'mae', 'confirmed']);
  await rejects(() => K.decideChange(act('mae'), mine.change!.id, true), C.NotFoundError);
  const trail = (await owner.query(`SELECT action FROM audit_log WHERE entity_id = $1 AND action LIKE 'consent.change_%' ORDER BY id`, [id])).rows.map((r) => r.action);
  assert.deepEqual(trail, ['consent.change_requested', 'consent.change_confirmed']);
  // O banco: resposta de pedido encerrado continua travada sem a confirmação; decisão não se refaz nem o pedido se altera.
  await assert.rejects(owner.query(`UPDATE consent_responses SET answer = 'yes' WHERE request_id = $1`, [id]), /autorização encerrada/);
  await assert.rejects(owner.query(`UPDATE consent_response_changes SET status = 'declined', decided_at = now() WHERE request_id = $1`, [id]), /já decidida/);
});

test('correção de "sem resposta": responsável recusa e nada muda; sem responsável com acesso não há como confirmar', { skip }, async () => {
  const id = await K.create(act('admin'), outing({ title: `Sem resposta ${tag}`, classId: ids.c2 }));
  await K.close(act('admin'), id);
  await K.requestChange(act('admin'), id, ids.sB!, 'yes', 'Respondeu em reunião');
  const ch = (await K.listForGuardian(act('paiB'))).find((r) => r.requestId === id)!;
  assert.equal(ch.answer, null);
  assert.equal(ch.change?.proposed, 'yes');
  await K.decideChange(act('paiB'), ch.change!.id, false);
  const d = (await K.detail(act('admin'), id)).students.find((s) => s.id === ids.sB)!;
  assert.deepEqual([d.answer, d.change_status], [null, 'declined']);
  assert.equal((await owner.query(`SELECT 1 FROM consent_responses WHERE request_id = $1`, [id])).rowCount, 0);
  // Pode pedir de novo depois de recusada; aluno sem responsável com conta não aceita pedido.
  await K.requestChange(act('admin'), id, ids.sB!, 'no', 'Nova tentativa');
  const lone = await mk(`INSERT INTO students (school_id, full_name, birth_date) VALUES ($1, $2, '2018-01-01') RETURNING id`, [SCHOOL, `Sozinho ${tag}`]);
  await owner.query(`INSERT INTO class_students (school_id, class_id, student_id) VALUES ($1, $2, $3)`, [SCHOOL, ids.c2, lone]);
  await rejects(() => K.requestChange(act('admin'), id, lone, 'yes', 'Sem ninguém'), C.ValidationError, /não tem responsável/);
});

test('enquete: opções, resposta por opção, contagem, planilha e sem correção pela direção', { skip }, async () => {
  const poll = (o: object = {}) => ({ kind: 'poll', title: `Horário ${tag}`, description: 'Qual horário é melhor?', deadline: tomorrow, options: ['Terça, 18h30', 'Quarta, 19h', 'Sábado, 9h'], classId: ids.c1, ...o });
  // Validações das opções e de quem cria.
  await rejects(() => K.create(act('sec'), poll({ options: ['Só uma'] })), C.ValidationError, /pelo menos 2/);
  await rejects(() => K.create(act('sec'), poll({ options: [] })), C.ValidationError, /pelo menos 2/);
  await rejects(() => K.create(act('sec'), poll({ options: ['A', 'a'] })), C.ValidationError, /repetir/);
  await rejects(() => K.create(act('sec'), poll({ options: Array.from({ length: 9 }, (_, i) => `Op ${i}`) })), C.ValidationError, /No máximo 8/);
  await rejects(() => K.create(act('sec'), poll({ options: ['x'.repeat(81), 'b'] })), C.ValidationError, /80/);
  for (const n of ['prof1', 'mae', 'cozinha']) await rejects(() => K.create(act(n), poll()), C.ForbiddenError);
  const id = await K.create(act('dir'), poll({ options: [' Terça, 18h30 ', 'Quarta, 19h', '', 'Sábado, 9h'] }));
  const opts = (await K.detail(act('dir'), id)).options!;
  assert.deepEqual(opts.map((o) => o.label), ['Terça, 18h30', 'Quarta, 19h', 'Sábado, 9h']); // vazias saem, na ordem, sem espaços nas pontas
  // A família vê as opções e responde com o id da opção; sim/não não vale em enquete.
  const mine = (await K.listForGuardian(act('mae'))).find((r) => r.requestId === id)!;
  assert.deepEqual(mine.options!.map((o) => o.label), opts.map((o) => o.label));
  assert.equal(mine.optionId, null);
  await rejects(() => K.answer(act('mae'), id, ids.sA!, 'yes'), C.ValidationError);
  await rejects(() => K.answer(act('mae'), id, ids.sA!, 'lixo'), C.ValidationError);
  await rejects(() => K.answer(act('mae'), id, ids.sA!, '00000000-0000-4000-8000-000000000000'), C.ValidationError, /opções/);
  await rejects(() => K.answer(act('paiB'), id, ids.sA!, opts[0]!.id), C.ForbiddenError); // outra família
  await rejects(() => K.answer(act('sec'), id, ids.sA!, opts[0]!.id), C.ForbiddenError); // equipe não responde
  await K.answer(act('mae'), id, ids.sA!, opts[0]!.id);
  assert.equal((await K.listForGuardian(act('mae'))).find((r) => r.requestId === id)!.optionId, opts[0]!.id);
  await K.answer(act('mae'), id, ids.sA!, opts[2]!.id); // muda de ideia até o encerramento
  await K.answer(act('avo'), id, ids.sA!, opts[2]!.id); // outro responsável do mesmo aluno: mesma resposta, sem duplicar
  assert.equal((await owner.query(`SELECT 1 FROM consent_responses WHERE request_id = $1`, [id])).rowCount, 1);
  // Opção de outra enquete é recusada.
  const other = await K.create(act('sec'), poll({ title: `Outra ${tag}`, options: ['Sim, vou', 'Não vou'] }));
  const otherOpt = (await K.detail(act('sec'), other)).options![0]!;
  await rejects(() => K.answer(act('mae'), id, ids.sA!, otherOpt.id), C.ValidationError, /opções/);
  // Totais: por opção e sem resposta.
  const row = (await K.listForStaff(act('dir'))).find((r) => r.id === id)!;
  assert.deepEqual(row.choices!.map((c) => [c.label, c.n]), [['Terça, 18h30', 0], ['Quarta, 19h', 0], ['Sábado, 9h', 1]]);
  assert.equal(row.pending, row.total - 1);
  assert.deepEqual([row.yes, row.no], [0, 0]);
  const d = (await K.detail(act('dir'), id)).students.find((s) => s.id === ids.sA)!;
  assert.deepEqual([d.option_label, d.answer], ['Sábado, 9h', null]);
  // Direção não corrige resposta de enquete; planilha só depois de encerrar e com o texto da opção.
  await K.close(act('dir'), id);
  await rejects(() => K.requestChange(act('dir'), id, ids.sA!, 'yes', 'motivo qualquer'), C.ValidationError, /Enquetes não têm correção/);
  await rejects(() => K.answer(act('mae'), id, ids.sA!, opts[0]!.id), C.ValidationError, /encerrada/);
  const x = await K.exportXlsx(act('dir'), id);
  assert.match(x.name, /^enquete-/);
  assert.ok(x.file.includes(Buffer.from('Sábado, 9h')));
  // Banco: enquete encerrada não aceita resposta nem por fora do serviço; excluir leva as opções junto.
  await assert.rejects(owner.query(`UPDATE consent_responses SET option_id = $2 WHERE request_id = $1`, [id, opts[0]!.id]), /autorização encerrada/);
  await K.remove(act('dir'), id);
  assert.equal((await owner.query(`SELECT 1 FROM consent_options WHERE request_id = $1`, [id])).rowCount, 0);
  await K.remove(act('sec'), other);
});
