/* Casal Navy — service worker (v109)
   Lição do aparelho da Eliza (10/12): ela ficou presa numa versão
   velha sem a aba Conta mesmo com v102+ publicada. Causa provável:
   a instalação do SW novo era ABORTADA se qualquer arquivo
   "essencial" falhasse no precache (~2MB com imagens, rede do
   celular) — e o cache-first servia o CSS/HTML velho pra sempre.
   Agora: ativação NUNCA depende de precache, precache é leve
   (só o shell), e HTML/CSS/JS são network-first — versão nova
   entra na próxima abertura, sem depender da aba Conta. */
const CACHE = 'casal-navy-v119';
// Só o shell leve entra no precache; imagens/áudio entram no
// cache quando forem usados (runtime), sem travar a instalação.
const ASSETS = [
  '.', 'index.html', 'manifest.json',
  'css/style.css?v=119', 'css/navytest.css?v=113',
  'js/plans.js', 'js/history_seed.js', 'js/captcha.js?v=3', 'js/sb.js?v=78', 'js/store.js?v=79', 'js/fechamento-core.js?v=1', 'js/recados-core.js?v=2', 'js/mural-core.js?v=1', 'js/coach-core.js?v=1', 'js/push-core.js?v=1', 'js/app.js?v=100',
  'js/navy-core.js', 'js/navy-videos.js', 'js/navytest.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png',
  'img/fundo-casal.svg',
];
self.addEventListener('install', e => {
  // Ativa JÁ, sem esperar precache: se a rede falhar no meio,
  // o fetch network-first busca o código novo mesmo assim e o
  // cache se completa no uso. Nunca abortar a instalação.
  self.skipWaiting();
  e.waitUntil((async () => {
    // limpa caches de versões velhas logo na instalação
    // (instalação abortada antiga deixava cache órfão ocupando
    // espaço e podendo estourar a cota do iPhone)
    try {
      const ks = await caches.keys();
      await Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)));
    } catch (_) {}
    try {
      const c = await caches.open(CACHE);
      await Promise.allSettled(ASSETS.map(u => c.add(new Request(u, { cache: 'reload' }))));
    } catch (_) {}
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  const isShell = e.request.mode === 'navigate' || /\.(html|css|js|json)$/.test(u.pathname);
  if (isShell) {
    // network-first: código novo sempre que houver rede;
    // cache só como reserva offline
    e.respondWith(fetch(e.request).then(res => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy)).catch(()=>{});
      }
      return res;
    }).catch(() => caches.match(e.request).then(hit => hit || caches.match('index.html'))));
    return;
  }
  // imagens/áudio/ícones: cache-first, completa no uso
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy)).catch(()=>{});
    }
    return res;
  }).catch(() => caches.match('index.html'))));
});
/* ---- Push notifications: recadinhos do casal ---- */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) {}
  const clean = (v, fb) => {
    const t = String(v == null ? '' : v).trim();
    return (!t || /undefined/i.test(t)) ? fb : t;
  };
  const title = clean(d.title, '⚓ Novo recadinho, shipmate');
  // tocar na notificação leva AO RECADO (defeito 4): id viaja no payload
  const noteId = d.noteId ? String(d.noteId) : '';
  const url = d.url || ('./#recados' + (noteId ? '=' + encodeURIComponent(noteId) : ''));
  e.waitUntil(self.registration.showNotification(title, {
    body: clean(d.body, 'Abre o app pra ver, shipmate 💕'),
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: 'casal-recado',
    renotify: true,
    data: { url, noteId },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const data = e.notification.data || {};
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    for (const w of ws) {
      try {
        if (new URL(w.url).pathname.includes('casal-navy')) {
          // app já aberto: manda abrir a conversa no recado e foca
          w.postMessage({ type: 'open-note', noteId: data.noteId || null });
          return w.focus();
        }
      } catch (_) {}
    }
    return clients.openWindow(data.url || './#recados');
  }));
});
