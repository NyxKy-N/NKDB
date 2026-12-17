/* Recovery copies never overwrite an open project. */
(() => {
  const {t, pack, create, list} = WS;
  const bytes = s => new TextEncoder().encode(s);
  function b64(data) {
    const a=new Uint8Array(data); let result='';
    for(let i=0;i<a.length;i+=8192)result+=String.fromCharCode(...a.subarray(i,i+8192));
    return btoa(result);
  }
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
    button(t('Back up current project','Backup del progetto corrente','备份当前项目'),async()=>{
      const data=await encode(await pack(),pw.value);
      DDB.io.download('NKDB-backup.nkdb',JSON.stringify(data),'application/json');pw.value='';
    });
    const input=field(t('Backup file','File di backup','备份文件'),'file');input.accept='.nkdb,.deepdb,.json';
    button(t('Verify and restore a copy','Verifica e ripristina una copia','校验并恢复副本'),async()=>{
      const file=input.files[0];if(!file||file.size>64*1024*1024)throw Error();
      const data=await unpack(JSON.parse(await file.text()),pw.value);pw.value='';
      await restore(data);
      return t('Recovered in Projects','Copia disponibile in Progetti','已恢复至项目中心');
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
  // A binding belongs to this project and tab. Never persist its credentials.
  let binding, cloudTimer;
  const strong = tag => /^"[^"]*"$/.test(tag || '');
  function showSync(message, warn=false) {
    const status=document.querySelector('[data-sync-state]');
    if(status) status.textContent=message;
    if(binding) binding.message=message;
    if(warn) DDB.ui.toast(message,'warn',6500);
  }
  function stopSync(){
    clearTimeout(cloudTimer);
    binding?.controller?.abort();
    binding=null;
    showSync(t('Auto-sync off','Sincronizzazione disattivata','自动同步已关闭'));
  }
  function schedule(wait=1500){
    if(!binding || binding.blocked) return;
    binding.dirty=true;
    clearTimeout(cloudTimer);
    showSync(navigator.onLine ? t('Upload pending','Invio in attesa','等待上传') :
      t('Offline · saved locally','Offline · salvato in locale','离线 · 已保存到本机'));
    cloudTimer=setTimeout(upload,wait);
  }
  async function upload(){
    const job=binding;
    if(!job || job.blocked || job.busy || !job.dirty || !navigator.onLine) return;
    job.busy=true;
    job.dirty=false;
    try {
      const body=JSON.stringify(await pack());
      if(job!==binding)return;
      if(bytes(body).length>67108864)throw Object.assign(Error(),{status:413});
      job.controller=new AbortController();
      const timer=setTimeout(()=>job.controller.abort(),30000);
      let res;
      try {
        res=await fetch(job.url,{method:'PUT',body,headers:{Authorization:job.auth,'Content-Type':'application/json','If-Match':job.tag},
          credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:job.controller.signal});
      } finally { clearTimeout(timer); }
      if(job!==binding)return;
      if(!res.ok)throw Object.assign(Error(),{status:res.status});
      const tag=res.headers.get('etag');
      if(!strong(tag))throw Object.assign(Error(),{status:428});
      job.tag=tag;
      job.failures=0;
      showSync(t('Synced','Sincronizzato','已同步')+' · '+job.name+' · '+new Date().toLocaleTimeString());
    } catch(err) {
      if(job!==binding)return;
      if(err.status>=400 && err.status<500 && err.status!==429){
        job.blocked=true;
        showSync(err.status===412 ? t('Cloud conflict. Upload paused. Compare the remote copy first.',
          'Conflitto cloud. Invio sospeso. Confronta la copia remota.','云端文件已变更，上传暂停。请先核对远程副本。') :
          t('Sync paused. Check permissions, size and exposed ETag.','Sincronizzazione sospesa. Verifica permessi, dimensione ed ETag esposto.','同步暂停，请检查权限、大小和 ETag 响应头。'),true);
      }else{
        job.dirty=true;
        if(!job.failures++) showSync(t('Upload failed. Retrying…','Invio non riuscito. Nuovo tentativo…','上传失败，正在重试…'),true);
      }
    } finally {
      job.busy=false;
      if(binding===job && job.dirty) schedule(Math.min(60000,1500*2**job.failures));
    }
  }
  window.addEventListener('online',()=>{if(binding?.dirty)schedule(50)});
  window.addEventListener('nkdb:changed',()=>schedule());
  function cloud(main){
    const {field,button,body,box}=section(main,t('Add cloud','Aggiungi cloud','添加云盘'));
    const hint=document.createElement('p');
    hint.textContent=t(
      'Nextcloud, ownCloud or WebDAV. HTTPS recommended. HTTP only on trusted networks. Enable CORS for cross-origin access. HTTPS pages may block HTTP. Credentials stay in memory for this tab.',
      'Nextcloud, ownCloud o WebDAV. HTTPS consigliato. HTTP solo su reti fidate. Abilita CORS tra origini diverse. Le pagine HTTPS possono bloccare HTTP. Credenziali solo in memoria per questa scheda.',
      '支持 Nextcloud、ownCloud 和 WebDAV。推荐 HTTPS，HTTP 仅限可信网络。跨域需允许 CORS，HTTPS 页面可能阻止 HTTP。凭据仅保留在本标签页内存中。');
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
          button(t('Auto-sync','Sincronizza','自动同步')+' · '+file,async()=>{
            if(base()!==start || !user.value || !pw.value || (start.startsWith('http:') && approved!==new URL(start).origin)) throw Error();
            if(!confirm(t('Replace this cloud file with the current project and upload edits automatically until this tab reloads? Credentials remain in memory.',
              'Sostituire il file cloud con il progetto attuale e inviare le modifiche fino al ricaricamento? Credenziali in memoria.',
              '用当前项目替换云端文件，并自动上传后续修改，直到刷新或关闭标签页？凭据将保留在内存中。')+'\n'+WS.current().name+' → '+start+file))return;
            stopSync();
            binding={url:start+encodeURIComponent(file),tag:etag,name:file,auth:'Basic '+b64(bytes(user.value+':'+pw.value)),failures:0};
            schedule(0);
          },remote);
          button(t('Replace','Sostituisci','替换') + ' · ' + file, async()=>{
            if (!confirm(t('Replace this cloud file with the current project?', 'Sostituire il file cloud con il progetto corrente?', '用当前项目替换云端文件？') + '\n' + file)) return;
            const data=await pack();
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
      stopSync();
      profiles=profiles.filter(x=>x.id!==chooser.value);WS.set('davProfiles',profiles);refresh();chooser.onchange();
    });
    button(t('Create folder','Crea cartella','创建文件夹'),async()=>{if(!folder.value.trim())throw Error();await request('MKCOL')});
    button(t('Upload new copy','Carica una copia','上传新副本'),async()=>{
      const data=await pack();
      await request('PUT',encodeURIComponent(data.name+'-'+unique()+'.nkdb'),JSON.stringify(data));
      return browse();
    });
    const state=document.createElement('p');
    state.dataset.syncState='';
    state.setAttribute('role','status');
    state.textContent=binding?.message || t('List files to enable automatic uploads for one .nkdb file with a strong ETag.','Elenca i file per sincronizzare un file .nkdb con ETag forte.','列出文件后，可对具有强 ETag 的 .nkdb 文件启用自动上传。');
    body.append(state);
    button(t('Stop sync','Ferma sincronizzazione','停止同步'),stopSync);
    body.append(remote);
  }
  window.NKStorage={cloud,settings,encode,unpack,restore,migrate};
})();
