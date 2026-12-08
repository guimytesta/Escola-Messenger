import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="text-xl font-semibold">Página não encontrada</h1>
      <Link href="/" className="btn mt-4">Voltar ao início</Link>
    </main>
  );
}
