import {effect,stopEffect} from './surface-effect'
import {springOpen} from './container-motion'
import {glide} from './file-menus'
import {showDialog,closeDialog} from './dialog-motion'
import type {Translate} from './projects'
export type Command={key:string,label:string,group:number,run:()=>unknown,more?:Command[]}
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
  d.innerHTML='<input autofocus role="combobox" aria-expanded="true" aria-controls="nk-results"><div id="nk-results" role="listbox"></div><footer></footer>'
  const input=d.querySelector('input')!,results=d.querySelector('div')!,footer=d.querySelector('footer')!
  input.placeholder=t('Tools, projects, entities, attributes…','Strumenti, progetti, entità, attributi…','搜索工具、项目、实体、属性…')
  input.ariaLabel=input.placeholder;d.ariaLabel=input.placeholder
  const groups=[t('Recent','Recenti','最近使用'),t('Tools','Strumenti','工具切换'),t('Projects','Progetti','项目'),t('Model','Modello','实体与属性'),t('Actions','Azioni','快捷操作')]
  const visits=recent(),weight=(v:Visit)=>Math.log(1+v.hits)/(1+Math.max(0,Date.now()-v.time)/86400000)
  const ranks=new Map(visits.sort((a,b)=>weight(b)-weight(a)).slice(0,5).map((v,i)=>[v.key,i]))
  // Keep the search surface still. Only render the top 60 rows, even for
  // projects containing thousands of nested fields.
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
    if(busy)return
    busy=true
    const hits=1+(visits.find(v=>v.key===cmd.key)?.hits||0)
    try{localStorage.setItem(historyKey,JSON.stringify([{key:cmd.key,hits,time:Date.now()},...visits.filter(v=>v.key!==cmd.key)].slice(0,40)))}catch{}
    closeDialog(d)
    try{await cmd.run()}catch(e){fail(e)}
  }
  function draw(start=0){
    const q=sub?'':input.value.trim().toLowerCase()
    const source=sub?.more||entries
    const matches=source.flatMap(cmd=>{
      let label=labels.get(cmd)
      if(q&&!label){label=cmd.label.toLowerCase();labels.set(cmd,label)}
      const hit=match(label||'',q)
      if(!hit)return []
      const rank=ranks.get(cmd.key)
      return [{cmd,...hit,group:sub?4:rank===undefined||q?cmd.group:0,rank:rank??100}]
    }).sort((a,b)=>a.group-b.group||b.score-a.score||a.rank-b.rank).slice(0,60)
    const fragment=document.createDocumentFragment()
    rows=[];shown=[]
    input.removeAttribute('aria-activedescendant')
    let group=-1
    for(const {cmd,indices,group:g} of matches){
      if(g!==group){
        const title=document.createElement('small');title.textContent=sub?.label||groups[g];fragment.append(title);group=g
      }
      const i=rows.length,row=document.createElement('a')
      row.id='nk-command-'+i;row.href='#';row.tabIndex=-1;row.role='option'
      let last=0
      for(let j=0;j<indices.length;j++){
        const k=indices[j]
        while(indices[j+1]===indices[j]+1)j++
        const m=document.createElement('mark')
        const end=indices[j]+1
        m.textContent=cmd.label.slice(k,end)
        row.append(cmd.label.slice(last,k),m);last=end
      }
      row.append(cmd.label.slice(last))
      if(cmd.more)row.dataset.more=''
      row.onpointermove=()=>{if(i!==pos)highlight(i,false)}
      row.onclick=e=>{e.preventDefault();void run(cmd)}
      rows.push(row);shown.push(cmd);fragment.append(row)
    }
    if(!rows.length){
      const reset=document.createElement('button');reset.type='button'
      reset.textContent=t('No matches · Clear search','Nessun risultato · Cancella','没有匹配项 · 清空搜索')
      reset.onclick=()=>{input.value='';input.focus();draw()}
      fragment.append(reset)
    }
    results.replaceChildren(fragment)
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
  input.oninput=()=>{sub=undefined;draw()}
  input.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229)return
    if(sub&&['ArrowLeft','Escape','Tab'].includes(e.key)){
      e.preventDefault();sub=undefined;draw(previous);return
    }
    if(!rows.length){if(e.key==='Enter')results.querySelector('button')?.click();return}
    if(e.key==='Enter'){e.preventDefault();void run(shown[pos])}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();highlight((pos+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length)
    }
    if((e.key==='Tab'&&!e.shiftKey||e.key==='ArrowRight'&&input.selectionStart===input.value.length&&input.selectionEnd===input.selectionStart)&&shown[pos]?.more){
      e.preventDefault();previous=pos;sub=shown[pos];draw()
    }
  }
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
  d.onclose=()=>{stopEffect(results);d.remove()}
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
