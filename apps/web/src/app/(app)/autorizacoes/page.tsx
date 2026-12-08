import type { Metadata } from 'next';
import Link from 'next/link';
import { scopeFilter } from '@escola/core';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as K from '@/lib/services/consent.ts';
import * as R from '@/lib/services/registry.ts';
import { NewDialog } from '@/components/new-dialog.tsx';
import { AnswerBar, PollBar, POLL_BG } from './answer-bar.tsx';
import { AnswerButtons, ChangeDecision, ConsentMenu, CreateForm, PollChoices } from './forms.tsx';

export const metadata: Metadata = { title: 'Enquetes' };
const ANSWER = { yes: 'Autoriza', no: 'Não autoriza' } as const;
const fmt = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '');
const asIso = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : (d as string | null));

export default async function ConsentPage() {
  const user = await requireUser();
  const staff = scopeFilter(user.subject, 'read', 'authorizations', { matrix: user.matrix }) === 'all';
  if (staff) {
    const list = await guard(() => K.listForStaff(user.actor));
    const canCreate = scopeFilter(user.subject, 'write', 'authorizations', { matrix: user.matrix }) === 'all';
    const classes = canCreate ? (await R.listStructure(user.actor).catch(() => null))?.classes.filter((c) => c.active) ?? [] : [];
    return (
      <>
        <h1>Enquetes</h1>
        <p className="mt-1 text-muted">Autorizações e enquetes para as famílias.</p>
        {canCreate && (
          <div className="mt-3 flex flex-wrap gap-2">
            <NewDialog label="+ Nova autorização" title="Nova autorização"><CreateForm classes={classes.map((c) => ({ id: c.id, name: c.name, year: c.schoolYear }))} /></NewDialog>
            <NewDialog label="+ Nova enquete" title="Nova enquete" ghost><CreateForm poll classes={classes.map((c) => ({ id: c.id, name: c.name, year: c.schoolYear }))} /></NewDialog>
          </div>
        )}
        {list.length === 0 ? <p className="card mt-4">Nenhuma autorização ou enquete ainda.</p> : (
          <ul className="mt-4 flex flex-col gap-2">
            {list.map((r) => (
              <li key={r.id} className={`card card-stripe ${r.open ? 'pastel-sun' : ''}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold">{r.title}</p>
                  <span className="rounded-full border border-line px-2 text-xs font-semibold">{r.open ? 'Aberta' : 'Encerrada'}</span>
                </div>
                <p className="text-sm text-muted">{K.KINDS[r.kind]}{r.deadline && ` · ${r.open ? 'encerra' : 'encerrou'} em ${fmt(asIso(r.deadline))}`}</p>
                {r.choices ? (
                  <>
                    <p className="mt-1 font-medium">{r.description}</p>
                    <PollBar choices={r.choices} pending={r.pending} />
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span>{r.total} aluno{r.total === 1 ? '' : 's'}:</span>
                      {r.choices.map((c, i) => <span key={c.id} className="inline-flex items-center gap-1"><span aria-hidden className={`size-2.5 rounded-full ${POLL_BG[i]}`} />{c.n} {c.label}</span>)}
                      {r.pending > 0 && <span>{r.pending} sem resposta</span>}
                    </p>
                  </>
                ) : (
                  <>
                    <AnswerBar yes={r.yes} no={r.no} pending={r.pending} />
                    <p className="text-sm">{r.total} aluno{r.total === 1 ? '' : 's'}: {r.yes} Sim · {r.no} Não{r.pending > 0 && ` · ${r.pending} sem resposta`}</p>
                  </>
                )}
                <div className="mt-2 flex items-center gap-2">
                  <Link className="btn" href={`/autorizacoes/${r.id}`}>{r.open ? 'Ver quem respondeu' : 'Ver respostas'}</Link>
                  <ConsentMenu id={r.id} title={r.title} open={r.open} canManage={canCreate} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }
  const items = await guard(() => K.listForGuardian(user.actor));
  return (
    <>
      <h1>Enquetes</h1>
      <p className="mt-1 text-muted">Autorizações e enquetes da escola.</p>
      {items.filter((i) => i.change).map((i) => (
        <section key={`c-${i.requestId}-${i.studentId}`} className="card mt-4 border-2 border-text" aria-label="Confirmar alteração de resposta">
          <h2 className="font-semibold">Confirme a alteração da sua resposta</h2>
          <p className="mt-1">A direção alterou a resposta de {i.studentName} em “{i.title}”: de <b>{i.answer ? ANSWER[i.answer] : 'sem resposta'}</b> para <b>{ANSWER[i.change!.proposed]}</b>.</p>
          <p className="mt-1 text-sm">Motivo informado: {i.change!.reason}</p>
          <p className="mt-1 text-sm text-muted">Até você confirmar, vale a resposta anterior. A sua decisão fica registrada.</p>
          <ChangeDecision changeId={i.change!.id} />
        </section>
      ))}
      {items.length === 0 ? <p className="card mt-4">Nenhuma autorização ou enquete no momento.</p> : (
        <ul className="mt-4 flex flex-col gap-3">
          {items.map((i) => (
            <li key={`${i.requestId}-${i.studentId}`} className="card card-stripe pastel-sun">
              <p className="text-sm text-muted">{K.KINDS[i.kind]} · {i.studentName}</p>
              <p className="font-medium">{i.title}</p>
              <p className="whitespace-pre-line">{i.description}</p>
              <p className="text-sm text-muted">{i.eventDate && `Data: ${fmt(i.eventDate)} · `}{i.deadline && `Responder até ${fmt(i.deadline)}`}</p>
              {i.options
                ? <PollChoices requestId={i.requestId} studentId={i.studentId} options={i.options} current={i.optionId} open={i.open} />
                : <AnswerButtons requestId={i.requestId} studentId={i.studentId} current={i.answer} open={i.open} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
