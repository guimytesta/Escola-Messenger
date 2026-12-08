import type { Metadata } from 'next';
import { requirePermission } from '@/lib/session.ts';
import { getNotifyAbsence } from '@/lib/services/attendance.ts';
import { ActionForm, Check } from '@/components/action-form.tsx';
import { saveAttendanceSettings } from './actions.ts';

export const metadata: Metadata = { title: 'Frequência (configuração)' };

export default async function AttendanceSettingsPage() {
  const user = await requirePermission('admin', 'settings');
  const notify = await getNotifyAbsence(user.actor);
  return (
    <>
      <h1 className="text-xl font-semibold">Frequência</h1>
      <ActionForm action={saveAttendanceSettings} submit="Salvar" resetOnOk={false} className="card mt-4">
        <Check label="Avisar os responsáveis quando o aluno for marcado como ausente" name="notifyAbsence" defaultChecked={notify} />
        <p className="text-sm text-muted">O aviso é genérico (“Aviso sobre a frequência do seu filho”) e leva ao dia do aluno dentro do aplicativo. Não é repetido se a presença for trocada várias vezes no mesmo dia.</p>
      </ActionForm>
    </>
  );
}
