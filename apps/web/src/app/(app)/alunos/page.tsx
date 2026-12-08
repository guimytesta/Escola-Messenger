import type { Metadata } from 'next';
import Link from 'next/link';
import { allowed, requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as R from '@/lib/services/registry.ts';
import { ActionForm, Field, Select } from '@/components/action-form.tsx';
import { NewDialog } from '@/components/new-dialog.tsx';
import { createStudentAction } from './actions.ts';
import { Filters } from '@/components/filters.tsx';
import { pastelFor } from '@/lib/nav-groups.ts';

export const metadata: Metadata = { title: 'Alunos' };

export default async function StudentsPage({ searchParams }: { searchParams: Promise<{ q?: string; turma?: string; inativos?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const [students, structure] = await guard(() => Promise.all([
    R.listStudents(user.actor, { q: sp.q, includeInactive: sp.inativos === '1' }),
    R.listStructure(user.actor),
  ]));
  const classOptions = structure.classes.filter((c) => c.active).map((c) => ({ value: c.id, label: `${c.name} (${c.schoolYear})` }));
  const canCreate = allowed(user, 'write', 'registry');
  const initials = (n: string) => n.split(' ').filter((w) => w.length > 2).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const turmaFilter = sp.turma ?? '';
  const shown = students.filter((s) => !turmaFilter || (turmaFilter === 'sem' ? !s.classId : s.classId === turmaFilter));
  const countOf = (id: string) => students.filter((s) => (id === 'sem' ? !s.classId : s.classId === id)).length;
  const chips = [
    { key: '', label: 'Todas', count: students.length, pastel: 'pastel-lilac' },
    ...structure.classes.filter((c) => c.active && countOf(c.id) > 0).map((c) => ({ key: c.id, label: c.name, count: countOf(c.id), pastel: `pastel-${pastelFor(c.id)}` })),
    ...(countOf('sem') > 0 ? [{ key: 'sem', label: 'Sem turma', count: countOf('sem'), pastel: 'pastel-sun' }] : []),
  ];
  const qs = (turma: string) => new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.inativos === '1' ? { inativos: '1' } : {}), ...(turma ? { turma } : {}) }).toString();
  const nameOf = new Map(structure.classes.map((c) => [c.id, c.name]));
  const groups = [...new Set(shown.map((s) => s.classId ?? 'sem'))]
    .map((key) => ({ key, label: key === 'sem' ? 'Sem turma' : (nameOf.get(key) ?? 'Turma'), pastel: key === 'sem' ? 'pastel-sun' : `pastel-${pastelFor(key)}`, items: shown.filter((s) => (s.classId ?? 'sem') === key) }))
    .sort((x, y) => (x.key === 'sem' ? 1 : y.key === 'sem' ? -1 : x.label.localeCompare(y.label, 'pt-BR', { numeric: true })));
  return (
    <>
      <h1>Alunos</h1>
      {canCreate && <div className="mt-3"><NewDialog label="+ Novo aluno" title="Novo aluno">
          <ActionForm action={createStudentAction} submit="Cadastrar aluno" className="mt-3">
            <Field label="Nome completo" name="fullName" required maxLength={120} />
            <Field label="Data de nascimento" name="birthDate" required mask="date" placeholder="DD/MM/AAAA" hint="Ex.: 05/03/2018" />
            <Field label="Matrícula" name="registration" maxLength={40} hint="Opcional." />
            <Select label="Turma" name="classId" options={classOptions} emptyLabel="Sem turma por enquanto" />
          </ActionForm>
      </NewDialog></div>}
      <form method="get" className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1">
          <span className="font-medium">Buscar pelo nome</span>
          <input className="field" type="search" name="q" defaultValue={sp.q ?? ''} />
        </label>
        {sp.turma && <input type="hidden" name="turma" value={sp.turma} />}
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" name="inativos" value="1" defaultChecked={sp.inativos === '1'} className="size-5" />
          <span>Incluir inativos</span>
        </label>
        <button className="btn" type="submit">Buscar</button>
      </form>

      <Filters active={turmaFilter ? 1 : 0}>
      <nav className="flex flex-wrap gap-2" aria-label="Turma">
        {chips.map((c) => (
          <Link key={c.key} href={`/alunos?${qs(c.key)}`} aria-current={(sp.turma ?? '') === c.key ? 'page' : undefined}
            className={`pill ${c.pastel}`}>{c.label} · {c.count}</Link>
        ))}
      </nav>
      </Filters>

      {shown.length === 0 ? (
        <p className="card mt-4">Nenhum aluno encontrado.{canCreate && ' Cadastre com o botão Novo aluno ou importe um arquivo.'}</p>
      ) : (
        <div className="mt-2">
          {groups.map((g) => (
            <section key={g.key} className="mt-5" aria-label={g.label}>
              <div className="flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-lg font-semibold"><span aria-hidden className={`size-3.5 rounded-full bg-[var(--c)] ${g.pastel}`} />{g.label}</h2>
                <span className="rounded-full bg-text/10 px-2.5 py-0.5 text-xs font-semibold">{g.items.length} {g.items.length === 1 ? 'aluno' : 'alunos'}</span>
              </div>
              <ul className="mt-2 flex flex-col gap-2">
                {g.items.map((s) => (
                  <li key={s.id} className={`card card-stripe ${g.pastel} p-0`}>
                    <Link href={`/alunos/${s.id}`} className="flex min-h-12 items-center gap-3 px-3 py-2">
                      <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-full bg-[var(--c)] text-xs font-extrabold text-ink ${g.pastel}`}>{initials(s.fullName)}</span>
                      <span className="min-w-0 flex-1 truncate font-semibold">{s.fullName}</span>
                      {s.status === 'inactive' && <span className="text-sm text-muted">Inativo</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {students.length === 500 && <p className="mt-2 text-sm text-muted">Mostrando os 500 primeiros. Refine a busca.</p>}

    </>
  );
}
