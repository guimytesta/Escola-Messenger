'use client';

import { useState, useTransition } from 'react';
import type { SheetRow } from '@/lib/services/attendance.ts';
import { SaveBar, SaveBarSpace } from '@/components/save-bar.tsx';
import { markAttendanceAction, saveAttendanceBatchAction } from './actions.ts';

type Status = SheetRow['status'];
interface Draft { status: Status; justification: string }

const same = (a: Draft, b: Draft) => a.status === b.status && (a.status !== 'absent' || a.justification.trim() === b.justification.trim());

// Frequência da turma em tabela: marca presente ou ausente por aluno (com justificativa opcional) e salva de uma vez.
export function AttendanceTable({ date, isToday, rows }: { date: string; isToday: boolean; rows: SheetRow[] }) {
  const init = () => Object.fromEntries(rows.map((r) => [r.studentId, { status: r.status, justification: r.justification ?? '' } as Draft]));
  const [base, setBase] = useState<Record<string, Draft>>(init);
  const [draft, setDraft] = useState<Record<string, Draft>>(init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pastReason, setPastReason] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [barError, setBarError] = useState<string | null>(null);
  const [undoFor, setUndoFor] = useState<string | null>(null);
  const [undoReason, setUndoReason] = useState('');
  const [pending, start] = useTransition();

  const markable = rows.filter((r) => r.canMark);
  const changed = rows.filter((r) => r.canMark && !same(draft[r.studentId]!, base[r.studentId]!) && draft[r.studentId]!.status !== 'not_recorded');
  const needsReason = changed.some((r) => r.needsJustification);
  const allPresent = markable.length > 0 && markable.every((r) => draft[r.studentId]!.status === 'present');
  const counts = Object.values(draft).reduce((c, v) => { c[v.status]++; return c; }, { present: 0, absent: 0, not_recorded: 0 } as Record<Status, number>);

  const set = (id: string, patch: Partial<Draft>) => { setMessage(null); setBarError(null); setDraft((d) => ({ ...d, [id]: { ...d[id]!, ...patch } })); };
  function choose(r: SheetRow, status: 'present' | 'absent') {
    const cur = draft[r.studentId]!;
    if (cur.status === status) set(r.studentId, { status: base[r.studentId]!.status, justification: base[r.studentId]!.justification }); // desmarcar volta ao salvo
    else set(r.studentId, { status });
  }
  function toggleAll(on: boolean) {
    setMessage(null); setBarError(null);
    setDraft((d) => {
      const n = { ...d };
      for (const r of markable) n[r.studentId] = on ? { status: 'present', justification: '' } : { ...base[r.studentId]! };
      return n;
    });
  }

  function save() {
    setBarError(null); setMessage(null);
    if (needsReason && !pastReason.trim()) { setBarError('Informe a justificativa da correção do dia anterior.'); return; }
    const payload = changed.map((r) => {
      const d = draft[r.studentId]!;
      return { studentId: r.studentId, status: d.status, justification: r.needsJustification ? pastReason.trim() : d.status === 'absent' ? d.justification.trim() || undefined : undefined };
    });
    start(async () => {
      const res = await saveAttendanceBatchAction(date, payload);
      if (!res.ok) { setBarError(res.error); return; }
      setErrors(res.errors);
      setBase((b) => { const n = { ...b }; for (const id of res.saved) n[id] = { ...draft[id]! }; return n; });
      const bad = Object.keys(res.errors).length;
      setMessage(`${res.saved.length} salvo${res.saved.length === 1 ? '' : 's'}${bad ? ` · ${bad} com erro` : ''}.`);
      if (bad) setBarError(`${bad} aluno${bad === 1 ? '' : 's'} não foi salvo. Veja a mensagem na linha.`);
    });
  }

  function undo(r: SheetRow) {
    start(async () => {
      const res = await markAttendanceAction(r.studentId, date, 'not_recorded', undoReason);
      if (!res.ok) { setErrors((e) => ({ ...e, [r.studentId]: res.error })); return; }
      const blank: Draft = { status: 'not_recorded', justification: '' };
      setBase((b) => ({ ...b, [r.studentId]: blank })); setDraft((d) => ({ ...d, [r.studentId]: blank }));
      setUndoFor(null); setUndoReason('');
    });
  }

  return (
    <div className="mt-4">
      <p role="status" className="mb-2 text-sm text-muted">{counts.present} presentes · {counts.absent} ausentes · {counts.not_recorded} sem registro</p>
      {needsReason && (
        <label className="card mb-3 flex flex-col gap-1">
          <span className="font-medium">Justificativa da correção *</span>
          <span className="text-sm text-muted">Dia anterior: toda alteração exige justificativa e fica registrada na auditoria.</span>
          <input className="field" value={pastReason} maxLength={500} onChange={(e) => setPastReason(e.target.value)} />
        </label>
      )}
      {isToday && markable.length > 0 && (
        <label className="tog tog-p mb-3 inline-flex">
          <input type="checkbox" checked={allPresent} onChange={(e) => toggleAll(e.target.checked)} />
          <span>Selecionar todos presentes</span>
        </label>
      )}
      <div className="overflow-hidden rounded-3xl border border-line bg-surface">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 bg-sun px-3 py-2 text-sm font-bold text-ink">
          <span>Aluno</span><span className="w-24 text-center">Presente</span><span className="w-24 text-center">Ausente</span>
        </div>
        <ul>
          {rows.map((r) => {
            const d = draft[r.studentId]!, b = base[r.studentId]!;
            const lockAbsent = b.status === 'present' && r.hasDailyRecords && !r.canUndo;
            const dirty = r.canMark && !same(d, b);
            return (
              <li key={r.studentId} className={`border-t border-line px-3 py-2 ${dirty ? 'bg-background' : ''}`}>
                <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{r.name}</p>
                    {r.hasDailyRecords && <p className="text-xs text-muted">Há registros do dia</p>}
                    {!r.canMark && <p className="text-xs text-muted">{isToday ? 'Somente leitura' : 'Só a coordenação ou a secretaria alteram dias anteriores'}</p>}
                    {d.status === 'not_recorded' && <p className="text-xs text-muted">Sem registro</p>}
                  </div>
                  {r.canMark ? (<>
                    <label className="tog tog-p w-24 justify-center"><input type="checkbox" aria-label={`Presente: ${r.name}`} checked={d.status === 'present'} onChange={() => choose(r, 'present')} /><span>Presente</span></label>
                    <label className={`tog tog-a w-24 justify-center ${lockAbsent ? 'opacity-50' : ''}`} title={lockAbsent ? 'Já há registros do dia: só a coordenação desfaz a presença.' : undefined}>
                      <input type="checkbox" aria-label={`Ausente: ${r.name}`} checked={d.status === 'absent'} disabled={lockAbsent} onChange={() => choose(r, 'absent')} /><span>Ausente</span></label>
                  </>) : (<><span className="w-24 text-center text-sm">{d.status === 'present' ? 'Presente' : ''}</span><span className="w-24 text-center text-sm">{d.status === 'absent' ? 'Ausente' : ''}</span></>)}
                </div>
                {d.status === 'absent' && r.canMark && !r.needsJustification && (
                  <label className="mt-2 block"><span className="sr-only">Justificativa de {r.name}</span>
                    <input className="field" placeholder="Justificativa (opcional)" maxLength={500} value={d.justification} onChange={(e) => set(r.studentId, { justification: e.target.value })} /></label>
                )}
                {d.status === 'absent' && d.justification && (!r.canMark || r.needsJustification) && <p className="mt-1 text-sm">Justificativa: {d.justification}</p>}
                {r.canUndo && b.status !== 'not_recorded' && (
                  undoFor === r.studentId ? (
                    <div className="mt-2 flex flex-col gap-2">
                      <label className="flex flex-col gap-1 text-sm"><span>Justificativa para desfazer *</span><input className="field" value={undoReason} maxLength={500} onChange={(e) => setUndoReason(e.target.value)} /></label>
                      <div className="flex gap-2"><button type="button" className="btn" disabled={pending || !undoReason.trim()} onClick={() => undo(r)}>Confirmar</button>
                        <button type="button" className="btn-ghost" onClick={() => { setUndoFor(null); setUndoReason(''); }}>Cancelar</button></div>
                    </div>
                  ) : <button type="button" className="mt-1 text-xs underline" onClick={() => setUndoFor(r.studentId)}>Desfazer o registro (coordenação)</button>
                )}
                {errors[r.studentId] && <p role="alert" className="alert mt-2 text-sm">{errors[r.studentId]}</p>}
              </li>
            );
          })}
        </ul>
      </div>
      <SaveBarSpace />
      <SaveBar count={changed.length} pending={pending} label="Salvar frequência" onSave={save} message={message} error={barError} />
    </div>
  );
}
