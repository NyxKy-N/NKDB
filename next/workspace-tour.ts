import {allows} from './surface-effect'
import {springClose} from './container-motion'
import type {Translate} from './projects'

const storageKey='nkdb:workspace-tour:1'
let dismissed=false,requested=false
export function replayTour(){requested=true}
let release: (()=>void)|undefined

/** Called after navigation, never by speculative landing-page preloading. */
export function workspaceTour(t:Translate,replay=false){
  release?.()
  if(location.hash!=='#/tools/projects')return
  replay=replay||requested
  requested=false
  if(!replay){
    if(dismissed)return
    try{if(localStorage.getItem(storageKey)==='done')return}catch{}
  }
  const steps=[
    ['[data-do=new]',t('Your first project','Il tuo primo progetto','创建第一个项目'),
      t('Name a new project here, or choose Import to open a saved file.','Dai un nome al progetto oppure scegli Importa per aprire un file esistente.','点击「新建项目」并命名。已有项目文件时，选择旁边的「导入」。')],
    ['.nk-workspace-bar button',t('Workspaces','Workspace','工作区'),
      t('Group projects here. Each workspace has its own auto-save setting.','Raggruppa i progetti. Ogni workspace ha il proprio salvataggio automatico.','在这里分组管理项目，每个工作区单独设置自动保存。')],
    ['.ws-shell aside a[href="#/tools/er"]',t('Four tools, one project','Quattro strumenti, un progetto','在同一项目中切换工具'),
      t('Model in designER, build tables in translatER, design documents in noER and draw query trees in designQT.','Disegna in designER, crea tabelle in translatER, documenti in noER e alberi di interrogazione in designQT.','designER 绘制 ER 图，translatER 建关系表，noER 设计文档，designQT 绘制查询树。')],
    ['#nk-save',t('Keep a version','Salva una versione','保存与恢复'),
      t('Save a new project once to enable auto-save. Open Save history on the project card to compare or restore it.','Salva un nuovo progetto prima di usare il salvataggio automatico. Nella scheda apri Cronologia salvataggi per confrontarla o ripristinarla.','首次保存后，项目才会跟随工作区自动保存。展开项目卡片上的「保存历史」，可以比对或恢复。')],
    ['.nk-project-actions .ws-fold summary',t('Take a copy with you','Porta con te una copia','导出一份备份'),
      t('Export project downloads a file you can import on another device. Replay this tour in Settings under How to use.','Esporta progetto salva un file da importare su un altro dispositivo. Ritrovi il percorso in Impostazioni, Guida all’uso.','选择「导出项目」，把文件带到其他设备上导入。设置中的「使用指南」可以重新播放本教学。')]
  ]
  const events=new AbortController()
  const {signal}=events
  const panel=document.createElement('section')
  panel.className='nk-workspace-tour'
  panel.dataset.i18nSkip=''
  panel.setAttribute('role','dialog')
  panel.setAttribute('aria-labelledby','nk-workspace-tour-heading')
  const ring=document.createElement('div')
  ring.className='nk-workspace-tour-target'
  ring.setAttribute('aria-hidden','true')
  const body=document.createElement('div')
  body.className='nk-tour-body'
  panel.append(body)
  body.innerHTML='<div><small></small><button type="button"></button></div><div aria-live="polite" aria-atomic="true"><h2 id="nk-workspace-tour-heading"></h2><p></p></div><footer><button type="button"></button><button type="button"></button></footer>'
  const [skip,back,next]=panel.querySelectorAll('button')
  skip.textContent=t('Skip','Salta','跳过')
  back.textContent=t('Back','Indietro','上一步')
  let index=0,frame=0,target:HTMLElement|null=null
  type Pose={x:number,y:number,w:number,h:number,r:number,depth:number}
  let card:Pose|undefined,halo:Pose|undefined,flight:((settle?:boolean)=>void)|undefined
  let outgoing:HTMLElement|undefined, goal:Pose|undefined
  const reduce=matchMedia('(prefers-reduced-motion: reduce)')
  const motion=()=>!reduce.matches&&!document.hidden&&document.documentElement.dataset.roomStatic!=='1'&&
    (window.nkMotion?.enabled('teaching')??true)
  const px=(v:number)=>Math.round(v*100)/100+'px'
  function paint(node:HTMLElement,p:Pose){
    const css=node.style
    css.transform='translate3d('+px(p.x)+','+px(p.y)+',0)'
    css.width=px(p.w);css.height=px(p.h);css.borderRadius=px(p.r)
    if(node===panel)css.setProperty('--tour-depth',px(p.depth))
  }
  function between(a:Pose,b:Pose,t:number):Pose{
    const ease=(x:number)=>x*x*(3-2*x)
    const f=ease(t),g=ease(Math.max(0,Math.min(1,(t-.08)/.84)))
    return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,w:a.w+(b.w-a.w)*g,h:a.h+(b.h-a.h)*g,
      r:a.r+(b.r-a.r)*g,depth:a.depth+(b.depth-a.depth)*g}
  }
  let destination:Pose|undefined
  function place(change=false){
    frame=0
    if(!target?.isConnected){stop();return}
    const pad=12,w=Math.min(innerWidth-2*pad,Math.round(292+Math.min(105,steps[index][2].length*.64)+(index?10:0)))
    if(body.style.width!==px(w-2))body.style.width=px(w-2)
    const r=target.getBoundingClientRect()
    const h=Math.min(innerHeight-2*pad,body.offsetHeight+2)
    const fit=(n:number,max:number)=>Math.max(pad,Math.min(max-pad,n))
    const x=fit(r.left+r.width/2-w/2,innerWidth-w)
    let y=fit(r.bottom+pad+h<=innerHeight-pad?r.bottom+pad:r.top-h-pad,innerHeight-h)
    if(y<r.bottom&&y+h>r.top&&r.top+r.height/2<innerHeight/2)y=fit(r.bottom+pad,innerHeight-h)
    const dest={x,y,w,h,r:22+(w-290)*.035,depth:10+h*.022}
    const focus={x:r.left-4,y:r.top-4,w:r.width+8,h:r.height+8,r:(parseFloat(getComputedStyle(target).borderRadius)||6)+4,depth:0}
    goal=focus
    destination=dest
    if(!change&&flight&&motion())return
    const a=card,b=halo
    const duration=motion()&&a&&b&&change?Math.min(630,350+Math.hypot(a.x-x,a.y-y)*.38):0
    flight?.(false)
    function settle(){
      paint(panel,card=destination!);paint(ring,halo=goal!)
      outgoing?.remove();outgoing=undefined
      body.style.opacity='';body.style.transform=''
      panel.removeAttribute('data-moving')
      flight=undefined
    }
    if(!duration||!a||!b){settle();return}
    panel.dataset.moving=''
    const oldAlpha=Number(outgoing?.style.opacity||1)
    const oldOffset=parseFloat(outgoing?.style.transform.slice(11)||'0')||0
    function advance(t:number){
      if(t>=1||!motion()){settle();return}
      paint(panel,card=between(a!,destination!,t));paint(ring,halo=between(b!,goal!,t))
      if(outgoing){
        const old=Math.min(1,t/.23)
        outgoing.style.opacity=String(oldAlpha*(1-old))
        outgoing.style.transform='translateY('+px(oldOffset-(6+oldOffset)*old)+')'
      }
      const f=Math.max(0,Math.min(1,(t-.28)/.56))
      body.style.opacity=String(f);body.style.transform='translateY('+px(8*(1-f))+')'
    }
    flight=window.nkMotion!.tween('teaching',duration,advance,true)
  }
  function position(){
    if(!exiting&&!frame)frame=requestAnimationFrame(()=>place())
  }
  const observer=new ResizeObserver(position)
  let timer=0
  const content=new MutationObserver(start)
  function stop(){
    if(signal.aborted)return
    clearTimeout(timer)
    content.disconnect()
    events.abort()
    observer.disconnect()
    cancelAnimationFrame(frame)
    flight?.(false)
    ring.remove()
    panel.remove()
    release=undefined
  }
  let exiting=false
  function finish(){
    if(exiting)return
    exiting=true
    const focused=panel.contains(document.activeElement)
    dismissed=true
    try{localStorage.setItem(storageKey,'done')}catch{}
    const m=window.nkMotion
    if(m&&motion()&&allows('teaching')){
      flight?.(false)
      cancelAnimationFrame(frame)
      observer.disconnect()
      panel.inert=true
      const a=panel.getBoundingClientRect(),b=ring.getBoundingClientRect()
      const dx=b.x+b.width/2-a.x-a.width/2,dy=b.y+b.height/2-a.y-a.height/2
      const k=10/Math.max(10,Math.hypot(dx,dy))
      const fades=[ring,panel].map(el=>m.track(el.animate([{},{
        opacity:0,scale:el===ring?'.92':'.96',translate:el===panel?dx*k+'px '+dy*k+'px':'0 0'
      }],{duration:m.ms(165),easing:springClose,fill:'forwards'})))
      Promise.allSettled(fades.map(a=>a.finished)).then(stop)
    }else stop()
    if(focused)target?.focus({preventScroll:true})
  }
  function step(n:number){
    if(exiting)return
    if(n===steps.length){finish();return}
    const onBack=document.activeElement===back
    index=n
    cancelAnimationFrame(frame)
    panel.scrollTop=0
    if(card&&motion()){
      if(!outgoing||Number(body.style.opacity||1)>.45){
        outgoing?.remove()
        outgoing=body.cloneNode(true) as HTMLElement
        outgoing.classList.add('nk-tour-old')
        outgoing.inert=true
        outgoing.setAttribute('aria-hidden','true')
        outgoing.querySelector('[id]')?.removeAttribute('id')
        panel.append(outgoing)
      }
    }
    const [selector,title,copy]=steps[index]
    target=document.querySelector<HTMLElement>(selector)
    if(!target){stop();return}
    observer.disconnect()
    observer.observe(body)
    observer.observe(target)
    if(target.parentElement)observer.observe(target.parentElement)
    // Calling scrollIntoView even on a visible first target can scroll the
    // outer preview all the way to its preloaded workspace iframe.
    const box=target.getBoundingClientRect()
    if(card||box.top<0||box.left<0||box.right>innerWidth||box.bottom>innerHeight){
      target.scrollIntoView({block:'nearest',inline:'nearest',behavior:card&&motion()?'smooth':'instant'})
    }
    body.querySelector('small')!.textContent=t('Quick start','Guida rapida','新手教学')+'   '+(index+1)+' / '+steps.length
    body.querySelector('h2')!.textContent=title
    body.querySelector('p')!.textContent=copy
    back.hidden=!index
    next.textContent=index===steps.length-1?t('Done','Fine','完成'):t('Next','Avanti','下一步')
    place(true)
    if(!index&&(replay||onBack))next.focus({preventScroll:true})
  }
  skip.onclick=finish
  next.onclick=()=>step(index+1)
  back.onclick=()=>step(index-1)
  release=stop
  function start(){
    if(location.hash!=='#/tools/projects'||document.querySelector('.modal,dialog[open],#nk-landing')){stop();return}
    if(!document.querySelector('.nk-project-actions')){
      const view=document.getElementById('view')
      if(view)content.observe(view,{childList:true,subtree:true})
      return
    }
    content.disconnect()
    document.body.append(ring,panel)
    step(0)
    document.addEventListener('visibilitychange',position,{signal})
    reduce.addEventListener('change',position,{signal})
    window.addEventListener('resize',position,{signal})
    document.addEventListener('transitionend',e=>{
      if(e.target instanceof HTMLElement&&target&&e.target.contains(target))position()
    },{signal})
    document.addEventListener('scroll',position,{capture:true,passive:true,signal})
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape'){e.preventDefault();finish()}
      else if(panel.contains(e.target as Node)){
        if(e.key==='ArrowRight')step(index+1)
        if(e.key==='ArrowLeft'&&index)step(index-1)
      }
    },{signal,capture:true})
  }
  timer=window.setTimeout(start,replay?0:520)
  document.addEventListener('pointerdown',e=>{
    if(!panel.contains(e.target as Node)){
      if(panel.isConnected)finish()
      else stop()
    }
  },{signal,capture:true})
  window.nkMotion?.signal()?.addEventListener('abort',stop,{signal})
  window.addEventListener('hashchange',stop,{signal,once:true})
  window.addEventListener('pagehide',stop,{signal,once:true})
}
