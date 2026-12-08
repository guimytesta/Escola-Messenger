'use client';

import { useState, useTransition } from 'react';
import { createIncidentAction, releaseIncidentAction } from '../actions.ts';
import { useCloseDialog } from '@/components/new-dialog.tsx';
import { StudentPicker } from '@/components/student-picker.tsx';

export function IncidentForm({ studentId }: { studentId?: string }) {
  const close = useCloseDialog();
  const [picked, setPicked] = useState(studentId ?? '');
  const empty = { kind: 'conflict', severity: 'medium', description: '', actionsTaken: '' };
  const [v, setV] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const f = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => {
      e.preventDefault(); setError(null);
      if (!picked) { setError('Escolha o aluno.'); return; }
      start(async () => { const r = await createIncidentAction(picked, v); if (!r.ok) setError(r.error); else { setV(empty); close(); } });
    }}>
      {!studentId && <StudentPicker onPick={(id) => setPicked(id)} />}
      <div className="flex gap-3">
        <label className="flex flex-1 flex-col gap-1"><span className="font-medium">Tipo</span>
          <select className="field" value={v.kind} onChange={f('kind')}>
            <option value="behavior">Comportamento</option><option value="conflict">Conflito</option><option value="accident">Acidente</option><option value="health">Mal-estar / saúde</option><option value="other">Outra</option>
          </select></label>
        <label className="flex flex-1 flex-col gap-1"><span className="font-medium">Gravidade</span>
          <select className="field" value={v.severity} onChange={f('severity')}><option value="low">Leve</option><option value="medium">Média</option><option value="high">Alta</option></select></label>
      </div>
      <label className="flex flex-col gap-1"><span className="font-medium">O que aconteceu *</span><textarea className="field" required rows={4} maxLength={2000} value={v.description} onChange={f('description')} /></label>
      <label className="flex flex-col gap-1"><span className="font-medium">Providências tomadas</span><textarea className="field" rows={2} maxLength={1000} value={v.actionsTaken} onChange={f('actionsTaken')} /></label>
      <p className="text-sm text-muted">A ocorrência não pode ser editada depois de registrada e só chega à família quando a coordenação liberar.</p>
      {error && <p role="alert" className="font-medium">{error}</p>}
      <button className="btn self-start" disabled={pending}>{pending ? 'Salvando…' : 'Registrar ocorrência'}</button>
    </form>
  );
}

export function ReleaseButton({ studentId, id }: { studentId: string; id: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span>
      <button type="button" className="btn-ghost px-3 text-sm" disabled={pending}
        onClick={() => { if (window.confirm('Liberar esta ocorrência para os responsáveis? Eles serão avisados e não é possível desfazer.')) start(async () => { const r = await releaseIncidentAction(studentId, id); if (!r.ok) setError(r.error); }); }}>
        Liberar aos responsáveis
      </button>
      {error && <span role="alert" className="ml-2 text-sm">{error}</span>}
    </span>
  );
}
