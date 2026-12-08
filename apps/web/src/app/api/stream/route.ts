import { currentUser } from '@/lib/session.ts';
import { hub } from '@/lib/realtime.ts';
import type { LiveClient } from '@/lib/realtime.ts';

export const dynamic = 'force-dynamic';

// Fluxo de eventos (SSE) da pessoa autenticada. Atrás de proxy, desligue o buffer desta rota
// (o cabeçalho X-Accel-Buffering já orienta o Nginx; o Caddy não precisa de ajuste).
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new Response('Não autenticado', { status: 401 });
  if (user.twoFactor.pending) return new Response('Ative a verificação em duas etapas', { status: 403 });

  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const write = (chunk: string) => { if (!closed) { try { controller.enqueue(enc.encode(chunk)); } catch { closed = true; } } };
      const client: LiveClient = {
        userId: user.id,
        send: (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        close: () => { cleanup(); try { controller.close(); } catch { /* já fechado */ } },
      };
      const heartbeat = setInterval(() => write(': ping\n\n'), 25_000);
      cleanup = () => { closed = true; clearInterval(heartbeat); hub.remove(client); };
      hub.add(client);
      write('retry: 3000\n\n');
      client.send('ready', {});
      req.signal.addEventListener('abort', () => client.close());
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    },
  });
}
