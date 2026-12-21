import {readJson} from './json-reader'
import {boundedBody} from './response-body'
import {problem,type createRecoveryMerge} from './recovery-merge'

type Merge = ReturnType<typeof createRecoveryMerge>
type Data = Record<string,unknown>&{er?:{model?:unknown}}
type Snapshot = {format:string,name:string,data:Data,database?:string}
type Credentials = {uid:string,url:string,tag:string,name:string,auth:string,base:string}
type Connection = Credentials&{mode:'push'|'pull'}
type Job = Credentials&{
  mode:'push'|'pull'|'normal',private?:boolean,ancestor?:Pick<Snapshot,'data'|'database'>,
  message?:string,blocked?:boolean,busy?:boolean,pending?:boolean
}
type Profile = {id:string,name:string,url:string,folder:string}
type Scalar = null|boolean|number|string
type Conflict = {path:string[],l:Scalar,r:Scalar,select:HTMLSelectElement}
type Section = {
  field:(label:string,type?:string)=>HTMLInputElement
  button:(label:string,action:()=>void|string|Promise<void|string|undefined>,container?:HTMLElement)=>void
  body:HTMLElement,box:HTMLDetailsElement
}
export type CloudEnvironment = Merge&{
  WS:{
    id:string
    current:()=>{name:string}
    json:<T>(key:string,fallback:T)=>T
    set:(key:string,value:unknown)=>void
    check:(data:Data)=>void
    data:()=>Data
    compareER:(remote:unknown,local:unknown,title:string)=>void
    syncSnapshot:()=>Promise<Snapshot>
    file:(key:string,value?:object|null)=>Promise<{uid:string,tag:string}|undefined|null>
    replaceVersion:(key:string,merged:Snapshot,local:Snapshot,valid:()=>boolean)=>Promise<unknown>
  }
  DDB:{
    io:{download:(name:string,body:string,mime:string)=>void}
    ui:{toast:(text:string,level:'err')=>void}
  }
  readonly binding:Job|null|undefined
  t:(en:string,it:string,zh:string)=>string
  section:(main:HTMLElement,title:string)=>Section
  bytes:(text:string)=>Uint8Array
  b64:(bytes:Uint8Array)=>string
  restore:(data:unknown)=>Promise<unknown>
  bind:(connection:Connection)=>Promise<void>
  stopSync:()=>Promise<void>
  strong:(tag:string)=>boolean
  lock:(action:()=>Promise<void>)=>Promise<unknown>
  privateSlot:(id:string)=>string
  slot:string
  saveTag:(job:Job,tag:string,base:string,source:Snapshot)=>Promise<void>
  showSync:(message:string)=>void
  pendingText:()=>string
  channel:BroadcastChannel|null
  schedule:(delay:number)=>void
  sync:()=>Promise<unknown>
  occupied:()=>string
  list:()=>{id:string,name:string}[]
}

// Keep the live binding behind its getter. A panel can outlive a reconnect or a
// workspace switch, and stale operations must still fail their revision checks.
export function createCloud(env:CloudEnvironment){
  const {WS,DDB,t,section,bytes,b64,restore,fingerprint,bind,stopSync,strong,mergeProject,
    lock,privateSlot,slot,saveTag,showSync,pendingText,channel,schedule,sync,occupied,list}=env
  return function cloud(main:HTMLElement){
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
    let profiles=WS.json<Profile[]>('davProfiles',[]);
    function refresh(){
      chooser.replaceChildren(new Option(t('New connection','Nuova connessione','新连接'),''),...profiles.map(x=>new Option(x.name,x.id)));
    }
    refresh();
    function chooseProfile(){
      const x=profiles.find(i=>i.id===chooser.value);
      name.value=x?.name||'';url.value=x?.url||'';folder.value=x?.folder||'';
      approved=user.value=pw.value='';remote.replaceChildren();
    };
    chooser.onchange=chooseProfile;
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
    async function request(method:'PROPFIND'|'GET'|'PUT'|'MKCOL',path='',data?:string,etag?:string){
      if(!user.value||!pw.value)throw Error();
      const target = new URL(base()+path);
      if (target.protocol === 'http:' && approved !== target.origin) {
        if (!confirm(t('HTTP sends the app password and project without encryption. Continue only on a trusted network.',
          'HTTP trasmette password per app e progetto in chiaro. Continua solo su una rete fidata.',
          'HTTP 会明文发送应用密码和项目。仅在可信网络继续。') + '\n' + target.origin))
          throw Object.assign(Error(), {cancelled:true});
        approved = target.origin;
      }
      const headers:Record<string,string>={Authorization:'Basic '+b64(bytes(user.value+':'+pw.value))};
      if(etag)headers['If-Match']=etag;
      if(method==='PROPFIND')headers.Depth='1';
      if(method==='PUT'){if(!etag)headers['If-None-Match']='*';headers['Content-Type']='application/json'}
      const res=await fetch(target,{method,headers,body:data,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});
      if(!res.ok)throw Object.assign(Error(),{status:res.status});
      return res;
    }
    async function browse(){
      const start=base(),res=await request('PROPFIND');
      const xml=new DOMParser().parseFromString(await (await boundedBody(res,8388608,problem)).text(),'application/xml');
      if(xml.getElementsByTagNameNS('DAV:','multistatus').length!==1)throw Error();
      remote.replaceChildren();
      for(const row of xml.getElementsByTagNameNS('DAV:','response')){
        const value=(k:string)=>row.getElementsByTagNameNS('DAV:',k)[0]?.textContent||'';
        const href=new URL(value('href'),start);
        if(!href.href.startsWith(start)||href.search||href.hash)continue;
        const file=decodeURIComponent(href.href.slice(start.length));
        if(!/^[^/\\]+\.(nkdb|deepdb|json)$/i.test(file))continue;
        button(file+' · '+value('getcontentlength')+' B · '+value('getlastmodified'),async()=>{
          if(base()!==start)throw Error();
          const response=await request('GET',encodeURIComponent(file),undefined,value('getetag'));
          await restore(await readJson(await boundedBody(response,67108864,problem),0));
          main.closest('.view-tool')?.dispatchEvent(new Event('ws:refresh'));
          return t('Copy restored','Copia ripristinata','已恢复副本');
        },remote);
        const etag=value('getetag').trim();
        if (/^"[^"]*"$/.test(etag) && /\.nkdb$/i.test(file)) {
          async function attach(mode:'push'|'pull'){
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
      profiles=profiles.filter(x=>x.id!==chooser.value);WS.set('davProfiles',profiles);refresh();chooseProfile();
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
    state.textContent=(!env.binding?.private&&env.binding?.message) || t('List files to enable two-way sync for one .nkdb file with a strong ETag.','Elenca i file per sincronizzare un file .nkdb con ETag forte.','列出文件后，可对具有强 ETag 的 .nkdb 文件启用双向同步。');
    const resolve=document.createElement('div');
    resolve.dataset.conflict='';
    resolve.hidden=!env.binding?.blocked;
    button(t('Review cloud version','Controlla versione cloud','核对云端版本'),async()=>{
      const job=env.binding;
      if(!job || job.busy)throw Error();
      const res=await fetch(job.url,{headers:{Authorization:job.auth},credentials:'omit',
        cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});
      const tag=res.headers.get('etag');
      if(!res.ok || !tag || !strong(tag) || Number(res.headers.get('content-length'))>67108864)throw Error();
      const obj:Snapshot|undefined=await readJson(await boundedBody(res,job.private?33554432:67108864,problem),0);
      if(job!==env.binding || obj?.format!=='deepDB/2' || !obj.data)throw Error();
      WS.check(obj.data);
      WS.compareER(obj.data.er?.model,WS.data().er?.model,t('Cloud → Local','Cloud → Locale','云端 → 本机'));
      resolve.querySelector('[data-choices]')?.remove();
      const choices=document.createElement('div');
      choices.dataset.choices='';
      resolve.append(choices);
      button(t('Download cloud copy','Scarica copia cloud','下载云端副本'),()=>DDB.io.download(job.name,JSON.stringify(obj),'application/json'),choices);
      // A resolution is valid only for this exact pair of revisions.
      const ancestor=job.ancestor;
      if(ancestor && job.mode==='normal' && job.blocked){
        const local=await WS.syncSnapshot();
        const fields:Conflict[]=[];
        try{
          mergeProject(ancestor,local,obj,(path,l,r)=>{
            if(fields.length>=80 || path[0]==='database')throw problem(412);
            fields.push({path,l,r,select:document.createElement('select')});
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
            const {select}=field;
            select.add(new Option('—',''));
            select.add(new Option(t('Local','Locale','本机')+' · '+JSON.stringify(field.l),'l'));
            select.add(new Option(t('Cloud','Cloud','云端')+' · '+JSON.stringify(field.r),'r'));
            label.append(select);group.append(label);
          }
          button(t('Save merged version','Salva versione unita','保存合并版本'),async()=>{
            const missing=fields.find(f=>f.select.value!=='l'&&f.select.value!=='r');
            if(missing){missing.select.focus();throw Error();}
            await lock(async()=>{
              if(env.binding!==job||!job.blocked||job.busy)throw problem(412);
              const row=await WS.file(job.private?privateSlot(WS.id):slot);
              if(row?.uid!==job.uid||row.tag!==job.tag)throw problem(412);
              const verify=await fetch(job.url,{headers:{Authorization:job.auth,'If-None-Match':tag},credentials:'omit',
                redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
              if(verify.status!==304)throw problem(412);
              let i=0;
              const merged=mergeProject(ancestor,local,obj,()=>{const f=fields[i++];return f.select.value==='l'?f.l:f.r;});
              await WS.replaceVersion(WS.id,merged,local,()=>env.binding===job&&!!job.blocked);
              await saveTag(job,tag,await fingerprint(obj),obj);
              if(job!==env.binding)return
              job.blocked=false;job.pending=true;showSync(pendingText());
              channel?.postMessage('changed');choices.remove();schedule(50);
            });
          },group);
        }
      }
      for(const [mode,question] of [
        ['pull',t('Replace local project','Sostituisci progetto locale','替换本机项目')],
        ['push',t('Replace cloud file','Sostituisci file cloud','替换云端文件')]] as const){
        button(question,async()=>{
          if(env.binding!==job||!confirm(question+'? '+job.name))return;
          dispatchEvent(new Event('nkdb:flush'));
          const base=await fingerprint(await WS.syncSnapshot());
          // A conflict resolution changes the revision, not the authorization.
          // Keep the queue identity and never write cached credentials back.
          await lock(async()=>{
            if(env.binding!==job||job.busy)throw problem(412)
            if(job.private||crypto.subtle){
              const key=job.private?privateSlot(WS.id):slot
              const row=await WS.file(key)
              if(env.binding!==job||row?.uid!==job.uid||row.tag!==job.tag)throw problem(412)
              await WS.file(key,{...row,tag,base,mode})
            }
            if(env.binding!==job)throw problem(412)
            Object.assign(job,{tag,base,mode,blocked:false})
          })
          await sync()
          choices.remove();
        },choices);
      }
    },resolve);
    body.append(state,resolve);
    const privatePanel=main.querySelector('#server-status');
    if(env.binding?.private&&privatePanel)privatePanel.after(resolve);
    button(t('Sync now','Sincronizza ora','立即同步'),async()=>{
      if(!env.binding||env.binding.private)throw Error();
      env.binding.blocked=false;await sync();return env.binding?.message;
    });
    button(t('Stop sync','Ferma sincronizzazione','停止同步'),async()=>{
      if(env.binding?.private)throw Error(occupied());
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
}
