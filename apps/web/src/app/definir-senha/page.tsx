import type { Metadata } from 'next';
import { getSchool } from '@/lib/settings.ts';
import { PasswordForm } from './password-form.tsx';

export const metadata: Metadata = { title: 'Definir senha' };

export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const school = await getSchool();
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-6">
      <h1 className="text-2xl font-semibold">{school.name}</h1>
      {token ? (
        <>
          <p className="mt-1 text-muted">Defina a senha para acessar o sistema.</p>
          <PasswordForm token={token} />
        </>
      ) : (
        <p role="alert" className="alert mt-4">Link inválido. Peça um novo link à escola.</p>
      )}
    </main>
  );
}
