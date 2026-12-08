// Gera o NOTICE com as dependências de produção (as que vão para a imagem), suas licenças e origem.
// Uso: node scripts/gen-notice.mjs          (grava NOTICE)
//      node scripts/gen-notice.mjs --check  (falha se o NOTICE estiver desatualizado; usado no CI)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const rows = [];
for (const [path, meta] of Object.entries(lock.packages)) {
  if (!path || meta.link || meta.dev) continue;
  const manifestPath = join(path, 'package.json');
  const pkg = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
  const name = pkg.name ?? path.split('node_modules/').pop();
  const lic = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? meta.license ?? 'UNKNOWN';
  let repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? pkg.homepage ?? '';
  repo = repo.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://');
  if (name.startsWith('@escola/')) continue; // código próprio
  if (name.startsWith('@img/')) continue; // sharp/libvips (LGPL): opcional do Next, removido da imagem final (deploy/Dockerfile)
  rows.push({ name, version: pkg.version ?? meta.version, lic, repo });
}
rows.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const seen = new Set();
const unique = rows.filter((r) => { const k = `${r.name}@${r.version}`; if (seen.has(k)) return false; seen.add(k); return true; });

const text = [
  'escola-messenger — avisos de terceiros',
  '',
  'Este software inclui os componentes de código aberto listados abaixo, cada um sob a sua própria licença',
  '(o texto completo de cada licença acompanha o pacote correspondente em node_modules e no repositório indicado).',
  'Todas as licenças são permissivas; o repositório bloqueia GPL, AGPL, SSPL, BUSL e licenças desconhecidas',
  '(npm run license:check).',
  'Observação: sharp/libvips (LGPL), dependência opcional do Next.js, não é distribuído: a imagem final o remove (deploy/Dockerfile).',
  '',
  'Atribuição exigida:',
  '- caniuse-lite (CC-BY-4.0): dados de compatibilidade de navegadores, © Ben Briggs e colaboradores, https://github.com/browserslist/caniuse-lite',
  '  Usado apenas durante a construção (build); licença CC-BY-4.0 em https://creativecommons.org/licenses/by/4.0/',
  '- Inter (SIL OFL 1.1), © The Inter Project Authors, https://github.com/rsms/inter',
  '- Bricolage Grotesque (SIL OFL 1.1), © The Bricolage Grotesque Project Authors, https://github.com/ateliertriay/bricolage',
  '  Fontes empacotadas no aplicativo (apps/web/src/app/fonts, com o texto das licenças).',
  '',
  `Dependências de produção (${unique.length}):`,
  '',
  ...unique.map((r) => `${r.name}@${r.version} — ${r.lic}${r.repo ? ` — ${r.repo}` : ''}`),
  '',
].join('\n');

if (process.argv.includes('--check')) {
  const cur = existsSync('NOTICE') ? readFileSync('NOTICE', 'utf8') : '';
  if (cur !== text) { console.error('NOTICE desatualizado: rode "npm run notice" e versione o resultado.'); process.exit(1); }
  console.log('NOTICE: OK');
} else {
  writeFileSync('NOTICE', text);
  console.log(`NOTICE gravado (${unique.length} pacotes).`);
}
