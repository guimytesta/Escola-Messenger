import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as R from '@/lib/services/registry.ts';
import { ActionForm, Check, Field } from '@/components/action-form.tsx';
import { NewDialog } from '@/components/new-dialog.tsx';
import { StudentPicker } from '@/components/student-picker.tsx';
import { createGuardianAction, guardianAccessAction } from './actions.ts';
import { Filters } from '@/components/filters.tsx';
import { pastelFor } from '@/lib/nav-groups.ts';

export const metadata: Metadata = { title: 'Responsáveis' };

export default async function GuardiansPage({ searchParams }: { searchParams: Promise<{ q?: string; turma?: string; acesso?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const all = await guard(() => R.listGuardians(user.actor, { q: sp.q }));
  const turma = sp.turma ?? '';
  const acesso = sp.acesso === 'sem' || sp.acesso === 'com' ? sp.acesso : '';
  const inTurma = (g: (typeof all)[number], t: string) => g.students.some((x) => (t === 'sem' ? !x.classId : x.classId === t));
  const byAccess = all.filter((g) => !acesso || (acesso === 'sem' ? !g.hasAccess : g.hasAccess));
  const list = byAccess.filter((g) => !turma || inTurma(g, turma));
  const classes = new Map<string, string>();
  for (const g of all) for (const x of g.students) if (x.classId) classes.set(x.classId, x.className ?? 'Turma');
  const classList = [...classes].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR', { numeric: true }));
  const hasNoClass = all.some((g) => inTurma(g, 'sem'));
  const qs = (over: { turma?: string; acesso?: string }) => {
    const t = over.turma ?? turma, a = over.acesso ?? acesso;
    return new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(t ? { turma: t } : {}), ...(a ? { acesso: a } : {}) }).toString();
  };
  const turmaChips = [
    { key: '', label: 'Todas', count: byAccess.length, pastel: 'pastel-lilac' },
    ...classList.map(([id, name]) => ({ key: id, label: name, count: byAccess.filter((g) => inTurma(g, id)).length, pastel: `pastel-${pastelFor(id)}` })),
    ...(hasNoClass ? [{ key: 'sem', label: 'Sem turma', count: byAccess.filter((g) => inTurma(g, 'sem')).length, pastel: 'pastel-sun' }] : []),
  ];
  const accessChips = [
    { key: '', label: 'Todos' },
    { key: 'sem', label: `Sem acesso (${all.filter((g) => !g.hasAccess).length})` },
    { key: 'com', label: 'Com acesso' },
  ];
  // Um responsável aparece em cada turma em que tem filho, só com os filhos daquela turma.
  const groupKeys = turma ? [turma] : [...classList.map(([id]) => id), ...(hasNoClass ? ['sem'] : [])];
  const groups = groupKeys.map((key) => ({
    key, label: key === 'sem' ? 'Sem turma' : (classes.get(key) ?? 'Turma'), pastel: key === 'sem' ? 'pastel-sun' : `pastel-${pastelFor(key)}`,
    items: list.filter((g) => inTurma(g, key)).map((g) => ({ ...g, students: g.students.filter((x) => (key === 'sem' ? !x.classId : x.classId === key)) })),
  })).filter((g) => g.items.length > 0);
  return (
    <>
      <h1>Responsáveis</h1>
      <p className="mt-1 text-muted">Contatos, vínculos com os alunos e acesso ao aplicativo.</p>
      <div className="mt-3">
        <NewDialog label="+ Novo responsável" title="Novo responsável">
          <ActionForm action={createGuardianAction} submit="Cadastrar responsável" className="mt-3">
            <StudentPicker label="Aluno" name="id" />
            <Field label="Nome completo" name="fullName" required maxLength={120} />
            <Field label="Parentesco" name="relationship" required maxLength={40} placeholder="Mãe, pai, avó…" />
            <Field label="E-mail" name="email" type="email" hint="Necessário para liberar o acesso. Se já houver responsável com este e-mail, ele é reaproveitado." />
            <Field label="Telefone" name="phone" type="tel" maxLength={30} />
            <Check label="Pode ver saúde, sono e higiene" name="viewHealth" />
            <Check label="Contato de emergência" name="emergencyContact" />
          </ActionForm>
        </NewDialog>
      </div>
      <form className="mt-4 flex gap-2" role="search">
        <input className="field" name="q" defaultValue={sp.q ?? ''} placeholder="Buscar por nome ou e-mail" aria-label="Buscar responsável" />
        {turma && <input type="hidden" name="turma" value={turma} />}
        {acesso && <input type="hidden" name="acesso" value={acesso} />}
        <button className="btn-ghost">Buscar</button>
      </form>
      <Filters active={(turma ? 1 : 0) + (acesso ? 1 : 0)}>
      <nav className="flex flex-wrap gap-2" aria-label="Turma">
        {turmaChips.map((c) => (
          <Link key={c.key} href={`/responsaveis?${qs({ turma: c.key })}`} aria-current={turma === c.key ? 'page' : undefined} className={`pill ${c.pastel}`}>{c.label} · {c.count}</Link>
        ))}
      </nav>
      <nav className="mt-2 flex flex-wrap gap-2" aria-label="Acesso">
        {accessChips.map((c) => (
          <Link key={c.key} href={`/responsaveis?${qs({ acesso: c.key })}`} aria-current={acesso === c.key ? 'page' : undefined} className="pill pastel-sun">{c.label}</Link>
        ))}
      </nav>
      </Filters>
      {groups.length === 0 ? <p className="card mt-4">Nenhum responsável encontrado.</p> : groups.map((grp) => (
        <section key={grp.key} className="mt-5" aria-label={grp.label}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><span aria-hidden className={`size-3.5 rounded-full bg-[var(--c)] ${grp.pastel}`} />{grp.label}</h2>
            <span className="rounded-full bg-text/10 px-2.5 py-0.5 text-xs font-semibold">{grp.items.length} {grp.items.length === 1 ? 'responsável' : 'responsáveis'}</span>
          </div>
          <ul className="mt-2 flex flex-col gap-3">
            {grp.items.map((g) => (
              <li key={g.id} className={`card card-stripe ${grp.pastel}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-display text-base font-extrabold">{g.fullName}</p>
                  <span className="rounded-full border border-line px-2 text-xs font-semibold">
                    {g.accessStatus === 'suspended' ? 'Acesso suspenso' : g.hasAccess ? (g.accessStatus === 'invited' ? 'Convite enviado' : 'Tem acesso') : 'Sem acesso ainda'}
                  </span>
                </div>
                <p className="text-sm text-muted">{[g.email, g.phone].filter(Boolean).join(' · ') || 'Sem e-mail nem telefone'}</p>
                <ul className="mt-1 text-sm">
                  {g.students.map((x) => <li key={x.id}>{x.relationship} de <Link className="underline" href={`/alunos/${x.id}`}>{x.name}</Link></li>)}
                </ul>
                {g.accessStatus !== 'suspended' && (
                  <ActionForm action={guardianAccessAction} submit={g.hasAccess ? 'Gerar novo link de acesso' : 'Liberar acesso'} ghost resetOnOk={false} className="mt-2">
                    <input type="hidden" name="guardianId" value={g.id} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
