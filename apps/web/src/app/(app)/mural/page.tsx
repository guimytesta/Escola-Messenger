import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { formatDateTime } from '@/lib/dates.ts';
import * as M from '@/lib/services/communication.ts';
import * as U from '@/lib/services/unread.ts';
import { allowed } from '@/lib/services/context.ts';
import { ActionForm, Check, Field } from '@/components/action-form.tsx';
import { AudiencePicker } from '@/components/audience-picker.tsx';
import { NewDialog } from '@/components/new-dialog.tsx';
import { AttachmentGallery, AttachmentPicker } from '@/components/attachment-picker.tsx';
import { archivePostAction, createPostAction, pinPostAction, updatePostAction } from './actions.ts';

export const metadata: Metadata = { title: 'Mural' };

export default async function MuralPage({ searchParams }: { searchParams: Promise<{ antes?: string; arquivados?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const before = sp.antes && !Number.isNaN(Date.parse(sp.antes)) ? new Date(sp.antes) : undefined;
  const archived = sp.arquivados === '1';
  const PAGE = 20;
  const posts = await guard(() => M.listPosts(user.actor, { limit: PAGE, before, includeArchived: archived }));
  const unread = await U.unreadPostIds(user.actor);
  const shown = posts.filter((p) => unread.has(p.id)).map((p) => p.id);
  if (shown.length) await U.markPostsRead(user.actor, shown); // quem abre o mural leu o que apareceu
  const canPost = M.canPublish(user.actor, 'mural');
  const options = canPost ? await M.audienceOptions(user.actor, 'mural') : null;
  const canAll = allowed(user.actor, 'write', 'mural');
  const canEvent = allowed(user.actor, 'write', 'calendar');
  const last = posts[posts.length - 1];

  return (
    <>
      <h1 className="text-xl font-semibold">Mural</h1>

      {canPost && options && (
        <div className="mt-3"><NewDialog label="+ Novo recado" title="Novo recado">
          <ActionForm action={createPostAction} submit="Publicar" pendingLabel="Publicando…" className="mt-3">
            <Field label="Título" name="title" required maxLength={150} />
            <label className="flex flex-col gap-1">
              <span className="font-medium">Recado *</span>
              <textarea className="field min-h-32 py-2" name="body" required maxLength={5000} />
            </label>
            <AttachmentPicker max={4} />
            <AudiencePicker options={options} idPrefix="post" />
            {canAll && <Check label="Fixar no topo do mural" name="pinned" />}
            {canEvent && (
              <fieldset className="rounded-token border border-line p-3">
                <legend className="px-1 font-medium">Calendário</legend>
                <Check label="Adicionar também ao calendário" name="withEvent" />
                <Field label="Início" name="startsAt" type="datetime-local" hint="Preencha se marcou o calendário." />
                <Field label="Término" name="endsAt" type="datetime-local" hint="Opcional." />
                <Field label="Local" name="location" maxLength={150} hint="Opcional." />
              </fieldset>
            )}
          </ActionForm>
        </NewDialog></div>
      )}

      {posts.length === 0 ? (
        <p className="card mt-4">{before ? 'Não há mais recados.' : 'Nenhum recado por enquanto.'}</p>
      ) : (
        <ul className="mt-4 grid gap-3">
          {posts.map((p) => (
            <li key={p.id} id={`post-${p.id}`} className={`card ${unread.has(p.id) ? "card-new" : ""}`}>
              <p className="text-sm text-muted">
                {unread.has(p.id) && <span className="new-pill">Novo</span>}{' '}
                {p.pinned && <span className="font-semibold">Fixado · </span>}{p.archived && <span className="font-semibold">Arquivado · </span>}
                {p.authorName} · {formatDateTime(p.createdAt)}
              </p>
              <h2 className="mt-1 text-lg font-semibold">{p.title}</h2>
              <p className="mt-2 whitespace-pre-wrap break-words">{p.body}</p>
              <AttachmentGallery items={p.attachments} label={`Imagem do recado “${p.title}”`} />
              <p className="mt-2 text-sm text-muted">Para: {p.audiences.join(', ')}</p>
              {p.canManage && (
                <details className="mt-2">
                  <summary className="flex min-h-11 cursor-pointer items-center font-medium">Gerenciar</summary>
                  <ActionForm action={updatePostAction} submit="Salvar texto" resetOnOk={false} className="mt-2">
                    <input type="hidden" name="id" value={p.id} />
                    <Field label="Título" name="title" required defaultValue={p.title} maxLength={150} />
                    <label className="flex flex-col gap-1">
                      <span className="font-medium">Recado</span>
                      <textarea className="field min-h-24 py-2" name="body" required defaultValue={p.body} maxLength={5000} />
                    </label>
                  </ActionForm>
                  {canAll && (
                    <ActionForm action={pinPostAction} submit={p.pinned ? 'Desafixar' : 'Fixar no topo'} ghost resetOnOk={false} className="mt-2">
                      <input type="hidden" name="id" value={p.id} />
                      <input type="hidden" name="pinned" value={String(!p.pinned)} />
                    </ActionForm>
                  )}
                  <ActionForm action={archivePostAction} submit={p.archived ? 'Restaurar' : 'Arquivar'} ghost resetOnOk={false} className="mt-2"
                    confirm={p.archived ? undefined : 'Arquivar este recado? Ele deixa de aparecer para os destinatários.'}>
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="status" value={p.archived ? 'published' : 'archived'} />
                  </ActionForm>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}

      <nav className="mt-4 flex flex-wrap gap-3" aria-label="Paginação do mural">
        {last && posts.length === PAGE && (
          <Link className="btn-ghost" href={`/mural?antes=${encodeURIComponent(last.createdAt.toISOString())}${archived ? '&arquivados=1' : ''}`}>Recados anteriores</Link>
        )}
        {canPost && (
          <Link className="btn-ghost" href={archived ? '/mural' : '/mural?arquivados=1'}>{archived ? 'Ocultar arquivados' : 'Mostrar arquivados'}</Link>
        )}
      </nav>
    </>
  );
}
