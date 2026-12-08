import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IMPORT_AREA_KEYS, IMPORT_AREAS, csvToTable, isImportArea, modelTable, tableToCsv, tableToRecords } from './import-table.ts';
import { parseStudentImport } from './csv.ts';

const T = new Date('2026-11-25T12:00:00Z');

test('arquivo padrão de cada área é aceito pela própria leitura, sem problemas', () => {
  for (const a of IMPORT_AREA_KEYS) {
    const { records, issues } = tableToRecords(a, csvToTable(tableToCsv(modelTable(a))), T);
    // O exemplo de evento tem data futura; o resto não depende da data.
    assert.deepEqual(issues, [], `${a}: ${JSON.stringify(issues)}`);
    assert.equal(records.length, IMPORT_AREAS[a].examples.length, a);
  }
  const alunos = parseStudentImport(tableToCsv(modelTable('alunos')), T);
  assert.deepEqual(alunos.issues, []);
  assert.equal(alunos.students.length, 2);
});

test('cabeçalho com acentos, maiúsculas e apelidos; coluna obrigatória faltando; linhas ruins ficam de fora', () => {
  const ok = tableToRecords('livros', [['Título', 'AUTOR', 'Tombo', 'Quantidade'], ['Dom Casmurro', 'Machado', 'L1', '2'], ['', 'x', '', ''], ['Sem autor', '', '', 'abc']], T);
  assert.deepEqual(ok.records.map((r) => [r.line, r.titulo, r.codigo, r.exemplares]), [[2, 'Dom Casmurro', 'L1', '2']]);
  assert.deepEqual(ok.issues.map((i) => i.line), [3, 4]);
  const miss = tableToRecords('eventos', [['titulo', 'hora'], ['A', '10:00']], T);
  assert.match(miss.issues[0]!.message, /Faltam colunas: data/);
  assert.deepEqual(tableToRecords('turmas', [], T).issues[0]!.message, 'O arquivo está vazio.');
});

test('validações por área: data, e-mail, ano, perfil, hora e data no passado', () => {
  const ev = tableToRecords('eventos', [['titulo', 'data', 'hora'], ['A', '31/02/2027', ''], ['B', '10/12/2026', '25:00'], ['C', '01/01/2020', ''], ['D', '10/12/2026', '9:30']], T);
  assert.deepEqual(ev.records.map((r) => [r.titulo, r.data, r.hora]), [['D', '2026-12-10', '9:30']]);
  assert.equal(ev.issues.length, 3);
  const eq = tableToRecords('equipe', [['nome', 'email', 'perfil'], ['A', 'a@x', 'Professor'], ['B', 'B@X.COM', 'Diretor'], ['C', 'c@x.com', 'Astronauta']], T);
  assert.deepEqual(eq.records.map((r) => r.email), ['b@x.com']);
  assert.equal(eq.issues.length, 2);
  assert.equal(tableToRecords('turmas', [['nome', 'ano'], ['A', '1999']], T).issues.length, 1);
  assert.equal(tableToRecords('responsaveis', [['aluno', 'nome', 'parentesco', 'email'], ['A', 'B', 'Mãe', 'sem-arroba']], T).issues.length, 1);
});

test('limite de linhas e áreas conhecidas', () => {
  const big = [['titulo'], ...Array.from({ length: 2001 }, (_, i) => [`L${i}`])];
  assert.match(tableToRecords('livros', big, T).issues[0]!.message, /mais de 2000/);
  assert.ok(isImportArea('livros') && !isImportArea('x') && !isImportArea(undefined));
});

test('responsáveis: sem parentesco entra como "Responsável"', () => {
  const r = tableToRecords('responsaveis', [['nome', 'email', 'telefone', 'aluno'], ['Marta', 'm@x.com', '', 'Ana']], T);
  assert.deepEqual(r.issues, []);
  assert.equal(r.records[0]!.parentesco, 'Responsável');
});
