import {routeLoading} from './route-loading'
import {changeLocale} from './locale-motion'
import {installSharedView,sharedView,leaveView,restoreView,transitionRoute} from './shared-view'
import type {Translate} from './projects'
import type {createRouter} from './router'
import {workspaceTour,replayTour} from './workspace-tour'
import {cookieDrawer} from './cookie-preferences'
import {welcome} from './welcome'
import {mountLanding,releaseLanding} from './landing'
import {infoMotion} from './info-motion'
import {desktopUpdates} from './desktop-update'
type Route=ReturnType<ReturnType<typeof createRouter>['parseRoute']>
type UpdateResult={ok:boolean,message?:string}
type Updater={
  info():Promise<{appVersion:string,updatesSupported:boolean}>
  check():Promise<UpdateResult>
  download():Promise<UpdateResult>
  install():void
  onEvent(fn:(event:{type:string,version?:string,percent?:number,message?:string})=>void):()=>void
}
type Tool={mount:(box:HTMLElement,options:{mode:'full'})=>unknown}
type Shell=Window & typeof globalThis & {
  DDB:{
    tools:Record<string,Tool>,util:{esc(s:string):string}
    ui:{toast(s:string,k:string):void,modal(o:{body:string,title:string,origin:Element|null,actions:{label:string,primary:boolean,onClick:(close:()=>void)=>void}[]}):HTMLElement}
    room:{route(s:string):void,decorate(k:string,root:HTMLElement):void}
    sqlUnlocked():boolean,setSqlUnlocked(v:boolean):void
  }
  DDB_BOOT:{ACCENTS:{id:string,hex:string}[],readAccent():string,applyAccent(id:string,e?:Event):void}
  DDB_I18N?:{lang:'en'|'zh'|'it',setLang(v:string):void,retranslate(el:Element):void,flush?():void}
  deepdbDesktop?:{update?:Updater}
  NKDB_EDITION?:string
  createNkRouter:typeof createRouter
  nkScreen(view:HTMLElement,key:string,setup:(box:HTMLElement)=>unknown):HTMLElement|undefined
  nkDecorateTool(box:HTMLElement,key:string):void
  mountChangelog(el:HTMLElement,from:string):void
}
declare const __EXAM__:boolean,DEEPDB_VERSION:string,window:Shell
declare const WS:{modules:Record<string,()=>string>,id:string,t:Translate,json:(k:string,v:boolean)=>boolean,mountPreferences:(el:HTMLElement)=>void}
  const DDB = window.DDB;
  const ui = DDB.ui;

  const view = document.getElementById('view')!;

  const nav = document.getElementById('appNav');


  const {parseRoute,activate,routeReady,ensureRoute,loadStudio,loadRecovery,retry}=window.createNkRouter(WS.modules);

  /* ---------------- 界面（单一浅色主题） ---------------- */
  /* ---------------- 强调色（实现见 boot.js） ---------------- */
  const {ACCENTS,readAccent,applyAccent}=window.DDB_BOOT

  /* ---------------- 桌面版：检查更新 ---------------- */
  const nativeUpdates=desktopUpdates(WS.t)
  function desktopUpdateLabels() {
    var lang = (window.DDB_I18N && window.DDB_I18N.lang) || 'en';
    var table = {
      en: {
        label: 'Updates', current: 'Current version', check: 'Check for updates',
        checking: 'Checking for updates…', latest: 'You are on the latest version.',
        found: 'Update available: ', download: 'Download update',
        downloading: 'Downloading update', ready: 'Update downloaded. Restart to install it.',
        install: 'Restart and install', restarting: 'Restarting to install…',
        unavailable: 'In-app updates are not available in this build.',
        failed: 'Update failed: '
      },
      zh: {
        label: '更新', current: '当前版本', check: '检查更新',
        checking: '正在检查更新…', latest: '当前已是最新版本。',
        found: '发现新版本：', download: '下载更新',
        downloading: '正在下载更新', ready: '更新已下载，重启即可安装。',
        install: '重启并安装', restarting: '正在重启并安装…',
        unavailable: '此版本不支持应用内更新。', failed: '更新失败：'
      },
      it: {
        label: 'Aggiornamenti', current: 'Versione attuale', check: 'Controlla aggiornamenti',
        checking: 'Controllo aggiornamenti…', latest: "Hai già l'ultima versione.",
        found: 'Aggiornamento disponibile: ', download: 'Scarica aggiornamento',
        downloading: 'Download in corso', ready: 'Aggiornamento scaricato. Riavvia per installarlo.',
        install: 'Riavvia e installa', restarting: 'Riavvio per installare…',
        unavailable: 'Aggiornamenti non disponibili in questa build.', failed: 'Aggiornamento non riuscito: '
      }
    };
    return table[lang] || table.en;
  }

  function desktopUpdateMarkup() {
    if(nativeUpdates)return '<div class="set-block set-update" data-native-updates data-i18n-skip></div>'
    const desk = window.deepdbDesktop;
    if (!desk || !desk.update) return '';
    var L = desktopUpdateLabels();
    return '<div class="set-block set-update">' +
      '<div class="set-label">' + L.label + '</div>' +
      '<div class="upd-line"><span class="upd-version">' + L.current + ' <b data-upd-version>—</b></span>' +
      '<button type="button" class="btn btn--sm" data-upd-check>' + L.check + '</button></div>' +
      '<div class="upd-note" data-upd-note role="status" aria-live="polite"></div>' +
      '<div class="upd-bar" data-upd-bar hidden><i data-upd-fill></i></div>' +
      '<div class="upd-actions" data-upd-actions hidden>' +
      '<button type="button" class="btn btn--sm" data-upd-download>' + L.download + '</button>' +
      '<button type="button" class="btn btn--sm btn--primary" data-upd-install hidden>' + L.install + '</button>' +
      '</div></div>';
  }

  function wireDesktopUpdate(m:HTMLElement) {
    if(nativeUpdates){
      nativeUpdates(m.querySelector<HTMLElement>('[data-native-updates]')!)
      return
    }
    const desk = window.deepdbDesktop;
    if (!desk?.update)return;
    const updater=desk.update;
    var L = desktopUpdateLabels();
    var versionEl = m.querySelector<HTMLButtonElement>('[data-upd-version]');
    var noteEl = m.querySelector<HTMLButtonElement>('[data-upd-note]');
    var checkBtn = m.querySelector<HTMLButtonElement>('[data-upd-check]');
    var downloadBtn = m.querySelector<HTMLButtonElement>('[data-upd-download]');
    var installBtn = m.querySelector<HTMLButtonElement>('[data-upd-install]');
    var actionsEl = m.querySelector<HTMLButtonElement>('[data-upd-actions]');
    var barEl = m.querySelector<HTMLButtonElement>('[data-upd-bar]');
    var fillEl = m.querySelector<HTMLButtonElement>('[data-upd-fill]');
    function setNote(text:string) { if (noteEl) noteEl.textContent = text || ''; }
    function setBusy(busy:boolean) {
      if (checkBtn) checkBtn.disabled = !!busy;
      if (downloadBtn) downloadBtn.disabled = !!busy;
    }
    function failed(reason?:string){
      setBusy(false)
      if(barEl)barEl.hidden=true
      if(fillEl)fillEl.style.width='0%'
      if(installBtn)installBtn.disabled=false
      if(downloadBtn&&installBtn?.hidden)downloadBtn.hidden=false
      setNote(reason==='updates-unavailable'?L.unavailable:L.failed+(reason||''))
    }
    updater.info().then(function (info) {
      if (versionEl) versionEl.textContent = 'v' + ((info && info.appVersion) || '—');
      if (info && info.updatesSupported === false) {
        setNote(L.unavailable);
        if (checkBtn) checkBtn.hidden = true;
      }
    }).catch(()=>failed());
    var off = updater.onEvent(function (ev) {
      if (!ev || !ev.type) return;
      if (ev.type === 'checking') setNote(L.checking);
      else if (ev.type === 'none') { setBusy(false); if(actionsEl)actionsEl.hidden=true;setNote(L.latest); }
      else if (ev.type === 'available') {
        setBusy(false);
        setNote(L.found + 'v' + ev.version);
        if (actionsEl) actionsEl.hidden = false;
        if (downloadBtn) downloadBtn.hidden = false;
        if (installBtn) installBtn.hidden = true;
      } else if (ev.type === 'progress') {
        var pct = Math.max(0, Math.min(100, Number(ev.percent) || 0));
        if (barEl) barEl.hidden = false;
        if (fillEl) fillEl.style.width = pct.toFixed(1) + '%';
        setNote(L.downloading + ' ' + pct.toFixed(0) + '%');
      } else if (ev.type === 'downloaded') {
        setBusy(false)
        if (barEl) barEl.hidden = true;
        if (actionsEl) actionsEl.hidden = false;
        if (downloadBtn) downloadBtn.hidden = true;
        if (installBtn) installBtn.hidden = false;
        setNote(L.ready);
      } else if (ev.type === 'error') {
        failed(ev.message)
      }
    });
    var cleanupTimer = setInterval(function () {
      if (!document.body.contains(m)) {
        clearInterval(cleanupTimer);
        if (typeof off === 'function') off();
      }
    }, 700);
    if (checkBtn) checkBtn.addEventListener('click', function () {
      setBusy(true);
      setNote(L.checking);
      updater.check().then(function (res) {
        setBusy(false);
        if (res && res.ok === false) {
          setNote(res.message === 'updates-unavailable' ? L.unavailable : L.failed + (res.message || ''));
        }
      }).catch(()=>failed());
    });
    if (downloadBtn) downloadBtn.addEventListener('click', function () {
      setBusy(true)
      downloadBtn!.hidden = true;
      setNote(L.downloading);
      updater.download().then(function (res) {
        if (res && res.ok === false) {
          failed(res.message)
        }
      }).catch(()=>failed());
    });
    if (installBtn) installBtn.addEventListener('click', function () {
      setNote(L.restarting);
      installBtn!.disabled=true
      Promise.resolve().then(()=>updater.install()).catch(()=>failed())
    });
  }

  /* ---------------- 设置弹窗 ---------------- */
  function openSettings(invoker:Element) {
    const m = ui.modal({
      title: '设置',
      origin: invoker || (document.getElementById('settingsBtn') || null),
      body: desktopUpdateMarkup() + [
        '<div class="set-block"><div class="set-label">强调色</div><div class="swatches" role="group" aria-label="accent">' +
        ACCENTS.map(function (a) {
          const on = a.id === readAccent();
          return '<button type="button" class="swatch' + (on ? ' active' : '') + '" data-set-accent="' + a.id + '" style="--sw:' + a.hex + '" aria-label="' + a.id + '" aria-pressed="' + (on ? 'true' : 'false') + '"><span></span></button>';
        }).join('') +
        '</div></div>'
      ].join('') + '<div class="workspace-prefs" data-i18n-skip></div>',
      actions: [{ label: '完成', primary: true, onClick: function (close) { close(); } }]
    });
    m.addEventListener('click', function (e) {
      if((e.target as Element).closest('[data-workspace-tour]')){
        document.addEventListener('ddb:modal-close',()=>{
          if(location.hash==='#/tools/projects')workspaceTour(WS.t,true)
          else{
            replayTour()
            location.hash='#/tools/projects'
          }
        },{once:true})
        m.querySelector<HTMLButtonElement>('[data-close]')?.click()
        return
      }
      const ab = (e.target as Element).closest('[data-set-accent]');
      if (ab) {
        const nextAccent = ab.getAttribute('data-set-accent')!;
        applyAccent(nextAccent, e);
        m.querySelectorAll('[data-set-accent]').forEach(function (b) {
          const on = b.getAttribute('data-set-accent') === nextAccent;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        return;
      }
    });
    wireDesktopUpdate(m);
    const area=m.querySelector<HTMLElement>('.workspace-prefs')!;
    function mountSettings(){
      area.replaceChildren();
      loadStudio().then(() => {
        if (m.isConnected&&!m.closest('[inert]')){WS.mountPreferences(area);window.nkMotion?.enter(area,'panel')}
      }).catch(() => {
        if(!m.isConnected)return;
        DDB.ui.toast(WS.t('Could not load preferences','Impossibile caricare le preferenze','无法加载偏好设置'),'err');
        retry(area,WS.t('Retry','Riprova','重试'),mountSettings);
      });
    }
    mountSettings();
  }

  /* ---------------- 首页 ---------------- */

  function syncPillActive(route:Route) {
    const pill = document.querySelector('.app-header .header-right [data-nav-pill]');
    if (!pill) return;
    const projects=pill.querySelector('[data-nav-projects]')
    if(projects)projects.textContent=({it:'Progetti',zh:'项目中心',en:'Projects'})[window.DDB_I18N?.lang||'en']
    const navKey = route && route.nav;
    Array.prototype.forEach.call(pill.querySelectorAll('a.ddq-tool'), function (a:Element) {
      const m = /#\/tools\/([a-z]+)/.exec(a.getAttribute('href') || '');
      const active=!!(m&&navKey&&m[1]===navKey)
      a.classList.toggle('is-active',active)
      if(active)a.setAttribute('aria-current','page')
      else a.removeAttribute('aria-current')
    });
  }

  function setActiveNav(route:Route) {
    if (!nav) return;
    nav.querySelectorAll('a[data-nav]').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-nav') === route.nav);
    });
    syncPillActive(route);
  }
  let disposeCookies:()=>void=()=>{}
  const language=()=>window.DDB_I18N?.lang??'en'
  let unmountLanding:(()=>void)|null = null;

  /* ---------------- 按路由懒加载工具脚本 ---------------- */
  if (WS.json('dav-active-'+WS.id,false)||sessionStorage.getItem('nkdb:private:'+WS.id)) loadRecovery().catch(()=>{});

  function showHome() {
    if(location.hash==='#/classic')history.replaceState(history.state,'','#/')

    welcome(()=>window.DDB_I18N?.lang??'en')
    unmountLanding=mountLanding(view,{
      language,
      change:lang=>window.DDB_I18N?.setLang(lang),
      preload:path=>ensureRoute(parseRoute(path)),
      prepare(path){
        const target=parseRoute(path)
        loadInfo(target)
        // Retain the landing overlay while the actual target page mounts.
        const leave=unmountLanding
        unmountLanding=null
        try{
          // Use the final workspace styles even while inert. Only the landing
          // portal should animate the already visible workspace into place.
          window.nkMotion?.prepare(target.key)
          applyRouteDom(target,true)
        }
        finally{unmountLanding=leave}
      },
      enter(path){
        const target=parseRoute(path)
        unmountLanding?.()
        unmountLanding=null
        history.pushState(target.key==='changelog'?{nkLogFrom:'home'}:null,'',path==='#/tools/settings'?'#/tools/projects':path)

        dispatchEvent(new Event('nk:route-ready'))
        prevRouteKey=target.key
        window.nkMotion?.route(target.key,{entered:true})
        installSharedView(window.nkMotion?.signal())
        if(target.key==='changelog')infoMotion(view,window.nkMotion?.signal())
        view.focus({preventScroll:true})
        if(path==='#/tools/settings'){
          const trigger=view.querySelector('.nk-project-menu summary')
          if(trigger)openSettings(trigger)
        }
        workspaceTour(WS.t)
      }
    })
    disposeCookies=cookieDrawer(WS.t,language)
  }

  function ensureHeaderMenu() {
    const right = document.querySelector('.app-header .header-right');
    if (!right) return;
    if (right.querySelector('[data-nav-pill]')) return;
    right.innerHTML =
      '<div class="dd-nav-pill" data-nav-pill>' +
      '<details class="nk-language"><summary class="nk-lang-key" data-i18n-skip aria-label="EN · Language">EN</summary>'+
      '<div class="dd-lang" data-i18n-skip><button type="button" lang="en" data-set-lang="en">English</button><button type="button" lang="it" data-set-lang="it">Italiano</button><button type="button" lang="zh" data-set-lang="zh">简体中文</button></div></details>'+
      '<details class="nk-navigation"><summary class="dd-menu-btn" data-menu-trigger><span>Menu</span><i class="dd-dots"><b></b><b></b></i></summary>'+
      '<nav class="nk-nav-options"><a class="ddq" href="#/tools/projects"><span data-nav-projects data-i18n-skip>Projects</span></a>'+
      (__EXAM__?'':'<a class="ddq" href="#/account" data-device-account data-i18n-skip>Account</a>')+
      ['designER','translatER','noER','designQT'].map((name,i)=>'<a class="ddq ddq-tool" href="#/tools/'+['er','translater','noer','ra'][i]+'"><span>'+name+'</span></a>').join('')+
      '<button type="button" class="ddq" data-hdr-settings><span>Settings</span></button><a class="ddq" href="#/changelog"><span data-nav-log data-i18n-skip>Changelog</span></a></nav></details></div>'
    const pill=right.querySelector<HTMLElement>('[data-nav-pill]')!
    pill.querySelector('[data-hdr-settings]')?.addEventListener('click',()=>openSettings(pill.querySelector('[data-menu-trigger]')!))
    if (window.DDB_I18N && window.DDB_I18N.retranslate) window.DDB_I18N.retranslate(pill);
    syncPillActive(parseRoute());
  }

  // Loading and retry controls must work even when the React chunk is offline.
  function routeMessage(message:string,failed=false){
    if(!failed){
      const route=parseRoute()
      if(route.key!=='home')view.replaceChildren(routeLoading(route.key,message))
      return
    }
    const banner=document.createElement('div')
    banner.className='home'
    const text=document.createElement('div')
    text.className='err-note'
    banner.append(text)
    text.setAttribute('role','alert')
    text.textContent=message
    view.replaceChildren(banner)
    retry(text,WS.t('Retry','Riprova','重试'),render)
  }

  function showTool(route:Route) {
    function setupScreen(box:HTMLElement) {
      const tool = DDB.tools[route.key];
      if (!tool?.mount)throw Error('Missing tool')
      const cleanup=tool.mount(box, { mode: 'full' });
      try {
        window.nkDecorateTool(box,route.key);
        DDB.room.decorate(route.key,box);
        return cleanup;
      } catch (err) {
        if(typeof cleanup==='function')cleanup()
        throw err
      }
    }
    let existing:HTMLElement|undefined
    try{existing=window.nkScreen(view,route.key,setupScreen)}
    catch{
      console.error('[NKDB] mount failed',route.key)
      routeMessage(WS.t('Could not start this tool. Try again.','Impossibile avviare lo strumento. Riprova.','工具初始化失败，请重试。'),true)
      return
    }
    if(existing){
      const box=existing;
      if (WS.modules[route.key]) box.dispatchEvent(new Event('ws:refresh'));
      if (route.key === 'er') box.dispatchEvent(new Event('ddb:invite'));
    }
    DDB.room.route(route.key);
    view.classList.add('view--tool');
    window.DDB_I18N?.flush?.()
    if (route.key !== 'er') window.scrollTo(0, 0);
    window.dispatchEvent(new Event('resize'));
  }

  let prevRouteKey:string|null = null;
  let logFrom='projects'
  let enterTimer=0;

  let revision = 0;
  function loadInfo(route:Route){
    if (route.key==='changelog' && !document.getElementById('info-css')) {
      const css=document.createElement('link')
      css.id='info-css';css.rel='stylesheet';css.href='assets/css/info.css';document.head.append(css)
    }
  }
  function render() {
    if(location.hash==='#/tools/tour'){
      history.replaceState(history.state,'','#/tools/projects')
      replayTour()
    }
    if(/^#\/?about\/?$/.test(location.hash))history.replaceState(history.state,'','#/changelog')
    const ticket = ++revision;
    view.style.viewTransitionName = '';
    const route = parseRoute();
    const current=()=>ticket===revision&&parseRoute()===route
    const commit=()=>{
      if(!current())return
      if(!__EXAM__&&(route.key==='account'||route.key==='devices')&&
        (window as Window&{nkRedirectSignedOut?:(page:string)=>boolean}).nkRedirectSignedOut?.(route.key))return
      transitionRoute(prevRouteKey,route.key,()=>current()?renderNow():undefined)
    }
    const enter=()=>{if(current())activate(route,commit)}
    loadInfo(route)
    if (!routeReady(route)||route.key!=='home'&&!window.nkMotion&&document.documentElement.dataset.roomStatic!=='1') {
      if(!view.firstElementChild||view.firstElementChild.classList.contains('router-loading'))routeMessage(WS.t('Loading…','Caricamento…','加载中…'))
      ensureRoute(route).then(enter, function () {
        if (ticket !== revision) return;
        console.error('[NKDB] route load failed',route.key);
        routeMessage(WS.t('Could not load the page. Try again.','Impossibile caricare la pagina. Riprova.','页面加载失败，请重试。'),true)
      });
      return;
    }
    enter();
  }

  function applyRouteDom(route:Route,behindLanding=false) {
    disposeCookies()
    if (unmountLanding) { try { unmountLanding(); } catch (e) {} unmountLanding = null; }
    if(!behindLanding&&route.key!=='home')releaseLanding(view)
    document.body.setAttribute('data-route', route.key);
    document.body.classList.add('dd-ed');

    document.title = route.title + (window.NKDB_EDITION==='exam' ? ' · '+WS.t('NKDB Exam Edition','NKDB Edizione Esame','NKDB 考试版') : '');
    setActiveNav(route);
    const accountTab=!__EXAM__&&['account','devices'].includes(route.key)
    const accountHost=accountTab?view.querySelector<HTMLElement>('.nk-account:is([data-page=account],[data-page=devices])'):null
    if(!accountHost)view.replaceChildren()
    // Focusing and resetting scroll may force synchronous layout. Do it while
    // the workspace is empty, before inserting a potentially huge ER graph.
    if (route.key === 'er') {
      window.scrollTo(0, 0);
      routeFocus(route);
    }
    if (route.key === 'home') showHome();

    else if (route.key === 'changelog') {
      // Remember the committed route per history entry. A version link
      // inherits its parent log's origin, even across reload and traversal.
      // The landing portal prepares the view before pushing its own entry.
      const saved=history.state?.nkLogFrom
      const previous=prevRouteKey==='changelog'?logFrom:prevRouteKey
      const source=behindLanding?'home':saved??previous
      logFrom=typeof source==='string'&&['home','projects','report','er','translater','noer','ra'].includes(source)?source:'projects'
      if(!behindLanding&&saved!==logFrom)history.replaceState({...history.state,nkLogFrom:logFrom},'')
      window.mountChangelog(view,logFrom)
    }
    else if(!__EXAM__&&['login','account','devices'].includes(route.key)){
      const page=accountHost??document.createElement('section')
      if(!accountHost){
        page.className='nk-account'
        const source=prevRouteKey==='changelog'?'#/changelog':
          prevRouteKey&&['projects','report','er','translater','noer','ra'].includes(prevRouteKey)?'#/tools/'+prevRouteKey:undefined
        const back=source??history.state?.nkAccountFrom
        page.dataset.back=/^#\/(?:changelog|tools\/(?:projects|report|er|translater|noer|ra))$/.test(back)?back:'#/tools/projects'
        page.append(routeLoading(route.key,WS.t('Loading…','Caricamento…','加载中…')))
        view.append(page)
      }
      history.replaceState({...history.state,nkAccountFrom:page.dataset.back},'')
      window.dispatchEvent(new CustomEvent('nk:account-page',{detail:page}))
    }
    else showTool(route);
    ensureHeaderMenu();

    syncLangChips();

    syncMeta();
  }

  // Programmatic focus during startup should not draw a keyboard ring.
  let keyRoute=false
  document.addEventListener('keydown',()=>{
    keyRoute=true
    view.removeAttribute('data-pointing')
  },true)
  document.addEventListener('pointerdown',()=>{
    keyRoute=false
    if(document.body.dataset.route!=='home')view.toggleAttribute('data-pointing',true)
  },true)
  function routeFocus(route:Route) {
    if (!route || route.key === 'home' || !prevRouteKey || prevRouteKey === route.key) return;
    if (!view) return;
    view.toggleAttribute('data-key-route',keyRoute)
    if (!view.hasAttribute('tabindex')) view.setAttribute('tabindex', '-1');
    try { view.focus({ preventScroll: true }); } catch (err) {}
  }

  function renderNow() {
    const route = parseRoute()
    const noMotion=document.documentElement.dataset.motion==='off'
    const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches
    const motion=window.nkMotion
    if(route.key!=='home'&&unmountLanding){unmountLanding();unmountLanding=null}
    if(prevRouteKey==='projects'||prevRouteKey==='report')
      view.querySelector('.view-tool')?.dispatchEvent(new Event('ws:before-detach'))
    leaveView(prevRouteKey,route.key)
    motion?.before()
    if(route.key==='home')motion?.route('home')
    else motion?.prepare(route.key)
    applyRouteDom(route);
    let ready:Promise<void>|undefined
    if(route.key!=='home'){
      motion?.route(route.key)
      ready=installSharedView(motion?.signal())
      if(route.key==='changelog')infoMotion(view,motion?.signal())
    }
    if (!motion&&!noMotion && !reduceMotion) {
      if (route.key !== 'er' || view.classList.contains('is-entering')) {
        view.classList.remove('is-entering');
        void view.offsetWidth;
      }
      view.classList.add('is-entering');
      window.clearTimeout(enterTimer);
      enterTimer = window.setTimeout(function () {
        view.classList.remove('is-entering');
      }, 240);
    }
    if (route.key !== 'er') routeFocus(route);
    restoreView(route.key)
    const change=sharedView(route.key,prevRouteKey===null)
    if(change&&ready)change.ready=ready
    prevRouteKey = route.key;
    dispatchEvent(new Event('nk:route-ready'))
    workspaceTour(WS.t)
    return change
  }


  const settingsBtn = document.getElementById('settingsBtn');
  if (settingsBtn) settingsBtn.addEventListener('click', function () { openSettings(settingsBtn); });
  document.addEventListener('pointerdown',e=>{
    if(window.nkMotion?.signal())return
    const r=document.body.dataset.route
    if(r!=='projects'&&r!=='report'&&r!=='changelog')return
    for(const menu of view.querySelectorAll<HTMLDetailsElement>('.nk-export[open],.nk-project-menu[open]')){
      if(!menu.contains(e.target as Node))menu.open=false
    }
  },true)

  view.addEventListener('click',e=>{
    if(!(e.target instanceof Element)||!e.target.closest('[data-project-settings]'))return
    const trigger=view.querySelector('.nk-project-menu summary')
    if(trigger)openSettings(trigger)
  })

  /* language switch (home capsule + workspace header): one shared control */
  function syncLangChips() {
    if(!__EXAM__)for(const link of document.querySelectorAll('[data-device-account]')){
      link.textContent=WS.t('Account','Account','账号')
      if(/^(account|devices|login)$/.test(parseRoute().key))link.setAttribute('aria-current','page')
      else link.removeAttribute('aria-current')
    }
    const log=view.ownerDocument.querySelector('[data-nav-log]')
    if(log)log.textContent=WS.t('Changelog','Cronologia versioni','更新日志')
    const cur = (window.DDB_I18N && window.DDB_I18N.lang) || 'en';
    const key=document.querySelector<HTMLElement>('.nk-lang-key')
    if(key){
      key.textContent=cur==='zh'?'中':cur.toUpperCase()
      key.setAttribute('aria-label',key.textContent+' · '+WS.t('Language','Lingua','语言'))
    }
    Array.prototype.forEach.call(document.querySelectorAll('.dd-lang [data-set-lang]'), function (b:Element) {
      b.setAttribute('aria-pressed', b.getAttribute('data-set-lang') === cur ? 'true' : 'false');
    });
  }
  document.addEventListener('click', function (e) {
    const t = e.target instanceof Element ? (e.target as Element).closest('[data-set-lang]') : null;
    if (!t) return;
    if (t.closest('.modal-card, .settings-panel')) return; /* settings panel owns its own buttons */
    e.preventDefault();
    e.stopPropagation();
    const next=t.getAttribute('data-set-lang')!
    changeLocale(document,()=>window.DDB_I18N?.setLang(next),window.DDB_I18N?.lang===next)
  });
  window.addEventListener('ddb:lang', () => {
    syncLangChips();

    view.querySelector('.release-page')?.dispatchEvent(new Event('localize'));
  });

  const PAGE_DESC = {
    zh: 'NKDB 数据库设计工具集：ER 图、关系模式、JSON Schema 与关系代数，纯静态、离线可用。',
    en: 'NKDB — database design tools in the browser. ER diagrams, logical schemas, JSON Schema and relational algebra, offline.',
    it: 'NKDB — strumenti di progettazione di database nel browser. Diagrammi ER, schemi logici, JSON Schema e algebra relazionale, offline.'
  };
  function syncMeta() {
    const lang = (window.DDB_I18N && window.DDB_I18N.lang) || 'zh';
    const d = document.querySelector('meta[name="description"]');
    if (d) d.setAttribute('content', PAGE_DESC[lang] || PAGE_DESC.en);
  }
  window.addEventListener('ddb:lang', syncMeta);

  applyAccent(readAccent());
  window.addEventListener('hashchange', (e) => {
    if(e.newURL&&e.newURL!==location.href)return
    render();
  });
  if (!location.hash) history.replaceState(null,'','#/');
  render();


  if(!__EXAM__){
  document.addEventListener('click', function(e) {
    if (!DDB.sqlUnlocked() && (e.target as Element).closest?.('[data-act="sample"],[data-tr="sample"],[data-act="gen"],[data-tab="expr"],[data-act="copy-expr"],[data-act="export-expr"]')) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  (function wireAuthorEasterEgg() {
    let taps = 0;
    let lastTap = 0;
    document.addEventListener('click', function (e) {
      const av = e.target instanceof Element ? (e.target as Element).closest('[data-author-avatar]') : null;
      if (!av) { taps = 0; return; }
      const now = Date.now();
      taps = (now - lastTap <= 900) ? taps + 1 : 1;
      lastTap = now;
      if (taps < 3) return;
      taps = 0;
      const next = !(DDB.sqlUnlocked && DDB.sqlUnlocked());
      if (DDB.setSqlUnlocked) DDB.setSqlUnlocked(next);
      const reduce = document.documentElement.getAttribute('data-motion') === 'off' ||
        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (!reduce && av.animate && window.nkMotion?.enabled('decoration')) {
        window.nkMotion.track(av.animate(
          [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
          { duration: window.nkMotion.ms(240), easing: 'cubic-bezier(.22,1,.36,1)' }
        ));
      }
    });
  })();
  }
