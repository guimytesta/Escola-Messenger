import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isAllowed, scan } from './check-licenses.mjs';

test('só licenças da lista permitida passam', () => {
  for (const ok of ['MIT', 'Apache-2.0', 'ISC', 'BSD-3-Clause', '(MIT OR GPL-3.0)', 'MIT AND ISC', '(MIT OR Apache-2.0) AND BSD-2-Clause']) {
    assert.equal(isAllowed(ok), true, ok);
  }
  for (const bad of [
    'GPL-3.0', 'AGPL-3.0-only', 'SSPL-1.0', 'UNLICENSED', 'UNKNOWN', 'GPL-2.0 AND MIT',
    'LGPL-3.0', 'MPL-2.0', 'EPL-2.0', 'CC-BY-SA-4.0', 'Proprietary', 'SEE LICENSE IN LICENSE.txt',
    'BUSL-1.1', 'GPL-2.0 WITH Classpath-exception-2.0', '', 'MIT OR',
  ]) assert.equal(isAllowed(bad), false, bad);
});

test('varredura detecta pacote proibido com escopo e aninhado', () => {
  const nm = mkdtempSync(join(tmpdir(), 'nm-'));
  const add = (dir, pkg) => { mkdirSync(join(nm, dir), { recursive: true }); writeFileSync(join(nm, dir, 'package.json'), JSON.stringify(pkg)); };
  add('good', { name: 'good', version: '1.0.0', license: 'MIT' });
  add('@s/bad', { name: '@s/bad', version: '2.0.0', license: 'AGPL-3.0' });
  add('nolic', { name: 'nolic', version: '0.1.0' });
  add('good/node_modules/deep', { name: 'deep', version: '3.0.0', license: 'LGPL-2.1' });
  const ids = scan(nm).map((p) => p.id).sort();
  assert.deepEqual(ids, ['@s/bad@2.0.0', 'deep@3.0.0', 'nolic@0.1.0']);
});
