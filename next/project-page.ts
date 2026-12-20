import {readJson} from './json-reader'
import {reviewProjects} from './compatibility'
import {templates} from './templates'
declare const __EXAM__:boolean
import {render as mountView} from 'vue'
import {historyView,compareView} from './history-view'
import {tabs as projectTabs,cards,type Project,type Translate} from './projects'
import {projects} from './workspace'
import {manualOrder,projectOrder,rearrange} from './project-order'
type Archive={name:string,format:string,data:Record<string,{model?:{entities?:unknown[],relationships?:unknown[]}}>,database?:string}
type Version={at:number,author:string,label:string,manual?:boolean,recovery?:boolean,obj:Archive}
type Task=(...args:never[])=>unknown
type Page={main:HTMLElement,$:(selector:string)=>HTMLInputElement,v:(id:string)=>string,actions:Record<string,Task>,draw:()=>void}
type Hooks={id:string,t:Translate,list:()=>Project[],current:()=>Project,modules:{report:()=>string},
 file:(name:string)=>Promise<Version[]>,meta:(p:Omit<Partial<Project>,'deletedAt'>&{deletedAt?:number|null},id:string)=>void,
 open:(id:string,page?:string)=>Promise<void>,create:(name:string|null,data?:Archive,route?:null)=>Promise<string>,
 set:(name:string,value:unknown)=>void,json:(name:string,fallback:string)=>string,pack:()=>Promise<Archive>,snapshot:(name:string)=>Promise<void>,
 toast:(s:string)=>void,fail:(e:unknown)=>void,
 pick:(accept:string,fn:(f:File)=>unknown)=>void,pickER:Task,reportFrom:(file:File,o:unknown)=>Promise<unknown>,
 dl:(name:string,data:unknown)=>void,go:(k:string)=>void,desktop:boolean}
declare const WS:{focusResult:object,tabs:()=>Project[],readProject:(id:string,includeHistory?:boolean)=>Promise<Archive>,file:(name:string,v:null)=>Promise<void>,
 cleanLocal:(id:string,rows:Version[])=>Promise<number>,ask:(label:string,init?:string)=>Promise<string|null>,
 purge:(id:string)=>Promise<void>,syncSnapshot:()=>Promise<Archive>,header:()=>void,install:Task,kinds:string[],
 replaceVersion:(pid:string,o:Archive,expected:Archive,valid:()=>boolean,manual:true)=>Promise<void>,compareER:(a:unknown,b:unknown,label:string)=>void}
declare const NKStorage:{restore:(o:unknown)=>Promise<void>,unpack:(o:unknown)=>Promise<unknown>,
 migrate:(o:Archive,i:number)=>Promise<string>,remoteHistory:(el:HTMLElement,rows:Version[])=>void,cloud:(el:HTMLElement)=>void,
 privateMessage:()=>string,disconnectPrivate:()=>Promise<void>,syncPrivate:()=>Promise<void>,canPublish:()=>boolean,
 connectPrivate:(pid:string,form:object,url:string,tag:string|null,o:Archive,signal?:AbortSignal)=>Promise<void>}
declare const DDB:{room:{active:boolean,saveTogether:(name:string)=>Promise<void>},ui:{prompt:(opts:object)=>Promise<string|null>}}
async function mount({main,$,v,actions:a,draw}:Page,dockerDAV:boolean,
 {id,t,list,current,modules,file,meta,open,create,set,json,pack,snapshot,toast,fail,pick,pickER,reportFrom,dl,go,desktop}:Hooks){
    const sessionKey=(pid:string)=>'nkdb:private:'+pid;
    let draft:Record<string,string>|undefined;
    try { draft=JSON.parse(sessionStorage.getItem(sessionKey(id))||"null"); }
    catch { sessionStorage.removeItem(sessionKey(id)); }
    const endpoint='/api/projects/';
    const reads=new WeakMap<HTMLDetailsElement,symbol>()
    const versions = new Map<string,{history:Version[],body:HTMLElement}>();
    async function clean(pid:string,selected:Version[]){
      if(!confirm(t('Delete local versions only? Pending uploads are kept.','Eliminare solo le versioni locali? Gli invii in attesa restano.','仅删除本地版本？待上传版本将保留。')+' · '+selected.length))return;
      const n=await WS.cleanLocal(pid,selected);
      toast(t('Deleted locally','Eliminate in locale','已从本地删除')+' · '+n+' / '+selected.length);
      draw();
    }
    const tabs=()=>WS.tabs();
    const active = current();
    const invalidProject = () => t('Invalid NKDB project file.', 'File di progetto NKDB non valido.', '无效的 NKDB 项目文件。');
    const validate = (o:Archive) => {
      if (o?.format !== 'deepDB/2' || typeof o.name !== 'string' || !o.name.trim() ||
          !o.data || typeof o.data !== 'object' || Array.isArray(o.data)) throw Error(invalidProject());
    };
    const importOne = async (f:File) => {
      if(f.size>64*1024*1024)throw Error(invalidProject());

      let o;
      try { o = await readJson(f,2); } catch { throw Error(invalidProject()); }
      if(o?.format==='nkdb/backup-1'){
        const restored=await NKStorage.unpack(o) as Archive
        validate(restored)
        if(await reviewProjects([restored],t,true)&&main.isConnected){await NKStorage.restore(restored);draw()}
        return;
      }
      if(o?.format==='nkdb/locked-1')throw Error(t('Use Settings · Storage and recovery to enter the password.','Inserisci la password in Impostazioni · Archiviazione e ripristino.','请在设置的存储与恢复中输入密码。'));
      if (o?.format === 'deepDB/batch' && Array.isArray(o.projects)) {
        o.projects.forEach(validate);
        if(!await reviewProjects(o.projects,t,true)||!main.isConnected)return
        for (const [i,x] of o.projects.entries())await NKStorage.migrate(x,i);
        draw();
        return;
      }
      if (o?.format !== 'deepDB/2' && (o?.model || o?.entities || o?.itemsArray || o?.erDesign)) return reportFrom(f, o);
      validate(o);
      if(!await reviewProjects([o],t,true)||!main.isConnected)return
      const pid=await NKStorage.migrate(o,0);
      open(pid);
    };
    projects(main,t,endpoint,dockerDAV,!!desktop);
    const grid=$('.ws-cards'),sort=$('#sort'),view=$('#card-view'),orderStatus=$('[data-order-status]')
    const order=():unknown=>json('projectOrder','')
    const applyView=()=>grid.classList.toggle('ws-list',view.value==='list')
    const render = () => {
      if(!main.isConnected)return
      const mode=v('sort'),query=v('query').trim().toLowerCase(),all=list()
      $('#trash-info').textContent=mode==='trash'?t('Restore any time. Permanent deletion is available after 30 days. Cloud files are kept.','Ripristino sempre disponibile. Eliminazione definitiva dopo 30 giorni. I file cloud restano intatti.','随时可恢复，满 30 天后可手动彻底删除。云端文件不会删除。'):'';
      $('#sort option[value="trash"]').textContent=t('Trash','Cestino','回收站')+' ('+all.filter(p=>p.deleted).length+')';
      const manual=mode==='manual'
      orderStatus.hidden=!manual
      orderStatus.textContent=manual?t('Drag the grip to reorder within pinned or unpinned projects.',
        'Trascina la maniglia per riordinare i progetti fissati o non fissati.','拖动手柄调整排序，置顶与非置顶项目分别排序。'):''
      const items = projectOrder(all,order(),mode)
        .filter(
          (p) =>
            !!p.deleted === (mode === 'trash') &&
            (mode !== '★' || p.star) &&
            [p.name, p.folder,p.tags,p.description].join(' ').toLowerCase().includes(query),
        )
      projectTabs($('.ws-tabs'),tabs(),id)
      const visible=new Set(items.map(item=>item.id))
      const patch=()=>{
        applyView()
        cards(grid,items,id,t,modules.report(),manual)
      }
      if(grid.firstElementChild)rearrange(grid,visible,patch)
      else patch()
      for(const [pid,{body}] of versions)if(!body.isConnected){
        mountView(null,body)
        versions.delete(pid)
      }
    };
    main.addEventListener('toggle', async e => {
      const box = e.target as HTMLDetailsElement;
      if (!box.matches('.ws-versions')) return;
      const pid = box.dataset.project!, body = box.lastElementChild as HTMLElement;
      const token=Symbol()
      reads.set(box,token)
      if(!box.isConnected)return
      if (!box.open) { versions.delete(pid); mountView(null,body);body.replaceChildren(); return; }
      mountView(null,body)
      body.textContent = '…';
      try {
        const history = await file(pid + '/history') || [];
        if (!box.open || !box.isConnected || reads.get(box)!==token) return;
        versions.set(pid, {history,body});
        body.replaceChildren()
        historyView(body,pid,history,t,(a,b,graph,output)=>{
          const left=history[a],right=history[b]
          const title='− '+left.label+' / + '+right.label
          if(graph)WS.compareER(left.obj.data.er?.model,right.obj.data.er?.model,title)
          else compareView(output,left.obj.data,right.obj.data,(left.obj.database||'')!==(right.obj.database||''),t,title)
        })
        if(pid===id)NKStorage.remoteHistory(body,history);
        window.nkMotion?.enter(body,'panel')
      } catch(err) { if(reads.get(box)===token&&box.isConnected){body.textContent='—';fail(err)} }
    }, true);
    NKStorage.cloud(main);
    view.value=json('projectView','cards')==='list'?'list':'cards';
    if(json('projectSort','recent')==='manual')sort.value='manual'
    view.onchange=()=>{render();try{set('projectView',view.value)}catch(e){fail(e)}};
    sort.onchange=()=>{
      render()
      if(sort.value!=='trash')try{set('projectSort',sort.value==='manual'?'manual':'recent')}catch(e){fail(e)}
    }
    $('#query').oninput=render
    manualOrder(grid,t,ids=>{
      if(!main.isConnected||sort.value!=='manual')return
      const all=projectOrder(list(),order(),'manual')
      const subset=new Set(ids)
      const slots=all.filter(p=>subset.has(p.id)&&!p.deleted)
      if(slots.length!==ids.length){render();return}
      let i=0
      set('projectOrder',all.map(p=>subset.has(p.id)?ids[i++]:p.id))
      render()
    },fail)
    render();
    main.ondragover = (e) => e.preventDefault();
    main.ondrop = (e) => {
      e.preventDefault();
      if (e.dataTransfer?.files[0]) importOne(e.dataTransfer.files[0]).catch(fail);
    };
    const find=(pid:string)=>{
      const item=list().find(p=>p.id===pid)
      if(!item)throw Error(t('Project unavailable','Progetto non disponibile','项目不可用'))
      return item
    }
    const panel=$('#token').closest('details')!;
    const fields=['server','token','room'];
    const status=$('#server-status');
    let linked=!!draft?.uid;let request:AbortController|null=null;
    function remember(){
      if(linked)return;
      sessionStorage.setItem(sessionKey(id),JSON.stringify({
        server:v('server'),token:v('token'),room:v('room'),linked
      }));
    }
    function controls(){
      for(const field of fields)$('#'+field).readOnly=linked||!!request;
      for(const key of ['push','pull','davList']){
        const btn=panel.querySelector<HTMLButtonElement>('[data-do="'+key+'"]');
        if(btn)btn.disabled=!!request||(linked&&key!=='push');
      }
      if($('#davFiles'))$('#davFiles').disabled=linked||!!request;
      panel.querySelector<HTMLButtonElement>('[data-do="push"]')!.textContent=linked?t('Sync now','Sincronizza ora','立即同步'):t('Create on server','Crea sul server','在服务器创建');
      status.textContent=linked
        ?NKStorage.privateMessage()||t('Checking server…','Verifica del server…','正在检查服务器…')
        :t('Connect to an existing workspace or create a new one. Changes sync automatically in this tab.','Collega un workspace esistente o creane uno sul server. Le modifiche si sincronizzano in questa scheda.','连接已有工作区或在服务器创建新工作区。当前标签页会自动双向同步。');
    }
    for(const field of fields){
      const el=$('#'+field);
      if(draft)el.value=draft[field]??'';
      el.oninput=el.onchange=()=>{
        if(field!=='room'&&$('#davFiles'))$('#davFiles').hidden=true;
        remember();
      };
    }
    if(draft)panel.open=true;
    controls();
    if($('#davFiles'))$('#davFiles').onchange=()=>{
      if(v('davFiles')){$('#room').value=v('davFiles');remember();}
    };
    function unlink(){
      request?.abort();
      const stopped=NKStorage.disconnectPrivate();
      linked=false;
      $('#server').value=endpoint;
      $('#token').value=$('#room').value='';
      if($('#davFiles')){$('#davFiles').hidden=true;$('#davFiles').replaceChildren();}
      controls();
      return stopped;
    }
    const server = async (action:string) => {
      if(request)return;
      const listing=action==='list',push=action==='push';
      if(linked)return push?NKStorage.syncPrivate():undefined;
      if(push&&!NKStorage.canPublish())throw Error(t('Stop cloud sync first.','Ferma prima la sincronizzazione cloud.','请先停止云端同步。'));
      const name=v('room').trim();
      const url=new URL(v('server').trim()||endpoint,location.href);
      if(url.username||url.password||url.search||url.hash||!['https:','http:'].includes(url.protocol))
        throw Error(t('Check the endpoint.','Controlla l’indirizzo del server.','请检查服务器地址。'));
      url.pathname=url.pathname.replace(/\/+$/,'')+'/';
      const internal=url.origin===location.origin&&url.pathname===endpoint;
      if(listing&&!internal)throw Error('Use /api/projects/');
      if(!internal&&url.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))
        throw Error(t('Use HTTPS for remote servers.', 'Usa HTTPS per i server remoti.', '远程服务器必须使用 HTTPS。'));
      if(!v('token').trim())throw Error(t('Enter the access token.', 'Inserisci il token di accesso.', '请输入访问令牌。'));
      if(!listing){
        if(!/^[\w-]{1,120}$/.test(name))throw Error(t('Workspace · Use 1–120 letters A–Z, digits, _ or -.', 'Workspace · Usa da 1 a 120 lettere A–Z, numeri, _ o -.', '工作区名称限 1–120 个英文字母、数字、下划线或连字符。'));
        url.pathname+=name;
      }
      remember();
      const ctl=request=new AbortController();
      controls();
      let timedOut=false;
      const timeout=setTimeout(()=>{if(!ctl.signal.aborted){timedOut=true;ctl.abort()}},45000);
      status.textContent=t('Connecting…','Connessione…','正在连接…');
      try{
        const auth='Bearer '+v('token').trim();
        const form={server:v('server'),token:v('token'),room:name};
        const unsupported=t('Update the private server to enable safe sync.','Aggiorna il server privato per la sincronizzazione sicura.','请升级私人服务器以启用安全同步。');
        const exists=t('Workspace exists. Use Connect.','Workspace già presente. Usa Collega.','工作区已存在，请使用连接。');
        let snapshot;
        if(push){
          const check=await fetch(url,{headers:{Authorization:auth},redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:ctl.signal});
          await check.body?.cancel();
          if(check.ok)throw Error(exists);
          if(check.status!==404)throw Error('HTTP '+check.status);
          if(check.headers.get('X-NKDB-Sync')!=='1')throw Error(unsupported);
          dispatchEvent(new Event('nkdb:flush'));
          snapshot=await WS.syncSnapshot();
        }
        const res=await fetch(url,{
          headers:{Authorization:auth,...(push?{'Content-Type':'application/json','If-None-Match':'*'}:{})},
          method:push?'POST':'GET',body:push?JSON.stringify(snapshot):undefined,
          redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:ctl.signal
        });
        if(push&&res.status===412)throw Error(exists);
        if(res.status===401||res.status===403)throw Error(t('Access denied. Check the token.','Accesso negato. Verifica il token.','访问被拒绝，请检查令牌。'));
        if(!push&&res.status===404)throw Error(t('Workspace not found. Check the name and endpoint.','Workspace non trovato. Controlla nome e indirizzo.','找不到工作区，请检查名称和地址。'));
        if(!res.ok)throw Error('HTTP '+res.status);
        if(!panel.isConnected||ctl.signal.aborted)return;
        const tag=res.headers.get('etag');
        if(!listing&&(res.headers.get('X-NKDB-Sync')!=='1'||!/^"[^"]+"$/.test(tag||'')))throw Error(unsupported);
        if(push){
          await NKStorage.connectPrivate(id,form,url.href,tag,snapshot!,ctl.signal);
          linked=true;
          toast(t('Workspace uploaded.','Workspace caricato.','工作区已上传。'));return;
        }
        if(Number(res.headers.get('content-length'))>33554432)throw Error(invalidProject());
        const o=await res.json();
        if(!main.isConnected||!panel.isConnected||ctl.signal.aborted)return;
        if(listing){
          const select=$('#davFiles') as unknown as HTMLSelectElement;
          select.replaceChildren(new Option(t('Choose a workspace','Scegli un workspace','选择工作区'),''));
          for(const filename of o)if(/^[\w-]{1,120}\.json$/.test(filename))select.add(new Option(filename,filename.slice(0,-5)));
          select.hidden=select.length===1;
          if(select.hidden)toast(t('No workspaces','Nessun workspace','没有工作区'));
          return;
        }
        validate(o);
      if(!await reviewProjects([o],t,true)||!main.isConnected)return
        if(Object.entries(o.data).some(([k,x])=>!WS.kinds.includes(k)||!x||typeof x!=='object'))throw Error(invalidProject());
        if(o.data.er && (!Array.isArray(o.data.er.model?.entities)||!Array.isArray(o.data.er.model?.relationships)))
          throw Error(invalidProject());
        const pid=await create(name,o,null);
        if(ctl.signal.aborted||!panel.isConnected)return;
        await NKStorage.connectPrivate(pid,form,url.href,tag,o,ctl.signal);
        if(ctl.signal.aborted||!panel.isConnected)return;
        clearTimeout(timeout);
        await NKStorage.disconnectPrivate();
        if(ctl.signal.aborted||!panel.isConnected)return;
        await open(pid);
      }catch(error){
        if(!ctl.signal.aborted)throw error;
        if(timedOut)throw Error(t('Server timeout','Tempo di connessione scaduto','连接超时'));
      }finally{clearTimeout(timeout);request=null;controls();}
    };
    Object.assign(a, {
      diagnose:async (pid:string)=>{
        const project=await WS.readProject(pid,false)
        if(main.isConnected)await reviewProjects([project],t,false)
      },
      push:()=>server('push'),
      pull:()=>server('pull'),
      davList:()=>server('list'),
      unlink,
      resume: () => go('er'),
      ...(__EXAM__?{}:{templates:()=>templates({t,create,dl,fail,pick})}),
      new: async () => create(await WS.ask(t('Project name', 'Nome progetto', '项目名'))),
      open: (pid:string) => (pid === id ? go('er') : open(pid)),
      pin:(pid:string)=>{meta({pinned:!find(pid).pinned},pid);render()},
      details:async (pid:string)=>{
        const item=find(pid),tags=await WS.ask(t('Tags','Tag','标签'),item.tags||'');
        if(tags===null)return;
        const description=await WS.ask(t('Description','Descrizione','描述'),item.description||'');
        if(description!==null){meta({tags,description},pid);render()}
      },
      star: (pid:string) => {
        meta({ star: !find(pid).star }, pid);
        render();
      },
      showtrash: ()=>{$('#sort').value='trash';$('#query').value='';render();},
      purge: async (pid:string)=>{
        if(confirm(t('Delete this project and all its local versions forever?','Eliminare il progetto e tutte le versioni locali?','永久删除此项目及所有本地版本？')+' '+find(pid).name)){
          await WS.purge(pid);render();
        }
      },
      trash: async (pid:string) => {
        const deleted=!find(pid).deleted;
        if(deleted){
          set('dav-active-'+pid,false);
          sessionStorage.removeItem(sessionKey(pid));
          await WS.file(pid+'/private-base',null);
          await WS.file(pid+'/dav-v2',null);
        }
        meta({deleted,deletedAt:deleted?Date.now():null},pid);
        if(!deleted){
          sort.value=json('projectSort','recent')==='manual'?'manual':'recent'
          $('#query').value=''
        }
        render()
        toast(deleted?t('Moved to Trash','Spostato nel cestino','已移到回收站'):t('Project restored','Progetto ripristinato','项目已恢复'))
      },
      rename: async (pid:string) => {
        const p = find(pid),
          name = await WS.ask(t('Name', 'Nome', '名称'), p.name);
        if (!name?.trim()) return;
        const folder=await WS.ask(t('Folder', 'Cartella', '文件夹'), p.folder || '')
        const latest=find(pid)
        if(latest.deleted||latest.name!==p.name||latest.folder!==p.folder)
          throw Error(t('Project changed. Please retry.','Progetto modificato. Riprova.','项目已改变，请重试。'))
        meta({name:name.trim(),folder:folder??p.folder},pid)
        WS.header()
        if(pid===id)draw()
        else render()
      },
      install: WS.install,
      untab:(pid:string)=>{set('tabs',tabs().map(p=>p.id).filter(k=>k!==pid)); WS.header();draw();},
      tab: (pid:string) => {
        set('tabs',[...new Set([...tabs().map(p=>p.id),pid])]);
        WS.header();
        projectTabs($('.ws-tabs'),tabs(),id);
        if(desktop) return open(pid);
        const url = new URL(location.href);
        url.searchParams.set('project', pid);
        url.hash = '/tools/er';
        window.open(url.href, '_blank', 'noopener');
      },
      batch: async () =>
        dl('workspace.nkdb', {
          format: 'deepDB/batch',
          projects: await Promise.all(
            list()
              .filter((p) => !p.deleted)
              .map((p) => WS.readProject(p.id)),
          ),
        }),
      duplicate: async (pid:string) => create(find(pid).name + ' (2)', await WS.readProject(pid)),
      erReport: pickER,
      report: (pid:string) => pid === id ? go('report') : open(pid, 'report'),
      import: () => pick('.er,.nkdb,.deepdb,.json', importOne),
      export: async () => dl(active.name + '.nkdb', await pack()),
      snap: async () => {
        const label = t('Version name', 'Nome versione', '版本名');
        const name = desktop ? await DDB.ui.prompt({ title:label, label, value:new Date().toLocaleString() }) : prompt(label);
        if (name) {
          if (DDB.room.active) await DDB.room.saveTogether(name);
          else {
            await snapshot(name);
            toast(t('Version saved','Versione salvata','已保存版本'));
          }
          await draw();
        }
      },
      removeVersion: (i:number,pid:string)=>clean(pid,[versions.get(pid)!.history[i]]),
      trimVersions: (pid:string)=>clean(pid,versions.get(pid)!.history.filter((v:Version)=>!v.recovery && !(v.manual??v.label!=='Auto'))),
      restore: async (i:number,pid:string) => {
        const entry=versions.get(pid)
        if(!entry)return
        const {obj,label}=entry.history[i]
        const current=await WS.readProject(pid,false)
        const valid=()=>entry.body.isConnected&&versions.get(pid)===entry
        if(!valid())return
        const tools=new Map([['er','designER'],['translater','translatER'],['noer','noER'],['ra','designQT']])
        const changes=WS.kinds.filter(k=>JSON.stringify(current.data[k])!==JSON.stringify(obj.data[k]))
          .map(k=>tools.get(k)??k)
        if((current.database||'')!==(obj.database||''))changes.push('SQLite')
        const summary=changes.length?t('Changes','Modifiche','变更')+' · '+changes.join(', '):t('No changes','Nessuna modifica','无变化')
        if (!confirm(t('Replace this project? A recovery point will be kept.',
          'Sostituire il progetto? Verrà conservato un punto di ripristino.',
          '替换此项目？系统会先保留恢复点。') + '\n' + find(pid).name + ' · ' + label + '\n' + summary)) return;
        try{
          await WS.replaceVersion(pid,obj,current,valid,true)
        }catch(e){
          if((e as {status?:number})?.status===412)
            throw Error(t('Project changed. Review changes before restoring.','Progetto modificato. Controlla prima di ripristinare.','项目发生变化，请重新对比后再恢复。'))
          throw e
        }
        if (pid === id) return open(pid);
        toast(t('Project restored','Progetto ripristinato','项目已恢复'));
        draw();
      },
      graph: async (i:number,pid:string) => {
        const entry=versions.get(pid)
        if(!entry)return
        const version=entry.history[i],now=await WS.readProject(pid,false)
        if(entry.body.isConnected&&versions.get(pid)===entry)
          WS.compareER(version.obj.data.er?.model,now.data.er?.model,version.label)
      },
      diff: async (i:number,pid:string) => {
        const {history,body} = versions.get(pid)!;
        const box = body.querySelector('[data-diff="' + i + '"]')!;
        if (box.childElementCount) return mountView(null,box);
        const old = history[i].obj, now = await WS.readProject(pid,false);
        if(box.isConnected&&versions.get(pid)?.history===history)
          compareView(box,old.data,now.data,(old.database||'')!==(now.database||''),t,undefined,
            pid===id?target=>{WS.focusResult=target;go('er')}:undefined)
      },
    });
  }
export {mount as mountProjects,type Hooks as ProjectHooks,type Page}
