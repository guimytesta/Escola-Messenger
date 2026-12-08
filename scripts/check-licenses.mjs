// Só passam dependências com licença da lista permitida (o código é vendido).
// Uso: node scripts/check-licenses.mjs [diretório_node_modules]
import { readdirSync, readFileSync, existsSync, statSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Permissivas. Qualquer outra (GPL, AGPL, LGPL, MPL, SSPL, BUSL, proprietária, desconhecida) bloqueia.
export const ALLOW = new Set([
  'MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-CLAUSE', 'BSD-3-CLAUSE', 'APACHE-2.0',
  'UNLICENSE', 'CC0-1.0', 'BLUEOAK-1.0.0', 'ZLIB', 'PYTHON-2.0',
]);
// Exceções devem ser raras, justificadas e revisadas. Formato: 'pacote@versão': 'motivo'
// A chave pode ser 'pacote@versão' ou só o nome do pacote.
export const ALLOW_EXCEPTIONS = {
  'caniuse-lite': 'CC-BY-4.0: só dados; exige atribuição, listada no NOTICE.',
  'lightningcss': 'MPL-2.0: usado só no build (Tailwind), sem modificação; não vai na imagem final.',
  'lightningcss-linux-x64-gnu': 'MPL-2.0: binário do lightningcss (build).',
  'lightningcss-linux-x64-musl': 'MPL-2.0: binário do lightningcss (build).',
  // sharp/libvips (LGPL) é opcional do Next; a imagem final o remove (ver deploy/Dockerfile).
  '@img/sharp-libvips-linux-x64': 'LGPL: removido da imagem final.',
  '@img/sharp-libvips-linuxmusl-x64': 'LGPL: removido da imagem final.',
  '@img/sharp-wasm32': 'LGPL: removido da imagem final.',
};

function licenseOf(pkg) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license?.type) return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type ?? l).join(' OR ');
  return 'UNKNOWN';
}

// Expressão SPDX: em "A OR B" basta uma permitida; em "A AND B" todas precisam ser.
export function isAllowed(expr) {
  const tokens = String(expr).match(/\(|\)|[^\s()]+/g) ?? [];
  let i = 0;
  const atom = () => {
    if (tokens[i] === '(') { i++; const v = or(); if (tokens[i] !== ')') throw new Error('expr'); i++; return v; }
    const t = tokens[i++];
    if (t === undefined || /^(AND|OR|WITH)$/i.test(t)) throw new Error('expr');
    if (/^WITH$/i.test(tokens[i] ?? '')) { i += 2; return false; } // exceções SPDX: revisar à mão
    return ALLOW.has(t.toUpperCase());
  };
  const and = () => { let v = atom(); while (/^AND$/i.test(tokens[i] ?? '')) { i++; v = atom() && v; } return v; };
  const or = () => { let v = and(); while (/^OR$/i.test(tokens[i] ?? '')) { i++; v = and() || v; } return v; };
  try { const v = or(); return i === tokens.length && v; } catch { return false; }
}

// Percorre node_modules, inclusive escopos (@x/y) e node_modules aninhados.
function* packages(dir) {
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('.')) continue;
    const p = join(dir, entry);
    if (lstatSync(p).isSymbolicLink()) continue; // pacotes do próprio workspace
    if (!statSync(p).isDirectory()) continue;
    if (entry.startsWith('@')) { yield* packages(p); continue; }
    const manifest = join(p, 'package.json');
    if (existsSync(manifest)) {
      const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
      if (pkg.name && pkg.version) yield pkg;
    }
    const nested = join(p, 'node_modules');
    if (existsSync(nested)) yield* packages(nested);
  }
}

export function scan(nodeModules) {
  const problems = new Map();
  for (const pkg of packages(nodeModules)) {
    const id = `${pkg.name}@${pkg.version}`;
    if (ALLOW_EXCEPTIONS[id] || ALLOW_EXCEPTIONS[pkg.name]) continue;
    const lic = licenseOf(pkg);
    if (!isAllowed(lic)) problems.set(id, { id, license: lic });
  }
  return [...problems.values()];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = process.argv[2] ?? 'node_modules';
  if (!existsSync(dir)) {
    if (existsSync('package-lock.json')) { console.error(`Há package-lock.json mas não há ${dir}: instale antes de verificar.`); process.exit(1); }
    console.log(`Sem dependências instaladas: nada a verificar.`); process.exit(0);
  }
  const problems = scan(dir);
  for (const p of problems) console.error(`BLOQUEADO: ${p.id} (${p.license})`);
  if (problems.length) process.exit(1);
  console.log('Licenças das dependências: OK');
}
