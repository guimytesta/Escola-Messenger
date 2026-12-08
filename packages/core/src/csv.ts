// Leitura de CSV (aspas, CRLF, BOM, delimitador ; ou ,) e importação de alunos. Sem dependências.

export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delimiter) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else cell += c;
  }
  if (quoted) throw new Error('Aspas não fechadas no arquivo.');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const normalize = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[\s-]+/g, '_');

// Nomes de coluna aceitos (já normalizados) -> campo.
const COLUMNS: Record<string, keyof ImportRow> = {
  nome: 'name', aluno: 'name', nome_do_aluno: 'name',
  data_nascimento: 'birthDate', nascimento: 'birthDate', data_de_nascimento: 'birthDate',
  matricula: 'registration',
  turma: 'className',
  responsavel: 'guardianName', nome_responsavel: 'guardianName',
  email_responsavel: 'guardianEmail', email: 'guardianEmail', e_mail: 'guardianEmail',
  e_mail_responsavel: 'guardianEmail',
  telefone_responsavel: 'guardianPhone', telefone: 'guardianPhone',
  parentesco: 'relationship',
};

interface ImportRow {
  name: string; birthDate: string; registration: string; className: string;
  guardianName: string; guardianEmail: string; guardianPhone: string; relationship: string;
}

export interface ImportGuardian { name: string; email: string | null; phone: string | null; relationship: string }
export interface ImportStudent {
  line: number; name: string; birthDate: string; registration: string | null;
  className: string | null; guardians: ImportGuardian[];
}
export interface ImportIssue { line: number; message: string }

export function parseDate(value: string): string | null {
  const v = value.trim();
  let y: number, m: number, d: number;
  let match = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (match) { d = +match[1]!; m = +match[2]!; y = +match[3]!; }
  else if ((match = v.match(/^(\d{4})-(\d{2})-(\d{2})$/))) { y = +match[1]!; m = +match[2]!; d = +match[3]!; }
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y.toString().padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_IMPORT_ROWS = 2000;

// Linhas com a mesma matrícula (ou mesmo nome e nascimento) são o mesmo aluno com outro responsável.
export function parseStudentImport(text: string, today = new Date()): { students: ImportStudent[]; issues: ImportIssue[] } {
  const issues: ImportIssue[] = [];
  let table: string[][];
  try { table = parseCsv(text); } catch (e) {
    return { students: [], issues: [{ line: 1, message: e instanceof Error ? e.message : 'Arquivo inválido.' }] };
  }
  if (table.length === 0) return { students: [], issues: [{ line: 1, message: 'O arquivo está vazio.' }] };
  const header = table[0]!.map((h) => COLUMNS[normalize(h)]);
  for (const required of ['name', 'birthDate'] as const) {
    if (!header.includes(required)) {
      return { students: [], issues: [{ line: 1, message: `Falta a coluna "${required === 'name' ? 'nome' : 'data_nascimento'}".` }] };
    }
  }
  if (table.length - 1 > MAX_IMPORT_ROWS) {
    return { students: [], issues: [{ line: 1, message: `O arquivo tem mais de ${MAX_IMPORT_ROWS} linhas. Divida em partes.` }] };
  }

  const byKey = new Map<string, ImportStudent>();
  const regs = new Map<string, number>();
  const todayIso = today.toISOString().slice(0, 10);
  for (let i = 1; i < table.length; i++) {
    const line = i + 1;
    const r = {} as ImportRow;
    table[i]!.forEach((value, col) => { const f = header[col]; if (f) r[f] = value.trim(); });
    for (const f of Object.values(COLUMNS)) r[f] ??= '';
    const problems: string[] = [];
    if (!r.name) problems.push('nome do aluno vazio');
    const birth = parseDate(r.birthDate);
    if (!birth) problems.push(`data de nascimento inválida (${r.birthDate || 'vazia'}); use DD/MM/AAAA`);
    else if (birth > todayIso) problems.push('data de nascimento no futuro');
    if (r.guardianEmail && !EMAIL.test(r.guardianEmail)) problems.push(`e-mail do responsável inválido (${r.guardianEmail})`);
    // Sem a coluna "parentesco" no arquivo, assume "Responsável"; com a coluna, ela precisa estar preenchida.
    if (r.guardianName && !r.relationship) { if (header.includes('relationship')) problems.push('informe o parentesco do responsável'); else r.relationship = 'Responsável'; }
    if (!r.guardianName && (r.guardianEmail || r.guardianPhone || r.relationship)) problems.push('dados de responsável sem o nome');
    if (problems.length) { for (const m of problems) issues.push({ line, message: m }); continue; }

    const key = r.registration ? `m:${r.registration}` : `n:${r.name.toLowerCase()}|${birth}`;
    let s = byKey.get(key);
    if (s) {
      if (s.name.toLowerCase() !== r.name.toLowerCase() || s.birthDate !== birth) {
        issues.push({ line, message: `matrícula ${r.registration} repetida com outro aluno (linha ${s.line})` });
        continue;
      }
      if (r.className && s.className && s.className !== r.className) {
        issues.push({ line, message: `turma diferente da informada na linha ${s.line}` });
        continue;
      }
      s.className ??= r.className || null;
    } else {
      if (r.registration && regs.has(r.registration)) {
        issues.push({ line, message: `matrícula ${r.registration} repetida` });
        continue;
      }
      s = { line, name: r.name, birthDate: birth!, registration: r.registration || null, className: r.className || null, guardians: [] };
      byKey.set(key, s);
      if (r.registration) regs.set(r.registration, line);
    }
    if (r.guardianName) {
      s.guardians.push({
        name: r.guardianName, email: r.guardianEmail ? r.guardianEmail.toLowerCase() : null,
        phone: r.guardianPhone || null, relationship: r.relationship,
      });
    }
  }
  return { students: [...byKey.values()], issues };
}
