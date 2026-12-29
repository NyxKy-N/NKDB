importScripts('./assets/js/version.js');
// CacheStorage is shared by all scopes on an origin. Only retire our own
// edition and scope. Old, unscoped names cannot prove which app owns them.
const EDITION = self.NKDB_EDITION || 'standard'
const OWNER = 'nkdb-scoped:' + encodeURIComponent(new URL(self.registration.scope).pathname) + ':' + EDITION + ':'
const REVISION = 'BUILD_REVISION'
const phone = self.NKDB_NEXT && new URL(self.location.href).searchParams.get('profile')==='phone'
const NAME = OWNER + self.DEEPDB_VERSION + (self.NKDB_NEXT?'-v40-'+REVISION+'-':'-v15-') + EDITION + (phone?'-phone':'')
const integrity = /* BUILD_INTEGRITY */ null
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
    ...(self.NKDB_NEXT?['motion','shell','phone-shell','aurora-worker','aurora-gpu','edge-worker','layout-worker','json-worker','compute-worker']:[]),
    ...(self.NKDB_NEXT&&self.NKDB_EDITION!=='exam'?['fd-worker','sqlite-lab-worker','sql-wasm','supabase']:[]),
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
// A local rebuild can keep its release number. Only the dedicated preview
// adopts a complete replacement automatically, without reloading open editors.
const preview=self.NKDB_NEXT&&self.location.origin==='http://localhost:4174'
// A tablet also caches the phone entry for an offline form-factor change.
// Phone installations keep landing, language, authentication and login effects.
// The full digest map still protects a later switch to the desktop entry.
function phoneAsset(path){
  if(path.startsWith('./assets/landing/')||path.startsWith('./assets/img/'))return true
  if(['./','./index.html','./webmanifest.json','./assets/css/bundle.css','./assets/css/fonts.css'].includes(path))return true
  return /^\.\/assets\/js\/(?:boot|version|phone-shell|motion|auth-return|device-account|device-qr|supabase|aurora-worker|aurora-gpu)\.js$/.test(path)
}
// The generated build revision isolates a pending install from the active shell.
async function installShell(){
  const existed=await caches.has(NAME)
  const cache=await caches.open(NAME)
  if(!self.NKDB_NEXT)return cache.addAll(shell)
  const essential=new Set(['./','./index.html','./assets/css/bundle.css','./assets/js/boot.js','./assets/js/shell.js','./assets/js/workspace.js'])
  if(phone)essential.add('./assets/js/phone-shell.js')
  const queue=(phone?shell.filter(phoneAsset):shell.slice()).sort((a,b)=>Number(essential.has(b))-Number(essential.has(a)))
  // Bound contention with the foreground tab. Retry only a failed transfer.
  async function load(){
    while(queue.length){
      const path=queue.shift()
      if(!integrity?.[path])throw Error('Missing offline asset digest')
      const request=new Request(new URL(path,self.registration.scope),{
        cache:'no-cache',priority:'low',redirect:'error',referrerPolicy:'no-referrer',
        integrity:integrity[path]
      })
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
    if(!existed)await caches.delete(NAME)
    throw error
  }
  if(preview&&self.registration.active){
    const previous=await previousRelease()
    if(previous?.name?.startsWith(OWNER)&&previous.name!==NAME&&
        (!phone||previous.name.endsWith('-phone'))){
      // Persist per-client ownership before activation, including tabs that
      // survived more than one rebuild. Never touch the project's stores.
      await cache.put(pinKey,new Response(JSON.stringify({
        name:previous.name,ids:[],generations:previous.generations||{}
      })))
      await self.skipWaiting()
      return
    }
  }
  // Only a promotion of the exact same sealed release can take control
  // immediately. Different generations still use the normal update protocol.
  if(!phone&&self.registration.active?.scriptURL.endsWith('/sw.js?profile=phone')){
    const active=await previousRelease()
    if(active?.name===NAME+'-phone'&&!active.busy)await self.skipWaiting()
  }
}
self.addEventListener('install', e=>e.waitUntil(installShell()));
const scope=self.registration.scope
const release={version:self.DEEPDB_VERSION,edition:EDITION,revision:REVISION,name:NAME}
const pinKey=scope+'.nkdb-previous-clients'
let pins,updatingPins=Promise.resolve()
async function loadPins(){
  const record=await caches.match(pinKey,{cacheName:NAME})
  const saved=record&&await record.json()
  return saved?.name?.startsWith(OWNER)&&saved.name!==NAME?saved:{ids:[]}
}
function readPins(){
  return pins??=loadPins().catch(error=>{pins=undefined;throw error})
}
async function scopedClients(type='all'){
  const clients=await self.clients.matchAll({includeUncontrolled:true,type})
  return clients.filter(c=>c.url.startsWith(scope)&&!c.url.startsWith(scope+'companion/'))
}
// A worker's own fetch/importScripts uses a different client ID. Persist its
// parent generation before returning the script, including concurrent starts.
function inheritRelease(previous,id,eventClient){
  const write=updatingPins.then(async()=>{
    const live=new Set((await scopedClients()).map(c=>c.id))
    // Keep recent starts that have not yet appeared in matchAll.
    const ids=previous.ids.filter((key,i)=>live.has(key)||i>=previous.ids.length-32)
    if(!ids.includes(id))ids.push(id)
    if(previous.generations)previous.generations[id]=previous.generations[eventClient]
    await (await caches.open(NAME)).put(pinKey,new Response(JSON.stringify({...previous,ids})))
    previous.ids=ids
  })
  updatingPins=write.catch(()=>{})
  return write
}
function previousRelease(){
  return new Promise(resolve=>{
    const channel=new MessageChannel()
    const done=value=>{clearTimeout(timer);channel.port1.close();resolve(value)}
    const timer=setTimeout(()=>done(null),3000)
    channel.port1.onmessage=e=>done(e.data)
    self.registration.active?.postMessage({type:'NKDB_RELEASE'},[channel.port2])
  })
}
async function requestActivation(event){
  if(!self.NKDB_NEXT)return self.skipWaiting()
  const reply=status=>event.ports[0]?.postMessage({status,...release})
  const source=event.source
  if(!source?.id||!source.url.startsWith(scope)||source.frameType==='nested')return reply('invalid')
  const previous=await previousRelease()
  // An older worker cannot attest its release. Leave the new one waiting
  // until the browser has retired all its clients naturally.
  if(!previous?.name?.startsWith(OWNER)||previous.busy)return reply('busy')
  const same=previous.revision===REVISION&&previous.version===release.version
  const {version,revision,edition}=event.data
  if(!(same&&version===undefined)&&
      (version!==release.version||revision!==REVISION||edition!==EDITION))return reply('stale')
  const clients=await scopedClients('window')
  if(!clients.some(c=>c.id===source.id)||clients.some(c=>c.id!==source.id&&c.frameType!=='nested'))
    return reply('busy')
  // A tab can open between the last check and activation. Retain at most
  // one previous cache, even across a service worker process restart.
  if(!same){
    const cache=await caches.open(NAME)
    const assets=previous.assets||(await (await caches.open(previous.name)).keys()).map(key=>key.url)
    const retired=assets.filter(url=>url.startsWith(scope+'assets/')&&!shellURLs.has(url))
    await cache.put(pinKey,new Response(JSON.stringify({name:previous.name,ids:clients.map(c=>c.id),retired})))
    pins=undefined
  }
  await self.skipWaiting()
  reply('accepted')
}
self.addEventListener('message',event=>{
  if(event.data?.type==='NKDB_CURRENT')event.ports[0]?.postMessage({status:'accepted',...release})
  if(event.data?.type==='NKDB_RELEASE')event.waitUntil((async()=>{
    const previous=await readPins()
    const busy=previous.ids.length>0&&(await scopedClients()).some(c=>previous.ids.includes(c.id))
    event.ports[0]?.postMessage({...release,busy,assets:[...shellURLs],...(preview?{generations:previous.generations}:{})})
  })())
  if(event.data?.type==='NKDB_ACTIVATE')event.waitUntil(requestActivation(event))
})
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  const previous=await readPins()
  if(previous.name){
    previous.ids=(await scopedClients()).map(c=>c.id)
    if(preview){
      const inherited=previous.generations||{}
      previous.generations=Object.fromEntries(previous.ids.map(id=>[id,
        inherited[id]?.startsWith(OWNER)?inherited[id]:previous.name]))
    }
    await (await caches.open(NAME)).put(pinKey,new Response(JSON.stringify(previous)))
  }
  const keys=await caches.keys()
  const retained=new Set(Object.values(previous.generations||{}))
  await Promise.all(keys.filter(k=>k.startsWith(OWNER)&&k!==NAME&&k!==previous.name&&!retained.has(k)).map(k=>caches.delete(k)))
  await self.clients.claim()
})()))
async function staticResponse(event,url){
  const previous=await readPins()
  const old=previous.ids.includes(event.clientId)
  const generation=previous.generations?.[event.clientId]||previous.name
  // Only a pinned document may use a path removed in the successor.
  if(!shellURLs.has(url)&&!(old&&(preview||previous.retired?.includes(url))))return fetch(event.request)
  if(old&&['worker','sharedworker'].includes(event.request.destination)){
    if(!event.resultingClientId)return Response.error()
    await inheritRelease(previous,event.resultingClientId,event.clientId)
  }
  const response=await caches.match(url,{cacheName:old?generation:NAME})
  // A missing file must not turn a pinned document into a mixed build.
  if(response)return response
  if(old)return Response.error()
  const digest=integrity?.['./'+url.slice(scope.length)]
  if(!digest)return Response.error()
  return fetch(url,{integrity:digest,redirect:'error',referrerPolicy:'no-referrer'})
}
async function installed(url){
  return (await (await caches.open(NAME)).match(url)) || Response.error()
}
function navigateShell(event,clean){
  // OAuth and project hints stay in the document URL. Never submit them to
  // a static origin or select another registration's offline response.
  const fresh=()=>fetch(clean,{referrerPolicy:'no-referrer'})
  if(!self.NKDB_NEXT)return fresh().catch(()=>installed(clean))
  return staticResponse(event,clean)
}
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (
    u.origin !== location.origin ||
    e.request.method !== 'GET' ||
    u.pathname.includes('/api/') ||
    e.request.headers.has('authorization')
  )
    return;
  if(e.request.mode==='navigate' && u.search &&
     [self.registration.scope,self.registration.scope+'index.html'].includes(u.origin+u.pathname)){
    e.respondWith(navigateShell(e,u.origin+u.pathname))
    return
  }
  u.hash = "";
  // The installed revision is immutable until a complete successor is
  // activated. Explicit version checks carry a query and bypass this set.
  if(self.NKDB_NEXT&&(shellURLs.has(u.href)||(!u.search&&u.href.startsWith(scope+'assets/')))){
    e.respondWith(staticResponse(e,u.href))
    return
  }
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
