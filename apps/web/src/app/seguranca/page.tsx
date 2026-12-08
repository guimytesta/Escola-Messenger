import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/session.ts';
import { getSchool } from '@/lib/settings.ts';
import { SecurityPanel } from './security-panel.tsx';
import { LogoutButton } from '../(app)/logout-button.tsx';

export const metadata: Metadata = { title: 'Segurança da conta' };

// Fora do grupo (app): quem precisa ativar o 2FA chega aqui sem passar pelo bloqueio do layout.
export default async function SecurityPage() {
  const user = await requireUser({ allowPending: true });
  const school = await getSchool();
  return (
    <>
      <header className="flex items-center justify-between gap-3 bg-primary px-4 py-2 text-on-primary">
        <span className="font-semibold">{school.name}</span>
        <LogoutButton />
      </header>
      <main className="mx-auto max-w-lg p-4">
        {!user.twoFactor.pending && <p><Link href="/" className="underline">← Início</Link></p>}
        <h1 className="mt-2 text-xl font-semibold">Segurança da conta</h1>
        {user.twoFactor.pending && (
          <p role="alert" className="alert mt-3">
            Seu perfil exige verificação em duas etapas. Ative agora para continuar usando o sistema.
          </p>
        )}
        {!user.twoFactor.pending && <p className="mt-4"><LogoutButton plain /></p>}
        <SecurityPanel enabled={user.twoFactor.enabled} required={user.twoFactor.required} accountName={user.email} issuer={school.name} />
      </main>
    </>
  );
}
