'use client';

import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { idle } from '@/lib/form-state.ts';
import { useCloseDialog } from './new-dialog.tsx';
import type { FormState } from '@/lib/form-state.ts';

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

function LinkBox({ link }: { link: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); }
  }
  return (
    <div className="alert mt-2">
      <p>Link de acesso (válido por 7 dias, uso único). Envie à pessoa por um canal seguro; ele não será exibido de novo.</p>
      <input readOnly value={link} className="field mt-2 font-mono text-sm" aria-label="Link de acesso" onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className="btn-ghost mt-2" onClick={copy}>Copiar link</button>
      {copied === true && <span role="status" className="ml-2 text-sm">Copiado.</span>}
      {copied === false && <span role="status" className="ml-2 text-sm">Não foi possível copiar; selecione e copie manualmente.</span>}
    </div>
  );
}

export function ActionForm({
  action, children, submit, pendingLabel = 'Salvando…', className = '', resetOnOk = true, confirm, ghost = false,
}: {
  action: Action; children?: ReactNode; submit: string; pendingLabel?: string; className?: string;
  resetOnOk?: boolean; confirm?: string; ghost?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, idle);
  const ref = useRef<HTMLFormElement>(null);
  const closeDialog = useCloseDialog();
  useEffect(() => {
    if (state.status === 'ok' && resetOnOk) ref.current?.reset();
    // Dentro de um pop-up "Novo …": fecha ao salvar (exceto quando há um link a mostrar, como o de acesso).
    if (state.status === 'ok' && !state.link && resetOnOk) closeDialog();
  }, [state, resetOnOk, closeDialog]);

  // Envia sem o reset automático de formulário do React: depois de um erro de validação
  // a pessoa mantém o que digitou. O reset só acontece, por conta própria, após sucesso.
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => formAction(data));
  }

  return (
    <form ref={ref} method="post" onSubmit={onSubmit} className={`flex flex-col gap-3 ${className}`}>
      {children}
      {state.status === 'error' && (
        <div role="alert" className="alert">
          {state.errors?.length === 1 ? state.errors[0] : <ul className="list-disc pl-5">{state.errors?.map((m) => <li key={m}>{m}</li>)}</ul>}
        </div>
      )}
      {state.status === 'ok' && state.message && <p role="status" className="alert">{state.message}</p>}
      {state.status === 'ok' && state.link && <LinkBox link={state.link} />}
      <div><button type="submit" className={ghost ? 'btn-ghost' : 'btn'} disabled={pending}>{pending ? pendingLabel : submit}</button></div>
    </form>
  );
}

// Digita só os números: 05032018 vira 05/03/2018.
export function maskDate(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

export function Field({ label, name, type = 'text', required, defaultValue, hint, autoComplete, maxLength, placeholder, mask }: {
  label: string; name: string; type?: string; required?: boolean; defaultValue?: string; hint?: string;
  autoComplete?: string; maxLength?: number; placeholder?: string; mask?: 'date';
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-medium">{label}{required && <span aria-hidden> *</span>}</span>
      <input className="field" name={name} type={type} required={required} defaultValue={defaultValue}
        autoComplete={autoComplete ?? 'off'} maxLength={mask === 'date' ? 10 : maxLength} placeholder={placeholder}
        {...(mask === 'date' ? { inputMode: 'numeric' as const, pattern: '\\d{2}/\\d{2}/\\d{4}', title: 'Dia, mês e ano: DD/MM/AAAA', onInput: (e: FormEvent<HTMLInputElement>) => { e.currentTarget.value = maskDate(e.currentTarget.value); } } : {})} />
      {hint && <span className="text-sm text-muted">{hint}</span>}
    </label>
  );
}

export function Check({ label, name, defaultChecked, value = 'on' }: { label: string; name: string; defaultChecked?: boolean; value?: string }) {
  return (
    <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} className="size-5" />
      <span>{label}</span>
    </label>
  );
}

export function Select({ label, name, options, defaultValue, required, emptyLabel }: {
  label: string; name: string; options: { value: string; label: string }[]; defaultValue?: string; required?: boolean; emptyLabel?: string;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-medium">{label}{required && <span aria-hidden> *</span>}</span>
      <select className="field" name={name} defaultValue={defaultValue ?? ''} required={required}>
        {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
