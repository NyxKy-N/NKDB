import {verticalEdges} from './scroll-edges'
import {workspaceUI} from './workspace-runtime'
import {effect,stopEffect} from './surface-effect'
import {springOpen} from './container-motion'
import {glide} from './file-menus'
import {showDialog,closeDialog} from './dialog-motion'
import type {Translate} from './projects'
type Scope='entity'|'attribute'|'relationship'|'project'
export type Command={scope?:Scope,detail?:string,leaf?:string,key:string,label:string,group:number,run:()=>unknown,more?:Command[]}
const historyKey='nkdb:command-ranking:1'
type Visit={key:string,hits:number,time:number}
function recent():Visit[]{
  try{
    const rows=JSON.parse(localStorage.getItem(historyKey)||'[]')
    if(Array.isArray(rows))return rows.filter(r=>typeof r?.key==='string'&&Number.isFinite(r.time)&&Number.isFinite(r.hits)).slice(0,40)
  }catch{}
  return []
}
function match(text:string,q:string){
  const start=text.indexOf(q)
  if(start>=0)return {indices:Array.from({length:q.length},(_,i)=>start+i),score:0}
  let at=-1,score=0
  const indices:number[]=[]
  for(const c of q){
    const i=text.indexOf(c,at+1)
    if(i<0)return
    score+=i===at+1?10:1-(i-at)/100
    at=i;indices.push(i)
  }
  return {indices,score}
}
export function commands(t:Translate,entries:Command[],fail:(e:unknown)=>void){
  const d=document.createElement('dialog')
  d.className='ws-dialog nk-commands';d.dataset.i18nSkip=''
  const runtime=workspaceUI()
  const origin=location.href
  const life=new AbortController()
  const placeholder=t('Tools, projects, entities, attributes…','Strumenti, progetti, entità, attributi…','搜索工具、项目、实体、属性…')
  d.ariaLabel=placeholder
  let input:HTMLInputElement,results:HTMLDivElement,footer:HTMLElement
  const groups=[t('Recent','Recenti','最近使用'),t('Tools','Strumenti','工具切换'),t('Projects','Progetti','项目'),t('Model','Modello','实体与属性'),t('Actions','Azioni','快捷操作')]
  const visits=recent(),weight=(v:Visit)=>Math.log(1+v.hits)/(1+Math.max(0,Date.now()-v.time)/86400000)
  const ranks=new Map(visits.sort((a,b)=>weight(b)-weight(a)).slice(0,5).map((v,i)=>[v.key,i]))
  const categories={
    all:t('All','Tutti','全部'),entity:t('Entities','Entità','实体'),attribute:t('Attributes','Attributi','属性'),
    relationship:t('Relationships','Relazioni','关系'),project:groups[2]
  }
  let scope:Scope|'all'='all',limit=60
  const filters=document.createElement('div')
  filters.className='nk-search-scopes'
  filters.role='group'
  filters.ariaLabel=t('Search in','Cerca in','搜索范围')
  const moreButton=document.createElement('button')
  moreButton.type='button'
  moreButton.className='nk-search-next'
  moreButton.onclick=()=>{const last=shown.length;limit+=60;input.focus();draw(last)}
  const counts=new Map<string,number>()
  for(const entry of entries)counts.set(entry.label,(counts.get(entry.label)||0)+1)
  for(const key of Object.keys(categories) as (Scope|'all')[]){
    const button=document.createElement('button')
    button.type='button'
    button.textContent=categories[key]
    button.setAttribute('aria-pressed',String(key===scope))
    button.onclick=()=>{
      scope=key;limit=60
      for(const item of filters.children)item.setAttribute('aria-pressed',String(item===button))
      input.focus();draw()
    }
    filters.append(button)
  }
  const labels=new Map<Command,string>()
  const mark=document.createElement('i');mark.className='nk-glide';mark.ariaHidden='true'
  let revealing:Animation|undefined
  let pos=0,previous=0,sub:Command|undefined,busy=false
  let shown:Command[]=[],rows:HTMLElement[]=[]
  function highlight(index:number,scroll=true){
    rows[pos]?.setAttribute('aria-selected','false')
    pos=index
    const row=rows[index]
    if(!row)return
    row.setAttribute('aria-selected','true')
    input.setAttribute('aria-activedescendant',row.id)
    if(scroll)row.scrollIntoView({block:'nearest'})
    glide(mark,row,results)
  }
  async function run(cmd:Command){
    if(busy||d.inert||!d.open||life.signal.aborted||location.href!==origin)return
    busy=true
    const hits=1+(visits.find(v=>v.key===cmd.key)?.hits||0)
    try{localStorage.setItem(historyKey,JSON.stringify([{key:cmd.key,hits,time:Date.now()},...visits.filter(v=>v.key!==cmd.key)].slice(0,40)))}catch{}
    closeDialog(d)
    try{await cmd.run()}catch(e){fail(e)}
  }
  function draw(start=0){
    if(life.signal.aborted||busy||d.inert)return
    const q=sub?'':input.value.trim().toLowerCase()
    const source=sub?.more||entries
    filters.hidden=!!sub
    const all=source.flatMap(cmd=>{
      if(!sub&&scope!=='all'&&scope!==cmd.scope)return []
      let label=labels.get(cmd)
      if(q&&!label){label=cmd.label.toLowerCase();labels.set(cmd,label)}
      const hit=match(label||'',q)
      if(!hit)return []
      const rank=ranks.get(cmd.key)
      const leaf=cmd.leaf?.toLowerCase()||label||''
      const tier=!q?0:label===q||leaf===q?3:label?.startsWith(q)||leaf.startsWith(q)?2:label?.includes(q)?1:0
      return [{cmd,...hit,tier,group:sub?4:rank===undefined||q?cmd.group:0,rank:rank??100}]
    }).sort((a,b)=>b.tier-a.tier||b.score-a.score||a.group-b.group||a.rank-b.rank)
    const matches=all.slice(0,limit)
    moreButton.hidden=matches.length===all.length
    if(!moreButton.hidden)moreButton.textContent=t('Show more','Mostra altri','显示更多')+' · '+matches.length+' / '+all.length
    shown=matches.map(item=>item.cmd)
    input.removeAttribute('aria-activedescendant')
    mark.remove()
    let group=-1
    const resetText=t('No matches · Clear search','Nessun risultato · Cancella','没有匹配项 · 清空搜索')
    const reset=()=>{input.value='';filters.querySelector('button')!.click()}
    const options=matches.map(({cmd,indices,group:g},i)=>{
      const title=g===group?'':sub?.label||groups[g]
      group=g
      let last=0
      const parts:{text:string,hit:boolean}[]=[]
      for(let j=0;j<indices.length;j++){
        const k=indices[j]
        while(indices[j+1]===indices[j]+1)j++
        const end=indices[j]+1
        parts.push({text:cmd.label.slice(last,k),hit:false},{text:cmd.label.slice(k,end),hit:true})
        last=end
      }
      parts.push({text:cmd.label.slice(last),hit:false})
      return {id:'nk-command-'+i,more:!!cmd.more,title,parts,
        point:()=>{if(i!==pos)highlight(i,false)},
        pick:(e:{preventDefault:()=>void})=>{e.preventDefault();void run(cmd)}}
    })
    if(runtime){
      const {reactElement,Fragment}=runtime
      runtime.mount(reactElement(Fragment,null,options.length?options.map(({id,more,title,parts,point,pick})=>
        reactElement(Fragment,{key:id},title?reactElement('small',null,title):null,
          reactElement('a',{id,href:'#',tabIndex:-1,role:'option','data-more':more?'':undefined,
            onPointerMove:point,onClick:pick},parts.map(({text,hit},i)=>hit?reactElement('mark',{key:i},text):text)))):
        reactElement('button',{type:'button',onClick:reset},resetText)),results)
    }else{
      // The command shortcut also works on the standalone shell before
      // any tool is loaded. It must not import or wait for the full editor.
      const fragment=document.createDocumentFragment()
      for(const {id,more,title,parts,point,pick} of options){
        if(title){
          const header=document.createElement('small')
          header.textContent=title
          fragment.append(header)
        }
        const row=document.createElement('a')
        row.id=id;row.href='#';row.tabIndex=-1;row.role='option'
        if(more)row.dataset.more=''
        for(const {text,hit} of parts){
          if(!hit){row.append(text);continue}
          const m=document.createElement('mark')
          m.textContent=text
          row.append(m)
        }
        row.onpointermove=point;row.onclick=pick
        fragment.append(row)
      }
      if(!options.length){
        const clear=document.createElement('button')
        clear.type='button';clear.textContent=resetText;clear.onclick=reset
        fragment.append(clear)
      }
      results.replaceChildren(fragment)
    }
    rows=Array.from(results.querySelectorAll<HTMLElement>('[role=option]'))
    for(const [i,row] of rows.entries()){
      const cmd=shown[i]
      if(cmd.scope&&counts.get(cmd.label)!>1){
        const detail=categories[cmd.scope]+' · '+cmd.detail
        row.dataset.detail=detail
        row.ariaLabel=cmd.label+' · '+detail
      }else{
        delete row.dataset.detail
        row.removeAttribute('aria-label')
      }
    }
    results.scrollTop=0
    footer.textContent='↑ ↓   ·   Enter   ·   '+(sub?'← '+t('Back','Indietro','返回'):'Tab / → '+groups[4])+'   ·   Esc'
    if(d.open){
      highlight(Math.min(start,rows.length-1),start>0)
      reveal(sub?8:-5)
    }
  }
  function reveal(y:number){
    // The list itself survives filtering. Fast input can reuse its current
    // reveal without a style read or another fade on every character.
    if(revealing?.playState==='running')return
    revealing=effect(results,'dialog',[
      {opacity:.55,transform:'translateY('+y+'px)'},{opacity:1,transform:'none'}
    ],175,springOpen)
    if(revealing)revealing.id='nk-command-results'
  }
  const search=()=>{sub=undefined;limit=60;draw()}
  const navigate=(e:KeyboardEvent)=>{
    if(e.isComposing||e.keyCode===229)return
    if(sub&&['ArrowLeft','Escape','Tab'].includes(e.key)){
      e.preventDefault();sub=undefined;draw(previous);return
    }
    if(!rows.length){if(e.key==='Enter')results.querySelector('button')?.click();return}
    if(e.key==='Enter'){e.preventDefault();void run(shown[pos])}
    if((e.key==='Home'||e.key==='End')&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!input.value){
      e.preventDefault();highlight(e.key==='Home'?0:rows.length-1)
    }
    if(e.key==='ArrowDown'&&pos===rows.length-1&&!moreButton.hidden){
      e.preventDefault();moreButton.click();return
    }
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();highlight((pos+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length)
    }
    if((e.key==='Tab'&&!e.shiftKey||e.key==='ArrowRight'&&input.selectionStart===input.value.length&&input.selectionEnd===input.selectionStart)&&shown[pos]?.more){
      e.preventDefault();previous=pos;sub=shown[pos];draw()
    }
  }
  if(runtime){
    const {reactElement,Fragment,nativeRef}=runtime
    // Native keydown must run before the dialog's Escape handler, including
    // while the IME is composing or a nested action list is visible.
    runtime.mount(reactElement(Fragment,null,
      reactElement('input',{placeholder,role:'combobox','aria-label':placeholder,'aria-expanded':true,
        'aria-controls':'nk-results',ref:nativeRef({events:{onKeyDown:navigate}}),onInput:search}),
      reactElement('div',{id:'nk-results',role:'listbox'}),reactElement('footer',null)),d)
    input=d.querySelector('input')!
    results=d.querySelector('div')!
    footer=d.querySelector('footer')!
  }else{
    input=document.createElement('input')
    input.role='combobox';input.placeholder=placeholder;input.ariaLabel=placeholder
    input.setAttribute('aria-expanded','true');input.setAttribute('aria-controls','nk-results')
    input.oninput=search;input.onkeydown=navigate
    results=document.createElement('div');results.id='nk-results';results.role='listbox'
    footer=document.createElement('footer')
    d.append(input,results,footer)
  }
  input.after(filters)
  footer.before(moreButton)
  input.autofocus=true
  verticalEdges(results,life.signal)
  // Backdrop events target the dialog itself. Keep padding and scrollbar clicks local.
  const outside=(e:PointerEvent)=>{
    const r=d.getBoundingClientRect()
    return e.target===d&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)
  }
  let backdrop:number|undefined
  d.onpointerdown=e=>{backdrop=outside(e)&&e.button===0?e.pointerId:undefined}
  d.onpointerup=e=>{
    if(backdrop===e.pointerId&&outside(e))closeDialog(d)
    backdrop=undefined
  }
  d.onpointercancel=()=>{backdrop=undefined}
  d.onclose=()=>{
    life.abort()
    stopEffect(results)
    mark.remove()
    runtime?.mount(null,d)
    d.remove()
  }
  addEventListener('hashchange',()=>{if(location.href!==origin&&d.open)closeDialog(d)},{signal:life.signal})
  draw();document.body.append(d);showDialog(d,undefined,undefined,true);highlight(0,false);reveal(10)
}

const routes:Record<string,string>={p:'projects',e:'er',t:'translater',n:'noer',q:'ra',r:'report'}
let hud:HTMLElement|undefined,timeout=0,controller:AbortController|undefined
function dismiss(){
  clearTimeout(timeout)
  const el=hud;hud=undefined
  controller?.abort();controller=undefined
  if(!el)return
  const motion=window.nkMotion
  if(document.hidden||!motion?.enabled('shared'))return el.remove()
  const a=motion.track(el.animate([{opacity:1},{opacity:0}],{duration:motion.ms(130)}))
  a.finished.then(()=>el.remove(),()=>el.remove())
}
export function navigationChord(e:KeyboardEvent,t:Translate){
  if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.repeat||e.isComposing||e.defaultPrevented)return
  if(document.querySelector('dialog[open],.modal-backdrop,.nk-fly,.nk-select-list[popover],#erMenu:not([hidden]),#erEdgeMenu:not([hidden])')||
     (e.target as Element)?.closest?.('input,textarea,select,[contenteditable],[role=textbox]'))return dismiss()
  const key=e.key.toLowerCase()
  if(hud){
    dismiss()
    if(Object.hasOwn(routes,key)){
      e.preventDefault();e.stopImmediatePropagation();location.hash='#/tools/'+routes[key]
    }
    return
  }
  if(key!=='g'||!location.hash.startsWith('#/tools/'))return
  hud=document.createElement('aside');hud.className='nk-key-hud';hud.role='status'
  hud.textContent='P '+t('Projects','Progetti','项目')+'    E designER    T translatER    N noER    Q designQT    R '+t('Report','Relazione','报告')
  document.body.append(hud);window.nkMotion?.enter(hud,'hint')
  const life=controller=new AbortController()
  timeout=window.setTimeout(()=>life.abort(),1200)
  for(const event of ['hashchange','blur','pagehide','visibilitychange','pointerdown'])
    window.addEventListener(event,()=>life.abort(),{signal:life.signal})
  const current=hud
  life.signal.onabort=()=>{if(current===hud)dismiss()}
}
