// Cache application assets only. Control API, camera data and project data never enter this cache.
const owner='companion-scoped:'+encodeURIComponent(new URL(self.registration.scope).pathname)+':'
const name=owner+'BUILD_HASH'
const files=['./','./index.html','./device.css','./icon.png','./auth-return.js','./app.js','./device-qr.js','./app.webmanifest']
const urls=files.map(path=>new URL(path,self.registration.scope).href)
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const existed=await caches.has(name)
 try{
   const cache=await caches.open(name)
   await cache.addAll(urls.map(url=>new Request(url,{cache:'no-cache'})))
 }catch(error){
   if(!existed)await caches.delete(name)
   throw error
 }
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const old of await caches.keys())if(old.startsWith(owner)&&old!==name)await caches.delete(old)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url)
  // Do not forward OAuth query parameters to static hosting or the cache.
  if (e.request.method === 'GET' && e.request.mode === 'navigate' && url.origin === location.origin &&
      (url.searchParams.has('code') || url.searchParams.has('error')) &&
      [self.registration.scope, self.registration.scope + 'index.html'].includes(url.origin + url.pathname)) {
    const clean = url.origin + url.pathname
    e.respondWith(caches.open(name).then(async c=>await c.match(clean)||fetch(clean,{referrerPolicy:'no-referrer'})))
    return
  }
 url.hash=''
 if(e.request.method==='GET'&&urls.includes(url.href))e.respondWith(caches.open(name).then(async c=>await c.match(url.href)||fetch(e.request)))
})
