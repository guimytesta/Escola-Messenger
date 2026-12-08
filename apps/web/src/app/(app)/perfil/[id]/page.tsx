import type { Metadata } from 'next';
import Link from 'next/link';
import { CATEGORY_LABEL, describeRoutine } from '@escola/core';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { formatTime } from '@/lib/dates.ts';
import * as P from '@/lib/services/profile.ts';
import * as H from '@/lib/services/health.ts';
import * as N from '@/lib/services/incidents.ts';
import * as K from '@/lib/services/consent.ts';

export const metadata: Metadata = { title: 'Perfil do aluno' };
const fmt = (iso: string) => iso.split('-').reverse().join('/');
const STATUS = { present: 'Presente', absent: 'Ausente' } as const;
const MED = { pending: 'aguardando validação', validated: 'autorizado', upcoming: 'autorizado (começa depois)' } as const;

function Block({ id, title, link, children }: { id: string; title: string; link?: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <section className="card mt-4" aria-labelledby={id}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-lg font-semibold">{title}</h2>
        {link && <Link href={link.href} className="text-sm underline">{link.label}</Link>}
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

export default async function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const p = await guard(() => P.studentProfile(user.actor, id));
  const empty = <p className="text-muted">Nada registrado.</p>;
  return (
    <>
      <h1 className="text-xl font-semibold">{p.student.name}</h1>
      <p className="text-sm text-muted">Resumo reunido dos módulos que o seu perfil pode ver.</p>

      {p.alerts && (
        <Block id="alertas" title="Alertas de saúde" link={{ href: `/saude/${id}`, label: 'Abrir' }}>
          {p.alerts.alerts.length === 0 ? empty : <ul>{p.alerts.alerts.map((a) => <li key={a.id}>{H.ALERT_KINDS[a.kind]}{a.severity === 'severe' && ' (GRAVE)'}: {a.description}{!a.validated && ' — não validado'}</li>)}</ul>}
        </Block>
      )}
      {p.medications && (
        <Block id="meds" title="Medicamentos" link={{ href: `/saude/${id}`, label: 'Abrir' }}>
          {p.medications.length === 0 ? empty : <ul>{p.medications.map((m) => <li key={m.id}>{m.name} — {m.dose} ({fmt(m.startDate)} a {fmt(m.endDate)}, {MED[m.state as keyof typeof MED]})</li>)}</ul>}
        </Block>
      )}
      {p.attendance && (
        <Block id="freq" title="Frequência (30 dias)" link={{ href: `/dia/${id}`, label: 'Ver o dia' }}>
          <p>{p.attendance.present} presença(s) · {p.attendance.absent} ausência(s)</p>
          {p.attendance.recent.length > 0 && <ul className="mt-1 text-sm">{p.attendance.recent.map((d) => <li key={d.date}>{fmt(d.date)}: {STATUS[d.status]}{d.justification && ` — ${d.justification}`}</li>)}</ul>}
        </Block>
      )}
      {p.routine && (
        <Block id="rotina" title="Rotina de hoje" link={{ href: `/dia/${id}`, label: 'Ver o dia' }}>
          {p.routine.entries.length === 0 ? empty : <ul>{p.routine.entries.map((e) => <li key={e.id}><span className="text-sm text-muted">{formatTime(e.createdAt)} · {CATEGORY_LABEL[e.category]}: </span>{describeRoutine(e.category, e.data)}</li>)}</ul>}
        </Block>
      )}
      {p.library && (
        <Block id="biblioteca" title="Biblioteca">
          {p.library.length === 0 ? empty : <ul>{p.library.map((l) => <li key={l.id}>{l.title} — {l.returnedAt ? 'devolvido' : `devolver até ${fmt(l.dueOn)}${l.overdue ? ' (atrasado)' : ''}`}</li>)}</ul>}
        </Block>
      )}
      {p.incidents && (
        <Block id="ocorrencias" title="Ocorrências" link={{ href: `/ocorrencias/${id}`, label: 'Abrir' }}>
          {p.incidents.length === 0 ? empty : <ul>{p.incidents.map((i) => <li key={i.id}>{fmt(i.occurredOn)} · {N.KINDS[i.kind]} · {N.SEVERITIES[i.severity]}{!i.released && ' (não liberada)'}</li>)}</ul>}
        </Block>
      )}
      {p.consents && (
        <Block id="autorizacoes" title="Autorizações respondidas">
          {p.consents.length === 0 ? empty : <ul>{p.consents.map((c, i) => <li key={i}>{K.KINDS[c.kind]}: {c.title} — {c.option ?? (c.answer === 'yes' ? 'autoriza' : 'não autoriza')}</li>)}</ul>}
        </Block>
      )}
    </>
  );
}
