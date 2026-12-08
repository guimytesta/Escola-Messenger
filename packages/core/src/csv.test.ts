import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseDate, parseStudentImport } from './csv.ts';

const today = new Date('2026-11-14T12:00:00Z');

test('CSV: aspas, vírgula dentro do campo, CRLF, BOM e delimitador ;', () => {
  assert.deepEqual(parseCsv('﻿a;b\r\n"x;y";"he said ""hi"""\r\n'), [['a', 'b'], ['x;y', 'he said "hi"']]);
  assert.deepEqual(parseCsv('a,b\n1,2\n\n3,4'), [['a', 'b'], ['1', '2'], ['3', '4']]);
  assert.deepEqual(parseCsv('a;b\n"linha\nquebrada";2'), [['a', 'b'], ['linha\nquebrada', '2']]);
  assert.throws(() => parseCsv('a;b\n"aberta;2'), /Aspas/);
});

test('datas: DD/MM/AAAA e ISO; recusa datas impossíveis', () => {
  assert.equal(parseDate('05/03/2018'), '2018-03-05');
  assert.equal(parseDate('2018-03-05'), '2018-03-05');
  assert.equal(parseDate('31/02/2018'), null);
  assert.equal(parseDate('2018/03/05'), null);
  assert.equal(parseDate(''), null);
});

test('importação: colunas com acento e ordem livre; mesmo aluno com dois responsáveis', () => {
  const csv = [
    'Responsável;Nome;Data de Nascimento;Matrícula;Turma;Parentesco;E-mail',
    'Maria Souza;João Pedro;05/03/2018;1001;1A;Mãe;MARIA@x.com',
    'Carlos Souza;João Pedro;05/03/2018;1001;1A;Pai;',
    ';Ana Lima;2017-11-30;1002;1B;;',
  ].join('\n');
  const { students, issues } = parseStudentImport(csv, today);
  assert.deepEqual(issues, []);
  assert.equal(students.length, 2);
  assert.equal(students[0]!.guardians.length, 2);
  assert.equal(students[0]!.guardians[0]!.email, 'maria@x.com');
  assert.equal(students[0]!.className, '1A');
  assert.equal(students[1]!.guardians.length, 0);
});

test('importação: erros por linha, sem abortar as demais', () => {
  const csv = [
    'nome;data_nascimento;matricula;responsavel;parentesco;email_responsavel',
    ';01/01/2018;1;;;',
    'Beto;32/01/2018;2;;;',
    'Caio;01/01/2030;3;;;',
    'Dani;01/01/2018;4;Mãe da Dani;;',
    'Edu;01/01/2018;5;Pai;Pai;sem-arroba',
    'Fabi;01/01/2018;6;;;',
    'Gui;01/01/2018;6;;;',
    'Hugo;01/01/2018;7;;;',
  ].join('\n');
  const { students, issues } = parseStudentImport(csv, today);
  assert.deepEqual(students.map((s) => s.name), ['Fabi', 'Hugo']);
  const lines = issues.map((i) => i.line);
  assert.deepEqual(lines, [2, 3, 4, 5, 6, 8]);
  assert.match(issues.find((i) => i.line === 3)!.message, /data de nascimento inválida/);
  assert.match(issues.find((i) => i.line === 4)!.message, /futuro/);
  assert.match(issues.find((i) => i.line === 5)!.message, /parentesco/);
  assert.match(issues.find((i) => i.line === 6)!.message, /e-mail/);
  assert.match(issues.find((i) => i.line === 8)!.message, /repetida/);
});

test('importação: cabeçalho obrigatório e arquivo vazio', () => {
  assert.match(parseStudentImport('turma;matricula\n1A;1', today).issues[0]!.message, /Falta a coluna/);
  assert.match(parseStudentImport('', today).issues[0]!.message, /vazio/);
  assert.match(parseStudentImport('nome;data_nascimento\n"x;1', today).issues[0]!.message, /Aspas/);
});

test('importação: mesmo nome e nascimento sem matrícula funde; turma conflitante é recusada', () => {
  const csv = [
    'nome;data_nascimento;turma;responsavel;parentesco',
    'Lia;01/01/2018;1A;Mãe;Mãe',
    'Lia;01/01/2018;1A;Pai;Pai',
    'Lia;01/01/2018;1B;Tia;Tia',
  ].join('\n');
  const { students, issues } = parseStudentImport(csv, today);
  assert.equal(students.length, 1);
  assert.equal(students[0]!.guardians.length, 2);
  assert.equal(issues.length, 1);
  assert.match(issues[0]!.message, /turma diferente/);
});

test('sem a coluna parentesco, o responsável entra como "Responsável"; com a coluna vazia, é erro', () => {
  const ok = parseStudentImport('nome;data_nascimento;responsavel;email_responsavel\nAna;05/03/2018;Marta;marta@exemplo.com\n', new Date('2026-11-26'));
  assert.deepEqual(ok.issues, []);
  assert.equal(ok.students[0]!.guardians[0]!.relationship, 'Responsável');
  const bad = parseStudentImport('nome;data_nascimento;responsavel;parentesco\nAna;05/03/2018;Marta;\n', new Date('2026-11-26'));
  assert.match(bad.issues[0]!.message, /parentesco/);
});
