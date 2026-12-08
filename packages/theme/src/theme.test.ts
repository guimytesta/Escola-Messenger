import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_THEME, LEGACY_DEFAULT, isLegacyDefault, buildThemeCss, contrast, onColor, validateTheme } from './theme.ts';

test('contraste preto/branco é 21:1', () => {
  assert.ok(Math.abs(contrast('#000000', '#ffffff') - 21) < 0.01);
});

test('tema padrão é válido e gera CSS com as três variantes', () => {
  assert.deepEqual(validateTheme(DEFAULT_THEME), []);
  const css = buildThemeCss(DEFAULT_THEME);
  assert.match(css, /:root\{--color-primary:#1c1a17/);
  assert.match(css, /:root\[data-theme="dark"\]/);
  assert.match(css, /prefers-color-scheme:dark/);
});

test('cor inválida e baixo contraste são rejeitados', () => {
  const bad = structuredClone(DEFAULT_THEME);
  bad.light.primary = 'azul';
  assert.ok(validateTheme(bad).some((e) => e.includes('cor inválida')));

  const low = structuredClone(DEFAULT_THEME);
  low.light.text = '#cccccc';
  assert.ok(validateTheme(low).some((e) => e.includes('texto sobre fundo')));
  assert.throws(() => buildThemeCss(low), /Tema inválido/);
});

test('onColor escolhe branco em fundo escuro e preto em fundo claro', () => {
  assert.equal(onColor('#1d4e89'), '#ffffff');
  assert.equal(onColor('#ffe08a'), '#111111');
});

test('fonte fora da lista é rejeitada', () => {
  const bad = structuredClone(DEFAULT_THEME) as any;
  bad.font = 'comic';
  assert.ok(validateTheme(bad).some((e) => e.includes('fonte inválida')));
});

test('padrão anterior é reconhecido e o tema padrão usa as fontes do produto', () => {
  assert.ok(isLegacyDefault(LEGACY_DEFAULT));
  assert.ok(!isLegacyDefault(DEFAULT_THEME));
  const css = buildThemeCss(DEFAULT_THEME);
  assert.match(css, /--font-display:var\(--f-display/);
});
