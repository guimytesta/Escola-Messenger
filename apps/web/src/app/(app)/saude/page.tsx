import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as H from '@/lib/services/health.ts';
import * as Med from '@/lib/services/medication.ts';
import { scopeFilter } from '@escola/core';
import { NewDialog } from '@/components/new-dialog.tsx';
import { AlertForm } from './[id]/forms.tsx';

export const metadata: Metadata = { title: 'Alertas de saúde' };

export default async function HealthOverviewPage() {
  const user = await requireUser();
  const rows = await guard(() => H.overview(user.actor));
  const pend = await Med.pending(user.actor).catch(() => []);
  // Novo alerta pela lista geral: equipe com escrita na enfermaria (busca o aluno). A família registra na página do filho.
  const canAdd = scopeFilter(user.subject, 'write', 'infirmary', { matrix: user.matrix }) === 'all';
  const byStudent = new Map<string, { name: string; items: typeof rows }>();
  for (const r of rows) (byStudent.get(r.studentId) ?? byStudent.set(r.studentId, { name: r.name, items: [] }).get(r.studentId)!).items.push(r);
  return (
    <>
      <h1 className="text-xl font-semibold">Alertas de saúde</h1>
      <p className="mt-1 text-sm text-muted">Alergias, restrições alimentares e condições dos alunos ativos.</p>
      {canAdd && <div className="mt-3"><NewDialog label="+ Novo alerta" title="Novo alerta de saúde"><AlertForm /></NewDialog></div>}
      {pend.length > 0 && (
        <section className="card mt-4 border-2 border-text" aria-labelledby="pend">
          <h2 id="pend" className="font-semibold">Medicamentos aguardando validação</h2>
          <ul>{pend.map((p) => <li key={p.id}><Link className="underline" href={`/saude/${p.studentId}`}>{p.student}</Link> — {p.name}</li>)}</ul>
        </section>
      )}
      {byStudent.size === 0 ? <p className="card mt-4">Nenhum alerta ativo.</p> : (
        <ul className="mt-4 flex flex-col gap-2">
          {[...byStudent.entries()].map(([sid, s]) => (
            <li key={sid} className="card">
              <Link href={`/saude/${sid}`} className="font-medium underline">{s.name}</Link>
              <ul className="mt-1">{s.items.map((a, i) => <li key={i} className="text-sm">{H.ALERT_KINDS[a.kind]}{a.severity === 'severe' && ' (GRAVE)'}: {a.description}{!a.validated && ' — não validado'}</li>)}</ul>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
