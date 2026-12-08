import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, isIsoDate, schoolToday } from './dates.ts';

test('hoje é o dia do fuso da escola, não o do servidor (UTC)', () => {
  // 02:30 UTC de 15/11 ainda é 14/11 às 23:30 em São Paulo
  assert.equal(schoolToday(new Date('2026-11-15T02:30:00Z')), '2026-11-14');
  assert.equal(schoolToday(new Date('2026-11-15T03:00:00Z')), '2026-11-15');
  assert.equal(schoolToday(new Date('2026-11-15T14:00:00Z')), '2026-11-15');
});

test('datas: formato estrito, dias impossíveis e soma de dias', () => {
  for (const ok of ['2026-02-28', '2028-02-29', '2026-12-31']) assert.equal(isIsoDate(ok), true, ok);
  for (const bad of ['2026-02-29', '2026-13-01', '2026-1-1', '26-01-01', '2026-01-01T00:00', '', 'ontem']) assert.equal(isIsoDate(bad), false, bad);
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});
