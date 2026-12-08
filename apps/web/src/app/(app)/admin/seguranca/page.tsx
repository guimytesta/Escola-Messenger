import type { Metadata } from 'next';
import { ROLE_LABELS } from '@escola/core';
import { requirePermission } from '@/lib/session.ts';
import { getTwoFactorRoles } from '@/lib/services/security.ts';
import { ActionForm, Check } from '@/components/action-form.tsx';
import { saveTwoFactorPolicy } from './actions.ts';

export const metadata: Metadata = { title: 'Segurança' };

export default async function SecurityPolicyPage() {
  const user = await requirePermission('admin', 'settings');
  const current = new Set(await getTwoFactorRoles(user.actor));
  return (
    <>
      <h1 className="text-xl font-semibold">Verificação em duas etapas</h1>
      <p className="mt-1 text-muted">
        Marque os perfis que só podem usar o sistema com verificação em duas etapas. Recomendado para quem acessa dados de saúde e cadastros.
        Quem ainda não ativou é levado à página de segurança no próximo acesso e fica sem acesso até ativar.
      </p>
      <ActionForm action={saveTwoFactorPolicy} submit="Salvar" resetOnOk={false} className="card mt-4">
        <fieldset>
          <legend className="font-medium">Perfis com 2FA obrigatório</legend>
          {(Object.keys(ROLE_LABELS) as (keyof typeof ROLE_LABELS)[]).map((k) => (
            <Check key={k} label={ROLE_LABELS[k]} name="roles" value={k} defaultChecked={current.has(k)} />
          ))}
        </fieldset>
      </ActionForm>
    </>
  );
}
