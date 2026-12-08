'use client';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="text-xl font-semibold">Algo deu errado</h1>
      <p className="mt-2 text-muted">Não foi possível carregar esta página. Tente de novo em instantes.</p>
      <button type="button" className="btn mt-4" onClick={reset}>Tentar de novo</button>
    </main>
  );
}
