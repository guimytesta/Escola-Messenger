'use client';

import { useState, useTransition } from 'react';
import { searchDirectoryAction } from '@/app/(app)/student-search.ts';
import type { StudentSearch } from '@/app/(app)/student-search.ts';

// Escolha de aluno dentro dos pop-ups "Novo …": lista fixa (responsável com poucos filhos) ou busca pelo nome.
// Com `name`, o aluno escolhido vai num campo oculto (formulários ActionForm); `onPick` serve aos formulários controlados.
export function StudentPicker({ label = 'Aluno', name, options, search = searchDirectoryAction, onPick }: {
  label?: string; name?: string; options?: { id: string; name: string }[]; search?: StudentSearch; onPick?: (id: string, name: string) => void;
}) {
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(options?.length === 1 ? options[0]! : null);
  const [q, setQ] = useState('');
  const [list, setList] = useState<{ id: string; name: string }[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const choose = (s: { id: string; name: string } | null) => { setPicked(s); setList([]); setQ(''); onPick?.(s?.id ?? '', s?.name ?? ''); };

  if (options) {
    return (
      <label className="flex flex-col gap-1">
        <span className="font-medium">{label} *</span>
        <select className="field" name={name} required defaultValue={options.length === 1 ? options[0]!.id : ''}
          onChange={(e) => { const s = options.find((o) => o.id === e.target.value); onPick?.(s?.id ?? '', s?.name ?? ''); }}>
          {options.length !== 1 && <option value="">Escolha</option>}
          {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
    );
  }
  if (picked) {
    return (
      <div className="flex flex-col gap-1">
        <span className="font-medium">{label} *</span>
        <div className="flex items-center justify-between gap-3 rounded-token border border-line p-2">
          <span className="font-semibold">{picked.name}</span>
          <button type="button" className="btn-ghost px-3 text-sm" onClick={() => choose(null)}>Trocar</button>
        </div>
        {name && <input type="hidden" name={name} value={picked.id} />}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <label className="flex flex-col gap-1"><span className="font-medium">{label} * <span className="font-normal text-muted">(digite ao menos 2 letras)</span></span>
        <input className="field" value={q} autoComplete="off" onChange={(e) => {
          const val = e.target.value; setQ(val); setMsg(null);
          start(async () => { const r = await search(val); if (r.ok) setList(r.students); else setMsg(r.error); });
        }} /></label>
      {msg && <p role="alert" className="text-sm font-medium">{msg}</p>}
      {list.length > 0 && (
        <ul aria-busy={pending} aria-label="Alunos encontrados"
          className="mt-1 flex max-h-64 flex-col overflow-y-auto rounded-2xl border-2 border-text bg-surface p-1.5 shadow-xl">
          {list.map((s) => (
            <li key={s.id}>
              <button type="button" className="min-h-11 w-full rounded-xl px-3 text-left font-semibold hover:bg-lilac hover:text-ink focus-visible:bg-lilac focus-visible:text-ink" onClick={() => choose(s)}>{s.name}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
