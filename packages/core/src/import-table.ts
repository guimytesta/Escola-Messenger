// Importação por planilha (CSV ou Excel) para todas as áreas: colunas de cada área, leitura da tabela em registros
// validados e arquivos padrão para preenchimento. Sem dependências. Quem grava é o serviço de importação.
import { parseCsv, parseDate } from './csv.ts';
import type { ImportIssue } from './csv.ts';

export type ImportArea = 'alunos' | 'responsaveis' | 'turmas' | 'equipe' | 'livros' | 'eventos';
export interface AreaColumn { key: string; label: string; required?: boolean; example: string; aliases?: string[] }
export interface AreaSpec { label: string; description: string; columns: AreaColumn[]; examples: string[][] }

export const IMPORT_AREAS: Record<ImportArea, AreaSpec> = {
  alunos: {
    label: 'Alunos', description: 'Alunos com turma e responsáveis. Repetidos (mesma matrícula, ou mesmo nome e nascimento) são ignorados.',
    columns: [
      { key: 'nome', label: 'nome', required: true, example: 'Maria Silva', aliases: ['aluno', 'nome_do_aluno'] },
      { key: 'data_nascimento', label: 'data_nascimento', required: true, example: '05/03/2018', aliases: ['nascimento', 'data_de_nascimento'] },
      { key: 'matricula', label: 'matricula', example: '1001' },
      { key: 'turma', label: 'turma', example: '1A' },
      { key: 'responsavel', label: 'responsavel', example: 'Ana Silva', aliases: ['nome_responsavel'] },
      { key: 'email_responsavel', label: 'email_responsavel', example: 'ana@exemplo.com.br', aliases: ['email', 'e_mail', 'e_mail_responsavel'] },
      { key: 'telefone_responsavel', label: 'telefone_responsavel', example: '(11) 99999-0000', aliases: ['telefone'] },
      { key: 'parentesco', label: 'parentesco', example: 'Mãe' },
    ],
    examples: [['Maria Silva', '05/03/2018', '1001', '1A', 'Ana Silva', 'ana@exemplo.com.br', '(11) 99999-0000', 'Mãe'], ['Maria Silva', '05/03/2018', '1001', '1A', 'Carlos Silva', '', '', 'Pai'], ['João Souza', '12/07/2017', '1002', '1B', '', '', '', '']],
  },
  responsaveis: {
    label: 'Responsáveis', description: 'Responsáveis de alunos já cadastrados (o aluno é achado pelo nome). Parentesco é opcional (padrão: Responsável). Quem já está vinculado ao aluno é ignorado.',
    columns: [
      { key: 'aluno', label: 'aluno', required: true, example: 'Maria Silva', aliases: ['nome_do_aluno'] },
      { key: 'data_nascimento_aluno', label: 'data_nascimento_aluno', example: '05/03/2018', aliases: ['nascimento_aluno'] },
      { key: 'nome', label: 'nome', required: true, example: 'Ana Silva', aliases: ['responsavel', 'nome_responsavel'] },
      { key: 'email', label: 'email', example: 'ana@exemplo.com.br', aliases: ['e_mail', 'email_responsavel'] },
      { key: 'telefone', label: 'telefone', example: '(11) 99999-0000' },
      { key: 'parentesco', label: 'parentesco', example: 'Mãe' },
    ],
    examples: [['Maria Silva', '05/03/2018', 'Ana Silva', 'ana@exemplo.com.br', '(11) 99999-0000', 'Mãe']],
  },
  turmas: {
    label: 'Turmas', description: 'Turmas do ano letivo. Nível e turno precisam já existir. Turma com o mesmo nome e ano é ignorada.',
    columns: [
      { key: 'nome', label: 'nome', required: true, example: '1º ano A', aliases: ['turma'] },
      { key: 'ano', label: 'ano', required: true, example: '2026', aliases: ['ano_letivo'] },
      { key: 'nivel', label: 'nivel', example: 'Ensino Fundamental I', aliases: ['nivel_de_ensino'] },
      { key: 'turno', label: 'turno', example: 'Manhã' },
    ],
    examples: [['1º ano A', '2026', 'Ensino Fundamental I', 'Manhã']],
  },
  equipe: {
    label: 'Equipe', description: 'Pessoas da equipe. Cada uma recebe um convite (o link sai em Equipe › Gerar novo link). E-mail já cadastrado é ignorado.',
    columns: [
      { key: 'nome', label: 'nome', required: true, example: 'Paulo Reis' },
      { key: 'email', label: 'email', required: true, example: 'paulo@escola.exemplo', aliases: ['e_mail'] },
      { key: 'perfil', label: 'perfil', required: true, example: 'Professor', aliases: ['cargo_no_sistema'] },
      { key: 'cargo', label: 'cargo', example: 'Professor de Ciências' },
      { key: 'telefone', label: 'telefone', example: '(11) 98888-0000' },
    ],
    examples: [['Paulo Reis', 'paulo@escola.exemplo', 'Professor', 'Professor de Ciências', '(11) 98888-0000']],
  },
  livros: {
    label: 'Livros', description: 'Acervo da biblioteca. Livro com o mesmo código (ou mesmo título e autor) é ignorado.',
    columns: [
      { key: 'titulo', label: 'titulo', required: true, example: 'Dom Casmurro', aliases: ['livro', 'nome'] },
      { key: 'autor', label: 'autor', example: 'Machado de Assis' },
      { key: 'codigo', label: 'codigo', example: 'LIV-0001', aliases: ['tombo', 'codigo_tombo'] },
      { key: 'exemplares', label: 'exemplares', example: '2', aliases: ['quantidade'] },
    ],
    examples: [['Dom Casmurro', 'Machado de Assis', 'LIV-0001', '2']],
  },
  eventos: {
    label: 'Eventos', description: 'Eventos do calendário, para a escola toda. Evento com o mesmo título e data é ignorado.',
    columns: [
      { key: 'titulo', label: 'titulo', required: true, example: 'Feira de ciências', aliases: ['evento', 'nome'] },
      { key: 'data', label: 'data', required: true, example: '10/12/2026' },
      { key: 'hora', label: 'hora', example: '09:00' },
      { key: 'local', label: 'local', example: 'Pátio' },
      { key: 'descricao', label: 'descricao', example: 'Apresentação dos experimentos' },
    ],
    examples: [['Feira de ciências', '10/12/2026', '09:00', 'Pátio', 'Apresentação dos experimentos']],
  },
};

export const IMPORT_AREA_KEYS = Object.keys(IMPORT_AREAS) as ImportArea[];
export const isImportArea = (v: unknown): v is ImportArea => typeof v === 'string' && v in IMPORT_AREAS;
export const MAX_TABLE_ROWS = 2000;

export const normalizeHeader = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[\s-]+/g, '_');

// Perfis aceitos na coluna "perfil" da equipe (nomes em português ou a chave).
export const ROLE_ALIASES: Record<string, string> = {
  professor: 'teacher', professora: 'teacher', professor_a: 'teacher', teacher: 'teacher',
  auxiliar: 'assistant', assistant: 'assistant', secretaria: 'secretary', secretary: 'secretary',
  coordenacao: 'coordinator', coordenador: 'coordinator', coordinator: 'coordinator',
  direcao: 'director', diretor: 'director', director: 'director',
  enfermagem: 'nurse', enfermeira: 'nurse', enfermeiro: 'nurse', nurse: 'nurse',
  cozinha: 'kitchen', kitchen: 'kitchen', biblioteca: 'librarian', bibliotecaria: 'librarian', bibliotecario: 'librarian', librarian: 'librarian',
  administracao: 'school_admin', administrador: 'school_admin', school_admin: 'school_admin',
  tecnico: 'technical_admin', technical_admin: 'technical_admin',
};

export type Record_ = Record<string, string> & { line: number };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Primeira linha = cabeçalho. Devolve registros com todas as colunas da área (vazias = ''), mais o número da linha.
// Linhas com problema não entram nos registros; cada problema vem em `issues` (com a linha).
export function tableToRecords(area: ImportArea, table: string[][], today = new Date()): { records: Record_[]; issues: ImportIssue[] } {
  const spec = IMPORT_AREAS[area];
  const issues: ImportIssue[] = [];
  if (table.length === 0) return { records: [], issues: [{ line: 1, message: 'O arquivo está vazio.' }] };
  const byName = new Map<string, string>();
  for (const c of spec.columns) { byName.set(c.key, c.key); for (const a of c.aliases ?? []) byName.set(a, c.key); }
  const header = table[0]!.map((h) => byName.get(normalizeHeader(h)));
  const missing = spec.columns.filter((c) => c.required && !header.includes(c.key));
  if (missing.length) return { records: [], issues: [{ line: 1, message: `Faltam colunas: ${missing.map((c) => c.label).join(', ')}. Baixe o arquivo padrão para conferir.` }] };
  if (table.length - 1 > MAX_TABLE_ROWS) return { records: [], issues: [{ line: 1, message: `O arquivo tem mais de ${MAX_TABLE_ROWS} linhas. Divida em partes.` }] };

  const todayIso = today.toISOString().slice(0, 10);
  const records: Record_[] = [];
  for (let i = 1; i < table.length; i++) {
    const line = i + 1;
    if (table[i]!.every((v) => String(v ?? '').trim() === '')) continue; // linha totalmente vazia: ignorada
    const r = { line } as Record_;
    for (const c of spec.columns) r[c.key] = '';
    table[i]!.forEach((value, col) => { const k = header[col]; if (k) r[k] = String(value ?? '').trim(); });
    const problems: string[] = [];
    for (const c of spec.columns) if (c.required && !r[c.key]) problems.push(`${c.label} vazio`);
    const date = (k: string, label: string, optional = false) => {
      if (!r[k]) return;
      const d = parseDate(r[k]);
      if (!d) problems.push(`${label} inválida (${r[k]}); use DD/MM/AAAA`); else r[k] = d;
      void optional;
    };
    if (area === 'responsaveis') {
      if (!r.parentesco) r.parentesco = 'Responsável'; // coluna opcional
      date('data_nascimento_aluno', 'data de nascimento do aluno');
      if (r.email && !EMAIL.test(r.email)) problems.push(`e-mail inválido (${r.email})`);
      if (r.email) r.email = r.email.toLowerCase();
    } else if (area === 'turmas') {
      const y = Number(r.ano);
      if (r.ano && (!Number.isInteger(y) || y < 2000 || y > 2100)) problems.push(`ano inválido (${r.ano})`);
    } else if (area === 'equipe') {
      if (r.email && !EMAIL.test(r.email)) problems.push(`e-mail inválido (${r.email})`);
      if (r.email) r.email = r.email.toLowerCase();
      if (r.perfil && !ROLE_ALIASES[normalizeHeader(r.perfil)]) problems.push(`perfil desconhecido (${r.perfil})`);
    } else if (area === 'livros') {
      if (r.exemplares) { const n = Number(r.exemplares); if (!Number.isInteger(n) || n < 1 || n > 999) problems.push(`exemplares inválido (${r.exemplares})`); }
    } else if (area === 'eventos') {
      date('data', 'data');
      if (r.data && r.data < todayIso) problems.push('data no passado');
      if (r.hora && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(r.hora)) problems.push(`hora inválida (${r.hora}); use HH:MM`);
    }
    if (problems.length) { for (const m of problems) issues.push({ line, message: m }); continue; }
    records.push(r);
  }
  return { records, issues };
}

// Arquivo padrão: cabeçalho e linhas de exemplo.
export function modelTable(area: ImportArea, today = new Date()): string[][] {
  let examples = IMPORT_AREAS[area].examples;
  if (area === 'eventos') { // a data de exemplo é sempre daqui a 30 dias, para o arquivo padrão passar na validação
    const d = new Date(today.getTime() + 30 * 86400000);
    examples = examples.map((r) => [r[0]!, `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`, ...r.slice(2)]);
  }
  return [IMPORT_AREAS[area].columns.map((c) => c.label), ...examples];
}

export function tableToCsv(table: string[][], delimiter = ';'): string {
  const cell = (v: string) => (/[";\r\n,]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return table.map((r) => r.map(cell).join(delimiter)).join('\r\n') + '\r\n';
}

// Lê um arquivo de tabela já em texto (CSV) para linhas.
export const csvToTable = (text: string): string[][] => parseCsv(text);
