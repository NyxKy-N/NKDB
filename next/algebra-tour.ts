import type {Translate} from './projects'
type Node={id:string,kind:string,name:string,cols:string,pred:string,cond:string,children:Node[]}
type Labels=Record<string,{sym:string,label:string}>
// Post-order traversal reads the live query, never replaces an expression
// and never pretends that the tree contains rows from a running database.
export function algebraTour(root:HTMLElement,tree:()=>Node,kinds:Labels,t:Translate){
  const toolbar=root.querySelector<HTMLElement>('.tool-bar')!
  const start=document.createElement('button')
  start.type='button'
  start.className='btn btn--sm'
  start.dataset.tour='start'
  start.textContent=t('Walk through tree','Esplora albero','分步看查询树')
  toolbar.append(start)
  const controls=document.createElement('section')
  controls.dataset.i18nSkip=''
  controls.className='nk-tour'
  controls.hidden=true
  controls.ariaLabel=start.textContent
  const label=document.createElement('output')
  label.setAttribute('aria-live','polite')
  controls.append(label)
  const buttons=document.createElement('div')
  controls.append(buttons)
  root.append(controls)
  // Clicks in the lesson are not blank canvas clicks.
  for(const el of [start,controls])el.addEventListener('click',e=>e.stopPropagation())
  const marker=document.createElement('div')
  marker.ariaHidden='true'
  marker.className='nk-tour-marker'
  function button(id:string,name:string,run:()=>void){
    const el=document.createElement('button')
    el.dataset.tour=id
    el.type='button'
    el.textContent=name
    el.className='btn btn--sm'
    el.onclick=run
    buttons.append(el)
    return el
  }
  let timer=0,index=0,steps:Node[]=[],running=false
  const back=button('back',t('Back','Indietro','上一步'),()=>show(index-1))
  const play=button('play','',()=>{running=!running;show(index)})
  const next=button('next',t('Next','Avanti','下一步'),()=>show(index+1))
  const speed=document.createElement('select')
  speed.ariaLabel=t('Speed','Velocità','速度')
  for(const s of [.5,1,1.5,2])speed.add(new Option(s+'×',String(s)))
  speed.value='1'
  speed.onchange=()=>show(index)
  buttons.append(speed)
  button('close',t('Close','Chiudi','关闭'),close)
  function close(){
    running=false
    clearTimeout(timer)
    controls.hidden=true
    steps=[]
    marker.remove()
  }
  function show(n:number){
    clearTimeout(timer)
    if(!root.isConnected||!steps.length||document.hidden)return close()
    index=Math.min(Math.max(0,n),steps.length-1)
    const item=steps[index],def=kinds[item.kind]
    const node=root.querySelector<HTMLElement>('#raNodes [data-node="'+CSS.escape(item.id)+'"]')
    if(!node||!def)return close()
    const detail=item.kind==='select'?t('Filter rows','Filtra righe','筛选行')+' · '+item.pred:
      item.kind==='project'?t('Choose columns','Scegli colonne','选择列')+' · '+item.cols:
      item.kind==='join'?t('Join matching rows','Unisci righe corrispondenti','连接匹配行')+' · '+item.cond:
      item.kind==='relation'?item.name:def.sym
    label.textContent=(index+1)+' / '+steps.length+'   '+def.sym+'   '+detail
    marker.style.left=node.style.left
    marker.style.top=node.style.top
    marker.style.width=node.offsetWidth+'px'
    marker.style.height=node.offsetHeight+'px'
    root.querySelector('#raWorld')!.append(marker)
    window.nkMotion?.enter(marker,'lesson')
    back.disabled=index===0
    next.disabled=index===steps.length-1
    if(next.disabled)running=false
    play.textContent=running?t('Pause','Pausa','暂停'):next.disabled?t('Replay','Ripeti','重播'):t('Play','Avvia','播放')
    if(running)timer=window.setTimeout(()=>show(index+1),1800/Number(speed.value))
  }
  play.onclick=()=>{running=!running;show(next.disabled?0:index)}
  function reset(){
    close()
    start.disabled=tree().kind==='slot'
  }
  start.onclick=()=>{
    if(!controls.hidden)return close()
    const visit=(node:Node)=>{for(const child of node.children)visit(child);if(node.kind!=='slot')steps.push(node)}
    visit(tree())
    controls.hidden=false
    show(0)
    window.nkMotion?.enter(controls,'lesson')
  }
  const abort=new AbortController()
  for(const name of ['hashchange','pagehide'])window.addEventListener(name,close,{signal:abort.signal})
  document.addEventListener('visibilitychange',close,{signal:abort.signal})
  root.addEventListener('keydown',e=>{if(e.key==='Escape')close()},{signal:abort.signal})
  root.addEventListener('pointerdown',e=>{if((e.target as Element).closest('#raCanvas'))close()},{signal:abort.signal})
  return {reset,destroy(){close();abort.abort();controls.remove();start.remove()}}
}
