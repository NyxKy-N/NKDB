import type {Translate} from './projects'
import type {createRouter} from './router'
import {bindFileMenus} from './file-menus'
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
  DDB_HOMEALT?:{html():string,mount(el:HTMLElement):()=>void}
  DDB_I18N?:{lang:'en'|'zh'|'it',setLang(v:string):void,retranslate(el:Element):void}
  deepdbDesktop?:{update?:Updater}
  NKDB_EDITION?:string
  createNkRouter:typeof createRouter
  nkScreen(view:HTMLElement,key:string,setup:(box:HTMLElement)=>unknown):void
  nkDecorateTool(box:HTMLElement,key:string):void
  mountChangelog(el:HTMLElement):void
}
declare const __EXAM__:boolean,DEEPDB_VERSION:string,window:Shell
declare const WS:{modules:Record<string,()=>string>,id:string,t:Translate,json:(k:string,v:boolean)=>boolean,mountPreferences:(el:HTMLElement)=>void}
  const DDB = window.DDB;
  const util = DDB.util;
  const ui = DDB.ui;

  const view = document.getElementById('view')!;
  const nav = document.getElementById('appNav');


  const {parseRoute,routeReady,ensureRoute,loadStudio,loadRecovery,retry}=window.createNkRouter(WS.modules);

  /* ---------------- 界面（单一浅色主题） ---------------- */
  /* ---------------- 强调色（实现见 boot.js） ---------------- */
  const {ACCENTS,readAccent,applyAccent}=window.DDB_BOOT
  const MOTION_KEY='designerdb:v1:motion'
  /* ---------------- 桌面版：检查更新 ---------------- */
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
    updater.info().then(function (info) {
      if (versionEl) versionEl.textContent = 'v' + ((info && info.appVersion) || '—');
      if (info && info.updatesSupported === false) {
        setNote(L.unavailable);
        if (checkBtn) checkBtn.hidden = true;
      }
    }).catch(function () { });
    var off = updater.onEvent(function (ev) {
      if (!ev || !ev.type) return;
      if (ev.type === 'checking') setNote(L.checking);
      else if (ev.type === 'none') { setBusy(false); setNote(L.latest); }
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
        if (barEl) barEl.hidden = true;
        if (actionsEl) actionsEl.hidden = false;
        if (downloadBtn) downloadBtn.hidden = true;
        if (installBtn) installBtn.hidden = false;
        setNote(L.ready);
      } else if (ev.type === 'error') {
        setBusy(false);
        setNote(L.failed + (ev.message || ''));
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
      }).catch(function () { setBusy(false); });
    });
    if (downloadBtn) downloadBtn.addEventListener('click', function () {
      downloadBtn!.hidden = true;
      setNote(L.downloading);
      updater.download().then(function (res) {
        if (res && res.ok === false) {
          setBusy(false);
          setNote(L.failed + (res.message || ''));
        }
      }).catch(function () { });
    });
    if (installBtn) installBtn.addEventListener('click', function () {
      setNote(L.restarting);
      updater.install();
    });
  }

  /* ---------------- 设置弹窗 ---------------- */
  function openSettings(invoker:Element) {
    const motion = document.documentElement.getAttribute('data-motion') === 'off' ? 'off' : 'on';
    const seg = function (name:string, items:{id:string,label:string}[], cur:string) {
      return '<div class="seg seg--wide" role="group" aria-label="' + name + '">' + items.map(function (it) {
        return '<button type="button" data-set-' + name + '="' + it.id + '" class="' + (it.id === cur ? 'active' : '') + '" aria-pressed="' + (it.id === cur ? 'true' : 'false') + '">' + it.label + '</button>';
      }).join('') + '</div>';
    };
    const m = ui.modal({
      title: '设置',
      origin: invoker || (document.getElementById('settingsBtn') || null),
      body: desktopUpdateMarkup() + [
        '<div class="set-block"><div class="set-label">动画</div>' + seg('motion', [{ id: 'on', label: 'ON' }, { id: 'off', label: 'OFF' }], motion) + '</div>',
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
      const mb2 = (e.target as Element).closest('[data-set-motion]');
      if (mb2) {
        const next = mb2.getAttribute('data-set-motion')!;
        document.documentElement.setAttribute('data-motion', next);
        try { localStorage.setItem(MOTION_KEY, next); } catch (err) { }
        m.querySelectorAll('[data-set-motion]').forEach(function (b) {
          const on = b.getAttribute('data-set-motion') === next;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        return;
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
        if (m.isConnected) WS.mountPreferences(area);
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
    const navKey = route && route.nav;
    Array.prototype.forEach.call(pill.querySelectorAll('a.ddq-tool'), function (a:Element) {
      const m = /#\/tools\/([a-z]+)/.exec(a.getAttribute('href') || '');
      a.classList.toggle('is-active', !!(m && navKey && m[1] === navKey));
    });
  }

  function setActiveNav(route:Route) {
    if (!nav) return;
    nav.querySelectorAll('a[data-nav]').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-nav') === route.nav);
    });
    syncPillActive(route);
  }
  let altUnmount:(()=>void)|null = null;

  /* ---------------- 按路由懒加载工具脚本 ---------------- */
  if (WS.json('dav-active-'+WS.id,false)||sessionStorage.getItem('nkdb:private:'+WS.id)) loadRecovery().catch(()=>{});

  function showHome() {
    if (!window.DDB_HOMEALT) {
      view.innerHTML = '<div class="home"><div class="err-note">Home page failed to load.</div></div>';
      return;
    }
    view.innerHTML = window.DDB_HOMEALT.html();
    view.classList.remove('view--tool');
    view.classList.add('view--althome');
    if (altUnmount) { try { altUnmount(); } catch (e) {} altUnmount = null; }
    altUnmount = window.DDB_HOMEALT.mount(view);
  }


  /* ---------------- About page ---------------- */
  function showAbout() {
    const t = WS.t;
    const repo = 'https://github.com/NyxKy-N/deepDB';
    const link = (url:string, label:string) => '<a href="'+url+'" target="_blank" rel="noopener noreferrer">'+label+'</a>';
    const helpers = [
      ['DeepSeek', '', 'deepseek-icon.png', 'https://www.deepseek.com/'],
      ['GPT', 'OpenAI', 'chatgpt.svg', 'https://chatgpt.com/'],
      ['Gemini', 'Google', 'gemini.png', 'https://gemini.google.com/'],
    ];
    const title = t('About','Informazioni','关于');
    document.title = title + ' · '+(window.NKDB_EDITION==='exam'?t('NKDB Exam Edition','NKDB Edizione Esame','NKDB 考试版'):'NKDB');
    view.innerHTML = `
      <div class="aboutpage info-page" data-i18n-skip>
        <section class="about-hero">
          <div class="about-label">${window.NKDB_EDITION==='exam'?t('NKDB Exam Edition','NKDB Edizione Esame','NKDB 考试版'):'NKDB'} / v${DEEPDB_VERSION}</div>
          <h1 class="about-title">${title}</h1>
          <p class="about-lead">${t('Draw ER diagrams, write relational schemas, model documents and explore relational algebra. Work locally or invite others to edit together.', 'Disegna diagrammi ER, scrivi schemi relazionali, modella documenti ed esplora l’algebra relazionale. Lavora in locale o invita altre persone a collaborare.', '用四个编辑器绘制 ER 图、编写关系模式、设计文档模型、探索关系代数。可以本地工作，也可以邀请他人一起编辑。')}</p>
          <div class="about-actions"><a href="#/changelog">${t('Changelog','Cronologia versioni','更新日志')}</a>
          ${link(repo+'/releases/latest',t('Download latest','Scarica l’ultima versione','下载最新版'))}</div>
        </section>
        <div class="about-grid">
          <article class="about-card">
            <div class="about-card-head">
              <img class="about-avatar" ${__EXAM__?'':'data-author-avatar'} src="assets/img/avatar.jpg" alt="NyxKy">
              <div><div class="about-label">${t('Author','Autore','作者')}</div><h2>NyxKy</h2></div>
            </div>
            <p>${t('Designs and develops NKDB, from the modelling tools to the interface.','Progetta e sviluppa NKDB, dagli strumenti di modellazione all’interfaccia.','负责 NKDB 的设计与开发，包括建模工具和界面。')}</p>
            <div class="about-links">${link('https://github.com/NyxKy-N',t('GitHub profile','Profilo GitHub','GitHub 主页'))}</div>
          </article>
          <article class="about-card">
            <h2 class="about-label">${t('AI helpers','Assistenti IA','AI 助手')}</h2>
            <div class="helper-list">${helpers.map(([name,org,img,url])=>link(url,
              '<img alt="'+name+'" src="assets/img/'+img+'"><span>'+name+(org?'<small>'+org+'</small>':'')+'</span>')).join('')}</div>
          </article>
        </div>
        <div class="about-table">
          <div class="about-row"><b>${t('Project','Progetto','项目')}</b><span>${link(repo,'GitHub')} · ${link(repo+'/issues',t('Report an issue','Segnala un problema','反馈问题'))} · ${link('https://deepdbweb.vercel.app/#/',t('Website','Sito web','项目网站'))}</span></div>
          <div class="about-row"><b>${t('Inspiration','Ispirazione','设计灵感')}</b><span>${link('https://designerdb.io/#tools','designerdb.io')} · ${link('https://altshift.agency/','Alt Shift')}</span></div>
          <div class="about-row"><b>${t('Storage','Archiviazione','存储')}</b><span>${t('Drafts stay in this profile. Back up before switching devices or editions.','Le bozze restano nel profilo. Fai un backup prima di cambiare dispositivo o edizione.','草稿保存在当前配置中。切换设备或版本前请先备份。')} · ${link(repo+'#readme',t('Guide and Docker','Guida e Docker','使用指南与 Docker'))} · Ctrl+K</span></div>
          <div class="about-row"><b>© 2026 NyxKy</b><span>NKDB · HTML, CSS, JavaScript · Anton, Space Grotesk, Instrument Serif</span></div>
        </div>
      </div>`;
    window.scrollTo(0,0);
  }

  /* ---------------- Global menu drawer ---------------- */
  let menuPinned = false;
  let menuCloseTimer = 0;
  let menuDrawer:HTMLElement|null = null;
  let drawerTrigger:Element|null=null;
  let hdrPinned = false;


  function buildMenuDrawer() {
    if (menuDrawer) return menuDrawer;
    const el = document.createElement('div');
    el.className = 'dd-menu';
    el.id = 'ddMenu';
    el.innerHTML = [
      '<div class="dd-menu-bd" data-menu-close></div>',
      '<nav class="dd-menu-panel" aria-label="Menu">',
      '  <div class="dd-menu-top"><span class="dd-mono">( MENU )</span><button type="button" class="dd-menu-x" data-menu-close>CLOSE ✕</button></div>',
      '  <div class="dd-menu-links">',
      '    <a class="dd-link" href="#/tools/er" data-menu-nav><span class="dd-num">01</span><b>designER</b><i>↗</i></a>',
      '    <a class="dd-link" href="#/tools/translater" data-menu-nav><span class="dd-num">02</span><b>translatER</b><i>↗</i></a>',
      '    <a class="dd-link" href="#/tools/noer" data-menu-nav><span class="dd-num">03</span><b>noER</b><i>↗</i></a>',
      '    <a class="dd-link" href="#/tools/ra" data-menu-nav><span class="dd-num">04</span><b>designQT</b><i>↗</i></a>',
      '  </div>',
      '  <div class="dd-menu-foot">',
      '    <button type="button" class="dd-link" data-menu-settings><span class="dd-num">05</span><b>Settings</b><i>↗</i></button>',
      '    <a class="dd-link" href="#/about" data-menu-nav><span class="dd-num">06</span><b>About</b><i>↗</i></a>',
      '    <div class="dd-mono dd-menu-meta"><span>AUTHOR · NYXKY</span><span>HELPER · DEEPSEEK</span></div>',
      '  </div>',
      '</nav>',
    ].join('\n');
    document.body.appendChild(el);
    menuDrawer = el;
    var panel = el.querySelector<HTMLElement>('.dd-menu-panel')!;
    panel.addEventListener('pointerenter', function () {
      if (isTouchLike()) return;
      window.clearTimeout(menuCloseTimer);
    });
    panel.addEventListener('pointerleave', function () {
      if (menuPinned) return;
      if (isTouchLike()) return;
      window.clearTimeout(menuCloseTimer);
      menuCloseTimer = window.setTimeout(function () { if (!menuPinned) closeMenuDrawer(false); }, 240);
    });
    el.addEventListener('click', function (e) {
      const close = (e.target as Element).closest('[data-menu-close]');
      const nav = (e.target as Element).closest('[data-menu-nav]');
      const set = (e.target as Element).closest('[data-menu-settings]');
      if (close) { closeMenuDrawer(true); return; }
      if (nav) { closeMenuDrawer(true); return; }
      if (set) {
        e.preventDefault();
        openSettings(set);
        /* keep the drawer until the settings modal has shrunk back to this row */
        const h = function () { document.removeEventListener("ddb:modal-close", h); closeMenuDrawer(true); };
        document.addEventListener("ddb:modal-close", h);
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (document.querySelector('#modalHost .modal-backdrop')) return; /* let the modal close first */
      if (menuDrawer && menuDrawer.classList.contains('on')) closeMenuDrawer(true);
    });
    return el;
  }

  function openMenuDrawer(trigger:Element) {
    const el = buildMenuDrawer();
    window.clearTimeout(menuCloseTimer);
    const panel = el.querySelector<HTMLElement>('.dd-menu-panel')!;
    const r = trigger && trigger.getBoundingClientRect ? trigger.getBoundingClientRect() : null;
    const margin = 12;
    const pw = Math.min(430, window.innerWidth - margin * 2);
    const maxRight = Math.max(margin, window.innerWidth - pw - margin);
    if (r) {
      const right = Math.min(maxRight, Math.max(margin, window.innerWidth - r.left + 10));
      panel.style.right = right + 'px';
      panel.style.left = 'auto';
    } else {
      panel.style.right = maxRight + 'px';
    }
    el.classList.add('on');
    el.setAttribute('aria-hidden', 'false');
    drawerTrigger = trigger || null;
    if (trigger && trigger.setAttribute) trigger.setAttribute('aria-expanded', 'true');
    const ph = panel.offsetHeight || 460;
    let top = r ? r.top : margin;
    top = Math.min(Math.max(margin, top), Math.max(margin, window.innerHeight - ph - margin));
    panel.style.top = top + 'px';
    /* m13662: animate the drawer in from the Menu button itself */
    const pr = panel.getBoundingClientRect();
    if (pr.width && pr.height && r) {
      const ox = Math.max(0, Math.min(100, ((r.left + r.width / 2) - pr.left) / pr.width * 100));
      const oy = Math.max(0, Math.min(100, ((r.top + r.height / 2) - pr.top) / pr.height * 100));
      panel.style.setProperty('--dd-menu-ox', ox + '%');
      panel.style.setProperty('--dd-menu-oy', oy + '%');
    }
    document.body.classList.add('dd-menu-open');
  }

  function closeMenuDrawer(force:boolean) {
    if (!menuDrawer) return;
    const el = menuDrawer;
    if (!force && menuPinned) return;
    menuPinned = false;
    el.classList.remove('on');
    el.setAttribute('aria-hidden', 'true');
    if (drawerTrigger && drawerTrigger.setAttribute) drawerTrigger.setAttribute('aria-expanded', 'false');
    drawerTrigger = null;
    document.body.classList.remove('dd-menu-open');
  }

  function isTouchLike() {
    return (window.matchMedia && window.matchMedia("(hover: none), (pointer: coarse)").matches) || window.innerWidth <= 900;
  }

  const bound=new WeakSet<HTMLElement>()
  function bindMenuTriggers() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-menu-trigger]'), function (btn:HTMLElement) {
      if (btn.closest('[data-nav-pill]') || btn.closest('[data-ahmenu]')) return;
      if (bound.has(btn)) return;
      bound.add(btn);
      /* Click-only: hovering a trigger must not pop the second-level drawer open. */
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const open = menuDrawer && menuDrawer.classList.contains('on');
        if (open && menuPinned) { closeMenuDrawer(true); return; }
        menuPinned = true;
        openMenuDrawer(btn);
      });
    });
  }

  function ensureHeaderMenu() {
    const right = document.querySelector('.app-header .header-right');
    if (!right) return;
    if (right.querySelector('[data-nav-pill]')) return;
    right.innerHTML =
      '<div class="dd-nav-pill" data-nav-pill>' +
      '  <a class="ddq ddq-tool" href="#/tools/er"><span>designER</span><i>↗</i></a>' +
      '  <a class="ddq ddq-tool" href="#/tools/translater"><span>translatER</span><i>↗</i></a>' +
      '  <a class="ddq ddq-tool" href="#/tools/noer"><span>noER</span><i>↗</i></a>' +
      '  <a class="ddq ddq-tool" href="#/tools/ra"><span>designQT</span><i>↗</i></a>' +
      '  <button type="button" class="ddq" data-hdr-settings><span>Settings</span><i>↗</i></button>' +
      '  <a class="ddq" href="#/about"><span>About</span><i>↗</i></a>' +
      '  <div class="dd-lang" role="group" aria-label="Language · 语言 · Lingua">' +
      '    <button type="button" data-set-lang="en">EN</button>' +
      '    <button type="button" data-set-lang="zh">中</button>' +
      '    <button type="button" data-set-lang="it">IT</button>' +
      '  </div>' +
      '  <button type="button" class="dd-menu-btn" data-menu-trigger aria-expanded="false"><span>Menu</span><i class="dd-dots"><b></b><b></b></i></button>' +
      '</div>';
    const pill = right.querySelector<HTMLElement>('[data-nav-pill]')!;
    const mb = pill.querySelector<HTMLElement>('[data-menu-trigger]')!;
    const setBtn = pill.querySelector('[data-hdr-settings]');
    const setOpen = function (v:boolean) {
      hdrPinned = v;
      pill.classList.toggle('open', v);
      mb.setAttribute('aria-expanded', v ? 'true' : 'false');
    };
    if (setBtn) setBtn.addEventListener('click', function () {
      /* keep the capsule unfolded until the Settings modal has shrunk back */
      hdrPinned = true;
      pill.classList.add('open');
      const h = function () {
        document.removeEventListener('ddb:modal-close', h);
        hdrPinned = false;
        pill.classList.remove('open');
      };
      document.addEventListener('ddb:modal-close', h);
      openSettings(setBtn);
    });
    pill.addEventListener('pointerenter', function () { if (isTouchLike()) return; if (!hdrPinned) pill.classList.add('open'); });
    pill.addEventListener('pointerleave', function () { if (isTouchLike()) return; if (!hdrPinned) pill.classList.remove('open'); });
    mb.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      /* desktop: unfold the pill in place; phones/tablets: the same drawer as before */
      if (window.innerWidth <= 900) {
        if (menuDrawer && menuDrawer.classList.contains('on')) { closeMenuDrawer(true); }
        else { openMenuDrawer(mb); }
        return;
      }
      setOpen(!pill.classList.contains('open'));
    });
    Array.prototype.forEach.call(pill.querySelectorAll('a.ddq'), function (a:Element) {
      a.addEventListener('click', function () { setOpen(false); });
    });
    document.addEventListener('click', function (e) {
      if (!pill.classList.contains('open') || hdrPinned !== true) return;
      if (pill.contains(e.target as Node)) return;
      /* a modal opened from the capsule owns the screen: keep it unfolded until it shrank back */
      if (document.querySelector('#modalHost .modal-backdrop')) return;
      setOpen(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !pill.classList.contains('open')) return;
      if (document.querySelector('#modalHost .modal-backdrop')) return; /* let the modal close first */
      setOpen(false);
    });
    if (window.DDB_I18N && window.DDB_I18N.retranslate) window.DDB_I18N.retranslate(pill);
    syncPillActive(parseRoute());
  }

  // Read legacy shared defaults until this tool gets its own desktop layout.
  const cache = new Map<string,HTMLElement>();

  function showTool(route:Route) {
    const existing = cache.get(route.key);
    function setupScreen(box:HTMLElement) {
      cache.set(route.key,box);
      const tool = DDB.tools[route.key];
      if (!tool || !tool.mount) {
        box.innerHTML = '<div class="home"><div class="err-note">该工具尚未加载：' + util.esc(route.key) + '。请检查 assets/js 是否完整。</div></div>';
        return;
      }
      try {
        const cleanup=tool.mount(box, { mode: 'full' });
        window.nkDecorateTool(box,route.key);
        DDB.room.decorate(route.key,box);
        return cleanup;
      } catch (err) {
        console.error('[NKDB] mount ' + route.key + ' failed', err);
        box.innerHTML = '<div class="home"><div class="err-note">工具初始化失败：' + util.esc(String(err instanceof Error?err.message:err)) + '</div></div>';
      }
    }
    window.nkScreen(view,route.key,setupScreen);
    if(existing){
      const box=existing;
      if (WS.modules[route.key]) box.dispatchEvent(new Event('ws:refresh'));
      if (route.key === 'er') box.dispatchEvent(new Event('ddb:invite'));
    }
    DDB.room.route(route.key);
    view.classList.add('view--tool');
    if (route.key !== 'er') window.scrollTo(0, 0);
    window.dispatchEvent(new Event('resize'));
  }

  let prevRouteKey:string|null = null;
  let enterTimer=0;

  let revision = 0;
  function render() {
    const ticket = ++revision;
    view.style.viewTransitionName = '';
    const route = parseRoute();
    if (['about','changelog'].includes(route.key) && !document.getElementById('info-css')) {
      const css=document.createElement('link');
      css.id='info-css'; css.rel='stylesheet'; css.href='assets/css/info.css'; document.head.append(css);
    }
    if (!routeReady(route)) {
      view.innerHTML = '<div class="router-loading" role="status">' + WS.t('Loading…','Caricamento…','加载中…') + '</div>';
      ensureRoute(route).then(() => { if (ticket === revision) renderNow(); }, function (err) {
        if (ticket !== revision) return;
        console.error('[NKDB] route load failed', err);
        view.innerHTML = '<div class="home"><div class="err-note">' + WS.t('Could not load the page. Try again.','Impossibile caricare la pagina. Riprova.','页面加载失败，请重试。') + '</div></div>';
        retry(view.querySelector<HTMLElement>('.err-note')!,WS.t('Retry','Riprova','重试'),render);
      });
      return;
    }
    renderNow();
  }

  function applyRouteDom(route:Route) {
    if (altUnmount) { try { altUnmount(); } catch (e) {} altUnmount = null; }
    view.classList.remove('view--althome');
    document.body.setAttribute('data-route', route.key);
    document.body.classList.add('dd-ed');
    if (menuDrawer) closeMenuDrawer(true);
    document.title = route.title + (window.NKDB_EDITION==='exam' ? ' · '+WS.t('NKDB Exam Edition','NKDB Edizione Esame','NKDB 考试版') : '');
    setActiveNav(route);
    while (view.firstChild) view.removeChild(view.firstChild);
    // Focusing and resetting scroll may force synchronous layout. Do it while
    // the workspace is empty, before inserting a potentially huge ER graph.
    if (route.key === 'er') {
      window.scrollTo(0, 0);
      routeFocus(route);
    }
    if (route.key === 'home') showHome();
    else if (route.key === 'about') showAbout();
    else if (route.key === 'changelog') window.mountChangelog(view);
    else showTool(route);
    ensureHeaderMenu();
    bindMenuTriggers();
    syncLangChips();
    syncMeta();
  }

  function routeFocus(route:Route) {
    if (!route || route.key === 'home' || !prevRouteKey || prevRouteKey === route.key) return;
    if (!view) return;
    if (!view.hasAttribute('tabindex')) view.setAttribute('tabindex', '-1');
    try { view.focus({ preventScroll: true }); } catch (err) {}
  }

  function renderNow() {
    const ticket = revision;
    const route = parseRoute();
    const isRouteChange = !!prevRouteKey && prevRouteKey !== route.key;
    const noMotion = document.documentElement.getAttribute('data-motion') === 'off';
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const canVT = isRouteChange && prevRouteKey !== 'home' && route.key !== 'home' &&
      typeof document.startViewTransition === 'function' && !noMotion && !reduceMotion;

    if (canVT) {
      view.style.viewTransitionName = 'ddb-workspace';
      try {
        const vt = document.startViewTransition(function () {
          if (ticket === revision) applyRouteDom(route);
        });
        vt.ready.catch(() => {}); // A later navigation may skip this transition.
        vt.finished.catch(() => {}).then(function () {
          if (ticket !== revision) return;
          view.style.viewTransitionName = '';
          if (route.key !== 'er') routeFocus(route);
          prevRouteKey = route.key;
        });
        return;
      } catch (err) {
        view.style.viewTransitionName = '';
      }
    }

    const fromHero = prevRouteKey==='home' && ['er','translater','ra','noer'].includes(route.key);
    const origin = fromHero && !noMotion && !reduceMotion && document.querySelector('.ah-mark')?.getBoundingClientRect();
    applyRouteDom(route);
    if (origin && origin.width) {
      const brand=document.querySelector('.app-header .brand');
      if(brand?.animate){
        const dest=brand.getBoundingClientRect();
        const dx=origin.left+origin.width/2-dest.left-dest.width/2;
        const dy=origin.top+origin.height/2-dest.top-dest.height/2;
        brand.animate([{translate:dx+'px '+dy+'px',opacity:.25,scale:'1.35'},
          {translate:'0px 0px',opacity:1,scale:'1'}],{duration:380,easing:'cubic-bezier(.22,.8,.25,1)'});
      }
    }
    if (!noMotion && !reduceMotion) {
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
    prevRouteKey = route.key;
  }


  const settingsBtn = document.getElementById('settingsBtn');
  if (settingsBtn) settingsBtn.addEventListener('click', function () { openSettings(settingsBtn); });
  document.addEventListener('click', function (e) {
    const t = e.target instanceof Element ? (e.target as Element).closest('[data-alt-settings]') : null;
    if (!t) return;
    e.preventDefault();
    openSettings(t);
  });

  /* language switch (home capsule + workspace header): one shared control */
  function syncLangChips() {
    const cur = (window.DDB_I18N && window.DDB_I18N.lang) || 'en';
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
    if (window.DDB_I18N) window.DDB_I18N.setLang(t.getAttribute('data-set-lang')!);
  });
  window.addEventListener('ddb:lang', () => {
    syncLangChips();
    if (view.querySelector('.info-page')) showAbout();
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
  window.addEventListener('hashchange', render);
  if (!location.hash) location.replace('#/');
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
      if (!reduce && av.animate) {
        av.animate(
          [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
          { duration: 240, easing: 'cubic-bezier(.22,1,.36,1)' }
        );
      }
    });
  })();
  }
  bindFileMenus()
