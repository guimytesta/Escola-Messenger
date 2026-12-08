'use client';

import { useState, useTransition } from 'react';
import { AMOUNTS, CATEGORY_LABEL, HYGIENE, MEALS, MOODS } from '@escola/core';
import type { RoutineCategory } from '@escola/core';
import { addRoutineAction, deleteRoutineAction } from '../actions.ts';

const opts = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => <option key={k} value={k}>{v}</option>);

export function EntryForm({ studentId, categories }: { studentId: string; categories: RoutineCategory[] }) {
  const [cat, setCat] = useState<RoutineCategory>(categories[0]!);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: string) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await addRoutineAction(studentId, cat, values);
      if (!r.ok) { setError(r.error); return; }
      setValues({});
    });
  }

  return (
    <form onSubmit={submit} className="card mt-4 flex flex-col gap-3">
      <label className="flex flex-col gap-1"><span className="font-medium">O que registrar</span>
        <select className="field" value={cat} onChange={(e) => { setCat(e.target.value as RoutineCategory); setValues({}); setError(null); }}>
          {categories.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
        </select></label>
      {cat === 'meal' && (<>
        <label className="flex flex-col gap-1"><span className="font-medium">Refeição</span>
          <select className="field" value={values.meal ?? ''} onChange={set('meal')}><option value="">Escolha…</option>{opts(MEALS)}</select></label>
        <label className="flex flex-col gap-1"><span className="font-medium">Quanto comeu</span>
          <select className="field" value={values.amount ?? ''} onChange={set('amount')}><option value="">Escolha…</option>{opts(AMOUNTS)}</select></label>
      </>)}
      {cat === 'sleep' && (
        <div className="flex gap-3">
          <label className="flex flex-col gap-1"><span className="font-medium">Dormiu às</span><input className="field" type="time" value={values.from ?? ''} onChange={set('from')} /></label>
          <label className="flex flex-col gap-1"><span className="font-medium">Acordou às</span><input className="field" type="time" value={values.to ?? ''} onChange={set('to')} /></label>
        </div>
      )}
      {cat === 'hygiene' && (
        <label className="flex flex-col gap-1"><span className="font-medium">Cuidado</span>
          <select className="field" value={values.kind ?? ''} onChange={set('kind')}><option value="">Escolha…</option>{opts(HYGIENE)}</select></label>
      )}
      {cat === 'behavior' && (
        <label className="flex flex-col gap-1"><span className="font-medium">Como estava</span>
          <select className="field" value={values.mood ?? ''} onChange={set('mood')}><option value="">Escolha…</option>{opts(MOODS)}</select></label>
      )}
      {(cat === 'activity' || cat === 'note') ? (
        <label className="flex flex-col gap-1"><span className="font-medium">{cat === 'activity' ? 'Atividade' : 'Observação'}</span>
          <textarea className="field" rows={3} maxLength={cat === 'activity' ? 500 : 1000} value={values.text ?? ''} onChange={set('text')} /></label>
      ) : (
        <label className="flex flex-col gap-1"><span className="font-medium">Observação (opcional)</span>
          <input className="field" maxLength={cat === 'behavior' ? 300 : 200} value={values.note ?? ''} onChange={set('note')} /></label>
      )}
      {error && <p role="alert" className="font-medium">{error}</p>}
      <button className="btn self-start" type="submit" disabled={pending}>{pending ? 'Salvando…' : 'Registrar'}</button>
    </form>
  );
}

export function DeleteButton({ studentId, entryId }: { studentId: string; entryId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span>
      <button type="button" className="btn-ghost px-2 text-sm" disabled={pending}
        onClick={() => { if (!window.confirm('Apagar este registro?')) return; start(async () => { const r = await deleteRoutineAction(studentId, entryId); if (!r.ok) setError(r.error); }); }}>
        Apagar
      </button>
      {error && <span role="alert" className="ml-2 text-sm">{error}</span>}
    </span>
  );
}
