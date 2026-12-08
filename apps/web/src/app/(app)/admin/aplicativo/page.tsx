import type { Metadata } from 'next';
import { requirePermission } from '@/lib/session.ts';
import { nativeOverview } from '@/lib/services/native-push.ts';

export const metadata: Metadata = { title: 'Aplicativo nas lojas' };

const tone = (s: string) => (s.startsWith('ativo') ? 'bg-mint' : s.startsWith('erro') ? 'bg-coral' : 'bg-line');

export default async function NativeAppPage() {
  const user = await requirePermission('admin', 'settings');
  const o = await nativeOverview(user.actor);
  const rows = [
    { key: 'ios', name: 'iPhone (App Store)', status: o.ios.status, devices: o.ios.devices, detail: o.ios.bundleId ? `Identificador: ${o.ios.bundleId}` : 'Falta a chave .p8 e os códigos da conta Apple (APNS_*).' },
    { key: 'android', name: 'Android (Google Play)', status: o.android.status, devices: o.android.devices, detail: o.android.project ? `Projeto Firebase: ${o.android.project}` : 'Falta a conta de serviço do Firebase (FCM_SERVICE_ACCOUNT_FILE).' },
  ];
  return (
    <>
      <h1>Aplicativo nas lojas</h1>
      <p className="mt-1 text-muted">Situação dos avisos do aplicativo da escola no iPhone e no Android. As chaves ficam no servidor (pasta <code>deploy/secrets</code>), nunca nesta tela.</p>
      <ul className="mt-4 flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.key} className="card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{r.name}</h2>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold text-ink ${tone(r.status)}`}>{r.status.startsWith('erro') ? 'Com erro' : r.status.startsWith('ativo') ? 'Avisos ativos' : 'Avisos desligados'}</span>
            </div>
            <p className="mt-1 text-sm">{r.detail}</p>
            <p className="text-sm text-muted">{r.devices} aparelho{r.devices === 1 ? '' : 's'} com o aplicativo registrado para receber avisos.</p>
            {r.status.startsWith('erro') && <p role="alert" className="mt-1 text-sm font-medium">{r.status}</p>}
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted">Para testar: abra o aplicativo no celular, entre em <b>Aplicativo e avisos</b> e toque em <b>Enviar aviso de teste</b>. Passo a passo da publicação e das chaves: <code>docs/APP-LOJAS.md</code>.</p>
    </>
  );
}
