import {syncError,type SyncPrefs} from './recovery-policy'
import {boundedBody} from './response-body'
import {readJson} from './json-reader'
import {createBackup} from './recovery-backup'
import {createCloud} from './recovery-cloud'
import {createHistory} from './recovery-history'
import {createRecoveryMerge,problem} from './recovery-merge'
import {checkSyncGraph} from './sync-graph'

type Context<F extends (e:never)=>unknown>=Parameters<F>[0]
type Services=Context<typeof createHistory>&Context<typeof createBackup>&Context<typeof createCloud>
type Project={data:Record<string,unknown>,database?:string}
type Job=SyncPrefs&{
  review?:boolean,retries?:number,waiting?:boolean,request?:Promise<void>,
  name:string,url:string,auth:string,uid:string,private?:boolean,mode:"push"|"pull"|"normal",tag:string,base:string,
  ancestor?:Project,last?:number,message?:string,pending?:boolean,failures?:number,blocked?:boolean,
  flushing?:boolean,historyError?:string,historyBusy?:boolean,historyRetry?:number,scan?:boolean,
  busy?:boolean,http?:number,ctl?:AbortController
}
type Stored=Job&{iv:Uint8Array<ArrayBuffer>,key:CryptoKey,cipher:ArrayBuffer}
declare const WS:{
  registry?:import('./workspace-state').Catalogue,workspaceId:string,autoSaveEnabled():boolean,isTemporary():boolean,hasUnsaved():boolean,saveLocal():Promise<void>,
  id:string,kinds:string[],writeFailed?:boolean,current():{name:string,deleted?:boolean},
  json(key:string,fallback:boolean):boolean,set(key:string,value:boolean):void,
  file(key:string):Promise<Stored|null>,file(key:string,value:unknown):Promise<unknown>,
  releaseVersions(uid:string):Promise<void>,syncSnapshot():Promise<Project>,
  replaceVersion(id:string,obj:Project,expected:Project,validate:()=>boolean):Promise<void>,
  check(data:unknown):void
}&Services['WS']
declare const DDB:Services['DDB']&{room:{active:boolean,guest:boolean,saveFailed?:boolean},
  ui:{toast(text:string,level:string,duration?:number):void}}
const {t,list}=WS
const {bytes,b64,digest,section,encode,unpack,restore,migrate,settings}=createBackup({WS,DDB})
const {fingerprint,mergeProject}=createRecoveryMerge({kinds:WS.kinds,check:data=>WS.check(data),digest:crypto.subtle?digest:undefined})
function mount(){
  const slot = WS.id+'/dav-v2', enabled='dav-active-'+WS.id;
  const strong = (tag:unknown):tag is string => typeof tag==="string"&& /^"[^"]*"$/.test(tag || '');
  const lock=async <T>(fn:()=>Promise<T>)=>navigator.locks ? navigator.locks.request('nkdb-'+slot,fn) : fn();
  const context=(url:string,pid:string)=>bytes(JSON.stringify([pid+'/dav-v2',url]));
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('nkdb-'+slot):null;
  let binding:Job|null=null, timer:number, refreshTimer:number, generation=0;
  const conflict=t('Cloud conflict. Changes paused. Compare both copies.', 'Conflitto cloud. Confronta le due copie.', '云端冲突，已暂停同步，请核对本机和云端副本。');
  const pendingText=()=>t('Local edits pending','Modifiche locali in attesa','有待上传的本地修改');
  const writeError=()=>t('Not synced · local write failed. Retry saving or export the model.','Non sincronizzato · salvataggio locale fallito. Riprova o esporta il modello.','未同步 · 本地写入失败，请重新保存或导出模型。');
  const reconnect=()=>t('Disconnect and reconnect this workspace.','Scollega e ricollega questo workspace.','请断开并重新连接此工作区。');
  const privacyKey=(pid:string)=>'nkdb:private-access:'+pid
  const davSessionKey='nkdb:dav-session:'+WS.id
  const sessionAuth=(uid:string)=>{try{
    const row=JSON.parse(sessionStorage.getItem(davSessionKey)||'null')
    return row?.uid===uid?row.auth:undefined
  }catch{return}}
  const syncMode=()=>binding?(binding.policy||'smart'):'local'
  const uploadKey=(job:Pick<Job,'uid'>)=>'nkdb:project-upload:'+JSON.stringify([WS.id,job.uid])
  function uploadState(){
    const job=binding
    if(!job)return
    const marker=localStorage.getItem(uploadKey(job))?.split('/')[0]
    if(job.blocked)return job.http===412?'conflict' as const:'failed' as const
    if(marker==='pending'||marker==='failed'||marker==='conflict')return marker
    if(job.pending||job.failures||job.waiting)return 'pending' as const
    return job.last?'synced' as const:undefined
  }
  async function restorePending(job:Job){
    const marker=localStorage.getItem(uploadKey(job))?.split('/')[0]
    // A previous process may have exited after committing locally but before
    // dispatching its PUT. Reuse the existing cloud baseline, never a new PUT.
    const changed=!marker&&job.mode==='normal'&&!held()&&
      await fingerprint(await WS.readProject(WS.id))!==job.base
    if(job!==binding)return
    job.pending=!!marker||!!changed
    if(marker==='conflict'){
      job.blocked=true;job.http=412;showSync(conflict)
    }else if(job.pending)showSync(pendingText())
  }
  const held=()=>!!(WS.hasUnsaved?.()||WS.isTemporary?.()||DDB.room?.guest||DDB.room?.saveFailed)
  const saveFirst=()=>t('Save the project locally first.','Salva prima il progetto in locale.','请先将项目保存到本地。')
  async function seal(auth:string,pid:string,url:string){
    const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(url,pid)},key,bytes(auth))
    return {key,iv,cipher}
  }
  async function unseal(row:Stored){
    return new TextDecoder().decode(await crypto.subtle.decrypt(
      {name:'AES-GCM',iv:row.iv,additionalData:context(row.url,WS.id)},row.key,row.cipher))
  }
  let privateError='';
  function invalidatePrivate(){
    detach();
    privateError=reconnect();
    const host=document.querySelector('#server-status');
    if(host)host.textContent=privateError;
  }
  const label=()=>WS.writeFailed || DDB.room?.saveFailed ? writeError() : binding?.pending ? pendingText() : t('Synced','Sincronizzato','已同步')+' · '+binding?.name+' · '+new Date().toLocaleTimeString();
  function showSync(message:string,warn=false){
    const status=document.querySelector('[data-sync-state]');
    if(binding?.private){
      const privateState=document.querySelector('#server-status');
      if(privateState)privateState.textContent=message;
    }else if(status) status.textContent=message;
    if(binding)binding.message=message;
    paintStatus();
    document.querySelector('#server-status')?.dispatchEvent(new Event('nkdb:sync-status'));
    document.querySelector('[data-sync-state]')?.dispatchEvent(new Event('nkdb:sync-status'));
    const tools=document.querySelector<HTMLElement>('[data-conflict]');
    if(tools){
      if(binding?.private){
        const host=document.querySelector('#server-status');
        if(host&&host.nextElementSibling!==tools)host.after(tools);
      }
      tools.hidden=!binding?.blocked;
    }
    if(warn)DDB.ui.toast(message,'warn',6500);
  }
  const transfer=new WeakMap<Job,'upload'|'download'>()
  function paintStatus(){
    window.dispatchEvent(new Event('nkdb:save-state'))
    let badge=document.getElementById('cloud-state');
    const link=document.querySelector('#wsGo');
    if(!binding||!link||!document.body.dataset.route||document.body.dataset.route==='home'){badge?.remove();return;}
    if(!badge){
      badge=document.createElement('button');
      badge.id='cloud-state';badge.className='btn';
      link.after(badge);
      badge.onclick=()=>{
        const dlg=document.createElement('dialog');
        dlg.className='ws-dialog';
        const info=document.createElement('p');
        info.style.whiteSpace='pre-line';
        info.setAttribute('role','status');
        dlg.append(info);
        const refresh=()=>{
          if(!binding)return dlg.close();
          const summary=[WS.current().name,binding.name,binding.message,
            t('Last success','Ultimo successo','上次成功同步')+' · '+(binding.last?new Date(binding.last).toLocaleString():'—'),
            binding.pending?pendingText():'',binding.historyError,binding.private?'Private Server':'WebDAV',
            binding.policy==='manual'?t('Manual','Manuale','手动同步'):t('Smart · two-way','Automatica bidirezionale','智能双向同步'),
            binding.temporary?t('Session only','Solo sessione','本次会话'):t('Remembered','Memorizzato','已记住'),
            binding.failures?t('Retries','Tentativi','重试次数')+' · '+binding.failures:''].filter(Boolean).join('\n');
          if(info.textContent!==summary)info.textContent=summary;
        };
        function action(title:string,fn:()=>void){
          const el=document.createElement('button');el.className='btn';el.textContent=title;
          el.onclick=fn;dlg.append(el);
        }
        action(t('Download','Scarica','从云端下载'),()=>{void download().catch(()=>refresh())})
        action(t('Cloud settings','Impostazioni cloud','云端设置'),()=>{
          dlg.close();location.hash='#/tools/projects';
          let n=0;const timer=setInterval(()=>{
            const node=document.querySelector(binding?.private?'#server-status':'[data-sync-state]')?.closest('details');
            if(node){node.open=true;node.scrollIntoView({block:'center'});}
            if(node||++n>40)clearInterval(timer);
          },100);
        });
        action(t('Close','Chiudi','关闭'),()=>dlg.close());
        document.body.append(dlg);dlg.showModal();refresh();
        const tick=setInterval(refresh,500);
        dlg.onclose=()=>{clearInterval(tick);dlg.remove();};
      };
    }
    badge.setAttribute('aria-busy',String(!!binding.busy&&navigator.onLine))
    badge.dataset.status=!navigator.onLine?'offline':binding.blocked?'paused':binding.failures?'retry':binding.busy?'active':'idle'
    badge.title=binding.message||'WebDAV';
    const phase=!navigator.onLine?'offline':binding.blocked?
      binding.http===412?'conflict':binding.http===401||binding.http===403?'auth':'failed':
      binding.busy?transfer.get(binding)||'checking':binding.failures?'retry':
      binding.pending||binding.historyError?'pending':binding.last?'synced':'idle'
    const icons={offline:'M4 3L20 21',conflict:'M12 9V13M12 16V16.2',auth:'M10 12V10A2 2 0 0 1 14 10V12M9 12H15V16H9Z',failed:'M9 10L15 16M9 16L15 10',upload:'M12 16V9M9 12L12 9L15 12',download:'M12 9V16M9 13L12 16L15 13',checking:'M9 13H9.2M12 13H12.2M15 13H15.2',retry:'M15 13A3 3 0 1 1 12 10L14 10M12 8L14 10L12 12',pending:'M12 12V13',synced:'M8 13L11 16L16 10',idle:''}
    if(!badge.querySelector('.nk-cloud-mark')){
      const icon=document.createElementNS('http://www.w3.org/2000/svg','svg')
      icon.setAttribute('viewBox','0 0 24 24')
      icon.setAttribute('aria-hidden','true')
      icon.setAttribute('width','19')
      icon.setAttribute('height','19')
      icon.classList.add('nk-cloud-mark')
      for(const path of ['M6 19A5 5 0 0 1 5 9A7 7 0 0 1 18.5 9A5 5 0 0 1 18 19Z','']){
        const line=document.createElementNS(icon.namespaceURI!,'path')
        line.setAttribute('d',path);icon.append(line)
      }
      badge.replaceChildren(icon,document.createTextNode(''))
    }
    if(badge.dataset.phase!==phase){
      const glyph=badge.querySelector('.nk-cloud-mark path:last-child')!
      glyph.setAttribute('d',icons[phase])
      badge.dataset.phase=phase
    }
    badge.lastChild!.nodeValue=' '+(!navigator.onLine?t('Offline','Offline','离线'):binding.historyError?t('History pending','Cronologia in attesa','历史待同步'):binding.blocked?t('Paused','In pausa','暂停'):binding.busy?t('Syncing','Sincronizzo','同步中'):binding.failures?t('Retry','Riprova','重试'):binding.pending?t('Pending','In attesa','待上传'):t('Cloud','Cloud','云端'));
  }
  addEventListener('offline',paintStatus);
  new MutationObserver(paintStatus).observe(document.body,{attributes:true,attributeFilter:['data-route']});
  function detach(){
    generation++;
    clearTimeout(timer);
    clearTimeout(refreshTimer);
    binding?.ctl?.abort();
    binding=null;paintStatus();
  }
  const privateKey=(pid:string)=>'nkdb:private:'+pid;
  const privateSlot=(pid:string)=>pid+'/private-base';
  function privateSession():{uid:string,linked:boolean,url:string,room:string,token:string}|null{
    try{return JSON.parse(sessionStorage.getItem(privateKey(WS.id))||'null');}
    catch{return null;}
  }
  const whole=()=>!!WS.registry?.active()?.cloud
  const occupied=()=>t('Disconnect the other sync service first.','Scollega prima l’altro servizio di sincronizzazione.','请先断开另一项同步服务。');
  async function connectPrivate(pid:string,form:object,url:string,tag:string|null,source:Project,signal?:AbortSignal){
    const cfg=form as SyncPrefs&{reconnect?:boolean,room:string,token:string,server:string}
    if(pid===WS.id && held())throw Error(saveFirst());
    if(whole())throw Error(occupied())
    if(pid===WS.id && (binding||WS.json(enabled,false)))throw Error(occupied());
    if(!strong(tag))throw problem(428);
    const uid=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    const ancestor={data:source.data,database:source.database||''};
    const base=await fingerprint(source);
    signal?.throwIfAborted();
    const review=!!cfg.reconnect&&await fingerprint(await WS.readProject(pid))!==base
    if(cfg.reconnect&&WS.json('dav-active-'+pid,false))throw Error(occupied())
    const temporary=cfg.temporary!==false||!crypto.subtle
    const credentials=temporary?{}:await seal('Bearer '+cfg.token.trim(),pid,url)
    signal?.throwIfAborted()
    await WS.file(privateSlot(pid),{uid,ancestor,tag,last:Date.now(),mode:'normal',base,url,name:cfg.room,
      review,policy:cfg.policy||'manual',history:cfg.history||'manual',temporary,...credentials});
    signal?.throwIfAborted();
    if(temporary){
      sessionStorage.setItem(privateKey(pid),JSON.stringify({...form,url,uid,linked:true}));
    }else{
      sessionStorage.setItem(privateKey(pid),JSON.stringify({server:cfg.server,url,room:cfg.room,uid,linked:true}));
    }
    WS.set(privacyKey(pid),!temporary)
    if(pid===WS.id)await resume();
  }
  async function disconnectPrivate(){
    const uid=privateSession()?.uid|| (binding?.private?binding.uid:undefined);
    WS.set(privacyKey(WS.id),false)
    sessionStorage.removeItem(privateKey(WS.id));
    if(binding?.private){detach();channel?.postMessage('private-stop');showSync('')}
    const resolve=document.querySelector<HTMLElement>('#server-status + [data-conflict]');
    if(resolve){
      resolve.hidden=true;
      resolve.querySelector('[data-choices]')?.remove();
      document.querySelector('[data-sync-state]')?.after(resolve);
    }
    if(uid)await lock(async()=>{
      if((await WS.file(privateSlot(WS.id)))?.uid===uid)await WS.file(privateSlot(WS.id),null);
      await WS.releaseVersions(uid);
    });
  }
  async function stopSync(expected=binding?.uid){
    const job=binding
    if(job&&expected!==job.uid)throw problem(412)
    if(job?.private)return disconnectPrivate();
    await lock(async()=>{
      const row=await WS.file(slot)
      if(binding!==job||row?.uid!==expected)throw problem(412)
      await WS.file(slot,null)
      sessionStorage.removeItem(davSessionKey)
      detach()
      WS.set(enabled,false)
      channel?.postMessage('stop')
      showSync(t('Sync off','Sincronizzazione disattivata','已停止并清除同步授权'))
      if(expected){
        localStorage.removeItem(uploadKey({uid:expected}))
        await WS.releaseVersions(expected)
      }
    })
  }
  async function bind(job:Job){
    if(whole())throw Error(occupied())
    if(binding?.private||privateSession()?.uid||WS.json(privacyKey(WS.id),false))throw Error(occupied());
    if(held())throw Error(saveFirst())
    const previous=binding,token=generation
    {
      const temporary=job.temporary!==false||!crypto.subtle
      const credentials=temporary?{}:await seal(job.auth,WS.id,job.url)
      const {auth,...info}=job;
      await lock(async()=>{
        const row=await WS.file(slot)
        if(token!==generation||binding!==previous||previous&&row?.uid!==previous.uid)throw problem(412)
        // A new connection can point at a different account even on the
        // same URL. Keep old versions local instead of forwarding their queue.
        if(row?.uid)await WS.releaseVersions(row.uid)
        if(token!==generation||binding!==previous)throw problem(412)
        if(temporary)sessionStorage.setItem(davSessionKey,JSON.stringify({uid:job.uid,auth}))
        else sessionStorage.removeItem(davSessionKey)
        await WS.file(slot,{...credentials,...info,temporary})
        WS.set(enabled,true)
        channel?.postMessage('reset')
      })
    }
    if(token!==generation||binding!==previous)throw problem(412)
    detach()
    binding=job;
    showSync(t('Syncing…','Sincronizzazione…','正在同步…'));
    await sync('connect');
  }
  async function resume(){
    detach();privateError='';
    const token=generation;
    try {
      let session=privateSession();
      if(!session?.linked&&WS.json(privacyKey(WS.id),false)){
        const row=await WS.file(privateSlot(WS.id))
        if(token!==generation)return
        if(!row||row.temporary||!row.key)return invalidatePrivate()
        session={uid:row.uid,linked:true,url:row.url,room:row.name,token:''}
        sessionStorage.setItem(privateKey(WS.id),JSON.stringify({...session,server:new URL('.',row.url).href}))
      }
      if(session?.uid && session.linked){
        const row=await WS.file(privateSlot(WS.id));
        if(token!==generation)return;
        if(!row||row.uid!==session.uid||WS.json(enabled,false))return invalidatePrivate();
        const auth=row.key?await unseal(row):'Bearer '+session.token.trim()
        if(token!==generation)return
        if(row.url&&session.url!==row.url)return invalidatePrivate()
        binding={...row,temporary:!row.key,private:true,url:session.url,name:session.room,auth};
        if(row.review){binding.blocked=true;binding.http=412;showSync(conflict);return}
        await restorePending(binding)
        if(token!==generation||!binding||binding.blocked)return
        showSync(t('Checking server…','Verifica del server…','正在检查服务器…'));
        schedule(250);
        return;
      }
      if(!WS.json(enabled,false))return;
      const row=await WS.file(slot);
      if(!row||token!==generation)return;
      const auth=row.temporary?sessionAuth(row.uid):await unseal(row)
      if(!auth||token!==generation)return
      binding={url:row.url,name:row.name,auth,uid:row.uid,tag:row.tag,base:row.base,ancestor:row.ancestor,last:row.last,mode:row.mode,
        policy:row.policy,history:row.history,temporary:row.temporary};
      await restorePending(binding)
      if(token!==generation||!binding||binding.blocked)return
      showSync(t('Checking cloud…','Verifica cloud…','正在检查云端…'))
      schedule(300);
    } catch {if(token!==generation)return;if(privateSession()?.uid)return invalidatePrivate();showSync(t('Reconnect WebDAV','Ricollega WebDAV','请重新连接 WebDAV'),true);}
  }
  if(channel) channel.onmessage=e=>{
    if(e.data==='stop'&&!binding?.private)detach();
    else if(e.data==='private-stop'&&binding?.private){sessionStorage.removeItem(privateKey(WS.id));detach()}
    else if(e.data==='reset')resume();
    else if(e.data==='changed')DDB.ui.toast(t('Updated in another tab. Reload before editing.','Aggiornato in un’altra scheda. Ricarica prima di modificare.','其他标签页已更新，请刷新后再编辑。'),'warn');
  };
  function schedule(ms=1500){
    if(!binding||binding.blocked)return;
    clearTimeout(timer);
    timer=setTimeout(()=>sync(),ms);
  }
  async function saveTag(job:Job,tag:string|null,base:string,source:Project,publishMerge=false){
    if(job!==binding)return
    const ancestor={data:source.data,database:source.database||''};
    const last=Date.now();
    if(!strong(tag))throw problem(428);
    {
      const row=await WS.file(job.private?privateSlot(WS.id):slot);
      if(row?.uid!==job.uid || job!==binding)return;
      await WS.file(job.private?privateSlot(WS.id):slot,{...row,tag,base,ancestor,last,mode:'normal',review:false});
    }
    if(job!==binding)return
    Object.assign(job,{tag,base,ancestor,last,mode:'normal',failures:0});
    showSync(publishMerge?pendingText():label());
  }
  async function call(job:Job,method:string,headers:Record<string,string>,body?:string){
    if(job.private&&(privateSession()?.uid!==job.uid||WS.json(enabled,false)))throw problem(409);
    if(method==='PUT'&&(!strong(headers['If-Match'])||held()))throw problem(409)
    if(job===binding&&job.busy){transfer.set(job,method==='GET'?'download':'upload');paintStatus()}
    if(job.private&&method==='PUT')method='POST';
    const response=await fetch(job.url,{method,headers:{Authorization:job.auth,...headers},body,
      credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:job.ctl?.signal});
    if(job.private&&response.ok&&response.headers.get('X-NKDB-Sync')!=='1')throw problem(428);
    if(!response.ok && response.status!==304)throw problem(response.status);
    return response;
  }
  type Direction='auto'|'upload'|'download'|'connect'
  async function sync(direction:Direction='auto'){
    const job=binding
    if(!job)return
    if(direction==='auto'&&job.request)return
    if(job.request)await job.request
    if(job!==binding||job.request)return
    if(job.blocked&&direction!=='download'&&(direction==='auto'||job.http===412))return
    if(held()){
      job.waiting=true
      showSync(WS.writeFailed?writeError():DDB.room?.guest?t('Guest · local only','Ospite · solo locale','访客仅本地保存'):saveFirst())
      return
    }
    job.waiting=false
    job.blocked=false
    const request=job.request=execute(direction)
    try{await request}finally{if(job.request===request)job.request=undefined}
  }
  async function explicit(direction:'upload'|'download'){
    const job=binding
    if(!job)throw Error(reconnect())
    if(job.busy&&job.request)await job.request
    if(job!==binding)throw Error(reconnect())
    await sync(direction)
    if(job!==binding||!navigator.onLine||job.blocked||job.busy||job.failures||job.waiting||job.pending&&direction==='upload')
      throw Object.assign(Error(job.message||reconnect()),{status:job.http})
  }
  const saveAndUpload=()=>explicit('upload')
  const download=()=>explicit('download')
  async function execute(direction:Direction){
    const job=binding;
    if(!job||job.busy||job.blocked)return;
    if(job.policy==='manual'&&direction==='auto'&&(!WS.autoSaveEnabled?.()||!job.pending||job.mode!=='normal')){
      if(!job.pending&&job.mode==='normal')showSync(label())
      return
    }
    const marker=uploadKey(job)
    if(!navigator.onLine){
      job.pending=true
      if(direction==='upload')localStorage.setItem(marker,'pending')
      showSync(WS.writeFailed?writeError():t('Offline','Offline','离线'));return
    }
    if(WS.current().deleted)return stopSync();
    transfer.delete(job)
    job.busy=true;job.http=0
    showSync(direction==='upload'?t('Uploading…','Caricamento…','正在上传…'):t('Checking revisions…','Verifica delle versioni…','正在检查版本…'))
    const controller=job.ctl=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),45000);
    let delivery:string|null=null
    try {
      await lock(async()=>{
        if(job!==binding)return;
        {
          const row=await WS.file(job.private?privateSlot(WS.id):slot);
          if(row?.uid!==job.uid)return job.private?invalidatePrivate():detach();
          if(row.review&&row.mode==='normal')throw problem(412)
          Object.assign(job,{tag:row.tag,base:row.base,ancestor:row.ancestor,last:row.last,mode:row.mode,policy:row.policy,history:row.history});
          if(!strong(job.tag))throw problem(428)
        }
        if(direction==='upload'||job.pending||job.mode==='push'){
          delivery='pending/'+Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
          localStorage.setItem(marker,delivery)
        }else delivery=localStorage.getItem(marker)
        job.pending=false;job.flushing=true;
        let snapshot;
        try {snapshot=await WS.syncSnapshot();} finally {job.flushing=false;}
        const local=await fingerprint(snapshot);
        if(WS.writeFailed)throw Object.assign(Error(),{draftFailed:true});
        if(held()){job.waiting=true;showSync(saveFirst());return}
        if(job.mode!=='normal'&&job.base!==local)throw problem(412);
        const changed=local!==job.base
        if(job.policy==='manual'&&job.mode==='normal'&&direction!=='download'&&!changed){
          showSync(label());return
        }
        if(job!==binding)return;
        let concurrent=direction==='download'&&changed
        if(direction!=='download'&&(job.mode==='push'||(job.mode==='normal' && changed))){
          const body=JSON.stringify(snapshot);
          if(bytes(body).length>(job.private?33554432:67108864))throw problem(413);
          try {
          const res=await call(job,'PUT',{'Content-Type':'application/json','If-Match':job.tag},body);
          if(job===binding){
            await saveTag(job,res.headers.get('etag'),local,snapshot)
            job.retries=0
          }
          return;
          } catch(e){
            if((e as {status?:number})?.status!==412||job.mode!=='normal'||!job.ancestor)throw e;
            if((job.retries=(job.retries||0)+1)>3)throw problem(412)
            concurrent=true;
          }
        }
        const res=await call(job,'GET',concurrent?{}:job.mode==='pull'?{'If-Match':job.tag}:{'If-None-Match':job.tag});
        if(job!==binding)return;
        // A provider ignoring If-Match may return another revision or an
        // invalid 304. Neither confirms the version chosen for restoration.
        if(job.mode==='pull' && (res.status===304 || res.headers.get('etag')!==job.tag)){
          await res.body?.cancel();
          throw problem(412);
        }
        if(res.status===304 && concurrent)throw problem(412);
        if(res.status===304){
          if(!job.ancestor)await saveTag(job,job.tag,local,snapshot);
          else {job.failures=0;showSync(label());}
          return;
        }
        const tag=res.headers.get('etag');
        if(!strong(tag))throw problem(428);
        const sizeLimit=job.private?33554432:67108864;
        let remote=await readJson(await boundedBody(res,sizeLimit,problem),0);
        if(remote?.format!=='deepDB/2'||!remote.data||Array.isArray(remote.data)||typeof remote.data!=='object'||
          (remote.data.er && (!Array.isArray(remote.data.er.model?.entities)||!Array.isArray(remote.data.er.model?.relationships))))throw problem(422);
        if(typeof remote.name!=='string'||!remote.name.trim()||Object.keys(remote.data).some(k=>!WS.kinds.includes(k)||!remote.data[k]||typeof remote.data[k]!=='object')||
          (!Object.keys(remote.data).length&&!remote.database&&(Object.keys(snapshot.data).length||snapshot.database))||
          (remote.database!==undefined&&typeof remote.database!=='string'))throw problem(422)
        try{WS.check(remote.data);if(remote.database)atob(remote.database)}catch{throw problem(422)}
        checkSyncGraph(remote.data.er);
        const incoming=remote;
        if(concurrent){
          if(direction==='download'&&tag===job.tag){
            job.pending=true;showSync(pendingText());return
          }
          if(!job.ancestor||job.policy==='manual'||direction==='download')throw problem(412)
          remote=mergeProject(job.ancestor,snapshot,remote)
        }
        const next=await fingerprint(remote);
        if(job!==binding)return;
        if(next!==local){
          if(held() || DDB.room.active || DDB.room.guest || document.querySelector('[contenteditable=true]:focus,textarea:focus,input:focus') || document.hidden){
            job.waiting=true;showSync(t('Cloud update waiting for idle editor','Aggiornamento in attesa','等待结束编辑或协作后再更新'));return;
          }
          if(!concurrent && local!==job.base)throw problem(412);
          await WS.replaceVersion(WS.id,remote,snapshot,()=>job===binding&&!held());
        }
        try {
          const remoteBase=await fingerprint(incoming)
          // A merged local revision still needs its own conditional upload.
          // Recording the remote baseline must never advertise that upload as complete.
          const publishMerge=concurrent&&next!==remoteBase
          await saveTag(job,tag,remoteBase,incoming,publishMerge);
          if(job===binding && publishMerge){
            if(!held()&&!DDB.room?.active){
              const body=JSON.stringify(remote)
              if(bytes(body).length>sizeLimit)throw problem(413)
              const res=await call(job,'PUT',{'Content-Type':'application/json','If-Match':tag},body)
              if(job===binding){
                await saveTag(job,res.headers.get('etag'),next,remote)
              }
            }else job.pending=true
          }
          job.retries=0
        } finally {
          if(next!==local){
            channel?.postMessage('changed');
            if(document.body.dataset.route==='projects') document.querySelector('.view-tool')?.dispatchEvent(new Event('ws:refresh'));
            else if(document.body.dataset.route!=='home')location.reload();
          }
        }
      });
    } catch(cause){
      if(job!==binding)return;
      const err={
        status:cause instanceof SyntaxError?422:Number((cause as {status?:number})?.status)||0,
        draftFailed:(cause as {draftFailed?:boolean})?.draftFailed
      }
      job.http=err.status||0;
      if(delivery&&localStorage.getItem(marker)===delivery&&job.http>=400)
        localStorage.setItem(marker,job.http===412?'conflict':'failed')
      if(err.draftFailed){
        job.pending=true;
        job.failures=(job.failures||0)+1;
        showSync(writeError());
      }else if(err.status>=400 && err.status<500 && err.status!==429 || err.status===507){
        job.blocked=true;
        showSync(err.status===412 ? conflict : syncError(err.status,t),true);
      }else{
        job.failures=(job.failures||0)+1;
        job.pending=true;showSync(syncError(err.status,t),job.failures===1);
      }
    } finally {
      clearTimeout(timeout);
      if(delivery&&job===binding&&!job.blocked&&!job.pending&&!job.waiting&&!job.failures&&
        localStorage.getItem(marker)===delivery)localStorage.removeItem(marker)
      job.busy=false;paintStatus();document.querySelector('[data-sync-state]')?.dispatchEvent(new Event('nkdb:sync-status'));
      if(job===binding&&!job.blocked){
        if(job.pending&&!job.failures)schedule(250);
        if(!job.failures&&!job.waiting&&!held()&&!job.pending){
          if(job.scan!==false && !((job.historyRetry??0)>Date.now()))drain(job);
          else if(!job.historyBusy)historyNotice(job);
        }
        clearTimeout(refreshTimer);
        if(job.policy!=='manual'||job.failures||job.mode!=='normal')refreshTimer=setTimeout(sync,job.failures?Math.min(60000,1500*2**job.failures):job.private?5000:20000);
      }
    }
  }
  window.addEventListener('online',()=>schedule(50));
  window.addEventListener('focus',()=>schedule(500));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(100);});
  window.addEventListener('nkdb:write-failed',()=>{
    if(binding){binding.pending=true;showSync(writeError());}
  });
  window.addEventListener('nkdb:local-committed',()=>{
    if(binding&&!binding.flushing&&!binding.blocked){
      binding.pending=true
      schedule(800)
    }
  })
  window.addEventListener('nkdb:changed',()=>{
    if(binding&&!binding.flushing){
      binding.pending=true;
      if(!binding.blocked)showSync(WS.writeFailed?writeError():pendingText());
      if(binding.policy!=='manual')schedule();
    }
  });
  async function configure({policy,history}:SyncPrefs){
    const job=binding
    if(!job||!policy||!history||job.busy||job.historyBusy)throw problem(409)
    await lock(async()=>{
      const key=job.private?privateSlot(WS.id):slot
      const row=await WS.file(key)
      if(!row||row.uid!==job.uid||job!==binding||job.busy)throw problem(409)
      await WS.file(key,{...row,policy,history})
      if(job!==binding)return
      Object.assign(job,{policy,history,scan:history!=='local'})
      if(history==='local'){job.historyError='';job.historyRetry=0}
      WS.set('sync-history-'+WS.id,history!=='local')
      channel?.postMessage('reset')
      if(policy==='smart')schedule(50)
      historyNotice(job)
    })
  }
  const {queueVersion,remoteHistory,drain,historyNotice}=createHistory({
    WS,held,get binding(){return binding},privateSession,privateSlot,slot,problem,strong,bytes,b64,t,paintStatus,restore,configure
  })
  const cloud=createCloud({WS,DDB,get binding(){return binding},t,section,bytes,b64,restore,
    fingerprint,bind,stopSync,strong,mergeProject,lock,privateSlot,slot,saveTag,showSync,pendingText,channel,
    held,sync,saveAndUpload,download,configure,occupied,list})
  void resume()
  function boundProject(pid:string){
    if(pid===WS.id&&binding||WS.json('dav-active-'+pid,false)||WS.json(privacyKey(pid),false))return true
    try{return !!JSON.parse(sessionStorage.getItem(privateKey(pid))||'null')?.uid}catch{return true}
  }
  const storage={boundProject,saveAndUpload,download,syncMode,uploadState,uploadOwner:()=>binding?.uid||'',isLinked:()=>!!binding,queueVersion,remoteHistory,connectPrivate,disconnectPrivate,privateMessage:()=>binding?.private?binding.message:privateError,
    canPublish:()=>!whole()&&!binding&&!WS.json(enabled,false),
    syncPrivate:async()=>{if(binding?.private){await WS.saveLocal();await saveAndUpload()}else await resume();},cloud,settings,encode,unpack,restore,migrate};
  Object.assign(window,{NKStorage:storage})
}
mount()
