'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { HYGIENE } from '@escola/core';
import type { RoutineCategory } from '@escola/core';
import type { BatchStudent, RoutineSlots, SheetStudent } from '@/lib/services/routine.ts';
import { SaveBar, SaveBarSpace } from '@/components/save-bar.tsx';
import { saveRoutineBatchAction } from './actions.ts';

type MealKey = 'breakfast' | 'lunch' | 'snack';
const MEAL_COLS: MealKey[] = ['breakfast', 'lunch', 'snack'];
const MEAL_SHORT: Record<MealKey, string> = { breakfast: 'Café', lunch: 'Almoço', snack: 'Lanche' };
// Ordem do ciclo a cada toque; vazio = sem lançamento.
const AMOUNT_CYCLE = ['', 'all', 'half', 'little', 'nothing'] as const;
const AMOUNT_LABEL: Record<string, string> = { all: 'Tudo', half: 'Metade', little: 'Pouco', nothing: 'Nada' };
const AMOUNT_TONE: Record<string, number> = { all: 1, half: 2, little: 3, nothing: 4 };
const MOOD_CYCLE = ['', 'happy', 'calm', 'agitated', 'sad', 'tired'] as const;
const MOOD_LABEL: Record<string, string> = { happy: 'Alegre', calm: 'Calmo', agitated: 'Agitado', sad: 'Triste', tired: 'Cansado' };
const MOOD_TONE: Record<string, number> = { happy: 1, calm: 5, agitated: 3, sad: 6, tired: 2 };

interface Draft { meals: Partial<Record<MealKey, string>>; mood: string; from: string; to: string; hygiene: string[]; activity: string; note: string }
const toDraft = (s: RoutineSlots): Draft => ({ meals: { ...s.meals }, mood: s.mood ?? '', from: s.sleep?.from ?? '', to: s.sleep?.to ?? '', hygiene: [...s.hygiene], activity: s.activity ?? '', note: s.note ?? '' });
const next = <T extends readonly string[]>(cycle: T, cur: string) => cycle[(cycle.indexOf(cur as T[number]) + 1) % cycle.length]!;

// O que mudou de um aluno, no formato do servidor (só os itens alterados).
function diff(id: string, d: Draft, b: Draft): { item?: BatchStudent; invalid?: string } {
  const item: BatchStudent = { studentId: id };
  let n = 0;
  for (const m of MEAL_COLS) if ((d.meals[m] ?? '') !== (b.meals[m] ?? '')) { (item.meals ??= {})[m] = d.meals[m] || null; n++; }
  if (d.mood !== b.mood) { item.mood = d.mood || null; n++; }
  if (d.from !== b.from || d.to !== b.to) {
    if (d.from && d.to) { item.sleep = { from: d.from, to: d.to }; n++; }
    else if (!d.from && !d.to) { item.sleep = null; n++; }
    else return { invalid: 'Sono: informe o início e o fim.' };
  }
  for (const k of Object.keys(HYGIENE)) {
    const on = d.hygiene.includes(k), was = b.hygiene.includes(k);
    if (on !== was) { (item.hygiene ??= {})[k] = on; n++; }
  }
  if (d.activity.trim() !== b.activity.trim()) { item.activity = d.activity.trim() || null; n++; }
  if (d.note.trim() !== b.note.trim()) { item.note = d.note.trim() || null; n++; }
  return n ? { item } : {};
}

export function RoutineTable({ classId, students, writable, visible, classNote, canWriteNote }: {
  classId: string; students: SheetStudent[]; writable: RoutineCategory[]; visible: RoutineCategory[]; classNote: string; canWriteNote: boolean;
}) {
  const [base, setBase] = useState<Record<string, Draft>>(() => Object.fromEntries(students.map((s) => [s.id, toDraft(s.slots)])));
  const [draft, setDraft] = useState<Record<string, Draft>>(() => Object.fromEntries(students.map((s) => [s.id, toDraft(s.slots)])));
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState(classNote);
  const [baseNote, setBaseNote] = useState(classNote);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [barError, setBarError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const can = (c: RoutineCategory) => writable.includes(c);
  const sees = (c: RoutineCategory) => visible.includes(c);
  const edit = (id: string, patch: Partial<Draft>) => { setMessage(null); setBarError(null); setDraft((d) => ({ ...d, [id]: { ...d[id]!, ...patch } })); };

  const changes = students.map((s) => (s.canEdit ? diff(s.id, draft[s.id]!, base[s.id]!) : {}));
  const noteChanged = canWriteNote && note.trim() !== baseNote.trim();
  const count = changes.filter((c) => c.item || c.invalid).length + (noteChanged ? 1 : 0);

  function save() {
    setMessage(null); setBarError(null);
    const bad = changes.findIndex((c) => c.invalid);
    if (bad >= 0) { setBarError(`${students[bad]!.name.split(' ')[0]}: ${changes[bad]!.invalid}`); setOpen((o) => ({ ...o, [students[bad]!.id]: true })); return; }
    const list = changes.flatMap((c) => (c.item ? [c.item] : []));
    start(async () => {
      const r = await saveRoutineBatchAction(classId, { students: list, classNote: noteChanged ? note.trim() : undefined });
      if (!r.ok) { setBarError(r.error); return; }
      setErrors(r.errors);
      setBase((b) => { const n = { ...b }; for (const id of r.saved) n[id] = { ...draft[id]!, meals: { ...draft[id]!.meals }, hygiene: [...draft[id]!.hygiene] }; return n; });
      if (r.noteSaved) setBaseNote(note.trim());
      const nbad = Object.keys(r.errors).length;
      setMessage(`${r.saved.length + (r.noteSaved ? 1 : 0)} salvo${r.saved.length + (r.noteSaved ? 1 : 0) === 1 ? '' : 's'}${nbad ? ` · ${nbad} com erro` : ''}.`);
      if (nbad) setBarError(`${nbad} aluno${nbad === 1 ? '' : 's'} não foi salvo. Veja a mensagem na linha.`);
    });
  }

  const cols: { key: string; label: string }[] = [
    ...(sees('meal') ? MEAL_COLS.map((m) => ({ key: m, label: MEAL_SHORT[m] })) : []),
    ...(sees('behavior') ? [{ key: 'mood', label: 'Humor' }] : []),
  ];

  return (
    <div className="mt-4">
      {sees('activity') && (
        <div className="card mb-3">
          <label htmlFor="class-note" className="font-semibold">Observação geral da turma</label>
          <textarea id="class-note" className="field mt-1 py-2" rows={2} maxLength={1000} readOnly={!canWriteNote} placeholder={canWriteNote ? 'Ex.: dia de chuva, recreio na sala.' : ''}
            value={note} onChange={(e) => { setNote(e.target.value); setMessage(null); setBarError(null); }} />
        </div>
      )}
      <p className="mb-2 text-sm text-muted">Toque na célula para mudar a opção. Só alunos presentes recebem lançamento.</p>
      <div className="overflow-x-auto rounded-3xl border border-line bg-surface">
        <table className="w-full min-w-[34rem] border-collapse text-sm">
          <thead>
            <tr className="bg-sun text-ink">
              <th scope="col" className="sticky left-0 z-10 bg-sun px-3 py-2 text-left">Aluno</th>
              {cols.map((c) => <th key={c.key} scope="col" className="px-1 py-2 text-center">{c.label}</th>)}
              <th scope="col" className="px-2 py-2 text-center">Mais</th>
            </tr>
          </thead>
          <tbody>
            {students.map((s) => {
              const d = draft[s.id]!;
              const dirty = !!changes[students.indexOf(s)]?.item;
              const off = !s.canEdit;
              return (
                <RowGroup key={s.id}>
                  <tr className={`border-t border-line ${dirty ? 'bg-background' : ''}`}>
                    <th scope="row" className="sticky left-0 z-10 bg-surface px-3 py-2 text-left font-semibold">
                      <Link href={`/rotina/${s.id}`} className="underline-offset-2 hover:underline">{s.name.split(' ').slice(0, 2).join(' ')}</Link>
                      {off && <span className="block text-xs font-normal text-muted">{s.status === 'absent' ? 'Ausente' : 'Sem presença'}</span>}
                    </th>
                    {sees('meal') && MEAL_COLS.map((m) => {
                      const v = d.meals[m] ?? '';
                      return <td key={m} className="px-1 py-1.5">
                        <button type="button" className="rt-cell" data-tone={AMOUNT_TONE[v] ?? ''} disabled={off || !can('meal')} aria-label={`${MEAL_SHORT[m]} de ${s.name}: ${AMOUNT_LABEL[v] ?? 'sem lançamento'}`}
                          onClick={() => edit(s.id, { meals: { ...d.meals, [m]: next(AMOUNT_CYCLE, v) } })}>{AMOUNT_LABEL[v] ?? '—'}</button></td>;
                    })}
                    {sees('behavior') && (
                      <td className="px-1 py-1.5"><button type="button" className="rt-cell" data-tone={MOOD_TONE[d.mood] ?? ''} disabled={off || !can('behavior')} aria-label={`Humor de ${s.name}: ${MOOD_LABEL[d.mood] ?? 'sem lançamento'}`}
                        onClick={() => edit(s.id, { mood: next(MOOD_CYCLE, d.mood) })}>{MOOD_LABEL[d.mood] ?? '—'}</button></td>
                    )}
                    <td className="px-2 py-1.5 text-center">
                      <button type="button" className="min-h-11 rounded-xl border-2 border-line px-3 text-xs font-bold" aria-expanded={!!open[s.id]} aria-label={`Mais itens de ${s.name}`}
                        onClick={() => setOpen((o) => ({ ...o, [s.id]: !o[s.id] }))}>{open[s.id] ? 'Fechar' : (d.note || d.activity || d.from || d.hygiene.length) ? 'Mais •' : 'Mais'}</button>
                    </td>
                  </tr>
                  {open[s.id] && (
                    <tr className="bg-background">
                      <td colSpan={cols.length + 2} className="px-3 pb-3 pt-1">
                        <div className="grid gap-3 sm:grid-cols-2">
                          {sees('sleep') && (
                            <fieldset disabled={off || !can('sleep')} className="min-w-0"><legend className="text-sm font-semibold">Sono</legend>
                              <div className="mt-1 flex gap-2">
                                <label className="flex-1 text-xs">Dormiu às<input className="field" type="time" value={d.from} onChange={(e) => edit(s.id, { from: e.target.value })} /></label>
                                <label className="flex-1 text-xs">Acordou às<input className="field" type="time" value={d.to} onChange={(e) => edit(s.id, { to: e.target.value })} /></label>
                              </div></fieldset>
                          )}
                          {sees('hygiene') && (
                            <fieldset disabled={off || !can('hygiene')} className="min-w-0"><legend className="text-sm font-semibold">Higiene</legend>
                              <div className="mt-1 flex flex-wrap gap-2">
                                {Object.entries(HYGIENE).map(([k, label]) => (
                                  <label key={k} className="tog tog-p"><input type="checkbox" checked={d.hygiene.includes(k)}
                                    onChange={(e) => edit(s.id, { hygiene: e.target.checked ? [...d.hygiene, k] : d.hygiene.filter((x) => x !== k) })} /><span>{label}</span></label>
                                ))}
                              </div></fieldset>
                          )}
                          {sees('activity') && <label className="text-sm font-semibold sm:col-span-2">Atividade
                            <input className="field mt-1 font-normal" maxLength={500} disabled={off || !can('activity')} value={d.activity} onChange={(e) => edit(s.id, { activity: e.target.value })} /></label>}
                          {sees('note') && <label className="text-sm font-semibold sm:col-span-2">Observação sobre {s.name.split(' ')[0]}
                            <textarea className="field mt-1 py-2 font-normal" rows={2} maxLength={1000} disabled={off || !can('note')} value={d.note} onChange={(e) => edit(s.id, { note: e.target.value })} /></label>}
                        </div>
                      </td>
                    </tr>
                  )}
                  {errors[s.id] && <tr><td colSpan={cols.length + 2} className="px-3 pb-2"><p role="alert" className="alert text-sm">{errors[s.id]}</p></td></tr>}
                </RowGroup>
              );
            })}
          </tbody>
        </table>
      </div>
      <SaveBarSpace />
      <SaveBar count={count} pending={pending} label="Salvar rotina" onSave={save} message={message} error={barError} />
    </div>
  );
}

function RowGroup({ children }: { children: React.ReactNode }) { return <>{children}</>; }
