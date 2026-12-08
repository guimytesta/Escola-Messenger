import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORY_RESOURCE, describeRoutine, isRoutineCategory, validateRoutine } from './routine.ts';

test('alimentação: refeição e quantidade obrigatórias; só valores conhecidos; campos extras descartados', () => {
  assert.deepEqual(validateRoutine('meal', { meal: 'lunch', amount: 'all', note: ' repetiu o arroz ', extra: 'x', __proto__: { x: 1 } }),
    { ok: true, data: { meal: 'lunch', amount: 'all', note: 'repetiu o arroz' } });
  for (const bad of [{}, { meal: 'lunch' }, { amount: 'all' }, { meal: 'ceia', amount: 'all' }, { meal: 'lunch', amount: 'tudo' }, { meal: 'toString', amount: 'all' }, { meal: 'lunch', amount: 'all', note: 'x'.repeat(201) }]) {
    assert.equal(validateRoutine('meal', bad as Record<string, unknown>).ok, false, JSON.stringify(bad));
  }
});

test('sono: horários HH:MM válidos e fim depois do início', () => {
  assert.deepEqual(validateRoutine('sleep', { from: '13:00', to: '14:30' }), { ok: true, data: { from: '13:00', to: '14:30' } });
  for (const bad of [{ from: '14:30', to: '13:00' }, { from: '13:00', to: '13:00' }, { from: '25:00', to: '26:00' }, { from: '9:00', to: '10:00' }, { from: '13:00' }, {}, { from: '13:60', to: '14:00' }]) {
    assert.equal(validateRoutine('sleep', bad).ok, false, JSON.stringify(bad));
  }
});

test('higiene, comportamento, atividade e observação', () => {
  assert.equal(validateRoutine('hygiene', { kind: 'diaper' }).ok, true);
  assert.equal(validateRoutine('hygiene', { kind: 'sauna' }).ok, false);
  assert.equal(validateRoutine('behavior', { mood: 'calm', note: 'brincou com os colegas' }).ok, true);
  assert.equal(validateRoutine('behavior', { mood: 'furioso' }).ok, false);
  assert.equal(validateRoutine('activity', { text: 'Pintura com guache' }).ok, true);
  assert.equal(validateRoutine('activity', { text: '   ' }).ok, false);
  assert.equal(validateRoutine('activity', { text: 'x'.repeat(501) }).ok, false);
  assert.equal(validateRoutine('note', { text: 'x'.repeat(1000) }).ok, true);
  assert.equal(validateRoutine('note', { text: 'x'.repeat(1001) }).ok, false);
  assert.equal(validateRoutine('note', { text: 42 as unknown as string }).ok, false);
  assert.equal(validateRoutine('inexistente' as never, {}).ok, false);
});

test('sono e higiene são dados restritos; alimentação tem recurso próprio', () => {
  assert.equal(CATEGORY_RESOURCE.sleep, 'routine_restricted');
  assert.equal(CATEGORY_RESOURCE.hygiene, 'routine_restricted');
  assert.equal(CATEGORY_RESOURCE.meal, 'routine_meals');
  for (const c of ['activity', 'behavior', 'note'] as const) assert.equal(CATEGORY_RESOURCE[c], 'routine');
  assert.equal(isRoutineCategory('meal'), true);
  assert.equal(isRoutineCategory('toString'), false);
});

test('texto da linha do tempo', () => {
  assert.equal(describeRoutine('meal', { meal: 'lunch', amount: 'half', note: 'sem feijão' }), 'Almoço: comeu metade — sem feijão');
  assert.equal(describeRoutine('sleep', { from: '13:00', to: '14:30' }), 'Dormiu das 13:00 às 14:30');
  assert.equal(describeRoutine('hygiene', { kind: 'bath' }), 'Banho');
  assert.equal(describeRoutine('behavior', { mood: 'happy' }), 'Alegre');
});
