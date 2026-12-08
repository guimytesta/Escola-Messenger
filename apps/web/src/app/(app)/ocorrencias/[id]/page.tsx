import type { Metadata } from 'next';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as N from '@/lib/services/incidents.ts';
import { IncidentForm, ReleaseButton } from './forms.tsx';
import { NewDialog } from '@/components/new-dialog.tsx';

export const metadata: Metadata = { title: 'Ocorrências do aluno' };
const fmt = (iso: string) => iso.split('-').reverse().join('/');

export default async function StudentIncidentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const d = await guard(() => N.listForStudent(user.actor, id));
  return (
    <>
      <h1 className="mt-1 text-xl font-semibold">Ocorrências — {d.student.name}</h1>
      {d.canCreate && <div className="mt-3"><NewDialog label="+ Nova ocorrência" title="Nova ocorrência (hoje)"><IncidentForm studentId={id} /></NewDialog></div>}
      {d.items.length === 0 ? <p className="card mt-4">Nenhuma ocorrência.</p> : (
        <ul className="mt-4 flex flex-col gap-2">
          {d.items.map((i) => (
            <li key={i.id} className={`card ${i.severity === 'high' ? 'border-2 border-text' : ''}`}>
              <p className="font-medium">{N.KINDS[i.kind]} · {N.SEVERITIES[i.severity]} · {fmt(i.occurredOn)}</p>
              <p className="whitespace-pre-line">{i.description}</p>
              {i.actionsTaken && <p className="mt-1 whitespace-pre-line text-sm"><strong>Providências:</strong> {i.actionsTaken}</p>}
              <p className="text-sm text-muted">Registrada por {i.authorName} · {i.released ? 'liberada aos responsáveis' : 'ainda não liberada aos responsáveis'}</p>
              {i.canRelease && <ReleaseButton studentId={id} id={i.id} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
