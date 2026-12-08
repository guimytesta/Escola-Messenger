import pg from 'pg';
import { env } from './env.ts';
import { conversationRecipients } from './services/chat.ts';

// Tempo real: uma conexão dedicada ao PostgreSQL escuta o canal "chat" (LISTEN/NOTIFY) e entrega
// o aviso, por SSE, só a quem tem acesso à conversa. O aviso leva ids; o conteúdo é buscado pelo
// navegador, com a verificação de permissão normal.
export interface LiveClient {
  userId: string;
  send: (event: string, data: unknown) => void;
  close: () => void;
}

const MAX_PER_USER = 5;

class Hub {
  private clients = new Set<LiveClient>();
  private listener: pg.Client | null = null;
  private connecting = false;
  private retryMs = 2000;
  private everConnected = false;

  add(c: LiveClient) {
    const mine = [...this.clients].filter((x) => x.userId === c.userId);
    if (mine.length >= MAX_PER_USER) mine[0]!.close(); // abas demais: encerra a mais antiga
    this.clients.add(c);
    void this.ensure();
  }

  remove(c: LiveClient) { this.clients.delete(c); }

  get size() { return this.clients.size; }

  private async ensure() {
    if (this.listener || this.connecting) return;
    this.connecting = true;
    const e = env();
    const client = new pg.Client({ connectionString: e.databaseUrl, options: `-c app.school_id=${e.schoolId}` });
    const fail = () => {
      if (this.listener === client) this.listener = null;
      this.connecting = false;
      client.removeAllListeners();
      client.end().catch(() => {});
      setTimeout(() => { if (this.clients.size > 0) void this.ensure(); }, this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, 30_000);
    };
    client.on('error', fail);
    client.on('end', fail);
    client.on('notification', (m) => { if (m.channel === 'chat' && m.payload) void this.dispatch(m.payload); });
    try {
      await client.connect();
      await client.query('LISTEN chat');
      this.listener = client;
      this.connecting = false;
      this.retryMs = 2000;
      // Depois de uma queda podem ter passado avisos: os navegadores buscam o que faltou.
      if (this.everConnected) for (const c of this.clients) c.send('resync', {});
      this.everConnected = true;
    } catch (err) {
      console.error('Tempo real: falha ao escutar o banco:', err instanceof Error ? err.message : err);
      fail();
    }
  }

  private async dispatch(payload: string) {
    let p: { s?: string; c?: string; k?: string; q?: number };
    try { p = JSON.parse(payload); } catch { return; }
    if (p.s !== env().schoolId || !p.c || this.clients.size === 0) return;
    try {
      const recipients = await conversationRecipients(p.c);
      for (const c of this.clients) if (recipients.has(c.userId)) c.send('message', { c: p.c, k: p.k, q: p.q });
    } catch (err) {
      console.error('Tempo real: falha ao entregar:', err instanceof Error ? err.message : err);
    }
  }
}

const g = globalThis as unknown as { __escolaHub?: Hub };
export const hub: Hub = (g.__escolaHub ??= new Hub());
