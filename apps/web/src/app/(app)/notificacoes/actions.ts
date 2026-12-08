'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/session.ts';
import * as M from '@/lib/services/communication.ts';

const DESTINOS: Record<string, string> = { post: '/mural', event: '/calendario', message: '/conversas' };

// Abre o item: marca como lido e leva à página correspondente.
export async function openNotification(data: FormData) {
  const user = await requireUser();
  const id = String(data.get('id') ?? '');
  const kind = String(data.get('kind') ?? '');
  const href = String(data.get('href') ?? '');
  try { await M.markRead(user.actor, id); } catch { /* id inválido: apenas navega */ }
  revalidatePath('/', 'layout');
  // O destino vem do servidor (href da lista); só caminhos internos são aceitos.
  redirect(/^\/[a-z0-9\/-]*$/i.test(href) && !href.startsWith('//') ? href : (DESTINOS[kind] ?? '/'));
}

export async function markAllReadAction() {
  const user = await requireUser();
  await M.markAllRead(user.actor);
  revalidatePath('/', 'layout');
  redirect('/notificacoes');
}
