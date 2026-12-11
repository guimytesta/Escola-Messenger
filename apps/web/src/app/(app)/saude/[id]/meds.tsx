'use client';

import { useState, useTransition } from 'react';
import { AttachmentPicker } from '@/components/attachment-picker.tsx';
import { useCloseDialog } from '@/components/new-dialog.tsx';
import { administerMedicationAction, cancelMedicationAction, decideMedicationAction, submitMedicationAction } from '../actions.ts';

type R = { ok: true } | { ok: false; error: string };

export function MedForm({ studentId, today }: { studentId: string; today: string }) {
  const close = useCloseDialog();
  const [v, setV] = useState({ name: '', dose: '', schedule: '', startDate: today, endDate: today });
  const [files, setFiles] = useState<string[]>([]);
  const [reset, setReset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const f = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => {
      e.preventDefault(); setError(null);
      start(async () => {
        const r = await submitMedicationAction(studentId, { ...v, attachmentIds: files });
        if (!r.ok) setError(r.error); else { setV({ ...v, name: '', dose: '', schedule: '' }); setReset((n) => n + 1); close(); }
      });
    }}>
      <label className="flex flex-col gap-1"><span className="font-medium">Medicamento *</span><input className="field" required maxLength={120} value={v.name} onChange={f('name')} /></label>
      <label className="flex flex-col gap-1"><span className="font-medium">Dose *</span><input className="field" required maxLength={120} value={v.dose} onChange={f('dose')} /></label>
      <label className="flex flex-col gap-1"><span className="font-medium">Horários e orientações *</span><input className="field" required maxLength={300} value={v.schedule} onChange={f('schedule')} /></label>
      <div className="flex gap-3">
        <label className="flex flex-1 flex-col gap-1"><span className="font-medium">Início</span><input className="field" type="date" required value={v.startDate} onChange={f('startDate')} /></label>
        <label className="flex flex-1 flex-col gap-1"><span className="font-medium">Fim</span><input className="field" type="date" required value={v.endDate} onChange={f('endDate')} /></label>
      </div>
      <div><p className="font-medium">Foto da receita ou laudo (opcional)</p><AttachmentPicker max={2} onChange={setFiles} resetSignal={reset} /></div>
      {error && <p role="alert" className="font-medium">{error}</p>}
      <button className="btn self-start" disabled={pending}>{pending ? 'Enviando…' : 'Enviar autorização'}</button>
    </form>
  );
}

export function MedActions({ studentId, id, canDecide, canCancel, canAdminister, canAdministerNow }: {
  studentId: string; id: string; canDecide: boolean; canCancel: boolean; canAdminister: boolean; canAdministerNow: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<R>) => start(async () => { setError(null); const r = await fn(); if (!r.ok) setError(r.error); });
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {canDecide && <button type="button" className="btn px-3 text-sm" disabled={pending} onClick={() => run(() => decideMedicationAction(studentId, id, 'validate'))}>Validar</button>}
        {canDecide && reason === null && <button type="button" className="btn-ghost px-3 text-sm" onClick={() => setReason('')}>Recusar</button>}
        {canCancel && <button type="button" className="btn-ghost px-3 text-sm" disabled={pending} onClick={() => { if (window.confirm('Cancelar esta autorização?')) run(() => cancelMedicationAction(studentId, id)); }}>Cancelar</button>}
      </div>
      {reason !== null && (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-sm"><span>Motivo da recusa *</span><input className="field" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div className="flex gap-2">
            <button type="button" className="btn px-3 text-sm" disabled={pending || !reason.trim()} onClick={() => run(() => decideMedicationAction(studentId, id, 'reject', reason))}>Confirmar recusa</button>
            <button type="button" className="btn-ghost px-3 text-sm" onClick={() => setReason(null)}>Voltar</button>
          </div>
        </div>
      )}
      {canAdminister && (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-sm"><span>Observação (opcional)</span><input className="field" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <button type="button" className="btn self-start px-3 text-sm" disabled={pending || !canAdministerNow}
            title={canAdministerNow ? undefined : 'Registre a presença do aluno hoje.'}
            onClick={() => run(async () => { const r = await administerMedicationAction(studentId, id, note); if (r.ok) setNote(''); return r; })}>Registrar administração</button>
          {!canAdministerNow && <p className="text-sm text-muted">Aluno sem presença registrada hoje: administração desativada.</p>}
        </div>
      )}
      {error && <p role="alert" className="text-sm font-medium">{error}</p>}
    </div>
  );
}
