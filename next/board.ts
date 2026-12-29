import {confirmRemoval} from './removal'
import {showDialog,closeDialog} from './dialog-motion'
import {mountPose} from './marker-position'
import {boardDocument} from './board-document'
import {boardLayers} from './board-layers'
import {boardViews} from './board-views'
import {fields} from './field-tree'
import {bindBoardKeys} from './keymap'
import {placementDialog} from './component-placement'
import {diagramTemplates} from './templates'
import {size} from './dimensions'
import type {Isa,Model} from './er-types'
declare const nkModels:{er:(v:unknown,uid:(p:string)=>string)=>Model}
import {moveCursor,forgetCursor,type Timing} from './peer-motion'
import {peerColor} from './room-types'
import {guides as createGuides,type Snap} from './er-guides'
declare const __EXAM__:boolean
import {ViewportIndex} from './viewport-index'
import {createPanelStore,reactElement,nativeRef,placementProps,mount as mountRoot,type UIElement} from './react-ui'
type XY={x:number,y:number}
type Field={id:string,name:string,labelDir?:string,x?:number|null,y?:number|null,ox?:number|null,oy?:number|null,children?:Field[]}
type Item=XY&{id:string,name:string,attributes:Field[],participants?:unknown[]}
type Mark=XY&{id:string,name:string,author:string,owner?:string,fieldId?:string,edited?:number,at:number,parentId?:string,target:string,color:string,region:boolean,resolved:boolean}
type Board={
  focus:(depth:number)=>void,focused:()=>boolean,
  recent:()=>Item[],
  groups:ReturnType<typeof boardLayers>,
  views:ReturnType<typeof boardViews>,
  canvas:HTMLElement,distribute:(ids:string[],fieldId:string|null,mode:string)=>void,
  guides:Snap,geometry:()=>Record<string,XY&{w:number,h:number}>,siblings:(id:string)=>XY[],
  t:(a:string,b:string,c:string)=>string,root:HTMLElement,ids:Set<string>,list:()=>Item[],selected:()=>Item[],locked:(id:string)=>boolean,
  select:(type:string,id:string,attr?:string)=>void,jump:(x:number,y:number)=>void,
  state:{model:{isas?:Isa[],annotations?:Mark[],entities:Item[],relationships:Item[],locked?:{id:string}[]},selectedAttr:string|null},
  config:Record<string,string|boolean>&{color?:string,lines?:string},saveConfig:()=>void,
  findAttr:(id:string)=>Field|undefined,resetCache:()=>void,edges:()=>void,fitView:()=>void,changed:()=>void,paint:()=>void,
  ask:(prompt:string,old?:string)=>Promise<string|null>,members:()=>string[],nickname:()=>string,uid:(kind:string)=>string,center:()=>XY,
  uniqueName:(name:string,others:string[])=>string,point:(e:PointerEvent)=>XY,marks:HTMLElement
}
function dialog(className:string){
  const d=document.createElement('dialog')
  d.className='ws-dialog '+className
  d.dataset.i18nSkip=''
  document.body.append(d)
  d.onclose=()=>{mountRoot(null,d);d.remove()}
  return d
}
function controls(c:Board){
  const {t,root,ids,list,selected,locked,select,jump,state,config,saveConfig,findAttr,resetCache,edges,fitView,changed,paint}=c
  const dialogs=new Set<HTMLDialogElement>()
  const open=(name:string)=>{
    const d=dialog(name)
    dialogs.add(d)
    d.addEventListener('close',()=>dialogs.delete(d),{once:true})
    return d
  }
  let clip:Item[]=[]
  function copy(){clip=structuredClone(selected())}
  function paste(){insert(clip,false)}
  function insert(source:Item[],template:boolean,at?:XY,branches:Isa[]=[]){
    if(!source.length||!root.isConnected||root.closest('[inert]'))return
    const map=new Map<string,string>(),{items,isas}=structuredClone({items:source,isas:branches})
    function walk(value:unknown,assign:boolean){
      if(!value||typeof value!=='object')return
      const record=value as Record<string,unknown>
      if(assign&&typeof record.id==='string'&&record.id){
        const id=c.uid('copy');map.set(record.id,id);record.id=id
      }
      for(const [key,v] of Object.entries(record)){
        if(!assign&&key.endsWith('Id')&&typeof v==='string'&&map.has(v))record[key]=map.get(v)
        else if(!assign&&['childIds','members','sources'].includes(key)&&Array.isArray(v)&&v.every(id=>typeof id==='string'))
          record[key]=v.map(id=>map.get(id)??id)
        else walk(v,assign)
      }
    }
    walk({items,isas},true);walk({items,isas},false)
    const existing=list()
    const names=existing.map(n=>n.name)
    for(const n of items){
      n.name=c.uniqueName(template?n.name:n.name+'_copy',names)
      names.push(n.name)
    }
    let dx=52,dy=52
    if(at){
      const first=items[0],chars=Array.from(first.name)
      const box=size(first.participants?'relationship':'entity',chars.length>14?chars.slice(0,14).join('')+'…':first.name)
      dx=at.x-first.x-box.w/2;dy=at.y-first.y-box.h/2
    }else if(template){
      const center=c.center()
      dx=center.x-Math.min(...items.map(n=>n.x))-80
      dy=center.y-Math.min(...items.map(n=>n.y))-40
      const occupied=new Set(existing.map(n=>Math.round(n.x/220)+':'+Math.round(n.y/150)))
      while(items.some(n=>occupied.has(Math.round((n.x+dx)/220)+':'+Math.round((n.y+dy)/150))))dy+=180
    }
    ids.clear()
    for(const n of items){
      n.x+=dx;n.y+=dy
      for(const field of n.attributes){
        for(const a of fields([field])){
          if(a.x!=null&&a.ox==null)a.x+=dx
          if(a.y!=null&&a.oy==null)a.y+=dy
        }
      }
      ids.add(n.id)
      const target=n.participants?state.model.relationships:state.model.entities
      target.push(n)
    }
    for(const branch of isas){
      branch.x+=dx;branch.y+=dy
      ;(state.model.isas??=[]).push(branch)
    }
    changed()
    if(template&&!at)jump(items[0].x+80,items[0].y+40)
    if(!template)clip=structuredClone(items)
  }
  function lock(){
    const keys=new Set(selected().map(n=>n.id)),locked=state.model.locked||[]
    const next=locked.filter(l=>!keys.has(l.id))
    if(next.length===locked.length)for(const id of keys)next.push({id})
    state.model.locked=next;changed()
  }
  function align(axis:'x'|'y',space=false){
    const nodes=selected().filter(n=>!locked(n.id)).sort((a,b)=>a[axis]-b[axis])
    if(nodes.length<2)return
    const min=nodes[0][axis],d=space?(nodes[nodes.length-1][axis]-min)/(nodes.length-1):0
    nodes.forEach((n,i)=>n[axis]=Math.round(min+i*d))
    changed()
  }
  // Local attribution is not a room permission. Never claim unsigned legacy notes.
  const owner=WS.json('commentIdentity','')||c.uid('author')
  if(!WS.json('commentIdentity',''))WS.set('commentIdentity',owner)
  const seen=WS.json<Record<string,number>>('seenComments',{})||{}
  let notified:Map<string,number>|undefined
  function notify(marks:Mark[]){
    if(!marks.length&&!notified){notified=new Map();return}
    const me=c.nickname().trim(),next=new Map<string,number>()
    const own=new Set(marks.filter(n=>n.owner===owner).map(n=>n.parentId||n.id))
    const threads=new Set<string>()
    for(const n of marks){
      const when=Math.max(n.at||0,n.edited||0),thread=n.parentId||n.id
      next.set(n.id,when)
      if(!notified||n.owner===owner||!n.owner||when<=Math.max(notified.get(n.id)||0,seen[thread]||0))continue
      const mentioned=me&&n.name.split('@'+me).slice(1).some(s=>!s||/^[\s.,;:!?，。！？]/.test(s))
      if(mentioned||(n.parentId&&own.has(thread)))threads.add(thread)
    }
    notified=next
    if(threads.size&&!config.hideComments)DDB.ui.toast(t('New replies or mentions','Nuove risposte o menzioni','新回复或提及')+' · '+threads.size)
  }
  function discussion(id?:string){
    let author='',status=''
    const stamp=(n:Mark)=>Math.max(n.at,n.edited||0)
    const anon=t('Anonymous','Anonimo','匿名')
    const label=(n:Mark)=>n.author||anon
    const d=open('nk-discussion')
    let previousThread:string|undefined
    let previousCount=0
    d.addEventListener('close',()=>{
      window.nkMotion?.cancel(d)
      if(!root.isConnected||document.activeElement!==document.body)return
      const anchor=id?elements.get(id):undefined
      if(anchor?.isConnected)anchor.focus({preventScroll:true})
      else root.querySelector<HTMLElement>('.tool-bar button:enabled')?.focus({preventScroll:true})
    },{once:true})
    const current=()=>state.model.annotations||[]
    const get=()=>current().find(n=>n.id===id)
    const control=(text:string,onClick:()=>void)=>reactElement('button',{type:'button',className:'btn btn--sm',ref:nativeRef({events:{onClick}})},text)
    function draw(){
      if(!d.isConnected)return
      const items=[control(t('Close','Chiudi','关闭'),()=>closeDialog(d))]
      if(!id){
        const filter=(title:string,value:string,values:string[][],update:(value:string)=>void)=>
          reactElement('select',{'aria-label':title,ref:nativeRef({value,events:{onChange:(e:Event)=>{update((e.target as HTMLSelectElement).value);draw()}}})},
            [reactElement('option',{value:''},title),...values.map(([k,v])=>reactElement('option',{value:k},v))])
        const heads=current().filter(n=>!n.parentId)
        const latest=new Map<string,number>()
        for(const row of current()){
          const key=row.parentId||row.id
          latest.set(key,Math.max(latest.get(key)||0,stamp(row)))
        }
        items.push(reactElement('div',{className:'ws-row'},[
          filter(t('All authors','Tutti gli autori','所有作者'),author,[...new Set(heads.map(label))].map(a=>[a,a]),v=>author=v),
          filter(t('All threads','Tutte le discussioni','所有讨论'),status,[
            ['open',t('Open','Aperte','未解决')],['done',t('Resolved','Risolte','已解决')],['new',t('Unread','Non lette','未读')]],v=>status=v)
        ]))
        for(const n of heads){
          const unread=(latest.get(n.id)||0)>(seen[n.id]||0)
          if(author&&author!==label(n)||status==='open'&&n.resolved||status==='done'&&!n.resolved||status==='new'&&!unread)continue
          items.push(reactElement('p',null,[control((unread?'● ':'')+(n.resolved?'✓ ':'')+label(n)+' · '+n.name,()=>{id=n.id;draw()})]))
        }
      }else{
        const head=get()
        if(!head){closeDialog(d);return}
        items.push(control(t('All comments','Tutti i commenti','全部评论'),()=>{id=undefined;draw()}))
        const rows=[head,...current().filter(n=>n.parentId===id).sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id))]
        const field=head.fieldId&&findAttr(head.fieldId)
        const missing=head.target&&!list().some(n=>n.id===head.target)||head.fieldId&&!field
        if(missing)items.push(reactElement('p',{role:'status'},t('Anchor no longer available','Riferimento non più disponibile','原标注对象已不存在')))
        if(field)items.push(reactElement('strong',null,field.name))
        seen[head.id]=rows.reduce((v,n)=>Math.max(v,stamp(n)),0)
        WS.set('seenComments',Object.fromEntries(Object.entries(seen).slice(-500)))
        for(const row of rows){
          items.push(reactElement('small',null,[label(row),row.at?new Date(row.at).toLocaleString():''].filter(Boolean).join(' · ')),reactElement('p',{key:row.id,'data-reply':row.id},row.name))
          if(row.owner!==owner)continue
          const find=()=>current().find(n=>n.id===row.id&&n.owner===owner)
          items.push(control(t('Edit','Modifica','编辑'),()=>{
            const input=document.createElement('textarea')
            input.value=row.name
            input.maxLength=4000
            const before=row.name
            const save=document.createElement('button')
            save.className='btn';save.textContent=t('Save','Salva','保存')
            save.onclick=()=>{
              const target=find()
              if(target&&target.name===before&&input.value.trim()){
                target.name=input.value.trim();target.edited=Date.now();changed()
              }
              closeDialog(edit);draw()
            }
            const edit=open('nk-comment-edit')
            edit.append(input,save);showDialog(edit);input.focus()
          }))
          items.push(control(t('Delete','Elimina','删除'),async()=>{
            const index=current().findIndex(n=>n===find())
            if(index<0||!await confirmRemoval(t,t('Delete comment?','Eliminare il commento?','删除评论？')))return
            if(current()[index]!==row)return
            const target=current()[index]
            if(current().some(n=>n.parentId===row.id)){
              target.name=t('Deleted comment','Commento eliminato','评论已删除')
              target.owner='';target.author='';target.edited=Date.now()
            }else current().splice(index,1)
            changed();draw()
          }))
        }
        for(const name of c.members())if(name)items.push(control('@'+name,()=>{
          const input=d.querySelector('textarea')
          if(input){input.setRangeText('@'+name+' ',input.selectionStart,input.selectionEnd,'end');input.focus()}
        }))
        const placeholder=t('Reply · @name','Rispondi · @nome','回复 · @昵称')
        items.push(reactElement('textarea',{placeholder,maxLength:4000,'aria-label':placeholder}))
        items.push(control(t('Reply','Rispondi','回复'),()=>{
          const parent=get(),input=d.querySelector('textarea')
          if(!parent||!input?.value.trim())return
          parent.resolved=false
          current().push({id:c.uid('reply'),parentId:parent.id,owner,name:input.value.trim(),author:c.nickname(),at:Date.now(),x:0,y:0,target:'',color:'',region:false,resolved:false})
          input.value='';changed();draw()
        }))
        items.push(control(head.resolved?t('Reopen','Riapri','重新打开'):t('Resolve','Risolvi','解决'),()=>{
          const n=get();if(n){n.resolved=!n.resolved;changed();draw()}
        }))
        items.push(control(t('Locate','Localizza','定位'),()=>{
          const n=get();if(!n)return
          const target=list().find(x=>x.id===n.target)
          if(n.target&&!target)return
          if(target)select(target.participants?'relationship':'entity',target.id,field?field.id:undefined)
          jump((target?.x||0)+n.x,(target?.y||0)+n.y);closeDialog(d)
        }))
      }
      mountRoot(reactElement('div',{ref:nativeRef({cssText:'display:contents'})},items),d)
      const replies=d.querySelectorAll<HTMLElement>('[data-reply]')
      if(d.open&&window.nkMotion?.enabled('collaboration')){
        if(id!==previousThread)window.nkMotion.enter(d,'member')
        else if(replies.length>previousCount)window.nkMotion.enter(replies[replies.length-1],'member')
      }
      previousThread=id
      previousCount=replies.length
    }
    draw()
    if(d.isConnected){
      showDialog(d)

    }
  }
  async function note(region=false,suggestion=false){
    const model=state.model,n=selected()[0],fieldId=state.selectedAttr
    const title=t('Design suggestion','Proposta di modifica','设计建议')
    const text=await c.ask(suggestion?title:t('Note / comment','Nota / commento','便签 / 评论'))
    if(!text?.trim()||!root.isConnected)return
    if(model!==state.model||n&&!list().includes(n))return
    const p=c.center()
    const marks=state.model.annotations||=[]
    marks.push({id:c.uid('note'),owner,...(n&&fieldId?{fieldId}:{}),name:suggestion?'['+title+'] '+text:text,author:c.nickname(),at:Date.now(),target:n?.id||'',x:n?185:p.x,y:n?-44:p.y,
      region,color:config.color||'#fff0ae',resolved:false})
    changed()
  }
  const elements=new Map<string,HTMLButtonElement>()
  let moving=false
  function annotations(nodes:Item[]){
    const visible=new Set<string>()
    const marks=state.model.annotations||[]
    if(marks.length||notified?.size||!notified)notify(marks)
    const byId=marks.length?new Map(nodes.map(n=>[n.id,n])):null
    for(const item of marks){
      if(config.hideComments||item.resolved||item.parentId)continue
      visible.add(item.id)
      let el=elements.get(item.id)
      if(!el){
        el=document.createElement('button');el.type='button'
        elements.set(item.id,el);c.marks.append(el)
      }
      const target=byId?.get(item.target)
      const button=el
      function position(x:number,y:number){
        button.style.left=(target?.x||0)+x+'px'
        button.style.top=(target?.y||0)+y+'px'
      }
      if(button.textContent!==item.name)button.textContent=item.name
      button.className='ws-note'+(item.region?' region':'')
      button.style.background=/^#[a-f0-9]{6}$/i.test(item.color)?item.color:''
      position(item.x,item.y)
      button.onclick=e=>{if(e.detail===0)discussion(item.id)}
      button.onpointerdown=e=>{
        e.stopPropagation()
        if(moving||e.button!==0)return
        const start=c.point(e),ox=item.x,oy=item.y
        button.setPointerCapture(e.pointerId)
        moving=true
        let dx=0,dy=0,moved=false
        button.onpointermove=ev=>{
          if(ev.pointerId!==e.pointerId)return
          const p=c.point(ev)
          dx=p.x-start.x;dy=p.y-start.y
          if(!moved&&Math.hypot(dx,dy)<3)return
          moved=true
          const px=target?.x||0,py=target?.y||0
          const q=c.guides.project(ev,e,{x:px+ox+dx,y:py+oy+dy},{})
          dx=q.x-px-ox;dy=q.y-py-oy
          position(ox+dx,oy+dy)
        }
        const finish=(ev:PointerEvent)=>{
          if(ev.pointerId!==e.pointerId)return
          button.onpointerup=button.onpointercancel=button.onlostpointercapture=button.onpointermove=null
          moving=false;c.guides.clear()
          if(ev.type!=='pointerup'){position(ox,oy);return}
          if(!moved)return discussion(item.id)
          item.x=ox+dx;item.y=oy+dy;changed()
        }
        button.onpointerup=button.onpointercancel=button.onlostpointercapture=finish
      }
    }
    for(const [key,el] of elements)if(!visible.has(key)){el.remove();elements.delete(key)}
  }
  function panel(search=false){
    const d=open('board-toolbox')
    d.setAttribute('aria-labelledby','board-toolbox-title')
    const panelStore=createPanelStore()
    const needle=panelStore.field(''),tab=panelStore.field(0)
    const close=()=>closeDialog(d)
    const sections:{title:string,items:UIElement[]}[]=[]
    let actions:UIElement[]=[]
    function group(title:string){actions=[];sections.push({title,items:actions})}
    function row(){
      const items:UIElement[]=[]
      actions.push(reactElement('div',{className:'ct-grid'},items))
      return items
    }
    function btn(label:string,fn:()=>void,where:UIElement[],enabled=true,cls=''){
      where.push(reactElement('button',{type:'button',className:cls,disabled:!enabled,onClick:()=>{close();fn()}},label))
    }
    const heading=(name:string)=>actions.push(reactElement('h3',null,name))
    const hint=(text:string)=>actions.push(reactElement('p',{className:'ct-hint'},text))
    function field(name:string,control:UIElement){
      actions.push(reactElement('label',{className:'ct-field'},[reactElement('span',null,name),control]))
    }
    function toggle(key:string,label:string,refresh?:()=>void){
      field(label,reactElement('input',{type:'checkbox',ref:nativeRef({checked:!!config[key],events:{onChange:(e:Event)=>{
        config[key]=(e.target as HTMLInputElement).checked;saveConfig();refresh?.()
      }}})}))
    }
    const nodes = selected(),
      count = nodes.length,
      movable = nodes.filter((n) => !locked(n.id)).length;
    group(t('Edit', 'Modifica', '编辑'));
    hint(
      count
        ? t('Selected objects', 'Oggetti selezionati', '已选对象') + ' · ' + count
        : t(
            'Select an object on the canvas to copy or lock it.',
            'Seleziona un oggetto sulla tela per copiarlo o bloccarlo.',
            '先在画布上选择对象，再复制或锁定。',
          ),
    );
    const edit = row();
    if(!__EXAM__&&DDB.room.active&&nodes.length){
      const statuses=nodes.map(n=>DDB.room.regionStatus('er',n.id))
      const names=[...new Set(statuses.flatMap(v=>v?[v.name]:[]))]
      if(names.length)hint(t('Reserved by','Riservato da','已预留')+' · '+names.join(', '))
      const reserved=row()
      btn(t('Reserve positions · 30 s','Riserva posizioni · 30 s','预留位置 · 30 秒'),()=>{
        if(!DDB.room.active)return
        const acquired:string[]=[]
        for(const node of nodes){
          const mine=DDB.room.regionStatus('er',node.id)?.mine
          const res=DDB.room.claimRegion('er',node.id,30000)
          if(!res.ok||!res.owner){
            for(const id of acquired)if(DDB.room.regionStatus('er',id)?.mine)DDB.room.releaseRegion('er',id)
            DDB.ui.toast(t('Unavailable','Non disponibile','无法预留')+' · '+(res.owner?.ownerName||node.name))
            return
          }
          if(!mine)acquired.push(node.id)
        }
        DDB.ui.toast(t('Reserved for 30 s','Riservato per 30 s','已预留 30 秒'))
      },reserved,!statuses.some(s=>s&&!s.mine))
      btn(t('Release positions','Libera posizioni','释放位置'),()=>{
        for(const node of nodes)if(DDB.room.regionStatus('er',node.id)?.mine)DDB.room.releaseRegion('er',node.id)
      },reserved,statuses.some(s=>s?.mine))
    }
    btn(t('Copy', 'Copia', '复制'), copy, edit, count > 0);
    btn(t('Paste', 'Incolla', '粘贴'), paste, edit, clip.length > 0);
    btn(
      nodes.some((n) => locked(n.id))
        ? t('Unlock', 'Sblocca', '解锁')
        : t('Lock position', 'Blocca posizione', '锁定位置'),
      lock,
      edit,
      count > 0,
    );
    if(!__EXAM__){
      type Component={id:string,name:string,items:Item[],isas?:Isa[],favorite?:boolean,category?:string}
      function library(){
        const saved=WS.json<Component[]>('erComponents',[])
        return Array.isArray(saved)?saved.filter(v=>v&&typeof v.name==='string'&&Array.isArray(v.items)&&v.items.length&&
          v.items.every(n=>n&&typeof n.id==='string'&&typeof n.name==='string'&&Number.isFinite(n.x)&&Number.isFinite(n.y)&&Array.isArray(n.attributes))):[]
      }
      const showLibrary=()=>{
        const box=open('nk-components')
        const {hint,gesture}=placementDialog(box,c.canvas,t)
        const model=state.model
        let examples:Component[]=[]
        const place=(v:Component)=>reactElement('button',{className:'btn',type:'button',...placementProps(gesture(v.name,e=>{
          if(!box.open||model!==state.model||root.closest('[inert]'))return
          closeDialog(box);insert(v.items,true,e&&c.point(e),v.isas)
        }))},v.name+' · '+v.items.length)
        let query=''
        function update(id:string,patch:Partial<Component>){
          try{
            WS.set('erComponents',library().map(x=>x.id===id?{...x,...patch}:x))
            draw()
          }catch{DDB.ui.toast(t('Component not saved','Componente non salvato','组件保存失败'))}
        }
        function draw(){
          const rows=library().filter(v=>[v.name,v.category||'',...v.items.flatMap(item=>[item.name,...item.attributes.map(a=>a.name)])]
            .some(s=>String(s).toLowerCase().includes(query))).sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite))
          const button=(label:string,onClick:()=>void)=>reactElement('button',{className:'btn',type:'button',ref:nativeRef({events:{onClick}})},label)
          mountRoot(reactElement('section',null,[
            reactElement('h2',null,t('Reusable components','Componenti riutilizzabili','可复用组件')),
            reactElement('p',null,t('Stored on this device. Include both ends of each relationship and all referenced entities.',
              'Salvati su questo dispositivo. Includi gli estremi delle relazioni e le entità referenziate.',
              '仅保存在本机。请选择关系两端及所有引用的实体。')),
            reactElement('input',{type:'search',placeholder:t('Search components','Cerca componenti','搜索组件'),
              'aria-label':t('Search components','Cerca componenti','搜索组件'),ref:nativeRef({events:{onInput:(e:Event)=>{
                query=(e.target as HTMLInputElement).value.toLowerCase().trim();draw()
              }}})}),
            reactElement('p',null,hint),
            ...rows.map(v=>reactElement('div',{className:'ws-row',key:v.id},[
              place(v),
              reactElement('button',{className:'btn',type:'button','aria-pressed':!!v.favorite,
                onClick:()=>update(v.id,{favorite:!v.favorite})},
                v.favorite?t('Unfavorite','Rimuovi dai preferiti','取消收藏'):t('Favorite','Preferito','收藏')),
              button(v.category||t('Category','Categoria','分类'),async()=>{
                const category=await c.ask(t('Category','Categoria','分类'),v.category||'')
                if(box.open&&category!==null)update(v.id,{category:category.trim().slice(0,64)})
              }),
              reactElement('details',{className:'ws-fold'},[
                reactElement('summary',null,t('Preview','Anteprima','预览')),
                ...v.items.map(n=>reactElement('p',{key:n.id},[reactElement('strong',null,n.name),' · '+n.attributes.map(a=>a.name).join(', ')]))
              ]),
              button(t('Rename','Rinomina','重命名'),async()=>{
                const name=(await c.ask(t('Component name','Nome componente','组件名称'),v.name))?.trim()
                if(!box.isConnected||!name)return
                update(v.id,{name})
              }),
              button(t('Duplicate','Duplica','复制副本'),()=>{
                const entries=library()
                const name=c.uniqueName(v.name,entries.map(entry=>entry.name))
                WS.set('erComponents',[...entries,{...v,id:c.uid('component'),name}]);draw()
              }),
              button(t('Remove','Rimuovi','移除'),async()=>{
                if(await confirmRemoval(t,t('Remove component?','Rimuovere il componente?','移除此组件？'))){
                  WS.set('erComponents',library().filter(x=>x.id!==v.id));draw()
                }
              })
            ])),
            reactElement('details',null,[reactElement('summary',null,t('Insert an ER template','Inserisci un modello ER','插入 ER 模板')),
              reactElement('div',{className:'ws-row'},examples.filter(v=>v.name.toLowerCase().includes(query)).map(place))]),
            button(t('Close','Chiudi','关闭'),()=>closeDialog(box))
          ]),box)
        }
        draw();showDialog(box)
        void diagramTemplates(t).then(entries=>{
          if(!box.open)return
          examples=entries.flatMap(({id,name,model})=>{
            try{
              const {entities,relationships,isas}=nkModels.er(model,c.uid)
              return [{id,name,items:[...entities,...relationships],isas}]
            }catch{return []}
          })
          draw()
        })
      }
      const saveComponent=async()=>{
        const items=structuredClone(nodes)
        const included=new Set(items.map(n=>n.id))
        const external=items.some(n=>{
          const row=n as Item&{fks?:{refEntityId:string,relId:string}[]}
          return row.participants?.some(p=>!included.has((p as {entityId:string}).entityId))||
            row.fks?.some(f=>!included.has(f.refEntityId)||f.relId&&!included.has(f.relId))
        })
        if(external){DDB.ui.toast(t('Select the referenced entities and relationships too.','Seleziona anche le entità e relazioni referenziate.','请同时选中引用的实体及关系。'));return}
        const name=(await c.ask(t('Component name','Nome componente','组件名称'),items[0].name))?.trim()
        if(!name||!root.isConnected)return
        const id=c.uid('component')
        try{
          const isas=(state.model.isas||[]).filter(i=>i.parentId&&included.has(i.parentId)&&i.childIds.every(x=>included.has(x)))
          WS.set('erComponents',[...library(),{id,name,items,isas}])
          if(!library().some(v=>v.id===id))throw Error('storage')
          showLibrary()
        }catch{DDB.ui.toast(t('Component not saved','Componente non salvato','组件保存失败'))}
      }
      const libraryRow=row()
      btn(t('Save selection','Salva selezione','保存选中组件'),saveComponent,libraryRow,count>0)
      btn(t('Components','Componenti','组件库'),showLibrary,libraryRow)
    }
    heading(t('Annotations', 'Annotazioni', '标注'));
    const notes = row();
    if(state.model.annotations?.length)btn(t('Comments','Commenti','评论列表'),()=>discussion(),notes);
    btn(t('Add note', 'Aggiungi nota', '添加便签'), () => note(), notes);
    btn(t('Mark an area', 'Delimita area', '标记区域'), () => note(true), notes);
    if(!__EXAM__)btn(t('Suggest change','Proponi modifica','提出修改建议'),()=>note(false,true),notes,count===1)
    toggle('hideComments',t('Hide annotations','Nascondi annotazioni','隐藏标注'),paint)
    field(t('New annotation color','Colore delle nuove annotazioni','新标注颜色'),
      reactElement('input',{type:'color',ref:nativeRef({value:config.color||'#fff0ae',events:{onInput:(e:Event)=>{
        config.color=(e.target as HTMLInputElement).value;saveConfig()
      }}})}))
    group(t('Layout', 'Disposizione', '布局'));
    hint(
      t(
        'Shift-drag to select. Align 2 or more unlocked objects, or distribute 3 or more.',
        'Trascina con Maiusc per selezionare. Servono 2 oggetti non bloccati per allineare, 3 per distribuire.',
        '按住 Shift 拖动框选。对齐需至少 2 个未锁定对象，等距分布需 3 个。',
      ),
    );
    const layout = row();
    btn(t('Align tops', 'Allinea in alto', '顶端对齐'), () => align('y'), layout, movable >= 2);
    btn(t('Align left', 'Allinea a sinistra', '左侧对齐'), () => align('x'), layout, movable >= 2);
    btn(
      t('Space horizontally', 'Distribuisci in orizzontale', '水平等距分布'),
      () => align('x', true),
      layout,
      movable >= 3,
    );
    btn(
      t('Space vertically', 'Distribuisci in verticale', '垂直等距分布'),
      () => align('y', true),
      layout,
      movable >= 3,
    );
    field(t('Snap distance','Distanza magnetica','吸附距离'),reactElement('select',{
      'data-snap':'',ref:nativeRef({value:String(config.snap??6),events:{onChange:(e:Event)=>{
        config.snap=(e.target as HTMLSelectElement).value;saveConfig()
      }}})
    },[0,3,6,10].map(v=>reactElement('option',{value:String(v)},v?v+' px':t('Off','Disattivato','关闭')))))
    hint(t('Hold Ctrl or ⌘ to bypass snapping. Dashed guides show equal spacing or 15° steps.',
      'Tieni Ctrl o ⌘ per spostare liberamente. Le guide tratteggiate mostrano spazi uguali o angoli di 15°.',
      '按住 Ctrl 或 ⌘ 暂停吸附。虚线表示等距或 15° 角度。'))
    heading(t('Attributes', 'Attributi', '属性'));
    const spread=row()
    const targets=nodes.filter(n=>!locked(n.id)&&n.attributes.length).map(n=>n.id)
    const layouts=[
      ['circle',t('Circle','Cerchio','环形')],['fan',t('Fan','Ventaglio','扇形')],
      ['row',t('Row','Riga','水平排列')],['column',t('Column','Colonna','垂直排列')]]
    for(const [mode,label] of layouts)btn(label,()=>{
      c.distribute(targets,state.selectedAttr,mode);changed()
    },spread,targets.length>0)
    hint(t('Rearrange fields on selected nodes. Select a child to arrange its siblings only.',
      'Riordina gli attributi dei nodi selezionati. Seleziona un sottoattributo per disporre solo il suo gruppo.',
      '整理所选节点的属性。选中子属性后仅排列同组子属性。'))
    const attrs = row();
    btn(
      t('Reset positions', 'Ripristina posizioni', '重置属性位置'),
      () => {
        resetCache();
        for (const n of selected().filter(n=>!locked(n.id)))
          for (const attr of fields(n.attributes))
            attr.x = attr.y = attr.ox = attr.oy = null;
        changed();
      },
      attrs,
      targets.length>0,
    );
    btn(
      t('Rotate label', 'Ruota etichetta', '切换名称方向'),
      () => {
        const a = state.selectedAttr && findAttr(state.selectedAttr);
        if (a) {
          const dirs = ['up', 'right', 'down', 'left', ''];
          a.labelDir = dirs[(dirs.indexOf(a.labelDir??"") + 1) % 5];
          changed();
        }
      },
      attrs,
      !!state.selectedAttr,
    );
    toggle(
      'fan',
      t('Spread attributes in a fan', 'Disponi gli attributi a ventaglio', '扇形排列属性'),
      () => {
        resetCache();
        edges();
      },
    );
    group(t('View', 'Vista', '显示'));
    const view = row();
    btn(t('Fit diagram', 'Mostra tutto', '适应整张图'), () => fitView(), view);
    btn(
      t('Present', 'Presentazione', '演示模式'),
      () => c.views.present(nodes.map(n=>n.id)),
      view,
    );
    btn(t('Previous view','Vista precedente','上个视角'),c.views.back,view,c.views.available())
    heading(t('Focus connections','Isola collegamenti','专注关联'))
    const depth=row()
    for(const [i,label] of [t('1 hop','1 livello','一层'),t('2 hops','2 livelli','两层'),t('All','Tutti','全部')].entries())
      btn(label,()=>c.focus(i===2?Infinity:i+1),depth,nodes.length===1)
    btn(t('Restore view','Ripristina vista','恢复视角'),()=>c.focus(0),depth,c.focused())
    const recent:UIElement[]=[]
    for(const n of c.recent())btn(n.name,()=>{
      ids.clear();select(n.participants?'relationship':'entity',n.id);jump(n.x+80,n.y+40)
    },recent)
    if(recent.length)actions.push(reactElement('details',null,[reactElement('summary',null,t('Recently selected','Selezionati di recente','最近选中')),reactElement('div',{className:'ct-grid'},recent)]))
    actions.push(c.groups.menu(nodes.map(n=>n.id),close))
    actions.push(c.views.menu(nodes.map(n=>n.id),close))
    toggle('density',t('Semantic zoom','Zoom semantico','语义缩放'),paint)
    toggle('hideFields',t('Hide attributes','Nascondi attributi','隐藏属性层'),paint)
    if(!__EXAM__&&list().length){
      heading(count?t('Export selection','Esporta selezione','导出选区'):t('Export diagram','Esporta diagramma','导出整图'))
      const formats=row()
      for(const html of [true,false])btn(html?'HTML · '+t('Offline','Offline','离线'):'SVG · '+t('Transparent','Trasparente','透明'),()=>{
        const value=boardDocument(state.model as Model,nodes.map(n=>n.id),t,html)
        if(value)void DDB.io.download('designER.'+(html?'html':'svg'),value,html?'text/html':'image/svg+xml',true)
      },formats)
    }
    toggle('map', t('Show minimap', 'Mostra minimappa', '显示小地图'), paint);
    heading(t('Connections', 'Collegamenti', '连线'));
    toggle('crowFoot',t("Crow’s Foot · straight binary links","Crow’s Foot · linee binarie rette","乌鸦脚 · 二元直线关系"),edges)
    toggle('bridges', t('Draw bridges at crossings', 'Mostra ponti agli incroci', '交叉处显示跨线桥'), edges);
    const choices=[t('Straight','Retta','直线'),t('Curve','Curva','曲线'),t('Elbow','Angolo','折线'),t('Avoid nodes','Evita nodi','避让节点')]
    field(t('Line style','Stile delle linee','线条样式'),
      reactElement('select',{ref:nativeRef({value:config.lines||'straight',events:{onChange:(e:Event)=>{
        config.lines=(e.target as HTMLSelectElement).value;saveConfig();edges()
      }}})},['straight','curve','elbow','avoid'].map((value,i)=>reactElement('option',{value},choices[i]))))
    group(t('Export', 'Esporta', '导出'));
    heading(t('PNG image', 'Immagine PNG', 'PNG 图片'));
    toggle('transparent', t('Transparent background', 'Sfondo trasparente', '透明背景'));
    toggle('hd', t('High resolution (4×)', 'Alta risoluzione (4×)', '高清分辨率（4 倍）'));
    const output = row();
    btn(
      t('Export PNG', 'Esporta PNG', '导出 PNG'),
      () => root.querySelector<HTMLElement>('[data-act="export-png"]')?.click(),
      output,true,'ct-primary'
    );
    btn(t('Open report', 'Apri relazione', '打开报告'), () => (location.hash = '#/tools/report'), output);
    const shortcuts=[
      ['Shift + V',t('Previous view','Vista precedente','上个视角')],
      ['Shift', t('Drag to select', 'Trascina per selezionare', '拖动框选')],
      ['Alt', t('Drag labels or cardinalities', 'Trascina etichette o cardinalità', '拖动名称或基数')],
      [
        'Shift + Alt',
        t(
          'Drag a cardinality to bend the line',
          'Trascina la cardinalità per piegare la linea',
          '拖动基数设置连线转折点',
        ),
      ],
      ['Space', t('Drag to pan', 'Trascina per spostare la vista', '拖动画布')],
    ]
    const placeholder=t('Find an entity, relationship or attribute','Cerca entità, associazione o attributo','查找实体、联系或属性')
    const results=()=>{
      const matches:UIElement[]=[],q=needle.value.toLowerCase()
      if(q)for(const n of list()){
        const attr=fields(n.attributes).find(a=>a.name.toLowerCase().includes(q))
        if(attr||n.name.toLowerCase().includes(q))btn(n.name+(attr?' / '+attr.name:''),()=>{
          ids.clear();select(n.participants?'relationship':'entity',n.id,attr?.id);jump(n.x+80,n.y+40)
        },matches)
      }
      if(q&&!matches.length)matches.push(reactElement('p',null,t('No matches','Nessun risultato','没有找到匹配项')))
      return matches
    }
    const Panel=panelStore.view(()=>[
      reactElement('div',{className:'ct-top'},[reactElement('h2',{id:'board-toolbox-title'},t('Canvas tools','Strumenti della tela','画布工具')),
        reactElement('button',{ref:nativeRef({events:{onClick:close}})},t('Close','Chiudi','关闭'))]),
      reactElement('input',{type:'search',placeholder,'aria-label':placeholder,ref:nativeRef({events:{onInput:(e:Event)=>needle.value=(e.target as HTMLInputElement).value,
        onKeydown:(e:KeyboardEvent)=>{if(e.key==='Enter'&&!e.isComposing)d.querySelector<HTMLButtonElement>('.ct-results button')?.click()}}})}),
      reactElement('div',{className:'ct-results',hidden:!needle.value},results()),
      reactElement('div',{className:'ct-tabs'},sections.map(({title},i)=>reactElement('button',{'aria-pressed':String(i===tab.value),onClick:()=>tab.value=i},title))),
      ...sections.map(({items},i)=>reactElement('div',{className:'ct-section',hidden:i!==tab.value},items)),
      reactElement('details',null,[reactElement('summary',null,t('Keyboard and mouse','Tastiera e mouse','键盘与鼠标操作')),
        ...shortcuts.map(([key,text])=>reactElement('div',{className:'ct-key'},[reactElement('kbd',null,key),reactElement('span',null,text)]))])
    ])
    mountRoot(reactElement(Panel,null),d)
    showDialog(d)
    d.querySelector<HTMLElement>(search?'input[type=search]':'.ct-tabs button')?.focus()
  }
  const bookmarks=Object.fromEntries(Array.from({length:9},(_,i)=>['bookmark-'+(i+1),()=>c.views.open(i)]))
  bindBoardKeys(root,{...bookmarks,copy,paste,lock,'previous-view':c.views.back,comments:()=>discussion(),search:()=>panel(true),'select-all':()=>{ids.clear();for(const n of list())ids.add(n.id);paint()},'zoom-selection':()=>{const n=selected()[0];if(n)jump(n.x+85,n.y+40)}})
  return {copy,paste,lock,panel,annotations,busy:()=>moving,
    destroy:()=>{for(const d of dialogs)closeDialog(d);elements.clear()}}
}

import {bind,point as worldPoint,type Context} from './board-pointer'
type Peer=XY&Timing&{name:string,editing?:boolean,selected?:string,view?:XY&{s:number}}
type Options=Pick<Board,'distribute'|'geometry'|'siblings'|'root'|'resetCache'|'select'|'edges'|'center'> & Pick<Context,'nodeById'|'occupied'|'canvas'|'world'|'refresh'|'applyView'|'fitView'|'live'> & {
  state:Board['state']&Context['state'],all:()=>{ntype:string,node:Item}[],commit:()=>void,
  findAttr:(id:string)=>Field|undefined
  moveView?:(v:XY&{s:number})=>void
  resizeView:()=>void
  guest:()=>boolean
  layers:{erNodes:HTMLElement,erAttrNodes:HTMLElement,erOverlay:HTMLElement,live:HTMLButtonElement}
  hasCanvas:()=>boolean
}
declare const WS:{id:string,t:Board['t'],ask:Board['ask'],json:<T>(key:string,fallback:T)=>T,set:(key:string,v:unknown)=>void}
declare const DDB:{room:ReturnType<typeof import('./room-controller').createRoom>,io:{download:(name:string,value:string,mime:string,feedback:boolean)=>Promise<unknown>},util:{uid:Board['uid'],uniqueName:Board['uniqueName'],inField:Context['inField']},ui:{toast:(s:string)=>void}}
declare const nkMap:(canvas:HTMLElement,world:HTMLElement,state:Options['state'],apply:()=>void,fit:()=>void,kind:string,visible:()=>boolean,moving:()=>boolean,fly?:Options['moveView'],resizeView?:()=>void)=>(()=>void)&{setStems:(rows:Record<string,{p1:XY,p2:XY}>|null,routes?:{p1:XY,p2:XY}[])=>void,destroy:()=>void}
function boardTools({layers,hasCanvas,guest,nodeById,moveView,resizeView,distribute,geometry,siblings,occupied,resetCache,root,canvas,world,state,all,select,refresh,applyView,fitView,center,findAttr,commit,edges,live}:Options){
  const {t}=WS, ids=new Set<string>(), remote=new Map<string,Peer>(), uid=DDB.util.uid
  let space=false,follow:string|null=null
  const config=WS.json<Board['config']>('canvas',{}),
    saveConfig = () => WS.set('canvas', config);
  const guides=createGuides(world,()=>state.view,config,geometry,siblings)
  const tool = document.createElement('button');
  tool.className = 'btn btn--sm';
  tool.type = 'button';
  tool.dataset.board = 'tools';
  tool.textContent = t('Canvas', 'Tela', '画布');
  const glyph=document.createElement('span')
  glyph.className='nk-glyph nk-board'
  glyph.setAttribute('aria-hidden','true')
  tool.prepend(glyph)
  layers.live.after(tool);
  const status = document.createElement('div');
  status.className = 'board-status';
  status.dataset.i18nSkip = '';
  canvas.append(status);
  config.map ??= true;
  const updateMap = nkMap(canvas,world,state,applyView,fitView,'er',()=>!!config.map,occupied,moveView,resizeView);
  const marks = document.createElement('div');
  marks.className = 'board-marks';
  marks.dataset.i18nSkip = '';
  world.append(marks);
  const cursors = document.createElement('div');
  cursors.className = 'board-cursors';
  cursors.dataset.i18nSkip = '';
  world.append(cursors);
  const rect = () => canvas.getBoundingClientRect();
  // Culling only uses the viewport size. Reading layout after changing
  // transforms forces a style pass over every retained marker on each drag.
  let viewportSize:Pick<DOMRect,'width'|'height'>|undefined
  // A guest starts on an empty board. Reuse its viewport for the first large
  // model so culling never asks layout to measure uncropped edit targets.
  function viewport(){return viewportSize=rect()}
  const viewportObserver=new ResizeObserver(([entry])=>{
    const box=entry.contentRect
    if(viewportSize?.width===box.width&&viewportSize.height===box.height)return
    viewportSize=box
    // The minimap's observer has already retained the camera. Only refresh
    // visibility here. Selection, comments and remote cursors did not change.
    if(canvas.isConnected&&(canvas.dataset.culling||state.model.entities.length+state.model.relationships.length>90))paint(true)
  })
  viewportObserver.observe(canvas)
  const point=(e:PointerEvent)=>worldPoint(canvas,state.view,e);
  const list = () =>
    all()
      .filter((x) => x.ntype !== 'isa')
      .map((x) => x.node);
  const selected = () => list().filter((n) => (ids.size ? ids.has(n.id) : n.id === state.selected?.id));
  const locked = (id:string) => !!(state.model.locked || []).find((x) => x.id === id)||
    (DDB.room.active&&DDB.room.regionStatus('er',id)?.mine===false);
  const labels = new Map<string,HTMLElement>(), highlights = new Map<string,HTMLElement>();
  function highlight() {
    const selected = new Map<string,string>();
    for (const [key, peer] of remote) {
      if (peer.selected) selected.set(peer.selected, peerColor(key));
    }
    for (const [id, el] of highlights) {
      if (!selected.has(id) || nodeById.get(id)!==el) {
        el.classList.remove('peer-selected');
        el.style.removeProperty('--peer-color');
        highlights.delete(id);
      }
    }
    for (const [id, color] of selected) {
      const el=nodeById.get(id)
      if(!el)continue
      highlights.set(id,el)
      if(el.style.getPropertyValue('--peer-color')!==color)el.style.setProperty('--peer-color',color)
      if(!el.classList.contains('peer-selected'))el.classList.add('peer-selected')
    }
  }
  // Positions change on drag or model replacement. Camera motion changes
  // only the viewport, so it must not parse every DOM transform again.
  const markers=new ViewportIndex<HTMLElement,XY&{el:HTMLElement}>()
  const onScreen=new Set<HTMLElement>()
  const pendingMarkers=new Set<HTMLElement>()
  type Region={left:number,top:number,right:number,bottom:number}
  let region:Region|undefined
  // The selected and locked sets are generally tiny compared with the board.
  // Refresh only those targets, including keyed replacements after undo.
  const marked=new Map<string,HTMLElement>()
  function markSelection(){
    const locked=new Set((state.model.locked||[]).map(n=>n.id))
    for(const [id,el] of marked){
      if((!ids.has(id)&&!locked.has(id))||nodeById.get(id)!==el){
        el.classList.remove('ws-selected','ws-locked')
        marked.delete(id)
      }
    }
    function sync(id:string){
      const el=nodeById.get(id)
      if(!el)return
      marked.set(id,el)
      el.classList.toggle('ws-selected',ids.has(id))
      el.classList.toggle('ws-locked',locked.has(id))
    }
    for(const id of ids)sync(id)
    for(const id of locked)if(!ids.has(id))sync(id)
  }
  // The renderer and drag paths supply the same anchors used for drawing.
  // Never query the full document or parse transforms to reconstruct positions.
  function track(el:HTMLElement,x:number,y:number){
    const old=markers.get(el)
    if(old&&old.x===x&&old.y===y)return
    markers.set(el,{el,x,y})
    pendingMarkers.add(el)
  }
  // A :has() dependency on each marker's visibility invalidated ancestor
  // selectors across the editor. Reconcile only the affected 96-item pages.
  const pages=new Set<Element>()
  function reconcilePages(){
    for(const page of pages){
      const empty=!page.querySelector(':scope > :is([data-node],[data-attr-node]):not([data-er-culled])')
      if(page.hasAttribute('hidden')!==empty)page.toggleAttribute('hidden',empty)
    }
    pages.clear()
  }
  // React can move a keyed child between siblings. Retire only detached targets.
  const observer=new MutationObserver(records=>{
    for(const {target} of records)if(target instanceof Element&&target.classList.contains('nk-field-page'))pages.add(target)
    reconcilePages()
    for(const r of records)for(const el of r.removedNodes){
      if(!(el instanceof HTMLElement)||el.parentNode===r.target)continue
      if(el.classList.contains('nk-field-page')){
        for(const child of el.children)if(child instanceof HTMLElement){
          markers.delete(child);pendingMarkers.delete(child);onScreen.delete(child)
        }
      }
      markers.delete(el);pendingMarkers.delete(el);onScreen.delete(el)
    }
  })
  for(const layer of [layers.erNodes,layers.erAttrNodes,layers.erOverlay])observer.observe(layer,{childList:true,subtree:layer!==layers.erOverlay})
  let renderCards:((bounds?:{left:number,top:number,right:number,bottom:number})=>void)|undefined
  // Keep the native interaction tile stable while the camera is zooming.
  // Canvas uses the live world viewport independently. Reconcile native
  // targets as soon as the gesture settles or the next interaction starts.
  let previousScale=state.view.s,zoomTimer=0,zoomFrame=0
  function settleZoom(){
    if(!zoomTimer)return
    clearTimeout(zoomTimer)
    cancelAnimationFrame(zoomFrame)
    zoomFrame=0
    zoomTimer=0
    canvas.removeAttribute('data-zooming')
    paint()
    canvas.dispatchEvent(new Event('nk:zoom-settled'))
  }
  function settleWhenIdle(){
    // Never unhide the entire interaction tree midway through a long drag.
    // The global up/cancel/blur handlers release occupied() outside the board.
    // A cold GPU or an occluded window can delay the first paint past
    // the idle timeout. Don't remount the native tree over a stale frame.
    if(zoomFrame&&!document.hidden){
      zoomTimer=window.setTimeout(settleWhenIdle,16)
      return
    }
    if(occupied()){
      zoomTimer=window.setTimeout(settleWhenIdle,80)
      return
    }
    settleZoom()
  }
  function settleBeforePress(event:PointerEvent){
    // A node body remains a live hit target during a zoom. Avoid forcing
    // thousands of hidden labels into layout before its first drag frame.
    // The idle check also restores controls after leaving the canvas.
    if(zoomTimer&&event.button===0&&event.target instanceof Element&&
      event.target.closest('#erNodes [data-node]')&&!event.target.closest('button,input,[contenteditable]'))return
    settleZoom()
  }
  canvas.addEventListener('pointerdown',settleBeforePress,true)
  canvas.addEventListener('pointerup',settleZoom,true)
  canvas.addEventListener('pointercancel',settleZoom,true)
  canvas.addEventListener('keydown',settleZoom,true)
  const groups=boardLayers({world,t,project:()=>guest()?null:WS.id,
    load:key=>WS.json(key,[]),save:(key,value)=>WS.set(key,value),select:restore,locked,
    valid:id=>nodeById.has(id),lock:(keys,value)=>{
      const next=new Set((state.model.locked??[]).map(l=>l.id))
      for(const id of keys)if(nodeById.has(id)){if(value)next.add(id);else next.delete(id)}
      state.model.locked=Array.from(next,id=>({id}))
      changed()
    }})
  let recentIds:string[]=[],recentProject:string|null=null
  function recent(){
    const items=new Map(list().map(n=>[n.id,n]))
    return recentIds.flatMap(id=>items.get(id)??[])
  }
  let density=''
  function paint(viewportOnly=false) {
    const v=state.view
    if(!viewportOnly){
      groups.sync()
      const scope=guest()?null:WS.id
      if(recentProject!==scope){recentIds=[];recentProject=scope}
      const current=state.selected?.id
      if(current&&current!==recentIds[0])recentIds=[current,...recentIds.filter(id=>id!==current)].slice(0,8)
      const next=config.hideFields?'hidden':!config.density?'full':v.s<.3?'overview':v.s<.6?'keys':v.s>1?'detail':'full'
      if(density!==next){density=next;world.dataset.density=next}
      const zooming=v.s!==previousScale
      if(zooming||!cursors.style.getPropertyValue('--pointer-scale'))cursors.style.setProperty('--pointer-scale',String(1/Math.max(0.1,v.s)))
      previousScale=v.s
      if(zooming&&region&&nodeById.size>1000&&!pendingMarkers.size&&!highlights.size&&!marked.size&&
        (nodeById.size>=2500||window.nkMotion?.read().mode!=='full')&&!state.selectedAttr&&
        !world.contains(document.activeElement)&&hasCanvas()){
        clearTimeout(zoomTimer)
        if(!zoomTimer)canvas.setAttribute('data-zooming','')
        if(!zoomFrame)zoomFrame=requestAnimationFrame(()=>{zoomFrame=0})
        zoomTimer=window.setTimeout(settleWhenIdle,125)
        updateMap()
        return
      }
    }
    if(state.model.entities.length+state.model.relationships.length>90||canvas.dataset.culling){
      const fullScan=!canvas.dataset.culling
      if(fullScan){
        canvas.dataset.culling='1'
        // Pending is a subset of the index: track adds to both, removal
        // retires both. Only a previous small-scene paint can leave gaps.
        if(pendingMarkers.size!==markers.size){
          for(const {el} of markers.near(-Infinity,-Infinity,Infinity,Infinity))pendingMarkers.add(el)
        }
      }
      // A 350 unit marker footprint scales with the diagram. A small screen-space
      // margin prevents flicker without laying out a second viewport at low zoom.
      const box=viewportSize??viewport(),pad=350*v.s+20
      const left=(-pad-v.x)/v.s,top=(-pad-v.y)/v.s
      const right=(box.width+pad-v.x)/v.s,bottom=(box.height+pad-v.y)/v.s
      // Pin the widest recent world tile across reciprocal zooms. Shrinking
      // it on each scale jump remounted hundreds of native card controls.
      // Bound the retained area on a large display and never extend it on pan.
      const retain=onScreen.size<5000?5.25:2.5
      const prior=region
      if(fullScan||!region||left<region.left||top<region.top||
          right>region.right||bottom>region.bottom||
          region.right-region.left>retain*(right-left)||
          region.bottom-region.top>retain*(bottom-top)){
        // Keep a small margin around the live rectangle. Reciprocal resizes
        // inside that margin need no further spatial query or DOM churn.
        const margin=Math.min(192,48/v.s)
        region={left:left-margin,top:top-margin,right:right+margin,bottom:bottom+margin}
        if(!fullScan){
          for(const el of onScreen)pendingMarkers.add(el)
          for(const {el} of markers.near(region.left,region.top,region.right,region.bottom))pendingMarkers.add(el)
        }
      }
      if(viewportOnly&&region===prior&&!pendingMarkers.size)return
      for(const el of pendingMarkers){
        const p=markers.get(el)
        if(!p)continue
        const outside=p.x<region.left||p.x>region.right||p.y<region.top||p.y>region.bottom
        if(outside)onScreen.delete(el)
        else {
          onScreen.add(el)
          mountPose(el,p.x,p.y)
        }
        if(el.hasAttribute('data-er-culled')!==outside){
          el.toggleAttribute('data-er-culled',outside)
          const page=el.parentElement
          if(page?.classList.contains('nk-field-page'))pages.add(page)
        }
      }
      reconcilePages()
      renderCards?.(region)
      pendingMarkers.clear()
    }else {pendingMarkers.clear();renderCards?.()}
    if(viewportOnly)return
    const nodes=state.model.annotations?.length?list():[]
    if(ids.size||state.model.locked?.length||marked.size)markSelection()
    if(remote.size||highlights.size)highlight();
    updateMap();
    controller.annotations(nodes);
    const message = ids.size
      ? '× ' + ids.size
      : follow
        ? '◎ ' + (remote.get(follow)?.name || '')
        : space
          ? '✋'
          : '';
    if(status.textContent!==message)status.textContent=message
  }
  function changed() {
    commit();
    refresh();
    paint();
  }
  function jump(x:number,y:number) {
    const r = rect();
    if(moveView)return moveView({x:r.width/2-x*state.view.s,y:r.height/2-y*state.view.s,s:state.view.s});
    state.view.x = r.width / 2 - x * state.view.s;
    state.view.y = r.height / 2 - y * state.view.s;
    applyView();
    paint();
  }

  function restore(selection:string[]){
    const wanted=new Set(selection),matches=list().filter(n=>wanted.has(n.id))
    if(matches.length!==wanted.size)DDB.ui.toast(t('Some objects no longer exist','Alcuni oggetti non esistono più','部分对象已不存在'))
    ids.clear()
    if(matches.length>1)for(const n of matches)ids.add(n.id)
    const n=matches[0]
    if(n)select(n.participants?'relationship':'entity',n.id)
    else {state.selected=null;state.selectedAttr=null;refresh()}
    paint()
  }
  let original:{view:typeof state.view,ids:string[]}|undefined
  const exit=document.createElement('button')
  exit.type='button';exit.className='btn btn--sm';exit.hidden=true
  exit.textContent=t('Restore view','Ripristina vista','恢复视角')
  tool.after(exit)
  exit.onclick=()=>focus(0)
  function focus(depth:number){
    const nodes=selected()
    if(!depth){
      if(!original)return
      const before=original
      original=undefined;exit.hidden=true
      for(const el of world.querySelectorAll('.nk-muted-node'))el.classList.remove('nk-muted-node')
      restore(before.ids);views.visit(before.view)
      return
    }
    if(nodes.length!==1)return
    original??={view:{...state.view},ids:nodes.map(n=>n.id)}
    exit.hidden=false
    const model=state.model as Model
    const graph=new Map<string,Set<string>>()
    function link(a:string,b:string){
      for(const [from,to] of [[a,b],[b,a]]){
        if(!graph.has(from))graph.set(from,new Set())
        graph.get(from)!.add(to)
      }
    }
    for(const r of model.relationships)for(const p of r.participants)link(r.id,p.entityId)
    for(const i of model.isas){
      if(i.parentId)link(i.id,i.parentId)
      for(const id of i.childIds)link(i.id,id)
    }
    const seen=new Set([nodes[0].id])
    let queue=[nodes[0].id]
    for(let i=0;i<depth*2&&queue.length;i++){
      const next:string[]=[]
      for(const a of queue)for(const b of graph.get(a)??[])if(!seen.has(b)){seen.add(b);next.push(b)}
      queue=next
    }
    for(const [id,el] of nodeById)el.classList.toggle('nk-muted-node',!seen.has(id))
    for(const el of layers.erAttrNodes.querySelectorAll<HTMLElement>('[data-nid]'))
      el.classList.toggle('nk-muted-node',!seen.has(el.dataset.nid!))
  }
  const views=boardViews({restore,canvas,geometry,t,project:()=>guest()?null:WS.id,
    read:()=>state.view,load:key=>WS.json(key,[]),save:(key,rows)=>WS.set(key,rows),
    move:view=>{
      follow=null
      if(moveView)moveView(view)
      else {Object.assign(state.view,view);applyView()}
    }
  })
  const controller=controls({recent,groups,focus,focused:()=>!!original,views,canvas,distribute,guides,geometry,siblings,t,root,ids,list,selected,locked,select,jump,state,config,saveConfig,
      findAttr,resetCache,edges,fitView,changed,paint,marks,point,uid,center,
      ask:(...args)=>WS.ask(...args),members:()=>[...new Set(Array.from(remote.values(),p=>p.name))],nickname:()=>WS.json('nickname',''),uniqueName:DDB.util.uniqueName});
  const {copy,paste,lock,panel}=controller;

  tool.onclick = () => panel();

  const gestures=bind({previousView:views.back,track,nodeById,guides,geometry,root,canvas,world,state,ids,live,locked,select,findAttr,selected,list,
      paint,refresh,applyView,fitView,edges,changed,copy,paste,lock,panel,jump,occupied,
      inField:e=>DDB.util.inField(e),cancelFollow:()=>{follow=null;beforeFollow=undefined},space:on=>{space=on},
      busy:()=>DDB.ui.toast(t('In use','In uso','其他成员正在拖动'))});

  let beforeFollow:typeof state.view|undefined
  function leaveFollow(){
    follow=null
    if(beforeFollow)views.visit(beforeFollow)
    beforeFollow=undefined
  }
  function cursor(id:string,p:Peer|null) {
    const previous = remote.get(id);
    if (!p) {
      remote.delete(id);
      const label=labels.get(id);
      if(label)forgetCursor(label);
      labels.delete(id);
      if (follow === id) leaveFollow();
    } else {
      remote.set(id, p);
      let el = labels.get(id);
      if (!el) {
        el = document.createElement('span');
        el.style.background = peerColor(id);
        labels.set(id, el);
        cursors.append(el);
      }
      const text = '➤ ' + p.name + (p.editing ? ' ✎' : '');
      if (el.textContent !== text) el.textContent = text;
      moveCursor(el,'translate3d(' + p.x + 'px,' + p.y + 'px,0) scale(var(--pointer-scale,1)) translate(5px,7px)',p,()=>{
        // Idle expiry clears stale selection paint, not the user's follow choice.
        if(labels.get(id)!==el)return;
        forgetCursor(el);
        labels.delete(id);
        remote.delete(id);
        if(p.selected)highlight();
      });
    }
    if (previous?.selected !== p?.selected) highlight();
    if (follow === id && p?.view) {
      Object.assign(state.view, p.view);
      applyView();
    }
  }
  return {
    cancelGesture:gestures.cancel,observeView:views.observe,paint,track,viewport,guides,cardViewport(render:typeof renderCards){renderCards=render},selection:()=>selected().map(n=>n.id),
    config,
    locked,
    cursor,
    follow: (id:string) => {
      if(follow===id){leaveFollow();paint();return}
      if(!follow)beforeFollow={...state.view}
      follow=id
      const view=follow && remote.get(follow)?.view;
      if(view&&moveView)moveView(view);
      else if(view){Object.assign(state.view,view);applyView()}
      paint();
    },
    stemLayer:updateMap.setStems,yieldDrag:gestures.yieldDrag,busy:()=>gestures.busy()||controller.busy(),destroy(){
      clearTimeout(zoomTimer)
      cancelAnimationFrame(zoomFrame)
      canvas.removeAttribute('data-zooming')
      canvas.removeEventListener('pointerdown',settleBeforePress,true)
      canvas.removeEventListener('pointerup',settleZoom,true)
      canvas.removeEventListener('pointercancel',settleZoom,true)
      canvas.removeEventListener('keydown',settleZoom,true)
      for(const el of labels.values())forgetCursor(el);labels.clear();remote.clear();guides.destroy();viewportObserver.disconnect();updateMap.destroy();observer.disconnect();markers.clear();onScreen.clear();pendingMarkers.clear();groups.destroy();views.destroy();exit.remove();gestures.destroy();controller.destroy()},
  };
};
Object.assign(window,{boardTools})

export { boardTools }
