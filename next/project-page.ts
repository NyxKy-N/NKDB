import {tabs as projectTabs,cards,type Project,type Translate} from './projects'
import {projects} from './workspace'
type Archive={name:string,format:string,data:Record<string,{model?:{entities?:unknown[],relationships?:unknown[]}}>,database?:string}
type Version={at:number,author:string,label:string,manual?:boolean,recovery?:boolean,obj:Archive}
type Task=(...args:never[])=>unknown
type Page={main:HTMLElement,$:(selector:string)=>HTMLInputElement,v:(id:string)=>string,actions:Record<string,Task>,draw:()=>void}
type Hooks={id:string,t:Translate,list:()=>Project[],current:()=>Project,modules:{report:()=>string},
 file:(name:string)=>Promise<Version[]>,meta:(p:Omit<Partial<Project>,'deletedAt'>&{deletedAt?:number|null},id:string)=>void,
 open:(id:string,page?:string)=>Promise<void>,create:(name:string|null,data?:Archive,route?:null)=>Promise<string>,
 set:(name:string,value:unknown)=>void,json:(name:string,fallback:string)=>string,pack:()=>Promise<Archive>,snapshot:(name:string)=>Promise<void>,
 esc:(v:unknown)=>string,row:(...values:string[])=>string,button:(id:string,name:string)=>string,fold:(title:string,html:string)=>string,
 toast:(s:string)=>void,fail:(e:unknown)=>void,pre:(s:string)=>string,diff:(a:Archive['data'],b:Archive['data'])=>string,
 pick:(accept:string,fn:(f:File)=>unknown)=>void,pickER:Task,reportFrom:(file:File,o:unknown)=>Promise<unknown>,
 dl:(name:string,data:unknown)=>void,go:(k:string)=>void,desktop:boolean}
declare const WS:{tabs:()=>Project[],readProject:(id:string)=>Promise<Archive>,file:(name:string,v:null)=>Promise<void>,
 cleanLocal:(id:string,rows:Version[])=>Promise<number>,ask:(label:string,init?:string)=>Promise<string|null>,
 purge:(id:string)=>Promise<void>,syncSnapshot:()=>Promise<Archive>,header:()=>void,install:Task,kinds:string[],
 replaceVersion:(pid:string,o:Archive)=>Promise<void>,compareER:(a:unknown,b:unknown,label:string)=>void}
declare const NKStorage:{restore:(o:unknown)=>Promise<void>,unpack:(o:unknown)=>Promise<unknown>,
 migrate:(o:Archive,i:number)=>Promise<string>,remoteHistory:(el:HTMLElement,rows:Version[])=>void,cloud:(el:HTMLElement)=>void,
 privateMessage:()=>string,disconnectPrivate:()=>Promise<void>,syncPrivate:()=>Promise<void>,canPublish:()=>boolean,
 connectPrivate:(pid:string,form:object,url:string,tag:string|null,o:Archive,signal?:AbortSignal)=>Promise<void>}
declare const DDB:{room:{active:boolean,saveTogether:(name:string)=>Promise<void>},ui:{prompt:(opts:object)=>Promise<string|null>}}
async function mount({main,$,v,actions:a,draw}:Page,dockerDAV:boolean,
 {id,t,list,current,modules,file,meta,open,create,set,json,pack,snapshot,esc,row,button,fold,toast,fail,pre,diff,pick,pickER,reportFrom,dl,go,desktop}:Hooks){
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
      const text = await f.text();
      let o;
      try { o = JSON.parse(text); } catch { throw Error(invalidProject()); }
      if(o?.format==='nkdb/backup-1'){
        await NKStorage.restore(await NKStorage.unpack(o));draw();return;
      }
      if(o?.format==='nkdb/locked-1')throw Error(t('Use Settings · Storage and recovery to enter the password.','Inserisci la password in Impostazioni · Archiviazione e ripristino.','请在设置的存储与恢复中输入密码。'));
      if (o?.format === 'deepDB/batch' && Array.isArray(o.projects)) {
        o.projects.forEach(validate);
        for (const [i,x] of o.projects.entries())await NKStorage.migrate(x,i);
        draw();
        return;
      }
      if (o?.format !== 'deepDB/2' && (o?.model || o?.entities || o?.itemsArray || o?.erDesign)) return reportFrom(f, o);
      validate(o);
      const pid=await NKStorage.migrate(o,0);
      open(pid);
    };
    projects(main,t,endpoint,dockerDAV,!!desktop);
    const render = () => {
      versions.clear();
      const mode=v('sort'),query=v('query').trim().toLowerCase(),all=list()
      $('#trash-info').textContent=mode==='trash'?t('Restore any time. Permanent deletion is available after 30 days. Cloud files are kept.','Ripristino sempre disponibile. Eliminazione definitiva dopo 30 giorni. I file cloud restano intatti.','随时可恢复，满 30 天后可手动彻底删除。云端文件不会删除。'):'';
      $('#sort option[value="trash"]').textContent=t('Trash','Cestino','回收站')+' ('+all.filter(p=>p.deleted).length+')';
      const items = all
        .filter(
          (p) =>
            !!p.deleted === (mode === 'trash') &&
            (mode !== '★' || p.star) &&
            [p.name, p.folder,p.tags,p.description].join(' ').toLowerCase().includes(query),
        )
        .sort((x, y) => Number(!!y.pinned)-Number(!!x.pinned)||(mode === 'A–Z' ? x.name.localeCompare(y.name) : y.updated - x.updated));
      projectTabs($('.ws-tabs'),tabs(),id)
      cards($('.ws-cards'),items,id,t,modules.report())
    };
    main.addEventListener('toggle', async e => {
      const box = e.target as HTMLDetailsElement;
      if (!box.matches('.ws-versions')) return;
      const pid = box.dataset.project!, body = box.lastElementChild as HTMLElement;
      const token=Symbol()
      reads.set(box,token)
      if (!box.open) { versions.delete(pid); body.replaceChildren(); return; }
      body.textContent = '…';
      try {
        const history = await file(pid + '/history') || [];
        if (!box.open || !box.isConnected || reads.get(box)!==token) return;
        versions.set(pid, {history,body});
        const manual:string[] = [], automatic:string[] = [];
        history.forEach(({label, at, author, manual:saved, recovery}, i) => {
          const key = i + ':' + pid;
          const target = recovery || (saved ?? (label !== 'Auto')) ? manual : automatic;
          target.push('<section><b>' + esc(label) + '</b><small>' + esc(author) + ' · ' +
            esc(new Date(at).toLocaleString()) + '</small>' + row(
              button('graph:' + key,t('ER changes','Modifiche ER','图形对比')),
              button('diff:' + key,t('Compare','Confronta','对比')),
              button('restore:' + key,t('Restore','Ripristina','恢复')),
              button('removeVersion:' + key,t('Delete locally','Elimina in locale','删除本地版本'))) +
              '<div data-diff="' + i + '"></div></section>');
        });
        const logicalSize=new Blob([JSON.stringify(history)]).size;
        body.innerHTML = '<small>'+history.length+' / 30 · '+t('History in export','Cronologia esportata','导出时历史大小')+' '+(logicalSize/1048576).toFixed(2)+' MiB</small><strong>' + t('Manual saves','Salvataggi manuali','手动保存') + '</strong>' +
          (manual.join('') || '<p>' + t('No saves yet','Nessun salvataggio','暂无手动版本') + '</p>') +
          (automatic.length ? fold(t('Automatic','Automatici','自动保存'),automatic.join('')) : '');
        if(automatic.length)body.insertAdjacentHTML('beforeend',button('trimVersions:'+pid,t('Clear local autosaves','Elimina salvataggi automatici locali','清理本地自动版本')));
        if(pid===id)NKStorage.remoteHistory(body,history);
      } catch(err) { if(reads.get(box)===token&&box.isConnected){body.textContent='—';fail(err)} }
    }, true);
    NKStorage.cloud(main);
    const view=$('#card-view');
    const applyView=()=>$('.ws-cards').classList.toggle('ws-list',view.value==='list');
    view.value=json('projectView','cards')==='list'?'list':'cards';
    applyView();
    view.onchange=()=>{set('projectView',view.value);applyView();};
    $('#sort').onchange = $('#query').oninput = render;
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
      push:()=>server('push'),
      pull:()=>server('pull'),
      davList:()=>server('list'),
      unlink,
      resume: () => go('er'),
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
        if(!deleted)$('#sort').value='recent';
        render();
      },
      rename: async (pid:string) => {
        const p = find(pid),
          name = await WS.ask(t('Name', 'Nome', '名称'), p.name);
        if (!name) return;
        meta({ name, folder: await WS.ask(t('Folder', 'Cartella', '文件夹'), p.folder || '') ?? p.folder }, pid);
        draw();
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
        const {obj,label} = versions.get(pid)!.history[i];
        if (!confirm(t('Replace this project? A recovery point will be kept.',
          'Sostituire il progetto? Verrà conservato un punto di ripristino.',
          '替换此项目？系统会先保留恢复点。') + '\n' + find(pid).name + ' · ' + label)) return;
        await WS.replaceVersion(pid,obj);
        if (pid === id) return open(pid);
        toast(t('Project restored','Progetto ripristinato','项目已恢复'));
        draw();
      },
      graph: async (i:number,pid:string) => {
        const version = versions.get(pid)!.history[i];
        WS.compareER(version.obj.data.er?.model,(await WS.readProject(pid)).data.er?.model,version.label);
      },
      diff: async (i:number,pid:string) => {
        const {history,body} = versions.get(pid)!;
        const box = body.querySelector('[data-diff="' + i + '"]')!;
        if (box.childElementCount) return box.replaceChildren();
        const old = history[i].obj, now = await WS.readProject(pid);
        const changes = diff(old.data,now.data);
        box.innerHTML = '<small>' + t('− Saved / + Current','− Salvato / + Attuale','− 历史版本 / + 当前项目') +
          '</small>' + pre(changes.slice(0,30000) + (changes.length > 30000 ? '…' : '') +
            ((old.database || '') !== now.database ? '\n' + t('Database changed','Database modificato','数据库有变更') : ''));
      },
    });
  }
export {mount as mountProjects,type Hooks as ProjectHooks,type Page}
