const NAME = 'deepdb-2.3.5-v6';
const shell = [
  './',
  './index.html',
  './webmanifest.json',
  './assets/img/deepdb.svg',
  ...['theme', 'studio', 'style', 'editorial-ui', 'home-alt'].map((s) => './assets/css/' + s + '.css'),
  ...[
    'workspace',
    'studio',
    'app',
    'boot',
    'network',
    'peerjs.min',
    'sync.min',
    'board',
    'core',
    'live',
    'er',
    'er-schema',
    'ra',
    'noer',
    'translater',
    'home-alt',
    'i18n',
    'i18n-dict',
  ].map((s) => './assets/js/' + s + '.js'),
  './assets/vendor/sqlite.js',
  './assets/vendor/extras.js',
];
self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(shell))));
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith('deepdb-') && k !== NAME).map((k) => caches.delete(k))),
      ),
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
  if (shell.some((x) => new URL(x, self.registration.scope).href === u.href))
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
