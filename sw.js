/* Casal Navy — service worker: app shell offline-first */
const CACHE = 'casal-navy-v108';
const ASSETS = [
  '.', 'index.html', 'manifest.json',
  'css/style.css', 'css/navytest.css',
  'js/plans.js', 'js/history_seed.js', 'js/captcha.js?v=2', 'js/sb.js?v=78', 'js/store.js?v=79', 'js/fechamento-core.js?v=1', 'js/recados-core.js?v=2', 'js/mural-core.js?v=1', 'js/coach-core.js?v=1', 'js/app.js?v=95',
  'js/navy-core.js', 'js/navy-videos.js', 'js/navytest.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png',
  'img/fundo-casal.svg', 'img/body/body2_frente_base.png', 'img/body/body2_frente_groups.png',
  'img/body/body2_costas_base.png', 'img/body/body2_costas_groups.png', 'img/watermark.jpg', 'img/login-bg.jpg', 'img/navy-header.jpg', 'audio/silence.mp3',
];
// Sem estes o app nem abre nem loga: se algum falhar no precache, a
// instalação é ABORTADA (nada de skipWaiting) e o SW/cache anterior —
// bom — continua servindo. Cache furado nunca substitui um cache bom.
const ESSENTIAL = ['index.html', 'js/fechamento-core.js?v=1', 'js/recados-core.js?v=2', 'js/mural-core.js?v=1', 'js/coach-core.js?v=1', 'js/app.js?v=95', 'js/sb.js?v=78', 'js/store.js?v=79'];
self.addEventListener('install', e => {
  // instalação resiliente pros arquivos não-essenciais: se algum falhar/
  // lentar no download, os demais entram no cache mesmo assim.
  // cache:'reload' ignora o cache HTTP do navegador: o cache da versão nova
  // sempre recebe os arquivos fresquinhos do servidor, nunca cópia velha.
  e.waitUntil(caches.open(CACHE).then(async c => {
    const results = await Promise.allSettled(ASSETS.map(u => c.add(new Request(u, { cache: 'reload' }))));
    const failedEssential = ASSETS.filter((u, i) => results[i].status === 'rejected' && ESSENTIAL.indexOf(u) >= 0);
    if (failedEssential.length) throw new Error('precache essencial falhou: ' + failedEssential.join(', '));
    return self.skipWaiting();
  }));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy)).catch(()=>{});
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
  const title = clean(d.title, '💌 Novo recadinho');
  // tocar na notificação leva AO RECADO (defeito 4): id viaja no payload
  const noteId = d.noteId ? String(d.noteId) : '';
  const url = d.url || ('./#recados' + (noteId ? '=' + encodeURIComponent(noteId) : ''));
  e.waitUntil(self.registration.showNotification(title, {
    body: clean(d.body, 'Abre o app pra ver 💕'),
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
