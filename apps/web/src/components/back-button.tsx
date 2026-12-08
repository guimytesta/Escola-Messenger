'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { parentPath } from '@/lib/nav-groups.ts';

// "‹ Voltar" leva ao menu de cima, não à página anterior do histórico (os menus principais não mostram).
export function BackButton() {
  const parent = parentPath(usePathname() ?? '/');
  if (!parent) return null;
  return <Link href={parent} className="mb-2 inline-flex min-h-9 items-center rounded-full border border-line bg-surface px-3 text-sm font-semibold">‹ Voltar</Link>;
}
