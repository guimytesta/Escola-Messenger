import type { Metadata } from 'next';
import { requireUser } from '@/lib/session.ts';
import { countSubscriptions, getPreferences, vapidPublicKey, webPushEnabled } from '@/lib/services/push.ts';
import { ActionForm, Check } from '@/components/action-form.tsx';
import { PushPanel } from './push-panel.tsx';
import { NativeSettings } from './native-settings.tsx';
import { WebOnly } from '@/components/native-only.tsx';
import { nativeConfigured, nativeEnabled } from '@/lib/services/native-push.ts';
import { savePreferencesAction } from './actions.ts';

export const metadata: Metadata = { title: 'Aplicativo e avisos' };

const LABELS = { post: 'Recados do mural', event: 'Eventos do calendário', message: 'Mensagens das conversas', attendance: 'Frequência do meu filho', health: 'Saúde do meu filho', consent: 'Autorizações da escola', incident: 'Ocorrências do meu filho' } as const;

export default async function AppPage() {
  const user = await requireUser();
  const [prefs, subs] = await Promise.all([getPreferences(user.actor), countSubscriptions(user.actor)]);
  return (
    <>
      <h1 className="text-xl font-semibold">Aplicativo e avisos</h1>
      <p className="mt-1 text-muted">Receba um aviso no celular quando chegar algo novo. O aviso nunca mostra o conteúdo: ele só diz que há novidade, e você abre o aplicativo para ler.</p>
      <WebOnly><PushPanel enabled={webPushEnabled()} publicKey={vapidPublicKey()} serverSubscriptions={subs} /></WebOnly>
      <NativeSettings serverReady={nativeEnabled()} iosReady={nativeConfigured('ios')} androidReady={nativeConfigured('android')} />

      <section className="mt-8" aria-labelledby="quais">
        <h2 id="quais" className="text-lg font-semibold">Quais avisos receber no celular</h2>
        <p className="text-sm text-muted">Vale para todos os seus aparelhos. Tudo continua disponível na aba Avisos, dentro do aplicativo.</p>
        <ActionForm action={savePreferencesAction} submit="Salvar preferências" resetOnOk={false} className="card mt-2">
          {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map((k) => (
            <Check key={k} label={LABELS[k]} name={k} defaultChecked={prefs[k]} />
          ))}
        </ActionForm>
      </section>
    </>
  );
}
