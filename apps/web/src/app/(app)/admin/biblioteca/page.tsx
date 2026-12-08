import type { Metadata } from 'next';
import { requirePermission } from '@/lib/session.ts';
import { getConfigForAdmin } from '@/lib/services/library.ts';
import { ActionForm, Field } from '@/components/action-form.tsx';
import { saveLibrarySettings } from './actions.ts';

export const metadata: Metadata = { title: 'Biblioteca (regras)' };

export default async function LibrarySettingsPage() {
  const user = await requirePermission('admin', 'settings');
  const cfg = await getConfigForAdmin(user.actor);
  return (
    <>
      <h1 className="text-xl font-semibold">Biblioteca</h1>
      <p className="mt-1 text-muted">Regras dos empréstimos. Valem para os próximos empréstimos; os que já estão em aberto mantêm o prazo com que foram feitos.</p>
      <ActionForm action={saveLibrarySettings} submit="Salvar" resetOnOk={false} className="card mt-4">
        <Field label="Prazo de devolução (dias)" name="loanDays" type="number" required defaultValue={String(cfg.loanDays)} hint="De 1 a 90 dias. Padrão: 7." />
        <Field label="Livros por aluno ao mesmo tempo" name="maxLoansPerStudent" type="number" required defaultValue={String(cfg.maxLoansPerStudent)} hint="De 1 a 20. Padrão: 2." />
      </ActionForm>
    </>
  );
}
