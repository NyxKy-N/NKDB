import type {Translate} from './projects'
declare const window:Window & typeof globalThis & {deepdbDesktop?:object,isTauri?:boolean}
declare const DEEPDB_VERSION:string
declare const WS:{t:Translate,saveForUpdate:()=>Promise<()=>boolean>}
declare const __EXAM__:boolean

// Only accept release channels used by NKDB. Stable clients never install a preview.
function newer(value:string,current:string){
  const parse=(v:string)=>v.match(/^(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta|rc)\.(\d+))?$/)
  const a=parse(value),b=parse(current)
  if(!a||!b||(!b[4]&&a[4]))return false
  for(const k of [1,2,3])if(Number(a[k])!==Number(b[k]))return Number(a[k])>Number(b[k])
  const rank=(tag:string)=>['alpha','beta','rc',undefined].indexOf(tag)
  return rank(a[4])>rank(b[4])||a[4]===b[4]&&Number(a[5])>Number(b[5])
}
// Static/Docker deployments publish a numeric version alongside the site.
// Desktop has its own update channel. Never execute a fetched version script.
(() => {
  if (window.deepdbDesktop || window.isTauri || !/^https?:$/.test(location.protocol)) return;
  const { t } = WS;
  const current = DEEPDB_VERSION;
  if(current.includes("-"))return;
  let checking = false, offered = false, later = '', nextCheck = 0;
  async function version() {
    const url = new URL('assets/js/version.js', document.baseURI);
    url.searchParams.set('check', current);
    const r = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw Error('Version check failed');
    const body=await r.text()
    const version=body.match(/^\s*self\.DEEPDB_VERSION\s*=\s*['"](\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?)['"]\s*;/)?.[1]
    const revision=body.match(/self\.NKDB_BUILD='([0-9a-f]{16})';/)?.[1]
    const edition=body.includes("self.NKDB_EDITION='exam';")?'exam':'standard'
    if(version&&revision&&edition===(__EXAM__?'exam':'standard'))return {version,revision,edition}
  }
  type Release=NonNullable<Awaited<ReturnType<typeof version>>>
  const busy=Error('Other tabs open')
  async function activate(next:Release,recheck:()=>void) {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) {
      if(navigator.serviceWorker)throw Error('Missing registration')
      return
    }
    if(reg.scope!==new URL('./',document.baseURI).href)throw Error('Wrong scope')
    await reg.update()
    // A previous attempt can have activated a verified worker but stayed
    // open because a new edit arrived before the final reload check.
    const candidate = reg.waiting || reg.installing || reg.active;
    if (!candidate) throw Error('Missing worker')
    const worker:ServiceWorker = candidate;
    await new Promise<void>((resolve, reject) => {
      let requested=false,accepted=false
      const channel=new MessageChannel()
      const timer = setTimeout(() => done(Error('Update unavailable')), 30000);
      function done(error?:unknown) {
        clearTimeout(timer);
        channel.port1.close()
        worker.removeEventListener('statechange', changed);
        if (error) reject(error); else resolve();
      }
      channel.port1.onmessage=({data})=>{
        if(data?.status==='busy')return done(busy)
        if(data?.status!=='accepted'||data.version!==next.version||data.edition!==next.edition||
           data.revision!==next.revision)return done(Error('Wrong release'))
        accepted=true
        changed()
      }
      function changed() {
        if ((worker.state==='installed'||worker.state==='activated')&&!requested) {
          try{
            recheck()
            requested=true
            worker.postMessage({type:worker.state==='activated'?'NKDB_CURRENT':'NKDB_ACTIVATE',...next},[channel.port2])
          }catch(error){done(error)}
        }
        if (worker.state === 'activated'&&accepted) done();
        if (worker.state === 'redundant') done(Error('Worker replaced'));
      }
      worker.addEventListener('statechange', changed);
      changed();
    });
  }
  function offer(release:Release) {
    const next=release.version
    offered=true;
    const notice = document.createElement('aside');
    notice.className = 'site-update';
    notice.dataset.i18nSkip = '';
    notice.setAttribute('role', 'status');
    const text = document.createElement('span');
    const accept = document.createElement('button');
    const defer = document.createElement('button');
    text.textContent = 'NKDB ' + next + t(' is available.', ' è disponibile.', ' 已可用。');
    accept.textContent = t('Save and update', 'Salva e aggiorna', '保存并更新');
    defer.textContent = t('Later', 'Più tardi', '稍后');
    defer.onclick = () => {
      later = next;
      nextCheck = Date.now() + 15 * 60000;
      notice.remove();
      offered=false;
    };
    accept.onclick = async () => {
      accept.disabled = defer.disabled = true;
      text.textContent = t('Saving…', 'Salvataggio…', '正在保存…');
      const view = document.getElementById('view')!;
      const wasInert = view.inert;
      view.inert = true;
      try {
        const fresh=await version()
        if (fresh?.version!==next||fresh.revision!==release.revision)throw Error('Deployment changed')
        const verify=await WS.saveForUpdate()
        const recheck=()=>{
          if(typeof verify!=='function'||verify()!==true)
            throw Error('Unsaved edits')
        }
        recheck()
        text.textContent = t('Updating…', 'Aggiornamento…', '正在更新…');
        await activate(release,recheck)
        const deployed=await version()
        if(deployed?.version!==next||deployed.revision!==release.revision)throw Error('Deployment changed')
        recheck()
        view.inert = wasInert;
        accept.disabled = defer.disabled = false;
        location.reload();
      } catch (error) {
        view.inert = wasInert;
        accept.disabled = defer.disabled = false;
        text.textContent = error===busy?t('Close other NKDB tabs after saving, then retry.',
          'Salva e chiudi le altre schede NKDB, poi riprova.', '请先保存并关闭其他 NKDB 标签页，再重试。'):t('Save or update failed. Page kept open.',
          'Salvataggio o aggiornamento fallito. Pagina lasciata aperta.', '保存或更新失败，已保留当前页面。');
      }
    };
    notice.append(text, accept, defer);
    document.body.append(notice);
  }
  async function check() {
    if (checking || offered || document.hidden || !navigator.onLine) return;
    checking = true;
    try {
      const next = await version();
      if (next && newer(next.version,current) && !document.hidden && (next.version !== later || Date.now() >= nextCheck)) offer(next);
    } catch { /* Offline operation must remain available. */ }
    finally { checking = false; }
  }
  setInterval(check, 30000);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
  window.addEventListener('pageshow', e => { if (e.persisted) check(); });
})();
