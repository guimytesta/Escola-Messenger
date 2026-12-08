'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useCloseDialog } from '@/components/new-dialog.tsx';
import { answerConsentAction, closeConsentAction, createConsentAction, decideChangeAction, deleteConsentAction } from './actions.ts';
import { DownloadLink } from '@/components/download-link.tsx';

export function AnswerButtons({ requestId, studentId, current, open }: { requestId: string; studentId: string; current: 'yes' | 'no' | null; open: boolean }) {
  const [value, setValue] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const send = (v: 'yes' | 'no') => start(async () => { setError(null); const r = await answerConsentAction(requestId, studentId, v); if (!r.ok) setError(r.error); else setValue(v); });
  return (
    <div className="mt-2">
      <div className="flex gap-2">
        <button type="button" className={value === 'yes' ? 'btn' : 'btn-ghost'} aria-pressed={value === 'yes'} disabled={pending || !open} onClick={() => send('yes')}>Autorizo</button>
        <button type="button" className={value === 'no' ? 'btn' : 'btn-ghost'} aria-pressed={value === 'no'} disabled={pending || !open} onClick={() => send('no')}>Não autorizo</button>
      </div>
      <p role="status" className="mt-1 text-sm text-muted">{!value ? 'Sem resposta ainda.' : value === 'yes' ? 'Você autorizou.' : 'Você não autorizou.'}{!open && ' Pedido encerrado.'}</p>
      {error && <p role="alert" className="text-sm font-medium">{error}</p>}
    </div>
  );
}

export function CreateForm({ classes, poll = false }: { classes: { id: string; name: string; year: number }[]; poll?: boolean }) {
  const empty = { kind: poll ? 'poll' : 'general', title: '', description: '', eventDate: '', deadline: '', classId: '' };
  const close = useCloseDialog();
  const [v, setV] = useState(empty);
  const [opts, setOpts] = useState(['', '', '']);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const f = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const setOpt = (i: number, value: string) => setOpts((o) => o.map((x, j) => (j === i ? value : x)));
  return (
    <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => {
      e.preventDefault(); setError(null);
      start(async () => {
        const r = await createConsentAction({ ...v, eventDate: v.eventDate || undefined, deadline: v.deadline || undefined, classId: v.classId || undefined, ...(poll ? { options: opts.map((o) => o.trim()).filter(Boolean) } : {}) });
        if (!r.ok) setError(r.error); else { setV(empty); setOpts(['', '', '']); close(); }
      });
    }}>
      <label className="flex flex-col gap-1"><span className="font-medium">Título *</span><input className="field" required maxLength={120} value={v.title} onChange={f('title')} placeholder={poll ? 'Ex.: Horário da reunião de pais' : 'Ex.: Passeio ao museu'} /></label>
      <label className="flex flex-col gap-1"><span className="font-medium">{poll ? 'Pergunta *' : 'Descrição *'}</span><textarea className="field" required rows={4} maxLength={2000} value={v.description} onChange={f('description')} placeholder={poll ? 'Ex.: Qual horário é melhor para você?' : 'Horário, local, o que levar…'} /></label>
      {poll && (
        <fieldset className="flex flex-col gap-2">
          <legend className="font-medium">Opções de resposta *</legend>
          {opts.map((o, i) => (
            <div key={i} className="flex gap-2">
              <input className="field min-w-0 flex-1" value={o} maxLength={80} placeholder={`Opção ${i + 1}`} aria-label={`Opção ${i + 1}`} onChange={(e) => setOpt(i, e.target.value)} />
              <button type="button" className="btn-ghost px-3" aria-label={`Remover opção ${i + 1}`} disabled={opts.length <= 2} onClick={() => setOpts((x) => x.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <button type="button" className="underline self-start text-sm font-semibold" disabled={opts.length >= 8} onClick={() => setOpts((x) => [...x, ''])}>+ Adicionar opção</button>
          <span className="text-sm text-muted">De 2 a 8 opções. A família escolhe uma.</span>
        </fieldset>
      )}
      <div className="flex flex-col gap-3 sm:flex-row">
        {!poll && <label className="flex min-w-0 flex-1 flex-col gap-1"><span className="font-medium">Data do evento (opcional)</span><input className="field" type="date" value={v.eventDate} onChange={f('eventDate')} /></label>}
        <label className="flex min-w-0 flex-1 flex-col gap-1"><span className="font-medium">Encerra em *</span><input className="field" type="date" required value={v.deadline} onChange={f('deadline')} /><span className="text-sm text-muted">No fim deste dia o pedido fecha sozinho; depois disso dá para baixar a planilha.</span></label>
      </div>
      <label className="flex flex-col gap-1"><span className="font-medium">Para quem</span>
        <select className="field" value={v.classId} onChange={f('classId')}><option value="">Todos os alunos</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.year})</option>)}</select></label>
      {error && <p role="alert" className="font-medium">{error}</p>}
      <button className="btn self-start" disabled={pending}>{pending ? 'Enviando…' : 'Enviar às famílias'}</button>
    </form>
  );
}

export function DeleteButton({ id, title, redirectTo }: { id: string; title: string; redirectTo?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span>
      <button type="button" className="btn-ghost px-3 text-sm" disabled={pending}
        onClick={() => { if (window.confirm(`Excluir “${title}”? O pedido e todas as respostas serão apagados e não dá para desfazer.`)) start(async () => { const r = await deleteConsentAction(id); if (!r.ok) setError(r.error); else if (redirectTo) window.location.assign(redirectTo); }); }}>Excluir</button>
      {error && <span role="alert" className="ml-2 text-sm">{error}</span>}
    </span>
  );
}

export function CloseButton({ id }: { id: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span>
      <button type="button" className="btn-ghost px-3 text-sm" disabled={pending}
        onClick={() => { if (window.confirm('Encerrar este pedido? As famílias não poderão mais responder.')) start(async () => { const r = await closeConsentAction(id); if (!r.ok) setError(r.error); }); }}>Encerrar</button>
      {error && <span role="alert" className="ml-2 text-sm">{error}</span>}
    </span>
  );
}

// Menu "⋯" de cada autorização: só "Ver respostas" fica à vista; o resto (encerrar, baixar o Excel, excluir) fica aqui.
export function ConsentMenu({ id, title, open, canManage }: { id: string; title: string; open: boolean; canManage: boolean }) {
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shown) return;
    const onDoc = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setShown(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShown(false); };
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [shown]);
  const item = 'block w-full min-h-11 rounded-xl px-3 text-left text-sm font-semibold hover:bg-background focus-visible:bg-background';
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
  return (
    <div ref={box} className="relative">
      <button type="button" className="btn-ghost px-4" aria-haspopup="menu" aria-expanded={shown} aria-label={`Mais ações de ${title}`} onClick={() => setShown((v) => !v)}>⋯</button>
      {shown && (
        <div role="menu" className="absolute left-0 top-full z-10 mt-1 min-w-48 rounded-2xl border border-line bg-surface p-1.5 shadow-lg">
          {canManage && open && (
            <button type="button" role="menuitem" className={item} disabled={pending}
              onClick={() => { if (window.confirm('Encerrar esta autorização agora? As famílias não poderão mais responder e a planilha Excel fica disponível. Não dá para reabrir.')) start(async () => { const r = await closeConsentAction(id); if (!r.ok) setError(r.error); else setShown(false); }); }}>Encerrar agora</button>
          )}
          {!open && <DownloadLink role="menuitem" className={item} href={`${base}/api/consent/${id}/xlsx`} filename={`respostas-${id.slice(0, 8)}.xlsx`}>Baixar Excel</DownloadLink>}
          {canManage && (
            <button type="button" role="menuitem" className={item} disabled={pending}
              onClick={() => { if (window.confirm(`Excluir “${title}”? O pedido e todas as respostas serão apagados e não dá para desfazer.`)) start(async () => { const r = await deleteConsentAction(id); if (!r.ok) setError(r.error); else setShown(false); }); }}>Excluir</button>
          )}
          {error && <p role="alert" className="px-3 py-2 text-sm font-medium">{error}</p>}
        </div>
      )}
    </div>
  );
}

// O responsável confirma (ou não) a correção de resposta pedida pela direção.
export function ChangeDecision({ changeId }: { changeId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const decide = (yes: boolean) => start(async () => { setError(null); const r = await decideChangeAction(changeId, yes); if (!r.ok) setError(r.error); });
  return (
    <div className="mt-2">
      <div className="flex gap-2">
        <button type="button" className="btn" disabled={pending} onClick={() => decide(true)}>Confirmo</button>
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => decide(false)}>Não confirmo</button>
      </div>
      {error && <p role="alert" className="mt-1 text-sm font-medium">{error}</p>}
    </div>
  );
}

// A família escolhe uma das opções da enquete (pode mudar até o encerramento).
export function PollChoices({ requestId, studentId, options, current, open }: { requestId: string; studentId: string; options: { id: string; label: string }[]; current: string | null; open: boolean }) {
  const [value, setValue] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const send = (id: string) => start(async () => { setError(null); const r = await answerConsentAction(requestId, studentId, id); if (!r.ok) setError(r.error); else setValue(id); });
  const chosen = options.find((o) => o.id === value);
  return (
    <div className="mt-2">
      <div className="flex flex-col gap-2" role="group" aria-label="Opções de resposta">
        {options.map((o) => (
          <button key={o.id} type="button" className={value === o.id ? 'btn' : 'btn-ghost'} aria-pressed={value === o.id} disabled={pending || !open} onClick={() => send(o.id)}>{o.label}</button>
        ))}
      </div>
      <p role="status" className="mt-1 text-sm text-muted">{chosen ? `Você respondeu: ${chosen.label}.` : 'Sem resposta ainda.'}{!open && ' Enquete encerrada.'}</p>
      {error && <p role="alert" className="text-sm font-medium">{error}</p>}
    </div>
  );
}
