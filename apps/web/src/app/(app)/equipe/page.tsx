import type { Metadata } from 'next';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { db, schema } from '@/lib/db.ts';
import * as A from '@/lib/services/access.ts';
import * as R from '@/lib/services/registry.ts';
import { allowed } from '@/lib/services/context.ts';
import { ActionForm, Check, Field } from '@/components/action-form.tsx';
import { NewDialog } from '@/components/new-dialog.tsx';
import { classesAction, inviteAction, linkAction, resetTwoFactorAction, rolesAction, statusAction } from './actions.ts';

export const metadata: Metadata = { title: 'Equipe' };

const STATUS = { invited: 'Convite pendente', active: 'Ativo', suspended: 'Suspenso' } as const;

export default async function StaffPage() {
  const user = await requireUser();
  const canClasses = allowed(user.actor, 'write', 'registry');
  const [staff, roles, structure] = await guard(() => Promise.all([
    A.listStaff(user.actor), A.listRoles(user.actor),
    canClasses ? R.listStructure(user.actor) : Promise.resolve({ classes: [] as Awaited<ReturnType<typeof R.listStructure>>['classes'] }),
  ]));
  const activeClasses = structure.classes.filter((c) => c.active);
  const links = canClasses
    ? await db().select({ userId: schema.classStaff.userId, classId: schema.classStaff.classId }).from(schema.classStaff)
    : [];
  const classesOf = (id: string) => new Set(links.filter((l) => l.userId === id).map((l) => l.classId));
  const assignable = new Set(roles.map((r) => r.key));

  return (
    <>
      <h1 className="text-xl font-semibold">Equipe</h1>
      <p className="mt-1 text-muted">Quem entra no sistema recebe um link para definir a própria senha. Entregue o link por um canal seguro.</p>
      <div className="mt-3"><NewDialog label="+ Convidar pessoa" title="Convidar pessoa da equipe">
        <ActionForm action={inviteAction} submit="Criar convite" pendingLabel="Criando…" className="mt-3">
          <Field label="Nome completo" name="name" required maxLength={120} />
          <Field label="E-mail" name="email" type="email" required autoComplete="off" />
          <Field label="Cargo" name="jobTitle" maxLength={80} hint="Opcional." />
          <Field label="Telefone" name="phone" type="tel" maxLength={30} hint="Opcional." />
          <fieldset><legend className="font-medium">Perfis *</legend>
            {roles.filter((r) => r.key !== 'guardian').map((r) => <Check key={r.key} label={r.name} name="roles" value={r.key} />)}
          </fieldset>
          {canClasses && activeClasses.length > 0 && (
            <fieldset><legend className="font-medium">Turmas</legend>
              {activeClasses.map((c) => <Check key={c.id} label={`${c.name} (${c.schoolYear})`} name="classes" value={c.id} />)}
            </fieldset>
          )}
        </ActionForm>
      </NewDialog></div>

      <ul className="mt-4 grid gap-3">
        {staff.map((m) => {
          const manageable = m.roles.every((r) => assignable.has(r.key));
          const mine = classesOf(m.id);
          return (
            <li key={m.id} className="card">
              <p className="font-semibold">{m.name} <span className="font-normal text-muted">· {m.roles.map((r) => r.name).join(', ') || 'sem perfil'}</span></p>
              <p className="text-sm text-muted">{m.email} · {STATUS[m.status]}{m.twoFactorEnabled ? ' · 2FA ativo' : ''}{m.jobTitle ? ` · ${m.jobTitle}` : ''}</p>
              {manageable && m.id !== user.id && (
                <details className="mt-2">
                  <summary className="flex min-h-11 cursor-pointer items-center font-medium">Gerenciar</summary>
                  {m.status !== 'suspended' && (
                    <ActionForm action={linkAction} submit={m.status === 'invited' ? 'Gerar novo link de convite' : 'Gerar link para redefinir a senha'} ghost resetOnOk={false} className="mt-2">
                      <input type="hidden" name="id" value={m.id} />
                    </ActionForm>
                  )}
                  {m.status !== 'invited' && (
                    <ActionForm action={statusAction} resetOnOk={false} ghost className="mt-2"
                      submit={m.status === 'suspended' ? 'Reativar acesso' : 'Suspender acesso'}
                      confirm={m.status === 'suspended' ? undefined : `Suspender o acesso de ${m.name}? As sessões abertas serão encerradas.`}>
                      <input type="hidden" name="id" value={m.id} />
                      <input type="hidden" name="status" value={m.status === 'suspended' ? 'active' : 'suspended'} />
                    </ActionForm>
                  )}
                  {m.twoFactorEnabled && (
                    <ActionForm action={resetTwoFactorAction} submit="Remover 2FA (perda do celular)" ghost resetOnOk={false} className="mt-2"
                      confirm={`Remover a verificação em duas etapas de ${m.name}? As sessões abertas serão encerradas.`}>
                      <input type="hidden" name="id" value={m.id} />
                    </ActionForm>
                  )}
                  <ActionForm action={rolesAction} submit="Salvar perfis" resetOnOk={false} className="mt-3">
                    <input type="hidden" name="id" value={m.id} />
                    <fieldset><legend className="font-medium">Perfis</legend>
                      {roles.map((r) => <Check key={r.key} label={r.name} name="roles" value={r.key} defaultChecked={m.roles.some((x) => x.key === r.key)} />)}
                    </fieldset>
                  </ActionForm>
                  {canClasses && (
                    <ActionForm action={classesAction} submit="Salvar turmas" resetOnOk={false} className="mt-3">
                      <input type="hidden" name="id" value={m.id} />
                      <fieldset><legend className="font-medium">Turmas</legend>
                        {activeClasses.length === 0 && <p className="text-sm text-muted">Nenhuma turma ativa.</p>}
                        {activeClasses.map((c) => <Check key={c.id} label={`${c.name} (${c.schoolYear})`} name="classes" value={c.id} defaultChecked={mine.has(c.id)} />)}
                      </fieldset>
                    </ActionForm>
                  )}
                </details>
              )}
            </li>
          );
        })}
      </ul>

    </>
  );
}
