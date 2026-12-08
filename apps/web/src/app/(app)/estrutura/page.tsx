import type { Metadata } from 'next';
import { allowed, requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as R from '@/lib/services/registry.ts';
import { NewDialog } from '@/components/new-dialog.tsx';
import { ActionForm, Check, Field, Select } from '@/components/action-form.tsx';
import { createClassAction, createLevelAction, createShiftAction, toggleClassAction, updateEnvironmentAction } from './actions.ts';

export const metadata: Metadata = { title: 'Turmas' };

export default async function StructurePage() {
  const user = await requireUser();
  const [s, envs] = await guard(() => Promise.all([R.listStructure(user.actor), R.listEnvironments(user.actor)]));
  const canEdit = allowed(user, 'write', 'registry');
  const canEnv = allowed(user, 'admin', 'settings');
  const levelName = new Map(s.levels.map((l) => [l.id, l.name]));
  const shiftName = new Map(s.shifts.map((l) => [l.id, l.name]));
  const year = new Date().getFullYear();

  return (
    <>
      <h1 className="text-xl font-semibold">Turmas e estrutura</h1>
      {canEdit && <div className="mt-3"><NewDialog label="+ Nova turma" title="Nova turma">
            <ActionForm action={createClassAction} submit="Criar turma" className="mt-3">
              <Field label="Nome" name="name" required maxLength={120} placeholder="1º ano A" />
              <Field label="Ano letivo" name="schoolYear" type="number" required defaultValue={String(year)} />
              <Select label="Nível de ensino" name="levelId" options={s.levels.map((l) => ({ value: l.id, label: l.name }))} emptyLabel="Não informado" />
              <Select label="Turno" name="shiftId" options={s.shifts.map((l) => ({ value: l.id, label: l.name }))} emptyLabel="Não informado" />
            </ActionForm>
      </NewDialog></div>}

      <section className="mt-4" aria-labelledby="turmas">
        <h2 id="turmas" className="text-lg font-semibold">Turmas</h2>
        {s.classes.length === 0 ? <p className="card mt-2">Nenhuma turma cadastrada.</p> : (
          <ul className="mt-2 divide-y divide-line rounded-token border border-line">
            {s.classes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span>
                  <span className="font-medium">{c.name}</span>
                  <span className="text-muted"> · {c.schoolYear}{c.educationLevelId ? ` · ${levelName.get(c.educationLevelId)}` : ''}{c.shiftId ? ` · ${shiftName.get(c.shiftId)}` : ''}</span>
                  <span className="block text-sm text-muted">{c.students} aluno{c.students === 1 ? '' : 's'}{c.active ? '' : ' · inativa'}</span>
                </span>
                {canEdit && (
                  <ActionForm action={toggleClassAction} submit={c.active ? 'Inativar' : 'Reativar'} ghost resetOnOk={false}
                    confirm={c.active ? `Inativar a turma ${c.name}?` : undefined}>
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="active" value={String(!c.active)} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {canEdit && (
        <>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <section className="card" aria-labelledby="niveis">
              <h2 id="niveis" className="text-lg font-semibold">Níveis de ensino</h2>
              <p className="mt-1 text-sm text-muted">{s.levels.map((l) => l.name).join(', ') || 'Nenhum cadastrado.'}</p>
              <ActionForm action={createLevelAction} submit="Adicionar nível" className="mt-3">
                <Field label="Nome" name="name" required maxLength={120} placeholder="Ensino Fundamental I" />
              </ActionForm>
            </section>
            <section className="card" aria-labelledby="turnos">
              <h2 id="turnos" className="text-lg font-semibold">Turnos</h2>
              <p className="mt-1 text-sm text-muted">{s.shifts.map((l) => l.name).join(', ') || 'Nenhum cadastrado.'}</p>
              <ActionForm action={createShiftAction} submit="Adicionar turno" className="mt-3">
                <Field label="Nome" name="name" required maxLength={120} placeholder="Manhã" />
              </ActionForm>
            </section>
          </div>
        </>
      )}

      <section className="mt-8" aria-labelledby="ambientes">
        <h2 id="ambientes" className="text-lg font-semibold">Ambientes</h2>
        <p className="text-sm text-muted">Nome exibido e ativação de cada ambiente da escola.</p>
        <ul className="mt-2 grid gap-3">
          {envs.map((e) => (
            <li key={e.id} className="card">
              {canEnv ? (
                <ActionForm action={updateEnvironmentAction} submit="Salvar" resetOnOk={false}>
                  <input type="hidden" name="key" value={e.key} />
                  <Field label="Nome exibido" name="displayName" required defaultValue={e.displayName} maxLength={120} />
                  <Check label="Ambiente ativo" name="enabled" defaultChecked={e.enabled} />
                </ActionForm>
              ) : (
                <p><span className="font-medium">{e.displayName}</span> <span className="text-muted">· {e.enabled ? 'ativo' : 'desativado'}</span></p>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
