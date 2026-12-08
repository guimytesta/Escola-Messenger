import type { Metadata } from 'next';
import { IMPORT_AREAS } from '@escola/core';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { formatDateTime } from '@/lib/dates.ts';
import * as I from '@/lib/services/imports.ts';
import { NewDialog } from '@/components/new-dialog.tsx';
import { ImportForm } from './import-form.tsx';
import { DownloadLink } from '@/components/download-link.tsx';

export const metadata: Metadata = { title: 'Importar' };
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export default async function ImportPage() {
  const user = await requireUser();
  const [areas, history] = await guard(async () => {
    const a = I.availableAreas(user.actor);
    return [a, await I.history(user.actor)] as const;
  });
  const views = areas.map((k) => ({ key: k, label: IMPORT_AREAS[k].label, description: IMPORT_AREAS[k].description, columns: IMPORT_AREAS[k].columns.map((c) => ({ label: c.label, required: !!c.required })) }));

  return (
    <>
      <h1 className="text-xl font-semibold">Importar</h1>
      <p className="mt-1 text-muted">Planilhas para todas as áreas da escola. Cada importação fica no histórico.</p>
      <ImportForm areas={views} />

      <section className="mt-8" aria-labelledby="hist">
        <h2 id="hist" className="text-lg font-semibold">Histórico de importações</h2>
        {history.length === 0 ? <p className="card mt-2">Nenhuma importação ainda.</p> : (
          <ul className="mt-2 flex flex-col gap-2">
            {history.map((h) => (
              <li key={h.id} className="card">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold">{h.areaLabel}</p>
                  <p className="text-sm text-muted">{formatDateTime(h.at)}</p>
                </div>
                <p className="break-words">{h.fileName}</p>
                <p className="text-sm text-muted">Por {h.userName ?? 'usuário removido'} · {h.created} incluída(s) · {h.skipped} já existia(m){h.failed > 0 && ` · ${h.failed} com erro`}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-8 border-t border-dashed border-line pt-3 text-center text-sm">
        <NewDialog label="Arquivos padrão para preenchimento" title="Arquivos padrão" link>
          <p className="mt-2 text-sm text-muted">Baixe o arquivo da área, preencha uma linha por item e envie em Upload. Mantenha a primeira linha (cabeçalho).</p>
          <ul className="mt-3 flex flex-col gap-3">
            {areas.map((k) => (
              <li key={k} className="rounded-token border border-line p-3">
                <p className="font-semibold">{IMPORT_AREAS[k].label}</p>
                <p className="text-sm text-muted">{IMPORT_AREAS[k].columns.map((c) => c.label + (c.required ? '*' : '')).join(', ')}</p>
                <p className="mt-2 flex flex-wrap gap-2">
                  <DownloadLink className="btn-ghost px-3 text-sm" href={`${BASE}/api/import/model/${k}?formato=csv`} filename={`modelo-${k}.csv`}>Baixar .csv</DownloadLink>
                  <DownloadLink className="btn-ghost px-3 text-sm" href={`${BASE}/api/import/model/${k}?formato=xlsx`} filename={`modelo-${k}.xlsx`}>Baixar .xlsx</DownloadLink>
                </p>
              </li>
            ))}
          </ul>
        </NewDialog>
      </div>
    </>
  );
}
