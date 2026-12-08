// Service Worker (apps/web/public/sw.js) executado num ambiente simulado: push, clique, offline e cache.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../apps/web/public/sw.js', import.meta.url), 'utf8');

interface Notif { title: string; options: Record<string, any> }
function load(scope = 'https://escola.exemplo.com.br/messenger') {
  const handlers: Record<string, (e: any) => void> = {};
  const shown: Notif[] = [];
  const opened: string[] = [];
  const cacheWrites: string[] = [];
  const cached = new Map<string, string>();
  let online = true;
  let windows: { url: string; focused?: boolean; navigatedTo?: string; focus(): Promise<void>; navigate(u: string): Promise<void> }[] = [];
  const self: any = {
    registration: { scope, showNotification: async (title: string, options: Record<string, any>) => { shown.push({ title, options }); } },
    location: new URL(scope),
    addEventListener: (type: string, fn: (e: any) => void) => { handlers[type] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => windows, openWindow: async (u: string) => { opened.push(u); } },
  };
  const ctx = {
    self, URL, Request: class { url: string; constructor(u: string) { this.url = u; } },
    caches: {
      open: async () => ({ add: async (r: { url: string }) => { cached.set(r.url, 'offline'); cacheWrites.push(r.url); }, put: async () => { throw new Error('put proibido'); } }),
      keys: async () => ['escola-offline-v1', 'antigo'], delete: async (k: string) => { cacheWrites.push(`delete:${k}`); return true; },
      match: async (u: string) => (cached.has(u) ? { offline: true } : undefined),
    },
    fetch: async () => { if (!online) throw new Error('sem rede'); return { ok: true, network: true }; },
  };
  vm.createContext(ctx);
  vm.runInContext(SOURCE, ctx);
  const fire = async (type: string, e: Record<string, any>) => {
    let pending: Promise<unknown> | undefined;
    let response: Promise<unknown> | undefined;
    await handlers[type]!({ ...e, waitUntil: (p: Promise<unknown>) => { pending = p; }, respondWith: (p: Promise<unknown>) => { response = p; } });
    await pending;
    return response ? await response : undefined;
  };
  return { fire, shown, opened, cacheWrites, handlers, setOnline: (v: boolean) => { online = v; }, setWindows: (w: typeof windows) => { windows = w; } };
}
const pushEvent = (data: unknown) => ({ data: { json: () => { if (data === 'invalid') throw new Error('json'); return data; } } });
const clickEvent = (url?: unknown) => ({ notification: { data: url === undefined ? undefined : { url }, close() { (this as any).closed = true; } } });

test('instala guardando só a página offline e limpa caches antigos', async () => {
  const sw = load();
  await sw.fire('install', {});
  assert.deepEqual(sw.cacheWrites, ['https://escola.exemplo.com.br/messenger/offline.html']);
  await sw.fire('activate', {});
  assert.ok(sw.cacheWrites.includes('delete:antigo'));
  assert.ok(!sw.cacheWrites.includes('delete:escola-offline-v1'));
});

test('navegação: usa a rede; sem rede mostra a página offline; outras requisições não são tocadas', async () => {
  const sw = load();
  await sw.fire('install', {});
  assert.deepEqual(await sw.fire('fetch', { request: { mode: 'navigate' } }), { ok: true, network: true });
  sw.setOnline(false);
  assert.deepEqual(await sw.fire('fetch', { request: { mode: 'navigate' } }), { offline: true });
  let responded = false;
  await sw.handlers.fetch!({ request: { mode: 'cors' }, respondWith: () => { responded = true; } });
  assert.equal(responded, false, 'API e arquivos seguem direto para a rede');
  assert.ok(!sw.cacheWrites.some((w) => w.startsWith('put')), 'nenhuma resposta é guardada');
});

test('push: mostra o texto recebido com ícone e destino; limita tamanhos; tolera carga inválida', async () => {
  const sw = load();
  await sw.fire('push', pushEvent({ title: 'Escola Piloto', body: 'Nova mensagem da escola', url: '/messenger/conversas', tag: 'message' }));
  assert.equal(sw.shown.length, 1);
  const n = sw.shown[0]!;
  assert.equal(n.title, 'Escola Piloto');
  assert.equal(n.options.body, 'Nova mensagem da escola');
  assert.equal(n.options.tag, 'message');
  assert.deepEqual({ ...n.options.data }, { url: '/messenger/conversas' });
  assert.equal(n.options.icon, 'https://escola.exemplo.com.br/messenger/pwa/icon-192.png'); // escopo sem barra final monta os caminhos certos
  // carga inválida ou vazia: ainda mostra um aviso (o navegador exige) com texto genérico
  for (const bad of ['invalid', {}, null, { title: 42, body: ['x'], tag: {} }]) {
    const s = load();
    await s.fire('push', pushEvent(bad));
    assert.equal(s.shown.length, 1);
    assert.equal(s.shown[0]!.options.body, 'Nova mensagem da escola');
    assert.equal(s.shown[0]!.title, 'Escola');
    assert.equal(s.shown[0]!.options.data.url, '/messenger');
  }
  // sem dados
  const s = load();
  await s.fire('push', {});
  assert.equal(s.shown[0]!.options.body, 'Nova mensagem da escola');
  // textos enormes são cortados
  const big = load();
  await big.fire('push', pushEvent({ title: 'T'.repeat(500), body: 'B'.repeat(500), tag: 'g'.repeat(100) }));
  assert.equal(big.shown[0]!.title.length, 80);
  assert.equal(big.shown[0]!.options.body.length, 140);
  assert.equal(big.shown[0]!.options.tag.length, 32);
});

test('clique: abre só endereços do aplicativo; reaproveita janela aberta; ignora destinos de outros sites', async () => {
  const origin = 'https://escola.exemplo.com.br';
  const open = async (url: unknown, windows: Parameters<ReturnType<typeof load>['setWindows']>[0] = []) => {
    const sw = load(); sw.setWindows(windows);
    const e = clickEvent(url);
    await sw.fire('notificationclick', e);
    return { opened: sw.opened, closed: (e.notification as any).closed, windows };
  };
  let r = await open('/messenger/conversas');
  assert.deepEqual(r.opened, [`${origin}/messenger/conversas`]);
  assert.equal(r.closed, true);
  r = await open('/messenger');
  assert.deepEqual(r.opened, [`${origin}/messenger`]); // a tela inicial (sem barra final) está dentro do escopo
  for (const evil of ['https://malicioso.example/roubo', '//malicioso.example/x', 'javascript:alert(1)', '/outra-aplicacao/x', '/messengerfalso/x', 'https://escola.exemplo.com.br/outro-site/', 42, undefined]) {
    r = await open(evil);
    assert.deepEqual(r.opened, [`${origin}/messenger`], `destino ${String(evil)}`);
  }
  // já há uma janela do aplicativo: foca e navega, sem abrir outra
  const win = { url: `${origin}/messenger/mural`, focused: false, navigatedTo: undefined as string | undefined,
    focus: async () => { win.focused = true; }, navigate: async (u: string) => { win.navigatedTo = u; } };
  r = await open('/messenger/calendario', [win]);
  assert.deepEqual(r.opened, []);
  assert.equal(win.focused, true);
  assert.equal(win.navigatedTo, `${origin}/messenger/calendario`);
  // janela de outro site aberta no navegador não é aproveitada
  const other = { url: 'https://outro.example/', focus: async () => { throw new Error('não deve focar'); }, navigate: async () => { throw new Error('não deve navegar'); } };
  r = await open('/messenger/mural', [other as any]);
  assert.deepEqual(r.opened, [`${origin}/messenger/mural`]);
});

test('funciona em qualquer caminho base: com ou sem barra final no escopo e na raiz', async () => {
  const slash = load('https://escola.exemplo.com.br/messenger/'); // também aceita o escopo com barra
  await slash.fire('install', {});
  assert.deepEqual(slash.cacheWrites, ['https://escola.exemplo.com.br/messenger/offline.html']);
  const sw = load('https://escola.exemplo.com.br/');
  await sw.fire('install', {});
  assert.deepEqual(sw.cacheWrites, ['https://escola.exemplo.com.br/offline.html']);
  await sw.fire('push', pushEvent({ title: 'E', body: 'b', url: '/mural' }));
  const e = clickEvent('/mural');
  await sw.fire('notificationclick', e);
  assert.deepEqual(sw.opened, ['https://escola.exemplo.com.br/mural']);
});
