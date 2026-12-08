import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as N from '@/lib/services/incidents.ts';
import { scopeFilter } from '@escola/core';
import { NewDialog } from '@/components/new-dialog.tsx';
import { IncidentForm } from './[id]/forms.tsx';

export const metadata: Metadata = { title: 'Ocorrências' };
const fmt = (iso: string) => iso.split('-').reverse().join('/');

export default async function IncidentsPage() {
  const user = await requireUser();
  const rows = await guard(() => N.overview(user.actor));
  const canCreate = scopeFilter(user.subject, 'write', 'incidents', { matrix: user.matrix }) !== 'none';
  return (
    <>
      <h1 className="text-xl font-semibold">Ocorrências</h1>
      <p className="mt-1 text-sm text-muted">As ainda não liberadas aos responsáveis aparecem primeiro.</p>
      {canCreate && <div className="mt-3"><NewDialog label="+ Nova ocorrência" title="Nova ocorrência (hoje)"><IncidentForm /></NewDialog></div>}
      {rows.length === 0 ? <p className="card mt-4">Nenhuma ocorrência registrada.</p> : (
        <ul className="mt-4 flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.id} className={`card card-stripe ${r.releasedAt ? 'pastel-coral' : 'pastel-lilac'}`}>
              <Link href={`/ocorrencias/${r.studentId}`} className="font-medium underline">{r.student}</Link>
              <p className="text-sm text-muted">{N.KINDS[r.kind]} · {N.SEVERITIES[r.severity]} · {fmt(r.occurredOn)} · {r.releasedAt ? 'liberada' : 'aguardando liberação'}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
