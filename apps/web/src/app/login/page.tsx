import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/session.ts';
import { getSchool } from '@/lib/settings.ts';
import { getBrand } from '@/lib/services/branding.ts';
import { LoginForm } from './login-form.tsx';

export const metadata: Metadata = { title: 'Entrar' };

export default async function LoginPage() {
  if (await currentUser()) redirect('/');
  const [school, brand] = await Promise.all([getSchool(), getBrand()]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center p-6">
      {brand.logo && /* eslint-disable-next-line @next/next/no-img-element */ <img src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/brand/logo?v=${brand.logo.v}`} alt="" className="mb-3 max-h-20 w-auto self-start" />}
      <h1 className="text-2xl font-semibold">{school.name}</h1>
      <p className="mt-1 text-muted">Entre com o e-mail cadastrado pela escola.</p>
      <LoginForm />
    </main>
  );
}
