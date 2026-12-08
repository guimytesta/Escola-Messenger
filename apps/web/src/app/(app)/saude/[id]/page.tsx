import type { Metadata } from 'next';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as H from '@/lib/services/health.ts';
import * as Med from '@/lib/services/medication.ts';
import { formatTime } from '@/lib/dates.ts';
import { AlertActions, AlertForm } from './forms.tsx';
import { NewDialog } from '@/components/new-dialog.tsx';
import { MedActions, MedForm } from './meds.tsx';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const STATE: Record<Med.MedState, string> = { pending: 'Aguardando validação', validated: 'Autorizado', rejected: 'Recusado', cancelled: 'Cancelado', expired: 'Período encerrado', upcoming: 'Autorizado (começa depois)' };
const fmt = (iso: string) => iso.split('-').reverse().join('/');

export const metadata: Metadata = { title: 'Saúde do aluno' };

export default async function StudentHealthPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const d = await guard(() => H.listForStudent(user.actor, id));
  const meds = await Med.listForStudent(user.actor, id).catch(() => null);
  return (
    <>
      <h1 className="text-xl font-semibold">{d.student.name}</h1>
      <h2 className="mt-4 text-lg font-semibold">Alertas de saúde</h2>
      {d.alerts.length === 0 ? <p className="card mt-2">Nenhum alerta registrado.</p> : (
        <ul className="mt-2 flex flex-col gap-2">
          {d.alerts.map((a) => (
            <li key={a.id} className={`card ${a.severity === 'severe' ? 'border-2 border-text' : ''}`}>
              <p className="font-medium">{H.ALERT_KINDS[a.kind]}{a.severity === 'severe' && ' — GRAVE'}</p>
              <p>{a.description}</p>
              <p className="text-sm text-muted">{a.validated ? 'Validado pela enfermaria' : 'Aguardando validação da enfermaria'}</p>
              <AlertActions studentId={id} id={a.id} canValidate={a.canValidate} canArchive={a.canArchive} />
            </li>
          ))}
        </ul>
      )}
      {d.canSubmit && <div className="mt-4"><NewDialog label="+ Novo alerta" title="Novo alerta de saúde"><AlertForm studentId={id} /></NewDialog></div>}
      {meds && (
        <section className="mt-8" aria-labelledby="meds">
          <h2 id="meds" className="text-lg font-semibold">Medicamentos</h2>
          {meds.items.length === 0 ? <p className="card mt-2">Nenhuma autorização de medicamento.</p> : (
            <ul className="mt-2 flex flex-col gap-2">
              {meds.items.map((m) => (
                <li key={m.id} className="card">
                  <p className="font-medium">{m.name} — {m.dose}</p>
                  <p className="text-sm">{m.schedule}</p>
                  <p className="text-sm text-muted">{fmt(m.startDate)} a {fmt(m.endDate)} · {STATE[m.state]}{m.rejectReason && ` (${m.rejectReason})`}</p>
                  <p className="text-sm">{m.docs.map((x, i) => <a key={x.id} className="underline" target="_blank" rel="noopener" href={`${BASE}/api/files/${x.id}`}>Receita {i + 1}</a>).reduce<React.ReactNode[]>((a, e) => (a.length ? [...a, ' · ', e] : [e]), [])}</p>
                  {m.givenToday.map((g, i) => <p key={i} className="text-sm">Hoje {formatTime(g.at)}: {g.dose} por {g.by}{g.note && ` — ${g.note}`}</p>)}
                  <MedActions studentId={id} id={m.id} canDecide={m.canDecide} canCancel={m.canCancel} canAdminister={m.canAdminister} canAdministerNow={meds.present} />
                </li>
              ))}
            </ul>
          )}
          {meds.canSubmit && <div className="mt-4"><NewDialog label="+ Enviar receita" title="Autorização de medicamento"><MedForm studentId={id} today={meds.today} /></NewDialog></div>}
        </section>
      )}
    </>
  );
}
