import {approach} from './scrub'
import {showDialog,closeDialog} from './dialog-motion'
import {semanticDiff,formatMarkdownChangelog,type DiffTool,type SemanticChange} from './semantic-diff'
import type {Translate} from './projects'

function same(a:unknown,b:unknown):boolean{
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
  const x=a as Record<string,unknown>,y=b as Record<string,unknown>
  for(const k in x)if(Object.hasOwn(x,k)&&(!Object.hasOwn(y,k)||!same(x[k],y[k])))return false
  for(const k in y)if(Object.hasOwn(y,k)&&!Object.hasOwn(x,k))return false
  return true
}

type Node={id:string,name:string,x:number,y:number,participants?:{entityId:string}[],attributes?:Node[],children?:Node[]}
type Model={entities?:Node[],relationships?:Node[]}
type ProjectData=Record<string,unknown>
type CompareInput=Model|ProjectData|null|undefined
type Position={x:number,y:number}

const isRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)

function unwrapSnapshot(input:CompareInput):Record<string,unknown>{
  if(!isRecord(input))return {}
  const rec:Record<string,unknown>=input
  if(isRecord(rec.data)&&!('er' in rec)&&!('translater' in rec)&&!('noer' in rec)&&!('ra' in rec)){
    return rec.data
  }
  return rec
}

function isProjectSnapshot(input:CompareInput):boolean{
  const root=unwrapSnapshot(input)
  return 'er' in root||'translater' in root||'noer' in root||'ra' in root
}

function extractErModel(input:CompareInput):Model{
  const root=unwrapSnapshot(input)
  if(isRecord(root.er)){
    if(isRecord(root.er.model))return root.er.model as Model
    if(Array.isArray(root.er.entities)||Array.isArray(root.er.relationships))return root.er as Model
  }
  if(Array.isArray(root.entities)||Array.isArray(root.relationships))return root as Model
  return {}
}

const index=(m:Model)=>new Map([
  ...(Array.isArray(m?.entities)?m.entities:[]),
  ...(Array.isArray(m?.relationships)?m.relationships:[])
].filter((n):n is Node=>!!n&&typeof n==='object'&&typeof n.id==='string').map(n=>[n.id,n]))
const point=(n:Node)=>({x:(Number.isFinite(+n.x)?+n.x:0)+85,y:(Number.isFinite(+n.y)?+n.y:0)+32})
function describe(n?:Node):string{
  return n?[n.name,...(n.attributes||n.children||[]).map(describe)].join(' · '):''
}

function severityLabel(sev:SemanticChange['severity'],t:Translate):string{
  if(sev==='breaking')return t('Breaking','Critica','破坏性')
  if(sev==='caution')return t('Caution','Attenzione','注意')
  return t('Safe','Sicura','安全')
}

function renderSemanticPane(
  container:HTMLElement,
  changes:SemanticChange[],
  emptyText:string,
  t:Translate
){
  container.replaceChildren()
  if(!changes.length){
    const p=document.createElement('p')
    p.textContent=emptyText
    container.append(p)
    return
  }
  const counts={
    breaking:changes.filter(c=>c.severity==='breaking').length,
    caution:changes.filter(c=>c.severity==='caution').length,
    safe:changes.filter(c=>c.severity==='safe').length
  }
  const summary=document.createElement('p')
  summary.style.cssText='margin:4px 0 8px;font-size:13px'
  summary.textContent=`${t('Breaking','Critiche','破坏性')}: ${counts.breaking} · ${t('Caution','Attenzione','注意')}: ${counts.caution} · ${t('Safe','Sicure','安全')}: ${counts.safe}`
  container.append(summary)

  const table=document.createElement('div')
  table.style.cssText='display:grid;gap:8px;max-height:min(42vh,440px);overflow:auto;padding-inline-end:4px'

  const ordered=[
    ...changes.filter(c=>c.severity==='breaking'),
    ...changes.filter(c=>c.severity==='caution'),
    ...changes.filter(c=>c.severity==='safe')
  ]
  for(const item of ordered){
    const card=document.createElement('section')
    const borderColor=item.severity==='breaking'?'var(--danger)':item.severity==='caution'?'var(--amber)':'var(--ok)'
    card.style.cssText=`display:grid;gap:4px;padding:8px 10px;border-radius:10px;border:1px solid var(--border);border-inline-start:3px solid ${borderColor}`

    const head=document.createElement('div')
    head.style.cssText='display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;font-size:13px'
    const title=document.createElement('b')
    title.textContent=item.summary
    const badge=document.createElement('small')
    badge.style.cssText=`font-weight:600;color:${borderColor}`
    badge.textContent=`[${severityLabel(item.severity,t)} · ${item.entityType}]`
    head.append(title,badge)
    card.append(head)

    if(item.before!==undefined||item.after!==undefined){
      const cols=document.createElement('div')
      cols.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;font-size:12px'
      const leftBox=document.createElement('pre')
      leftBox.style.cssText='margin:0;white-space:pre-wrap;overflow-wrap:anywhere;opacity:.85'
      leftBox.textContent=`${t('Before','Prima','之前')}: ${item.before??'—'}`
      const rightBox=document.createElement('pre')
      rightBox.style.cssText='margin:0;white-space:pre-wrap;overflow-wrap:anywhere'
      rightBox.textContent=`${t('After','Dopo','之后')}: ${item.after??'—'}`
      cols.append(leftBox,rightBox)
      card.append(cols)
    }
    if(item.reason){
      const note=document.createElement('small')
      note.style.opacity='.8'
      note.textContent=item.reason
      card.append(note)
    }
    table.append(card)
  }
  container.append(table)
}

export function compareDiagram(before:CompareInput,after:CompareInput,title:string,t:Translate){
  const fullProject=isProjectSnapshot(before)||isProjectSnapshot(after)
  const erBefore=extractErModel(before)
  const erAfter=extractErModel(after)
  const beforeData=fullProject?unwrapSnapshot(before):{er:{model:erBefore}}
  const afterData=fullProject?unwrapSnapshot(after):{er:{model:erAfter}}
  const sem=semanticDiff(beforeData,afterData,t)

  const left=index(erBefore),right=index(erAfter),overlay=new Map([...left,...right])
  const state=new Map<string,number>()
  const changes:string[]=[]
  for(const id of overlay.keys()){
    const a=left.get(id),b=right.get(id)
    const k=!a?0:!b?1:!same(a,b)?2:3
    state.set(id,k)
    if(k!==3)changes.push(id)
  }
  const labels=[t('Added','Aggiunto','新增'),t('Removed','Rimosso','删除'),t('Changed','Modificato','修改')]
  const marks=['+','−','Δ','']
  const dlg=document.createElement('dialog')
  dlg.className='ws-dialog ws-compare'
  dlg.dataset.i18nSkip=''
  function el<K extends keyof HTMLElementTagNameMap>(tag:K,parent:HTMLElement,text=''){
    const n=document.createElement(tag);n.textContent=text;parent.append(n);return n
  }
  const header=el('header',dlg)
  el('b',header,title)
  const copyMdBtn=el('button',header,t('Copy Markdown Changelog','Copia changelog Markdown','复制 Markdown 变更日志'))
  copyMdBtn.className='btn btn--sm'
  copyMdBtn.type='button'
  copyMdBtn.style.marginInlineStart='auto'
  copyMdBtn.onclick=async()=>{
    const md=formatMarkdownChangelog(sem,{title,date:new Date().toISOString().slice(0,10)},t)
    try{
      await navigator.clipboard.writeText(md)
      const prev=copyMdBtn.textContent
      copyMdBtn.textContent=t('Copied','Copiato','已复制')
      setTimeout(()=>{if(copyMdBtn.isConnected)copyMdBtn.textContent=prev},1400)
    }catch{
      const area=document.createElement('textarea')
      area.value=md
      area.style.cssText='position:fixed;opacity:0'
      document.body.append(area);area.select()
      try{document.execCommand('copy')}finally{area.remove()}
    }
  }
  const close=el('button',header,'×')
  close.className='nk-close';close.type='button';close.ariaLabel=t('Close','Chiudi','关闭');close.onclick=()=>closeDialog(dlg)

  const toolNames:Record<DiffTool,string>={er:'designER',translater:'translatER',noer:'noER',ra:'designQT'}
  const hasOtherTools=fullProject&&(
    'translater' in beforeData||'translater' in afterData||
    'noer' in beforeData||'noer' in afterData||
    'ra' in beforeData||'ra' in afterData||
    sem.counts.byTool.translater>0||sem.counts.byTool.noer>0||sem.counts.byTool.ra>0
  )

  let activeTab:DiffTool='er'
  const tabRow=el('div',dlg)
  tabRow.className='ws-row'
  tabRow.hidden=!hasOtherTools
  const tabButtons=new Map<DiffTool,HTMLButtonElement>()

  const erPane=el('div',dlg)
  const semanticPane=el('div',dlg)
  semanticPane.hidden=true

  const tools=el('div',erPane)
  tools.className='ws-row'
  function control(label:string,fn:()=>void){
    const button=el('button',tools)
    button.type='button';button.textContent=label;button.className='btn';button.onclick=fn
    return button
  }
  const mode=el('select',tools)
  mode.ariaLabel=t('Comparison mode','Modalità confronto','对比模式')
  mode.add(new Option(t('Overlay','Sovrapponi','叠加'),'overlay'))
  mode.add(new Option(t('Side by side','Affianca','并排'),'split'))
  mode.add(new Option(t('Wipe','Scorrimento','滑动对比'),'wipe'))
  const check=el('label',tools),only=el('input',check)
  only.type='checkbox'
  check.append(t('Changes only','Solo modifiche','仅变更'))
  const graph=el('div',erPane)
  graph.className='ws-graph'
  graph.style.cssText='display:flex;overflow:hidden;height:min(42vh,440px)'
  const panes=[t('Before','Prima','之前'),t('After','Dopo','之后')].map(label=>{
    const canvas=el('canvas',graph)
    canvas.tabIndex=0;canvas.ariaLabel=label
    canvas.style.cssText='flex:1;min-width:0;width:0;height:100%;touch-action:none;cursor:grab'
    return canvas
  })
  const handle=el('div',graph)
  handle.className='nk-compare-handle'
  handle.tabIndex=0
  handle.setAttribute('role','slider')
  handle.ariaLabel=t('Show previous version','Mostra versione precedente','显示旧版本比例')
  handle.ariaValueMin='0'
  handle.ariaValueMax='100'
  let boundary=50
  function move(value:number){
    boundary=Math.max(0,Math.min(100,Math.round(value)))
    handle.ariaValueNow=String(boundary)
    graph.style.setProperty('--before',boundary+'%')
  }
  function drag(e:PointerEvent){
    const box=graph.getBoundingClientRect()
    if(box.width)move(100*(e.clientX-box.x)/box.width)
  }
  handle.onpointerdown=e=>{
    if(e.isPrimary&&e.button===0){handle.setPointerCapture(e.pointerId);drag(e)}
  }
  handle.onpointermove=e=>{if(handle.hasPointerCapture(e.pointerId))drag(e)}
  handle.onkeydown=e=>{
    const values:Record<string,number>={ArrowLeft:boundary-5,ArrowDown:boundary-5,
      ArrowRight:boundary+5,ArrowUp:boundary+5,Home:0,End:100}
    if(Object.hasOwn(values,e.key)){e.preventDefault();move(values[e.key])}
  }
  move(50)
  let x=0,y=0,z=1,frame=0,selected='',pan:Position|undefined
  const split=()=>mode.value!=='overlay'
  function paint(){
    frame=0
    const style=getComputedStyle(dlg)
    const colors=['--ok','--danger','--amber','--muted'].map((key,i)=>style.getPropertyValue(key).trim()||['#16835d','#c73545','#a86008',style.color][i])
    panes.forEach((canvas,i)=>{
      if(!split()&&i)return
      const w=canvas.clientWidth,h=canvas.clientHeight,r=Math.min(devicePixelRatio,2)
      const c=canvas.getContext('2d')
      if(!w||!h||!c)return
      canvas.width=Math.round(w*r);canvas.height=Math.round(h*r)
      c.scale(r,r)
      const nodes=split()?(i?right:left):overlay
      c.save();c.translate(w/2,h/2);c.scale(z,z);c.translate(-x,-y)
      const included=(id:string)=>!only.checked||state.get(id)!==3
      const line=(a:Position,b:Position)=>{c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);c.stroke()}
      c.lineWidth=1.5
      for(const [id,n] of nodes){
        if(!included(id))continue
        const p=point(n)
        c.strokeStyle=colors[state.get(id)!]
        for(const ref of n.participants||[]){
          const node=nodes.get(ref.entityId)
          if(node&&included(node.id))line(p,point(node))
        }
        const old=left.get(id)
        if(!split()&&old&&(old.x!==n.x||old.y!==n.y)){
          const from=point(old)
          c.beginPath();c.arc(from.x,from.y,7,0,Math.PI*2);c.stroke()
          c.setLineDash([6,4]);line(from,p);c.setLineDash([])
        }
      }
      let drawn=0
      for(const [id,n] of nodes){
        if(!included(id))continue
        const p=point(n),k=state.get(id)!
        if(Math.abs(p.x-x)>w/2/z+110||Math.abs(p.y-y)>h/2/z+50)continue
        c.save();c.translate(p.x,p.y);c.beginPath()
        if(k===1){c.globalAlpha=.68;c.setLineDash([6,4])}
        if(n.participants){
          c.moveTo(-98,0);c.lineTo(0,-42);c.lineTo(98,0);c.lineTo(0,42);c.closePath()
        }else c.rect(-89,-30,178,60)
        c.fillStyle=style.getPropertyValue('--panel').trim()||style.backgroundColor;c.fill()
        c.strokeStyle=colors[k];c.lineWidth=id===selected?6:2.5;c.stroke()
        if(id===selected&&pulse){
          c.save();c.globalAlpha=.22*pulse;c.lineWidth=6+14*pulse;c.stroke();c.restore()
        }
        c.fillStyle=style.color;c.font='14px system-ui';c.textAlign='center'
        c.fillText(marks[k]+' '+(n.name||id),0,5,n.participants?135:164)
        c.restore();drawn++
      }
      c.restore()
      canvas.dataset.drawn=String(drawn)
      if(split()){c.fillStyle=style.color;c.font='bold 14px system-ui';c.fillText(canvas.ariaLabel!,i&&mode.value==='wipe'?w-68:10,18)}
    })
  }
  function invalidate(){if(!frame)frame=requestAnimationFrame(paint)}
  let cancel:((settle?:boolean)=>void)|undefined,pulse=0,ready=false
  function interrupt(){cancel?.(false);pulse=0}
  function fit(id=''){
    interrupt()
    let l=Infinity,r=-Infinity,u=Infinity,b=-Infinity
    for(const nodes of [left,right])for(const [key,n] of nodes){
      if(id?key!==id:only.checked&&state.get(key)===3)continue
      const p=point(n)
      l=Math.min(l,p.x);r=Math.max(r,p.x);u=Math.min(u,p.y);b=Math.max(b,p.y)
    }
    selected=id
    if(position)position.textContent=(selected?String(changes.indexOf(selected)+1):'–')+' / '+changes.length
    if(l!==Infinity){
      const ax=x,ay=y,az=z,tx=(l+r)/2,ty=(u+b)/2
      const tz=Math.min(1.5,panes[0].clientWidth/(r-l+240),graph.clientHeight/(b-u+140))
      const render=(t:number)=>{
        const k=approach(t)
        x=ax+(tx-ax)*k;y=ay+(ty-ay)*k;z=az+(tz-az)*k
        pulse=id&&t<1?Math.sin(t*Math.PI):0
        invalidate()
      }
      const m=window.nkMotion
      if(ready&&m?.enabled('shared')&&m.enabled('camera')&&state.size<600)cancel=m.tween('camera',220,render,true)
      else render(1)
      ready=true
    }
    invalidate()
  }
  function zoom(factor:number,dx=0,dy=0){
    interrupt()
    const old=z
    z=Math.min(5,Math.max(.00001,z*factor))
    x+=dx*(1/old-1/z);y+=dy*(1/old-1/z);invalidate()
  }
  control('−',()=>zoom(.8));control('+',()=>zoom(1.25))
  control(t('Fit','Adatta','适应画面'),()=>fit())
  let position:HTMLOutputElement|undefined
  if(changes.length>1){
    const step=(delta:number)=>{
      const index=selected?changes.indexOf(selected):delta>0?-1:0
      fit(changes[(index+delta+changes.length)%changes.length])
    }
    control(t('Previous','Precedente','上一项'),()=>step(-1))
    position=el('output',tools)
    control(t('Next','Successiva','下一项'),()=>step(1))
  }
  function layout(){
    graph.classList.toggle('nk-wipe',mode.value==='wipe')
    handle.hidden=mode.value!=='wipe'
    panes[1].style.display=split()?'block':'none'
    panes[0].ariaLabel=split()?t('Before','Prima','之前'):title
    fit(selected)
  }
  mode.onchange=layout;only.onchange=()=>fit()
  for(const canvas of panes){
    canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?.85:1/.85,e.offsetX-canvas.clientWidth/2,e.offsetY-canvas.clientHeight/2)}
    canvas.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return
      interrupt()
      canvas.setPointerCapture(e.pointerId);pan={x:e.clientX,y:e.clientY}
    }
    canvas.onpointermove=e=>{
      if(!pan||!canvas.hasPointerCapture(e.pointerId))return
      x+=(pan.x-e.clientX)/z;y+=(pan.y-e.clientY)/z
      pan={x:e.clientX,y:e.clientY};invalidate()
    }
    canvas.onlostpointercapture=()=>{pan=undefined}
  }

  if(sem.byTool.er.length){
    const semInfo=el('small',erPane)
    semInfo.style.cssText='display:block;margin:6px 0 2px;opacity:.85'
    const erBreaking=sem.byTool.er.filter(c=>c.severity==='breaking').length
    semInfo.textContent=`${t('Semantic ER changes','Modifiche semantiche ER','ER 语义变更')}: ${sem.byTool.er.length}${erBreaking?` (${erBreaking} ${t('breaking','critiche','破坏性')})`:''}`
  }

  const list=el('ul',erPane)
  let count=0
  const more=el('button',erPane)
  more.type='button';more.className='btn';more.textContent=t('Show more','Mostra altro','显示更多')
  function page(){
    for(const id of changes.slice(count,count+60)){
      const a=left.get(id),b=right.get(id),k=state.get(id)!
      const row=el('li',list),focus=el('button',row)
      focus.type='button';focus.className='btn';focus.textContent=marks[k]+' '+labels[k]
      focus.onclick=()=>{fit(id);graph.scrollIntoView({block:'nearest'})}
      row.append(' '+[describe(a),describe(b)].filter(Boolean).join(' → '))
      if(a&&b&&(a.x!==b.x||a.y!==b.y))row.append(' · '+t('Moved','Spostato','移动')+' ('+a.x+', '+a.y+') → ('+b.x+', '+b.y+')')
    }
    count+=60;more.hidden=count>=changes.length
  }
  more.onclick=page;page()
  if(!changes.length&&!sem.byTool.er.length)el('p',erPane,t('No ER changes','Nessuna modifica ER','ER 图无变化'))

  function selectTab(tool:DiffTool){
    activeTab=tool
    for(const [k,btn] of tabButtons){
      btn.classList.toggle('btn--primary',k===tool)
      btn.setAttribute('aria-pressed',k===tool?'true':'false')
    }
    erPane.hidden=tool!=='er'
    semanticPane.hidden=tool==='er'
    if(tool!=='er'){
      renderSemanticPane(
        semanticPane,
        sem.byTool[tool],
        t(`No ${toolNames[tool]} changes`,`Nessuna modifica ${toolNames[tool]}`,`${toolNames[tool]} 无变化`),
        t
      )
    }else if(overlay.size){
      layout()
    }
  }

  if(hasOtherTools){
    for(const tool of ['er','translater','noer','ra'] as const){
      const n=sem.counts.byTool[tool]
      const btn=el('button',tabRow,`${toolNames[tool]} (${n})`)
      btn.type='button'
      btn.className='btn btn--sm'
      btn.dataset.compareTool=tool
      btn.onclick=()=>selectTab(tool)
      tabButtons.set(tool,btn)
    }
    const firstWithChanges=(['er','translater','noer','ra'] as const).find(k=>sem.counts.byTool[k]>0)||'er'
    activeTab=overlay.size?'er':firstWithChanges
  }

  const resize=new ResizeObserver(()=>{if(activeTab==='er'&&overlay.size)fit(selected)})
  dlg.onclose=()=>{interrupt();resize.disconnect();cancelAnimationFrame(frame);dlg.remove()}
  document.body.append(dlg);showDialog(dlg)
  if(overlay.size){layout();resize.observe(graph);cancelAnimationFrame(frame);paint()}
  else{graph.style.display='none';tools.style.display='none'}
  if(hasOtherTools)selectTab(activeTab)
}

export function compareProjectSnapshots(beforeData:ProjectData,afterData:ProjectData,title:string,t:Translate){
  compareDiagram(beforeData,afterData,title,t)
}
