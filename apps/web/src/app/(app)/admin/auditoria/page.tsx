import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { formatDateTime } from '@/lib/dates.ts';
import { Folder } from '@/components/tiles.tsx';
import { pastelFor } from '@/lib/nav-groups.ts';
import * as B from '@/lib/services/audit-browse.ts';

export const metadata: Metadata = { title: 'Auditoria' };

type SP = { perfil?: string; usuario?: string; aba?: string; balao?: string; antes?: string };
const q = (o: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) p.set(k, v);
  const s = p.toString();
  return `/admin/auditoria${s ? `?${s}` : ''}`;
};
const sub = (f: B.Folder) => `${f.count} ${f.count === 1 ? 'registro' : 'registros'} · último ${formatDateTime(f.last)}`;

// Perfil > Usuário > Aba > Balão > Ações. Só leitura; o registro não pode ser alterado nem apagado pelo sistema.
export default async function AuditPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const rows = await guard(() => B.summary(user.actor));

  const crumbs: { label: string; href?: string }[] = [{ label: 'Auditoria', href: sp.perfil ? q({}) : undefined }];
  let body: React.ReactNode;

  if (!sp.perfil) {
    const list = B.profiles(rows);
    body = list.length === 0 ? <p className="card mt-4">Nenhum registro ainda.</p> : (
      <FolderGrid>{list.map((f) => <Folder key={f.key} href={q({ perfil: f.key })} title={f.name} sub={sub(f)} color={pastelFor(f.key)} />)}</FolderGrid>
    );
  } else {
    const prof = B.profiles(rows).find((p) => p.key === sp.perfil);
    crumbs.push({ label: prof?.name ?? 'Perfil', href: sp.usuario ? q({ perfil: sp.perfil }) : undefined });
    if (!sp.usuario) {
      body = <FolderGrid>{B.usersOf(rows, sp.perfil).map((f) => <Folder key={f.key} href={q({ perfil: sp.perfil, usuario: f.key })} title={f.name} sub={sub(f)} color={pastelFor(f.key)} />)}</FolderGrid>;
    } else {
      const name = B.usersOf(rows, sp.perfil).find((u) => u.key === sp.usuario)?.name ?? 'Usuário';
      crumbs.push({ label: name, href: sp.aba ? q({ perfil: sp.perfil, usuario: sp.usuario }) : undefined });
      if (!sp.aba) {
        body = <FolderGrid>{B.tabsOf(rows, sp.usuario).map((f) => <Folder key={f.key} href={q({ perfil: sp.perfil, usuario: sp.usuario, aba: f.key })} title={f.name} sub={sub(f)} color={pastelFor(f.key)} />)}</FolderGrid>;
      } else {
        crumbs.push({ label: sp.aba, href: sp.balao ? q({ perfil: sp.perfil, usuario: sp.usuario, aba: sp.aba }) : undefined });
        if (!sp.balao) {
          body = <FolderGrid>{B.balloonsOf(rows, sp.usuario, sp.aba).map((f) => <Folder key={f.key} href={q({ perfil: sp.perfil, usuario: sp.usuario, aba: sp.aba, balao: f.key })} title={f.name} sub={sub(f)} color={pastelFor(f.key)} />)}</FolderGrid>;
        } else {
          crumbs.push({ label: sp.balao });
          const list = await guard(() => B.entries(user.actor, sp.usuario!, sp.aba!, sp.balao!, { before: sp.antes }));
          const last = list[list.length - 1];
          body = list.length === 0 ? <p className="card mt-4">Nenhuma ação aqui.</p> : (
            <>
              <ul className="mt-4 divide-y divide-line rounded-token border border-line">
                {list.map((r) => (
                  <li key={r.id} className="flex flex-col gap-0.5 p-3 sm:flex-row sm:items-baseline sm:justify-between">
                    <span><span className="font-medium">{r.label}</span>{r.studentName && <span className="text-muted"> · {r.studentName}</span>}</span>
                    <time className="text-sm text-muted" dateTime={r.at.toISOString()}>{formatDateTime(r.at)}</time>
                  </li>
                ))}
              </ul>
              {last && list.length === 50 && <p className="mt-3"><Link className="btn-ghost" href={q({ perfil: sp.perfil, usuario: sp.usuario, aba: sp.aba, balao: sp.balao, antes: last.id })}>Ações anteriores</Link></p>}
            </>
          );
        }
      }
    }
  }

  return (
    <>
      <nav aria-label="Caminho" className="text-sm">
        {crumbs.map((c, i) => (
          <span key={i}>{i > 0 && ' › '}{c.href ? <Link className="underline" href={c.href}>{c.label}</Link> : <span className="font-semibold">{c.label}</span>}</span>
        ))}
      </nav>
      <h1 className="mt-1 text-xl font-semibold">Auditoria</h1>
      <p className="text-muted">Perfil › usuário › aba › balão › ação, com data e hora. O registro não pode ser alterado nem apagado pelo sistema.</p>
      {body}
    </>
  );
}

function FolderGrid({ children }: { children: React.ReactNode }) {
  return <ul className="mt-4 grid grid-cols-2 gap-x-3 gap-y-5">{(Array.isArray(children) ? children : [children]).map((c, i) => <li key={i}>{c}</li>)}</ul>;
}
