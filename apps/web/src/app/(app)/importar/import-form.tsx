'use client';

import { startTransition, useActionState, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { importAction } from './actions.ts';
import type { ImportState } from './actions.ts';

export interface AreaView { key: string; label: string; description: string; columns: { label: string; required: boolean }[] }

// Escolhe a área, envia a planilha (upload só de tabela), mostra a prévia (novas x já existentes x com erro) e confirma.
export function ImportForm({ areas }: { areas: AreaView[] }) {
  const [state, action, pending] = useActionState<ImportState, FormData>(importAction, { status: 'idle' });
  const [area, setArea] = useState(areas[0]!.key);
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const spec = areas.find((a) => a.key === area)!;

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    setFileError(null); setFileName('');
    if (!f) return;
    if (!/\.(csv|xlsx)$/i.test(f.name)) { setFileError(`Envie só arquivos de tabela (.csv ou .xlsx). “${f.name}” não é uma tabela aceita.`); e.target.value = ''; return; }
    if (f.size > 3 * 1024 * 1024) { setFileError('O arquivo é grande demais (máximo 3 MB). Divida em partes.'); e.target.value = ''; return; }
    setFileName(f.name);
  }
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => action(data));
  }

  const r = state.report;
  const issues = r?.issues ?? [];
  const forArea = r?.area === area;
  const canConfirm = state.status === 'preview' && forArea && !!r && r.created > 0 && !(area === 'alunos' && r.failed > 0);
  return (
    <form method="post" onSubmit={onSubmit} className="mt-4 flex flex-col gap-4">
      <div role="group" aria-label="Área da importação" className="flex flex-wrap gap-2">
        {areas.map((a) => (
          <button key={a.key} type="button" className={a.key === area ? 'btn px-3 text-sm' : 'btn-ghost px-3 text-sm'} aria-pressed={a.key === area}
            onClick={() => { setArea(a.key); }}>{a.label}</button>
        ))}
      </div>
      <input type="hidden" name="area" value={area} />

      <div className="card">
        <h2 className="text-lg font-semibold">Importar {spec.label.toLowerCase()}</h2>
        <p className="mt-1 text-sm text-muted">{spec.description}</p>
        <p className="mt-2 text-sm">Colunas: {spec.columns.map((c, i) => <span key={c.label}>{i > 0 && ', '}<b>{c.label}</b>{c.required && '*'}</span>)}.</p>
        <p className="mt-2 text-sm">Só arquivos de tabela (<b>.csv</b> ou <b>.xlsx</b>). Primeiro você vê uma prévia; nada é gravado até confirmar. Linhas que já existem no sistema não são incluídas.</p>
        <label className="mt-3 flex flex-col gap-1">
          <span className="font-medium">Upload da planilha</span>
          <input className="field py-2" type="file" name="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} />
        </label>
        {fileError && <p role="alert" className="alert mt-2">{fileError}</p>}
        {state.status === 'error' && state.errors && <div role="alert" className="alert mt-2">{state.errors.join(' ')}</div>}
        <div className="mt-3 flex flex-wrap gap-3">
          <button className="btn-ghost" type="submit" name="intent" value="preview" disabled={pending || !fileName}>{pending ? 'Analisando…' : 'Ver prévia'}</button>
          <button className="btn" type="submit" name="intent" value="commit" disabled={pending || !fileName || !canConfirm}
            title={!canConfirm ? 'Veja a prévia antes de importar' : undefined}>Confirmar importação</button>
        </div>
      </div>

      {r && forArea && (state.status === 'preview' || state.status === 'done') && (
        <div role="status" className="alert">
          <p className="font-semibold">{state.status === 'done' ? `Importação concluída: ${r.fileName}` : `Prévia de ${r.fileName} (nada foi gravado ainda)`}</p>
          <ul className="mt-1 list-disc pl-5 font-normal">
            <li>{r.created} {state.status === 'done' ? (r.created === 1 ? 'incluída' : 'incluídas') : (r.created === 1 ? 'seria incluída' : 'seriam incluídas')}</li>
            <li>{r.skipped} já {r.skipped === 1 ? 'existe' : 'existem'} no sistema (ou repetida{r.skipped === 1 ? '' : 's'} no arquivo): não {r.skipped === 1 ? 'é incluída' : 'são incluídas'}</li>
            {r.failed > 0 && <li>{r.failed} com erro: {area === 'alunos' && state.status === 'preview' ? 'corrija o arquivo e envie de novo' : 'não entram'}</li>}
            {r.notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </div>
      )}
      {r && forArea && issues.length > 0 && (
        <div className="card">
          <p className="font-semibold">Linhas com aviso ou erro</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {issues.slice(0, 100).map((i, k) => <li key={k}>Linha {i.line}: {i.message}</li>)}
          </ul>
          {issues.length > 100 && <p className="mt-1 text-sm text-muted">E mais {issues.length - 100} ocorrência(s).</p>}
        </div>
      )}
    </form>
  );
}
