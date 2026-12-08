import type { ReactNode } from 'react';

// Filtros recolhidos: um "Filtros" pequeno, à direita da busca. Abre sozinho enquanto há filtro ativo.
export function Filters({ active = 0, children }: { active?: number; children: ReactNode }) {
  return (
    <details className="filters mt-1" open={active > 0}>
      <summary><span className="f-closed">Filtros{active > 0 ? ` (${active})` : ''} ▾</span><span className="f-open">Recolher filtros ▴</span></summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
