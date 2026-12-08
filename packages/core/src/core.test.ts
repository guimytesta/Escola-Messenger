import { test } from 'node:test';
import assert from 'node:assert/strict';
import { can, scopeFilter, DEFAULT_MATRIX } from './policy.ts';
import type { Subject } from './policy.ts';
import { checkDailyRecordAllowed, checkStatusChange } from './attendance.ts';
import { roleSeedSql } from './seed.ts';

const S1 = 'school-1';
const S2 = 'school-2';

const teacher: Subject = {
  userId: 't1', schoolId: S1, roles: ['teacher'],
  classIds: new Set(['classA']), studentIds: new Set(['kid1', 'kid2']),
};
const guardian: Subject = {
  userId: 'g1', schoolId: S1, roles: ['guardian'],
  guardianLinks: [
    { studentId: 'kid1', permissions: ['view_health'] },
    { studentId: 'kid3', permissions: [] },
  ],
};

test('isolamento entre escolas: tudo negado', () => {
  assert.equal(can(teacher, 'read', 'registry', { schoolId: S2, studentId: 'kid1' }), false);
  const admin: Subject = { userId: 'a', schoolId: S1, roles: ['school_admin'] };
  assert.equal(can(admin, 'admin', 'settings', { schoolId: S2 }), false);
});

test('professor só acessa suas turmas e alunos', () => {
  assert.equal(can(teacher, 'write', 'routine', { schoolId: S1, studentId: 'kid1' }), true);
  assert.equal(can(teacher, 'write', 'routine', { schoolId: S1, classId: 'classA' }), true);
  assert.equal(can(teacher, 'write', 'routine', { schoolId: S1, studentId: 'kid9' }), false);
  assert.equal(can(teacher, 'read', 'routine', { schoolId: S1 }), false);
});

test('responsável só acessa filhos vinculados', () => {
  assert.equal(can(guardian, 'read', 'routine', { schoolId: S1, studentId: 'kid1' }), true);
  assert.equal(can(guardian, 'read', 'routine', { schoolId: S1, studentId: 'kid2' }), false);
  assert.equal(can(guardian, 'write', 'routine', { schoolId: S1, studentId: 'kid1' }), false);
});

test('saúde exige sinalização no vínculo do responsável', () => {
  assert.equal(can(guardian, 'read', 'infirmary', { schoolId: S1, studentId: 'kid1' }), true);
  assert.equal(can(guardian, 'read', 'infirmary', { schoolId: S1, studentId: 'kid3' }), false);
  assert.equal(can(guardian, 'read', 'routine_restricted', { schoolId: S1, studentId: 'kid3' }), false);
});

test('ocorrência só visível ao responsável se liberada', () => {
  const base = { schoolId: S1, studentId: 'kid1' };
  assert.equal(can(guardian, 'read', 'incidents', base), false);
  assert.equal(can(guardian, 'read', 'incidents', { ...base, visibleToGuardian: true }), true);
});

test('cozinha vê alertas, não a enfermaria; enfermeira vê tudo da enfermaria', () => {
  const kitchen: Subject = { userId: 'k', schoolId: S1, roles: ['kitchen'] };
  const nurse: Subject = { userId: 'n', schoolId: S1, roles: ['nurse'] };
  const t = { schoolId: S1, studentId: 'kid1' };
  assert.equal(can(kitchen, 'read', 'infirmary_summary', t), true);
  assert.equal(can(kitchen, 'read', 'infirmary', t), false);
  assert.equal(can(nurse, 'write', 'infirmary', t), true);
});

test('administração técnica não lê dados de alunos', () => {
  const tech: Subject = { userId: 'x', schoolId: S1, roles: ['technical_admin'] };
  const t = { schoolId: S1, studentId: 'kid1' };
  for (const r of ['registry', 'infirmary', 'routine', 'routine_restricted', 'incidents'] as const) {
    assert.equal(can(tech, 'read', r, t), false, r);
  }
  assert.equal(can(tech, 'admin', 'settings', { schoolId: S1 }), true);
});

test('concessão individual vale no escopo e expira', () => {
  const now = new Date('2026-11-14T12:00:00Z');
  const coord: Subject = {
    userId: 'c', schoolId: S1, roles: ['coordinator'],
    grants: [{ resource: 'infirmary', level: 'read', studentId: 'kid1', expiresAt: new Date('2026-11-15T00:00:00Z') }],
  };
  const t = { schoolId: S1, studentId: 'kid1' };
  assert.equal(can(coord, 'read', 'infirmary', t, { now }), true);
  assert.equal(can(coord, 'read', 'infirmary', { schoolId: S1, studentId: 'kid2' }, { now }), false);
  assert.equal(can(coord, 'read', 'infirmary', t, { now: new Date('2026-11-16T00:00:00Z') }), false);
});

test('matriz da escola substitui o padrão', () => {
  const matrix = structuredClone(DEFAULT_MATRIX);
  matrix.teacher.library = ['none', 'linked'];
  assert.equal(can(teacher, 'read', 'library', { schoolId: S1, studentId: 'kid1' }), true);
  assert.equal(can(teacher, 'read', 'library', { schoolId: S1, studentId: 'kid1' }, { matrix }), false);
});

test('scopeFilter para listagens', () => {
  const admin: Subject = { userId: 'a', schoolId: S1, roles: ['school_admin'] };
  assert.equal(scopeFilter(admin, 'read', 'registry'), 'all');
  assert.deepEqual(scopeFilter(teacher, 'read', 'registry'), { classIds: ['classA'], studentIds: ['kid1', 'kid2'] });
  assert.deepEqual(scopeFilter(guardian, 'read', 'infirmary'), { classIds: [], studentIds: ['kid1'] });
  assert.equal(scopeFilter(teacher, 'read', 'audit'), 'none');
});

test('trava de presença para registros diários', () => {
  assert.deepEqual(checkDailyRecordAllowed('present'), { ok: true });
  assert.deepEqual(checkDailyRecordAllowed('absent'), { ok: false, reason: 'absent' });
  assert.deepEqual(checkDailyRecordAllowed('not_recorded'), { ok: false, reason: 'not_recorded' });
  assert.deepEqual(checkDailyRecordAllowed(undefined), { ok: false, reason: 'not_recorded' });
});

test('mudança de presença com registros exige coordenação e justificativa', () => {
  const base = { from: 'present', to: 'absent', hasDailyRecords: true } as const;
  assert.deepEqual(checkStatusChange({ ...base, actorCanOverride: false }), { ok: false, reason: 'has_records' });
  assert.deepEqual(checkStatusChange({ ...base, actorCanOverride: true }), { ok: false, reason: 'justification_required' });
  assert.deepEqual(checkStatusChange({ ...base, actorCanOverride: true, justification: 'Marcado por engano' }), { ok: true });
  assert.deepEqual(checkStatusChange({ from: 'present', to: 'absent', hasDailyRecords: false, actorCanOverride: false }), { ok: true });
  assert.deepEqual(checkStatusChange({ from: 'absent', to: 'present', hasDailyRecords: false, actorCanOverride: false }), { ok: true });
});

test('correção de dia anterior exige coordenação ou secretaria, com justificativa', () => {
  const base = { from: 'absent', to: 'present', hasDailyRecords: false, actorCanOverride: false, isPastDay: true } as const;
  assert.deepEqual(checkStatusChange(base), { ok: false, reason: 'past_day_forbidden' });
  assert.deepEqual(checkStatusChange({ ...base, actorCanCorrectPast: true }), { ok: false, reason: 'justification_required' });
  assert.deepEqual(checkStatusChange({ ...base, actorCanCorrectPast: true, justification: 'Lançado na turma errada' }), { ok: true });
  // Secretaria corrige dia anterior, mas não desfaz presença com registros.
  assert.deepEqual(
    checkStatusChange({ from: 'present', to: 'absent', hasDailyRecords: true, actorCanOverride: false, isPastDay: true, actorCanCorrectPast: true, justification: 'x' }),
    { ok: false, reason: 'has_records' },
  );
});

test('equipe sem turma localiza aluno pelo diretório, sem ler o cadastro', () => {
  const t = { schoolId: S1, studentId: 'kid1' };
  for (const role of ['nurse', 'kitchen', 'librarian'] as const) {
    const s: Subject = { userId: role, schoolId: S1, roles: [role] };
    assert.equal(can(s, 'read', 'directory', t), true, role);
    assert.equal(can(s, 'read', 'registry', t), false, role);
    assert.equal(scopeFilter(s, 'read', 'directory'), 'all', role);
  }
  assert.equal(can(guardian, 'read', 'directory', t), false);
  const tech: Subject = { userId: 'x', schoolId: S1, roles: ['technical_admin'] };
  assert.equal(can(tech, 'read', 'directory', t), false);
});

test('cozinha lê alimentação, não comportamento, sono ou higiene', () => {
  const kitchen: Subject = { userId: 'k', schoolId: S1, roles: ['kitchen'] };
  const t = { schoolId: S1, studentId: 'kid1' };
  assert.equal(can(kitchen, 'read', 'routine_meals', t), true);
  assert.equal(can(kitchen, 'write', 'routine_meals', t), false);
  assert.equal(can(kitchen, 'read', 'routine', t), false);
  assert.equal(can(kitchen, 'read', 'routine_restricted', t), false);
});

test('secretaria não lê a auditoria por padrão', () => {
  const sec: Subject = { userId: 's', schoolId: S1, roles: ['secretary'] };
  assert.equal(can(sec, 'read', 'audit', { schoolId: S1 }), false);
  const dir: Subject = { userId: 'd', schoolId: S1, roles: ['director'] };
  assert.equal(can(dir, 'read', 'audit', { schoolId: S1 }), true);
});

test('seed de papéis é idempotente e escapa aspas', () => {
  const sql = roleSeedSql("school-'1");
  assert.match(sql, /ON CONFLICT \(school_id, key\) DO NOTHING/);
  assert.match(sql, /school-''1/);
  assert.ok(sql.split('\n').length > 50);
  assert.match(sql, /'coordinator', 'Coordenação'/);
});
