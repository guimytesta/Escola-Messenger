import type { Metadata } from 'next';
import { requireUser } from '@/lib/session.ts';
import { guard } from '@/lib/guard.ts';
import * as H from '@/lib/services/chat.ts';
import { ActionForm, Select } from '@/components/action-form.tsx';
import { ChatRoom } from '../chat-room.tsx';
import { setStatusAction } from '../actions.ts';
import { STATUS_LABEL } from '../status.ts';

export const metadata: Metadata = { title: 'Conversa' };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const [info, messages] = await guard(() => Promise.all([H.getConversation(user.actor, id), H.listMessages(user.actor, id, { limit: 50 })]));
  const title = info.kind === 'classroom' ? 'Sala de aula' : info.subject;
  return (
    <>
      <h1 className="mt-2 text-xl font-semibold">{info.studentName}</h1>
      <p className="text-muted">{title}{info.kind === 'coordination' && ` · ${STATUS_LABEL[info.status]}`}</p>
      {info.canSetStatus && (
        <ActionForm action={setStatusAction} submit="Atualizar situação" ghost resetOnOk={false} className="card mt-3">
          <input type="hidden" name="id" value={info.id} />
          <Select label="Situação do atendimento" name="status" defaultValue={info.status}
            options={(Object.keys(STATUS_LABEL) as H.ConvStatus[]).map((k) => ({ value: k, label: STATUS_LABEL[k] }))} />
        </ActionForm>
      )}
      <div className="mt-4">
        <ChatRoom
          conversationId={info.id}
          initial={messages.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() }))}
          canWrite={info.canWrite}
        />
      </div>
    </>
  );
}
