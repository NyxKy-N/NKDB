import {restoreChange} from './restore-change'
import {dictionary} from './dictionary'
import {confirmRemoval} from './removal'
import {allows,effect,stopEffect} from './surface-effect'
import {springOpen} from './container-motion'
import {confirmAction} from './dialog-motion'
import {receipt,folderDrops} from './project-feedback'
import {connectionOptions,syncError} from './recovery-policy'
import {boundedBody} from './response-body'
import {problem} from './recovery-merge'
import {manager} from './space-manager'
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
type Page={signal:AbortSignal,main:HTMLElement,$:(selector:string)=>HTMLInputElement,v:(id:string)=>string,actions:Record<string,Task>,draw:()=>void}
type Hooks={id:string,t:Translate,list:()=>Project[],current:()=>Project,modules:{report:()=>string},
 file:(name:string)=>Promise<Version[]>,meta:(p:Omit<Partial<Project>,'deletedAt'>&{deletedAt?:number|null},id:string)=>void,
 canLeave:()=>Promise<boolean|undefined>,navigate:(id:string,page:string)=>Promise<void>,
 open:(id:string,page?:string)=>Promise<void>,create:(name:string|null,data?:Archive,route?:null)=>Promise<string>,
 set:(name:string,value:unknown)=>void,json:(name:string,fallback:string)=>string,pack:()=>Promise<Archive>,snapshot:(name:string)=>Promise<void>,
 toast:(s:string)=>void,fail:(e:unknown)=>void,
 pick:(accept:string,fn:(f:File)=>unknown)=>void,pickER:Task,reportFrom:(file:File,o:unknown)=>Promise<unknown>,
 dl:(name:string,data:unknown)=>void,go:(k:string)=>void,desktop:boolean}
declare const WS:{workspaceProjects:()=>Project[],workspaceId:string,renameProject:(pid:string,name:string)=>void,saveAll:(label?:string)=>Promise<boolean>,focusResult:object,tabs:()=>Project[],readProject:(id:string,includeHistory?:boolean)=>Promise<Archive>,file:(name:string,v:null)=>Promise<void>,
 cleanLocal:(id:string,rows:Version[])=>Promise<number>,ask:(label:string,init?:string,secret?:boolean,origin?:DOMRect)=>Promise<string|null>,
 purge:(id:string)=>Promise<void>,syncSnapshot:()=>Promise<Archive>,header:()=>void,install:Task,kinds:string[],
 replaceVersion:(pid:string,o:Archive,expected:Archive,valid:()=>boolean,manual:true)=>Promise<void>,compareER:(a:unknown,b:unknown,label:string)=>void}
declare const NKStorage:{boundProject:(pid:string)=>boolean,restore:(o:unknown)=>Promise<void>,unpack:(o:unknown)=>Promise<unknown>,
 migrate:(o:Archive,i:number)=>Promise<string>,remoteHistory:(el:HTMLElement,rows:Version[])=>void,cloud:(el:HTMLElement)=>void,
 download:()=>Promise<void>,privateMessage:()=>string,disconnectPrivate:()=>Promise<void>,syncPrivate:()=>Promise<void>,canPublish:()=>boolean,
 connectPrivate:(pid:string,form:object,url:string,tag:string|null,o:Archive,signal?:AbortSignal)=>Promise<void>}
declare const DDB:{room:{active:boolean,saveTogether:(name:string)=>Promise<void>},ui:{prompt:(opts:object)=>Promise<string|null>}}
async function mount({signal,main,$,v,actions:a,draw}:Page,dockerDAV:boolean,
 {id,t,list,current,modules,file,meta,open,canLeave,navigate,create,set,json,pack,toast,fail,pick,pickER,reportFrom,dl,go,desktop}:Hooks){
    const sessionKey=(pid:string)=>'nkdb:private:'+pid;
    let draft:Record<string,string>|undefined;
    try { draft=JSON.parse(sessionStorage.getItem(sessionKey(id))||"null"); }
    catch { sessionStorage.removeItem(sessionKey(id)); }
    const endpoint='/api/projects/';
    const reads=new WeakMap<HTMLDetailsElement,symbol>()
    const versions = new Map<string,{history:Version[],body:HTMLElement}>();
    function markChanged(pid:string){
      render()
      const target=grid.querySelector<HTMLElement>('[data-card="'+CSS.escape(pid)+'"] h2')
      if(target)window.nkMotion?.enter(target,'row')
    }
    async function clean(pid:string,selected:Version[]){
      if(!await confirmRemoval(t,t('Delete local versions only? Pending uploads are kept.','Eliminare solo le versioni locali? Gli invii in attesa restano.','仅删除本地版本？待上传版本将保留。')+' · '+selected.length))return;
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
    Object.assign(window,{compareView})
    projects(main,t,endpoint,dockerDAV,!!desktop);
    let beforeTrash={sort:'recent',query:''}
    const grid=$('.ws-cards'),sort=$('#sort'),view=$('#card-view'),orderStatus=$('[data-order-status]')
    const orderKey=WS.workspaceId==='local'?'projectOrder':'projectOrder:'+WS.workspaceId
    const order=():unknown=>json(orderKey,'')
    const applyView=()=>grid.classList.toggle('ws-list',view.value==='list')
    const management=manager(main,{draw,fail,dl,refresh:()=>render()})
    const render = () => {
      if(!main.isConnected)return
      const mode=v('sort'),query=v('query').trim().toLowerCase(),all=WS.workspaceProjects()
      const back=main.querySelector<HTMLButtonElement>('[data-do=showtrash]')
      if(back){
        back.textContent=mode==='trash'?t('← Projects','← Progetti','← 返回项目'):t('Trash','Cestino','回收站')
        back.dataset.back=String(mode==='trash')
      }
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
      const count=items.length
      projectTabs($('.ws-tabs'),tabs(),id,t(count+' project'+(count===1?'':'s'),count+(count===1?' progetto':' progetti'),count+' 个项目'))
      const visible=new Set(items.map(item=>item.id))
      const patch=()=>{
        applyView()
        cards(grid,items,id,t,modules.report(),manual)
        management.toolbar()
      }
      if(grid.firstElementChild)rearrange(grid,visible,patch)
      else patch()
      for(const [pid,{body}] of versions)if(!body.isConnected){
        mountView(null,body)
        stopEffect(body)
        versions.delete(pid)
      }
    };
    main.addEventListener('toggle', async e => {
      const box = e.target as HTMLDetailsElement;
      if(box.matches('.nk-manage')){
        box.querySelectorAll('.nk-card-group').forEach((group,i)=>{
          stopEffect(group)
          if(!box.open||!allows('page'))return
          const start={opacity:0,translate:'0 -4px'}
          effect(group,'page',[start,{...start,offset:(i+1)*16/190},{opacity:1,translate:'none'}],190,'ease-out')
        })
        return
      }
      if (!box.matches('.ws-versions')) return;
      const pid = box.dataset.project!, body = box.lastElementChild as HTMLElement;
      const token=Symbol()
      reads.set(box,token)
      if(!box.isConnected)return
      if (!box.open) {
        versions.delete(pid)
        // Keep the content for the native details exit only. A reopen or a new
        // render owns its own history and must not be cleared by this callback.
        const clear=()=>{
          if(!box.open&&reads.get(box)===token){
            mountView(null,body)
            body.replaceChildren()
          }
        }
        // Chromium does not expose ::details-content through getAnimations().
        // Match the 175ms fold in motion.css using the same speed multiplier.
        const m=window.nkMotion
        if(m?.enabled('page')&&CSS.supports('selector(::details-content)')&&
           getComputedStyle(box,'::details-content').contentVisibility==='visible'){
          m.tween('page',175,t=>{if(t===1)clear()})
        }else clear()
        return
      }
      mountView(null,body)
      body.textContent = '…';
      try {
        const history = await file(pid + '/history') || [];
        if (!box.open || !box.isConnected || reads.get(box)!==token) return;
        const before=allows('page')?body.offsetHeight:0
        versions.set(pid, {history,body});
        body.replaceChildren()
        historyView(body,pid,history,t,(a,b,graph,output)=>{
          const left=history[a],right=history[b]
          const title='− '+left.label+' / + '+right.label
          if(graph)WS.compareER(left.obj.data.er?.model,right.obj.data.er?.model,title)
          else compareView(output,left.obj.data,right.obj.data,(left.obj.database||'')!==(right.obj.database||''),t,title)
        })
        if(pid===id)NKStorage.remoteHistory(body,history);
        if(before&&history.length<=60){
          effect(body,'page',[{height:before+'px',opacity:.25,overflow:'clip'},
            {height:body.offsetHeight+'px',opacity:1,overflow:'clip'}],190,springOpen)
        }else window.nkMotion?.enter(body,'panel')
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
    folderDrops(grid,signal,(pid,folder,target)=>{
      try{
        const rows=WS.workspaceProjects(),row=rows.find(p=>p.id===pid)
        const dest=rows.find(p=>p.id===target.closest<HTMLElement>('[data-card]')?.dataset.card)
        if(!main.isConnected||!row||row.temporary||row.deleted||!dest||dest.deleted||dest.folder!==folder||row.folder===folder)return
        meta({folder},pid)
        if(find(pid).folder===folder)receipt(grid,pid,target)
        render()
      }catch(err){fail(err)}
    })
    manualOrder(grid,t,ids=>{
      if(!main.isConnected||sort.value!=='manual')return
      const all=projectOrder(WS.workspaceProjects(),order(),'manual')
      const subset=new Set(ids)
      const slots=all.filter(p=>subset.has(p.id)&&!p.deleted)
      if(slots.length!==ids.length){render();return}
      let i=0
      set(orderKey,all.map(p=>subset.has(p.id)?ids[i++]:p.id))
      render()
    },fail)
    render();
    main.ondragover = (e) => e.preventDefault();
    main.ondrop = (e) => {
      e.preventDefault();
      if (e.dataTransfer?.files[0]) importOne(e.dataTransfer.files[0]).catch(fail);
    };
    const find=(pid:string)=>{
      const item=WS.workspaceProjects().find(p=>p.id===pid)
      if(!item)throw Error(t('Project unavailable','Progetto non disponibile','项目不可用'))
      return item
    }
    const cloudWS=WS as typeof WS & {saveLocal():Promise<void>,check:(o:unknown)=>void,
      registry:import('./workspace-state').Catalogue,
      create:(name:string,data:Archive,route:null,marker:string,opts:{workspaceId:string})=>Promise<string>}
    const panel=$('#token').closest('details')!;
    const fields=['server','token','room'];
    const status=$('#server-status');
    const badge=document.createElement('small')
    panel.querySelector('summary')!.append(badge)
    const privatePrefs=document.createElement('div')
    panel.querySelector('.ws-private')!.after(privatePrefs)
    const options=connectionOptions(privatePrefs,t)
    let linked=!!draft?.uid;let request:AbortController|null=null;
    function remember(){
      if(linked)return;
      sessionStorage.setItem(sessionKey(id),JSON.stringify({
        server:v('server'),token:v('token'),room:v('room'),linked
      }));
    }
    status.addEventListener('nkdb:sync-status',()=>{
      if(request)return
      const linkedSession=sessionStorage.getItem(sessionKey(id))
      if(!linkedSession&&linked){linked=false;$('#token').value='';controls();return}
      if(!linkedSession||linked)return
      const row=JSON.parse(linkedSession)
      if(!row?.uid||!row.linked)return
      linked=true
      for(const field of fields)$('#'+field).value=row[field]??''
      controls()
    })
    function controls(){
      const unlink=panel.querySelector<HTMLButtonElement>('[data-do="unlink"]')
      if(unlink)unlink.hidden=linked
      privatePrefs.hidden=linked
      for(const field of privatePrefs.querySelectorAll('select'))field.disabled=!!request||(!crypto.subtle&&field===options.remember)
      for(const field of fields)$('#'+field).readOnly=linked||!!request;
      for(const key of ['push','pull','davList']){
        const btn=panel.querySelector<HTMLButtonElement>('[data-do="'+key+'"]');
        if(btn){btn.disabled=!!request;btn.hidden=linked}
      }
      if($('#davFiles'))$('#davFiles').disabled=linked||!!request;
      panel.querySelector<HTMLButtonElement>('[data-do="push"]')!.textContent=t('Create on server','Crea sul server','在服务器创建');
      if($('#davFiles')&&linked)$('#davFiles').hidden=true
      if(linked)$('#token').value=''
      badge.textContent=linked?t('Linked','Collegato','已关联'):t('Not linked','Non collegato','未关联')
      badge.toggleAttribute('data-linked',linked)
      status.textContent=linked?NKStorage.privateMessage()||t('Checking server…','Verifica del server…','正在检查服务器…'):''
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
    async function unlink(){
      if(linked){
        if(!await confirmAction(t,t('Save locally and disconnect? Cloud files and your local copy will be kept.','Salvare in locale e disconnettere? I file cloud e la copia locale verranno conservati.','保存到本地并断开？本地副本及服务器文件均会保留。')))return
        await cloudWS.saveLocal()
      }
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
      const sender=document.activeElement?.closest('button')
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
        {if(location.protocol==='https:')throw Error(t('HTTPS pages need an HTTPS endpoint.','Da una pagina HTTPS serve un indirizzo HTTPS.','HTTPS 页面需使用 HTTPS 服务器。'))
         if(!await confirmAction(t,t('HTTP exposes your token and project. Only continue on a trusted network.','HTTP espone token e progetto. Continua solo su una rete fidata.','HTTP 将明文传输令牌和项目，仅在可信网络继续。')+'\n'+url.origin))return}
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
        const form={server:v('server'),token:v('token'),room:name,...options.read()};
        const unsupported=t('Update the private server to enable safe sync.','Aggiorna il server privato per la sincronizzazione sicura.','请升级私人服务器以启用安全同步。');
        const exists=t('Workspace exists. Use Connect.','Workspace già presente. Usa Collega.','工作区已存在，请使用连接。');
        let snapshot;
        if(push){
          const check=await fetch(url,{headers:{Authorization:auth},redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:ctl.signal});
          await check.body?.cancel();
          if(check.ok)throw Error(exists);
          if(check.status!==404)throw Error(syncError(check.status,t));
          if(check.headers.get('X-NKDB-Sync')!=='1')throw Error(unsupported);
          dispatchEvent(new Event('nkdb:flush'));
          await cloudWS.saveLocal()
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
        if(!res.ok)throw Error(syncError(res.status,t));
        if(!panel.isConnected||ctl.signal.aborted)return;
        const tag=res.headers.get('etag');
        if(!listing&&(res.headers.get('X-NKDB-Sync')!=='1'||!/^"[^"]+"$/.test(tag||'')))throw Error(unsupported);
        if(push){
          await NKStorage.connectPrivate(id,form,url.href,tag,snapshot!,ctl.signal);
          linked=true;
          if(!sender?.isConnected||sender.dispatchEvent(new Event('nk:download',{bubbles:true,cancelable:true})))toast(t('Workspace uploaded.','Workspace caricato.','工作区已上传。'));return;
        }
        if(Number(res.headers.get('content-length'))>33554432)throw Error(invalidProject());
        const o=await readJson(await boundedBody(res,33554432,problem),0);
        if(!main.isConnected||!panel.isConnected||ctl.signal.aborted)return;
        if(listing){
          const select=$('#davFiles') as unknown as HTMLSelectElement;
          select.replaceChildren(new Option(t('Choose a workspace','Scegli un workspace','选择工作区'),''));
          if(!Array.isArray(o))throw Error(invalidProject())
          for(const filename of o)if(!/^nkdb[iv]_/.test(filename)&&/^[\w-]{1,120}\.json$/.test(filename))select.add(new Option(filename,filename.slice(0,-5)));
          select.hidden=select.length===1;
          if(select.hidden)toast(t('No workspaces','Nessun workspace','没有工作区'));
          return;
        }
        validate(o);
      if(!await reviewProjects([o],t,true)||!main.isConnected)return
        if(Object.entries(o.data).some(([k,x])=>!WS.kinds.includes(k)||!x||typeof x!=='object'))throw Error(invalidProject());
        if(o.data.er && (!Array.isArray(o.data.er.model?.entities)||!Array.isArray(o.data.er.model?.relationships)))
          throw Error(invalidProject());
        cloudWS.check(o)
        const marker='private:'+url.href
        const acquire=async()=>{
          if(ctl.signal.aborted||!panel.isConnected)return
          const existing=list().find(p=>!p.deleted&&(p as Project&{migration?:string}).migration===marker)
          let pid=existing?.id
          if(!pid){
            const names=new Set(cloudWS.registry.spaces().map(s=>s.name.toLowerCase()))
            let label=name
            for(let i=2;names.has(label.toLowerCase());i++)label=name+' ('+i+')'
            const workspaceId=cloudWS.registry.add(label)
            pid=await cloudWS.create(name,o,null,marker,{workspaceId})
          }
          if(!pid||ctl.signal.aborted||!panel.isConnected)return
          await NKStorage.connectPrivate(pid,{...form,reconnect:!!existing},url.href,tag,o,ctl.signal)
          return pid
        }
        const pid=await (navigator.locks?navigator.locks.request('nkdb:remote:'+marker,acquire):acquire())
        if(!pid)return
        if(ctl.signal.aborted||!panel.isConnected)return;
        clearTimeout(timeout);
        if(pid!==id)await NKStorage.disconnectPrivate();
        if(ctl.signal.aborted||!panel.isConnected)return;
        await open(pid);
      }catch(error){
        if(!ctl.signal.aborted){
          if(error instanceof TypeError)throw Error(syncError(0,t))
          throw error
        }
        if(timedOut)throw Error(t('Server timeout','Tempo di connessione scaduto','连接超时'));
      }finally{clearTimeout(timeout);request=null;controls();}
    };
    // A pointer activation need not focus its button. Capture before opening any dialog.
    const actionRect=(command:string)=>main.querySelector<HTMLElement>('[data-do="'+CSS.escape(command)+'"]')?.getBoundingClientRect()
    Object.assign(a, {
      dictionary:async (pid:string)=>{
        if(__EXAM__)return
        const project=await WS.readProject(pid,false)
        if(signal.aborted)return
        dictionary(project.data,t,signal,async data=>{
          await WS.replaceVersion(pid,{...project,data},project,()=>!signal.aborted&&main.isConnected,true)
          draw()
        },pid===id?target=>{WS.focusResult=target;go('er')}:undefined)
      },
      diagnose:async (pid:string)=>{
        const project=await WS.readProject(pid,false)
        if(main.isConnected)await reviewProjects([project],t,false)
      },
      push:()=>server('push'),
      pull:()=>server('pull'),
      davList:()=>server('list'),
      unlink,

      ...(__EXAM__?{}:{templates:()=>templates({t,create,dl,fail,pick})}),
      new: async () => {
        const name=await WS.ask(t('Project name','Nome progetto','项目名'),'',false,actionRect('new'))
        if(name?.trim())await management.createProject(WS.workspaceId,name.trim())
      },
      move:(pid:string)=>management.move([pid]),
      single:async(pid:string)=>dl(find(pid).name+'.nkdb',await WS.readProject(pid)),
      open: (pid:string) => (pid === id ? go('er') : open(pid)),
      pin:(pid:string)=>{meta({pinned:!find(pid).pinned},pid);markChanged(pid)},
      details:async (pid:string)=>{
        const origin=actionRect('details:'+pid)
        const item=find(pid),tags=await WS.ask(t('Tags','Tag','标签'),item.tags||'',false,origin);
        if(tags===null)return;
        const description=await WS.ask(t('Description','Descrizione','描述'),item.description||'',false,origin);
        if(description!==null){meta({tags,description},pid);render()}
      },
      star: (pid:string) => {
        meta({ star: !find(pid).star }, pid);
        markChanged(pid);
      },
      showtrash: async ()=>{
        if(sort.value==='trash'){
          sort.value=beforeTrash.sort
          $('#query').value=beforeTrash.query
          render()
          return
        }
        beforeTrash={sort:sort.value,query:v('query')}
        const count=WS.workspaceProjects().filter(p=>p.deleted).length
        const msg=count?t('Projects','Progetti','项目')+' · '+count:t('Trash is empty.','Il cestino è vuoto.','回收站为空。')
        if(!await confirmRemoval(t,msg,{browse:true}))return
        $('#sort').value='trash';$('#query').value='';render()
      },
      purge: async (pid:string)=>{
        const original=find(pid)
        if(await confirmRemoval(t,t('Delete this project and all its local versions forever?','Eliminare il progetto e tutte le versioni locali?','永久删除此项目及所有本地版本？')+' '+original.name,{label:t('Delete forever','Elimina definitivamente','永久删除')})){
          if(!original.deleted||!find(pid)?.deleted||find(pid).name!==original.name)return
          await WS.purge(pid);render();
        }
      },
      trash: async (pid:string) => {
        const original=find(pid)
        let successor:string|undefined
        const deleted=!original.deleted
        if(deleted){
          if(!await confirmRemoval(t,t('Move “'+original.name+'” to trash?','Spostare “'+original.name+'” nel cestino?','将“'+original.name+'”移入回收站？'),{trash:true}))return
          const current=find(pid)
          if(!current||current.deleted||current.name!==original.name)return
          if(NKStorage.boundProject(pid))throw Error(t('Disconnect before deleting','Scollega prima di eliminare','删除前需断开同步'))
          if(pid===id){
            if(!await canLeave()||!main.isConnected)return
            successor=WS.workspaceProjects().find(p=>p.id!==pid&&!p.deleted&&!p.temporary)?.id
              ||await create(t('Untitled','Senza titolo','未命名项目'),undefined,null)
            if(!successor)return
          }
          set('dav-active-'+pid,false);
          sessionStorage.removeItem(sessionKey(pid));
          await WS.file(pid+'/private-base',null);
          await WS.file(pid+'/dav-v2',null);
        }
        if(deleted&&(!find(pid)||find(pid).deleted||find(pid).name!==original.name||NKStorage.boundProject(pid)))return
        meta({deleted,deletedAt:deleted?Date.now():null},pid);
        if(successor){
          try{await navigate(successor,'projects')}
          catch(error){meta({deleted:false,deletedAt:null},pid);throw error}
          return
        }
        const bin=main.querySelector<HTMLElement>('[data-do=showtrash]')
        if(deleted)receipt(grid,pid,bin)
        if(!deleted){
          sort.value=json('projectSort','recent')==='manual'?'manual':'recent'
          $('#query').value=''
        }
        render()
        if(!deleted)receipt(grid,pid,bin,true)
        toast(deleted?t('Moved to Trash','Spostato nel cestino','已移到回收站'):t('Project restored','Progetto ripristinato','项目已恢复'))
      },
      rename: (pid:string) => {
        const title=Array.from(grid.querySelectorAll<HTMLElement>('[data-card]')).find(el=>el.dataset.card===pid)?.querySelector('h2')
        if(!title||title.querySelector('input'))return
        const original=WS.workspaceProjects().find(p=>p.id===pid)!
        const input=document.createElement('input')
        input.value=original.name
        input.setAttribute('aria-label',t('Project name','Nome progetto','项目名'))
        const finish=(commit:boolean)=>{
          input.onblur=null
          const name=input.value.trim()
          try{
            if(commit&&name&&name!==original.name){
              if(WS.workspaceProjects().some(p=>!p.deleted&&p.id!==pid&&p.name.toLowerCase()===name.toLowerCase()))
                throw Error(t('Name already used','Nome già in uso','名称已使用'))
              WS.renameProject(pid,name)
              WS.header()
            }
          }catch(error){fail(error)}
          title.textContent=(original.pinned?'● ':'')+(WS.workspaceProjects().find(p=>p.id===pid)?.name||original.name)
          render()
        }
        input.onkeydown=e=>{
          if(e.isComposing)return
          if(e.key==='Escape'||e.key==='Enter'){e.preventDefault();e.stopPropagation();finish(e.key==='Enter')}
        }
        input.onblur=()=>finish(true)
        title.replaceChildren(input);window.nkMotion?.enter(input,'row');input.focus();input.select()
      },
      folder:async(pid:string)=>{
        const row=find(pid),folder=await WS.ask(t('Folder','Cartella','文件夹'),row.folder||'',false,actionRect('folder:'+pid))
        if(folder!==null&&find(pid).folder===row.folder){meta({folder},pid);render()}
      },
      install: WS.install,
      untab:(pid:string)=>{set('tabs',tabs().map(p=>p.id).filter(k=>k!==pid)); WS.header();draw();},
      tab: (pid:string) => {
        set('tabs',[...new Set([...tabs().map(p=>p.id),pid])]);
        WS.header();
        render()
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
            WS.workspaceProjects()
              .filter((p) => !p.deleted)
              .map((p) => WS.readProject(p.id)),
          ),
        }),
      duplicate:(pid:string)=>management.clone(pid),
      erReport: pickER,
      report: (pid:string) => pid === id ? go('report') : open(pid, 'report'),
      import: () => pick('.er,.nkdb,.deepdb,.json', importOne),
      export: async () => dl(active.name + '.nkdb', await pack()),
      snap: async () => {
        const label = t('Version name', 'Nome versione', '版本名');
        const name = await WS.ask(label,new Date().toLocaleString());
        if (name) {
          await WS.saveAll(name)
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
        if (!await confirmAction(t,t('Replace this project? A recovery point will be kept.',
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
            pid===id?target=>{WS.focusResult=target;go('er')}:undefined,async row=>{
              try{
                const data=restoreChange(now.data,row,t)
                if(!await confirmAction(t,t('Restore only this item? Related objects will not be restored. A recovery point will be kept.',
                  'Ripristinare solo questa voce? Gli oggetti correlati restano invariati. Verrà salvato un punto di ripristino.',
                  '仅恢复此项？关联对象不会一起恢复。将保留恢复点。')+'\n'+row.path))return
                await WS.replaceVersion(pid,{...now,data},now,()=>box.isConnected&&versions.get(pid)?.history===history,true)
                if(main.isConnected)draw()
              }catch(e){fail(e)}
            })
      },
    });
  }
export {mount as mountProjects,type Hooks as ProjectHooks,type Page}
