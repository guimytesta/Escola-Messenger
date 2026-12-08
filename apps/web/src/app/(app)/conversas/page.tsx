import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import { formatDateTime } from '@/lib/dates.ts';
import * as H from '@/lib/services/chat.ts';
import { pastelFor } from '@/lib/nav-groups.ts';
import { ActionForm, Field, Select } from '@/components/action-form.tsx';
import { NewDialog } from '@/components/new-dialog.tsx';
import { StudentPicker } from '@/components/student-picker.tsx';
import { scopeFilter } from '@escola/core';
import { createCoordinationAction, openClassroomAction } from './actions.ts';
import { STATUS_LABEL } from './status.ts';

export const metadata: Metadata = { title: 'Conversas' };

export default async function ConversationsPage() {
  const user = await requireUser();
  const [list, kids] = await guard(() => Promise.all([H.listConversations(user.actor), H.chatStudents(user.actor)]));
  const canOpenAsStaff = scopeFilter(user.subject, 'write', 'chat_classroom', { matrix: user.matrix }) !== 'none';
  return (
    <>
      <h1 className="text-xl font-semibold">Conversas</h1>

      {kids.length > 0 && (
        <div className="mt-3">
          <NewDialog label="+ Nova conversa" title="Nova conversa">
            <section className="mt-3" aria-labelledby="falar">
              <h3 id="falar" className="font-semibold">Com a sala de aula</h3>
              <ul className="mt-2 grid gap-2">
                {kids.map((k) => (
                  <li key={k.id} className="flex items-center justify-between gap-3 rounded-token border border-line p-2">
                    <span className="font-medium">{k.fullName}</span>
                    <ActionForm action={openClassroomAction} submit="Abrir" ghost resetOnOk={false}>
                      <input type="hidden" name="studentId" value={k.id} />
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </section>
            <section className="mt-5" aria-labelledby="coord">
              <h3 id="coord" className="font-semibold">Atendimento com a coordenação</h3>
              <ActionForm action={createCoordinationAction} submit="Enviar" pendingLabel="Enviando…" className="mt-2">
                <Select label="Sobre qual aluno?" name="studentId" required options={kids.map((k) => ({ value: k.id, label: k.fullName }))} emptyLabel="Escolha" />
                <Field label="Assunto" name="subject" required maxLength={100} />
                <label className="flex flex-col gap-1">
                  <span className="font-medium">Mensagem *</span>
                  <textarea className="field min-h-24 py-2" name="body" required maxLength={2000} />
                </label>
              </ActionForm>
            </section>
          </NewDialog>
        </div>
      )}
      {kids.length === 0 && canOpenAsStaff && (
        <div className="mt-3">
          <NewDialog label="+ Nova conversa" title="Nova conversa com a família">
            <p className="mt-2 text-sm text-muted">Cada conversa é de um só aluno: só os responsáveis dele participam.</p>
            <ActionForm action={openClassroomAction} submit="Abrir conversa" pendingLabel="Abrindo…" resetOnOk={false} className="mt-3">
              <StudentPicker name="studentId" />
            </ActionForm>
          </NewDialog>
        </div>
      )}

      <section className="mt-6" aria-labelledby="lista">
        <h2 id="lista" className="text-lg font-semibold">Suas conversas</h2>
        {list.length === 0 ? <p className="card mt-2">Nenhuma conversa ainda.</p> : (
          <ul className="mt-3 grid gap-3">
            {list.map((c) => (
              <li key={c.id} className="min-w-0">
                <Link href={`/conversas/${c.id}`} className={`bubble pastel-${pastelFor(c.id)} ${c.unread > 0 ? 'bubble-unread' : ''}`}>
                  <span className="bubble-avatar" aria-hidden="true">{c.studentName.trim().charAt(0).toUpperCase()}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate ${c.unread > 0 ? 'font-bold' : 'font-semibold'}`}>
                      {c.studentName} · {c.kind === 'classroom' ? 'Sala de aula' : c.subject}
                    </span>
                    <span className="block truncate text-sm opacity-80">
                      {c.kind === 'coordination' && `${STATUS_LABEL[c.status]} · `}{c.preview ?? 'Sem mensagens'}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1 text-xs opacity-80">
                    <span>{formatDateTime(c.lastMessageAt)}</span>
                    {c.unread > 0 && <span className="bubble-count" aria-label={`${c.unread} não lidas`}>{c.unread}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
