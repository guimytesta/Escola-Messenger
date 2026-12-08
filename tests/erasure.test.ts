// Exclusão definitiva de aluno: quem pode, confirmação, cascata completa, arquivos, auditoria sem o nome, outros alunos intactos.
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

const tag = `ers${Date.now()}`;
const mail = (n: string) => `${n}.${tag}@teste.invalid`.toLowerCase();
const YEAR = 2040 + (Date.now() % 9);
const today = schoolToday();

type Mod<T> = T extends Promise<infer U> ? U : never;
let X: Mod<typeof import('../apps/web/src/lib/services/student-erasure.ts')>;
let ST: Mod<typeof import('../apps/web/src/lib/storage.ts')>;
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
  [X, ST, C, S] = await Promise.all([
    import('../apps/web/src/lib/services/student-erasure.ts'), import('../apps/web/src/lib/storage.ts'),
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
  for (const [n, r] of [['admin', 'school_admin'], ['sec', 'secretary'], ['enf', 'nurse'], ['prof1', 'teacher'], ['prof2', 'teacher'], ['cozinha', 'kitchen'], ['mae', 'guardian'], ['paiB', 'guardian'], ['avo', 'guardian']] as const) await user(n, r);
  await owner.query(`INSERT INTO class_staff (school_id, class_id, user_id) VALUES ($1, $2, $3), ($1, $4, $5)`, [SCHOOL, ids.c1, ids.prof1, ids.c2, ids.prof2]);
  for (const [n, st] of [['mae', ids.sA], ['paiB', ids.sB], ['avo', ids.sA]] as const) {
    const g = await mk(`INSERT INTO guardians (school_id, user_id, full_name, email) VALUES ($1, $2, $3, $4) RETURNING id`, [SCHOOL, ids[n], n, mail(`g${n}`)]);
    await owner.query(`INSERT INTO student_guardians (school_id, student_id, guardian_id, relationship) VALUES ($1, $2, $3, 'Mãe')`, [SCHOOL, st, g]);
    if (n !== 'avo') await owner.query(`UPDATE student_guardians SET permissions = ARRAY['view_health'] WHERE student_id = $1 AND guardian_id = $2`, [st, g]);
  }
  for (const n of ['admin', 'sec', 'enf', 'prof1', 'prof2', 'cozinha', 'mae', 'paiB', 'avo']) actors[n] = (await S.loadUser(ids[n]!))!;
});

after(async () => {
  if (skip) return;
  await owner.query('BEGIN');
  await owner.query(`SET LOCAL app.audit_purge = 'on'`);
  await owner.query(`SET LOCAL app.attendance_override = 'on'`);
  await owner.query(`DELETE FROM audit_log WHERE actor_user_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM attachments WHERE uploader_id IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM consent_requests WHERE created_by IN (SELECT id FROM users WHERE email LIKE $1)`, [`%.${tag}@teste.invalid`]);
  await owner.query(`DELETE FROM books WHERE school_id = $1 AND title LIKE $2`, [SCHOOL, `%${tag}%`]);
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
const count = async (table: string, col: string, id: string) => (await owner.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${col} = $1`, [id])).rows[0].n as number;
const onDisk = async (key: string) => { try { await ST.storage().get(key); return true; } catch { return false; } };

test('seed: aluno com dados em todos os módulos e um colega intacto', { skip }, async () => {
  const sid = ids.sA!, other = ids.sB!;
  await owner.query(`INSERT INTO attendance_records (school_id, student_id, record_date, status, changed_by) VALUES ($1,$2,$3,'present',$4), ($1,$5,$3,'present',$4)`, [SCHOOL, sid, today0, ids.prof1, other]);
  await owner.query(`INSERT INTO routine_entries (school_id, student_id, record_date, category, data, created_by) VALUES ($1,$2,$3,'note','{"text":"x"}',$4), ($1,$5,$3,'note','{"text":"y"}',$4)`, [SCHOOL, sid, today0, ids.prof1, other]);
  await owner.query(`INSERT INTO health_alerts (school_id, student_id, kind, description, created_by) VALUES ($1,$2,'allergy','Amendoim',$3)`, [SCHOOL, sid, ids.enf]);
  await owner.query(`INSERT INTO incidents (school_id, student_id, occurred_on, kind, severity, description, created_by) VALUES ($1,$2,$3,'other','low','x',$4)`, [SCHOOL, sid, today0, ids.prof1]);
  const med = await mk(`INSERT INTO medications (school_id, student_id, name, dose, schedule, start_date, end_date, status, submitted_by, decided_by, decided_at) VALUES ($1,$2,'Med','1','x',$3,$3,'validated',$4,$5,now()) RETURNING id`, [SCHOOL, sid, today0, ids.mae, ids.enf]);
  await owner.query(`INSERT INTO medication_administrations (school_id, medication_id, student_id, administered_on, dose_given, administered_by) VALUES ($1,$2,$3,$4,'1',$5)`, [SCHOOL, med, sid, today0, ids.enf]);
  const book = await mk(`INSERT INTO books (school_id, title) VALUES ($1, $2) RETURNING id`, [SCHOOL, `Livro ${tag}`]);
  await owner.query(`INSERT INTO book_loans (school_id, book_id, student_id, loaned_on, due_on, loaned_by) VALUES ($1,$2,$3,$4,$4,$5)`, [SCHOOL, book, sid, today0, ids.enf]);
  const req = await mk(`INSERT INTO consent_requests (school_id, kind, title, description, created_by) VALUES ($1,'image','Fotos ${tag}','x',$2) RETURNING id`, [SCHOOL, ids.admin]);
  await owner.query(`INSERT INTO consent_responses (school_id, request_id, student_id, answer, answered_by) VALUES ($1,$2,$3,'yes',$4), ($1,$2,$5,'yes',$4)`, [SCHOOL, req, sid, ids.mae, other]);
  const conv = await mk(`INSERT INTO conversations (school_id, student_id, kind, created_by) VALUES ($1,$2,'classroom',$3) RETURNING id`, [SCHOOL, sid, ids.mae]);
  const msg = await mk(`INSERT INTO messages (school_id, conversation_id, sender_id, body) VALUES ($1,$2,$3,'oi') RETURNING id`, [SCHOOL, conv, ids.mae]);
  ids.keyMsg = 'ab/' + 'c'.repeat(32); ids.keyMed = 'ab/' + 'd'.repeat(32); ids.keyOther = 'ab/' + 'e'.repeat(32);
  for (const k of [ids.keyMsg, ids.keyMed, ids.keyOther]) await ST.storage().put(k!, pngSmall());
  await owner.query(`INSERT INTO attachments (school_id, uploader_id, message_id, mime, size, storage_key) VALUES ($1,$2,$3,'image/png',70,$4)`, [SCHOOL, ids.mae, msg, ids.keyMsg]);
  await owner.query(`INSERT INTO attachments (school_id, uploader_id, medication_id, mime, size, storage_key) VALUES ($1,$2,$3,'image/png',70,$4)`, [SCHOOL, ids.mae, med, ids.keyMed]);
  await owner.query(`INSERT INTO attachments (school_id, uploader_id, mime, size, storage_key) VALUES ($1,$2,'image/png',70,$3)`, [SCHOOL, ids.mae, ids.keyOther]); // anexo solto de outra pessoa/uso
  await owner.query(`INSERT INTO notifications (school_id, user_id, kind, entity_id) VALUES ($1,$2,'health',$3), ($1,$2,'attendance',$3)`, [SCHOOL, ids.mae, sid]);
  assert.equal(await count('attendance_records', 'student_id', sid), 1);
});

test('só a administração da escola exclui; confirmação e motivo são obrigatórios', { skip }, async () => {
  for (const n of ['sec', 'enf', 'prof1', 'cozinha', 'mae']) await rejects(() => X.deleteStudent(act(n), ids.sA!, { confirmName: `Ana ${tag}`, reason: 'pedido do titular' }), C.ForbiddenError);
  await rejects(() => X.deleteStudent(act('admin'), ids.sA!, { confirmName: 'Outro Nome', reason: 'pedido do titular' }), C.ValidationError, /não confere/);
  await rejects(() => X.deleteStudent(act('admin'), ids.sA!, { confirmName: `Ana ${tag}`, reason: 'ok' }), C.ValidationError, /motivo/);
  await rejects(() => X.deleteStudent(act('admin'), '00000000-0000-4000-8000-000000000001', { confirmName: 'x', reason: 'pedido do titular' }), C.NotFoundError);
  assert.equal(await count('students', 'id', ids.sA!), 1); // nada foi excluído
});

test('exclusão: tudo do aluno sai (inclusive arquivos), o colega e os responsáveis ficam, auditoria sem o nome', { skip }, async () => {
  const r = await X.deleteStudent(act('admin'), ids.sA!, { confirmName: `  ana   ${tag.toUpperCase()} `, reason: 'Pedido do titular em 2026' }); // tolera caixa e espaços
  assert.equal(r.files, 2);
  assert.equal(r.counts.attendance_records, 1);
  assert.equal(r.counts.medication_administrations, 1);
  for (const [t, c] of [['students', 'id'], ['attendance_records', 'student_id'], ['routine_entries', 'student_id'], ['health_alerts', 'student_id'], ['incidents', 'student_id'], ['medications', 'student_id'],
    ['medication_administrations', 'student_id'], ['book_loans', 'student_id'], ['consent_responses', 'student_id'], ['conversations', 'student_id'], ['student_guardians', 'student_id'], ['notifications', 'entity_id']] as const) {
    assert.equal(await count(t, c, ids.sA!), 0, t);
  }
  assert.equal(await onDisk(ids.keyMsg!), false, 'arquivo da conversa ficou no disco');
  assert.equal(await onDisk(ids.keyMed!), false, 'receita ficou no disco');
  assert.equal(await onDisk(ids.keyOther!), true, 'arquivo alheio foi apagado');
  // colega intacto
  for (const [t, c] of [['students', 'id'], ['attendance_records', 'student_id'], ['routine_entries', 'student_id'], ['consent_responses', 'student_id'], ['student_guardians', 'student_id']] as const) assert.equal(await count(t, c, ids.sB!), 1, `colega: ${t}`);
  // responsável permanece
  assert.equal((await owner.query(`SELECT 1 FROM guardians WHERE user_id = $1`, [ids.mae])).rowCount, 1);
  // auditoria: quem, quando, motivo e contagens; nunca o nome
  const a = (await owner.query(`SELECT actor_user_id, after FROM audit_log WHERE student_id = $1 AND action = 'student.deleted'`, [ids.sA])).rows;
  assert.equal(a.length, 1);
  assert.equal(a[0].actor_user_id, ids.admin);
  assert.equal(a[0].after.reason, 'Pedido do titular em 2026');
  assert.ok(!JSON.stringify(a[0]).toLowerCase().includes('ana '), 'nome na auditoria');
  await rejects(() => X.deleteStudent(act('admin'), ids.sA!, { confirmName: `Ana ${tag}`, reason: 'pedido do titular' }), C.NotFoundError); // já não existe
});
