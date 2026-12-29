import {allows,effect,stopEffect} from './surface-effect'
import {springClose,springOpen} from './container-motion'
import type {Translate} from './projects'
type Release={version:string,date:string,title:string,changes:{text:string,category:string}[],translations:Record<string,{title:string,changes:string[]}>}
type Catalog={categories:Record<string,[string,string,string]>,releases:Release[]}
declare const WS:{t:Translate,load:(url:string)=>Promise<void>},DDB:{util:{esc:(s:string)=>string}},DEEPDB_VERSION:string
declare const window:Window & {mountChangelog:(view:HTMLElement,from:string)=>Promise<void>,NKOfflineHistory:Catalog,NKDB_EDITION?:string}
(() => {
  // The URL stays shareable. Keep search terms and expanded rows only
  // in this tab's bounded in-memory history, never in the browser's URL.
  type Reading={query:string,filter:string,limit:number,open:Set<string>,top:number,version?:string,link?:boolean}
  const readings=new Map<string,Reading>()
  function entryKey(){
    const nav=(window as Window&{navigation?:{currentEntry?:{key:string}}}).navigation
    if(nav?.currentEntry)return nav.currentEntry.key
    if(!history.state?.nkReading)history.replaceState({...history.state,nkReading:Math.random().toString(36)},'')
    return history.state.nkReading as string
  }
  let pending:Promise<Catalog>|null=null;
  function backLink(from:string){
    const t=WS.t
    const tools:Record<string,string>={er:'designER',translater:'translatER',noer:'noER',ra:'designQT',
      report:t('Report','Relazione','作业报告'),projects:t('Projects','Progetti','项目')}
    const tool=Object.hasOwn(tools,from)?from:'projects'
    const href=from==='home'?'#/':'#/tools/'+tool
    const label=from==='home'?t('Home','Home','首页'):tools[tool]
    return `<a class="nk-info-back nk-back" href="${href}" title="${label}" aria-label="${t('Back to','Torna a','返回')} ${label}"></a>`
  }
  window.mountChangelog = async (view,from) => {
    const host = document.createElement('section');
    host.className='release-page';
    host.setAttribute('aria-busy','true')
    // First request only. The real list replaces this as soon as data arrives.
    if(!pending)host.innerHTML='<div class="release-layout release-loading" aria-hidden="true"><i></i><div><i></i><i></i><i></i></div></div>'
    view.replaceChildren(host);
    try {
      if(location.protocol==='file:'){
        pending ||= WS.load('assets/data/offline-history.js').then(()=>window.NKOfflineHistory);
      }
      pending ||= fetch('assets/data/changelog.json').then(r=>{if(!r.ok) throw Error();return r.json() as Promise<Catalog>});
      const data = await pending;
      if(host.isConnected) showHistory(view,data,from);
    } catch {
      pending=null;
      host.removeAttribute('aria-busy')
      host.innerHTML=backLink(from)
      host.append(WS.t('History unavailable. Reload to retry.', 'Cronologia non disponibile. Ricarica la pagina.', '无法加载历史，请刷新重试。'));
    }
  };
  function showHistory(view:HTMLElement,{categories,releases}:Catalog,from:string) {
  const {esc} = DDB.util;
  const fold = (value:string) => value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const search = releases.map(r => fold([r.version, r.date, r.title, ...r.changes.map(c=>c.text),
    ...Object.values(r.translations).flatMap(x=>[x.title,...x.changes])].join(' ')));
  {
    const t = WS.t;
    const latest = releases[0].version;
    const requested = location.hash.split('/')[2];
    // A shared URL opens a single release, independent of browser scroll restoration.
    const selected = releases.find(r => r.version === requested);
    const key=entryKey(),prior=readings.get(key)
    let query=prior?.query??(selected?'v'+requested:''),filter=prior?.filter??'',limit=prior?.limit??10
    const open=prior?.open??new Set([selected?.version||latest])
    const reading:Reading={query,filter,limit,open,top:prior?.top??0}
    readings.set(key,reading)
    if(readings.size>32)readings.delete(readings.keys().next().value!)
    const categorySets=releases.map(r=>new Set(r.changes.map(c=>c.category)))
    const root = document.createElement('section');
    root.className = 'release-page';
    root.dataset.i18nSkip = '';
    view.replaceChildren(root);
    let list!:HTMLElement, count!:HTMLElement, more!:HTMLButtonElement;
    const retiring=new Set<HTMLElement>()
    function clearExits(){
      for(const row of retiring){stopEffect(row);row.remove()}
      retiring.clear()
    }
    function draw(append=false) {
      const language = document.documentElement.lang;
      const lang = language.slice(0,2);
      const idx = ['en','it','zh'].indexOf(lang);
      const date = new Intl.DateTimeFormat(language,{dateStyle:'long',timeZone:'UTC'});
      const words = fold(query.trim()).split(/\s+/);
      const exact = /^v?(\d+\.\d+\.\d+(?:-[\w.-]+)?)$/.exec(fold(query.trim()));
      const totals=new Map<string,number>()
      const matches=releases.filter((r,i)=>{
        if(exact?r.version!==exact[1]:!words.every(w=>search[i].includes(w)))return false
        for(const tag of categorySets[i])totals.set(tag,(totals.get(tag)??0)+1)
        totals.set('',(totals.get('')??0)+1)
        return !filter||categorySets[i].has(filter)
      })
      Object.assign(reading,{query,filter,limit})
      for(const option of root.querySelectorAll('option')){
        const label=option.value?t(...categories[option.value]):t('All categories','Tutte le categorie','全部类别')
        const text=label+' ('+(totals.get(option.value)??0)+')'
        if(option.textContent!==text)option.textContent=text
      }
      for(const chip of root.querySelectorAll<HTMLElement>('[data-filter]')){
        chip.querySelector('small')!.textContent=String(totals.get(chip.dataset.filter!)??0)
      }
      // A filtered search should reveal the first matching notes, even
      // when the user has scrolled deep into an earlier release.
      const shown=matches.slice(0,limit)
      if(!append&&(!prior||list.hasAttribute('data-loaded'))&&(query||filter)&&shown.length&&!shown.some(r=>open.has(r.version)))open.add(shown[0].version)
      clearExits()
      const current=new Map(Array.from(list.querySelectorAll<HTMLDetailsElement>('details[data-version]'),el=>[el.dataset.version!,el]))
      const animate=!append&&list.hasAttribute('data-loaded')&&allows('layout')&&allows('shared')
      const before=new Map<HTMLElement,DOMRect>()
      if(animate)for(const card of current.values()){
        const rect=card.getBoundingClientRect()
        if(rect.top>innerHeight)break
        if(rect.bottom>0)before.set(card,rect)
      }
      for(const card of before.keys())stopEffect(card)
      if(!append&&list.hasAttribute('data-loaded')&&matchMedia('(min-width:901px)').matches&&window.scrollY>0)
        window.scrollTo({top:0,behavior:'instant'})
      count.textContent = matches.length ? t(matches.length===1?'1 release':matches.length+' releases',matches.length===1?'1 versione':matches.length+' versioni',matches.length+' 个版本')
        : t('No matches. Try another term or category.','Nessun risultato. Cambia parola o categoria.','未找到匹配版本，请更换关键词或分类。');
      more.hidden = limit >= matches.length;
      // Retain matching cards by version. Never reparse the whole history
      // when a filter changes or the reader requests another batch.
      const template=document.createElement('template')
      const cards=shown.map(r=>{
        const prior=current.get(r.version)
        if(prior){
          if(prior.open!==open.has(r.version))prior.open=open.has(r.version)
          current.delete(r.version)
          return prior
        }
        const local = r.translations[lang];
        const v = r.version;
        const changes = r.changes.map((c,i)=>
          '<li><b data-category="'+esc(c.category)+'">'+esc(categories[c.category][idx] || categories[c.category][0])+'</b><span>'+
          esc(local?.changes[i]??c.text)+'</span></li>').join('');
        template.innerHTML=`<details data-version="${esc(v)}" ${open.has(v)?'open':''}>
          <summary><span class="release-meta"><strong>v${v}</strong>
          ${v===latest?'<em>'+t('Latest','Ultima','最新')+'</em>':''}
          ${v===DEEPDB_VERSION?'<em>'+t('Installed','Installata','已安装')+'</em>':''}
          <time datetime="${r.date}">${date.format(new Date(r.date))}</time></span>
          <span class="release-title">${esc(local?.title??r.title)}</span></summary>
          <ul>${changes}</ul>
          <footer><a href="#/changelog/${v}">${t('Link to this version','Link alla versione','版本链接')}</a>
          <a target="_blank" rel="noopener noreferrer" href="https://github.com/NyxKy-N/deepDB/releases/tag/v${v}">GitHub Release</a></footer>
        </details>`;
        return template.content.firstElementChild as HTMLDetailsElement
      })
      // Preserve connected controls and focus when only appending a batch.
      if(append)list.append(...cards.filter(card=>!card.isConnected))
      else list.replaceChildren(...cards)
      list.toggleAttribute('data-loaded',true)
      window.nkMotion?.enter(count,'row')
      if(!animate)return
      const after=new Map<HTMLElement,DOMRect>()
      for(const card of cards){
        const rect=card.getBoundingClientRect()
        if(rect.top>innerHeight)break
        if(rect.bottom>0)after.set(card,rect)
      }
      // Keep the original nodes at their screen positions, even when
      // the result list collapses to zero. They cannot receive input.
      for(const card of current.values()){
        const rect=before.get(card)
        if(!rect)continue
        card.inert=true
        card.ariaHidden='true'
        card.removeAttribute('data-version')
        card.classList.add('release-retiring')
        Object.assign(card.style,{top:rect.top+'px',left:rect.left+'px',width:rect.width+'px'})
        list.append(card)
        retiring.add(card)
        effect(card,'layout',[{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-8px) scale(.98)'}],155,springClose,()=>{
          retiring.delete(card)
          card.remove()
        })
      }
      for(const [card,rect] of after){
        const previous=before.get(card)
        if(!previous){
          effect(card,'layout',[{opacity:0,transform:'translateY(12px)'},{opacity:1,transform:'none'}],230,springOpen)
          continue
        }
        // Keep text at its natural size even when a collapsed card opens.
        const dy=previous.top-rect.top
        if(Math.abs(dy)>.5||Math.abs(previous.height-rect.height)>1){
          const inset=Math.max(0,rect.height-previous.height)
          effect(card,'layout',[
            {transform:'translateY('+dy+'px)',clipPath:'inset(0 0 '+inset+'px round var(--nk-card))'},
            {transform:'none',clipPath:'inset(0 round var(--nk-card))'}
          ],295,'cubic-bezier(.2,.72,.24,1)')
        }
      }
    }
    function render() {
      clearExits()
      const label = t('Changelog','Cronologia versioni','更新日志');
      const searchLabel = t('Version, keyword or year','Versione, parola o anno','版本号、关键词或年份');
      const curLang = document.documentElement.lang.slice(0,2);
      const langs = [['en','EN','English'],['zh','中','中文'],['it','IT','Italiano']].map(([code,txt,lbl]) =>
        `<button type="button" lang="${code}" title="${lbl}" aria-label="${lbl}" data-set-lang="${code}" aria-pressed="${code===curLang}">${txt}</button>`
      ).join('');
      document.title = label+' · '+(window.NKDB_EDITION==='exam'?t('NKDB Exam Edition','NKDB Edizione Esame','NKDB 考试版'):'NKDB');
      root.innerHTML = `<div class="nk-info-bar">
          <div class="nk-info-nav">
            ${backLink(from)}
          </div>
          <a class="log-brand" href="#/">NK.<span>DB</span></a>
          <details class="nk-project-menu">
            <summary>${t('Menu','Menu','菜单')}</summary>
            <div class="nk-project-options">
              <a href="#/">${t('Home','Home','首页')}</a>
              <a href="#/tools/projects"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H4m7-7-7 7 7 7"/></svg>${t('Projects','Progetti','项目')}</a>
              <button type="button" data-project-settings>${t('Settings','Impostazioni','设置')}</button>
              <div class="nk-project-langs" role="group" aria-label="${t('Language','Lingua','语言')}">${langs}</div>
            </div>
          </details>
        </div>
        <div class="release-layout">
        <div class="release-index">
        <header class="log-heading"><small>NK.DB　/　v${DEEPDB_VERSION}</small><h1>${label}</h1>
          <a href="https://github.com/NyxKy-N/deepDB/releases/latest" target="_blank" rel="noopener noreferrer">${t('Download latest','Scarica l’ultima versione','下载最新版')} ↗</a></header>
        <details class="nk-migration" data-i18n-skip>
          <summary>${t('Upgrading from 3.x or 4.x','Aggiornamento da 3.x o 4.x','从 3.x 或 4.x 升级')}</summary>
          <p>${t('Before upgrading, export all projects and keep the original files. Open the same site in the same browser profile to continue locally. Check the projects before removing any old copy.',
          'Prima di aggiornare, esporta tutti i progetti e conserva i file originali. Riapri il sito nello stesso profilo del browser e verifica i progetti locali prima di rimuovere vecchie copie.',
          '升级前请在项目中心导出全部项目，保留原始文件。升级后用同一浏览器配置打开原网址，核对本地项目，再决定是否清理旧副本。')}</p>
        </details>
        <div class="release-filters">
        <input type="search" aria-label="${searchLabel}" placeholder="${searchLabel}">
        <select aria-label="${t('Category','Categoria','类别')}"><option value="">${t('All categories','Tutte le categorie','全部类别')}</option>
        ${Object.entries(categories).map(([k,a])=>'<option value="'+k+'">'+esc(t(...a))+'</option>').join('')}</select>
        <button type="button" class="to-latest">${t('Latest release','Ultima versione','回到最新')}</button></div>
        <div class="release-shortcuts">${['new','ui','fix','performance'].map(k=>'<button type="button" aria-pressed="false" data-filter="'+k+'">'+esc(t(...categories[k]))+' <small></small></button>').join('')}</div>
        </div>
        <div class="release-feed">
        <p role="status"></p><div class="release-list"></div>
        <button type="button" class="more-releases">${t('Show older releases','Mostra versioni precedenti','查看更多历史版本')}</button>
        </div></div>
        <footer class="log-end"><span>© NyxKy</span><a href="https://github.com/NyxKy-N/deepDB" target="_blank" rel="noopener noreferrer">GitHub</a></footer>`;
      const input = root.querySelector('input')!, select = root.querySelector('select')!;
      list = root.querySelector<HTMLElement>('.release-list')!;
      more = root.querySelector<HTMLButtonElement>('.more-releases')!;
      count = root.querySelector<HTMLElement>('[role=status]')!;
      input.value = query;
      select.value = filter;
      const chips=root.querySelectorAll<HTMLButtonElement>('[data-filter]')
      for(const chip of chips){chip.ariaPressed=String(chip.dataset.filter===filter);chip.onclick=()=>{
        select.value=select.value===chip.dataset.filter?'':chip.dataset.filter!
        select.dispatchEvent(new Event('change'))}
      }
      function filterHistory(event:Event){
        if(event instanceof InputEvent&&event.isComposing)return
        if(event.isTrusted&&query===input.value&&filter===select.value)return
        for(const chip of chips)chip.ariaPressed=String(chip.dataset.filter===select.value)
        query = input.value; filter = select.value; limit = 10;
        if (location.hash.split('/')[2]) history.replaceState(history.state,'','#/changelog');
        draw();
      }
      input.oninput=select.onchange=filterHistory
      input.addEventListener('compositionend',filterHistory)
      list.addEventListener('toggle', e => {
        if (e.target instanceof HTMLDetailsElement && e.target.isConnected && e.target.matches('details[data-version]')) {
          const v = e.target.dataset.version!;
          if (e.target.open) open.add(v); else open.delete(v);
        }
      },true);
      more.onclick = () => {
        const first = limit;
        limit += 10;
        draw(true);
        list.children[first]?.querySelector('summary')?.focus();
        if(allows('layout')){
          const rows=Array.from(list.children).slice(first,first+5).filter(el=>el.getBoundingClientRect().top<innerHeight)
          rows.forEach((row,i)=>{
            const pose={opacity:.34,transform:'translateY(8px)'}
            effect(row,'layout',[pose,{...pose,offset:.04+i*.075},{opacity:1,transform:'none'}],235+i*18,'ease-out')
          })
        }
      };
      root.querySelector<HTMLButtonElement>('.to-latest')!.onclick = () => {
        open.clear(); open.add(latest);
        input.value = select.value = '';
        input.dispatchEvent(new Event('input'));
        window.scrollTo(0,0);
        list.querySelector('summary')?.focus({preventScroll:true});
      };
      draw();
    }
    window.nkMotion?.signal()?.addEventListener('abort',clearExits,{once:true})
    root.addEventListener('localize',()=>{
      const restore=root.querySelector('.nk-project-menu')?.contains(document.activeElement)
      render()
      if(restore)root.querySelector<HTMLElement>('.nk-project-menu summary')?.focus({preventScroll:true})
    });
    render();
    const signal=window.nkMotion?.signal()
    const remember=()=>{
      if(!root.isConnected)return
      reading.top=window.scrollY
      const active=document.activeElement,card=active?.closest<HTMLDetailsElement>('details[data-version]')
      if(card){
        reading.version=card.dataset.version
        reading.link=active?.matches('footer a[href^="#"]')
      }
    }
    window.addEventListener('scroll',remember,{passive:true,signal})
    root.addEventListener('focusin',remember)
    root.addEventListener('click',remember,true)
    window.scrollTo({top:prior?.top??0,behavior:'instant'})
    if(prior){
      const card=Array.from(list.querySelectorAll<HTMLDetailsElement>('details[data-version]')).find(row=>row.dataset.version===prior.version)
      card?.querySelector<HTMLElement>(prior.link?'footer a':'summary')?.focus({preventScroll:true})
    }
    else if (selected) list.querySelector('summary')?.focus({preventScroll:true});
    else if (requested) count.textContent=t('Version not found','Versione non trovata','版本不存在');
  };
  }
})();
