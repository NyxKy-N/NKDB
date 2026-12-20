import {readJson} from './json-reader'
import {createBackup} from './recovery-backup'
import {createCloud} from './recovery-cloud'
import {createHistory} from './recovery-history'
import {createRecoveryMerge,problem} from './recovery-merge'
import {checkSyncGraph} from './sync-graph'

type Context<F extends (e:never)=>unknown>=Parameters<F>[0]
type Services=Context<typeof createHistory>&Context<typeof createBackup>&Context<typeof createCloud>
type Project={data:Record<string,unknown>,database?:string}
type Job={
  name:string,url:string,auth:string,uid:string,private?:boolean,mode:"push"|"pull"|"normal",tag:string,base:string,
  ancestor?:Project,last?:number,message?:string,pending?:boolean,failures?:number,blocked?:boolean,
  flushing?:boolean,historyError?:string,historyBusy?:boolean,historyRetry?:number,scan?:boolean,
  busy?:boolean,http?:number,ctl?:AbortController
}
type Stored=Job&{iv:Uint8Array<ArrayBuffer>,key:CryptoKey,cipher:ArrayBuffer}
declare const WS:{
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
  const context=(url:string)=>bytes(JSON.stringify([slot,url]));
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('nkdb-'+slot):null;
  let binding:Job|null=null, timer:number, refreshTimer:number, generation=0;
  const conflict=t('Cloud conflict. Changes paused. Compare both copies.', 'Conflitto cloud. Confronta le due copie.', '云端冲突，已暂停同步，请核对本机和云端副本。');
  const pendingText=()=>t('Local edits pending','Modifiche locali in attesa','有待上传的本地修改');
  const writeError=()=>t('Not synced · local write failed. Retry saving or export the model.','Non sincronizzato · salvataggio locale fallito. Riprova o esporta il modello.','未同步 · 本地写入失败，请重新保存或导出模型。');
  const reconnect=()=>t('Disconnect and reconnect this workspace.','Scollega e ricollega questo workspace.','请断开并重新连接此工作区。');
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
  function paintStatus(){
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
            binding.pending?pendingText():'',binding.historyError,binding.http?'HTTP '+binding.http:'',
            binding.failures?t('Retries','Tentativi','重试次数')+' · '+binding.failures:''].filter(Boolean).join('\n');
          if(info.textContent!==summary)info.textContent=summary;
        };
        function action(title:string,fn:()=>void){
          const el=document.createElement('button');el.className='btn';el.textContent=title;
          el.onclick=fn;dlg.append(el);
        }
        action(t('Sync now','Sincronizza ora','立即同步'),()=>{if(binding){binding.blocked=false;sync()}});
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
    badge.textContent='☁ '+(!navigator.onLine?t('Offline','Offline','离线'):binding.historyError?t('History pending','Cronologia in attesa','历史待同步'):binding.blocked?t('Paused','In pausa','暂停'):binding.busy?t('Syncing','Sincronizzo','同步中'):binding.failures?t('Retry','Riprova','重试'):binding.pending?t('Pending','In attesa','待上传'):t('Cloud','Cloud','云端'));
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
  const occupied=()=>t('Disconnect the other sync service first.','Scollega prima l’altro servizio di sincronizzazione.','请先断开另一项同步服务。');
  async function connectPrivate(pid:string,form:object,url:string,tag:string|null,source:Project,signal?:AbortSignal){
    if(pid===WS.id && (binding||WS.json(enabled,false)))throw Error(occupied());
    if(!strong(tag))throw problem(428);
    const uid=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    const ancestor={data:source.data,database:source.database||''};
    const base=await fingerprint(source);
    signal?.throwIfAborted();
    await WS.file(privateSlot(pid),{uid,ancestor,tag,last:Date.now(),mode:'normal',base});
    signal?.throwIfAborted();
    sessionStorage.setItem(privateKey(pid),JSON.stringify({...form,url,uid,linked:true}));
    if(pid===WS.id)await resume();
  }
  async function disconnectPrivate(){
    const uid=privateSession()?.uid;
    sessionStorage.removeItem(privateKey(WS.id));
    if(binding?.private)detach();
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
  async function stopSync(){
    if(binding?.private)return disconnectPrivate();
    const uid=binding?.uid;
    detach();
    WS.set(enabled,false);
    await lock(()=>WS.file(slot,null));
    if(uid)await WS.releaseVersions(uid);
    channel?.postMessage('stop');
    showSync(t('Sync off','Sincronizzazione disattivata','已停止并清除同步授权'));
  }
  async function bind(job:Job){
    if(binding?.private||privateSession()?.uid)throw Error(occupied());
    const previous=binding,token=generation
    if(crypto.subtle){
      const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(job.url)},key,bytes(job.auth));
      const {auth,...info}=job;
      await lock(async()=>{
        const row=await WS.file(slot)
        if(token!==generation||binding!==previous||previous&&row?.uid!==previous.uid)throw problem(412)
        // A new connection can point at a different account even on the
        // same URL. Keep old versions local instead of forwarding their queue.
        if(row?.uid)await WS.releaseVersions(row.uid)
        if(token!==generation||binding!==previous)throw problem(412)
        await WS.file(slot,{key,iv,cipher,...info})
        WS.set(enabled,true)
        channel?.postMessage('reset')
      })
    }else if(previous?.uid){
      await WS.releaseVersions(previous.uid)
    }
    if(token!==generation||binding!==previous)throw problem(412)
    detach()
    binding=job;
    showSync(t('Syncing…','Sincronizzazione…','正在同步…'));
    schedule(0);
  }
  async function resume(){
    detach();privateError='';
    const token=generation;
    try {
      const session=privateSession();
      if(session?.uid && session.linked){
        const row=await WS.file(privateSlot(WS.id));
        if(token!==generation)return;
        if(!row||row.uid!==session.uid||WS.json(enabled,false))return invalidatePrivate();
        binding={...row,private:true,url:session.url,name:session.room,auth:'Bearer '+session.token.trim()};
        showSync(t('Checking server…','Verifica del server…','正在检查服务器…'));
        schedule(250);
        return;
      }
      if(!WS.json(enabled,false))return;
      const row=await WS.file(slot);
      if(!row||token!==generation)return;
      const auth=new TextDecoder().decode(await crypto.subtle.decrypt(
        {name:'AES-GCM',iv:row.iv,additionalData:context(row.url)},row.key,row.cipher));
      if(token!==generation)return;
      binding={url:row.url,name:row.name,auth,uid:row.uid,tag:row.tag,base:row.base,ancestor:row.ancestor,last:row.last,mode:row.mode};
      schedule(300);
    } catch {if(token!==generation)return;if(privateSession()?.uid)return invalidatePrivate();showSync(t('Reconnect WebDAV','Ricollega WebDAV','请重新连接 WebDAV'),true);}
  }
  if(channel) channel.onmessage=e=>{
    if(e.data==='stop'&&!binding?.private)detach();
    else if(e.data==='reset')resume();
    else if(e.data==='changed')DDB.ui.toast(t('Updated in another tab. Reload before editing.','Aggiornato in un’altra scheda. Ricarica prima di modificare.','其他标签页已更新，请刷新后再编辑。'),'warn');
  };
  function schedule(ms=1500){
    if(!binding||binding.blocked)return;
    clearTimeout(timer);
    timer=setTimeout(()=>sync(),ms);
  }
  async function saveTag(job:Job,tag:string|null,base:string,source:Project){
    if(job!==binding)return
    const ancestor={data:source.data,database:source.database||''};
    const last=Date.now();
    if(!strong(tag))throw problem(428);
    if(job.private||crypto.subtle){
      const row=await WS.file(job.private?privateSlot(WS.id):slot);
      if(row?.uid!==job.uid || job!==binding)return;
      await WS.file(job.private?privateSlot(WS.id):slot,{...row,tag,base,ancestor,last,mode:'normal'});
    }
    if(job!==binding)return
    Object.assign(job,{tag,base,ancestor,last,mode:'normal',failures:0});
    showSync(label());
  }
  async function call(job:Job,method:string,headers:Record<string,string>,body?:string){
    if(job.private&&(privateSession()?.uid!==job.uid||WS.json(enabled,false)))throw problem(409);
    if(job.private&&method==='PUT')method='POST';
    const response=await fetch(job.url,{method,headers:{Authorization:job.auth,...headers},body,
      credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:job.ctl?.signal});
    if(job.private&&response.ok&&response.headers.get('X-NKDB-Sync')!=='1')throw problem(428);
    if(!response.ok && response.status!==304)throw problem(response.status);
    return response;
  }
  async function sync(){
    const job=binding;
    if(!job||job.busy||job.blocked)return;
    if(!navigator.onLine){showSync(WS.writeFailed?writeError():t('Offline','Offline','离线'));return;}
    if(WS.current().deleted)return stopSync();
    job.busy=true;job.http=0;paintStatus();
    const controller=job.ctl=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),45000);
    try {
      await lock(async()=>{
        if(job!==binding)return;
        if(job.private||crypto.subtle){
          const row=await WS.file(job.private?privateSlot(WS.id):slot);
          if(row?.uid!==job.uid)return job.private?invalidatePrivate():detach();
          Object.assign(job,{tag:row.tag,base:row.base,ancestor:row.ancestor,last:row.last,mode:row.mode});
        }
        job.pending=false;job.flushing=true;
        let snapshot;
        try {snapshot=await WS.syncSnapshot();} finally {job.flushing=false;}
        const local=await fingerprint(snapshot);
        if(WS.writeFailed)throw Object.assign(Error(),{draftFailed:true});
        if(job.private&&job.mode==='push'&&job.base!==local)throw problem(412);
        if(job!==binding)return;
        let concurrent=false;
        if(job.mode==='push'||(job.mode==='normal' && local!==job.base)){
          const body=JSON.stringify(snapshot);
          if(bytes(body).length>(job.private?33554432:67108864))throw problem(413);
          try {
          const res=await call(job,'PUT',{'Content-Type':'application/json','If-Match':job.tag},body);
          if(job===binding)await saveTag(job,res.headers.get('etag'),local,snapshot);
          return;
          } catch(e){
            if((e as {status?:number})?.status!==412||job.mode!=='normal'||!job.ancestor)throw e;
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
        if(Number(res.headers.get('content-length'))>sizeLimit)throw problem(413);
        if(!res.body)throw problem(422)
        const chunks=[], reader=res.body.getReader();
        let size=0;
        for(;;){
          const {value,done}=await reader.read();
          if(done)break;
          if((size+=value.length)>sizeLimit){await reader.cancel();throw problem(413);}
          chunks.push(value);
        }
        let remote=await readJson(new Blob(chunks),0);
        if(remote?.format!=='deepDB/2'||!remote.data||Array.isArray(remote.data)||typeof remote.data!=='object'||
          (remote.data.er && (!Array.isArray(remote.data.er.model?.entities)||!Array.isArray(remote.data.er.model?.relationships))))throw problem(422);
        WS.check(remote.data);
        checkSyncGraph(remote.data.er);
        const incoming=remote;
        if(concurrent){
          if(!job.ancestor)throw problem(412)
          remote=mergeProject(job.ancestor,snapshot,remote)
        }
        const next=await fingerprint(remote);
        if(job!==binding)return;
        if(next!==local){
          if(DDB.room.active || DDB.room.guest || document.querySelector('[contenteditable=true]:focus,textarea:focus,input:focus') || document.hidden){
            showSync(t('Cloud update waiting for idle editor','Aggiornamento in attesa','等待结束编辑或协作后再更新'));return;
          }
          if(!concurrent && local!==job.base)throw problem(412);
          await WS.replaceVersion(WS.id,remote,snapshot,()=>job===binding);
        }
        try {
          await saveTag(job,tag,await fingerprint(incoming),incoming);
          if(job===binding && concurrent && next!==job.base){
            job.pending=true;
            showSync(t('Merged · upload pending','Unito · invio in attesa','已合并 · 等待上传'));
          }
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
      if(err.draftFailed){
        job.pending=true;
        job.failures=(job.failures||0)+1;
        showSync(writeError());
      }else if(err.status>=400 && err.status<500 && err.status!==429){
        job.blocked=true;
        showSync(err.status===412 ? conflict : t('Sync paused. Check credentials, project format and ETag.','Sincronizzazione sospesa. Verifica credenziali, formato ed ETag.','同步暂停，请检查授权、项目格式和 ETag。'),true);
      }else{
        job.failures=(job.failures||0)+1;
        showSync(t('Retrying sync…','Nuovo tentativo…','同步失败，正在重试…'),job.failures===1);
      }
    } finally {
      clearTimeout(timeout);
      job.busy=false;paintStatus();
      if(job===binding&&!job.blocked){
        if(job.pending&&!job.failures)schedule(250);
        if(!job.failures){
          if(job.scan!==false && !((job.historyRetry??0)>Date.now()))drain(job);
          else if(!job.historyBusy)historyNotice(job);
        }
        clearTimeout(refreshTimer);
        refreshTimer=setTimeout(sync,job.failures?Math.min(60000,1500*2**job.failures):job.private?5000:20000);
      }
    }
  }
  window.addEventListener('online',()=>schedule(50));
  window.addEventListener('focus',()=>schedule(500));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(100);});
  window.addEventListener('nkdb:write-failed',()=>{
    if(binding){binding.pending=true;showSync(writeError());}
  });
  window.addEventListener('nkdb:changed',()=>{
    if(binding&&!binding.flushing){
      binding.pending=true;
      if(!binding.blocked)showSync(WS.writeFailed?writeError():pendingText());
      schedule();
    }
  });
  const {queueVersion,remoteHistory,drain,historyNotice}=createHistory({
    WS,get binding(){return binding},privateSession,privateSlot,slot,problem,strong,bytes,b64,t,paintStatus,restore
  })
  const cloud=createCloud({WS,DDB,get binding(){return binding},t,section,bytes,b64,restore,
    fingerprint,bind,stopSync,strong,mergeProject,lock,privateSlot,slot,saveTag,showSync,pendingText,channel,
    schedule,sync,occupied,list})
  void resume()
  const storage={queueVersion,remoteHistory,connectPrivate,disconnectPrivate,privateMessage:()=>binding?.private?binding.message:privateError,
    canPublish:()=>!binding&&!WS.json(enabled,false),
    syncPrivate:async()=>{if(binding?.private){binding.blocked=false;await sync();}else await resume();},cloud,settings,encode,unpack,restore,migrate};
  Object.assign(window,{NKStorage:storage})
}
mount()
