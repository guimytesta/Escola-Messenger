import type { Metadata } from 'next';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { formatDateTime } from '@/lib/dates.ts';
import * as K from '@/lib/services/consent.ts';
import { scopeFilter } from '@escola/core';
import { DeleteButton } from '../forms.tsx';
import { POLL_BG } from '../answer-bar.tsx';
import { requestChangeAction } from '../actions.ts';
import { ActionForm, Select } from '@/components/action-form.tsx';
import { NewDialog } from '@/components/new-dialog.tsx';
import { DownloadLink } from '@/components/download-link.tsx';

export const metadata: Metadata = { title: 'Autorização ou enquete' };
const LABEL = { yes: 'Autoriza', no: 'Não autoriza' } as const;

export default async function ConsentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const d = await guard(() => K.detail(user.actor, id));
  const canCorrect = K.canCorrect(user.actor);
  return (
    <>
      <h1 className="mt-1 text-xl font-semibold">{d.request.title}</h1>
      <p className="text-sm text-muted">{K.KINDS[d.request.kind]} · {d.request.open ? 'aberto' : 'encerrado'}</p>
      <p className="mt-2 whitespace-pre-line">{d.request.description}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {d.request.open
          ? <p className="text-sm text-muted">A planilha Excel fica disponível quando o pedido encerrar{d.request.deadline ? ` (${String(d.request.deadline).split('-').reverse().join('/')})` : ''}.</p>
          : <DownloadLink className="btn" href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/api/consent/${id}/xlsx`} filename={`respostas-${id.slice(0, 8)}.xlsx`}>Baixar Excel</DownloadLink>}
        {scopeFilter(user.subject, 'write', 'authorizations', { matrix: user.matrix }) === 'all' && <DeleteButton id={id} title={d.request.title} redirectTo={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/autorizacoes`} />}
      </div>
      <ul className="mt-4 flex flex-col gap-2">
        {d.students.map((s) => {
          const pending = s.change_status === 'pending';
          const optIdx = s.option_id && d.options ? d.options.findIndex((o) => o.id === s.option_id) : -1;
          const chip = s.option_label ?? (s.answer ? LABEL[s.answer] : 'Sem resposta');
          const chipCls = s.option_label ? `${POLL_BG[optIdx] ?? 'bg-sun'} text-ink` : s.answer === 'yes' ? 'bg-mint text-ink' : s.answer === 'no' ? 'bg-coral text-ink' : 'bg-line text-muted';
          // Só o status, no formato "[DATA] - [PERFIL]: situação".
          const when = (d: Date | string | null) => (d ? formatDateTime(new Date(d)) : '');
          const status = pending ? `${when(s.change_requested_at)} - ${s.change_role ?? 'Direção'}: Aguardando confirmação do responsável`
            : s.change_status === 'confirmed' ? `${when(s.change_decided_at)} - Responsável: Alteração confirmada`
            : s.change_status === 'declined' ? `${when(s.change_decided_at)} - Responsável: Alteração não confirmada` : null;
          return (
            <li key={s.id} className="card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{s.name}{s.class_name && <span className="font-normal text-muted"> · {s.class_name}</span>}</span>
                {pending ? (
                  // Nova resposta proposta, em amarelo: diverge da registrada até o responsável confirmar.
                  <span className="rounded-token bg-sun px-2.5 py-1 text-sm font-bold text-ink" title={`Resposta registrada: ${chip}`}>{s.change_to ? LABEL[s.change_to] : ''}</span>
                ) : canCorrect && !d.request.open && !d.options ? (
                  <NewDialog bare label={`${chip} ✎`} title={s.answer ? 'Alterar resposta' : 'Registrar resposta'}
                    className={`min-h-11 rounded-token px-2.5 text-sm font-bold ${chipCls}`}>
                    <p className="mt-2 text-sm text-muted">{s.name}. O responsável recebe um aviso e precisa confirmar. Até lá vale a resposta registrada ({chip.toLowerCase()}). A solicitação e a confirmação ficam na auditoria.</p>
                    <ActionForm action={requestChangeAction} submit="Solicitar confirmação" pendingLabel="Enviando…" className="mt-3">
                      <input type="hidden" name="requestId" value={id} />
                      <input type="hidden" name="studentId" value={s.id} />
                      {s.answer
                        ? <input type="hidden" name="answer" value={s.answer === 'yes' ? 'no' : 'yes'} />
                        : <Select label="Resposta a registrar" name="answer" required options={[{ value: 'yes', label: 'Autoriza' }, { value: 'no', label: 'Não autoriza' }]} emptyLabel="Escolha" />}
                      {s.answer && <p className="text-sm font-semibold">De “{chip}” para “{LABEL[s.answer === 'yes' ? 'no' : 'yes']}”.</p>}
                      <label className="flex flex-col gap-1"><span className="font-medium">Motivo da alteração *</span>
                        <textarea className="field min-h-20 py-2" name="reason" required minLength={3} maxLength={300} placeholder="Ex.: a família pediu a correção por telefone" /></label>
                    </ActionForm>
                  </NewDialog>
                ) : <span className={`rounded-token px-2.5 py-1 text-sm font-bold ${chipCls}`}>{chip}</span>}
              </div>
              {(s.answer || s.option_id) && !pending && !s.change_status && <p className="text-sm text-muted">Respondido por {s.answered_by ?? 'responsável'} em {formatDateTime(new Date(s.answered_at!))}</p>}
              {status && <p className="text-sm text-muted">{status}</p>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
