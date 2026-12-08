import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AUDIT_MAP, AUDIT_TABS, classifyAudit } from './audit-map.ts';

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out); else if (/\.tsx?$/.test(f)) out.push(p);
  }
  return out;
}

test('toda ação gravada no código tem aba e balão na tabela de correspondência', () => {
  const used = new Set<string>();
  for (const f of walk(new URL('../../../apps/web/src', import.meta.url).pathname)) {
    for (const m of readFileSync(f, 'utf8').matchAll(/action: '([a-z_]+\.[a-z_]+)'/g)) used.add(m[1]!);
  }
  const missing = [...used].filter((a) => !AUDIT_MAP[a]);
  assert.deepEqual(missing, [], 'adicione estas ações em packages/core/src/audit-map.ts');
  assert.ok(used.size > 30);
});

test('abas válidas, ação desconhecida cai em Outros', () => {
  for (const c of Object.values(AUDIT_MAP)) assert.ok((AUDIT_TABS as readonly string[]).includes(c.tab) && c.balloon && c.label);
  assert.deepEqual(classifyAudit('x.y'), { tab: 'Outros', balloon: 'Outros', label: 'x.y' });
  assert.equal(classifyAudit('consent.deleted').balloon, 'Autorizações');
});
