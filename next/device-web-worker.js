// Cache application assets only. Control API, camera data and project data never enter this cache.
const name='companion-BUILD_HASH'
const files=['./','./index.html','./device.css','./icon.png','./auth-return.js','./app.js','./device-qr.js','./app.webmanifest']
const urls=files.map(path=>new URL(path,self.registration.scope).href)
self.addEventListener('install',event=>event.waitUntil(caches.open(name).then(c=>c.addAll(files))))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const old of await caches.keys())if(old.startsWith('companion-')&&old!==name)await caches.delete(old)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url)
  // Do not forward OAuth query parameters to static hosting or the cache.
  if (e.request.mode === 'navigate' && url.origin === location.origin &&
      (url.searchParams.has('code') || url.searchParams.has('error')) &&
      [self.registration.scope, self.registration.scope + 'index.html'].includes(url.origin + url.pathname)) {
    const clean = url.origin + url.pathname
    e.respondWith(fetch(clean, {referrerPolicy:'no-referrer'}).catch(() => caches.match(clean)))
    return
  }
 url.hash=''
 if(e.request.method==='GET'&&urls.includes(url.href))e.respondWith(caches.open(name).then(async c=>await c.match(url.href)||fetch(e.request)))
})
