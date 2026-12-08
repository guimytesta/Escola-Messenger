'use client';

import { useState, useTransition } from 'react';
import { addAlertAction, archiveAlertAction, validateAlertAction } from '../actions.ts';
import { useCloseDialog } from '@/components/new-dialog.tsx';
import { StudentPicker } from '@/components/student-picker.tsx';

// Sem `studentId` (tela geral de alertas) o aluno é escolhido no próprio formulário, por busca.
export function AlertForm({ studentId }: { studentId?: string }) {
  const close = useCloseDialog();
  const [picked, setPicked] = useState(studentId ?? '');
  const [v, setV] = useState({ kind: 'allergy', severity: 'attention', description: '' });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => {
      e.preventDefault(); setError(null);
      if (!picked) { setError('Escolha o aluno.'); return; }
      start(async () => { const r = await addAlertAction(picked, v); if (!r.ok) setError(r.error); else { setV({ ...v, description: '' }); close(); } });
    }}>
      {!studentId && <StudentPicker onPick={(id) => setPicked(id)} />}
      <label className="flex flex-col gap-1"><span className="font-medium">Tipo</span>
        <select className="field" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>
          <option value="allergy">Alergia</option><option value="food_restriction">Restrição alimentar</option><option value="condition">Condição de saúde</option>
        </select></label>
      <label className="flex flex-col gap-1"><span className="font-medium">Gravidade</span>
        <select className="field" value={v.severity} onChange={(e) => setV({ ...v, severity: e.target.value })}>
          <option value="attention">Atenção</option><option value="severe">Grave</option>
        </select></label>
      <label className="flex flex-col gap-1"><span className="font-medium">Descrição *</span>
        <input className="field" required maxLength={300} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></label>
      {error && <p role="alert" className="font-medium">{error}</p>}
      <button className="btn self-start" disabled={pending}>{pending ? 'Salvando…' : 'Registrar alerta'}</button>
    </form>
  );
}

export function AlertActions({ studentId, id, canValidate, canArchive }: { studentId: string; id: string; canValidate: boolean; canArchive: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) => start(async () => { const r = await fn(); if (!r.ok) setError(r.error); });
  return (
    <span className="flex flex-wrap gap-2">
      {canValidate && <button type="button" className="btn-ghost px-3 text-sm" disabled={pending} onClick={() => run(() => validateAlertAction(studentId, id))}>Validar</button>}
      {canArchive && <button type="button" className="btn-ghost px-3 text-sm" disabled={pending}
        onClick={() => { if (window.confirm('Arquivar este alerta?')) run(() => archiveAlertAction(studentId, id)); }}>Arquivar</button>}
      {error && <span role="alert" className="text-sm">{error}</span>}
    </span>
  );
}
