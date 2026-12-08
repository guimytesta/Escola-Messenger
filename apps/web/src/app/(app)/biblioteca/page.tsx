import type { Metadata } from 'next';
import { scopeFilter } from '@escola/core';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as L from '@/lib/services/library.ts';
import { LendForm, NewBookForm, ReturnButton } from './forms.tsx';
import { NewDialog } from '@/components/new-dialog.tsx';

export const metadata: Metadata = { title: 'Biblioteca' };
const fmt = (iso: string) => iso.split('-').reverse().join('/');

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const canManage = L.canManageBooks(user.actor);
  const canLend = L.canLend(user.actor);
  const books = await guard(() => L.listBooks(user.actor, sp.q));
  // Empréstimos em aberto: todos (escopo total) ou só dos alunos das turmas (professor). Família não vê esta lista.
  const showLoans = canLend || scopeFilter(user.subject, 'read', 'library', { matrix: user.matrix }) === 'all';
  const loans = showLoans ? await guard(() => L.listLoans(user.actor, { openOnly: true })) : [];

  return (
    <>
      <h1 className="text-xl font-semibold">Biblioteca</h1>
      <form method="get" className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1"><span className="font-medium">Buscar livro</span><input className="field" name="q" defaultValue={sp.q ?? ''} maxLength={100} /></label>
        <button className="btn-ghost" type="submit">Buscar</button>
      </form>
      {(canManage || canLend) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {canManage && <NewDialog label="+ Novo livro" title="Novo livro"><NewBookForm /></NewDialog>}
          {canLend && <NewDialog label="+ Nova retirada" title="Nova retirada de livro" ghost={canManage}><LendForm books={books.filter((b) => b.active && b.available > 0).map((b) => ({ id: b.id, title: b.title, available: b.available }))} /></NewDialog>}
        </div>
      )}

      <section className="mt-6" aria-labelledby="acervo">
        <h2 id="acervo" className="text-lg font-semibold">Acervo</h2>
        {books.length === 0 ? <p className="card mt-2">Nenhum livro encontrado.</p> : (
          <ul className="mt-2 flex flex-col gap-2">
            {books.map((b) => (
              <li key={b.id} className={`card card-stripe ${b.available > 0 ? 'pastel-mint' : 'pastel-sun'}`}>
                <p className="font-medium">{b.title}{!b.active && ' (inativo)'}</p>
                <p className="text-sm text-muted">{[b.author, b.code && `Cód. ${b.code}`].filter(Boolean).join(' · ') || 'Sem autor'} · {b.available} de {b.copies} disponível(is)</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {showLoans && (
        <section className="mt-6" aria-labelledby="abertos">
          <h2 id="abertos" className="text-lg font-semibold">Empréstimos em aberto</h2>
          {loans.length === 0 ? <p className="card mt-2">Nenhum empréstimo em aberto.</p> : (
            <ul className="mt-2 flex flex-col gap-2">
              {loans.map((l) => (
                <li key={l.id} className="card">
                  <p className="font-medium">{l.title}</p>
                  <p className="text-sm text-muted">{l.studentName} · devolver até {fmt(l.dueOn)}{l.overdue && ' — ATRASADO'}</p>
                  {canLend && <ReturnButton loanId={l.id} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
