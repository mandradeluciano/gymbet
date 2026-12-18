// Cache version auto-increments via deploy date — bump manually if needed
const BUILD = '2027-01b';
const CACHE = 'gymbet-v'+BUILD;
const STATIC = ['./','./index.html','./manifest.json','./icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(
    // cache:'reload' fura o cache HTTP do navegador — sem isso, o SW novo pode
    // guardar um index.html velho servido pelo cache local (envenenamento)
    // addAll() rejeita TUDO se um único arquivo faltar — e aí o SW nunca instala
    // e o app perde o offline inteiro, sem erro visível no celular. Cacheia um a um.
    caches.open(CACHE)
      .then(c => Promise.allSettled(STATIC.map(u => c.add(new Request(u, {cache:'reload'})))))
      .then(rs => { const f=rs.filter(r=>r.status==='rejected').length; if(f)console.warn('SW: '+f+' arquivo(s) do cache estático falharam'); })
      .then(()=>self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Skip non-GET and Firebase/Google requests (always go to network)
  if(e.request.method!=='GET')return;
  if(url.hostname.includes('firestore.googleapis.com'))return;
  if(url.hostname.includes('firebase'))return;
  if(url.hostname.includes('google'))return;
  if(url.hostname.includes('gstatic'))return;
  if(url.hostname.includes('googleapis'))return;

  // HTML (navegação): network-first com cache:'reload' — a página abre sempre
  // fresca quando online; o cache entra só como fallback offline. Isso elimina
  // o ritual de "abrir e fechar o app 2x" para pegar versão nova.
  if(e.request.mode === 'navigate'){
    e.respondWith(
      fetch(new Request(e.request, {cache:'reload'}))
        .then(res => {
          if(res.ok){
            const clone = res.clone();
            caches.open(CACHE).then(c=>c.put('./index.html',clone));
          }
          return res;
        })
        .catch(()=>caches.match('./index.html').then(c=>c||new Response('Offline',{status:503})))
    );
    return;
  }

  // Demais arquivos do app: cache-first com atualização em segundo plano
  e.respondWith(
    caches.match(e.request).then(cached => {
      const networkFetch = fetch(e.request)
        .then(res => {
          if(res.ok){
            const clone = res.clone();
            caches.open(CACHE).then(c=>c.put(e.request,clone));
          }
          return res;
        })
        .catch(()=>cached||new Response('Offline',{status:503}));
      // Return cache immediately, update in background
      return cached||networkFetch;
    })
  );
});

// Push notifications (FCM / web push)
self.addEventListener('push', e => {
  // o remetente manda {titulo, corpo, badge, tag, url}; os nomes antigos em
  // ingles continuam aceitos para nao quebrar push ja na fila
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = {}; }
  const titulo = d.titulo || d.title || 'GymBet';
  const corpo  = d.corpo  || d.body  || 'Hora de treinar.';
  const tarefas = [ self.registration.showNotification(titulo, {
    body: corpo,
    icon:'./icon-192.png',
    badge:'./icon-192.png',
    vibrate:[200,100,200],
    tag: d.tag || 'gymbet-push',
    renotify: true,
    data: { url: d.url || './' }
  }) ];
  // o numero na bolinha do icone so se atualiza com o app fechado por aqui
  if (typeof d.badge === 'number' && self.navigator) {
    if (d.badge > 0 && self.navigator.setAppBadge) {
      tarefas.push(self.navigator.setAppBadge(d.badge).catch(()=>{}));
    } else if (self.navigator.clearAppBadge) {
      tarefas.push(self.navigator.clearAppBadge().catch(()=>{}));
    }
  }
  e.waitUntil(Promise.all(tarefas));
});

// Abrir app ao clicar na notificação
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data?.url||'/';
  e.waitUntil(
    clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
      for(const c of list){
        if(c.url.includes('gymbet')&&'focus' in c) return c.focus();
      }
      if(clients.openWindow) return clients.openWindow(url);
    })
  );
});

// Broadcast de nova ida enviado pela página principal
self.addEventListener('message', e => {
  if(e.data?.type !== 'NEW_VISIT') return;
  const {player, tempo, calorias, fator, modalidade, atividadeLabel} = e.data;
  const isCardio = modalidade === 'cardio';
  self.registration.showNotification(isCardio ? 'GymBet — Novo cardio! 🏃' : 'GymBet — Nova ida! 💪', {
    body: isCardio
      ? player+' registrou '+(atividadeLabel||'um cardio')+' · '+tempo+'min · '+calorias+'kcal'
      : player+' registrou '+tempo+'min · '+calorias+'kcal · ⚡'+fator,
    icon: './icon-192.png',
    badge: './icon-192.png',
    vibrate: [200,100,200],
    tag: 'new-visit-'+Date.now(),
    renotify: true
  });
});
