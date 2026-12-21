importScripts('./assets/js/version.js');
const NAME = 'nkdb-' + self.DEEPDB_VERSION + (self.NKDB_NEXT?'-v22-':'-v14-') + (self.NKDB_EDITION || 'standard');
const shell = [
  ...(self.NKDB_NEXT ? [
    'hd/designer.png','hd/translater.png','hd/noer.png','hd/designqt.png',
    'index.html','main.js','gallery.js','covers.js','gallery-worker.js','lens.js',
    'style.css','responsive.css','polish.css','language.css','glass.css','vendor/gsap/dist/gsap.min.js',
    'vendor/gsap/dist/ScrollTrigger.min.js','vendor/lenis/dist/lenis.min.js'
  ].map(name=>'./assets/landing/'+name) : []),
  './',
  './index.html',
  './README.md',
  './webmanifest.json',
  ...[64,192,512].map(size=>'./assets/img/nkdb-'+size+'.png'),
  './assets/data/changelog.json',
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
    ...(self.NKDB_NEXT?['motion','shell']:[]),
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
];
const shellURLs = new Set(shell.map(x=>new URL(x,self.registration.scope).href));
self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(shell))));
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
  if (e.request.mode === 'navigate' && u.searchParams.has('project')) {
    u.search = '';
    e.respondWith(fetch(e.request).catch(() => caches.match(u.href)));
    return;
  }
  u.hash = "";
  if (shellURLs.has(u.href))
    e.respondWith(
      caches.open(NAME).then(async (c) => {
        try {
          const r = await fetch(e.request);
          if (r.ok) await c.put(e.request, r.clone());
          return r;
        } catch {
          return (await c.match(e.request)) || Response.error();
        }
      }),
    );
});
