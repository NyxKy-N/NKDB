/* Recovery copies never overwrite an open project. */
(() => {
  const {t, pack, create, list} = WS;
  const bytes = s => new TextEncoder().encode(s);
  const b64=data=>WS.base64(new Uint8Array(data));
  const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const digest=async s=>b64(await crypto.subtle.digest('SHA-256',bytes(s)));
  async function key(password,salt){
    const material=await crypto.subtle.importKey('raw',bytes(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function encode(data,password){
    const raw=JSON.stringify(data);
    if(!password)return {format:'nkdb/backup-1',data,hash:await digest(raw)};
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(password,salt),bytes(raw));
    return {format:'nkdb/locked-1',salt:b64(salt),iv:b64(iv),cipher:b64(cipher)};
  }
  async function unpack(file,password){
    if(file?.format==='nkdb/locked-1'){
      const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(file.iv)},await key(password,decode(file.salt)),decode(file.cipher));
      return JSON.parse(new TextDecoder().decode(data));
    }
    if(file?.format==='nkdb/backup-1'){
      if(await digest(JSON.stringify(file.data))!==file.hash)throw Error();
      return file.data;
    }
    return file;
  }
  async function migrate(data,index){
    const fingerprint=await digest(JSON.stringify([index,data.name,data.data,data.database||'',data.history||[]]));
    const work=async()=>{
      const existing=list().find(row=>row.migration===fingerprint&&!row.deleted);
      if(existing){
        DDB.ui.toast(t('Already imported. The existing project was preserved.','Progetto già importato e conservato.','已导入过该项目，保留已有内容。'));
        return existing.id;
      }
      const pid=await restore(data,true);
      WS.meta({migration:fingerprint},pid);
      return pid;
    };
    return navigator.locks?navigator.locks.request('nkdb-import-'+fingerprint,work):work();
  }
  async function restore(data,originalName=false){
    if(data?.format!=='deepDB/2'||!data.data||Array.isArray(data.data)||typeof data.data!=='object'||typeof data.name!=='string'||!data.name.trim())throw Error();
    if(Object.entries(data.data).some(([k,v])=>!WS.kinds.includes(k)||!v||typeof v!=='object'))throw Error();
    if(data.history!==undefined&&(!Array.isArray(data.history)||data.history.length>30))throw Error();
    const id=await create(originalName?data.name:data.name+' · '+t('Recovered','Recuperato','已恢复'),data,null);
    const copy=await WS.readProject(id);
    if(JSON.stringify([copy.data,copy.database,copy.history])!==JSON.stringify([Object.fromEntries(Object.keys(copy.data).map(k=>[k,data.data[k]])),data.database||'',(data.history||[]).slice(0,30)])||Object.keys(copy.data).length!==Object.keys(data.data).length)throw Error();
    return id;
  }
  function section(main,title){
    const box=document.createElement('details'),head=document.createElement('summary'),body=document.createElement('div'),status=document.createElement('p');
    box.className='nk-section';head.textContent=title;status.setAttribute('role','status');
    box.append(head,body,status);main.append(box);
    body.oninput=e=>e.stopPropagation();
    function field(label,type='text'){
      const row=document.createElement('label'),input=document.createElement('input');
      input.type=type;input.autocomplete=type==='password'?'new-password':'off';
      row.append(label,input);body.append(row);return input;
    }
    function button(label,fn,container=body){
      const btn=document.createElement('button');btn.type='button';btn.className='btn btn--sm';btn.textContent=label;
      btn.onclick=async e=>{
        e.stopPropagation();btn.disabled=true;status.textContent='…';
        try{status.textContent=await fn()||t('Completed','Completato','已完成')}
        catch(err){
          status.textContent=err.cancelled?t('Cancelled','Annullato','已取消'):
            err.status===412?t('HTTP 412 · File changed. Reload the list.', 'HTTP 412 · File modificato. Ricarica la lista.', 'HTTP 412 · 文件已变更，请刷新列表。'):
            err.name==='QuotaExceededError'?t('Storage full. Export a copy.','Spazio esaurito. Esporta una copia.','存储空间不足，请导出副本。'):
            t('Operation failed. Check the file, password and permissions.','Operazione non riuscita. Controlla file, password e permessi.','操作失败，请检查文件、密码和访问权限。')+(err.status?' HTTP '+err.status:'');
        }finally{btn.disabled=false}
      };
      container.append(btn);
    }
    return {body,field,button,status,box};
  }
  function settings(main){
    const {field,button,box,status}=section(main,t('Storage and recovery','Archiviazione e ripristino','存储与恢复'));
    const pw=field(t('Optional backup password. Keep it safe.','Password facoltativa. Conservala al sicuro.','可选备份密码，请妥善保管。'),'password');
    const interval=document.createElement('select');
    const policy=document.createElement('label');
    policy.textContent=t('Automatic version interval (minutes)','Intervallo versioni automatiche (minuti)','自动版本间隔（分钟）');
    for(const n of [1,5,15])interval.add(new Option(String(n),String(n)));
    interval.value=String(WS.json('backupMinutes',1));
    interval.onchange=()=>WS.set('backupMinutes',Number(interval.value));
    policy.append(interval);box.querySelector('div').append(policy);
    const includeHistory=field(t('Include local history','Includi cronologia locale','包含本地历史'),'checkbox');
    includeHistory.checked=true;
    button(t('Back up current project','Backup del progetto corrente','备份当前项目'),async()=>{
      const project=await WS.syncSnapshot();
      if(includeHistory.checked)project.history=await WS.file(WS.id+'/history')||[];
      const data=await encode(project,pw.value);
      if(new Blob([JSON.stringify(data)]).size>64*1024*1024)
        return t('Over 64 MiB. Exclude history and retry.','Oltre 64 MiB. Escludi la cronologia e riprova.','超过 64 MiB，请取消包含历史后重试。');
      DDB.io.download('NKDB-backup.nkdb',JSON.stringify(data),'application/json');pw.value='';
    });
    const input=field(t('Backup file','File di backup','备份文件'),'file');input.accept='.nkdb,.deepdb,.json';
    button(t('Verify and restore a copy','Verifica e ripristina una copia','校验并恢复副本'),async()=>{
      const file=input.files[0];if(!file||file.size>64*1024*1024)throw Error();
      const data=await unpack(JSON.parse(await file.text()),pw.value);pw.value='';
      await restore(data);
      return t('Recovered in Projects','Copia disponibile in Progetti','已恢复至项目中心');
    });
    button(t('Check ER integrity','Controlla integrità ER','检查 ER 完整性'),async()=>{
      const project=await WS.syncSnapshot();
      WS.check(project.data);
      const model=project.data.er?.model;
      if(!model)return t('No ER model','Nessun modello ER','没有 ER 模型');
      const ids=new Set(), entities=new Set(model.entities.map(e=>e.id));
      let duplicates=0,broken=0;
      function visit(el){
        if(!el.id||ids.has(el.id))duplicates++;
        ids.add(el.id);
        for(const child of el.attributes||el.children||[])visit(child);
      }
      for(const el of [...model.entities,...model.relationships])visit(el);
      for(const rel of model.relationships)for(const edge of rel.participants||[])if(!entities.has(edge.entityId))broken++;
      return t('Missing or duplicate IDs','ID mancanti o duplicati','缺失或重复 ID')+' · '+duplicates+' / '+
        t('Broken relationship links','Collegamenti non validi','失效的关系引用')+' · '+broken;
    });
    box.ontoggle=async()=>{
      if(!box.open){pw.value='';return}
      const q=await navigator.storage?.estimate?.().catch(()=>null);
      if(q?.quota)status.textContent=t('Storage used','Spazio utilizzato','已用存储')+' '+Math.round(q.usage/1048576)+' / '+Math.round(q.quota/1048576)+' MiB';
    };
    const transfer=section(main,t('Display settings','Preferenze di visualizzazione','显示偏好管理'));
    function safePrefs(source){
      const clean={};
      for(const field of ['auto','dark','compact','contrast','grid','dual'])
        if(typeof source?.[field]==='boolean')clean[field]=source[field];
      if(Number.isInteger(source?.font)&&source.font>=12&&source.font<=21)clean.font=source.font;
      if(/^#[a-f0-9]{6}$/i.test(source?.bg))clean.bg=source.bg;
      return clean;
    }
    function applyOptions(value){
      WS.set('prefs',value);WS.prefs();WS.mountPreferences(main);
    }
    transfer.button(t('Export settings','Esporta preferenze','导出偏好'),()=>{
      DDB.io.download('NKDB-settings.json',JSON.stringify({format:'nkdb/preferences-1',prefs:safePrefs(WS.json('prefs',{}))}),'application/json');
    });
    const options=transfer.field(t('Settings file','File delle preferenze','偏好文件'),'file');options.accept='.json';
    transfer.button(t('Import settings','Importa preferenze','导入偏好'),async()=>{
      if(!options.files[0]||options.files[0].size>16384)throw Error();
      const content=JSON.parse(await options.files[0].text());
      if(content.format!=='nkdb/preferences-1'||typeof content.prefs!=='object')throw Error();
      applyOptions({...WS.json('prefs',{}),...safePrefs(content.prefs)});
    });
    transfer.button(t('Reset display settings','Ripristina visualizzazione','恢复默认显示'),()=>{
      if(confirm(t('Reset display settings?','Ripristinare la visualizzazione?','确认恢复默认显示？')))applyOptions({});
    });
    const search=document.createElement('input');search.type='search';
    search.placeholder=t('Find a setting','Cerca nelle impostazioni','搜索设置');
    search.setAttribute('aria-label',search.placeholder);
    search.oninput=e=>{
      e.stopPropagation();
      for(const el of main.children)if(el!==search)el.hidden=!el.textContent.toLowerCase().includes(search.value.trim().toLowerCase());
    };
    main.prepend(search);
    const diagnostics=section(main,t('Diagnostics','Diagnostica','诊断'));
    const pre=document.createElement('pre');diagnostics.body.append(pre);
    diagnostics.box.ontoggle=async()=>{
      const db=await WS.file(WS.id+'/history').then(()=>true,()=>false);
      const agent=navigator.userAgent.match(/(Edg|Firefox|Chrome|Version)\/[\d.]+/g);
      pre.textContent=JSON.stringify({version:DEEPDB_VERSION,edition:window.NKDB_EDITION||'standard',browser:agent,platform:navigator.userAgentData?.platform||navigator.platform,viewport:[innerWidth,innerHeight],language:document.documentElement.lang,theme:document.documentElement.dataset.theme,online:navigator.onLine,indexedDB:db},null,2);
    };
    diagnostics.button(t('Copy diagnostics','Copia diagnostica','复制诊断信息'),()=>navigator.clipboard.writeText(pre.textContent));
    const link=document.createElement('a');link.textContent='GitHub Issues';link.href='https://github.com/NyxKy-N/deepDB/issues';link.target='_blank';link.rel='noopener noreferrer';diagnostics.body.append(link);
  }
  // Bind credentials to this origin, project and destination. The key stays in IndexedDB.
  const slot = WS.id+'/dav-v2', enabled='dav-active-'+WS.id;
  const strong = tag => /^"[^"]*"$/.test(tag || '');
  const lock=fn=>navigator.locks ? navigator.locks.request('nkdb-'+slot,fn) : fn();
  const context=url=>bytes(JSON.stringify([slot,url]));
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('nkdb-'+slot):null;
  let binding, timer, refreshTimer, generation=0;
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
  const label=()=>WS.writeFailed || DDB.room?.saveFailed ? writeError() : binding.pending ? pendingText() : t('Synced','Sincronizzato','已同步')+' · '+binding.name+' · '+new Date().toLocaleTimeString();
  function showSync(message,warn=false){
    const status=document.querySelector('[data-sync-state]');
    if(binding?.private){
      const privateState=document.querySelector('#server-status');
      if(privateState)privateState.textContent=message;
    }else if(status) status.textContent=message;
    if(binding)binding.message=message;
    paintStatus();
    const tools=document.querySelector('[data-conflict]');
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
        function action(title,fn){
          const el=document.createElement('button');el.className='btn';el.textContent=title;
          el.onclick=fn;dlg.append(el);
        }
        action(t('Sync now','Sincronizza ora','立即同步'),()=>{binding.blocked=false;sync();});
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
  const privateKey=pid=>'nkdb:private:'+pid;
  const privateSlot=pid=>pid+'/private-base';
  function privateSession(){
    try{return JSON.parse(sessionStorage.getItem(privateKey(WS.id))||'null');}
    catch{return null;}
  }
  const occupied=()=>t('Disconnect the other sync service first.','Scollega prima l’altro servizio di sincronizzazione.','请先断开另一项同步服务。');
  async function connectPrivate(pid,form,url,tag,source,signal){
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
    const resolve=document.querySelector('#server-status + [data-conflict]');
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
  async function bind(job){
    if(binding?.private||privateSession()?.uid)throw Error(occupied());
    detach();
    if(crypto.subtle){
      const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(job.url)},key,bytes(job.auth));
      const {auth,...info}=job;
      await lock(()=>WS.file(slot,{key,iv,cipher,...info}));
      WS.set(enabled,true);
      channel?.postMessage('reset');
    }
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
  function fingerprint(obj){
    const raw=JSON.stringify([WS.kinds.map(k=>obj.data[k]??null),obj.database||'']);
    return crypto.subtle?digest(raw):raw;
  }
  const problem=status=>Object.assign(Error(),{status});

  // Collections merge by stable identity. Ambiguous order, edits versus
  // deletion and competing scalar changes require a human decision.
  function mergeProject(base,local,remote,choose){
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const object=x=>x && typeof x==='object' && !Array.isArray(x);
    function merge(b,l,r,depth=0,path=[]){
      if(depth>60)throw problem(412);
      if(same(l,r)||same(b,r))return l;
      if(same(b,l))return r;
      if([b,l,r].every(object)){
        const result={};
        for(const k of new Set([...Object.keys(l),...Object.keys(r)])){
          if(['__proto__','constructor','prototype'].includes(k))throw problem(412);
          const val=merge(Object.hasOwn(b,k)?b[k]:undefined,Object.hasOwn(l,k)?l[k]:undefined,Object.hasOwn(r,k)?r[k]:undefined,depth+1,[...path,k]);
          if(val!==undefined)result[k]=val;
        }
        return result;
      }
      if([b,l,r].every(Array.isArray)){
        const [B,L,R]=[b,l,r].map(rows=>{
          if(rows.some(x=>!object(x)||typeof x.id!=='string'||!x.id))throw problem(412);
          const map=new Map(rows.map(x=>[x.id,x]));
          if(map.size!==rows.length)throw problem(412);
          return map;
        });
        for(const side of [L,R]){
          if(!same([...side.keys()].filter(k=>B.has(k)),[...B.keys()].filter(k=>side.has(k))))throw problem(412);
        }
        // Respect both insertion sequences and the original anchors. Ties
        // use stable ids, never the caller's local/remote orientation.
        const keys=new Set([...B.keys(),...L.keys(),...R.keys()]);
        const edges=new Map(), degree=new Map();
        for(const k of keys){edges.set(k,new Set());degree.set(k,0);}
        for(const side of [B,L,R]){
          let prev;
          for(const k of side.keys()){
            if(prev!==undefined&&!edges.get(prev).has(k)){
              edges.get(prev).add(k);
              degree.set(k,degree.get(k)+1);
            }
            prev=k;
          }
        }
        const ready=[...keys].filter(k=>!degree.get(k)), rows=[];
        let count=0;
        while(ready.length){
          const k=ready.sort().shift();
          count++;
          const row=merge(B.get(k),L.get(k),R.get(k),depth+1,[...path,k]);
          if(row!==undefined)rows.push(row);
          for(const next of edges.get(k)){
            degree.set(next,degree.get(next)-1);
            if(!degree.get(next))ready.push(next);
          }
        }
        if(count!==keys.size)throw problem(412);
        return rows;
      }
      if(choose && [l,r].every(x=>x===null||['number','string','boolean'].includes(typeof x))){
        return choose(path,l,r);
      }
      throw problem(412);
    }
    const data=merge(base.data,local.data,remote.data);
    const database=merge(base.database||'',local.database||'',remote.database||'',0,['database']);
    const er=data.er?.model;
    if(er){
      const ids=new Set(er.entities.map(x=>x.id));
      for(const rel of er.relationships)for(const edge of rel.participants||[])if(!ids.has(edge.entityId))throw problem(412);
    }
    WS.check(data);
    return {...local,data,database};
  }
  async function saveTag(job,tag,base,source){
    const ancestor={data:source.data,database:source.database||''};
    const last=Date.now();
    if(!strong(tag))throw problem(428);
    if(job.private||crypto.subtle){
      const row=await WS.file(job.private?privateSlot(WS.id):slot);
      if(row?.uid!==job.uid || job!==binding)return;
      await WS.file(job.private?privateSlot(WS.id):slot,{...row,tag,base,ancestor,last,mode:'normal'});
    }
    Object.assign(job,{tag,base,ancestor,last,mode:'normal',failures:0});
    showSync(label());
  }
  async function call(job,method,headers,body){
    if(job.private&&(privateSession()?.uid!==job.uid||WS.json(enabled,false)))throw problem(409);
    if(job.private&&method==='PUT')method='POST';
    const response=await fetch(job.url,{method,headers:{Authorization:job.auth,...headers},body,
      credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:job.ctl.signal});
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
    job.ctl=new AbortController();
    const timeout=setTimeout(()=>job.ctl.abort(),45000);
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
            if(e.status!==412||job.mode!=='normal'||!job.ancestor)throw e;
            concurrent=true;
          }
        }
        const res=await call(job,'GET',concurrent?{}:job.mode==='pull'?{'If-Match':job.tag}:{'If-None-Match':job.tag});
        if(job!==binding)return;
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
        const chunks=[], reader=res.body.getReader();
        let size=0;
        for(;;){
          const {value,done}=await reader.read();
          if(done)break;
          if((size+=value.length)>sizeLimit){await reader.cancel();throw problem(413);}
          chunks.push(value);
        }
        let remote=JSON.parse(await new Blob(chunks).text());
        if(remote?.format!=='deepDB/2'||!remote.data||Array.isArray(remote.data)||typeof remote.data!=='object'||
          (remote.data.er && (!Array.isArray(remote.data.er.model?.entities)||!Array.isArray(remote.data.er.model?.relationships))))throw problem(422);
        WS.check(remote.data);
        const incoming=remote;
        if(concurrent)remote=mergeProject(job.ancestor,snapshot,remote);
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
          if(concurrent && next!==job.base){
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
    } catch(err){
      if(job!==binding)return;
      job.http=err.status||0;
      if(err.draftFailed){
        job.pending=true;
        job.failures=(job.failures||0)+1;
        showSync(writeError());
      }else if(err.status>=400 && err.status<500 && err.status!==429 || err instanceof SyntaxError){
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
          if(job.scan!==false && !(job.historyRetry>Date.now()))drain(job);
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
  resume();
  function cloud(main){
    const {field,button,body,box}=section(main,t('Add cloud','Aggiungi cloud','添加云盘'));
    const hint=document.createElement('p');
    hint.textContent=t(
      'Nextcloud, ownCloud or WebDAV. HTTPS recommended. HTTP only on trusted networks. Enable CORS for cross-origin access. HTTPS pages may block HTTP.',
      'Nextcloud, ownCloud o WebDAV. HTTPS consigliato. HTTP solo su reti fidate. Abilita CORS tra origini diverse. Le pagine HTTPS possono bloccare HTTP.',
      '支持 Nextcloud、ownCloud 和 WebDAV。推荐 HTTPS，HTTP 仅限可信网络。跨域需允许 CORS，HTTPS 页面可能阻止 HTTP。');
    body.append(hint);
    const unique = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join('');
    let approved = '';
    const chooser=document.createElement('select');body.append(chooser);
    const name=field(t('Display name','Nome visualizzato','显示名称')),url=field('WebDAV URL','url'),folder=field(t('Folder','Cartella','文件夹')),user=field(t('Username','Utente','用户名')),pw=field(t('App password','Password per app','应用密码'),'password');
    const remote=document.createElement('div');
    let profiles=WS.json('davProfiles',[]);
    function refresh(){
      chooser.replaceChildren(new Option(t('New connection','Nuova connessione','新连接'),''),...profiles.map(x=>new Option(x.name,x.id)));
    }
    refresh();
    chooser.onchange=()=>{
      const x=profiles.find(i=>i.id===chooser.value);
      name.value=x?.name||'';url.value=x?.url||'';folder.value=x?.folder||'';
      approved=user.value=pw.value='';remote.replaceChildren();
    };
    url.oninput=()=>{approved=pw.value='';remote.replaceChildren()};
    box.ontoggle=()=>{if(!box.open){approved=pw.value=user.value='';remote.replaceChildren()}};
    function base(){
      const u=new URL(url.value);
      if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)throw Error();
      return u.href.replace(/\/*$/,'/')+folder.value.split('/').filter(Boolean).map(part=>{
        if(part==='.'||part==='..')throw Error();
        return encodeURIComponent(part)+'/';
      }).join('');
    }
    async function request(method,path='',data,etag){
      if(!user.value||!pw.value)throw Error();
      const target = new URL(base()+path);
      if (target.protocol === 'http:' && approved !== target.origin) {
        if (!confirm(t('HTTP sends the app password and project without encryption. Continue only on a trusted network.',
          'HTTP trasmette password per app e progetto in chiaro. Continua solo su una rete fidata.',
          'HTTP 会明文发送应用密码和项目。仅在可信网络继续。') + '\n' + target.origin))
          throw Object.assign(Error(), {cancelled:true});
        approved = target.origin;
      }
      const headers={Authorization:'Basic '+b64(bytes(user.value+':'+pw.value))};
      if(etag)headers['If-Match']=etag;
      if(method==='PROPFIND')headers.Depth='1';
      if(method==='PUT'){if(!etag)headers['If-None-Match']='*';headers['Content-Type']='application/json'}
      const res=await fetch(target,{method,headers,body:data,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});
      if(!res.ok)throw Object.assign(Error(),{status:res.status});
      return res;
    }
    async function browse(){
      const start=base(),res=await request('PROPFIND');
      const xml=new DOMParser().parseFromString(await res.text(),'application/xml');
      if(xml.getElementsByTagNameNS('DAV:','multistatus').length!==1)throw Error();
      remote.replaceChildren();
      for(const row of xml.getElementsByTagNameNS('DAV:','response')){
        const value=k=>row.getElementsByTagNameNS('DAV:',k)[0]?.textContent||'';
        const href=new URL(value('href'),start);
        if(!href.href.startsWith(start)||href.search||href.hash)continue;
        const file=decodeURIComponent(href.href.slice(start.length));
        if(!/^[^/\\]+\.(nkdb|deepdb|json)$/i.test(file))continue;
        button(file+' · '+value('getcontentlength')+' B · '+value('getlastmodified'),async()=>{
          if(base()!==start)throw Error();
          const response=await request('GET',encodeURIComponent(file),undefined,value('getetag'));
          if(Number(response.headers.get('content-length'))>67108864)throw Error();
          await restore(await response.json());
          main.closest('.view-tool')?.dispatchEvent(new Event('ws:refresh'));
          return t('Copy restored','Copia ripristinata','已恢复副本');
        },remote);
        const etag=value('getetag').trim();
        if (/^"[^"]*"$/.test(etag) && /\.nkdb$/i.test(file)) {
          async function attach(mode){
            if(base()!==start || !user.value || !pw.value || (start.startsWith('http:') && approved!==new URL(start).origin)) throw Error();
            const keep=crypto.subtle ? t('Remember encrypted access on this device until Stop sync. Use only a private profile.',
              'Accesso cifrato su questo dispositivo fino a Ferma sincronizzazione. Usa un profilo privato.',
              '授权会加密保存在此设备，直到停止同步。请仅在私人浏览器中使用。') :
              t('Session only. Use HTTPS or localhost to remember access.','Solo sessione. Usa HTTPS o localhost per ricordare l’accesso.','当前仅限本次会话，使用 HTTPS 或 localhost 可记住授权。');
            const action=mode==='push'?t('Replace the cloud file with this project, then sync both ways?',
              'Sostituire il file cloud con questo progetto e sincronizzare in entrambe le direzioni?',
              '先用本机项目替换云端文件，再双向同步？'):
              t('Restore the cloud file over this project, then sync both ways?',
              'Ripristinare il file cloud sul progetto locale e sincronizzare in entrambe le direzioni?',
              '先用云端文件替换本机项目，再双向同步？');
            if(!confirm(action+'\n'+WS.current().name+' · '+start+file+'\n'+keep))return;
            const auth='Basic '+b64(bytes(user.value+':'+pw.value));
            dispatchEvent(new Event('nkdb:flush'));
            const initial=await fingerprint(await WS.syncSnapshot());
            await bind({url:start+encodeURIComponent(file),tag:etag,name:file,auth,mode,uid:unique(),base:initial});
          }
          button(t('Auto-sync','Sincronizza','自动同步')+' · '+file,()=>attach('push'),remote);
          button(t('Start from cloud','Parti dal cloud','从云端开始')+' · '+file,()=>attach('pull'),remote);
          button(t('Replace','Sostituisci','替换') + ' · ' + file, async()=>{
            if (!confirm(t('Replace this cloud file with the current project?', 'Sostituire il file cloud con il progetto corrente?', '用当前项目替换云端文件？') + '\n' + file)) return;
            const data=await WS.syncSnapshot();
            if(base()!==start)throw Error();
            await request('PUT',encodeURIComponent(file),JSON.stringify(data),etag);
            return browse();
          },remote);
        }
      }
      return t('Select a file to restore a copy.','Seleziona un file per ripristinarne una copia.','选择文件可恢复为本地副本。');
    }
    button(t('Connect and list','Connetti ed elenca','连接并浏览'),browse);
    button(t('Save connection','Salva connessione','保存连接'),async()=>{
      base();if(!name.value.trim())throw Error();
      const id=chooser.value||unique();
      profiles=profiles.filter(x=>x.id!==id).concat({id,name:name.value,url:url.value,folder:folder.value});
      WS.set('davProfiles',profiles);refresh();chooser.value=id;
    });
    button(t('Disconnect','Disconnetti','断开连接'),async()=>{
      await stopSync();
      profiles=profiles.filter(x=>x.id!==chooser.value);WS.set('davProfiles',profiles);refresh();chooser.onchange();
    });
    button(t('Create folder','Crea cartella','创建文件夹'),async()=>{if(!folder.value.trim())throw Error();await request('MKCOL')});
    button(t('Upload new copy','Carica una copia','上传新副本'),async()=>{
      const data=await WS.syncSnapshot();
      await request('PUT',encodeURIComponent(data.name+'-'+unique()+'.nkdb'),JSON.stringify(data));
      return browse();
    });
    const state=document.createElement('p');
    state.dataset.syncState='';
    state.setAttribute('role','status');
    state.textContent=(!binding?.private&&binding?.message) || t('List files to enable two-way sync for one .nkdb file with a strong ETag.','Elenca i file per sincronizzare un file .nkdb con ETag forte.','列出文件后，可对具有强 ETag 的 .nkdb 文件启用双向同步。');
    const resolve=document.createElement('div');
    resolve.dataset.conflict='';
    resolve.hidden=!binding?.blocked;
    button(t('Review cloud version','Controlla versione cloud','核对云端版本'),async()=>{
      const job=binding;
      if(!job || job.busy)throw Error();
      const res=await fetch(job.url,{headers:{Authorization:job.auth},credentials:'omit',
        cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});
      const tag=res.headers.get('etag');
      if(!res.ok || !strong(tag) || Number(res.headers.get('content-length'))>67108864)throw Error();
      const obj=await res.json();
      if(job!==binding || obj?.format!=='deepDB/2' || !obj.data)throw Error();
      WS.check(obj.data);
      WS.compareER(obj.data.er?.model,WS.data().er?.model,t('Cloud → Local','Cloud → Locale','云端 → 本机'));
      resolve.querySelector('[data-choices]')?.remove();
      const choices=document.createElement('div');
      choices.dataset.choices='';
      resolve.append(choices);
      button(t('Download cloud copy','Scarica copia cloud','下载云端副本'),()=>DDB.io.download(job.name,JSON.stringify(obj),'application/json'),choices);
      // A resolution is valid only for this exact pair of revisions.
      if(job.ancestor && job.mode==='normal' && job.blocked){
        const local=await WS.syncSnapshot();
        const fields=[];
        try{
          mergeProject(job.ancestor,local,obj,(path,l,r)=>{
            if(fields.length>=80 || path[0]==='database')throw problem(412);
            fields.push({path,l,r});
            return l;
          });
        }catch{fields.length=0;}
        if(fields.length){
          const group=document.createElement('fieldset');
          group.className='ws-conflicts';
          const title=document.createElement('legend');
          title.textContent=t('Choose each value','Scegli ogni valore','逐项选择保留的值');
          group.append(title);choices.append(group);
          for(const field of fields){
            const label=document.createElement('label');
            label.textContent=field.path.join(' / ');
            const select=document.createElement('select');
            select.add(new Option('—',''));
            select.add(new Option(t('Local','Locale','本机')+' · '+JSON.stringify(field.l),'l'));
            select.add(new Option(t('Cloud','Cloud','云端')+' · '+JSON.stringify(field.r),'r'));
            field.select=select; label.append(select);group.append(label);
          }
          button(t('Save merged version','Salva versione unita','保存合并版本'),async()=>{
            const missing=fields.find(f=>!f.select.value);
            if(missing){missing.select.focus();throw Error();}
            await lock(async()=>{
              if(binding!==job||!job.blocked||job.busy)throw problem(412);
              const row=await WS.file(job.private?privateSlot(WS.id):slot);
              if(row?.uid!==job.uid||row.tag!==job.tag)throw problem(412);
              const verify=await fetch(job.url,{headers:{Authorization:job.auth,'If-None-Match':tag},credentials:'omit',
                redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
              if(verify.status!==304)throw problem(412);
              let i=0;
              const merged=mergeProject(job.ancestor,local,obj,()=>{const f=fields[i++];return f[f.select.value];});
              await WS.replaceVersion(WS.id,merged,local,()=>binding===job&&job.blocked);
              await saveTag(job,tag,await fingerprint(obj),obj);
              job.blocked=false;job.pending=true;showSync(pendingText());
              channel?.postMessage('changed');choices.remove();schedule(50);
            });
          },group);
        }
      }
      for(const [mode,question] of [
        ['pull',t('Replace local project','Sostituisci progetto locale','替换本机项目')],
        ['push',t('Replace cloud file','Sostituisci file cloud','替换云端文件')]]){
        button(question,async()=>{
          if(binding!==job||!confirm(question+'? '+job.name))return;
          dispatchEvent(new Event('nkdb:flush'));
          const base=await fingerprint(await WS.syncSnapshot());
          if(job.private){
            if(job.busy||!job.blocked)return;
            const key=privateSlot(WS.id);
            const row=await WS.file(key);
            if(binding!==job||row?.uid!==job.uid)return;
            await WS.file(key,{...row,tag,base,mode});
            job.blocked=false;await sync();
          }else await bind({url:job.url,tag,name:job.name,auth:job.auth,mode,uid:unique(),base});
          choices.remove();
        },choices);
      }
    },resolve);
    body.append(state,resolve);
    const privatePanel=main.querySelector('#server-status');
    if(binding?.private&&privatePanel)privatePanel.after(resolve);
    button(t('Sync now','Sincronizza ora','立即同步'),async()=>{
      if(!binding||binding.private)throw Error();
      binding.blocked=false;await sync();return binding?.message;
    });
    button(t('Stop sync','Ferma sincronizzazione','停止同步'),async()=>{
      if(binding?.private)throw Error(occupied());
      return stopSync();
    });
    const access=document.createElement('details');
    const summary=document.createElement('summary');
    summary.textContent=t('Access on this device','Accessi su questo dispositivo','此设备的授权');
    const rows=document.createElement('div');
    access.append(summary,rows);box.after(access);
    access.ontoggle=()=>{
      if(!access.open)return;
      rows.textContent=t('For other devices, revoke their individual app passwords in WebDAV account settings.','Per altri dispositivi revoca le password dedicate nelle impostazioni WebDAV.','其他设备请在云服务账号设置中撤销对应的独立应用密码。');
      for(const project of list().filter(p=>WS.json('dav-active-'+p.id,false))){
        const btn=document.createElement('button');
        btn.className='btn';
        btn.textContent=t('Disconnect','Disconnetti','断开授权')+' · '+project.name;
        btn.onclick=async()=>{
          if(!confirm(btn.textContent+'?'))return;
          try{
            if(project.id===WS.id)await stopSync();
            else{
              const k=project.id+'/dav-v2';
              WS.set('dav-active-'+project.id,false);
              const bus=typeof BroadcastChannel==='function'?new BroadcastChannel('nkdb-'+k):null;
              bus?.postMessage('stop');bus?.close();
              const remove=()=>WS.file(k,null);
              await (navigator.locks?navigator.locks.request('nkdb-'+k,remove):remove());
            }
            btn.remove();
          }catch{DDB.ui.toast(t('Could not disconnect','Disconnessione fallita','断开失败'),'err');}
        };
        rows.append(btn);
      }
    };
    body.append(remote);
  }
  // The head and the history index have independent ETags. Payloads are
  // create-only. Never follow URLs supplied by a remote index.
  async function versionRequest(job,name,body,tag,inspect=false){
    if(binding!==job || (job.private && privateSession()?.uid!==job.uid))throw problem(409);
    const target=new URL(name+(job.private?'':'.nkversion'),job.url);
    const headers={Authorization:job.auth};
    const limit=name.startsWith('nkdbi_')?131072:job.private?33554432:67108864;
    let payload;
    if(body){
      payload=JSON.stringify(body);
      if(bytes(payload).length>limit)throw problem(413);
      headers['Content-Type']='application/json';
      headers[tag?'If-Match':'If-None-Match']=tag||'*';
    }
    const res=await fetch(target,{method:body?(job.private?'POST':'PUT'):'GET',
      headers,body:payload,credentials:'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(45000)});
    if(binding!==job)throw problem(409);
    if(!body && res.status===404 && name.startsWith('nkdbi_'))return {rows:[],tag:null};
    if(!res.ok || (job.private && res.headers.get('X-NKDB-Sync')!=='1'))throw problem(res.status);
    if(body){await res.body?.cancel();return;}
    const reader=res.body.getReader(), chunks=[];
    let size=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      if((size+=value.length)>limit){await reader.cancel();throw problem(413);}
      chunks.push(value);
    }
    const obj=JSON.parse(await new Blob(chunks).text());
    if(binding!==job||obj?.format!=='deepDB/2'||obj.workspace!==new URL(job.url).pathname)throw problem(422);
    if(name.startsWith('nkdbv_')){
      if(obj.versionId!==name||obj.history!==undefined)throw problem(422);
      WS.check(obj.data);
      return inspect?{obj,tag:res.headers.get('etag')}:obj;
    }
    const rows=obj.versions, etag=res.headers.get('etag');
    if(!strong(etag)||!Array.isArray(rows)||rows.length>100||rows.some(row=>
      typeof row?.id!=='string'||!/^nkdbv_[a-f0-9]{32}$/.test(row.id)||
      !Number.isSafeInteger(row.at)||typeof row.label!=='string'||row.label.length>160))throw problem(422);
    if(new Set(rows.map(r=>r.id)).size!==rows.length)throw problem(422);
    return {rows,tag:etag};
  }
  function historyName(job){
    const url=new URL(job.url);
    const key=b64(bytes(decodeURIComponent(url.pathname.split('/').pop()))).replaceAll('/','_').replaceAll('+','-').replace(/=+$/,'');
    // Keep the storage ID within the Docker API's 120-character limit, even
    // over LAN HTTP without Web Crypto. The complete path is checked on read.
    const indexName='nkdbi_'+(key.length<=110?key:key.slice(0,55)+'__'+key.slice(-55));
    return indexName;
  }
  const newVersionId=()=> 'nkdbv_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  const historyEnabled=()=>WS.json('sync-history-'+WS.id,true)!==false;
  function queueVersion(){
    return binding?.uid && historyEnabled() ? {id:newVersionId(),uid:binding.uid} : null;
  }
  function saveIndex(job,index,rows){
    return versionRequest(job,historyName(job),{format:'deepDB/2',workspace:new URL(job.url).pathname,data:{},versions:rows},index.tag);
  }
  async function publishVersion(job,v,id){
    const name=historyName(job),workspace=new URL(job.url).pathname;
    let index=await versionRequest(job,name);
    if(index.rows.some(r=>r.id===id))return;
    if(index.rows.length>=100)throw problem(507);
    const {history:ignored,...snapshot}=v.obj;
    const payload={...snapshot,workspace,versionId:id};
    try{await versionRequest(job,id,payload);}
    catch(err){
      // A lost response after a successful create leaves the same immutable
      // payload on the server. Never adopt another writer's content.
      if(err.status!==412)throw err;
      const previous=await versionRequest(job,id);
      if(JSON.stringify(previous)!==JSON.stringify(payload))throw problem(409);
    }
    const row={id,label:String(v.label).slice(0,160),at:v.at,auto:v.manual===false&&!v.recovery,
      size:bytes(JSON.stringify(payload)).length};
    for(let i=0;i<4;i++){
      if(index.rows.some(r=>r.id===id))return;
      if(index.rows.length>=100)throw problem(507);
      try{return await saveIndex(job,index,[row,...index.rows]);}
      catch(err){
        if(err.status!==412||i===3)throw err;
        index=await versionRequest(job,name);
      }
    }
  }
  function historyNotice(job){
    if(job!==binding)return;
    for(const panel of document.querySelectorAll('.ws-remote-history'))panel.dispatchEvent(new Event('versions'));
    paintStatus();
  }
  async function drain(job){
    if(job!==binding||job.historyBusy||job.blocked||job.mode!=='normal'||!historyEnabled()||!navigator.onLine)return;
    job.historyBusy=true;
    try{
      while(job===binding && historyEnabled() && !job.blocked){
        job.scan=false;
        const v=await WS.nextVersion(job.uid);
        if(!v){if(job.scan)continue;break;}
        const key=job.private?privateSlot(WS.id):slot;
        if((job.private||crypto.subtle)&&(await WS.file(key))?.uid!==job.uid)throw problem(409);
        await publishVersion(job,v,v.outgoing.id);
        await WS.ackVersion(v.outgoing.id);
        job.scan=true;
      }
      job.historyError='';job.historyRetry=0;
    }catch(err){
      job.scan=true;
      job.historyRetry=Date.now()+(err.status===507?60000:10000);
      job.historyError=err.status===507?t('Version storage full','Archivio versioni pieno','版本空间已满'):
        t('History upload pending','Cronologia in attesa','历史版本待上传')+(err.status?' · HTTP '+err.status:'');
    }finally{
      job.historyBusy=false;
      historyNotice(job);
    }
  }
  addEventListener('nkdb:version',()=>{
    if(!binding)return;
    binding.scan=true;
    if(!binding.busy && !(binding.historyRetry>Date.now()))drain(binding);
  });
  async function erasePayload(job,id){
    let info;
    try{info=await versionRequest(job,id,null,null,true);}
    catch(err){if(err.status===404)return;throw err;}
    if(binding!==job||!strong(info.tag))throw problem(412);
    const url=new URL(id+(job.private?'':'.nkversion'),job.url);
    const res=await fetch(url,{method:'DELETE',headers:{Authorization:job.auth,'If-Match':info.tag},
      cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(45000)});
    if(![200,204,404].includes(res.status))throw problem(res.status);
  }
  async function removeVersions(job,selected){
    if(!confirm(t('Delete shared versions on all devices? Local copies are kept.',
      'Eliminare le versioni condivise su tutti i dispositivi? Le copie locali restano.',
      '从所有设备的共享历史中删除这些版本？本地副本会保留。')+' · '+selected.length))return;
    const ids=new Set(selected.map(r=>r.id));
    const name=historyName(job);
    const index=await versionRequest(job,name);
    // Keep retryable markers until the payloads are gone, even after a crash.
    const targets=index.rows.filter(r=>ids.has(r.id));
    if(!targets.length)return;
    if(targets.some(r=>!r.removing))await saveIndex(job,index,index.rows.map(r=>ids.has(r.id)?{...r,removing:true}:r));
    for(const row of targets)await erasePayload(job,row.id);
    for(let i=0;i<4;i++){
      const latest=await versionRequest(job,name);
      try{
        await saveIndex(job,latest,latest.rows.filter(r=>!ids.has(r.id)||!r.removing));
        job.scan=true;drain(job);return;
      }catch(err){if(err.status!==412||i===3)throw err;}
    }
  }
  function remoteHistory(body,history){
    const job=binding;
    if(!job)return;
    const indexName=historyName(job);
    const host=document.createElement('details'),head=document.createElement('summary');
    host.className='ws-remote-history';
    head.textContent=t('Shared versions','Versioni condivise','跨设备版本');
    const status=document.createElement('p'),rows=document.createElement('div');
    status.setAttribute('role','status');
    const select=document.createElement('select');
    select.setAttribute('aria-label',t('Local version','Versione locale','本地版本'));
    history.forEach((v,i)=>select.add(new Option(v.label+' · '+new Date(v.at).toLocaleString(),String(i))));
    const action=(parent,text,fn)=>{
      const btn=document.createElement('button');
      btn.className='btn';btn.type='button';btn.textContent=text;
      btn.onclick=async e=>{
        e.stopPropagation();
        if(host.ariaBusy==='true')return;
        host.ariaBusy='true';btn.disabled=true;status.textContent='…';
        try{status.textContent=await fn()||'';}
        catch(err){status.textContent=t('Could not sync history. Refresh or reconnect.','Cronologia non sincronizzata. Aggiorna o ricollega.','历史同步未完成，请刷新或重新连接。')+(err.status?' · '+err.status:'');}
        finally{host.ariaBusy='false';btn.disabled=false;}
      };
      parent.append(btn);
      return btn;
    };
    async function refresh(){
      const {rows:list}=await versionRequest(job,indexName);
      if(!host.isConnected || binding!==job)return;
      const signature=JSON.stringify(list);
      const unknown=list.some(r=>!Number.isSafeInteger(r.size));
      const total=list.reduce((n,r)=>n+(Number.isSafeInteger(r.size)&&r.size>=0?r.size:0),0);
      space.textContent=(unknown?'≥ ':'')+(total/1048576).toFixed(2)+' MiB · '+t('Shared files','File condivisi','共享版本文件');
      const count=list.length+' / 100';
      if(signature===lastList)return count;
      lastList=signature;
      rows.replaceChildren();
      const auto=list.filter(r=>r.auto===true);
      if(auto.length)action(rows,t('Clear shared autosaves','Elimina salvataggi automatici condivisi','清理共享自动版本'),async()=>{
        await removeVersions(job,auto);return refresh();
      });
      for(const row of list){
        const line=document.createElement('section');
        line.textContent=row.label+' · '+new Date(row.at).toLocaleString()+' ';
        if(Number.isSafeInteger(row.size))line.append(' · '+(row.size/1048576).toFixed(2)+' MiB');
        if(!row.removing)action(line,t('Restore as copy','Ripristina copia','恢复为副本'),async()=>{
          const obj=await versionRequest(job,row.id);
          await restore(obj);
          body.closest('.view-tool')?.dispatchEvent(new Event('ws:refresh'));
          return t('Copy saved','Copia salvata','已保存副本');
        });
        action(line,row.removing?t('Retry deletion','Riprova eliminazione','重试删除'):
          t('Delete shared version','Elimina versione condivisa','删除共享版本'),async()=>{
            await removeVersions(job,[row]);return refresh();
          });
        rows.append(line);
      }
      return count;
    }
    let lastList='';
    const space=document.createElement('small'),toggle=document.createElement('input'),label=document.createElement('label');
    toggle.type='checkbox';toggle.checked=historyEnabled();
    label.append(toggle,t('Automatically share new versions','Condividi automaticamente le nuove versioni','自动共享新版本'));
    toggle.onchange=e=>{
      e.stopPropagation();
      WS.set('sync-history-'+WS.id,toggle.checked);
      if(toggle.checked)drain(job);
    };
    host.append(head,label,status,space);
    const reload=action(host,t('Refresh list','Aggiorna elenco','刷新列表'),refresh);
    host.ontoggle=()=>{if(host.open)reload.click();};
    host.addEventListener('versions',()=>{
      head.textContent=t('Shared versions','Versioni condivise','跨设备版本')+(job.historyError?' · '+job.historyError:'');
      if(!rows.contains(document.activeElement)&&host.open&&!document.hidden)reload.click();
    });
    if(job.historyError)head.append(' · '+job.historyError);
    if(history.length){
      host.append(select);
      action(host,t('Share selected version','Condividi versione scelta','共享所选版本'),async()=>{
        const v=history[Number(select.value)];
        if(!confirm(t('Upload this snapshot as a separate file?','Caricare questa versione come file separato?','将此版本作为独立文件上传？')))return;
        await publishVersion(job,v,newVersionId());
        return refresh();
      });
    }
    host.append(rows);body.prepend(host);
  }
  window.NKStorage={queueVersion,remoteHistory,connectPrivate,disconnectPrivate,privateMessage:()=>binding?.private?binding.message:privateError,
    canPublish:()=>!binding&&!WS.json(enabled,false),
    syncPrivate:async()=>{if(binding?.private){binding.blocked=false;await sync();}else await resume();},cloud,settings,encode,unpack,restore,migrate};
})();
