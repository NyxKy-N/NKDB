import {effect} from './surface-effect'
import {springOpen} from './container-motion'
import {syncError} from './recovery-policy'
import {confirmAction} from './dialog-motion'
import {readJson} from './json-reader'
import {backupSizeError,decodeBase64 as decode,MAX_BACKUP_BYTES} from './backup-file'
import {invoke,isTauri} from '@tauri-apps/api/core'
import {archiveWarning} from './archive-compatibility'
import {MAX_PINNED_MILESTONES,MAX_TOTAL_VERSIONS,MAX_UNPINNED_VERSIONS,retainVersions,type VersionRecord} from './recovery-history'
import {exportReviewSnapshot,verifyAndImportReviewComments} from './review-snapshot'
/** Recovery copies never overwrite an open project. */
declare const __EXAM__:boolean|undefined
type Fields = Record<string, unknown>
type Project = {name:string, format:string, data:Fields, database?:string, history?:unknown[]}
type ElementNode = {id?:string, attributes?:ElementNode[], children?:ElementNode[], participants?:{entityId:string}[]}
type ER = {model?:{entities:ElementNode[], relationships:ElementNode[]}}
type Settings = Record<string, boolean | string | number>
type Services = {
  WS: {
    id:string
    rollbackHistory?:{
      list(unavailable?:(id:string)=>void):Promise<{id:string,projectId:string,at:number,name?:string}[]>
      restore(id:string):Promise<string>
    }
    upgradeBackup?:{
      status():Promise<{at:number,projects:{id:string,name:string}[]}|null>
      restore(id:string):Promise<string>
      exportProject(id:string):Promise<Project>
    }
    readonly writeFailed?:boolean
    kinds:readonly string[]
    t:(en:string,it:string,zh:string)=>string
    base64:(bytes:Uint8Array)=>string
    list:()=>{id:string,name:string,migration?:string,deleted?:boolean}[]
    create:(name:string, project:Project, route:null, migration?:string, options?:{verifyRecovery:(pid:string)=>Promise<void>})=>Promise<string>
    readProject:(id:string)=>Promise<Pick<Project,'data'|'database'|'history'>>
    check:(value:unknown)=>void
    file:(key:string,value?:unknown)=>Promise<unknown>
    json:<T>(key:string, fallback:T)=>T
    set:(key:string,value:number|Settings)=>void
    syncSnapshot:()=>Promise<{name?:string,format?:string,database?:string,history?:unknown,data:Fields & {er?:ER}}>
    replaceVersion?:(pid:string,obj:Project,expected:Project,valid:()=>boolean)=>Promise<unknown>
    prefs:()=>void
    mountPreferences:(main:HTMLElement)=>void
  }
  DDB: {
    ui:{toast:(message:string)=>void}
    io:{download:(name:string,content:string,mime:string)=>unknown}
  }
}
declare const DEEPDB_VERSION:string
const record=(v:unknown):v is Fields=>!!v&&typeof v==='object'&&!Array.isArray(v)
export function validateHistoryEntries(history:unknown):boolean{
  if(!Array.isArray(history)||history.length>MAX_TOTAL_VERSIONS)return false
  let pinned=0,unpinned=0
  for(const row of history){
    if(!record(row))return false
    if(row.pinned!==undefined&&typeof row.pinned!=='boolean')return false
    if(row.milestone!==undefined&&(typeof row.milestone!=='string'||row.milestone.length>120))return false
    if(row.pinned)pinned++
    else unpinned++
  }
  return pinned<=MAX_PINNED_MILESTONES&&unpinned<=MAX_UNPINNED_VERSIONS
}
function project(value:unknown,kinds:readonly string[]):asserts value is Project {
  if(!record(value)||value.format!=='deepDB/2'||!record(value.data)||typeof value.name!=='string'||!value.name.trim())throw Error()
  if(Object.entries(value.data).some(([k,v])=>!kinds.includes(k)||!v||typeof v!=='object'))throw Error()
  if(value.history!==undefined&&!validateHistoryEntries(value.history))throw Error()
}

export function createBackup({WS,DDB}:Services){
  const {t, create, list} = WS;
  const bytes = (s:string) => new TextEncoder().encode(s);
  const b64=(data:Uint8Array|ArrayBuffer)=>WS.base64(data instanceof Uint8Array?data:new Uint8Array(data));
  const digest=async (s:string)=>b64(await crypto.subtle.digest('SHA-256',bytes(s)));
  async function key(password:string,salt:Uint8Array<ArrayBuffer>){
    const material=await crypto.subtle.importKey('raw',bytes(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function encode(data:unknown,password="",maxBytes=Infinity){
    const text=JSON.stringify(data)
    if(text.length>maxBytes)throw new RangeError()
    const raw=bytes(text)
    // Check wire size before allocating the ciphertext or the second JSON
    // string. AES-GCM adds a 16-byte tag and base64 uses padded 4-byte groups.
    const wireSize=password
      ? JSON.stringify({format:'nkdb/locked-1',salt:'',iv:'',cipher:''}).length+24+16+4*Math.ceil((raw.length+16)/3)
      : JSON.stringify({format:'nkdb/backup-1',data:null,hash:''}).length-4+raw.length+44
    if(wireSize>maxBytes)throw new RangeError()
    if(!password)return {format:'nkdb/backup-1',data,hash:b64(await crypto.subtle.digest('SHA-256',raw))};
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(password,salt),raw);
    return {format:'nkdb/locked-1',salt:b64(salt),iv:b64(iv),cipher:b64(cipher)};
  }
  async function unpack(file:unknown,password=""):Promise<unknown>{
    if(!record(file))return file;
    if(file.format==='nkdb/locked-1'){
      if(typeof file.iv!=='string'||typeof file.salt!=='string'||typeof file.cipher!=='string')throw Error()
      const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(file.iv)},await key(password,decode(file.salt)),decode(file.cipher));
      return JSON.parse(new TextDecoder().decode(data));
    }
    if(file?.format==='nkdb/backup-1'){
      if(await digest(JSON.stringify(file.data))!==file.hash)throw Error();
      return file.data;
    }
    return file;
  }
  async function migrate(data:unknown,index:number){
    project(data,WS.kinds);
    const fingerprint=await digest(JSON.stringify([index,data.name,data.data,data.database||'',data.history||[]]));
    const work=async()=>{
      const existing=list().find(row=>row.migration===fingerprint&&!row.deleted);
      if(existing){
        // A failed native commit leaves the entire import queued in the
        // private cache. Its catalog entry alone does not imply durability.
        if(WS.writeFailed)await WS.syncSnapshot();
        DDB.ui.toast(t('Already imported. The existing project was preserved.','Progetto già importato e conservato.','已导入过该项目，保留已有内容。'));
        return existing.id;
      }
      return restore(data,true,fingerprint);
    };
    return navigator.locks?navigator.locks.request('nkdb-import-'+fingerprint,work):work();
  }
  async function restore(data:unknown,originalName=false,migration?:string){
    project(data,WS.kinds);
    const rawHistory=Array.isArray(data.history)
      ? retainVersions(data.history as VersionRecord[]).map(({outgoing:_o,unconfirmed:_u,...entry})=>entry)
      : [];
    // Stage milestones with the other attachments before publishing the
    // catalogue entry. A second write after create could leave an empty
    // history on interruption and block retry via the migration fingerprint.
    // Verify staged rows before publication, while create still owns rollback.
    // Compare attachments directly and serialize one record at a time.
    let verified:string|undefined
    const verifyRecovery=async(pid:string)=>{
      const copy=await WS.readProject(pid)
      const history=copy.history
      if(copy.database!==(data.database||'')||!Array.isArray(history)||history.length!==rawHistory.length||
          Object.keys(copy.data).length!==Object.keys(data.data).length||
          Object.keys(data.data).some(k=>JSON.stringify(copy.data[k])!==JSON.stringify(data.data[k]))||
          history.some((row,i)=>JSON.stringify(row)!==JSON.stringify(rawHistory[i])))throw Error('Recovery copy verification failed')
      verified=pid
    }
    const id=await create(originalName?data.name:data.name+' · '+t('Recovered','Recuperato','已恢复'),{...data,history:rawHistory},null,migration,{verifyRecovery})
    // Older workspace adapters do not provide the staging hook.
    if(verified!==id)await verifyRecovery(id)
    return id
  }
  function fileChoice(label:string,input:HTMLInputElement){
    const row=document.createElement('div'),target=document.createElement('label')
    const name=document.createElement('span'),clear=document.createElement('button')
    const choose=t('Choose file','Scegli file','选择文件')
    const empty=t('No file chosen','Nessun file selezionato','未选择文件')
    row.className='nk-file-choice'
    target.className='btn'
    target.textContent=choose
    input.setAttribute('aria-label',label+' · '+choose)
    target.append(input)
    name.setAttribute('role','status')
    clear.type='button'
    clear.className='btn'
    clear.textContent=t('Clear','Rimuovi','清除')
    clear.setAttribute('aria-label',clear.textContent+' · '+label)
    function sync(){
      const file=input.files?.[0]
      clear.hidden=!file
      name.title=file?.name||''
      const size=file&&file.size>=1048576?(file.size/1048576).toFixed(1)+' MiB':file&&file.size>=1024?(file.size/1024).toFixed(1)+' KiB':file?.size+' B'
      name.textContent=file?file.name+' · '+size:empty
      if(file)effect(name,'dialog',[{opacity:0,translate:'0 3px'},{}],145,springOpen)
    }
    input.onchange=sync
    clear.onclick=()=>{input.value='';sync();input.focus({preventScroll:true})}
    sync()
    const title=document.createElement('strong')
    title.textContent=label
    row.append(title,target,name,clear)
    return row
  }
  function section(main:HTMLElement,title:string){
    const box=document.createElement('details'),head=document.createElement('summary'),body=document.createElement('div'),status=document.createElement('p');
    box.className='nk-section';head.textContent=title;status.setAttribute('role','status');
    box.append(head,body,status);main.append(box);
    body.oninput=e=>e.stopPropagation();
    function field(label:string,type='text'){
      const row=document.createElement('label'),input=document.createElement('input');
      input.type=type;input.autocomplete=type==='password'?'new-password':'off';
      if(type==='file'){body.append(fileChoice(label,input));return input}
      row.append(label,input);body.append(row);return input;
    }
    function button(label:string,fn:()=>void|string|Promise<void|string>,container:HTMLElement=body){
      const btn=document.createElement('button');btn.type='button';btn.className='btn btn--sm';btn.textContent=label;
      btn.onclick=async e=>{
        e.stopPropagation();btn.disabled=true;status.textContent='…';
        try{status.textContent=await fn()||t('Completed','Completato','已完成')}
        catch(error){
          const err=record(error)?error:{};
          status.textContent=err.cancelled?t('Cancelled','Annullato','已取消'):
            typeof err.status==='number'?syncError(err.status,t):
            err.name==='QuotaExceededError'?t('Storage full. Export a copy.','Spazio esaurito. Esporta una copia.','存储空间不足，请导出副本。'):
            t('Operation failed. Check the file, password and permissions.','Operazione non riuscita. Controlla file, password e permessi.','操作失败，请检查文件、密码和访问权限。')+(err.status?' HTTP '+err.status:'');
        }finally{btn.disabled=false}
      };
      container.append(btn);return btn;
    }
    return {body,field,button,status,box};
  }
  async function downloadBackup(value:unknown,password:HTMLInputElement,filename:string){
    const secret=password.value
    let raw:string
    try{raw=JSON.stringify(await encode(value,secret,MAX_BACKUP_BYTES))}
    catch(error){
      if(error instanceof RangeError)return backupSizeError(t)
      throw error
    }
    if(await DDB.io.download(filename,raw,'application/json')===false)
      return t('Backup not saved.','Backup non salvato.','备份未保存。')
    if(password.value===secret)password.value=''
    return [t('Backup download started.','Download del backup avviato.','已开始下载备份。'),archiveWarning(value,t)].filter(Boolean).join(' ')
  }
  function upgradeSettings(main:HTMLElement){
    const source=WS.upgradeBackup
    const desktop=isTauri()
    if(!source&&!desktop)return
    const {box,body,field,button}=section(main,t('5.0 upgrade backup','Backup di aggiornamento 5.0','5.0 升级备份'))
    box.dataset.upgradeBackup=''
    const note=document.createElement('p')
    const rollback=document.createElement('p')
    rollback.textContent=t('Going back to 4.0.x? Keep a full backup and open a copy in a separate profile. Large drafts and more than 30 versions are not supported there.',
      'Per tornare alla 4.0.x, conserva un backup completo e apri una copia in un profilo separato. Le bozze grandi e oltre 30 versioni non sono supportate.',
      '回退到 4.0.x 前，请保留完整备份并用独立环境打开副本。旧版无法读取部分大草稿，最多保留 30 条历史。')
    body.append(rollback,note)
    // Keep scanning stored histories off the startup and settings-open paths.
    const history=WS.rollbackHistory
    if(history){
      const panel=document.createElement('div')
      panel.dataset.rollbackHistory=''
      let epoch=0
      box.addEventListener('toggle',async()=>{
        const request=++epoch
        if(!box.open)return
        panel.replaceChildren()
        try{
          const skipped:string[]=[]
          const entries=await history.list(id=>skipped.push(id))
          if(epoch!==request)return
          const names=new Map(list().map(p=>[p.id,p.name]))
          if(skipped.length){
            const alert=document.createElement('p')
            alert.setAttribute('role','alert')
            alert.textContent=t('Could not check the latest changes for these projects. Earlier backups are still listed.',
              'Non è stato possibile verificare le ultime modifiche di questi progetti. I backup precedenti restano disponibili.',
              '无法核对以下项目的最新改动，仍可使用先前的备份。')+' '+skipped.map(id=>names.get(id)||id).join(' · ')
            panel.append(alert)
          }
          if(!entries.length)return
          const label=document.createElement('label'),select=document.createElement('select')
          for(const row of entries){
            const date=new Date(row.at).toLocaleString(document.documentElement.lang||undefined)
            select.add(new Option([row.name||names.get(row.projectId),row.projectId,date].filter(Boolean).join(' · '),row.id))
          }
          label.append(t('5.x history before external changes','Cronologia 5.x prima di modifiche esterne','外部修改前的 5.x 历史'),select)
          panel.append(label)
          button(t('Restore history to a separate project','Ripristina la cronologia in un progetto separato','将历史恢复到独立项目'),async()=>{
            await history.restore(select.value)
            return t('Copy available in Projects.','Copia disponibile in Progetti.','已在项目中心创建副本。')
          },panel)
        }catch{
          if(epoch===request)panel.textContent=t('Cannot read 5.x history. Reopen to retry.',
            'Cronologia 5.x non disponibile. Riapri per riprovare.','无法读取 5.x 历史，请重新展开重试。')
        }
      })
      body.append(panel)
    }
    const empty=t('No earlier workspace was backed up here.','Qui non è stato salvato alcun archivio precedente.','这里没有升级前的备份。')
    async function load(){
      if(desktop){
        if(!await invoke<boolean>('workspace_snapshot_available')){note.textContent=empty;return}
        note.textContent=t('Local SQLite backup. Standard and Exam use separate folders. Close the app and preserve the current folder before switching databases.',
          'Backup SQLite locale. Standard ed Exam usano cartelle separate. Chiudi l’app e conserva la cartella attuale prima di cambiare database.',
          'SQLite 备份仅存于本机，标准版和 Exam 使用独立目录。切换数据库前请退出应用并另存当前数据目录。')
        button(t('Create a separate database copy','Crea una copia separata del database','另存数据库副本'),
          ()=>invoke<string>('workspace_recover_copy'))
        return
      }
      if(!source)return
      const snapshot=await source.status()
      if(!snapshot?.projects.length){note.textContent=empty;return}
      const date=new Date(snapshot.at).toLocaleString(document.documentElement.lang||undefined)
      note.textContent=date+' · '+t('Captured once when 5.0 first found local data. Only in this browser on this site. Restore as a new project. Downloads include saved history, not recovery drafts.',
        'Prima copia dei dati locali trovati dalla 5.0, solo su questo sito e browser. Il ripristino crea un progetto. Il download include la cronologia salvata ma non le bozze di recupero.',
        '5.0 首次检测到本地数据时留存，仅在当前浏览器和站点保存。恢复会新建项目。下载含已保存历史，不含待恢复草稿。')
      const label=document.createElement('label'),select=document.createElement('select')
      const seen=new Set<string>(),duplicates=new Set<string>()
      for(const {name} of snapshot.projects)if(seen.has(name))duplicates.add(name);else seen.add(name)
      for(const {name,id} of snapshot.projects)select.add(new Option(duplicates.has(name)?name+' · '+id:name,id))
      label.append(t('Original project','Progetto originale','原项目'),select)
      body.append(label)
      button(t('Restore as a new project','Ripristina come nuovo progetto','恢复为新项目'),async()=>{
        await source.restore(select.value)
        return t('Copy available in Projects.','Copia disponibile in Progetti.','已在项目中心创建副本。')
      }).classList.add('btn--primary')
      const password=field(t('Optional download password','Password facoltativa per il download','下载密码（可选）'),'password')
      box.addEventListener('toggle',()=>{if(!box.open)password.value=''})
      button(t('Download original backup','Scarica backup originale','下载原始备份'),async()=>{
        const project=await source.exportProject(select.value)
        return downloadBackup(project,password,'NKDB-pre-5-'+project.name.replace(/[^\p{L}\p{N}._-]/gu,'_').slice(0,60)+'.nkdb')
      })
    }
    note.textContent=t('Checking backup…','Verifica backup…','正在检查备份…')
    void load().catch(()=>{
      note.textContent=t('Backup unavailable. Reopen settings to retry.','Backup non disponibile. Riapri le impostazioni per riprovare.','无法读取备份，请重新打开设置重试。')
      note.setAttribute('role','alert')
    })
  }
  function settings(main:HTMLElement){
    const {field,button,box,status,body}=section(main,t('Storage and recovery','Archiviazione e ripristino','存储与恢复'));
    const pw=field(t('Optional backup password. Keep it safe.','Password facoltativa. Conservala al sicuro.','可选备份密码，请妥善保管。'),'password');
    const interval=document.createElement('select');
    const policy=document.createElement('label');
    policy.textContent=t('Automatic version interval (minutes)','Intervallo versioni automatiche (minuti)','自动版本间隔（分钟）');
    for(const n of [1,5,15])interval.add(new Option(String(n),String(n)));
    interval.value=String(WS.json('backupMinutes',1));
    interval.onchange=()=>WS.set('backupMinutes',Number(interval.value));
    policy.append(interval);body.append(policy);
    const includeHistory=field(t('Include local history','Includi cronologia locale','包含本地历史'),'checkbox');
    includeHistory.checked=true;
    button(t('Back up current project','Backup del progetto corrente','备份当前项目'),async()=>{
      const project=await WS.syncSnapshot();
      if(includeHistory.checked)project.history=await WS.file(WS.id+'/history')||[];
      return downloadBackup(project,pw,'NKDB-backup.nkdb')
    }).classList.add('btn--primary');
    const input=field(t('Backup file','File di backup','备份文件'),'file');input.accept='.nkdb,.deepdb,.json';
    button(t('Verify and restore a copy','Verifica e ripristina una copia','校验并恢复副本'),async()=>{
      const file=input.files?.[0];if(!file)throw Error();
      if(file.size>MAX_BACKUP_BYTES)return backupSizeError(t)
      const data=await unpack(await readJson(file,2),pw.value);pw.value='';
      await restore(data);
      return t('Recovered in Projects','Copia disponibile in Progetti','已恢复至项目中心');
    }).classList.add('nk-restore');
    if(typeof __EXAM__==='undefined'||!__EXAM__){
      const reviewerNote=field(t('Review note (optional)','Nota revisione (facoltativa)','评审说明（可选）'),'text');
      button(t('Export review snapshot','Esporta snapshot revisione','导出评审快照'),async()=>{
        const snap=await WS.syncSnapshot();
        const pkg=await exportReviewSnapshot(
          {format:snap.format||'deepDB/2',name:snap.name||'Project',data:snap.data},
          {note:reviewerNote.value}
        );
        const base=(pkg.projectName||'project').replace(/[^\w.-]+/g,'_');
        DDB.io.download(base+'.nkreview.json',JSON.stringify(pkg,null,2),'application/json');
        reviewerNote.value='';
        return t('Read-only review snapshot exported','Snapshot revisione in sola lettura esportato','已导出只读评审快照');
      });
      const reviewInput=field(t('Review snapshot file (.nkreview.json)','File snapshot revisione (.nkreview.json)','评审快照文件（.nkreview.json）'),'file');
      reviewInput.accept='.nkreview.json,.json';
      button(t('Import review comments','Importa commenti revisione','导入评审评论'),async()=>{
        const file=reviewInput.files?.[0];
        if(!file||file.size>64*1024*1024)throw Error();
        const snap=await WS.syncSnapshot();
        const text=await file.text();
        const merged=await verifyAndImportReviewComments(snap.data,text);
        if(WS.replaceVersion){
          const currentProject:Project={format:snap.format||'deepDB/2',name:snap.name||'Project',data:snap.data,database:snap.database||''};
          await WS.replaceVersion(WS.id,{...currentProject,data:merged.data},currentProject,()=>box.isConnected);
        }
        reviewInput.value='';
        return t(
          `Merged comments only (schema untouched): +${merged.added} added, ${merged.updated} updated`,
          `Commenti uniti (schema invariato): +${merged.added} aggiunti, ${merged.updated} aggiornati`,
          `仅合并评审评论（模型未改动）：新增 ${merged.added} 条，更新 ${merged.updated} 条`
        );
      });
    }
    button(t('Check ER integrity','Controlla integrità ER','检查 ER 完整性'),async()=>{
      const project=await WS.syncSnapshot();
      WS.check(project.data);
      const model=project.data.er?.model;
      if(!model)return t('No ER model','Nessun modello ER','没有 ER 模型');
      const ids=new Set<string|undefined>(), entities=new Set(model.entities.map(e=>e.id));
      let duplicates=0,broken=0;
      function visit(el:ElementNode){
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
      if(q?.quota)status.textContent=t('Storage used','Spazio utilizzato','已用存储')+' '+Math.round((q.usage??0)/1048576)+' / '+Math.round(q.quota/1048576)+' MiB';
    };
    const transfer=section(main,t('Display settings','Preferenze di visualizzazione','显示偏好管理'));
    function safePrefs(source:unknown){
      const clean:Settings={};
      if(!record(source))return clean;
      for(const field of ['auto','dark','compact','contrast','grid','dual'])
        if(typeof source?.[field]==='boolean')clean[field]=source[field];
      if(typeof source.font==='number'&&Number.isInteger(source.font)&&source.font>=12&&source.font<=21)clean.font=source.font;
      if(typeof source.bg==='string'&&/^#[a-f0-9]{6}$/i.test(source.bg))clean.bg=source.bg;
      return clean;
    }
    function applyOptions(value:Settings){
      WS.set('prefs',value);WS.prefs();WS.mountPreferences(main);
    }
    transfer.button(t('Export settings','Esporta preferenze','导出偏好'),async()=>{
      if(await DDB.io.download('NKDB-settings.json',JSON.stringify({format:'nkdb/preferences-1',prefs:safePrefs(WS.json('prefs',{}))}),'application/json')===false)
        return t('Settings not saved.','Preferenze non salvate.','偏好未保存。')
    });
    const options=transfer.field(t('Settings file','File delle preferenze','偏好文件'),'file');options.accept='.json';
    transfer.button(t('Import settings','Importa preferenze','导入偏好'),async()=>{
      if(!options.files?.[0]||options.files[0].size>16384)throw Error();
      const content:unknown=await readJson(options.files[0],2);
      if(!record(content)||content.format!=='nkdb/preferences-1'||typeof content.prefs!=='object')throw Error();
      applyOptions({...WS.json('prefs',{}),...safePrefs(content.prefs)});
    }).classList.add('btn--primary');
    transfer.button(t('Reset display settings','Ripristina visualizzazione','恢复默认显示'),async()=>{
      if(await confirmAction(t,t('Reset display settings?','Ripristinare la visualizzazione?','确认恢复默认显示？')))applyOptions({});
    }).classList.add('nk-reset-display');
    upgradeSettings(main)
    const search=document.createElement('input');search.type='search';
    search.placeholder=t('Find a setting','Cerca nelle impostazioni','搜索设置');
    search.setAttribute('aria-label',search.placeholder);
    const folds=new Map<HTMLDetailsElement,boolean>()
    search.oninput=e=>{
      e.stopPropagation();
      const query=search.value.trim().toLowerCase()
      const match=(el:Element)=>(el.textContent||'').toLowerCase().includes(query)
      for(const el of main.children)if(el!==search&&el instanceof HTMLElement)el.hidden=!match(el)
      for(const el of main.querySelectorAll('.nk-hit'))el.classList.remove('nk-hit')
      for(const el of main.querySelectorAll('details')){
        if(query&&!folds.has(el))folds.set(el,el.open)
        if(folds.has(el))el.open=query&&match(el)?true:folds.get(el)!
      }
      if(!query){folds.clear();return}
      for(const el of main.querySelectorAll('label,li,summary,button,p,.ws-row')){
        if(match(el)&&!Array.from(el.querySelectorAll('label,button,p')).some(match))el.classList.add('nk-hit')
      }
    };
    main.prepend(search);
    const diagnostics=section(main,t('Diagnostics','Diagnostica','诊断'));
    const pre=document.createElement('pre');diagnostics.body.append(pre);
    diagnostics.box.ontoggle=async()=>{
      const db=await WS.file(WS.id+'/history').then(()=>true,()=>false);
      const agent=navigator.userAgent.match(/(Edg|Firefox|Chrome|Version)\/[\d.]+/g);
      pre.textContent=JSON.stringify({version:DEEPDB_VERSION,edition:(window as Window & {NKDB_EDITION?:string}).NKDB_EDITION||'standard',browser:agent,platform:(navigator as Navigator & {userAgentData?:{platform:string}}).userAgentData?.platform||navigator.platform,viewport:[innerWidth,innerHeight],language:document.documentElement.lang,theme:document.documentElement.dataset.theme,online:navigator.onLine,indexedDB:db},null,2);
    };
    diagnostics.button(t('Copy diagnostics','Copia diagnostica','复制诊断信息'),()=>navigator.clipboard.writeText(pre.textContent||''));
    const link=document.createElement('a');link.textContent='GitHub Issues';link.href='https://github.com/NyxKy-N/deepDB/issues';link.target='_blank';link.rel='noopener noreferrer';diagnostics.body.append(link);
  }
  return {bytes,b64,decode,digest,encode,unpack,restore,migrate,settings,section}
}
