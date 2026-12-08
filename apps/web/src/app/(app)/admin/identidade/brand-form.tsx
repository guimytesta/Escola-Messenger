'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export function BrandForm({ kind, title, help, current }: { kind: 'logo' | 'icon'; title: string; help: string; current: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function send(body: FormData) {
    setError(null); setOk(null);
    const r = await fetch(`${BASE}/api/brand`, { method: 'POST', body });
    const data = (await r.json().catch(() => null)) as { error?: string } | null;
    if (!r.ok) { setError(data?.error ?? 'Não foi possível salvar.'); return false; }
    return true;
  }
  const upload = () => start(async () => {
    const file = input.current?.files?.[0];
    if (!file) { setError('Escolha um arquivo.'); return; }
    const body = new FormData(); body.append('kind', kind); body.append('file', file);
    if (await send(body)) { setOk('Salvo.'); if (input.current) input.current.value = ''; router.refresh(); }
  });
  const remove = () => start(async () => {
    if (!window.confirm('Remover? O sistema volta ao padrão.')) return;
    const body = new FormData(); body.append('kind', kind); body.append('remove', '1');
    if (await send(body)) { setOk('Removido.'); router.refresh(); }
  });

  return (
    <section className="card mt-4" aria-labelledby={`b-${kind}`}>
      <h2 id={`b-${kind}`} className="text-lg font-semibold">{title}</h2>
      <p className="text-sm text-muted">{help}</p>
      {current && /* eslint-disable-next-line @next/next/no-img-element */ <img src={current} alt={`${title} atual`} className="mt-3 max-h-24 w-auto rounded-sm border border-line bg-surface p-1" />}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input ref={input} type="file" accept={kind === 'icon' ? 'image/png' : 'image/png,image/jpeg,image/webp'} aria-label={`Arquivo do ${title.toLowerCase()}`} className="field" />
        <button type="button" className="btn" disabled={pending} onClick={upload}>{pending ? 'Enviando…' : 'Enviar'}</button>
        {current && <button type="button" className="btn-ghost" disabled={pending} onClick={remove}>Remover</button>}
      </div>
      {error && <p role="alert" className="mt-2 font-medium">{error}</p>}
      {ok && <p role="status" className="mt-2 text-sm">{ok}</p>}
    </section>
  );
}
