// Áreas do menu principal e a que área pertence cada caminho (sem dependências: usado também no navegador).
export type GroupKey = 'home' | 'dia' | 'com' | 'adm' | 'ger';
export type Pastel = 'coral' | 'sun' | 'tang' | 'sky' | 'lilac' | 'mint';
export const PASTELS: Pastel[] = ['sky', 'sun', 'coral', 'mint', 'lilac', 'tang'];

const PREFIXES: [GroupKey, string[]][] = [
  ['dia', ['/dia-a-dia', '/calendario', '/rotina', '/frequencia', '/dia/']],
  ['com', ['/comunicacao', '/conversas', '/mural', '/saude', '/biblioteca']],
  ['adm', ['/administrativo', '/autorizacoes', '/ocorrencias', '/seguranca', '/aplicativo', '/notificacoes']],
  ['ger', ['/gerenciar', '/admin', '/alunos', '/estrutura', '/equipe', '/importar', '/responsaveis']],
];

export function groupOfPath(pathname: string): GroupKey {
  for (const [key, prefixes] of PREFIXES) {
    if (prefixes.some((p) => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`))) return key;
  }
  return 'home';
}

// Cor estável por identificador (cada turma ou filho mantém sempre a sua cor).
export function pastelFor(id: string): Pastel {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PASTELS[h % PASTELS.length]!;
}

// "Voltar" leva ao menu de cima (não à página anterior do histórico). null = já está num menu.
export const HUB_PATH: Record<GroupKey, string> = { home: '/', dia: '/dia-a-dia', com: '/comunicacao', adm: '/administrativo', ger: '/gerenciar' };
const FIXED_PARENT: Record<string, string> = {
  '/gerenciar/pessoas': '/gerenciar', '/gerenciar/configuracoes': '/gerenciar', '/alunos': '/gerenciar/pessoas', '/estrutura': '/gerenciar/pessoas', '/equipe': '/gerenciar/pessoas',
  '/responsaveis': '/gerenciar/pessoas', '/importar': '/gerenciar/configuracoes', '/admin/frequencia': '/gerenciar/configuracoes', '/admin/biblioteca': '/gerenciar/configuracoes', '/admin/aplicativo': '/gerenciar/configuracoes', '/caixa': '/', '/notificacoes': '/caixa',
};
const DETAIL_PARENT: Record<string, string> = {
  turma: '/', filho: '/', perfil: '/', dia: '/dia-a-dia', rotina: '/rotina', ocorrencias: '/ocorrencias', saude: '/saude',
  alunos: '/alunos', conversas: '/conversas', autorizacoes: '/autorizacoes',
};
export function parentPath(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (Object.values(HUB_PATH).includes(path)) return null;
  if (FIXED_PARENT[path]) return FIXED_PARENT[path]!;
  const [first, second] = path.split('/').filter(Boolean);
  if (first === 'admin') return '/gerenciar';
  if (first && second && DETAIL_PARENT[first]) return DETAIL_PARENT[first]!;
  return HUB_PATH[groupOfPath(path)];
}
