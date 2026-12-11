import { currentUser } from '@/lib/session.ts';
import { unreadTotals } from '@/lib/services/unread.ts';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 });
  const u = await unreadTotals(user.actor);
  return Response.json({ conversations: u.chats, total: u.total }, { headers: { 'cache-control': 'no-store' } });
}
