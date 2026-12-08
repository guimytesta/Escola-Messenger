import { inflateRawSync } from 'node:zlib';

// Leitura mínima de planilhas .xlsx (primeira aba, valores como texto), sem dependências: ZIP + XML do Office Open XML.
// Aceita texto compartilhado, texto em linha, números, booleanos e datas (pelo formato da célula).
// Recusa arquivos grandes demais depois de descompactados (proteção contra "bomba" de compressão).
const MAX_UNPACKED = 25 * 1024 * 1024;
const MAX_ROWS = 20000;

interface Entry { name: string; method: number; csize: number; offset: number }

function entriesOf(buf: Buffer): Map<string, Entry> {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('Arquivo não é uma planilha .xlsx válida.');
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Entry>();
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Arquivo não é uma planilha .xlsx válida.');
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    out.set(buf.subarray(p + 46, p + 46 + nl).toString('utf8'), { name: '', method: buf.readUInt16LE(p + 10), csize: buf.readUInt32LE(p + 20), offset: buf.readUInt32LE(p + 42) });
    p += 46 + nl + el + cl;
  }
  return out;
}

function read(buf: Buffer, e: Entry): string {
  const nl = buf.readUInt16LE(e.offset + 26), el = buf.readUInt16LE(e.offset + 28);
  const start = e.offset + 30 + nl + el;
  const raw = buf.subarray(start, start + e.csize);
  if (e.method === 0) return raw.toString('utf8');
  if (e.method !== 8) throw new Error('Compressão do arquivo não suportada.');
  return inflateRawSync(raw, { maxOutputLength: MAX_UNPACKED }).toString('utf8');
}

const unescapeXml = (s: string) => s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, g: string) => {
  if (g[0] === '#') return String.fromCodePoint(g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10));
  return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[g]!;
});

const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1]!)).join('');

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/[^A-Za-z]/g, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const DATE_BUILTIN = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
function dateStyles(styles: string | undefined): Set<number> {
  const out = new Set<number>();
  if (!styles) return out;
  const custom = new Map<number, string>();
  for (const m of styles.matchAll(/<numFmt\s[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)) custom.set(+m[1]!, m[2]!);
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '';
  [...xfs.matchAll(/<xf\s[^>]*?numFmtId="(\d+)"/g)].forEach((m, i) => {
    const id = +m[1]!;
    const code = custom.get(id);
    if (DATE_BUILTIN.has(id) || (code && /[dmy]/i.test(code.replace(/\[[^\]]*\]|"[^"]*"|\\./g, '')) && !/^general$/i.test(code))) out.add(i);
  });
  return out;
}

function serialToIso(v: number): string {
  const ms = Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function readXlsx(buf: Buffer): string[][] {
  const files = entriesOf(buf);
  const get = (name: string) => { const e = files.get(name); return e ? read(buf, e) : undefined; };
  const workbook = get('xl/workbook.xml');
  if (!workbook) throw new Error('Arquivo não é uma planilha .xlsx válida.');
  const rid = /<sheet\s[^>]*r:id="([^"]+)"/.exec(workbook)?.[1];
  const rels = get('xl/_rels/workbook.xml.rels') ?? '';
  let target = rid ? new RegExp(`<Relationship\\s[^>]*Id="${rid}"[^>]*Target="([^"]+)"|<Relationship\\s[^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels) : null;
  let path = target?.[1] ?? target?.[2];
  path = path ? (path.startsWith('/') ? path.slice(1) : `xl/${path}`) : 'xl/worksheets/sheet1.xml';
  const sheet = get(path);
  if (!sheet) throw new Error('Não encontrei a primeira aba da planilha.');
  const shared = [...(get('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]!));
  const dates = dateStyles(get('xl/styles.xml'));

  const rows: string[][] = [];
  for (const rm of sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row: string[] = [];
    for (const cm of (rm[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1]!, body = cm[2] ?? '';
      const ref = /\br="([A-Za-z]+\d+)"/.exec(attrs)?.[1];
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? 'n';
      const style = Number(/\bs="(\d+)"/.exec(attrs)?.[1] ?? -1);
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value = '';
      if (type === 's') value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = texts(body);
      else if (type === 'b') value = v === '1' ? 'VERDADEIRO' : 'FALSO';
      else if (v !== undefined) value = type === 'str' || type === 'e' ? unescapeXml(v) : dates.has(style) && Number.isFinite(Number(v)) ? serialToIso(Number(v)) : v;
      const i = ref ? colIndex(ref) : row.length;
      while (row.length < i) row.push('');
      row[i] = value;
    }
    rows.push(row);
    if (rows.length > MAX_ROWS) throw new Error('A planilha tem linhas demais. Divida em partes.');
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
