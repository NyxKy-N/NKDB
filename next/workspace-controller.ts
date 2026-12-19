import {draftRecovery} from './draft-recovery'
import {nkProjectServices,type Archive,type Disk,type Project} from './project-services'
type Entity={id:string,name:string,x:number,y:number,participants?:{entityId:string}[],attributes?:Entity[],children?:Entity[]}
type Model={entities?:Entity[],relationships?:Entity[]}
type Draft={model?:Model,tables?:unknown}
type Room={guest:boolean,active:boolean,saveFailed:boolean,currentER:()=>Model,checkpoint:()=>Promise<void>,saveTogether:(name?:string)=>Promise<void>}
declare const DDB:{draft:{key:(k:string)=>string,load:(k:string)=>Draft|null,save:(k:string,v:Draft,initial?:boolean)=>boolean,clear:(k:string)=>boolean},
 store:{save:(k:string,name:string,model:Model)=>boolean},room:Room,util:{uid:(s:string)=>string,esc:(s:string)=>string,inField:(e:KeyboardEvent)=>boolean},
 ui:{toast:(s:string,kind?:string)=>void},io:{download:(file:string,data:string,type:string)=>void}}
declare const DDB_BOOT:{theme:(prefs:object)=>void}
declare const WS:{focusResult:object}
declare const window:Window & typeof globalThis & {
  nkDisk?:Disk&{storage:Storage},WS:object,StudioExtras:unknown,deepdbDesktop?:{platform:string},
  NKStorage?:{queueVersion:()=>{id:string,uid:string}|undefined},nkStore?:(id:string,data:unknown)=>Promise<void>
}
/* Lightweight workspace state, loaded before the router. */
(() => {
  'use strict';
  const disk=window.nkDisk;
  const localStorage=disk?.storage||window.localStorage;

  const t = (en:string,it:string,zh:string) => ({ it, zh } as Record<string,string>)[document.documentElement.lang.slice(0, 2)] || en;
  const key = 'deepdb:2:',
    json = <T>(k:string, d:T):T => {
      try {
        return JSON.parse(localStorage.getItem(key + k)||'null') ?? d;
      } catch {
        return d;
      }
    };
  const set = (k:string,v:unknown) => localStorage.setItem(key + k, JSON.stringify(v));

  const requested = new URLSearchParams(location.search).get('project');
  const available=json<{id:string,deleted?:boolean}[]>('projects',[{id:'local'}]).filter(p=>!p.deleted);
  const id=[requested,sessionStorage.getItem(key+'project'),json('current','local')]
    .find(candidate=>available.some(p=>p.id===candidate)) || available[0]?.id || 'local';
  sessionStorage.setItem(key + 'project', id);
  const list = () =>
    json<(Project&{updated:number})[]>('projects', [
      { id: 'local', name: t('My workspace', 'Il mio spazio', '我的工作区'), updated: Date.now() },
    ]);
  const current = () => list().find((p) => p.id === id) || { id, name: 'NKDB' };
  function meta(data:Partial<Project>&{updated:number,preview?:string[]}, pid = id) {
    const all = list(),
      i = all.findIndex((p) => p.id === pid);
    if (i < 0) all.push({ id: pid,name:data.name||'NKDB', ...data });
    else Object.assign(all[i], data);
    set('projects', all);
  }
  const kinds = [
    'er',
    'translater',
    'noer',
    'ra',
    'sql',
    'nf',
    'documents',
    'study',
    'notes',
    'layout',
    'report',
  ];
  const original = DDB.draft.key;
  DDB.draft.key = (k) => original(k) + (id === 'local' ? '' : ':' + id);
  const {controller,purge,restore,db,historyTx,checkpoint,cleanLocal,file,readProject,pack,base64,compactHistory,expandHistory,publicHistory,retain,check}=nkProjectServices({key,author:()=>json("nickname","Local"),meta,disk,storage:localStorage,id,original,kinds,list,current,data:()=>data(),t});
  const get = (k:string) => DDB.draft.load(k);

  const data = () => Object.fromEntries(kinds.map((k) => [k, readDraft(k)]).filter((x) => x[1]));

  async function manualSave(label?:string) {
    try {
      await snapshot(label?.trim() || t('Manual save','Salvataggio manuale','手动保存'), true)
      return true
    }
    catch {
      unconfirmed.set('checkpoint', Symbol());
      DDB.ui.toast(t('Version not saved. Export a copy.', 'Versione non salvata. Esporta una copia.', '历史版本写入失败，请导出副本。'), 'err');
    }
  }
  let lastSnapshot=0,replacing=false,autoWarning=false
  async function autoCheckpoint(){
    try{
      await snapshot()
    }catch{
      // The draft is independent of version storage. Re-arm the periodic
      // attempt even when the user stops editing after a failed transaction.
      changed=true
      if(autoWarning)return
      autoWarning=true
      DDB.ui.toast(t('Automatic version failed. Retrying. Export a copy.',
        'Versione automatica non salvata. Nuovo tentativo in corso. Esporta una copia.',
        '自动版本保存失败，将重试。请导出副本。'),'err')
    }
  }

  // Serialize durable writes, including the native mirror. Capture each caller's
  // drafts before waiting so a later edit cannot be attributed to an earlier save.
  let writes=Promise.resolve(), saving=0
  function replaceVersion(pid:string,obj:Archive,expected?:Archive,valid:()=>boolean=()=>false){
    return restore(pid,obj,expected,valid,{
      busy:()=>!!(saving||DDB.room?.active||DDB.room?.guest),flush,failed:()=>!!failed.size,
      replacing:v=>{replacing=v},complete(){
        clearTimeout(timer);changed=false;unconfirmed.clear();baseline.clear()
        if(!expected)dispatchEvent(new Event('nkdb:changed'))
      }
    })
  }
  async function snapshot(label?:string, manual = !!label) {
    if(replacing)throw Error('Project restore in progress')
    if (label) flush();
    const pending = label ? new Map(unconfirmed) : null;
    if (label && failed.size) throw Error(t('Draft write failed', 'Salvataggio bozza fallito', '草稿写入失败'));
    if (failed.size) return;
    const minutes = json('backupMinutes',1);
    const interval = ([1,5,15].includes(minutes) ? minutes : 1)*60000;
    if (!label && Date.now() - (lastSnapshot || 0) < interval) {
      clearTimeout(timer);
      timer = setTimeout(autoCheckpoint,interval+20 - (Date.now() - lastSnapshot));
      return;
    }
    const verifyCapturedDrafts=()=>{
      for(const [k,revision] of pending??[]){
        if(kinds.includes(k)&&unconfirmed.get(k)===revision&&baseline.has(k)&&baseline.get(k)!==stored(k)){
          throw Object.assign(Error('Draft changed in another window'),{status:412})
        }
      }
    }
    verifyCapturedDrafts()
    const savedData = data();
    const outgoing=(!label||manual) && window.NKStorage?.queueVersion();

    const name=current().name
    saving++
    const task=writes.then(async()=>{
      const bytes=await file(id+'/db')
      const obj={format:'deepDB/2',name,created:new Date().toISOString(),data:savedData,database:bytes?base64(bytes as Uint8Array):''}
      verifyCapturedDrafts()
      const delay=await checkpoint({manual,label:label||'Auto',author:json('nickname','Local'),obj,...(outgoing?{outgoing}:{})},!label,interval,v=>content(v as Draft))??-1
      if(delay>0){clearTimeout(timer);timer=setTimeout(autoCheckpoint,delay+20)}
      if(delay!==0)return;
      lastSnapshot = Date.now();
      if(window.nkStore)await window.nkStore(id,obj);
      autoWarning=false
      if(outgoing)dispatchEvent(new Event('nkdb:version'));
      verifyCapturedDrafts()
      if (pending) for (const [k, revision] of pending) {
        if (unconfirmed.get(k) === revision) {unconfirmed.delete(k); recovery.clear(k)}
      }
    }).finally(()=>{saving--})
    writes=task.catch(()=>{})
    return task
  }
  // Keep the draft last seen by this editor separate from background reads
  // made by the project list, exports and snapshots.
  const baseline = new Map<string,string|null>();
  const readDraft = DDB.draft.load;
  function stored(k:string) {
    try { return localStorage.getItem(DDB.draft.key(k)); } catch { return null; }
  }
  DDB.draft.load = function(k) {
    const value = readDraft(k);
    if (!baseline.has(k)) baseline.set(k,stored(k));
    return value;
  };

  const {open,create,conflict}=controller({snapshot,pending:()=>unconfirmed.size>0||failed.size>0,
    flush:()=>flush(),uid:DDB.util.uid,hasTabs:()=>!!json<string[]>('tabs',[]).length,set,tabs,
    toast:(...args)=>DDB.ui.toast(...args),stored,baseline})

  const recovery=draftRecovery({id,db,kinds,t,current,readProject,create,notify:msg=>DDB.ui.toast(msg,'warn')})
  window.addEventListener('storage', e => {
    if (e.key === key + 'prefs') prefs();
    if (e.key === key + 'tabs') header();
    if (e.key === key + 'projects') {
      header();
      const page = document.querySelector('body[data-route="projects"] .view-tool');
      if (page && !page.contains(document.activeElement)) page.dispatchEvent(new Event('ws:refresh'));
    }
  });
  // Local drafts survive closing. A named save is a separate user checkpoint.
  const unconfirmed = new Map<string,symbol>(), failed = new Set<string>(), initialModels = new Map<string,string>();
  const flush = () => window.dispatchEvent(new Event('nkdb:flush'));
  const content = (v:Draft|null|undefined) => JSON.stringify(v?.model || v?.tables ? {model:v.model, tables:v.tables} : v);
  function record(k:string,value:Draft|null,ok:boolean,initial=false) {
    if (!ok) { failed.add(k); return; }
    failed.delete(k);
    const start = initialModels.get(k);
    initialModels.delete(k);
    if (initial || (start && (!value || start === content(value)))) return;
    const previous = JSON.parse(baseline.get(k) || 'null')?.data ?? null;
    if (content(previous) !== content(value)) unconfirmed.set(k, Symbol());
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('beforeunload', e => {
    flush();
    const unsaved=[...unconfirmed].some(([k,revision])=>browserCopies.get(k)!==revision)
    if (!unsaved && !(saving&&disk) && !failed.size && !DDB.room?.saveFailed) return;
    e.preventDefault();
    e.returnValue = true;
  });
  const browserCopies=new Map<string,symbol>()
  const namedSave = DDB.store.save;
  DDB.store.save = function(k, ...args) {
    flush();
    const ok = namedSave.call(this,k,...args);
    if (ok) {
      // The save dialog can rename the model after the last debounced draft.
      const draft = DDB.room?.guest ? null : readDraft(k);
      if (!DDB.room?.guest && (!draft || content(draft) !== content({model:args[1]}))) {
        if (!DDB.draft.save(k, {...draft, model:args[1]})) return false;
      }
      // A named local copy is synchronous. The checkpoint remains a separate
      // operation, and manualSave re-arms the close warning on failure.
      // A browser copy covers precisely this revision for close prompts.
      // Keep the durable checkpoint token until the async write really completes.
      const revision=unconfirmed.get(k)
      if(!disk&&!DDB.room?.active&&!DDB.room?.guest&&revision)browserCopies.set(k,revision)
      if (DDB.room?.active) DDB.room.saveTogether(args[0]);
      else manualSave(args[0]);
    }
    return ok;
  };
  const clear = DDB.draft.clear;
  DDB.draft.clear = function(k) {
    try {
      if (conflict(k,null)) return false;
      const ok = clear(k);
      record(k, null, ok);
      if (ok) { recovery.clear(k); baseline.set(k,null); dispatchEvent(new Event('nkdb:changed')); }
      return ok;
    } catch { return false; }
  };
  let timer:number|undefined,
    changed = false;
  const save = DDB.draft.save;
  DDB.draft.save = function (k, v, initial = false) {
    if(replacing)return false;
    let ok = false;
    try {
      if (conflict(k,v)) return false;
      ok = save(k,v);
      record(k, v, ok, initial);
      if (ok) baseline.set(k,stored(k));
    } catch { ok = false; }
    if (!ok) {
      failed.add(k);
      dispatchEvent(new Event('nkdb:write-failed'));
      DDB.ui.toast(
        t(
          'Draft not saved. Export a copy.',
          'Bozza non salvata. Esporta una copia.',
          '草稿未保存，请导出副本。',
        ),
        'err',
      );
      return false;
    }
    alertStatus(t('Draft saved locally', 'Bozza salvata in locale', '草稿已保存在本机') + ' ' + new Date().toLocaleTimeString());
    dispatchEvent(new Event('nkdb:changed'));
    if(!initial&&unconfirmed.has(k)&&!DDB.room?.guest){
      const raw=baseline.get(k)
      if(raw)recovery.keep(k,raw)
    }
    changed = true;
    const nodes = v?.model?.entities;
    try {
      meta({ updated: Date.now(), ...(nodes ? { preview: nodes.slice(0, 8).map((n) => n.name) } : {}) });
    } catch {}
    clearTimeout(timer);
    timer = setTimeout(autoCheckpoint, 2200);
    return true;
  };
  setInterval(() => {
    if (changed) {
      changed = false;
      void autoCheckpoint()
    }
  }, 60000);

  function alertStatus(text:string) {
    const link = document.querySelector<HTMLElement>('#wsGo');
    if (link) link.title = current().name + ' · ' + text + ' · Ctrl+K';
  }
  const modules = {
    projects: () => t('Projects', 'Progetti', '项目中心'),
    report: () => t('Report', 'Relazione', '作业报告'),
  };
  const loads:Record<string,Promise<Event>> = {};
  function load(src:string) {
    return (loads[src] ||= new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = ok;
      s.onerror = () => {
        delete loads[src];
        no(Error(src));
      };
      document.head.append(s);
    }));
  }
  async function extras() {
    await load('assets/vendor/extras.js');
    return window.StudioExtras;
  }
  function prefs() {
    const p = json<Record<string,string|boolean>>('prefs', {});
    if (p.auto) p.dark = matchMedia('(prefers-color-scheme: dark)').matches;
    for (const k of ['dark', 'compact', 'contrast', 'grid', 'focus', 'dual'])
      document.documentElement.classList.toggle('ws-' + k, !!p[k]);
    document.documentElement.style.setProperty('--ws-font', (p.font || 14) + 'px');
    const custom=!p.dark&&!p.contrast&&/^#[a-f0-9]{6}$/i.test(String(p.bg))&&!['#f8f6f0','#fafafc'].includes(String(p.bg));
    document.documentElement.style.setProperty('--ws-bg',custom?String(p.bg):'var(--canvas)');
    DDB_BOOT.theme(p);
  }
  function compareER(before:Model, after:Model, title:string) {
    const dlg = document.createElement('dialog');
    dlg.className = 'ws-dialog ws-compare';
    dlg.dataset.i18nSkip = '';
    const esc = (x:unknown) => DDB.util.esc(String(x ?? ''));
    const index = (m:Model) => new Map([...(m?.entities || []), ...(m?.relationships || [])].map(n => [n.id,n]));
    const prev = index(before), now = index(after), union = new Map([...prev,...now]);
    const labels = [t('Added','Aggiunti','新增'),t('Removed','Rimossi','删除'),t('Changed','Modificati','修改')];
    const colors = ['#13764d','#ba3449','#6840bd','#626779'];
    const entries = [], shapes = [], lines = [];
    const points = new Map();
    const attrs = (n?:Entity):string[] => (n?.attributes || n?.children || []).flatMap(a => [a.name,...attrs(a)]);
    const coord = (v:number) => Number.isFinite(+v) ? +v : 0;
    let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
    for (const [id,n] of union) {
      const old = prev.get(id), next = now.get(id);
      const state = !old ? 0 : !next ? 1 : JSON.stringify(old)!==JSON.stringify(next) ? 2 : 3;
      const mark = ['+','−','Δ',''][state], color = colors[state];
      const x = coord(n.x)+85, y = coord(n.y)+32;
      points.set(id,{x,y,color});
      left=Math.min(left,x); top=Math.min(top,y); right=Math.max(right,x); bottom=Math.max(bottom,y);
      if(old && next && (old.x!==next.x || old.y!==next.y)){
        const ox=coord(old.x)+85,oy=coord(old.y)+32;
        left=Math.min(left,ox);top=Math.min(top,oy);right=Math.max(right,ox);bottom=Math.max(bottom,oy);
        lines.push('<circle cx="'+ox+'" cy="'+oy+'" r="7" stroke="'+color+'" fill="none"/><line x1="'+ox+'" y1="'+oy+'" x2="'+x+'" y2="'+y+'" stroke="'+color+'" stroke-dasharray="6 4" stroke-width="2"/>');
        entries.push('<li>'+t('Moved','Spostato','移动')+' · '+esc(n.name)+' ('+(ox-85)+', '+(oy-32)+') → ('+(x-85)+', '+(y-32)+')</li>');
      }
      const label = mark+' '+String(n.name || id);
      const shape = n.participants ? '<polygon points="-98,0 0,-42 98,0 0,42"/>' : '<rect x="-89" y="-30" width="178" height="60" rx="9"/>';
      shapes.push('<g transform="translate('+x+' '+y+')" stroke="'+color+'" stroke-width="3" fill="var(--panel,#fff)"><title>'+esc(label)+'</title>'+shape+
        '<text text-anchor="middle" y="5" stroke="none" fill="currentColor" font-size="14">'+esc(label.slice(0,19))+'</text></g>');
      if (state < 3) {
        const describe = (row?:Entity) => row ? [row.name,...attrs(row)].join(' · ') : '';
        entries.push('<li><b style="border-left:5px solid '+color+'">'+esc(mark+' '+labels[state])+'</b> '+esc([describe(old),describe(next)].filter(Boolean).join(' → '))+'</li>');
      }
    }
    for (const [id,n] of union) {
      const a=points.get(id);
      for (const p of n.participants || []) {
        const b=points.get(p.entityId);
        if (b) lines.push('<line x1="'+a.x+'" y1="'+a.y+'" x2="'+b.x+'" y2="'+b.y+'" stroke="'+a.color+'" stroke-width="2"/>');
      }
    }
    dlg.innerHTML='<header><b>'+esc(title)+'</b><button class="btn">'+t('Close','Chiudi','关闭')+'</button></header>'+
      (points.size ? '<div class="ws-graph"><svg role="img" viewBox="'+[left-118,top-65,right-left+236,bottom-top+130].join(' ')+'" style="width:'+Math.max(480,right-left+236)+'px">'+lines.join('')+shapes.join('')+'</svg></div>' : '')+
      (entries.length ? '<ul>'+entries.join('')+'</ul>' : '<p>'+t('No ER changes','Nessuna modifica ER','ER 图无变化')+'</p>');
    dlg.querySelector('button')!.onclick=()=>dlg.close();
    dlg.onclose=()=>dlg.remove();
    document.body.append(dlg);
    dlg.showModal();
  }
  let installer:(Event&{prompt:()=>Promise<void>})|null;
  addEventListener('beforeinstallprompt',e=>{installer=e as Event&{prompt:()=>Promise<void>};});
  addEventListener('appinstalled',()=>{installer=null;});
  async function install(){
    if(installer){const prompt=installer; installer=null; await prompt.prompt(); return;}
    const cached=!!(await navigator.serviceWorker?.getRegistration())?.active;
    alert((cached ? t('Offline worker active.','Servizio offline attivo.','离线服务已启动。') :
      t('Offline mode needs HTTPS or localhost.','Modalità offline con HTTPS o localhost.','离线功能需要 HTTPS 或 localhost。'))+
      '\n'+t('Use Install app in the browser menu. On iOS use Share → Add to Home Screen.',
        'Usa Installa app nel browser. Su iOS usa Condividi → Aggiungi alla schermata Home.',
        '在浏览器菜单中安装应用。iOS 请点分享 → 添加到主屏幕。'));
  }
  async function ask(label:string,value='',secret=false){
    if(!window.deepdbDesktop && !secret)return prompt(label,value);
    const dialog=document.createElement('dialog');
    dialog.className='ws-dialog';
    dialog.dataset.i18nSkip='';
    const form=document.createElement('form');
    form.method='dialog';
    const title=document.createElement('label'),field=document.createElement('input');
    title.textContent=label;
    field.autofocus=true;
    field.value=value;
    field.type=secret?'password':'text';
    field.autocomplete=secret?'new-password':'off';
    title.append(field);
    form.append(title);
    for(const [key,text] of [['ok',t('Confirm','Conferma','确认')],['cancel',t('Cancel','Annulla','取消')]]){
      const b=document.createElement('button');
      b.value=key;
      b.textContent=text;
      form.append(b);
    }
    dialog.append(form);
    document.body.append(dialog);
    return new Promise(resolve=>{
      dialog.onclose=()=>{resolve(dialog.returnValue==='ok'?field.value:null);dialog.remove();};
      dialog.showModal();
      field.select();
    });
  }
  function palette() {
    if (document.querySelector('.ws-dialog[open]')) return;
    const d = document.createElement('dialog');
    d.className = 'ws-dialog';
    d.dataset.i18nSkip = '';
    d.innerHTML = '<input autofocus><div></div>';
    const q = d.firstChild as HTMLInputElement,results=d.lastChild as HTMLElement;
    q.placeholder = t('Tools, projects, entities, attributes…','Strumenti, progetti, entità, attributi…','搜索工具、项目、实体、属性…');
    q.setAttribute('aria-label',q.placeholder);
    const all = {
      er: () => 'designER',
      translater: () => 'translatER',
      noer: () => 'noER',
      ra: () => 'designQT',
      ...modules,
    };
    flush();
    const model = DDB.room.active ? DDB.room.currentER() : get('er')?.model;
    const entries:[string,()=>unknown][] = Object.entries(all).map(([k,f])=>[f(),()=>{location.hash='#/tools/'+k;}]);
    entries.push([t('Save version','Salva versione','保存版本'),async()=>{
      if(DDB.room.active)await DDB.room.saveTogether();
      else {await snapshot(new Date().toLocaleString()); DDB.ui.toast(t('Saved','Salvato','已保存'),'ok');}
    }]);
    for(const p of list()) if(!p.deleted) entries.push(['▦ '+p.name,()=>open(p.id)]);
    for(const kind of ['entity','relationship']) for(const node of model?.[kind==='entity'?'entities':'relationships'] || []){
      const add=(name:string,attr?:string)=>entries.push([(kind==='entity'?'▭ ':'◇ ')+name,()=>{
        WS.focusResult={kind,id:node.id,attr};
        if(document.body.dataset.route==='er') dispatchEvent(new Event('nkdb:focus'));
        else location.hash='#/tools/er';
      }]);
      add(node.name);
      for(const a of node.attributes||[]){
        add(node.name+' / '+a.name,a.id);
        for(const c of a.children||[])add(node.name+' / '+a.name+' / '+c.name,c.id);
      }
    }
    let pos=0;
    function highlight(){
      Array.from(results.children).forEach((a,i)=>a.classList.toggle('ws-match',i===pos));
      results.children[pos]?.scrollIntoView({block:'nearest'});
    }
    q.oninput = () => {
      pos=0;
      results.replaceChildren();
      const term=q.value.toLowerCase().trim()
      for (const [label,run] of entries) {
        if (!label.toLowerCase().includes(term)) continue;
        const a=document.createElement('a');
        a.href='#'; a.textContent=label;
        a.onclick=async e=>{e.preventDefault();d.close();try{await run();}catch(e){DDB.ui.toast(String(e),'err');}};
        results.append(a);
        if(results.childElementCount===60)break;
      }
      highlight();
    };
    q.onkeydown = e => {
      const n=results.childElementCount;
      if(!n)return;
      if(e.key==='Enter')(results.children[pos] as HTMLElement).click();
      if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();pos=(pos+(e.key==='ArrowDown'?1:-1)+n)%n;highlight();}
    };
    q.dispatchEvent(new Event('input'));
    d.onclose = () => d.remove();
    document.body.append(d);
    d.showModal();
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        palette();
      }
      if (e.key === 'Escape') document.documentElement.classList.remove('ws-focus');
    },
    true,
  );
  function tabs(){
    const saved=json<string[]>('tabs',[]);
    return list().filter(p=>!p.deleted && (p.id===id || saved.includes(p.id)));
  }
  function header() {
    const link = document.querySelector<HTMLElement>('#wsGo');
    if (link) {
      link.textContent = '▦ ' + modules.projects();
      link.title = current().name + ' · Ctrl+K';
      let picker=document.querySelector<HTMLSelectElement>('#ws-tab-switch');
      if(!picker){
        picker=document.createElement('select');
        picker.id='ws-tab-switch';
        picker.dataset.i18nSkip='';
        picker.onchange=event=>{const el=event.currentTarget as HTMLSelectElement;const dest=el.value;el.value=id;open(dest);};
        link.after(picker);
      }
      picker.setAttribute('aria-label',t('Project tabs','Schede progetto','项目标签'));
      const items=tabs();
      picker.hidden=items.length<2;
      picker.replaceChildren(...items.map(p=>new Option(p.name,p.id,false,p.id===id)));
    }
  }
  addEventListener('ddb:lang', header);
  new MutationObserver(header).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });
  prefs();
  header();
  window.WS = {
    beginModel(k:string, model:Model) { initialModels.set(k, content({model})); },
    t,
    id,
    list, tabs, purge,
    async editTemplates<T extends {id:string}>(entry:T|string){
      const database=await db()
      return new Promise<T[]>((resolve,reject)=>{
        const tx=database.transaction('files','readwrite')
        const store=tx.objectStore('files'),key='nkdb:template-library:1'
        const req=store.get(key)
        let next:T[]
        req.onsuccess=()=>{
          const rows:T[]=req.result??[]
          if(!Array.isArray(rows)){tx.abort();return}
          next=typeof entry==='string'?rows.filter(v=>v.id!==entry):[entry,...rows]
          store.put(next,key)
        }
        tx.oncomplete=()=>resolve(next)
        tx.onabort=()=>reject(tx.error||Error('Template storage unavailable'))
      })
    },
    kinds:Object.freeze([...kinds]),
    readProject,
    meta,
    current,
    create,
    open,
    file,
    pack, base64, cleanLocal,
    nextVersion:(uid:string)=>historyTx(id,rows=>({result:rows.slice().reverse().find(v=>v.outgoing?.uid===uid)})),
    releaseVersions:(uid:string)=>historyTx(id,rows=>{
      let write=false;
      // Disconnecting cancels delivery, but is not an upload acknowledgement.
      // Keep these snapshots until an explicit local cleanup.
      for(const row of rows)if(uid && row.outgoing?.uid===uid){
        delete row.outgoing;
        row.unconfirmed=true;
        write=true;
      }
      return {write};
    }),
    ackVersion:(versionId:string)=>historyTx(id,rows=>{
      const row=rows.find(v=>v.outgoing?.id===versionId);
      if(row)delete row.outgoing;
      return {write:!!row};
    }),
    get writeFailed() { return failed.size > 0; },
    async syncSnapshot() {
      flush();
      const ensure = () => {
        if (failed.size || DDB.room?.saveFailed) throw Object.assign(Error('Draft write failed'),{draftFailed:true});
      };
      ensure();
      const snapshot = await pack({includeHistory:false});
      ensure();
      return snapshot;
    },
    data,
    get,
    save: (k:string,v:Draft) => DDB.draft.save(k, v),
    snapshot, manualSave, replaceVersion,
    async saveForUpdate() {
      flush();
      const room = DDB.room;
      if (room.active) await room.checkpoint();
      // Guests must never replace their personal workspace with shared data.
      if (!room.guest) {
        await snapshot(t('Before site update', 'Prima dell’aggiornamento', '网站更新前'), false);
        if (unconfirmed.size || failed.size) throw Error('New edits while saving');
      } else if (!room.active) throw Error('Still joining');
    },
    json,
    set,
    modules,
    extras,
    load,
    prefs,
    palette, compareER, install, header, ask,
    check,
  };
  if(window.deepdbDesktop?.platform==='darwin') addEventListener('nkdb:menu',async e=>{
    try {
      if((e as CustomEvent).detail==='projects') location.hash='#/tools/projects';
      if((e as CustomEvent).detail==='save'){
        if(DDB.room.active)await DDB.room.saveTogether();
        else {await snapshot(new Date().toLocaleString()); DDB.ui.toast(t('Saved','Salvato','已保存'),'ok');}
      }
      if((e as CustomEvent).detail==='export'){
        flush();
        DDB.io.download(current().name+'.nkdb',JSON.stringify(await pack()),'application/json');
      }
    } catch(err){ DDB.ui.toast(String(err),'err'); }
  });
  const words = [
    ['Entity', 'Entità', '实体'],
    ['Relationship', 'Associazione', '联系'],
    ['Attribute', 'Attributo', '属性'],
    ['Subattribute', 'Sottoattributo', '子属性'],
    ['Cardinality', 'Cardinalità', '基数'],
    ['Primary key', 'Chiave primaria', '主键'],
    ['Foreign key', 'Chiave esterna', '外键'],
    ['Candidate key', 'Chiave candidata', '候选键'],
    ['Generalization', 'Generalizzazione', '泛化'],
    ['Functional dependency', 'Dipendenza funzionale', '函数依赖'],
  ];
  document.addEventListener('pointerover', (e) => {
    if (!document.documentElement.classList.contains('ws-dual')) return;
    const el = (e.target as Element).closest<HTMLElement>('button,label,.insp-title,.field>span');
    if (!el || el.title || !el.textContent || el.textContent.length > 80) return;
    const text = el.textContent.toLowerCase(),
      word = words.find((w) => w.some((k) => text.includes(k.toLowerCase())));
    if (word) el.title = word.join(' · ');
  });
  Object.assign(window.WS,{words});
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', prefs);
  window.addEventListener(
    'keydown',
    (e) => {
      if (DDB.util.inField(e) || (!e.ctrlKey && !e.metaKey) || !e.altKey) return;
      const shortcuts = json('shortcuts', {});
      for (const [k, v] of Object.entries(shortcuts))
        if (Object.hasOwn(modules,k) && v && e.key.toLowerCase() === v) {
          e.preventDefault();
          e.stopImmediatePropagation();
          location.hash = '#/tools/' + k;
          return;
        }
    },
    true,
  );
  if (
    location.protocol === 'https:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1'
  )
    navigator.serviceWorker?.register('./sw.js').catch(() => {});
})();
