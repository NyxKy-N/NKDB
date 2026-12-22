import {allows,effect} from './surface-effect'
import type {Translate} from './projects'

// The landing posters as a small, resolution-independent deck. No second WebGL scene.
export function aboutDeck(){
  const rings=Array.from({length:34},(_,i)=>
    '<ellipse cx="0" cy="-26" rx="79" ry="43" transform="rotate('+i*360/34+')"/>').join('')
  const stack=Array.from({length:13},(_,i)=>
    '<ellipse rx="77" ry="33" cy="'+(i*9-54)+'" fill="url(#nk-copper)" stroke="#ff9f85"/>').join('')
  return `<div class="about-model" aria-hidden="true">
    <div class="model-base"><span>NK.DB</span><strong>ER</strong>translatER</div>
    <div class="model-back"><span>NK.DB</span><svg viewBox="-110 -110 220 220">
      <defs><linearGradient id="nk-copper"><stop stop-color="#15131a"/><stop offset=".44" stop-color="#ff693e"/><stop offset="1" stop-color="#38182a"/></linearGradient></defs>
      <g transform="rotate(32)">${stack}</g></svg>noER</div>
    <div class="model-lid"><span>NK.DB</span><svg viewBox="-110 -110 220 220" fill="none" stroke="currentColor" stroke-width="1.7">${rings}</svg>designER</div>
  </div>`
}

export function story(t:Translate){
  const tools=[
    ['er','designER',t('Connect entities','Collega entità','连接实体'),'<rect x="14" y="23" width="57" height="34" rx="6"/><path d="M71 40h29m60 0h29M100 40l30-23 30 23-30 23z"/><rect x="189" y="23" width="57" height="34" rx="6"/>'],
    ['translater','translatER',t('Map tables and keys','Definisci tabelle e chiavi','映射表和键'),'<path d="M31 9h70v62H31zM31 25h70M31 43h70M49 25v46M159 9h70v62h-70zM159 25h70M159 43h70M177 25v46M101 34h29v19h29"/><circle cx="130" cy="34" r="4"/>'],
    ['noer','noER',t('Nest documents','Annida documenti','嵌套文档'),'<path d="M67 8H50v64h17M193 8h17v64h-17M80 20h40m-30 0v34h16M125 54h52M125 37h30"/><circle cx="111" cy="54" r="5"/>'],
    ['ra','designQT',t('Trace a query','Segui una query','追踪查询路径'),'<path d="M130 28v13H65v11m65-11h65v11"/><circle cx="130" cy="16" r="12"/><rect x="39" y="52" width="52" height="21" rx="5"/><rect x="169" y="52" width="52" height="21" rx="5"/>']
  ]
  const principles=[
    [t('Local first','Prima in locale','本地优先'),t('Start offline. Your drafts and version history stay on this device.','Lavora offline. Bozze e cronologia restano sul dispositivo.','可以离线开始。草稿和版本记录保存在这台设备上。')],
    [t('Your storage','Il tuo archivio','自主存储'),t('Link a workspace to WebDAV or a private server you control.','Collega uno spazio di lavoro a WebDAV o al tuo server privato.','将工作区连接到 WebDAV 或你管理的私人服务器。')],
    [t('Peer to peer','Tra pari','点对点协作'),t('Share a room link and edit the same model together, each in your own view.','Condividi il link della stanza e modifica lo stesso modello con viste indipendenti.','用房间链接共同编辑同一模型，每个人都能独立调整视图。')],
    [t('Motion with purpose','Movimento utile','动效服务于操作'),t('Follow a change from one view to the next. In a shared room, motion pauses.','Segui le modifiche da una vista all’altra. Nelle stanze condivise le animazioni si fermano.','在视图切换中看清变化。进入协作房间时，动效自动暂停。')]
  ]
  return '<section class="nk-tools-story">'+tools.map(([key,name,line,art],i)=>
    '<a href="#/tools/'+key+'"><small>0'+(i+1)+'</small><svg aria-hidden="true" viewBox="0 0 260 80">'+art+'</svg><strong>'+name+'</strong><span>'+line+'</span></a>').join('')+
    '</section><section class="nk-principles"><h2>'+t('How it works','Come funziona','工作原理')+'</h2><div>'+
    principles.map(([title,text],i)=>'<article><small>0'+(i+1)+'</small><h3>'+title+'</h3><p>'+text+'</p></article>').join('')+'</div></section>'
}

let session:AbortController|undefined
export function infoMotion(view:HTMLElement,route?:AbortSignal){
  session?.abort()
  if(!route||route.aborted)return
  const owner=session=new AbortController(),signal=owner.signal
  route.addEventListener('abort',()=>owner.abort(),{once:true,signal})
  const meter=document.createElement('i')
  meter.className='nk-reading';meter.ariaHidden='true'
  document.body.append(meter)
  let frame=0,current:Element|undefined,last:HTMLElement|undefined
  const hero=view.querySelector<HTMLElement>('.about-hero')
  const model=hero?.querySelector<HTMLElement>('.about-model')
  const chapters=view.querySelector<HTMLElement>('.nk-principles')
  const title=chapters?.querySelector('h2')
  const deck=model?.querySelectorAll<HTMLElement>(':scope > div')
  const ease='cubic-bezier(.2,.72,.2,1)'
  if(hero&&allows('page')){
    const parts=hero.querySelectorAll('.about-label,.about-title,.about-lead,.about-actions')
    parts.forEach((el,i)=>{
      const start={opacity:0,translate:'0 14px'}
      effect(el,'page',[start,{...start,offset:.06*i},{opacity:1,translate:'none'}],420+i*42,ease)
    })
    // Individual translate/rotate leave transform free for live scroll and pointer input.
    deck?.forEach((el,i)=>{
      const start={opacity:0,translate:['34% 9%','-34% 9%','0 12%'][i],rotate:'0deg'}
      effect(el,'page',[start,{...start,offset:i*.065},{opacity:1,translate:'none',rotate:['-18deg','17deg','-3deg'][i]}],580+i*46,ease)
    })
  }
  let px=0,py=0,aimX=0,aimY=0,lastTime=0,previous=''
  const clamp=(n:number)=>Math.max(0,Math.min(1,n))
  function paint(now:number){
    frame=0
    const ratio=scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight)
    const active=allows('decoration')
    const parallax=!!hero&&allows('parallax')
    const bounds=parallax&&innerWidth>640?chapters?.getBoundingClientRect():null
    const wide=innerWidth>=840
    const offset=wide?scrollY:innerHeight*.65-(parallax?model?.getBoundingClientRect().top??0:0)
    const progress=parallax?clamp(offset/Math.max(360,innerHeight*.78)):0
    meter.style.transform='scaleX('+clamp(ratio)+')'
    meter.hidden=!active
    if(!active||!allows('hover'))clear()
    if(hero){
      if(!active||!parallax||!allows('hover'))aimX=aimY=px=py=0
      // Only pointer movement has inertia. Scroll position always maps directly to the pose.
      const dt=lastTime?Math.min(50,now-lastTime):16
      const follow=1-Math.exp(-dt/(window.nkMotion?.ms(72)||72))
      px+=(aimX-px)*follow
      py+=(aimY-py)*follow
      if(Math.abs(aimX-px)+Math.abs(aimY-py)>.002){lastTime=now;queue()}
      else{lastTime=0;px=aimX;py=aimY}
      const pose=[progress,px,py,wide,parallax].join(',')
      if(deck&&pose!==previous){
        previous=pose
        const p=progress*(wide?1:.52)
        const transforms=[
          'translate('+(-6*p-3*px)+'%,'+(8*p-3*py)+'%) rotate('+(-6*p-px)+'deg)',
          'translate('+(5*p-1.6*px)+'%,'+(-4*p-1.6*py)+'%) rotate('+(7*p-px)+'deg)',
          'perspective(950px) translate('+(3.4*px)+'%,'+(-12*p+3.4*py)+'%) rotateX('+(-5*py)+'deg) rotateY('+(6*px)+'deg) rotate('+(5*p+px)+'deg)'
        ]
        deck.forEach((card,i)=>card.style.transform=parallax?transforms[i]:'')
      }
      if(title){
        const position=bounds?'translateY('+Math.max(-24,Math.min(24,(bounds.top-innerHeight*.22)*.07))+'px)':''
        if(title.style.transform!==position)title.style.transform=position
      }
    }
    else{
      const rows=view.querySelectorAll('.release-list [data-version]')
      let node:Element|undefined
      for(const row of rows)if(row.getBoundingClientRect().bottom>=innerHeight*.24){node=row;break}
      if(node!==current){
        current?.removeAttribute('data-reading')
        current=node
        node?.setAttribute('data-reading','')
      }
    }
  }
  function queue(){if(!frame&&!signal.aborted&&!document.hidden)frame=requestAnimationFrame(paint)}
  const observer=new ResizeObserver(queue)
  observer.observe(view)
  if(view.firstElementChild)observer.observe(view.firstElementChild)
  if(chapters)observer.observe(chapters)
  for(const name of ['scroll','resize','nk:motion','nk:room-motion','nk:performance'])window.addEventListener(name,queue,{passive:true,signal})
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden){queue();return}
    cancelAnimationFrame(frame)
    frame=lastTime=aimX=aimY=px=py=0
    clear()
  },{signal})
  const reveal=new IntersectionObserver(entries=>{
    let order=0
    for(const entry of entries)if(entry.isIntersecting){
      reveal.unobserve(entry.target)
      const delay=Math.min(3,order++)*.09
      const start={opacity:.38,translate:'0 22px'}
      effect(entry.target,'decoration',[start,{...start,offset:delay},{opacity:1,translate:'none'}],420+delay*480,ease)
    }
  },{rootMargin:'0px 0px -3%'})
  for(const el of view.querySelectorAll('.nk-principles article,.nk-tools-story a,.about-card'))reveal.observe(el)
  hero?.addEventListener('pointermove',e=>{
    if(e.pointerType!=='mouse'||!allows('hover')||!allows('parallax')||!allows('decoration'))return
    aimX=2*clamp(e.clientX/innerWidth)-1
    aimY=2*clamp(e.clientY/innerHeight)-1
    queue()
  },{passive:true,signal})
  const settle=()=>{aimX=aimY=0;queue()}
  hero?.addEventListener('pointerleave',settle,{signal})
  window.addEventListener('blur',()=>{clear();settle()},{signal})
  window.addEventListener('scroll',clear,{signal,passive:true})
  let pointerFrame=0,x=0,y=0
  function reflectPointer(){
    pointerFrame=0
    if(!last)return
    if(!last.isConnected||!allows('hover')||!allows('decoration'))return clear()
    const b=last.getBoundingClientRect()
    if(!b.width||!b.height)return clear()
    if(!last.hasAttribute('data-shine'))last.dataset.shine=''
    last.style.setProperty('--px',x-b.x+'px')
    last.style.setProperty('--py',y-b.y+'px')
    const dx=clamp((x-b.x)/b.width)-.5
    const dy=clamp((y-b.y)/b.height)-.5
    last.style.setProperty('--mx',dx*8+'px')
    last.style.setProperty('--my',dy*8+'px')
    last.style.setProperty('--tilt-x',-dy*7+'deg')
    last.style.setProperty('--tilt-y',dx*8+'deg')
  }
  function clear(){
    if(!last&&!pointerFrame)return
    cancelAnimationFrame(pointerFrame)
    pointerFrame=0
    last?.removeAttribute('data-shine')
    for(const key of ['--mx','--my','--tilt-x','--tilt-y','--px','--py'])last?.style.removeProperty(key)
    last=undefined
  }
  view.addEventListener('pointermove',e=>{
    const item=e.target instanceof Element?e.target.closest<HTMLElement>('.nk-tools-story a,.about-actions a'):null
    if(item!==last)clear()
    if(!item||e.pointerType!=='mouse'||!allows('hover')||!allows('decoration'))return
    last=item;x=e.clientX;y=e.clientY
    if(!pointerFrame)pointerFrame=requestAnimationFrame(reflectPointer)
  },{passive:true,signal})
  view.addEventListener('pointerleave',clear,{signal})
  signal.addEventListener('abort',()=>{cancelAnimationFrame(frame);clear();meter.remove();observer.disconnect();reveal.disconnect()},{once:true})
  queue()
}
