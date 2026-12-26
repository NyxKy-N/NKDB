import {allows,effect} from './surface-effect'
import {rearrange} from './shared-frame'
import type {Translate} from './projects'
type Release={version:string,date:string,title:string,changes:{text:string,category:string}[],translations:Record<string,{title:string,changes:string[]}>}
type Catalog={categories:Record<string,[string,string,string]>,releases:Release[]}
declare const WS:{t:Translate,load:(url:string)=>Promise<void>},DDB:{util:{esc:(s:string)=>string}},DEEPDB_VERSION:string
declare const window:Window & {mountChangelog:(view:HTMLElement)=>Promise<void>,NKOfflineHistory:Catalog,NKDB_EDITION?:string}
(() => {
  let pending:Promise<Catalog>|null=null;
  window.mountChangelog = async view => {
    const host = document.createElement('section');
    host.className='release-page';
    view.replaceChildren(host);
    try {
      if(location.protocol==='file:'){
        pending ||= WS.load('assets/data/offline-history.js').then(()=>window.NKOfflineHistory);
      }
      pending ||= fetch('assets/data/changelog.json').then(r=>{if(!r.ok) throw Error();return r.json() as Promise<Catalog>});
      const data = await pending;
      if(host.isConnected) showHistory(view,data);
    } catch {
      pending=null;
      host.textContent=WS.t('History unavailable. Reload to retry.', 'Cronologia non disponibile. Ricarica la pagina.', '无法加载历史，请刷新重试。');
    }
  };
  function showHistory(view:HTMLElement,{categories,releases}:Catalog) {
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
    let query = selected ? 'v'+requested : '', filter = '', limit = 10;
    const open = new Set([selected?.version || latest]);
    const root = document.createElement('section');
    root.className = 'release-page';
    root.dataset.i18nSkip = '';
    view.replaceChildren(root);
    let list!:HTMLElement, count!:HTMLElement, more!:HTMLButtonElement;
    function draw(append=false) {
      const language = document.documentElement.lang;
      const lang = language.slice(0,2);
      const idx = ['en','it','zh'].indexOf(lang);
      const date = new Intl.DateTimeFormat(language,{dateStyle:'long',timeZone:'UTC'});
      const words = fold(query.trim()).split(/\s+/);
      const exact = /^v?(\d+\.\d+\.\d+)$/.exec(fold(query.trim()));
      const matches = releases.filter((r,i) =>
        (!filter || r.changes.some(c=>c.category===filter)) && (exact ? r.version===exact[1] : words.every(w=>search[i].includes(w))));
      count.textContent = matches.length ? t(matches.length===1?'1 release':matches.length+' releases',matches.length===1?'1 versione':matches.length+' versioni',matches.length+' 个版本')
        : t('No matches. Try another term or category.','Nessun risultato. Cambia parola o categoria.','未找到匹配版本，请更换关键词或分类。');
      more.hidden = limit >= matches.length;
      const finish=append?undefined:rearrange(list,'data-version')
      list.innerHTML = matches.slice(0,limit).map(r=>{
        const local = r.translations[lang];
        const v = r.version;
        const changes = r.changes.map((c,i)=>
          '<li><b data-category="'+esc(c.category)+'">'+esc(categories[c.category][idx] || categories[c.category][0])+'</b><span>'+
          esc(local?.changes[i]??c.text)+'</span></li>').join('');
        return `<details data-version="${esc(v)}" ${open.has(v)?'open':''}>
          <summary><span class="release-meta"><strong>v${v}</strong>
          ${v===latest?'<em>'+t('Latest','Ultima','最新')+'</em>':''}
          ${v===DEEPDB_VERSION?'<em>'+t('Installed','Installata','已安装')+'</em>':''}
          <time datetime="${r.date}">${date.format(new Date(r.date))}</time></span>
          <span class="release-title">${esc(local?.title??r.title)}</span></summary>
          <ul>${changes}</ul>
          <footer><a href="#/changelog/${v}">${t('Link to this version','Link alla versione','版本链接')}</a>
          <a target="_blank" rel="noopener noreferrer" href="https://github.com/NyxKy-N/deepDB/releases/tag/v${v}">GitHub Release</a></footer>
        </details>`;
      }).join('');
      window.nkMotion?.enter(count,'row')
      finish?.()
    }
    function render() {
      const label = t('Changelog','Cronologia versioni','更新日志');
      const searchLabel = t('Version, keyword or year','Versione, parola o anno','版本号、关键词或年份');
      const curLang = document.documentElement.lang.slice(0,2);
      const langs = [['en','EN','English'],['zh','中','中文'],['it','IT','Italiano']].map(([code,txt,lbl]) =>
        `<button type="button" lang="${code}" title="${lbl}" aria-label="${lbl}" data-set-lang="${code}" aria-pressed="${code===curLang}">${txt}</button>`
      ).join('');
      document.title = label+' · '+(window.NKDB_EDITION==='exam'?t('NKDB Exam Edition','NKDB Edizione Esame','NKDB 考试版'):'NKDB');
      root.innerHTML = `<div class="nk-info-bar">
          <div class="nk-info-nav">
            <a class="nk-info-back" href="#/tools/projects"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H4m7-7-7 7 7 7"/></svg>${t('Projects','Progetti','项目')}</a>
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
        <header class="log-heading"><small>NK.DB　/　v${DEEPDB_VERSION}</small><h1>${label}</h1>
          <a href="https://github.com/NyxKy-N/deepDB/releases/latest" target="_blank" rel="noopener noreferrer">${t('Download latest','Scarica l’ultima versione','下载最新版')} ↗</a></header>
        <div class="release-filters">
        <input type="search" aria-label="${searchLabel}" placeholder="${searchLabel}">
        <select aria-label="${t('Category','Categoria','类别')}"><option value="">${t('All categories','Tutte le categorie','全部类别')}</option>
        ${Object.entries(categories).map(([k,a])=>'<option value="'+k+'">'+esc(t(...a))+'</option>').join('')}</select>
        <button type="button" class="to-latest">${t('Latest release','Ultima versione','回到最新')}</button></div>
        <div class="release-shortcuts">${['new','ui','fix','performance'].map(k=>'<button type="button" aria-pressed="false" data-filter="'+k+'">'+esc(t(...categories[k]))+'</button>').join('')}</div>
        <p role="status"></p><div class="release-list"></div>
        <button type="button" class="more-releases">${t('Show older releases','Mostra versioni precedenti','查看更多历史版本')}</button>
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
      input.oninput = select.onchange = () => {
        for(const chip of chips)chip.ariaPressed=String(chip.dataset.filter===select.value)
        query = input.value; filter = select.value; limit = 10;
        if (location.hash.split('/')[2]) history.replaceState(history.state,'','#/changelog');
        draw();
      };
      list.addEventListener('toggle', e => {
        if (e.target instanceof HTMLDetailsElement && e.target.isConnected && e.target.matches('details')) {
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
    root.addEventListener('localize',()=>{
      const restore=root.querySelector('.nk-project-menu')?.contains(document.activeElement)
      render()
      if(restore)root.querySelector<HTMLElement>('.nk-project-menu summary')?.focus({preventScroll:true})
    });
    render();
    window.scrollTo(0,0);
    if (selected) list.querySelector('summary')?.focus({preventScroll:true});
    else if (requested) count.textContent=t('Version not found','Versione non trovata','版本不存在');
  };
  }
})();
