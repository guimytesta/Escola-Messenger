'use client';

// Barra fixa de salvar, acima do menu: não cobre a lista (a página reserva espaço no fim com <SaveBarSpace />).
export function SaveBar({ count, pending, label, onSave, message, error }: {
  count: number; pending: boolean; label: string; onSave: () => void; message?: string | null; error?: string | null;
}) {
  return (
    <div className="savebar" role="region" aria-label="Salvar alterações">
      <div className="min-w-0 text-sm">
        {error ? <p role="alert" className="font-semibold">{error}</p>
          : message ? <p role="status" className="font-medium">{message}</p>
            : <p className="text-muted">{count === 0 ? 'Nenhuma alteração.' : `${count} alteraç${count === 1 ? 'ão' : 'ões'} para salvar`}</p>}
      </div>
      <button type="button" className="btn shrink-0" disabled={pending || count === 0} onClick={onSave}>{pending ? 'Salvando…' : label}</button>
    </div>
  );
}

export function SaveBarSpace() { return <div className="h-28" aria-hidden="true" />; }
