import {compareView,cancelComparison} from './history-view'
import type {Page} from './project-page'
import {confirmRemoval} from './removal'
import {showDialog,closeDialog} from './dialog-motion'
import {h,render,ref,type VNodeChild} from 'vue'
import {syncError} from './recovery-policy'
import type {Input} from './space-transport'
import {owner,type Catalogue} from './workspace-state'
import type {Translate,Project} from './projects'
type Pack={name:string,history?:unknown[],data:Record<string,unknown>,database?:string}
declare const WS:{
  list:()=>Project[],id:string,t:Translate,registry:Catalogue,workspaceProjects:()=>Project[],autoSaveEnabled:()=>boolean,
  saveLocal:()=>Promise<void>,ask:(prompt:string,init?:string)=>Promise<string|null>,hasUnsaved:()=>boolean,saveAll:()=>Promise<boolean>,leave:()=>Promise<boolean>,
  open:(pid:string,route:string)=>Promise<void>,renameProject:(pid:string,value:string)=>void,
  readProject:(pid:string)=>Promise<Pack>,create:(name:string,archive:Partial<Pack>,route:false|string,migration:undefined,opts:{workspaceId:string,temporary?:boolean})=>Promise<string>,
  set:(k:string,v:unknown)=>void
}
type Opts={selection:Page['projectState'],draw:()=>void,refresh:()=>void,fail:(e:unknown)=>void,dl:(name:string,d:unknown)=>void}
function modal(title:string,body:(close:()=>void)=>VNodeChild,source?:Element|null){
  const el=document.createElement('dialog')
  el.className='ws-dialog nk-spaces-dialog'
  el.dataset.i18nSkip=''
  el.setAttribute('aria-label',title)
  const close=()=>closeDialog(el)
  el.onclose=()=>{render(null,el);el.remove()}
  document.body.append(el)
  render(h({setup:()=>()=>h('div',[
    h('header',[h('h2',title),h('button',{class:'nk-close','aria-label':WS.t('Close','Chiudi','关闭'),onClick:close},'×')]),
    body(close)
  ])}),el)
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
  const btn=(label:string,action:()=>unknown,primary=false)=>h('button',{type:'button',class:primary?'primary':'',onClick:safe(action)},label)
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
  const destination=(selected:ReturnType<typeof ref<string>>,exclude?:string)=>
    h('select',{'aria-label':t('Destination','Destinazione','目标工作区'),value:selected.value,
      onChange:(e:Event)=>selected.value=(e.target as HTMLSelectElement).value},
      usable().filter(s=>s.id!==exclude).map(s=>h('option',{value:s.id},s.name)))
  const cloudTitle=t('Workspace cloud','Cloud del workspace','工作区云同步')
  function cloudPanel(sid:string){
    const cloud=window.nkSpaces!
    const linked=r.spaces().find(s=>s.id===sid)?.cloud
    const form=ref<Input>({provider:linked?.provider||'dav',url:'',user:'',password:'',name:linked?.name||'',
      policy:linked?.policy||'manual',history:linked?.history||'manual',temporary:linked?.temporary??true})
    const connecting=ref(!linked),waiting=ref(false),error=ref('')
    const field=(key:'url'|'user'|'name'|'password',label:string,placeholder='')=>h('label',[label,
      h('input',{type:key==='password'?'password':'text',autocomplete:'off',spellcheck:false,
        value:form.value[key],placeholder,onInput:(e:Event)=>form.value[key]=(e.target as HTMLInputElement).value})])
    const select=(label:string,value:string,pairs:string[][],apply:(v:string)=>void)=>h('label',[label,
      h('select',{value,onChange:(e:Event)=>apply((e.target as HTMLSelectElement).value)},
        pairs.map(([v,text])=>h('option',{value:v},text)))])
    const bind=async(create:boolean)=>{
      if(linked&&(linked.name!==form.value.name||linked.provider!==form.value.provider))throw {status:400}
      const target=await cloud.connect(sid,{...form.value,name:form.value.name.trim()},create)
      if(target!==r.current()&&r.projects(target).length)await enter(target)
    }
    modal(cloudTitle+' · '+r.spaces().find(s=>s.id===sid)?.name,close=>{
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
        h('small',{'data-space-status':sid,role:'status'},cloud.message(sid)),
        connecting.value?h('form',{class:'ws-private',onSubmit:(event:Event)=>event.preventDefault()},[
          select(t('Provider','Servizio','服务'),f.provider,[['dav','WebDAV'],['private',t('Private server','Server privato','私有服务器')]],v=>{
            f.provider=v as Input['provider'];f.url=v==='private'?'/api/projects/':'';f.user='';f.password=''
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
        ]):h('p',[linked?.provider==='dav'?'WebDAV':t('Private server','Server privato','私有服务器'), ' · ',linked?.name,' · ',
          linked?.policy==='smart'?t('Two-way','Bidirezionale','智能双向'):t('Manual','Manuale','手动')]),
        error.value?h('p',{role:'alert'},error.value):null,
        h('div',{class:'ws-row'},connecting.value?[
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
    const filter=ref(''),stamp=ref(0)
    const reload=()=>{stamp.value++;update()}
    const run=async(name:string,source?:string)=>{
      const sid=r.add(name)
      reload()
      if(source){
        for(const p of r.projects(source).filter(p=>!p.deleted&&!p.temporary)){
          await WS.create(p.name,await WS.readProject(p.id),false,undefined,{workspaceId:sid})
        }
        reload()
      }
    }
    const trigger=main.closest('.ws-shell')?.querySelector('.nk-space-trigger')
    const popup=modal(t('Workspaces','Workspace','工作区'),close=>{
      void stamp.value
      const rows=r.spaces()
      const counts=new Map<string,number>()
      const order=new Map(rows.map((s,i)=>[s.id,i]))
      for(const p of WS.list())if(!p.deleted&&!p.temporary)counts.set(owner(p),(counts.get(owner(p))||0)+1)
      return [
        h('div',{class:'ws-row'},[h('input',{type:'search',placeholder:t('Find a workspace','Cerca workspace','搜索工作区'),
          onInput:(e:Event)=>filter.value=(e.target as HTMLInputElement).value}),
          btn('+ '+createLabel,async()=>{const name=await WS.ask(nameLabel);if(name?.trim())await run(name)},true)]),
        ...rows.filter(s=>s.name.toLowerCase().includes(filter.value.trim().toLowerCase()))
          .sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite)).map(s=>{
            const sid=s.id,active=sid===r.current(),locked=sid==='local'||active
            const toggle=(v:Parameters<Catalogue['change']>[1],delta=0)=>{r.change(sid,v,delta);reload()}
            const index=order.get(sid)!
            const status=s.deleted?t('Trash','Cestino','回收站'):s.archived?t('Archived','Archiviato','已归档'):
              (s.auto?t('Auto-save','Salvataggio automatico','自动保存'):t('Manual','Manuale','手动保存'))
            return h('section',{key:sid,onVnodeMounted:v=>{if(v.el instanceof HTMLElement&&rows.length<=30)window.nkMotion?.enter(v.el,'row')}},[
              h('div',{class:'ws-row'},[
                h('strong',(s.favorite?'★ ':'')+s.name),h('small',(counts.get(s.id)||0)+' · '+status),
                active?h('small',t('Current','Attuale','当前')):s.deleted||s.archived?
                  btn(t('Restore','Ripristina','恢复'),()=>toggle({deleted:false,archived:false})):
                  btn(t('Open','Apri','打开'),()=>{close();return enter(sid)})]),
              !s.deleted?h('details',[h('summary',t('Manage','Gestisci','管理')),h('div',{class:'ws-row'},[
                !active&&!s.archived?btn(cloudTitle,()=>{close();cloudPanel(sid)}):null,
                btn(t('Rename','Rinomina','重命名'),async()=>{const name=await WS.ask(nameLabel,s.name);if(name?.trim())toggle({name})}),
                btn(s.favorite?t('Unstar','Rimuovi preferito','取消收藏'):t('Star','Preferiti','收藏'),()=>toggle({favorite:!s.favorite})),
                index?btn(t('Move up','Sposta su','上移'),()=>toggle({},-1)):null,
                index<rows.length-1?btn(t('Move down','Sposta giù','下移'),()=>toggle({},1)):null,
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
    const p=r.projects().find(p=>p.id===pid)!
    const sid=ref(r.current()),name=ref(p.name+' (2)')
    const flags=[ref(true),ref(true),ref(true)]
    const labels=[t('History','Cronologia','历史版本'),t('Report','Relazione','报告'),t('Database','Database','数据库')]
    const title=t('Duplicate project','Duplica progetto','复制项目')
    modal(title,close=>[
      h('input',{autofocus:true,value:name.value,'aria-label':title,onInput:(e:Event)=>name.value=(e.target as HTMLInputElement).value}),
      destination(sid),
      ...flags.map((f,i)=>h('label',[h('input',{type:'checkbox',checked:f.value,onChange:()=>f.value=!f.value}),labels[i]])),
      btn(title,async()=>{
        if(!name.value.trim())throw Error(t('Enter a name','Inserisci un nome','请输入名称'))
        const data=await WS.readProject(pid)
        if(!flags[0].value)delete data.history
        for(const entry of [data,...(data.history||[]).map(x=>(x as {obj:Pack}).obj)]){
          if(!flags[1].value)delete entry.data.report
          if(!flags[2].value)delete entry.database
        }
        await WS.create(name.value.trim(),data,false,undefined,{workspaceId:sid.value})
        close();update()
      },true)
    ])
  }
  const moveLabel=t('Move','Sposta','移动')
  function move(ids:string[]){
    const sid=ref(usable().find(s=>s.id!==r.current())?.id||'')
    if(!sid.value){browse();return}
    modal(moveLabel,close=>[destination(sid,r.current()),btn(moveLabel,()=>{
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
    const dialog=modal(t('Compare projects','Confronta progetti','对比项目'),()=>h('div',{ref:node=>{if(node instanceof HTMLElement)node.append(box)}}))
    dialog.addEventListener('close',()=>cancelComparison(box),{once:true})
    compareView(box,a.data,b.data,databaseChanged,t,a.name+' → '+b.name)
  }
  function models(launch:(pid:string,kind:string)=>unknown,fork:(pid:string,keys:string[])=>Promise<void>){
    const tools=[['er','designER'],['translater','translatER'],['noer','noER'],['ra','designQT']]
    const rows=WS.workspaceProjects().filter(p=>!p.deleted)
    const filter=ref('')
    const chosen=ref(tools.map(([kind])=>kind))
    modal(t('Model workspace','Area modelli','模型工作区'),close=>[
      h('input',{type:'search',placeholder:t('Filter projects','Filtra progetti','筛选项目'),'aria-label':t('Filter projects','Filtra progetti','筛选项目'),onInput:(e:Event)=>{filter.value=(e.target as HTMLInputElement).value}}),
      h('p',t('Choose a project and editor. Each browser tab keeps its own undo history.','Scegli un progetto e un editor. Ogni scheda del browser ha una cronologia indipendente.','选择项目和编辑器。每个浏览器标签页独立保留撤销历史。')),
      h('details',{class:'ws-fold'},[
        h('summary',t('Create an independent model set','Crea un gruppo indipendente','创建独立模型集')),
        h('p',t('Choose models, then a source project. Linked models are included. Notes, database and history stay in the original.','Scegli i modelli e il progetto di origine. I modelli collegati sono inclusi. Note, database e cronologia restano nel progetto originale.','选择模型和来源项目。自动包含依赖模型，备注、数据库和版本历史保留在原项目中。')),
        h('div',{class:'ws-row'},tools.map(([kind,label])=>h('label',[
          h('input',{type:'checkbox',checked:chosen.value.includes(kind),onChange:(e:Event)=>{
            chosen.value=(e.target as HTMLInputElement).checked?[...chosen.value,kind]:chosen.value.filter(k=>k!==kind)
          }}),label
        ]))),
        h('div',{class:'ws-row'},rows.filter(p=>p.name.toLowerCase().includes(filter.value.toLowerCase())).map(p=>
          h('button',{type:'button',disabled:!chosen.value.length,'data-copy-models':p.id,onClick:safe(()=>{close();return fork(p.id,[...chosen.value])})},p.name)))
      ]),
      ...rows.filter(p=>p.name.toLowerCase().includes(filter.value.toLowerCase())).map(p=>h('section',{key:p.id},[
        h('strong',{style:{overflowWrap:'anywhere'}},p.name),
        h('div',{class:'ws-row'},tools.map(([kind,label])=>btn(label,()=>{close();return launch(p.id,kind)})))
      ]))
    ])
  }
  const controls=main.closest('.ws-shell')!.querySelector<HTMLElement>('.nk-workspace-bar')!
  const actions=main.querySelector<HTMLElement>('.nk-bulk')!
  function toolbar(){
    const current=r.active()
    const plans=r.plans()
    const names=new Map(r.spaces().map(s=>[s.id,s.name]))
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
      if(!main.isConnected||space!==r.current()||picked.size!==ids.length||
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
    render(h('div',{class:'ws-row'},[
      h('button',{class:'nk-space-trigger',type:'button',onClick:safe(browse),'aria-haspopup':'dialog'},[h('span',{class:'nk-glyph nk-device','aria-hidden':'true'}),current?.name||'—']),
      h('label',[h('input',{type:'checkbox',checked:WS.autoSaveEnabled(),onChange:async(e:Event)=>{
        const el=e.target as HTMLInputElement
        try{
          if(el.checked&&WS.hasUnsaved()&&!(await WS.saveAll())){el.checked=false;return}
          r.change(r.current(),{auto:el.checked})
          dispatchEvent(new Event('nkdb:save-state'))
        }catch(error){el.checked=!el.checked;fail(error)}
      }}),t('Auto-save','Salvataggio automatico','自动保存')]),
      h('button',{'data-space-cloud':'',type:'button',onClick:()=>cloudPanel(r.current())},cloudTitle),
      current?.cloud?h('small',{'data-space-status':r.current(),role:'status'},window.nkSpaces?.message(r.current())||current.cloud.name):null,
      h('span',{'data-save-slot':''})
    ]),controls)
    render(h('div',[
      ids.length?h('div',{class:'ws-row'},[
        h('strong',String(ids.length)),
        h('details',{class:'ws-fold'},[
          h('summary',hidden?t(hidden+' hidden',hidden+' nascosti','已隐藏 '+hidden+' 项'):t('Review selection','Verifica selezione','查看所选项目')),
          h('ul',preview.map(name=>h('li',{style:{overflowWrap:'anywhere'}},name)))
        ]),
        ids.length===2?btn(t('Compare','Confronta','对比'),compare):null,
        btn(t('Select visible','Seleziona visibili','选择可见项目'),()=>{visible.forEach(i=>picked.add(i.value));toolbar()}),
        btn(moveLabel,()=>{verify();move(ids)}),btn(t('Export','Esporta','导出'),()=>{verify();return batch(ids)}),
        !picked.has(id)?btn(t('Trash','Cestino','移入回收站'),async()=>{
          verify()
          if(ids.some(pid=>(window as Window&{NKStorage?:{boundProject:(id:string)=>boolean}}).NKStorage?.boundProject(pid)))throw Error(t('Disconnect before deleting','Scollega prima di eliminare','删除前需断开同步'))
          if(matches.length!==ids.length||!await confirmRemoval(t,t('Move selected projects to trash?','Spostare i progetti nel cestino?','将所选项目移入回收站？')+' · '+matches.length+'\n'+preview.slice(0,8).join(' · ')+(preview.length>8?' …':'')+(hidden?'\n'+t('Hidden by filter: ','Nascosti dal filtro: ','被筛选隐藏的项目：')+hidden:''),{trash:true}))return
          verify()
          if(ids.some(pid=>(window as Window&{NKStorage?:{boundProject:(id:string)=>boolean}}).NKStorage?.boundProject(pid)))throw Error(changed)
          const at=Date.now()
          const all=WS.list()
          WS.set('projects',all.map(p=>picked.has(p.id)&&owner(p)===r.current()?{...p,deleted:true,deletedAt:at}:p))
          selection.undo={ids,at}
          selection.last=undefined
          picked.clear();refresh()
        }):null,
        btn(t('Clear','Annulla','取消选择'),()=>{picked.clear();selection.last=undefined;toolbar()})
      ]):null,
      undo?btn(t('Undo trash','Annulla spostamento nel cestino','撤销移入回收站')+' · '+undo.ids.length,()=>{
        const all=WS.list()
        const targets=new Set(undo.ids)
        const valid=all.filter(p=>targets.has(p.id)&&owner(p)===space&&p.deleted&&p.deletedAt===undo.at)
        if(space!==r.current()||valid.length!==targets.size){selection.undo=undefined;toolbar();throw Error(changed)}
        WS.set('projects',all.map(p=>targets.has(p.id)?{...p,deleted:false,deletedAt:undefined}:p))
        selection.undo=undefined
        refresh()
      }):null,
      !trash&&plans.length?h('div',{class:'ws-row'},[
        ...plans.map(m=>h('small',(WS.list().find(p=>p.id===m.id)?.name||'—')+' → '+names.get(m.to))),
        btn(t('Confirm and save changes','Conferma e salva modifiche','确认并保存更改'),async()=>{
          if(WS.hasUnsaved())await WS.saveLocal()
          await r.commitMoves();update()
        },true),btn(t('Undo changes','Annulla modifiche','撤销更改'),()=>{r.undo();update()})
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
  return {toolbar,move,clone,createProject,models,recoveredDiff}
}
