import Link from 'next/link';

export default function Forbidden() {
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="text-xl font-semibold">Sem acesso</h1>
      <p className="mt-2 text-muted">Seu perfil não tem permissão para abrir esta página.</p>
      <Link href="/" className="btn mt-4">Voltar ao início</Link>
    </main>
  );
}
