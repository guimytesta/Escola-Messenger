import type { Metadata } from 'next';
import Link from 'next/link';
import { allowed, requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as R from '@/lib/services/registry.ts';
import { ActionForm, Check, Field, Select } from '@/components/action-form.tsx';
import { openClassroomAction } from '../../conversas/actions.ts';
import { DownloadLink } from '@/components/download-link.tsx';
import {
  addGuardianAction, deleteStudentAction, enrollAction, grantAccessAction, removeLinkAction, updateLinkAction, updateStudentAction,
} from '../actions.ts';

export const metadata: Metadata = { title: 'Aluno' };

const brDate = (iso: string) => iso.split('-').reverse().join('/');

export default async function StudentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const [s, structure] = await guard(() => Promise.all([R.getStudent(user.actor, id), R.listStructure(user.actor)]));
  const classOptions = structure.classes.filter((c) => c.active).map((c) => ({ value: c.id, label: `${c.name} (${c.schoolYear})` }));

  return (
    <>
      <h1 className="mt-2 text-xl font-semibold">{s.fullName}</h1>
      <p className="text-muted">{s.status === 'inactive' ? 'Inativo · ' : ''}{s.className ?? 'Sem turma'}</p>
      <p className="mt-1"><Link href={`/perfil/${s.id}`} className="underline">Perfil 360º</Link>
        {allowed(user, 'read', 'incidents', { studentId: s.id, classId: s.classId ?? undefined, visibleToGuardian: true }) && <> · <Link href={`/ocorrencias/${s.id}`} className="underline">Ocorrências</Link></>}
        {(allowed(user, 'read', 'infirmary_summary', { studentId: s.id, classId: s.classId ?? undefined }) || allowed(user, 'read', 'infirmary', { studentId: s.id, classId: s.classId ?? undefined })) && <> · <Link href={`/saude/${s.id}`} className="underline">Saúde</Link></>}</p>

      {allowed(user, 'write', 'chat_classroom', { studentId: s.id, classId: s.classId ?? undefined }) && (
        <ActionForm action={openClassroomAction} submit="Conversar com os responsáveis" ghost resetOnOk={false} className="mt-3">
          <input type="hidden" name="studentId" value={s.id} />
        </ActionForm>
      )}

      {!s.detail && (
        <p className="card mt-4">Seu perfil vê apenas o nome e a turma deste aluno.</p>
      )}

      {s.detail && !s.canEdit && (
        <dl className="card mt-4 grid gap-2">
          <div><dt className="text-sm text-muted">Nascimento</dt><dd>{brDate(s.detail.birthDate)}</dd></div>
          {s.detail.registration && <div><dt className="text-sm text-muted">Matrícula</dt><dd>{s.detail.registration}</dd></div>}
        </dl>
      )}

      {s.detail && s.canEdit && (
        <>
          <section className="card mt-4" aria-labelledby="dados">
            <h2 id="dados" className="text-lg font-semibold">Dados do aluno</h2>
            <ActionForm action={updateStudentAction} submit="Salvar dados" resetOnOk={false} className="mt-3">
              <input type="hidden" name="id" value={s.id} />
              <Field label="Nome completo" name="fullName" required defaultValue={s.fullName} maxLength={120} />
              <Field label="Data de nascimento" name="birthDate" required mask="date" defaultValue={brDate(s.detail.birthDate)} placeholder="DD/MM/AAAA" />
              <Field label="Matrícula" name="registration" defaultValue={s.detail.registration ?? ''} maxLength={40} />
              <Select label="Situação" name="status" defaultValue={s.status}
                options={[{ value: 'active', label: 'Ativo' }, { value: 'inactive', label: 'Inativo' }]} />
            </ActionForm>
          </section>

          <section className="card mt-4" aria-labelledby="turma">
            <h2 id="turma" className="text-lg font-semibold">Turma</h2>
            <ActionForm action={enrollAction} submit="Matricular nesta turma" resetOnOk={false} className="mt-3">
              <input type="hidden" name="id" value={s.id} />
              <Select label="Turma" name="classId" required defaultValue={s.classId ?? ''} options={classOptions} emptyLabel="Escolha a turma" />
            </ActionForm>
          </section>
        </>
      )}

      {allowed(user, 'admin', 'registry') && (
        <section className="card mt-8" aria-labelledby="lgpd">
          <h2 id="lgpd" className="text-lg font-semibold">Dados do titular (LGPD)</h2>
          <p className="mt-1 text-sm">Gera um arquivo JSON com tudo o que o sistema guarda sobre este aluno (cadastro, frequência, rotina, saúde com receitas, ocorrências, empréstimos, autorizações, conversas e histórico de auditoria), para atender pedidos de acesso e portabilidade. O arquivo contém dados sensíveis: entregue só ao titular ou responsável legal, por canal seguro. A exportação fica registrada na auditoria.</p>
          <DownloadLink className="btn mt-3 inline-flex" href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/api/export/aluno/${s.id}`} filename={`dados-aluno-${s.id.slice(0, 8)}.json`}>Exportar dados do aluno (JSON)</DownloadLink>
        </section>
      )}

      {allowed(user, 'admin', 'registry') && (
        <section className="card mt-8 border-2 border-text" aria-labelledby="excluir">
          <h2 id="excluir" className="text-lg font-semibold">Excluir aluno definitivamente</h2>
          <p className="mt-1 text-sm">
            Apaga <strong>tudo</strong> deste aluno: cadastro, frequência, rotina, saúde e medicamentos (com as receitas), ocorrências, empréstimos, respostas de autorização e conversas com anexos.
            Os responsáveis permanecem cadastrados e a auditoria guarda apenas quem excluiu, quando e o motivo. <strong>Não há como desfazer</strong> (só restaurando um backup).
            Se o aluno apenas saiu da escola, prefira marcá-lo como <em>Inativo</em>.
          </p>
          <ActionForm action={deleteStudentAction} submit="Excluir definitivamente" resetOnOk={false} className="mt-3">
            <input type="hidden" name="id" value={s.id} />
            <Field label={`Digite o nome completo do aluno para confirmar: ${s.fullName}`} name="confirmName" required autoComplete="off" />
            <Field label="Motivo (pedido do titular, fim do prazo de retenção, cadastro duplicado…)" name="reason" required maxLength={300} />
          </ActionForm>
        </section>
      )}

      {s.detail && (
        <section className="mt-4" aria-labelledby="resp">
          <h2 id="resp" className="text-lg font-semibold">Responsáveis</h2>
          {s.detail.guardians.length === 0 && <p className="card mt-2">Nenhum responsável vinculado.</p>}
          {s.detail.guardians.map((g) => (
            <article key={g.guardianId} className="card mt-3">
              <h3 className="font-semibold">{g.fullName} <span className="font-normal text-muted">· {g.relationship}</span></h3>
              {allowed(user, 'admin', 'registry') && <p className="text-sm"><DownloadLink className="underline" href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/api/export/responsavel/${g.guardianId}`} filename={`dados-responsavel-${g.guardianId.slice(0, 8)}.json`}>Exportar dados do responsável (JSON)</DownloadLink></p>}
              <p className="text-sm text-muted">{[g.email, g.phone].filter(Boolean).join(' · ') || 'Sem contato cadastrado'}</p>
              <p className="mt-1 text-sm">
                {g.hasAccess ? 'Tem acesso ao sistema.' : 'Ainda sem acesso ao sistema.'}
                {g.viewHealth ? ' Pode ver saúde, sono e higiene.' : ''}{g.emergencyContact ? ' Contato de emergência.' : ''}
              </p>
              {s.canEdit && (
                <details className="mt-2">
                  <summary className="flex min-h-11 cursor-pointer items-center font-medium">Editar vínculo e acesso</summary>
                  <ActionForm action={updateLinkAction} submit="Salvar vínculo" resetOnOk={false} className="mt-2">
                    <input type="hidden" name="id" value={s.id} />
                    <input type="hidden" name="guardianId" value={g.guardianId} />
                    <Field label="Parentesco" name="relationship" required defaultValue={g.relationship} maxLength={40} />
                    <Check label="Pode ver saúde, sono e higiene" name="viewHealth" defaultChecked={g.viewHealth} />
                    <Check label="Contato de emergência" name="emergencyContact" defaultChecked={g.emergencyContact} />
                  </ActionForm>
                  <ActionForm action={grantAccessAction} submit={g.hasAccess ? 'Gerar novo link de acesso' : 'Liberar acesso ao sistema'} ghost resetOnOk={false} className="mt-3">
                    <input type="hidden" name="id" value={s.id} />
                    <input type="hidden" name="guardianId" value={g.guardianId} />
                    {!g.email && <p className="text-sm text-muted">Cadastre o e-mail do responsável para liberar o acesso.</p>}
                  </ActionForm>
                  <ActionForm action={removeLinkAction} submit="Remover vínculo" ghost className="mt-3" confirm={`Remover ${g.fullName} deste aluno?`}>
                    <input type="hidden" name="id" value={s.id} />
                    <input type="hidden" name="guardianId" value={g.guardianId} />
                  </ActionForm>
                </details>
              )}
            </article>
          ))}
          {s.canEdit && (
            <div className="card mt-3">
              <h3 className="font-semibold">Vincular responsável</h3>
              <ActionForm action={addGuardianAction} submit="Vincular" className="mt-2">
                <input type="hidden" name="id" value={s.id} />
                <Field label="Nome completo" name="fullName" required maxLength={120} />
                <Field label="Parentesco" name="relationship" required maxLength={40} placeholder="Mãe, pai, avó…" />
                <Field label="E-mail" name="email" type="email" hint="Se já houver responsável com este e-mail, ele é reaproveitado." autoComplete="off" />
                <Field label="Telefone" name="phone" type="tel" maxLength={30} />
                <Check label="Pode ver saúde, sono e higiene" name="viewHealth" />
                <Check label="Contato de emergência" name="emergencyContact" />
              </ActionForm>
            </div>
          )}
        </section>
      )}
    </>
  );
}
