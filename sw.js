importScripts('./assets/js/version.js');
const NAME = 'nkdb-' + self.DEEPDB_VERSION + (self.NKDB_NEXT?'-v40-BUILD_REVISION-':'-v15-') + (self.NKDB_EDITION || 'standard');
const shell = [
  ...(self.NKDB_NEXT ? [
    'hd/designer.png','hd/translater.png','hd/noer.png','hd/designqt.png',
    'index.html','nkdb-12b.png','main.js','gallery.js','covers.js','gallery-worker.js','lens.js',
    'style.css','responsive.css','polish.css','tokens.css','language.css','glass.css','vendor/gsap/dist/gsap.min.js',
    'vendor/gsap/dist/ScrollTrigger.min.js','vendor/lenis/dist/lenis.min.js'
  ].map(name=>'./assets/landing/'+name) : []),
  './',
  './index.html',
  './README.md',
  './webmanifest.json',
  ...[64,192,512].map(size=>'./assets/img/nkdb-'+size+'.png'),
  './assets/data/changelog.json',
  ...(self.NKDB_NEXT?['./assets/data/offline-history.js','./assets/watch.html']:[]),
  './assets/css/info.css',
  ...['avatar.jpg','chatgpt.svg','deepseek-icon.png','gemini.png'].map(s=>'./assets/img/'+s),
  ...(self.NKDB_NEXT?[]:['designer','translater','designqt','noer'].map(s=>'./assets/img/shots/'+s+'.png')),
  ...['theme', 'studio', 'style', 'editorial-ui', self.NKDB_NEXT?'fonts':'home-alt'].map((s) => './assets/css/' + s + '.css'),
  ...[
    'version', 'changelog', 'workspace',
    'studio','recovery',
    'router', 'app', 'site-update',
    'boot',
    'network',
    'peerjs.min',
    'sync.min',
    ...(self.NKDB_NEXT?['motion','shell','aurora-worker','edge-worker','layout-worker','json-worker','compute-worker']:[]),
    ...(self.NKDB_NEXT&&self.NKDB_EDITION!=='exam'?['fd-worker','sqlite-lab-worker','sql-wasm']:[]),
    'minimap', self.NKDB_NEXT ? 'next' : 'board',
    'core',
    'live',
    'er',
    ...(self.NKDB_EDITION==='exam'?[]:['er-schema']),
    'ra',
    'noer',
    'translater',
    ...(self.NKDB_NEXT?[]:['home-alt']),
    'i18n',
    'i18n-dict',
  ].map((s) => './assets/js/' + s + '.js'),
  './assets/vendor/extras.js', './assets/vendor/word.js',
  ...(self.NKDB_NEXT?['./assets/js/relax.wasm']:[]),
  ...(self.NKDB_NEXT&&self.NKDB_EDITION!=='exam'?['./assets/js/sql-wasm.wasm']:[]),
];
const shellURLs = new Set(shell.map(x=>new URL(x,self.registration.scope).href));
// The generated build revision isolates a pending install from the active shell.
async function installShell(){
  const cache=await caches.open(NAME)
  if(!self.NKDB_NEXT)return cache.addAll(shell)
  const essential=new Set(['./','./index.html','./assets/css/bundle.css','./assets/js/boot.js','./assets/js/shell.js','./assets/js/workspace.js'])
  const queue=shell.slice().sort((a,b)=>Number(essential.has(b))-Number(essential.has(a)))
  // Bound contention with the foreground tab. Retry only a failed transfer.
  async function load(){
    while(queue.length){
      const path=queue.shift()
      const request=new Request(new URL(path,self.registration.scope),{cache:'no-cache',priority:'low'})
      try{await cache.add(request)}
      catch(error){
        if(error.name==='QuotaExceededError')throw error
        await new Promise(resolve=>setTimeout(resolve,350))
        await cache.add(request)
      }
    }
  }
  try{await Promise.all(Array.from({length:6},load))}
  catch(error){
    queue.length=0
    await caches.delete(NAME)
    throw error
  }
}
self.addEventListener('install', e=>e.waitUntil(installShell()));
self.addEventListener('message', event => {
  if (event.data?.type === 'NKDB_ACTIVATE') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith('nkdb-') && k !== NAME).map((k) => caches.delete(k))),
      ).then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (
    u.origin !== location.origin ||
    e.request.method !== 'GET' ||
    u.pathname.includes('/api/') ||
    e.request.headers.has('authorization')
  )
    return;
  // Do not forward OAuth query parameters to static hosting or the cache.
  if (e.request.mode === 'navigate' && u.origin === location.origin &&
      (u.searchParams.has('code') || u.searchParams.has('error')) &&
      [self.registration.scope, self.registration.scope + 'index.html'].includes(u.origin + u.pathname)) {
    const clean = u.origin + u.pathname
    e.respondWith(fetch(clean, {referrerPolicy:'no-referrer'}).catch(() => caches.match(clean)))
    return
  }
  if (e.request.mode === 'navigate' && u.searchParams.has('project')) {
    u.search = '';
    e.respondWith(fetch(e.request).catch(() => caches.match(u.href)));
    return;
  }
  // Keep the address and its parameters in the tab only. Never cache a
  // parameterized response or substitute HTML for an asset/API failure.
  if(e.request.mode==='navigate' && u.search &&
     [self.registration.scope,self.registration.scope+'index.html'].includes(u.origin+u.pathname)){
    const clean=u.origin+u.pathname
    e.respondWith(fetch(e.request).catch(async()=> (await (await caches.open(NAME)).match(clean)) || Response.error()))
    return
  }
  u.hash = "";
  if (shellURLs.has(u.href))
    e.respondWith(
      caches.open(NAME).then(async (c) => {
        try {
          const r = await fetch(e.request);
          // A full disk must not turn a successful network response into an error.
          if (r.ok) await c.put(e.request, r.clone()).catch(()=>{});
          return r;
        } catch {
          return (await c.match(e.request)) || Response.error();
        }
      }),
    );
});
