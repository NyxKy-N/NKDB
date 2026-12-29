import {confirmRemoval} from './removal'
import {useState,reactElement,nativeRef} from './react-ui'
import type {View} from './er-types'
type Bounds={x:number,y:number,w:number,h:number}
type Entry={name:string,center:View,selection?:string[],area?:Bounds}
type Options={
  restore:(ids:string[])=>void,canvas:HTMLElement,read:()=>View,move:(view:View)=>void,
  project:()=>string|null,load:(key:string)=>unknown,save:(key:string,value:Entry[])=>void,
  geometry:()=>Record<string,Bounds>,t:(en:string,it:string,zh:string)=>string
}
function finite(v:View){return v&&[v.x,v.y,v.s].every(Number.isFinite)&&v.s>0}
function valid(value:unknown):value is Entry{
  if(!value||typeof value!=='object')return false
  const {name,center,area}=value as Entry
  return typeof name==='string'&&!!name.trim()&&finite(center)&&(!area||
    [area.x,area.y,area.w,area.h].every(Number.isFinite)&&area.w>0&&area.h>0)
}
function same(a:View,b:View){
  return Math.abs(a.x-b.x)<.5&&Math.abs(a.y-b.y)<.5&&Math.abs(a.s-b.s)<.001
}

// Personal navigation never enters the ER model, undo stack or P2P payload.
// Guests keep bookmarks in memory only, independent of the private project.
export function boardViews(options:Options){
  const {t,canvas,read,move,project}=options
  let scope=project(),last:View|undefined,time=0,restoring=false
  const trail:View[]=[]
  let guest:Entry[]=[]
  function observe(intermediate:boolean){
    if(intermediate)return
    if(scope!==project()){
      scope=project();last=undefined;time=0;restoring=false;trail.length=0;guest=[]
    }
    const now=performance.now(),view=read()
    if(!finite(view))return
    if(!restoring&&last&&!same(last,view)&&(!time||now-time>300)){
      trail.push(last)
      if(trail.length>32)trail.shift()
    }
    if(!last||!same(last,view)){
      if(last)time=now
      last={...view}
    }
    restoring=false
  }
  function visit(view:View){
    time=0
    move(view)
  }
  function back(){
    while(trail.length){
      const target=trail.pop()!
      if(same(target,read()))continue
      restoring=true
      visit(target)
      return
    }
  }
  function saved(){
    const scope=project(),v=scope?options.load('erViews:'+scope):guest
    return Array.isArray(v)?v.filter(valid):[]
  }
  function visitEntry(entry:Entry){
    const width=canvas.clientWidth,height=canvas.clientHeight
    const {area,center}=entry,{x,y}=area??center
    const s=Math.max(.2,Math.min(2.2,area?Math.min((width-120)/area.w,(height-120)/area.h):center.s))
    if(Array.isArray(entry.selection))options.restore(entry.selection)
    visit({x:width/2-x*s,y:height/2-y*s,s})
  }
  let endPresentation:(restore:boolean)=>void=()=>{}
  function present(selection:string[]){
    endPresentation(false)
    const scope=project(),initial={...read()},root=document.documentElement
    const events=new AbortController(),{signal}=events
    const exit=document.createElement('button')
    const hadFocus=root.classList.contains('ws-focus')
    const fullscreen=!document.fullscreenElement&&document.fullscreenEnabled
    let ownsFullscreen=false
    exit.className='btn btn--sm'
    exit.type='button'
    exit.dataset.endPresentation=''
    exit.textContent=t('End presentation','Termina presentazione','结束演示')
    exit.style.cssText='position:fixed;top:12px;right:12px;z-index:3000'
    function stop(restore:boolean){
      if(signal.aborted)return
      events.abort()
      endPresentation=()=>{}
      exit.remove()
      root.classList.toggle('ws-focus',hadFocus)
      if(ownsFullscreen&&document.fullscreenElement===root)void document.exitFullscreen().catch(()=>{})
      if(restore&&canvas.isConnected&&project()===scope){
        options.restore(selection);visit(initial)
      }
    }
    endPresentation=stop
    root.classList.add('ws-focus')
    document.body.append(exit)
    exit.onclick=()=>stop(true)
    window.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&!document.querySelector('dialog[open]')){
        e.preventDefault();e.stopImmediatePropagation();stop(true)
      }
    },{signal,capture:true})
    for(const event of ['pagehide','hashchange'])window.addEventListener(event,()=>stop(false),{signal})
    document.addEventListener('fullscreenchange',()=>{
      if(ownsFullscreen&&document.fullscreenElement!==root)stop(true)
    },{signal})
    if(fullscreen)void root.requestFullscreen().then(()=>{
      ownsFullscreen=true
      if(signal.aborted&&document.fullscreenElement===root)void document.exitFullscreen().catch(()=>{})
    }).catch(()=>{/* The in-page presentation remains available. */})
  }
  function shortcut(e:KeyboardEvent){
    if(!canvas.isConnected||canvas.closest('[inert]')||document.body.dataset.route!=='er'||e.defaultPrevented||e.isComposing||e.repeat||!e.altKey||!e.shiftKey||e.ctrlKey||e.metaKey||
       !/^Digit[1-9]$/.test(e.code)||document.querySelector('dialog[open]')||
       (e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable=true]')))return
    const index=Number(e.code.slice(-1))-1
    const entry=saved()[index]
    if(entry){e.preventDefault();visitEntry(entry)}
  }
  window.addEventListener('keydown',shortcut)
  function menu(selection:string[],close:()=>void){
    const storage=scope?'erViews:'+scope:null
    const current=()=>storage=== (project()?'erViews:'+project():null)
    return reactElement(function SavedViews(){
      const [entries,setEntries]=useState(saved)
      const [name,setName]=useState('')
      const [notice,setNotice]=useState('')
      const [editing,setEditing]=useState<Entry>()
      const text=t('View name','Nome vista','视角名称')
      function store(rows:Entry[]){
        try{
          if(!current())return
          if(storage)options.save(storage,rows)
          else guest=rows
          if(JSON.stringify(saved())!==JSON.stringify(rows))throw Error()
          setEntries(rows)
          setEditing(undefined);setName('');setNotice('')
        }catch{setNotice(t('Could not save this view.','Salvataggio della vista non riuscito.','未能保存视角。'))}
      }
      function save(area=false){
        const label=name.trim()
        if(!label)return
        if(entries.some(item=>item!==editing&&item.name.toLowerCase()===label.toLowerCase())){
          setNotice(t('This name is in use.','Nome già in uso.','该名称已存在。'));return
        }
        if(editing){
          store(entries.map(row=>row===editing?{...row,name:label}:row));return
        }
        const {x,y,s}=read()
        const entry:Entry={name:label,selection:selection.slice(),center:{x:(canvas.clientWidth/2-x)/s,y:(canvas.clientHeight/2-y)/s,s}}
        if(area){
          const boxes=options.geometry()
          let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
          for(const id of selection){
            const b=boxes[id]
            if(!b)continue
            left=Math.min(left,b.x-b.w/2);top=Math.min(top,b.y-b.h/2)
            right=Math.max(right,b.x+b.w/2);bottom=Math.max(bottom,b.y+b.h/2)
          }
          if(!Number.isFinite(left))return
          entry.area={x:(left+right)/2,y:(top+bottom)/2,w:right-left,h:bottom-top}
        }
        store([...entries,entry])
      }
      function go(entry:Entry){
        if(current()){close();visitEntry(entry)}
      }
      const button=(action:string,label:string,onClick:()=>void,disabled=false)=>
        reactElement('button',{type:'button','data-view-action':action,disabled,title:label,'aria-label':label,className:action==='remove'?'danger':'',ref:nativeRef({events:{onClick}})},action==='rename'?'✎':action==='remove'?'×':label)
      return reactElement('details',{'data-board-views':''},[
        reactElement('summary',null,t('Saved views','Viste salvate','收藏视角')+' · '+entries.length),
        !storage?reactElement('p',{className:'ct-hint'},t('Guest views last for this session.','Le viste ospite durano per la sessione.','访客收藏仅保留在本次会话。')):null,
        reactElement('input',{type:'text',maxLength:96,placeholder:text,'aria-label':text,ref:nativeRef({value:name,events:{
          onInput:(e:Event)=>{setName((e.target as HTMLInputElement).value);setNotice('')},
          onKeydown:(e:KeyboardEvent)=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();save()}}}})}),
        reactElement('div',{className:'ct-grid'},[
          button('save',editing?t('Rename','Rinomina','重命名'):t('Save view','Salva vista','保存视角'),()=>save(),!name.trim()),
          editing?button('cancel',t('Cancel','Annulla','取消'),()=>{setEditing(undefined);setName('');setNotice('')}):
            button('area',t('Save selected area','Salva area selezionata','收藏选中区域'),()=>save(true),!selection.length||!name.trim())
        ]),
        notice?reactElement('p',{role:'status'},notice):null,
        ...entries.map((row,index)=>reactElement('div',{key:row.name,className:'nk-view-row'},[
          reactElement('button',{type:'button','data-view-action':'go',style:{flex:'1 1 32%',overflowWrap:'anywhere'},onClick:()=>go(row)},
            (index<9?'Alt+Shift+'+(index+1)+' · ':'')+row.name+' · '+(row.area?t('Area','Area','区域'):Math.round(row.center.s*100)+'%')),
          button('rename',t('Rename','Rinomina','重命名'),()=>{setEditing(row);setName(row.name);setNotice('')}),
          button('remove',t('Remove','Rimuovi','移除'),async()=>{
            if(await confirmRemoval(t,t('Remove saved view','Rimuovi vista','移除收藏视角')+' “'+row.name+'”?'))store(entries.filter(v=>v!==row))
          })
        ]))
      ])
    },null)
  }
  return {present,open:(index:number)=>{const entry=saved()[index];if(entry)visitEntry(entry)},destroy:()=>{endPresentation(false);window.removeEventListener("keydown",shortcut)},visit,observe,menu,back,available:()=>trail.length>0}
}
