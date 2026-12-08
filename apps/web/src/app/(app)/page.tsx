import Link from 'next/link';
import { requireUser } from '@/lib/session.ts';
import { formatDateTime, formatDay, formatTime } from '@/lib/dates.ts';
import * as M from '@/lib/services/communication.ts';
import { myClasses } from '@/lib/nav.ts';
import { myChildRefs } from '@/lib/nav-server.ts';
import { pastelFor } from '@/lib/nav-groups.ts';
import * as U from '@/lib/services/unread.ts';
import { EventLocation } from '@/components/event-location.tsx';
import { Folder } from '@/components/tiles.tsx';

export default async function HomePage() {
  const user = await requireUser();
  const byClass = await U.unreadPostsByClass(user.actor);
  const [posts, events, kids, classes] = await Promise.all([
    M.listPosts(user.actor, { limit: 5 }).catch(() => []),
    M.listEvents(user.actor, { from: new Date(), limit: 5 }).catch(() => []),
    myChildRefs(user),
    myClasses(user.actor),
  ]);
  const childInfo = new Map((await M.listMyChildren(user.actor)).map((c) => [c.id, c.className]));
  const guardianOnly = kids.length > 0 && classes.length === 0;
  const title = guardianOnly ? `Olá, ${user.name}` : 'Turmas';

  return (
    <>
      <h1 className="text-4xl font-extrabold tracking-tight">{title}</h1>
      <p className="mt-1 text-muted">
        {guardianOnly
          ? `Responsável por ${kids.map((k) => k.name).join(', ')}`
          : user.roles.length ? `Olá, ${user.name} · ${user.roles.map((r) => r.name).join(', ')}` : 'Sua conta ainda não tem perfil. Procure a administração da escola.'}
      </p>

      {classes.length > 0 && (
        <section className="mt-5" aria-label="Turmas">
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5">
            {classes.map((c) => (
              <li key={c.id}><Folder href={`/turma/${c.id}`} title={c.name} sub={`${c.students} aluno${c.students === 1 ? '' : 's'}`} color={c.color} badge={byClass[c.id]} /></li>
            ))}
          </ul>
        </section>
      )}

      {kids.length > 0 && (
        <section className="mt-5" aria-label="Meus filhos">
          {classes.length > 0 && <h2 className="mb-2 text-lg font-semibold">Meus filhos</h2>}
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5">
            {kids.map((c) => (
              <li key={c.id}><Folder href={`/filho/${c.id}`} title={c.name} sub={childInfo.get(c.id) ?? 'Sem turma'} color={pastelFor(c.id)} badge={c.classId ? byClass[c.classId] : undefined} /></li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8" aria-labelledby="ult-recados">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="ult-recados" className="text-lg font-semibold">Últimos recados</h2>
          <Link href="/mural" className="underline">Ver o mural</Link>
        </div>
        {posts.length === 0 ? <p className="card mt-2">Nenhum recado por enquanto.</p> : (
          <ul className="mt-2 grid gap-2">
            {posts.map((p) => (
              <li key={p.id} className="card card-stripe pastel-lilac">
                <p className="text-sm text-muted">{p.pinned ? 'Fixado · ' : ''}{p.authorName} · {formatDateTime(p.createdAt)}</p>
                <p className="font-display text-base font-extrabold">{p.title}</p>
                <p className="line-clamp-2 whitespace-pre-wrap break-words text-sm">{p.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6" aria-labelledby="prox-eventos">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="prox-eventos" className="text-lg font-semibold">Próximos eventos</h2>
          <Link href="/calendario" className="underline">Ver o calendário</Link>
        </div>
        {events.length === 0 ? <p className="card mt-2">Nenhum evento marcado.</p> : (
          <ul className="mt-2 grid gap-2">
            {events.map((e) => (
              <li key={e.id} className="card card-stripe pastel-sky">
                <p className="font-display text-base font-extrabold">{e.title}</p>
                <p className="text-sm text-muted first-letter:uppercase">{formatDay(e.startsAt)}{e.allDay ? '' : ` · ${formatTime(e.startsAt)}`}{e.location && <> · <EventLocation location={e.location} /></>}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

    </>
  );
}
