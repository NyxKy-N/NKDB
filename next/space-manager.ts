import {compareView,cancelComparison} from './history-view'
import type {Page} from './project-page'
import {confirmRemoval} from './removal'
import {showDialog,closeDialog} from './dialog-motion'
import {createPanelStore,type PanelField,reactElement,nativeRef,mount as mountRoot,type UIChild} from './react-ui'
import {syncError} from './recovery-policy'
import type {Input} from './space-transport'
import {trashProjects,changedWorkspace} from './project-trash'
import {lockedCatalogue,owner,type Move,type Catalogue} from './workspace-state'
import type {Translate,Project} from './projects'
type Pack={name:string,history?:unknown[],data:Record<string,unknown>,database?:string}
declare const WS:{
  list:()=>Project[],id:string,t:Translate,registry:Catalogue,workspaceProjects:()=>Project[],autoSaveEnabled:()=>boolean,
  saveForMove:(plans:Move[])=>Promise<Move[]>,ask:(prompt:string,init?:string)=>Promise<string|null>,hasUnsaved:()=>boolean,saveAll:()=>Promise<boolean>,leave:()=>Promise<boolean>,
  open:(pid:string,route:string)=>Promise<void>,renameProject:(pid:string,value:string)=>void,
  readProject:(pid:string)=>Promise<Pack>,create:(name:string,archive:Partial<Pack>,route:false|string,migration:undefined,opts:{workspaceId:string,temporary?:boolean,valid?:()=>boolean})=>Promise<string>,
  set:(k:string,v:unknown)=>void
}
type Opts={selection:Page['projectState'],draw:()=>void,refresh:()=>void,fail:(e:unknown)=>void,dl:(name:string,d:unknown)=>void}
function modal(panelStore:ReturnType<typeof createPanelStore>,title:string,body:(close:()=>void)=>UIChild,source?:Element|null){
  const el=document.createElement('dialog')
  el.className='ws-dialog nk-spaces-dialog'
  el.dataset.i18nSkip=''
  el.setAttribute('aria-label',title)
  const close=()=>closeDialog(el)
  el.onclose=()=>{mountRoot(null,el);el.remove()}
  document.body.append(el)
  mountRoot(reactElement(panelStore.view(()=>reactElement('div',null,[
    reactElement('header',null,[reactElement('h2',null,title),reactElement('button',{className:'nk-close','aria-label':WS.t('Close','Chiudi','关闭'),ref:nativeRef({events:{onClick:close}})},'×')]),
    body(close)
  ])),null),el)
  showDialog(el,source?.getBoundingClientRect())
  return el
}
export function manager(main:HTMLElement,{selection,draw,refresh,fail,dl}:Opts){
  const {t,registry:r,id}=WS
  const {picked}=selection
  const safe=(action:()=>unknown)=>async(e:MouseEvent)=>{
    const target=e.currentTarget as HTMLButtonElement
    if(target.disabled)return
    target.disabled=true
    try{await action()}catch(error){fail(error)}
    finally{target.disabled=false}
  }
  const btn=(label:string,action:()=>unknown,primary=false)=>reactElement('button',{type:'button',className:primary?'primary':'',ref:nativeRef({events:{onClick:safe(action)}})},label)
  const nameLabel=t('Workspace name','Nome workspace','工作区名称')
  const createLabel=t('New workspace','Nuovo workspace','新建工作区')
  const usable=()=>r.spaces().filter(s=>!s.archived&&!s.deleted)
  const update=()=>{draw();dispatchEvent(new Event('nkdb:save-state'))}
  const createProject=async(sid:string,name:string)=>{
    await WS.create(name,{},'er',undefined,{workspaceId:sid,temporary:true})
  }
  const enter=async(sid:string)=>{
    if(sid===r.current())return
    const target=r.projects(sid).find(p=>!p.deleted)
    if(target)await WS.open(target.id,'projects')
    else{
      const name=await WS.ask(t('Name the first project','Nome del primo progetto','为首个项目命名'))
      if(name?.trim())await createProject(sid,name)
    }
  }
  const destination=(selected:PanelField<string>,exclude?:string)=>
    reactElement('select',{'aria-label':t('Destination','Destinazione','目标工作区'),ref:nativeRef({value:selected.value,events:{
      onChange:(e:Event)=>selected.value=(e.target as HTMLSelectElement).value}})},
      usable().filter(s=>s.id!==exclude).map(s=>reactElement('option',{value:s.id},s.name)))
  const cloudTitle=t('Workspace cloud','Cloud del workspace','工作区云同步')
  function cloudPanel(sid:string){
    const cloud=window.nkSpaces!
    const linked=r.spaces().find(s=>s.id===sid)?.cloud
    const panelStore=createPanelStore()
    const form=panelStore.field<Input>({provider:linked?.provider||'dav',url:'',user:'',password:'',name:linked?.name||'',
      policy:linked?.policy||'manual',history:linked?.history||'manual',temporary:linked?.temporary??true})
    const connecting=panelStore.field(!linked),waiting=panelStore.field(false),error=panelStore.field('')
    const field=(key:'url'|'user'|'name'|'password',label:string,placeholder='')=>reactElement('label',null,[label,
      reactElement('input',{type:key==='password'?'password':'text',autoComplete:'off',spellCheck:false,placeholder,ref:nativeRef({
        value:form.value[key],events:{onInput:(e:Event)=>{form.value={...form.value,[key]:(e.target as HTMLInputElement).value}}}})})])
    const select=(label:string,value:string,pairs:string[][],apply:(v:string)=>void)=>reactElement('label',null,[label,
      reactElement('select',{ref:nativeRef({value,events:{onChange:(e:Event)=>apply((e.target as HTMLSelectElement).value)}})},
        pairs.map(([v,text])=>reactElement('option',{value:v},text)))])
    const bind=async(create:boolean)=>{
      if(linked&&(linked.name!==form.value.name||linked.provider!==form.value.provider))throw {status:400}
      const target=await cloud.connect(sid,{...form.value,name:form.value.name.trim()},create)
      if(target!==r.current()&&r.projects(target).length)await enter(target)
    }
    modal(panelStore,cloudTitle+' · '+r.spaces().find(s=>s.id===sid)?.name,close=>{
      const task=(label:string,fn:()=>Promise<void>,primary=false)=>btn(label,async()=>{
        if(waiting.value)return
        waiting.value=true;error.value=''
        try{await fn();close();update()}
        catch(e){
          error.value=syncError((e as {status:number})?.status||0,t)
          update()
        }finally{waiting.value=false}
      },primary)
      const f=form.value,priv=f.provider==='private'
      return [
        reactElement('small',{'data-space-status':sid,role:'status'},cloud.message(sid)),
        connecting.value?reactElement('form',{className:'ws-private',ref:nativeRef({events:{onSubmit:(event:Event)=>event.preventDefault()}})},[
          select(t('Provider','Servizio','服务'),f.provider,[['dav','WebDAV'],['private',t('Private server','Server privato','私有服务器')]],v=>{
            form.value={...f,provider:v as Input['provider'],url:v==='private'?'/api/projects/':'',user:'',password:''}
          }),
          field('url',priv?'API':t('Cloud folder URL','URL cartella cloud','云端文件夹地址'),priv?'/api/projects/':'https://…/NKDB/'),
          field('name',t('Remote ID','ID remoto','云端工作区标识'),'class_01'),
          priv?null:field('user',t('Username','Utente','用户名')),
          field('password',priv?'Token':t('App password','Password app','应用专用密码')),
          select(t('Sync mode','Sincronizzazione','同步模式'),f.policy,[
            ['manual',t('Manual','Manuale','手动同步')],['smart',t('Smart · two-way','Automatica bidirezionale','智能双向同步')]],v=>f.policy=v as Input['policy']),
          select(t('History','Cronologia','历史版本'),f.history,[['local',t('Local only','Solo locale','仅本地')],
            ['manual',t('Manual saves','Salvataggi manuali','手动版本')],['all',t('All saves','Tutti i salvataggi','全部版本')]],v=>f.history=v as Input['history']),
          crypto.subtle?select(t('Access','Accesso','授权'),f.temporary?'session':'device',[
            ['session',t('This session','Solo sessione','仅本次会话')],['device',t('Remember on device','Ricorda sul dispositivo','在此设备加密保存')]],v=>f.temporary=v==='session'):null
        ]):reactElement('p',null,[linked?.provider==='dav'?'WebDAV':t('Private server','Server privato','私有服务器'), ' · ',linked?.name,' · ',
          linked?.policy==='smart'?t('Two-way','Bidirezionale','智能双向'):t('Manual','Manuale','手动')]),
        error.value?reactElement('p',{role:'alert'},error.value):null,
        reactElement('div',{className:'ws-row'},connecting.value?[
          !linked?task(t('Upload workspace','Carica workspace','上传此工作区'),()=>bind(true),true):null,
          task(linked?t('Reconnect','Ricollega','重新授权'):t('Open as separate workspace','Apri in un workspace separato','下载到独立工作区'),()=>bind(false),!!linked)
        ]:[
          task(t('Sync now','Sincronizza','立即同步'),()=>cloud.sync(sid,'review'),true),
          task(t('Download changes','Scarica modifiche','下载更改'),()=>cloud.sync(sid,'download')),
          btn(t('Reconnect','Ricollega','重新授权'),()=>{connecting.value=true}),
          task(t('Disconnect','Scollega','断开连接'),()=>cloud.disconnect(sid))
        ])
      ]
    })
  }
  function browse(){
    const panelStore=createPanelStore()
    const filter=panelStore.field(''),stamp=panelStore.field(0)
    const reload=()=>{stamp.value++;update()}
    const run=async(name:string,source?:string)=>{
      const sid=r.add(name)
      reload()
      if(source){
        for(const p of r.projects(source).filter(p=>!p.deleted&&!p.temporary)){
          const before=JSON.stringify(p)
          const valid=()=>main.isConnected&&popup.open&&usable().some(s=>s.id===sid)&&
            JSON.stringify(r.projects(source).find(row=>row.id===p.id))===before
          await lockedCatalogue(async()=>{
            if(!valid())throw changedWorkspace(t)
            const data=await WS.readProject(p.id)
            if(!valid())throw changedWorkspace(t)
            await WS.create(p.name,data,false,undefined,{workspaceId:sid,valid})
          })
        }
        reload()
      }
    }
    const trigger=main.closest('.ws-shell')?.querySelector('.nk-space-trigger')
    const popup=modal(panelStore,t('Workspaces','Workspace','工作区'),close=>{
      void stamp.value
      const rows=r.spaces()
      const counts=new Map<string,number>()
      const shown=rows.filter(s=>s.name.toLowerCase().includes(filter.value.trim().toLowerCase()))
        .sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite))
      const groups=[shown.filter(s=>!s.deleted&&!s.favorite),shown.filter(s=>!s.deleted&&s.favorite)]
      const order=new Map(groups.flatMap(group=>group.map((s,i)=>[s.id,i] as const)))
      for(const p of WS.list())if(!p.deleted&&!p.temporary)counts.set(owner(p),(counts.get(owner(p))||0)+1)
      return [
        reactElement('div',{className:'ws-row'},[reactElement('input',{type:'search',placeholder:t('Find a workspace','Cerca workspace','搜索工作区'),ref:nativeRef({events:{
          onInput:(e:Event)=>filter.value=(e.target as HTMLInputElement).value}})}),
          btn('+ '+createLabel,async()=>{const name=await WS.ask(nameLabel);if(name?.trim())await run(name)},true)]),
        ...shown.map(s=>{
            const sid=s.id,active=sid===r.current(),locked=sid==='local'||active
            const index=order.get(sid)!,group=groups[Number(!!s.favorite)]
            const toggle=(v:Parameters<Catalogue['change']>[1],delta=0)=>{
              if(JSON.stringify(r.spaces())!==JSON.stringify(rows))
                throw Error(t('Workspace changed. Refresh and retry.','Workspace modificato. Aggiorna e riprova.','工作区已改变，请刷新后重试。'))
              r.change(sid,v,delta,delta?group[index+delta]?.id:undefined);reload()
            }
            const status=s.deleted?t('Trash','Cestino','回收站'):s.archived?t('Archived','Archiviato','已归档'):
              (s.auto?t('Auto-save','Salvataggio automatico','自动保存'):t('Manual','Manuale','手动保存'))
            return reactElement('section',{key:sid,ref:nativeRef({onHostMounted:v=>{if(v instanceof HTMLElement&&rows.length<=30)window.nkMotion?.enter(v,'row')}})},[
              reactElement('div',{className:'ws-row'},[
                reactElement('strong',null,(s.favorite?'★ ':'')+s.name),reactElement('small',null,(counts.get(s.id)||0)+' · '+status),
                active?reactElement('small',null,t('Current','Attuale','当前')):s.deleted||s.archived?
                  btn(t('Restore','Ripristina','恢复'),()=>toggle({deleted:false,archived:false})):
                  btn(t('Open','Apri','打开'),()=>{close();return enter(sid)})]),
              !s.deleted?reactElement('details',null,[reactElement('summary',null,t('Manage','Gestisci','管理')),reactElement('div',{className:'ws-row'},[
                !active&&!s.archived?btn(cloudTitle,()=>{close();cloudPanel(sid)}):null,
                btn(t('Rename','Rinomina','重命名'),async()=>{const name=await WS.ask(nameLabel,s.name);if(name?.trim())toggle({name})}),
                btn(s.favorite?t('Unstar','Rimuovi preferito','取消收藏'):t('Star','Preferiti','收藏'),()=>toggle({favorite:!s.favorite})),
                index?btn(t('Move up','Sposta su','上移'),()=>toggle({},-1)):null,
                index<group.length-1?btn(t('Move down','Sposta giù','下移'),()=>toggle({},1)):null,
                btn(t('Duplicate','Duplica','复制'),async()=>{const name=await WS.ask(nameLabel,s.name+' (2)');if(name?.trim())await run(name,sid)}),
                btn(t('Export','Esporta','导出'),()=>batch(r.projects(sid).filter(p=>!p.deleted).map(p=>p.id),s.name)),
                locked||s.archived?null:btn(t('Archive','Archivia','归档'),()=>toggle({archived:true})),
                locked?null:btn(t('Move to trash','Sposta nel cestino','移入回收站'),async()=>{
                  if(await confirmRemoval(t,s.name+' · '+t('Move to trash?','Spostare nel cestino?','移入回收站？'),{trash:true})&&sid!==r.current())toggle({deleted:true})
                })
              ])]):null
            ])
          })
      ]
    },trigger)
    trigger?.setAttribute('aria-expanded','true')
    popup.addEventListener('close',()=>trigger?.setAttribute('aria-expanded','false'),{once:true})
  }
  async function batch(ids:string[],name='projects'){
    const projects=[]
    for(const pid of ids)projects.push(await WS.readProject(pid))
    dl(name+'.nkdb',{format:'deepDB/batch',projects})
  }
  function clone(pid:string){
    const p=r.projects().find(p=>p.id===pid)
    if(!p||p.deleted)throw changedWorkspace(t)
    const source=JSON.stringify(p),choices=JSON.stringify(usable())
    const panelStore=createPanelStore()
    const sid=panelStore.field(r.current()),name=panelStore.field(p.name+' (2)')
    const flags=[panelStore.field(true),panelStore.field(true),panelStore.field(true)]
    const labels=[t('History','Cronologia','历史版本'),t('Report','Relazione','报告'),t('Database','Database','数据库')]
    const title=t('Duplicate project','Duplica progetto','复制项目')
    const popup=modal(panelStore,title,close=>[
      reactElement('input',{autoFocus:true,'aria-label':title,ref:nativeRef({value:name.value,events:{onInput:(e:Event)=>name.value=(e.target as HTMLInputElement).value}})}),
      destination(sid),
      ...flags.map((f,i)=>reactElement('label',null,[reactElement('input',{type:'checkbox',ref:nativeRef({checked:f.value,events:{onChange:()=>f.value=!f.value}})}),labels[i]])),
      btn(title,async()=>{
        if(!name.value.trim())throw Error(t('Enter a name','Inserisci un nome','请输入名称'))
        const target=sid.value,title=name.value.trim(),options=flags.map(f=>f.value)
        const valid=()=>main.isConnected&&popup.open&&sid.value===target&&name.value.trim()===title&&
          flags.every((f,i)=>f.value===options[i])&&JSON.stringify(usable())===choices&&
          usable().some(s=>s.id===target)&&JSON.stringify(r.projects().find(row=>row.id===pid))===source
        await lockedCatalogue(async()=>{
          if(!valid())throw changedWorkspace(t)
          const data=await WS.readProject(pid)
          if(!options[0])delete data.history
          for(const entry of [data,...(data.history||[]).map(x=>(x as {obj:Pack}).obj)]){
            if(!options[1])delete entry.data.report
            if(!options[2])delete entry.database
          }
          if(!valid())throw changedWorkspace(t)
          await WS.create(title,data,false,undefined,{workspaceId:target,valid})
        })
        close();update()
      },true)
    ])
  }
  const moveLabel=t('Move','Sposta','移动')
  function move(ids:string[],verify?:()=>void){
    const source=r.current(),choices=JSON.stringify(usable()),oldPlans=JSON.stringify(r.plans())
    const selected=new Set(ids)
    const projects=()=>JSON.stringify(WS.workspaceProjects().filter(p=>selected.has(p.id)))
    const reviewed=projects()
    const panelStore=createPanelStore()
    const sid=panelStore.field(usable().find(s=>s.id!==r.current())?.id||'')
    if(!sid.value){browse();return}
    modal(panelStore,moveLabel,close=>[destination(sid,r.current()),btn(moveLabel,()=>{
      verify?.()
      if(!main.isConnected||source!==r.current()||choices!==JSON.stringify(usable())||
        oldPlans!==JSON.stringify(r.plans())||projects()!==reviewed)
        throw Error(t('Selection changed. Review again.','Selezione cambiata. Ricontrolla.','选择内容已变化，请重新核对。'))
      r.plan(ids,sid.value);picked.clear();close();update()
    },true)])
  }
  async function recoveredDiff(pid:string){
    const [source,kind]=JSON.parse(sessionStorage.getItem('nkdb:recovery-source:'+pid)||'[]')
    const rows=WS.workspaceProjects()
    if(![pid,source].every(key=>rows.some(p=>p.id===key&&!p.deleted))||typeof kind!=='string')throw Error(t('Source unavailable','Origine non disponibile','原项目不可用'))
    const [a,b]=await Promise.all([WS.readProject(source),WS.readProject(pid)])
    if(main.isConnected)displayDiff({...a,data:{[kind]:a.data[kind]}},{...b,data:{[kind]:b.data[kind]}},false)
  }
  function displayDiff(a:Pack,b:Pack,databaseChanged:boolean){
    const box=document.createElement('div')
    box.dataset.diff=''
    const dialog=modal(createPanelStore(),t('Compare projects','Confronta progetti','对比项目'),()=>reactElement('div',{ref:nativeRef({setNode:(node:Element|null)=>{if(node instanceof HTMLElement)node.append(box)}})}))
    dialog.addEventListener('close',()=>cancelComparison(box),{once:true})
    compareView(box,a.data,b.data,databaseChanged,t,a.name+' → '+b.name)
  }
  function models(launch:(pid:string,kind:string)=>unknown,fork:(pid:string,keys:string[])=>Promise<void>){
    const tools=[['er','designER'],['translater','translatER'],['noer','noER'],['ra','designQT']]
    const rows=WS.workspaceProjects().filter(p=>!p.deleted)
    const panelStore=createPanelStore()
    const filter=panelStore.field('')
    const chosen=panelStore.field(tools.map(([kind])=>kind))
    modal(panelStore,t('Model workspace','Area modelli','模型工作区'),close=>[
      reactElement('input',{type:'search',placeholder:t('Filter projects','Filtra progetti','筛选项目'),'aria-label':t('Filter projects','Filtra progetti','筛选项目'),ref:nativeRef({events:{onInput:(e:Event)=>{filter.value=(e.target as HTMLInputElement).value}}})}),
      reactElement('p',null,t('Choose a project and editor. Each browser tab keeps its own undo history.','Scegli un progetto e un editor. Ogni scheda del browser ha una cronologia indipendente.','选择项目和编辑器。每个浏览器标签页独立保留撤销历史。')),
      reactElement('details',{className:'ws-fold'},[
        reactElement('summary',null,t('Create an independent model set','Crea un gruppo indipendente','创建独立模型集')),
        reactElement('p',null,t('Choose models, then a source project. Linked models are included. Notes, database and history stay in the original.','Scegli i modelli e il progetto di origine. I modelli collegati sono inclusi. Note, database e cronologia restano nel progetto originale.','选择模型和来源项目。自动包含依赖模型，备注、数据库和版本历史保留在原项目中。')),
        reactElement('div',{className:'ws-row'},tools.map(([kind,label])=>reactElement('label',null,[
          reactElement('input',{type:'checkbox',ref:nativeRef({checked:chosen.value.includes(kind),events:{onChange:(e:Event)=>{
            chosen.value=(e.target as HTMLInputElement).checked?[...chosen.value,kind]:chosen.value.filter(k=>k!==kind)
          }}})}),label
        ]))),
        reactElement('div',{className:'ws-row'},rows.filter(p=>p.name.toLowerCase().includes(filter.value.toLowerCase())).map(p=>
          reactElement('button',{type:'button',disabled:!chosen.value.length,'data-copy-models':p.id,ref:nativeRef({events:{onClick:safe(()=>{close();return fork(p.id,[...chosen.value])})}})},p.name)))
      ]),
      ...rows.filter(p=>p.name.toLowerCase().includes(filter.value.toLowerCase())).map(p=>reactElement('section',{key:p.id},[
        reactElement('strong',{style:{overflowWrap:'anywhere'}},p.name),
        reactElement('div',{className:'ws-row'},tools.map(([kind,label])=>btn(label,()=>{close();return launch(p.id,kind)})))
      ]))
    ])
  }
  const controls=main.closest('.ws-shell')!.querySelector<HTMLElement>('.nk-workspace-bar')!
  const actions=main.querySelector<HTMLElement>('.nk-bulk')!
  function toolbar(){
    const current=r.active()
    const plans=r.plans()
    const spaces=r.spaces()
    const names=new Map(spaces.map(s=>[s.id,s.name]))
    const unchanged=()=>JSON.stringify(spaces)===JSON.stringify(r.spaces())
    const rows=WS.workspaceProjects()
    const matches=rows.filter(p=>picked.has(p.id)&&!p.deleted)
    if(matches.length!==picked.size){
      const valid=new Set(matches.map(p=>p.id))
      for(const pid of picked)if(!valid.has(pid))picked.delete(pid)
    }
    const visible=Array.from(main.querySelectorAll<HTMLInputElement>('[data-pick]'))
    for(const input of visible)input.checked=picked.has(input.value)
    const trash=main.querySelector<HTMLSelectElement>('#sort')?.value==='trash'
    const ids=trash?[]:[...picked]
    const hidden=ids.length-visible.filter(input=>input.checked).length
    const space=r.current()
    const preview=matches.map(item=>item.name)
    const undo=selection.undo
    const changed=t('Selection changed. Review again.','Selezione cambiata. Ricontrolla.','选择内容已变化，请重新核对。')
    const verify=()=>{
      const fresh=new Map(WS.workspaceProjects().map(p=>[p.id,p]))
      if(!main.isConnected||space!==r.current()||!unchanged()||picked.size!==ids.length||
        matches.some(old=>{
          const item=fresh.get(old.id)
          return !picked.has(old.id)||!item||item.deleted||item.name!==old.name||item.updated!==old.updated
        }))throw Error(changed)
    }
    const compare=async()=>{
      verify()
      const [a,b]=await Promise.all(ids.map(pid=>WS.readProject(pid)))
      verify()
      displayDiff(a,b,a.database!==b.database)
    }
    mountRoot(reactElement('div',{className:'ws-row'},[
      reactElement('button',{className:'nk-space-trigger',type:'button','aria-haspopup':'dialog',ref:nativeRef({events:{onClick:safe(browse)}})},[reactElement('span',{className:'nk-glyph nk-device','aria-hidden':'true'}),current?.name||'—']),
      reactElement('label',null,[reactElement('input',{type:'checkbox',ref:nativeRef({checked:WS.autoSaveEnabled(),events:{onChange:async(e:Event)=>{
        const el=e.target as HTMLInputElement
        const auto=el.checked
        el.disabled=true
        try{
          if(auto&&WS.hasUnsaved()&&!(await WS.saveAll())){el.checked=false;return}
          if(!main.isConnected||space!==r.current()||!unchanged()||auto&&WS.hasUnsaved())throw Error(changed)
          r.change(space,{auto})
          // Advance only our own committed field. External edits still fail the
          // catalogue comparison on the next action.
          spaces.find(item=>item.id===space)!.auto=auto
          dispatchEvent(new Event('nkdb:save-state'))
        }catch(error){el.checked=!auto;fail(error)}
        finally{el.disabled=false}
      }}})}),t('Auto-save','Salvataggio automatico','自动保存')]),
      reactElement('button',{'data-space-cloud':'',type:'button',title:cloudTitle,'aria-label':cloudTitle,onClick:()=>cloudPanel(r.current())},[
        reactElement('svg',{'aria-hidden':'true',width:18,height:18,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.75,strokeLinecap:'round',strokeLinejoin:'round'},[
          reactElement('path',{d:'M6 17a4.5 4.5 0 0 1-.7-8.94A7 7 0 0 1 19 9a4 4 0 0 1-.5 8M9 14l3-3 3 3m-3-3v10'})
        ]),reactElement('span',null,cloudTitle)
      ]),
      current?.cloud?reactElement('small',{'data-space-status':r.current(),role:'status'},window.nkSpaces?.message(r.current())||current.cloud.name):null,
      reactElement('span',{'data-save-slot':'',ref:nativeRef({onHostMounted:slot=>{
        if(slot.isConnected)window.dispatchEvent(new Event('nk:save-slot-ready'))
      }})})
    ]),controls)
    mountRoot(reactElement('div',null,[
      ids.length?reactElement('div',{className:'ws-row'},[
        reactElement('strong',null,String(ids.length)),
        reactElement('details',{className:'ws-fold'},[
          reactElement('summary',null,hidden?t(hidden+' hidden',hidden+' nascosti','已隐藏 '+hidden+' 项'):t('Review selection','Verifica selezione','查看所选项目')),
          reactElement('ul',null,preview.map(name=>reactElement('li',{style:{overflowWrap:'anywhere'}},name)))
        ]),
        ids.length===2?btn(t('Compare','Confronta','对比'),compare):null,
        btn(t('Select visible','Seleziona visibili','选择可见项目'),()=>{visible.forEach(i=>picked.add(i.value));toolbar()}),
        btn(moveLabel,()=>{verify();move(ids,verify)}),btn(t('Export','Esporta','导出'),()=>{verify();return batch(ids)}),
        !picked.has(id)?btn(t('Trash','Cestino','移入回收站'),async()=>{
          verify()
          const reviewed=WS.list().filter(p=>picked.has(p.id))
          if(matches.length!==ids.length||!await confirmRemoval(t,t('Move selected projects to trash?','Spostare i progetti nel cestino?','将所选项目移入回收站？')+' · '+matches.length+'\n'+preview.slice(0,8).join(' · ')+(preview.length>8?' …':'')+(hidden?'\n'+t('Hidden by filter: ','Nascosti dal filtro: ','被筛选隐藏的项目：')+hidden:''),{trash:true}))return
          selection.undo=await trashProjects(r,WS.list,t,reviewed,true,()=>{verify();return true})
          selection.last=undefined
          picked.clear();refresh()
        }):null,
        btn(t('Clear','Annulla','取消选择'),()=>{picked.clear();selection.last=undefined;toolbar()})
      ]):null,
      undo?btn(t('Undo trash','Annulla spostamento nel cestino','撤销移入回收站')+' · '+undo.length,async()=>{
        await trashProjects(r,WS.list,t,undo,false,()=>main.isConnected&&selection.undo===undo&&space===r.current())
        selection.undo=undefined
        refresh()
      }):null,
      !trash&&plans.length?reactElement('div',{className:'ws-row'},[
        ...plans.map(m=>reactElement('small',null,(WS.list().find(p=>p.id===m.id)?.name||'—')+' → '+names.get(m.to))),
        btn(t('Confirm and save changes','Conferma e salva modifiche','确认并保存更改'),async()=>{
          const reviewed=WS.hasUnsaved()?await WS.saveForMove(plans):plans
          if(space!==r.current()||!unchanged())throw Error(changed)
          await r.commitMoves(reviewed,()=>main.isConnected&&WS.id===id&&!WS.hasUnsaved());update()
        },true),btn(t('Undo changes','Annulla modifiche','撤销更改'),()=>{r.undo(plans);update()})
      ]):null
    ]),actions)
    dispatchEvent(new Event('nkdb:save-state'))
  }
  main.addEventListener('change',e=>{
    const input=e.target
    if(!(input instanceof HTMLInputElement)||!input.hasAttribute('data-pick'))return
    const ids=Array.from(main.querySelectorAll<HTMLInputElement>('[data-pick]'),i=>i.value)
    const left=ids.indexOf(selection.last??''),right=ids.indexOf(input.value)
    if(shift&&left>=0)ids.slice(Math.min(left,right),Math.max(left,right)+1).forEach(pid=>picked.add(pid))
    if(input.checked)picked.add(input.value);else picked.delete(input.value)
    selection.last=input.value;toolbar()
  })
  let shift=false
  main.addEventListener('click',e=>{shift=e.shiftKey},true)
  function dispose(){
    mountRoot(null,controls)
    mountRoot(null,actions)
  }
  return {toolbar,move,clone,createProject,models,recoveredDiff,dispose}
}
