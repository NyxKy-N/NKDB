import type {Translate} from './projects'
declare const window:Window & typeof globalThis & {deepdbDesktop?:object,isTauri?:boolean}
declare const DEEPDB_VERSION:string
declare const WS:{t:Translate,saveForUpdate:()=>Promise<unknown>}
declare const DDB:{room:{active:boolean,checkpoint:()=>Promise<unknown>}}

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
  let checking = false, offered = false, later = '', nextCheck = 0;
  async function version() {
    const url = new URL('assets/js/version.js', document.baseURI);
    url.searchParams.set('check', current);
    const r = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw Error('Version check failed');
    return (await r.text()).match(/^\s*self\.DEEPDB_VERSION\s*=\s*['"](\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?)['"]\s*;/)?.[1];
  }
  async function activate() {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return;
    if (!reg.waiting) await reg.update();
    const candidate = reg.waiting || reg.installing;
    if (!candidate) return;
    const worker:ServiceWorker = candidate;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => done(false), 30000);
      function done(ok:boolean) {
        clearTimeout(timer);
        worker.removeEventListener('statechange', changed);
        if (ok) resolve(); else reject(Error('Update unavailable'));
      }
      function changed() {
        if (worker.state === 'installed') worker.postMessage({ type: 'NKDB_ACTIVATE' });
        if (worker.state === 'activated') done(true);
        if (worker.state === 'redundant') done(false);
      }
      worker.addEventListener('statechange', changed);
      changed();
    });
  }
  function offer(next:string) {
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
        if (await version() !== next) throw Error('Deployment changed');
        await WS.saveForUpdate();
        text.textContent = t('Updating…', 'Aggiornamento…', '正在更新…');
        await activate();
        if (DDB.room.active) await DDB.room.checkpoint();
        view.inert = wasInert;
        accept.disabled = defer.disabled = false;
        location.reload();
      } catch {
        view.inert = wasInert;
        accept.disabled = defer.disabled = false;
        text.textContent = t('Save or update failed. Page kept open.',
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
      if (next && newer(next,current) && !document.hidden && (next !== later || Date.now() >= nextCheck)) offer(next);
    } catch { /* Offline operation must remain available. */ }
    finally { checking = false; }
  }
  setInterval(check, 30000);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
  window.addEventListener('pageshow', e => { if (e.persisted) check(); });
})();
