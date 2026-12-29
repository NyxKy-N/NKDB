import {trashProjects,changedWorkspace} from './project-trash'
import {lockedCatalogue} from './workspace-state'
import {connectionDraft,storeConnectionDraft} from './connection-draft'
import {reviewBranch} from './branch-review'
import {removableAuto} from './history-policy'
import {restoreChange} from './restore-change'
import {inspectDesign} from './design-inspector'
import {browseObjects} from './object-browser'
import {dictionary} from './dictionary'
import {confirmRemoval} from './removal'
import {allows,effect,stopEffect} from './surface-effect'
import {springOpen} from './container-motion'
import {confirmAction,showDialog} from './dialog-motion'
import {receipt,folderDrops} from './project-feedback'
import {connectionOptions,syncError} from './recovery-policy'
import {boundedBody} from './response-body'
import {problem} from './recovery-merge'
import {manager} from './space-manager'
import {readJson} from './json-reader'
import {MAX_BACKUP_BYTES,backupSizeError} from './backup-file'
import {reviewProjects} from './compatibility'
import {archiveWarning,legacyCopy} from './archive-compatibility'
import {templates,copyModelSet,type Archive} from './templates'
import {assembleProjectFromFiles,canonicalJson,splitProjectToFiles,type ProjectArchive} from './canonical-json'
import {generateMigrationSql} from './migration-diff'
import type {Table as SchemaTable} from './schema-export'
declare const __EXAM__:boolean
import {mount as mountView,reactElement,ActionButton} from './react-ui'
import {historyView,compareView,cancelComparison} from './history-view'
import {tabs as projectTabs,cards,type Project,type Translate} from './projects'
import {projects} from './workspace'
import {manualOrder,projectOrder,rearrange} from './project-order'
type Version={pinned?:boolean,milestone?:string,revisionId?:string,at:number,author:string,label:string,manual?:boolean,recovery?:boolean,obj:Archive}
type Task=(...args:never[])=>unknown
type ProjectState={picked:Set<string>,last?:string,undo?:Project[],beforeTrash:{sort:string,query:string}}
type Page={projectState:ProjectState,signal:AbortSignal,main:HTMLElement,$:(selector:string)=>HTMLInputElement,v:(id:string)=>string,actions:Record<string,Task>,draw:()=>void,allowResume?:(check:()=>boolean)=>void}
type Hooks={id:string,t:Translate,list:()=>Project[],current:()=>Project,modules:{report:()=>string},
 file:(name:string)=>Promise<Version[]>,meta:(p:Omit<Partial<Project>,'deletedAt'>&{deletedAt?:number|null},id:string)=>void,
 canLeave:()=>Promise<boolean|undefined>,navigate:(id:string,page:string)=>Promise<void>,
 open:(id:string,page?:string)=>Promise<void>,create:(name:string|null,data?:Archive,route?:null)=>Promise<string>,
 set:(name:string,value:unknown)=>void,json:(name:string,fallback:string)=>string,pack:()=>Promise<Archive>,snapshot:(name:string)=>Promise<void>,
 toast:(s:string)=>void,fail:(e:unknown)=>void,
 pick:(accept:string,fn:(f:File)=>unknown)=>void,pickER:Task,reportFrom:(file:File,o:unknown)=>Promise<unknown>,
 dl:(name:string,data:unknown)=>void|Promise<boolean>,go:(k:string)=>void,desktop:boolean}
declare const WS:{hasUnsaved:()=>boolean,workspaceProjects:()=>Project[],workspaceId:string,renameProject:(pid:string,name:string,expected?:string)=>void,saveAll:(label?:string)=>Promise<boolean>,focusResult:object,tabs:()=>Project[],readProject:(id:string,includeHistory?:boolean)=>Promise<Archive>,file:(name:string,v:null)=>Promise<void>,
 branchBase:(pid:string,row:Version)=>Promise<string|undefined>,cleanLocal:(id:string,rows:Version[])=>Promise<number>,ask:(label:string,init?:string,secret?:boolean,origin?:DOMRect)=>Promise<string|null>,
 purge:(id:string)=>Promise<void>,syncSnapshot:()=>Promise<Archive>,header:()=>void,install:Task,kinds:string[],
 replaceVersion:(pid:string,o:Archive,expected:Archive,valid:()=>boolean,manual:true)=>Promise<void>,compareER:(a:unknown,b:unknown,label:string)=>void}
declare const NKStorage:{boundProject:(pid:string)=>boolean,restore:(o:unknown)=>Promise<void>,unpack:(o:unknown)=>Promise<unknown>,
 migrate:(o:Archive,i:number)=>Promise<string>,remoteHistory:(el:HTMLElement,rows:Version[])=>void,cloud:(el:HTMLElement)=>void,
 download:()=>Promise<void>,privateMessage:()=>string,disconnectPrivate:()=>Promise<void>,syncPrivate:()=>Promise<void>,canPublish:()=>boolean,
 connectPrivate:(pid:string,form:object,url:string,tag:string|null,o:Archive,signal?:AbortSignal)=>Promise<void>}
declare const DDB:{room:{active:boolean,saveTogether:(name:string)=>Promise<void>},ui:{prompt:(opts:object)=>Promise<string|null>}}
async function mount({projectState,signal,main,$,v,actions:a,draw,allowResume}:Page,dockerDAV:boolean,
 {id,t,list,current,modules,file,meta,open,canLeave,navigate,create,set,json,pack,toast,fail,pick,pickER,reportFrom,dl,go,desktop}:Hooks){
    async function migrationPreview(previous:Archive,currentProject:Archive,projectName:string,caption:string){
      if(__EXAM__||signal.aborted)return false
      const prevTr = (previous.data?.translater || {}) as { tables?: SchemaTable[] };
      const currTr = (currentProject.data?.translater || {}) as { tables?: SchemaTable[], dialect?: string };
      const dialect = typeof currTr.dialect === 'string' && currTr.dialect.trim() ? currTr.dialect.trim() : 'PostgreSQL';
      const result = generateMigrationSql(prevTr.tables || [], currTr.tables || [], dialect);
      if (!result.statements.length) {
        toast(t('No relational schema changes since the previous snapshot.', 'Nessuna modifica allo schema relazionale rispetto allo snapshot precedente.', '与上一快照相比，关系模式无变更。'));
        return false;
      }
      const review=result.manual.length>0
      const reverse=generateMigrationSql(currTr.tables||[],prevTr.tables||[],dialect)
      const dialog=document.createElement('dialog')
      dialog.className='ws-dialog nk-confirm'
      dialog.dataset.i18nSkip=''
      dialog.style.cssText='width:min(720px,94vw);max-height:90dvh;overflow:auto;overflow-wrap:anywhere'
      const title=t('Migration preview','Anteprima migrazione','迁移预览')+' · '+result.dialect
      dialog.setAttribute('aria-label',title)
      const {created,altered,dropped}=result.summary
      const summary=caption+' · '+
        t(`Tables: ${created} new, ${altered} changed, ${dropped} removed`,`Tabelle: ${created} nuove, ${altered} modificate, ${dropped} eliminate`,`新增 ${created} 张表，修改 ${altered} 张，删除 ${dropped} 张`)
      const notes:string[]=[]
      const note=(message:string)=>notes.push(message)
      if(review)note(t('Manual changes required. All SQL is commented out.','Modifiche manuali necessarie. Tutto il codice SQL è commentato.','需手动处理以下变更，整份 SQL 已注释。')+' '+result.manual.join(' · '))
      if(result.statements.some(s=>s.kind==='sqlite-rebuild'))
        note(t('SQLite rebuild. Back up first and check external triggers and views.','Ricostruzione SQLite. Esegui un backup e verifica trigger e viste esterni.','SQLite 将重建表。请先备份并核对模型外的触发器和视图。'))
      if(result.destructive.length)
        note(t('Review risks before use','Verifica i rischi prima dell’uso','使用前请核对风险')+' · '+result.destructive.map(w=>w.message).join(' · '))
      if(result.destructive.length||reverse.destructive.length||reverse.manual.length)
        note(t('Reversing the schema cannot restore lost data. Keep a backup.','La migrazione inversa non ripristina i dati persi. Conserva un backup.','反向迁移无法找回已删除的数据，请保留备份。'))
      const report=async()=>{
        if(signal.aborted||!dialog.open)return
        try{
          await dl(projectName+'-migration.txt',[projectName,title,summary,...notes,'',result.sql].join('\n'))
        }catch(error){if(!signal.aborted)fail(error)}
      }
      function Preview(){
        return reactElement('form',{method:'dialog'},
          reactElement('h2',null,title),reactElement('p',null,summary),
          notes.map((message,i)=>reactElement('p',{key:i},message)),
          reactElement('pre',{tabIndex:0,style:{maxHeight:'38dvh',overflow:'auto',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},result.sql),
          reverse.statements.length?reactElement('details',null,
            reactElement('summary',null,t('Reverse schema preview','Anteprima schema inverso','反向结构预览')),
            reactElement('code',{style:{whiteSpace:'pre-wrap'}},reverse.sql)):null,
          reactElement('div',{className:'ws-row'},
            reactElement(ActionButton,{type:'submit',className:'btn',value:'cancel'},t('Cancel','Annulla','取消')),
            reactElement(ActionButton,{type:'button',className:'btn',onClick:report},t('Export report','Esporta rapporto','导出报告')),
            reactElement(ActionButton,{type:'submit',className:'btn btn--primary',value:'export'},
              review?t('Save draft','Salva bozza','保存审阅稿'):t('Export SQL','Esporta SQL','导出 SQL'))))
      }
      mountView(reactElement(Preview,null),dialog)
      document.body.append(dialog)
      const cancel=()=>dialog.close()
      signal.addEventListener('abort',cancel,{once:true})
      dialog.onclose=()=>{signal.removeEventListener('abort',cancel);mountView(null,dialog);dialog.remove()}
      dialog.onclick=e=>{if(e.target===dialog)cancel()}
      const confirmed=await new Promise<boolean>(resolve=>showDialog(dialog,undefined,v=>resolve(v==='export')))
      if(!confirmed||signal.aborted)return false
      const saved=await dl(projectName + (review?'-migration-review.txt':'-migration.sql'), result.sql)
      if(saved===false||signal.aborted)return false
      if(review){
        toast(t('Review draft saved','Bozza salvata','已保存迁移审阅稿'))
        return true
      }
      const warnNote = result.destructive.length
        ? ' · ' + result.destructive.length + ' ' + t('warning(s)', 'avvisi', '项破坏性警告')
        : '';
      toast(
        t('Migration SQL exported', 'SQL di migrazione esportato', '迁移 SQL 已导出') +
        ` (${result.dialect}: +${result.summary.created} / -${result.summary.dropped} / ~${result.summary.altered}${warnNote})`
      );
      return true;
    }
    const sessionKey=(pid:string)=>'nkdb:private:'+pid;
    let draft:Record<string,string>|undefined;
    try { draft=JSON.parse(sessionStorage.getItem(sessionKey(id))||"null"); }
    catch { draft=undefined }
    if(!draft||typeof draft!=='object'||Array.isArray(draft))draft=undefined
    if(draft&&!draft.uid&&!draft.linked){
      const safe=connectionDraft(typeof draft.server==='string'?draft.server:'',
        typeof draft.room==='string'?draft.room:'',location.href)
      // Upgrade only a legacy, unsubmitted form. A linked session belongs
      // to recovery.ts and must survive an offline project reopen.
      if('token' in draft||safe.server!==draft.server||safe.room!==draft.room)
        storeConnectionDraft(sessionStorage,sessionKey(id),safe)
      draft={server:safe.server,room:safe.room}
    }
    const endpoint='/api/projects/';
    const reads=new WeakMap<HTMLDetailsElement,symbol>()
    const versions = new Map<string,{history:Version[],body:HTMLElement}>();
    function markChanged(pid:string){
      render()
      const target=grid.querySelector<HTMLElement>('[data-card="'+CSS.escape(pid)+'"] h2')
      if(target)window.nkMotion?.enter(target,'row')
    }
    async function clean(pid:string,selected:Version[],protectedCount?:number){
      const pinned=selected.find(v=>v.pinned)
      if(pinned&&!await confirmRemoval(t,find(pid).name+' · '+(pinned.milestone||pinned.label)+' · '+t('Delete this pinned milestone permanently?','Eliminare definitivamente questa milestone fissata?','永久删除这个置顶里程碑？')))return
      if(!selected.length){toast(t('No removable autosaves','Nessun salvataggio automatico eliminabile','没有可清理的自动版本'));return}
      if(!pinned&&!await confirmRemoval(t,t('Delete local versions only? Pending uploads are kept.','Eliminare solo le versioni locali? Gli invii in attesa restano.','仅删除本地版本？待上传版本将保留。')+' · '+selected.length+(protectedCount===undefined?'':' · '+t('Protected','Protette','受保护')+' '+protectedCount)))return;
      const n=await WS.cleanLocal(pid,selected);
      toast(t('Deleted locally','Eliminate in locale','已从本地删除')+' · '+n+' / '+selected.length);
      draw();
    }
    const tabs=()=>WS.tabs();
    let active = current();
    const invalidProject = () => t('Invalid NKDB project file.', 'File di progetto NKDB non valido.', '无效的 NKDB 项目文件。');
    const exportArchive=async(name:string,value:unknown,source=value)=>{
      const saved=await dl(name,value)
      if(saved===false||signal.aborted)return false
      const warning=archiveWarning(source,t)
      if(warning)toast(warning)
      return true
    }
    const export40=async()=>{
      const original=await pack()
      if(signal.aborted)return
      const warning=archiveWarning(original,t)
      if(warning){
        const full=original.name+'-full.nkdb'
        if(await dl(full,original)===false||signal.aborted)return
        const message=t('Check that the full backup was saved before continuing.',
          'Verifica che il backup completo sia stato salvato prima di continuare.',
          '请先确认完整备份已保存，再继续。')+'\n'+full+'\n\n'+warning+'\n'+
          t('Export a separate 4.0.x copy without lint settings and with at most the latest 30 versions? The model and attached database are unchanged.',
            'Esportare una copia separata per 4.0.x senza regole di verifica e con al massimo le ultime 30 versioni? Modello e database allegato restano invariati.',
            '另存一份 4.0.x 副本？副本不含检查规则，最多保留最近 30 条历史。模型和附加数据库保持原样。')
        if(!await confirmAction(t,message)||signal.aborted)return
      }
      await dl(original.name+'-4.0.x.nkdb',legacyCopy(original))
    }
    const validate = (o:Archive) => {
      if (o?.format !== 'deepDB/2' || typeof o.name !== 'string' || !o.name.trim() ||
          !o.data || typeof o.data !== 'object' || Array.isArray(o.data)) throw Error(invalidProject());
    };
    const importOne = async (f:File) => {
      if(f.size>MAX_BACKUP_BYTES)throw Error(backupSizeError(t));

      let o;
      try { o = await readJson(f,2); } catch { throw Error(invalidProject()); }
      if(o?.format==='nkdb/backup-1'){
        const restored=await NKStorage.unpack(o) as Archive
        validate(restored)
        if(await reviewProjects([restored],t,true)&&main.isConnected){await NKStorage.restore(restored);draw()}
        return;
      }
      if(o?.format==='nkdb/locked-1')throw Error(t('Use Settings · Storage and recovery to enter the password.','Inserisci la password in Impostazioni · Archiviazione e ripristino.','请在设置的存储与恢复中输入密码。'));
      if (o?.format === 'nkdb/split-1' && o.files && typeof o.files === 'object') {
        const assembled = assembleProjectFromFiles(o.files as Record<string, string>) as unknown as Archive;
        validate(assembled);
        if(!await reviewProjects([assembled],t,true)||!main.isConnected)return
        const pid=await NKStorage.migrate(assembled,0);
        open(pid);
        return;
      }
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
    const grid=$('.ws-cards'),sort=$('#sort'),view=$('#card-view'),orderStatus=$('[data-order-status]')
    const orderKey=WS.workspaceId==='local'?'projectOrder':'projectOrder:'+WS.workspaceId
    const order=():unknown=>json(orderKey,'')
    const applyView=()=>grid.classList.toggle('ws-list',view.value==='list')
    const management=manager(main,{selection:projectState,draw,fail,dl,refresh:()=>render()})
    signal.addEventListener('abort',management.dispose,{once:true})
    let editing:import('./projects').CardEdit|undefined
    const render = () => {
      if(!main.isConnected)return
      const mode=v('sort'),query=v('query').trim().toLowerCase(),all=WS.workspaceProjects()
      const back=main.querySelector<HTMLButtonElement>('[data-do=showtrash]')
      if(back){
        const label=mode==='trash'?t('Back to projects','Torna ai progetti','返回项目'):t('Trash','Cestino','回收站')
        back.classList.toggle('nk-back',mode==='trash')
        back.setAttribute('aria-label',label)
        back.title=label
        // Preserve the React-owned caption and icon on every search or sort.
        const ink=back.querySelector<HTMLElement>('[data-nk-ink]')
        if(ink){
          ink.hidden=mode==='trash'
          if(!ink.hidden&&ink.textContent!==label)ink.textContent=label
          back.querySelector('.nk-glyph')?.toggleAttribute('hidden',ink.hidden)
        }else back.textContent=mode==='trash'?'':label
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
      projectTabs($('.ws-tabs'),tabs(),id,t(count+' project'+(count===1?'':'s'),count+(count===1?' progetto':' progetti'),count+' 个项目'),t)
      const visible=new Set(items.map(item=>item.id))
      const patch=()=>{
        applyView()
        if(editing&&!visible.has(editing.pid))editing=undefined
        cards(grid,items,id,t,modules.report(),manual,editing)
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
    // Storage events for a move can arrive in a burst. Preserve local filters,
    // draft inputs and open dialogs instead of rebuilding the entire route.
    let pendingFrame=0
    window.addEventListener('storage',event=>{
      if(event.storageArea!==window.localStorage||event.key!==null&&
        !['deepdb:2:projects','deepdb:2:spaces','deepdb:2:moves'].includes(event.key))return
      if(!pendingFrame)pendingFrame=requestAnimationFrame(()=>{
        pendingFrame=0
        if(!main.isConnected||editing)return
        try{active=current();render()}catch(error){fail(error)}
      })
    },{signal})
    signal.addEventListener('abort',()=>cancelAnimationFrame(pendingFrame),{once:true})
    // A checkpoint changes the catalogue and history, not the page shell.
    // Keep filters, focus, selection, disclosure state and scroll anchors.
    main.addEventListener('ws:committed',()=>{
      active=current()
      const title=main.parentElement?.querySelector('header>small')
      if(title&&title.textContent!==active.name)title.textContent=active.name
      render()
      const box=grid.querySelector<HTMLDetailsElement>('.ws-active .ws-versions[open]')
      if(box)void refreshHistory(box,true)
    },{signal})
    main.addEventListener('toggle',e=>void refreshHistory(e.target as HTMLDetailsElement),{capture:true,signal})
    main.addEventListener('nk:history-updated',e=>{
      const box=(e.target as HTMLElement).closest<HTMLDetailsElement>('.ws-versions')
      if(box?.open)void refreshHistory(box,true)
    },{signal})
    async function refreshHistory(box:HTMLDetailsElement,keep=false){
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
      if(!keep){
        mountView(null,body)
        body.textContent = '…'
      }
      try {
        const history = await file(pid + '/history') || [];
        if (!box.open || !box.isConnected || reads.get(box)!==token) return;
        const before=allows('page')?body.offsetHeight:0
        versions.set(pid, {history,body});
        if(!keep)body.replaceChildren()
        else{
          for(const node of body.querySelectorAll(':scope > .ws-milestones,:scope > .ws-remote-history'))node.remove()
          // These compare against the mutable current project, unlike saved pairs.
          for(const node of body.querySelectorAll<HTMLElement>('[data-diff]'))cancelComparison(node)
        }
        historyView(body,pid,history,t,(a,b,graph,output)=>{
          const left=history[a],right=history[b]
          const title='− '+left.label+' / + '+right.label
          if(graph==='migration'){
            if(!__EXAM__)void migrationPreview(left.obj,right.obj,find(pid).name,title).catch(fail)
          }else if(graph)WS.compareER(left.obj.data,right.obj.data,title)
          else compareView(output,left.obj.data,right.obj.data,(left.obj.database||'')!==(right.obj.database||''),t,title)
        })
        if(pid===id)NKStorage.remoteHistory(body,history);
        if(keep)return
        if(before&&history.length<=60){
          effect(body,'page',[{height:before+'px',opacity:.25,overflow:'clip'},
            {height:body.offsetHeight+'px',opacity:1,overflow:'clip'}],190,springOpen)
        }else window.nkMotion?.enter(body,'panel')
      } catch(err) { if(reads.get(box)===token&&box.isConnected){if(!keep)body.textContent='—';fail(err)} }
    }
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
    const cloudWS=WS as typeof WS & {saveLocal():Promise<void>,check:(o:unknown)=>void,json:<T>(key:string,fallback:T)=>T,
      registry:import('./workspace-state').Catalogue,
      create:(name:string,data:Archive,route:null,marker:string,opts:{workspaceId:string})=>Promise<string>}
    const panel=$('#token').closest('details')!;
    const fields=['server','token','room'];
    const tokenField=$('#token')
    const status=$('#server-status');
    const badge=document.createElement('small')
    panel.querySelector('summary')!.append(badge)
    const privatePrefs=document.createElement('div')
    panel.querySelector('.ws-private')!.after(privatePrefs)
    const options=connectionOptions(privatePrefs,t)
    let linked=!!draft?.uid;let request:AbortController|null=null;
    signal.addEventListener('abort',()=>{
      request?.abort()
      tokenField.value=''
    },{once:true})
    function remember(){
      if(linked||signal.aborted)return
      try{
        storeConnectionDraft(sessionStorage,sessionKey(id),connectionDraft(v('server'),v('room'),location.href))
      }catch{/* sessionStorage itself can be disabled. */}
    }
    status.addEventListener('nkdb:sync-status',()=>{
      if(request)return
      const linkedSession=sessionStorage.getItem(sessionKey(id))
      if(!linkedSession&&linked){linked=false;$('#token').value='';controls();return}
      if(!linkedSession||linked)return
      const row=JSON.parse(linkedSession)
      if(!row?.uid||!row.linked)return
      linked=true
      for(const field of fields)if(field!=='token')$('#'+field).value=row[field]??''
      controls()
    },{signal})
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
      if(draft&&field!=='token')el.value=draft[field]??'';
      el.oninput=el.onchange=()=>{
        if(field!=='room'&&$('#davFiles'))$('#davFiles').hidden=true;
        if(field!=='token')remember();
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
      const name=v('room').trim(),serverValue=v('server'),tokenValue=v('token')
      const url=new URL(serverValue.trim()||endpoint,location.href);
      if(url.username||url.password||url.search||url.hash||!['https:','http:'].includes(url.protocol))
        throw Error(t('Check the endpoint.','Controlla l’indirizzo del server.','请检查服务器地址。'));
      url.pathname=url.pathname.replace(/\/+$/,'')+'/';
      const internal=url.origin===location.origin&&url.pathname===endpoint;
      if(listing&&!internal)throw Error('Use /api/projects/');
      if(!internal&&url.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))
        {if(location.protocol==='https:')throw Error(t('HTTPS pages need an HTTPS endpoint.','Da una pagina HTTPS serve un indirizzo HTTPS.','HTTPS 页面需使用 HTTPS 服务器。'))
         if(!await confirmAction(t,t('HTTP exposes your token and project. Only continue on a trusted network.','HTTP espone token e progetto. Continua solo su una rete fidata.','HTTP 将明文传输令牌和项目，仅在可信网络继续。')+'\n'+url.origin))return}
      if(signal.aborted||!panel.isConnected||request||linked)return
      if(name!==v('room').trim()||serverValue!==v('server')||tokenValue!==v('token'))
        throw Error(t('Connection details changed. Review and retry.','Dati di connessione modificati. Verifica e riprova.','连接信息已变化，请核对后重试。'))
      if(!tokenValue.trim())throw Error(t('Enter the access token.', 'Inserisci il token di accesso.', '请输入访问令牌。'));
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
        const auth='Bearer '+tokenValue.trim()
        const form={server:serverValue,token:tokenValue,room:name,...options.read()}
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
          if(ctl.signal.aborted||!panel.isConnected)return
          snapshot=await WS.syncSnapshot()
          if(ctl.signal.aborted||!panel.isConnected)return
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
          if(ctl.signal.aborted||!panel.isConnected)return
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
      }finally{clearTimeout(timeout);request=null;if(!signal.aborted&&panel.isConnected)controls()}
    };
    // A pointer activation need not focus its button. Capture before opening any dialog.
    async function branchReview(pid:string,combine:boolean){
      const child=find(pid),link=child.branch
      if(!link||child.deleted||__EXAM__)return
      const parent=find(link.parent)
      if(parent.deleted||parent.id===pid)return
      const [history,main,branch]=await Promise.all([file(parent.id+'/history'),WS.readProject(parent.id,false),WS.readProject(pid,false)])
      const bases=history.filter(row=>row.revisionId===link.revisionId&&row.pinned)
      if(signal.aborted)return
      if(bases.length!==1)throw Error(t('Original milestone unavailable','Milestone originale non disponibile','原始里程碑不可用'))
      const caption=parent.name+' ↔ '+child.name
      if(!combine)return WS.compareER(main.data,branch.data,caption)
      if(JSON.stringify(bases[0].obj.data)===JSON.stringify(branch.data)&&bases[0].obj.database===branch.database){
        toast(t('No branch changes','Nessuna modifica nel ramo','分支没有改动'))
        return
      }
      const merged=await reviewBranch(bases[0].obj,main,branch,caption,t,WS.kinds,v=>cloudWS.check(v),signal)
      if(!merged)return
      const name=await WS.ask(t('Merged project name','Nome progetto unito','合并后的项目名称'),caption)
      if(!name?.trim()||signal.aborted)return
      const latest=await Promise.all([WS.readProject(parent.id,false),WS.readProject(pid,false)])
      const same=(a:Archive,b:Archive)=>a.name===b.name&&a.database===b.database&&JSON.stringify(a.data)===JSON.stringify(b.data)
      if(!same(main,latest[0])||!same(branch,latest[1]))throw Error(t('Projects changed. Review again.','Progetti modificati. Ricontrolla.','项目已变化，请重新核对。'))
      if(!signal.aborted&&await create(name.trim(),{...merged,format:'deepDB/2',name:name.trim()},null))draw()
    }
    const actionRect=(command:string)=>main.querySelector<HTMLElement>('[data-do="'+CSS.escape(command)+'"]')?.getBoundingClientRect()
    const launchTab=(pid:string,kind='er')=>{
        if(!['er','translater','noer','ra'].includes(kind)||!WS.workspaceProjects().some(p=>p.id===pid&&!p.deleted))return
        set('tabs',[...new Set([...tabs().map(p=>p.id),pid])]);
        WS.header();
        render()
        if(desktop){
          const host=window as Window&{nkDisk?:{flush():Promise<void>},__TAURI_INTERNALS__?:{invoke(cmd:string,args:object):Promise<unknown>}}
          const native=host.__TAURI_INTERNALS__
          if(__EXAM__||!native)return open(pid,kind)
          return (async()=>{
            await host.nkDisk?.flush()
            if(!signal.aborted)await native.invoke('open_editor_window',{project:pid,tool:kind})
          })().catch(fail)
        }
        const url = new URL(location.href);
        url.searchParams.set('project', pid);
        url.hash = '/tools/'+kind;
        window.open(url.href, '_blank', 'noopener');
      }
    // Reuse only a pristine, local Projects shell. Connection controls and
    // credential-bearing forms must go through the normal teardown on return.
    const local=()=>{
      try{
        if(draft||linked||request||editing||DDB.room?.active||sessionStorage.getItem(sessionKey(id))||
          cloudWS.registry.active()?.cloud||!NKStorage.canPublish()||
          cloudWS.json('davProfiles',[]).length!==0)return false
        const rows=list()
        return rows.length<=32&&!rows.some(p=>NKStorage.boundProject(p.id))
      }catch{return false}
    }
    if(allowResume&&local()){
      let touched=false
      const invalidate=()=>{touched=true}
      for(const type of ['click','input','change','drop','focusin','toggle','nkdb:sync-status'])
        main.addEventListener(type,invalidate,{capture:true,signal})
      allowResume(()=>!touched&&!signal.aborted&&local()&&main.isConnected&&
        !main.querySelector('details[open],[aria-busy="true"],[data-linked]')&&
        !main.querySelector<HTMLInputElement>('#query')?.value&&
        !Array.from(main.querySelectorAll<HTMLInputElement>('.nk-connections input')).some(input=>
          input.id==='server'?input.value!==endpoint:input.type!=='checkbox'&&input.type!=='radio'&&!!input.value))
    }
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
      single:async(pid:string)=>exportArchive(find(pid).name+'.nkdb',await WS.readProject(pid)),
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
          sort.value=projectState.beforeTrash.sort
          $('#query').value=projectState.beforeTrash.query
          render()
          return
        }
        projectState.beforeTrash={sort:sort.value,query:v('query')}
        const count=WS.workspaceProjects().filter(p=>p.deleted).length
        const msg=count?t('Projects','Progetti','项目')+' · '+count:t('Trash is empty.','Il cestino è vuoto.','回收站为空。')
        if(!await confirmRemoval(t,msg,{browse:true}))return
        $('#sort').value='trash';$('#query').value='';render()
      },
      purge: async (pid:string)=>{
        const original=find(pid)
        if(await confirmRemoval(t,t('Delete this project and all its local versions forever?','Eliminare il progetto e tutte le versioni locali?','永久删除此项目及所有本地版本？')+' '+original.name,{label:t('Delete forever','Elimina definitivamente','永久删除')})){
          await lockedCatalogue(async()=>{
            if(!main.isConnected||!original.deleted||JSON.stringify(find(pid))!==JSON.stringify(original)||
              cloudWS.registry.plans().some(m=>m.id===pid)||NKStorage.boundProject(pid))throw changedWorkspace(t)
            await WS.purge(pid)
          })
          render()
        }
      },
      trash: async (pid:string) => {
        const original=find(pid)
        const space=WS.workspaceId
        let reviewed=list().find(p=>p.id===pid)
        if(!reviewed)throw changedWorkspace(t)
        let successor:string|undefined
        const deleted=!original.deleted
        if(deleted){
          if(!await confirmRemoval(t,t('Move “'+original.name+'” to trash?','Spostare “'+original.name+'” nel cestino?','将“'+original.name+'”移入回收站？'),{trash:true}))return
          const current=find(pid)
          if(!current||current.deleted||current.name!==original.name)return
          if(NKStorage.boundProject(pid))throw Error(t('Disconnect before deleting','Scollega prima di eliminare','删除前需断开同步'))
          if(pid===id){
            if(JSON.stringify(reviewed)!==JSON.stringify(list().find(p=>p.id===pid)))throw changedWorkspace(t)
            const saving=WS.hasUnsaved()
            if(!await canLeave()||!main.isConnected)return
            if(saving){
              const saved=list().find(p=>p.id===pid)
              if(!saved||saved.deleted||find(pid).name!==original.name)throw changedWorkspace(t)
              reviewed=saved
            }
            successor=WS.workspaceProjects().find(p=>p.id!==pid&&!p.deleted&&!p.temporary)?.id
              ||await create(t('Untitled','Senza titolo','未命名项目'),undefined,null)
            if(!successor)return
          }
        }
        const ready=()=>main.isConnected&&WS.workspaceId===space&&(!successor||
          list().some(p=>p.id===successor&&!p.deleted&&(p.workspaceId||'local')===space))
        const removed=await trashProjects(cloudWS.registry,list,t,[reviewed],deleted,ready,deleted?async()=>{
          set('dav-active-'+pid,false)
          sessionStorage.removeItem(sessionKey(pid))
          await WS.file(pid+'/private-base',null)
          await WS.file(pid+'/dav-v2',null)
        }:undefined)
        if(successor){
          try{await navigate(successor,'projects')}
          catch(error){
            await trashProjects(cloudWS.registry,list,t,removed,false,()=>WS.workspaceId===space)
            throw error
          }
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
        if(editing||signal.aborted)return
        const original=WS.workspaceProjects().find(p=>p.id===pid&&!p.deleted)
        if(!original)return
        const before=original.name
        const edit:import('./projects').CardEdit={pid,initial:before,finish:value=>{
          if(editing!==edit||signal.aborted)return
          editing=undefined
          const name=value?.trim()
          try{
            if(name&&name!==before){
              const catalogue=WS.workspaceProjects()
              if(!catalogue.some(p=>!p.deleted&&p.id===pid&&p.name===before))
                throw Error(t('Project changed. Review the current name.','Progetto modificato. Verifica il nome attuale.','项目已变更，请核对当前名称。'))
              if(catalogue.some(p=>!p.deleted&&p.id!==pid&&p.name.toLowerCase()===name.toLowerCase()))
                throw Error(t('Name already used','Nome già in uso','名称已使用'))
              WS.renameProject(pid,name,before)
              WS.header()
            }
          }catch(error){fail(error)}
          render()
        }}
        editing=edit
        render()
      },
      folder:async(pid:string)=>{
        const row=find(pid),folder=await WS.ask(t('Folder','Cartella','文件夹'),row.folder||'',false,actionRect('folder:'+pid))
        if(folder!==null&&find(pid).folder===row.folder){meta({folder},pid);render()}
      },
      install: WS.install,
      untab:(pid:string)=>{set('tabs',tabs().map(p=>p.id).filter(k=>k!==pid)); WS.header();draw();},
      recoveredDiff:management.recoveredDiff,
      ...(__EXAM__?{}:{models:()=>management.models(launchTab,async(pid,keys)=>{
        const source=find(pid)
        if(!source||source.deleted)return
        const name=await WS.ask(t('New model set','Nuovo gruppo di modelli','新模型集名称'),source.name+' · '+keys.join(' + '))
        if(!name?.trim()||signal.aborted)return
        const archive=pid===id?await WS.syncSnapshot():await WS.readProject(pid,false)
        if(signal.aborted||find(pid)?.deleted||!WS.workspaceProjects().some(p=>p.id===pid))return
        const project=copyModelSet(archive,keys,t)
        await create(name.trim(),project,null)
        if(signal.aborted)return
        sort.value='recent'
        $('#query').value=''
        render()
        toast(t('Model set created','Gruppo di modelli creato','已创建独立模型集'))
      })}),
      tab:launchTab,
      batch: async () =>
        exportArchive('workspace.nkdb', {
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
      export: async () => exportArchive(active.name + '.nkdb', await pack()),
      export40,
      exportCanonical: async () => {
        const archived = await pack();
        await exportArchive(active.name + '.canonical.json', canonicalJson(archived, {indent:2,roundCoords:false,sortById:false}),archived);
      },
      exportSplit: async () => {
        const archived = (await pack()) as unknown as ProjectArchive;
        const files = splitProjectToFiles(archived, {roundCoords:false,sortById:false});
        await exportArchive(active.name + '.split.json', { format: 'nkdb/split-1', name: active.name, files },archived);
      },
      ...(__EXAM__ ? {} : {
        inspectDesign:async(pid:string)=>{
          const project=await WS.readProject(pid,false)
          if(signal.aborted||!main.isConnected)return
          inspectDesign(project.data,t,signal,pid===id?target=>{WS.focusResult=target;go('er')}:undefined)
        },
        browseObjects:()=>browseObjects(WS.workspaceProjects(),pid=>WS.readProject(pid,false),t,signal),
        decision:async(pid:string)=>{
          if(pid!==id)return
          const label=t('Design decision','Decisione progettuale','设计决策')
          const reason=await WS.ask(t('Decision and rationale · save as version','Decisione e motivazione · salva versione','决策与理由 · 保存为版本'),'')
          if(reason?.trim()&&!signal.aborted&&main.isConnected&&current().id===pid)
            await WS.saveAll(label+' · '+reason.trim())
        },
        branchDiff:(pid:string)=>branchReview(pid,false),
        branchMerge:(pid:string)=>branchReview(pid,true),
        branchFrom:async(i:number,pid:string)=>{
          const revision=versions.get(pid)?.history[i]
          if(__EXAM__||!revision)return
          const name=await WS.ask(t('Branch name','Nome ramo','分支名称'),find(pid).name+' · '+revision.label)
          if(!name?.trim()||signal.aborted)return
          const revisionId=await WS.branchBase(pid,revision)
          if(!revisionId||signal.aborted)return
          const bases=(await file(pid+'/history')).filter(r=>r.revisionId===revisionId&&r.pinned)
          if(bases.length!==1||signal.aborted)throw Error(t('Milestone changed','Milestone modificata','里程碑已变化'))
          const {data,database}=bases[0].obj
          const copy=await create(name.trim(),{format:'deepDB/2',name:name.trim(),data,database},null)
          if(copy){meta({branch:{parent:pid,revisionId}},copy);draw()}
        },
        migrationSql: async () => {
          const history = (await file(id + '/history')) || [];
          const currentProject = await WS.readProject(id, false);
          if(signal.aborted)return false
          const latest=history[0]
          const baseline=latest && JSON.stringify(latest.obj.data?.translater)===JSON.stringify(currentProject.data?.translater)
            ? history[1] : latest
          const previous = baseline?.obj;
          if (!previous) {
            toast(t('No previous snapshot found. Save a version first.', 'Nessuno snapshot precedente trovato. Salva prima una versione.', '未找到上一快照，请先保存一个版本。'));
            return false;
          }
          return migrationPreview(previous,currentProject,active.name,new Date(baseline.at).toLocaleString())
        }
      }),
      snap: async () => {
        const label = t('Version name', 'Nome versione', '版本名');
        const name = await WS.ask(label,new Date().toLocaleString());
        if (name) {
          await WS.saveAll(name)
        }
      },
      removeVersion: (i:number,pid:string)=>clean(pid,[versions.get(pid)!.history[i]]),
      trimVersions: (pid:string)=>{
        const history=versions.get(pid)!.history
        const selected=history.filter(removableAuto)
        return clean(pid,selected,history.length-selected.length)
      },
      versionExport: async (i:number,pid:string)=>{
        const revision=versions.get(pid)?.history[i]
        if(!revision)return
        const {data,database,name}=revision.obj
        await exportArchive(find(pid).name+'-'+revision.at+'.nkdb',{format:'deepDB/2',name,data,database})
      },
      versionCopy: async (i:number,pid:string) => {
        const entry=versions.get(pid)
        const revision=entry?.history[i]
        if(!entry||!revision||!entry.body.isConnected)return
        const title=t('Restore as copy','Ripristina come copia','恢复为副本')
        const name=await WS.ask(title,find(pid).name+' · '+revision.label,false,actionRect('versionCopy:'+i+':'+pid))
        if(!name?.trim()||signal.aborted||versions.get(pid)!==entry||!entry.body.isConnected||entry.history[i]!==revision)return
        // Never switch the active draft, or copy a binding, sync identity or revision log.
        const {format,data,database}=revision.obj
        const copyId=await create(name.trim(),{format,name:name.trim(),data,database},null)
        if(copyId&&!signal.aborted){
          toast(t('Copy created','Copia creata','已创建副本')+' · '+name.trim())
          draw()
        }
      },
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
          WS.compareER(version.obj.data,now.data,version.label)
      },
      diff: async (i:number,pid:string) => {
        const {history,body} = versions.get(pid)!;
        const box = body.querySelector('[data-diff="' + i + '"]')!;
        if (box.childElementCount) return cancelComparison(box);
        const old = history[i].obj, now = await WS.readProject(pid,false);
        if(box.isConnected&&versions.get(pid)?.history===history)
          compareView(box,old.data,now.data,(old.database||'')!==(now.database||''),t,undefined,
            pid===id?target=>{WS.focusResult=target;go('er')}:undefined,async (row,others=[])=>{
              try{
                const data=restoreChange(now.data,row,t,undefined,others)
                if(!await confirmAction(t,others.length?
                  t('Restore these changes together? A recovery point will be kept.','Ripristinare queste modifiche insieme? Verrà salvato un punto di ripristino.','一起恢复下列变更？将保留恢复点。')+'\n'+
                  [row,...others].map(r=>r.tool+' · '+r.path).join('\n'):t('Restore only this item? Related objects will not be restored. A recovery point will be kept.',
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
