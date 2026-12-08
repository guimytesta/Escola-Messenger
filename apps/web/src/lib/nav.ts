import { and, asc, eq, sql } from 'drizzle-orm';
import { scopeFilter } from '@escola/core';
import type { Resource } from '@escola/core';
import { db, schema } from './db.ts';
import { canManageUsers } from './services/access.ts';
import { allowed } from './services/context.ts';
import { availableAreas } from './services/imports.ts';
import type { Actor } from './services/context.ts';
import { pastelFor } from './nav-groups.ts';
import type { GroupKey, Pastel } from './nav-groups.ts';

// Estrutura do menu: o que cada pessoa vê em cada área. Só descreve links; a permissão de verdade
// continua sendo conferida dentro dos serviços e das páginas de destino.
export interface NavItem { href: string; label: string; text: string; color: Pastel; badge?: 'chats' | 'posts' }
export interface NavGroup { key: Exclude<GroupKey, 'home'>; label: string; href: string; text: string; items: NavItem[] }
export interface ChildRef { id: string; name: string; viewHealth: boolean; classId?: string }

export function navigation(actor: Actor, children: ChildRef[] = []): NavGroup[] {
  const subject = actor.subject, matrix = actor.matrix;
  const staff = subject.roles.some((r) => r !== 'guardian');
  const scope = (action: 'read' | 'write', r: Resource) => scopeFilter(subject, action, r, { matrix });
  const can = (action: 'read' | 'write' | 'admin', r: Resource) => allowed(actor, action, r);
  const first = (n: string) => n.split(' ')[0] ?? n;

  const dia: NavItem[] = [];
  if (can('read', 'calendar')) dia.push({ href: '/calendario', label: 'Calendário', text: 'Eventos e reuniões', color: 'sky' });
  if (staff && scope('read', 'routine') !== 'none') dia.push({ href: '/rotina', label: 'Rotina', text: 'Alimentação, sono e higiene', color: 'mint' });
  if (staff && scope('read', 'attendance') !== 'none') dia.push({ href: '/frequencia', label: 'Frequência', text: 'Presença do dia', color: 'sun' });
  for (const c of children) dia.push({ href: `/dia/${c.id}`, label: `Dia de ${first(c.name)}`, text: 'Presença, rotina e livros', color: pastelFor(c.id) });

  const com: NavItem[] = [
    { href: '/conversas', label: 'Conversas', text: 'Famílias e equipe', color: 'coral', badge: 'chats' },
    { href: '/mural', label: 'Recados', text: 'Mural da escola', color: 'sky', badge: 'posts' },
  ];
  if (staff && scope('read', 'infirmary_summary') === 'all') com.push({ href: '/saude', label: 'Alertas', text: 'Saúde e medicamentos', color: 'tang' });
  for (const c of children.filter((x) => x.viewHealth)) com.push({ href: `/saude/${c.id}`, label: `Saúde de ${first(c.name)}`, text: 'Alertas e medicamentos', color: 'tang' });
  if (staff && scope('read', 'library') !== 'none') com.push({ href: '/biblioteca', label: 'Biblioteca', text: 'Acervo e empréstimos', color: 'mint' });

  const adm: NavItem[] = [];
  if (staff ? scope('read', 'authorizations') === 'all' : children.length > 0) adm.push({ href: '/autorizacoes', label: 'Enquetes', text: 'Autorizações e enquetes', color: 'sun' });
  if (staff && scope('read', 'incidents') !== 'none') adm.push({ href: '/ocorrencias', label: 'Ocorrências', text: 'Registro e liberação', color: 'coral' });
  adm.push({ href: '/seguranca', label: 'Conta', text: 'Senha e verificação em duas etapas', color: 'sky' });
  adm.push({ href: '/aplicativo', label: 'Aplicativo e avisos', text: 'Instalar e escolher avisos', color: 'lilac' });

  const ger: NavItem[] = [];
  if (can('admin', 'settings')) {
    ger.push({ href: '/admin/tema', label: 'Aparência', text: 'Cores, logotipo e ícone', color: 'coral' });
    ger.push({ href: '/admin/seguranca', label: 'Segurança', text: 'Duas etapas por perfil', color: 'sky' });
  }
  if (configItems(actor).length > 0) ger.push({ href: '/gerenciar/configuracoes', label: 'Configurações', text: 'Ausência, biblioteca, aplicativo e importação', color: 'tang' });
  if (can('read', 'audit')) ger.push({ href: '/admin/auditoria', label: 'Auditoria', text: 'Quem fez o quê e quando', color: 'lilac' });
  if (peopleItems(actor).length > 0) ger.push({ href: '/gerenciar/pessoas', label: 'Gestão de pessoas', text: 'Alunos, turmas, equipe e responsáveis', color: 'mint' });

  const groups: NavGroup[] = [
    { key: 'dia', label: 'Dia a dia', href: '/dia-a-dia', text: 'Calendário, rotina e frequência', items: dia },
    { key: 'com', label: 'Comunicação', href: '/comunicacao', text: 'Conversas, recados e alertas', items: com },
    { key: 'adm', label: 'Administrativo', href: '/administrativo', text: 'Enquetes, ocorrências e conta', items: adm },
    { key: 'ger', label: 'Gerenciar', href: '/gerenciar', text: 'Configurações e pessoas da escola', items: ger },
  ];
  return groups.filter((g) => g.items.length > 0);
}

// Itens de "Configurações": aviso de ausência e biblioteca (configurações da escola) e importação (quem cadastra).
export function configItems(actor: Actor): NavItem[] {
  const out: NavItem[] = [];
  if (allowed(actor, 'admin', 'settings')) {
    out.push({ href: '/admin/frequencia', label: 'Aviso de ausência', text: 'Mensagem às famílias', color: 'tang' });
    out.push({ href: '/admin/biblioteca', label: 'Biblioteca', text: 'Prazo e limite de livros', color: 'mint' });
    out.push({ href: '/admin/aplicativo', label: 'Aplicativo', text: 'Avisos do app nas lojas', color: 'lilac' });
  }
  if (availableAreas(actor).length > 0) out.push({ href: '/importar', label: 'Importar', text: 'Planilhas de todas as áreas', color: 'sky' });
  return out;
}

// Itens de "Gestão de pessoas": só quem cadastra alunos e turmas ou gerencia a equipe.
export function peopleItems(actor: Actor): NavItem[] {
  const out: NavItem[] = [];
  if (allowed(actor, 'write', 'registry')) {
    out.push({ href: '/alunos', label: 'Alunos', text: 'Cadastro e vínculos', color: 'mint' });
    out.push({ href: '/estrutura', label: 'Turmas', text: 'Estrutura e matrículas', color: 'sun' });
  }
  if (canManageUsers(actor)) out.push({ href: '/equipe', label: 'Equipe', text: 'Convites e perfis', color: 'coral' });
  if (allowed(actor, 'write', 'registry')) out.push({ href: '/responsaveis', label: 'Responsáveis', text: 'Contatos e acesso', color: 'lilac' });
  return out;
}

export interface MyClass { id: string; name: string; year: number; students: number; color: Pastel }

// Turmas do menu inicial ("pastas"): a gestão vê todas; o restante, as turmas em que atua.
export async function myClasses(actor: Actor): Promise<MyClass[]> {
  const subject = actor.subject;
  if (!subject.roles.some((r) => r !== 'guardian')) return [];
  const wide = (['attendance', 'routine', 'registry', 'incidents', 'coordination'] as const)
    .some((r) => scopeFilter(subject, 'read', r, { matrix: actor.matrix }) === 'all');
  const rows = await db().select({
    id: schema.classes.id, name: schema.classes.name, year: schema.classes.schoolYear,
    students: sql<number>`(select count(*)::int from class_students cs join students s on s.id = cs.student_id where cs.class_id = "classes"."id" and s.status = 'active')`,
  }).from(schema.classes).where(and(eq(schema.classes.active, true))).orderBy(asc(schema.classes.name));
  return rows.filter((c) => wide || subject.classIds?.has(c.id)).map((c) => ({ ...c, color: pastelFor(c.id) }));
}
