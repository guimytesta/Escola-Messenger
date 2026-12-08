import { currentUser } from '@/lib/session.ts';
import { unreadConversations } from '@/lib/services/chat.ts';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 });
  return Response.json({ conversations: await unreadConversations(user.actor) }, { headers: { 'cache-control': 'no-store' } });
}
