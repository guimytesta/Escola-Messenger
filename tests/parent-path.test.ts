import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parentPath } from '../apps/web/src/lib/nav-groups.ts';

test('Voltar leva ao menu de cima', () => {
  for (const hub of ['/', '/dia-a-dia', '/comunicacao', '/administrativo', '/gerenciar']) assert.equal(parentPath(hub), null);
  assert.equal(parentPath('/calendario'), '/dia-a-dia');
  assert.equal(parentPath('/frequencia'), '/dia-a-dia');
  assert.equal(parentPath('/biblioteca'), '/comunicacao');
  assert.equal(parentPath('/conversas/abc'), '/conversas');
  assert.equal(parentPath('/conversas'), '/comunicacao');
  assert.equal(parentPath('/autorizacoes/abc'), '/autorizacoes');
  assert.equal(parentPath('/autorizacoes'), '/administrativo');
  assert.equal(parentPath('/turma/abc'), '/');
  assert.equal(parentPath('/filho/abc'), '/');
  assert.equal(parentPath('/dia/abc'), '/dia-a-dia');
  assert.equal(parentPath('/alunos/abc'), '/alunos');
  assert.equal(parentPath('/alunos'), '/gerenciar/pessoas');
  assert.equal(parentPath('/gerenciar/pessoas'), '/gerenciar');
  assert.equal(parentPath('/admin/tema'), '/gerenciar');
  assert.equal(parentPath('/responsaveis'), '/gerenciar/pessoas');
  assert.equal(parentPath('/gerenciar/configuracoes'), '/gerenciar');
  assert.equal(parentPath('/admin/frequencia'), '/gerenciar/configuracoes');
  assert.equal(parentPath('/admin/biblioteca'), '/gerenciar/configuracoes');
  assert.equal(parentPath('/admin/aplicativo'), '/gerenciar/configuracoes');
  assert.equal(parentPath('/importar'), '/gerenciar/configuracoes');
  assert.equal(parentPath('/caixa'), '/');
  assert.equal(parentPath('/seguranca'), '/administrativo');
});
