/* Service Worker do aplicativo da escola.
   - Mostra os avisos push (texto genérico; o conteúdo só existe dentro do app autenticado).
   - Em falta de rede, mostra uma página simples. Nada de páginas autenticadas ou dados vai para o cache. */
const CACHE = 'escola-offline-v1';
// O escopo é o caminho do aplicativo sem barra final (ex.: /messenger), pois a tela inicial fica nesse endereço.
const SCOPE_URL = new URL(self.registration.scope);
const ROOT = new URL(SCOPE_URL.pathname.replace(/\/?$/, '/'), SCOPE_URL.origin); // sempre com barra final, para montar caminhos
const base = (path) => new URL(path, ROOT).toString();
const inScope = (u) => u.origin === self.location.origin && (u.pathname === ROOT.pathname.slice(0, -1) || u.pathname.startsWith(ROOT.pathname));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(base('offline.html'), { cache: 'reload' }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return; // só navegações; o resto segue o padrão do navegador
  event.respondWith(fetch(event.request).catch(() => caches.match(base('offline.html'))));
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  if (!data || typeof data !== 'object') data = {}; // JSON válido mas vazio (null, número...): ainda mostra o aviso genérico
  const title = typeof data.title === 'string' && data.title ? data.title.slice(0, 80) : 'Escola';
  const body = typeof data.body === 'string' && data.body ? data.body.slice(0, 140) : 'Nova mensagem da escola';
  const tag = typeof data.tag === 'string' ? data.tag.slice(0, 32) : 'escola';
  event.waitUntil(self.registration.showNotification(title, {
    body, tag, renotify: true,
    icon: base('pwa/icon-192.png'), badge: base('pwa/icon-192.png'),
    data: { url: typeof data.url === 'string' ? data.url : (SCOPE_URL.pathname || '/') },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // Só abre endereços do próprio aplicativo (mesma origem e dentro do escopo).
  let target = new URL(SCOPE_URL.pathname || '/', self.location.origin);
  try {
    const u = new URL(event.notification.data && event.notification.data.url, self.location.origin);
    if (inScope(u)) target = u;
  } catch (e) { /* mantém a página inicial */ }
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
    for (const c of list) {
      if (inScope(new URL(c.url))) {
        await c.focus();
        if ('navigate' in c) { try { await c.navigate(target.toString()); } catch (e) { /* ignora */ } }
        return;
      }
    }
    await self.clients.openWindow(target.toString());
  }));
});
