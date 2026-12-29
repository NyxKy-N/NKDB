import {allows} from './surface-effect'
import {springClose} from './container-motion'
import type {Translate} from './projects'

declare const __EXAM__:boolean,DEEPDB_VERSION:string
type Pose={x:number,y:number,w:number,h:number,r:number,depth:number}
type Tip={x:number,y:number,angle:number}
type Transfer={panel:HTMLElement,ring:HTMLElement,pointer:HTMLElement,body:HTMLElement,card:Pose,halo:Pose,tip:Tip,from:number}
let transfer:Transfer|undefined
let waiting:AbortController|undefined
function discard(){
  waiting?.abort()
  waiting=undefined
  if(!transfer)return
  transfer.panel.remove()
  transfer.ring.remove()
  transfer.pointer.remove()
  transfer=undefined
}
let journey=-1
const storageKey='nkdb:workspace-tour:1'
let dismissed=false,requested=false
export function replayTour(){requested=true}
let release: (()=>void)|undefined

/** Called after navigation, never by speculative landing-page preloading. */
export function workspaceTour(t:Translate,replay=false){
  release?.()
  const pages=[
    ['#/tools/projects','[data-do=new]',t('Your first project','Il tuo primo progetto','创建第一个项目'),t('Start with New project, import a file, or open a card to continue on this device.','Crea un progetto, importa un file o apri una scheda per riprendere il lavoro locale.','点击「新建项目」开始设计，导入已有文件，或打开下方卡片继续本地工作。')],
    ['#/tools/projects','[data-do=import]',t('Import a project','Importa un progetto','导入项目'),t('Choose a saved project file here to continue work on this device.','Scegli un file di progetto salvato per continuare su questo dispositivo.','已有项目文件？点击「导入」选择文件，在这台设备上继续编辑。')],
    ['#/tools/projects','.nk-project-menu summary',t('Project menu','Menu del progetto','项目菜单'),__EXAM__?t('Open the menu to change language or settings.','Apri il menu per cambiare lingua o impostazioni.','打开菜单可以切换语言或修改设置。'):t('Open Menu and choose Account to sign in. Next takes you to the sign-in page.','Apri Menu e scegli Account per accedere. Avanti mostra la pagina di accesso.','打开菜单，选择「账号」即可登录。点击下一步可直接查看登录页。')],
    ...(__EXAM__?[]:[
      ['#/login','.nk-account .nk-providers,.nk-account a[href="#/account"]',t('Connect your account','Collega il tuo account','连接账号'),t('Choose Google or GitHub to sign in. You can also keep working offline.','Accedi con Google o GitHub oppure continua offline.','选择 Google 或 GitHub 登录，也可以继续离线使用。')],
      ['#/login','.nk-login-layout .nk-offline,.nk-account a[href="#/devices"]',t('Work offline','Lavora offline','离线使用'),t('Keep editing locally. You can connect devices later from Account.','Continua a lavorare in locale. Puoi collegare i dispositivi più tardi da Account.','项目可以保存在本机。以后可从账号页连接设备。')]
    ]),
    ['#/tools/er','[data-act=add-entity]',t('Add an entity','Aggiungi un’entità','添加实体'),t('Use Entity for a thing you want to describe, such as a student or course.','Usa Entità per rappresentare uno studente o un corso.','点击「实体」创建一个建模对象，例如学生或课程。')],
    ['#/tools/er','[data-act=add-attr-sel]',t('Add an attribute','Aggiungi un attributo','添加属性'),t('Select an entity first. Use Attribute to add details like student ID or name.','Seleziona un’entità e aggiungi attributi come matricola o nome.','先选中实体，再点击「属性」添加学号、姓名等信息。')],
    ['#/tools/er','[data-act=add-rel]',t('Connect entities','Collega entità','建立关系'),t('Add a relationship such as enrolment, then choose its participating entities.','Crea una relazione come Iscrizione e scegli le entità partecipanti.','点击「关系」创建选课关系，再指定学生、课程等参与实体。')],
    ['#/tools/translater','[data-tr=add-table]',t('Create a table','Crea una tabella','创建关系表'),t('Add a table here, then define columns and mark its primary key.','Aggiungi una tabella, definisci le colonne e indica la chiave primaria.','点击「表」添加关系表，再填写列名并标记主键。')],
    ...(__EXAM__?[]:[['#/tools/translater','[data-tr=done]',t('Check your schema','Verifica lo schema','检查关系模式'),t('Review the schema for missing keys and invalid references before exporting.','Verifica chiavi e riferimenti prima di esportare.','点击「检查模式」，在导出前核对主键和外键引用。')]]),
    ['#/tools/noer','[data-act=add-col]',t('Create a collection','Crea una collezione','创建集合'),t('Add a collection of similar documents, then define the fields each document holds.','Aggiungi una collezione di documenti simili e definisci i campi.','点击「集合」存放同类文档，再为文档添加字段。')],
    ['#/tools/noer','[data-act=ref-mode]',t('Reference a collection','Collega una collezione','引用其他集合'),t('Switch on reference mode to link collections instead of duplicating a document.','Attiva i riferimenti per collegare collezioni senza duplicare documenti.','点击「引用」进入引用模式，连接不同集合，避免重复保存同一份文档。')],
    ['#/tools/ra','[data-kind=relation],[data-quick-op=relation]',t('Choose a relation','Scegli una relazione','添加基表'),t('Fill an empty slot in the query tree with a relation, then enter its table name.','Inserisci una relazione in uno spazio vuoto dell’albero e indica la tabella.','点击「关系」在查询树的空位放入基表，再填写表名。')],
    ['#/tools/ra','[data-kind=select],[data-quick-op=select]',t('Filter rows','Filtra le righe','筛选行'),t('Selection keeps rows that satisfy a condition, such as score ≥ 60.','La selezione conserva le righe che soddisfano una condizione, come voto ≥ 60.','用「选择」添加筛选条件，例如成绩 ≥ 60，只保留满足条件的行。')],
    ['#/tools/ra','[data-kind=project],[data-quick-op=project]',t('Choose columns','Scegli le colonne','选择输出列'),t('Projection keeps just the columns you need, such as student ID and name.','La proiezione conserva solo le colonne richieste, come matricola e nome.','用「投影」指定结果中需要的列，例如只保留学号和姓名。')]
  ]
  const routes=[...new Set(pages.map(page=>page[0]))]
  const labels=[t('Projects','Progetti','项目中心'),...(__EXAM__?[]:[t('Sign in','Accedi','登录')]),'designER','translatER','noER','designQT']
  if(replay||requested){discard();journey=0}
  if(!__EXAM__&&pages[journey]?.[0]==='#/login'&&location.hash==='#/account'){
    // The account guard may immediately redirect an anonymous visitor to sign in.
    if(document.querySelector('.nk-account[data-page=account]'))journey=-1
    return
  }
  if(journey>=0&&pages[journey]?.[0]!==location.hash){discard();journey=-1}
  replay=replay||requested||journey>=0
  requested=false
  if(!replay){
    if(location.hash!=='#/tools/projects'||dismissed)return
    try{if(localStorage.getItem(storageKey)==='done')return}catch{}
    journey=0
  }
  const steps=pages.map(p=>p.slice(1))
  const events=new AbortController()
  const {signal}=events
  const previous=transfer
  waiting?.abort()
  transfer=undefined
  const panel=previous?.panel??document.createElement('section')
  panel.className='nk-workspace-tour'
  panel.dataset.i18nSkip=''
  panel.setAttribute('role','dialog')
  panel.setAttribute('aria-labelledby','nk-workspace-tour-heading')
  const ring=previous?.ring??document.createElement('div')
  ring.className='nk-workspace-tour-target'
  ring.setAttribute('aria-hidden','true')
  const body=previous?.body??document.createElement('div')
  body.className='nk-tour-body'
  if(!previous)panel.append(body)
  if(!previous)body.innerHTML='<div><small></small><button type="button"></button></div><div aria-live="polite" aria-atomic="true"><h2 id="nk-workspace-tour-heading"></h2><p></p></div><footer><button type="button"></button><button type="button"></button></footer>'
  const [skip,back,next]=body.querySelectorAll('button')
  const progress=body.querySelector<HTMLElement>('.nk-tour-progress')??document.createElement('div')
  progress.className='nk-tour-progress'
  const pointer=previous?.pointer??document.createElement('div')
  pointer.className='nk-tour-pointer'
  pointer.setAttribute('aria-hidden','true')
  {
    panel.dataset.journey=''
    ring.dataset.journey=''
    body.querySelector('footer')!.before(progress)
    panel.setAttribute('aria-describedby','nk-workspace-tour-copy')
    body.querySelector('p')!.id='nk-workspace-tour-copy'
  }
  skip.textContent=t('Skip','Salta','跳过')
  back.textContent=t('Back','Indietro','上一步')
  let index=previous?.from??0,direction=1,frame=0,target:HTMLElement|null=null
  let card=previous?.card,halo=previous?.halo,tip=previous?.tip,tipGoal:Tip,flight:((settle?:boolean)=>void)|undefined
  let outgoing:HTMLElement|undefined, goal:Pose|undefined
  const reduce=matchMedia('(prefers-reduced-motion: reduce)')
  const motion=()=>!reduce.matches&&!document.hidden&&document.documentElement.dataset.roomStatic!=='1'&&
    (window.nkMotion?.enabled('teaching')??true)
  const px=(v:number)=>Math.round(v*100)/100+'px'
  function layout(node:HTMLElement,p:Pose){
    const css=node.style
    css.transformOrigin='0 0'
    css.width=px(p.w);css.height=px(p.h);css.borderRadius=px(p.r)
    if(node===panel)css.setProperty('--tour-depth',px(p.depth))
  }
  function paint(node:HTMLElement,p:Pose,end:Pose){
    // The unfiltered, fixed ring casts the entire backdrop. Scaling its
    // shadow down to a small button can expose the opposite edge of the page.
    if(node===ring){
      layout(ring,p)
      ring.style.transform='translate3d('+px(p.x)+','+px(p.y)+',0)'
      return
    }
    const sx=p.w/end.w,sy=p.h/end.h
    node.style.transform='translate3d('+px(p.x)+','+px(p.y)+',0) scale('+sx+','+sy+')'
    if(node===panel){
      for(const child of [body,outgoing])if(child){
        child.style.transformOrigin='0 0'
        child.style.scale=sx===1&&sy===1?'':1/sx+' '+1/sy
      }
    }
  }
  function point(p:Tip){
    tip=p
    pointer.style.transform='translate3d('+px(p.x)+','+px(p.y)+',0) translate(-50%,-50%) rotate('+p.angle+'deg)'
  }
  function between(a:Pose,b:Pose,t:number):Pose{
    const ease=(x:number)=>x*x*x*(x*(x*6-15)+10)
    const f=ease(t),g=ease(Math.max(0,Math.min(1,(t-.08)/.84)))
    return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,w:a.w+(b.w-a.w)*g,h:a.h+(b.h-a.h)*g,
      r:a.r+(b.r-a.r)*g,depth:a.depth+(b.depth-a.depth)*g}
  }
  let destination:Pose|undefined
  // Narrow layouts tuck Import into Files. A closed details can still
  // report a rectangle in WebKit. Expose the actual action for this step.
  let borrowed: {button:HTMLElement,options:HTMLElement}|undefined
  function restoreImport(){
    if(!borrowed)return
    const {button,options}=borrowed
    borrowed=undefined
    if(!options.isConnected||!matchMedia('(max-width:600px)').matches)return
    const focused=document.activeElement===button
    options.prepend(button)
    if(focused)options.closest('details')?.querySelector('summary')?.focus({preventScroll:true})
  }
  function findTarget(selector:string){
    if(selector!=='[data-do=import]')restoreImport()
    else {
      const button=document.querySelector<HTMLElement>('.nk-export-options [data-do=import]')
      const menu=button?.closest('details')
      if(button&&menu&&!menu.open){
        borrowed={button,options:button.parentElement!}
        menu.before(button)
      }
    }
    const choices=Array.from(document.querySelectorAll<HTMLElement>(selector))
    return choices.find(el=>{
      const r=el.getBoundingClientRect()
      return r.width>0&&r.height>0&&getComputedStyle(el).visibility==='visible'&&!el.closest('[inert]')
    })
  }
  function place(change=false){
    frame=0
    {
      const live=findTarget(steps[index][0])
      if(live&&live!==target){
        if(target)observer.unobserve(target)
        target=live
        observer.observe(live)
      }
    }
    if(suspended)return
    if(!target?.isConnected){stop();return}
    const pad=12,w=Math.min(innerWidth-2*pad,348)
    if(body.style.width!==px(w-2))body.style.width=px(w-2)
    const r=target.getBoundingClientRect()
    const gap=18
    const above=r.top-gap-pad,below=innerHeight-pad-r.bottom-gap
    const natural=body.offsetHeight+2
    const under=natural<=below||below>=above
    const h=Math.min(innerHeight-2*pad,natural,Math.max(100,above,below))
    const fit=(n:number,max:number)=>Math.max(pad,Math.min(max-pad,n))
    const x=fit(r.left+r.width/2-w/2,innerWidth-w)
    const y=fit(under?r.bottom+gap:r.top-h-gap,innerHeight-h)
    {
      tipGoal={x:Math.max(x+26,Math.min(x+w-26,r.left+r.width/2)),y:under?y:y+h,angle:under?45:225}
      pointer.dataset.side=under?'below':'above'
    }
    const dest={x,y,w,h,r:24+(w-290)*.035,depth:10+h*.022}
    const focus={x:r.left-4,y:r.top-4,w:r.width+8,h:r.height+8,r:(parseFloat(getComputedStyle(target).borderRadius)||6)+4,depth:0}
    goal=focus
    destination=dest
    if(!change&&flight&&motion())return
    const a=card,b=halo,c=tip
    layout(panel,dest)
    const travel=a&&b?Math.max(Math.hypot(a.x-x,a.y-y),Math.hypot(b.x-focus.x,b.y-focus.y)):0
    const duration=motion()&&a&&b&&change?Math.min(650,350+travel*.34):0
    flight?.(false)
    function settle(){
      if(dest!==destination)layout(panel,destination!)
      paint(panel,card=destination!,destination!);paint(ring,halo=goal!,goal!)
      point(tipGoal)
      pointer.style.opacity=''
      outgoing?.remove();outgoing=undefined
      body.style.opacity='';body.style.transform=''
      panel.removeAttribute('data-moving')
      pointer.hidden=false
      flight=undefined
    }
    if(!duration||!a||!b){settle();return}
    panel.dataset.moving=''
    pointer.hidden=false
    const oldAlpha=Number(outgoing?.style.opacity||1)
    const oldOffset=parseFloat(outgoing?.style.transform.slice(11)||'0')||0
    const ease=(v:number)=>1-(1-Math.max(0,Math.min(1,v)))**3
    const tipOpacity=Number(pointer.style.opacity||1)
    function advance(t:number){
      if(t>=1||!motion()){settle();return}
      paint(panel,card=between(a!,destination!,t),dest)
      paint(ring,halo=between(b!,goal!,t),focus)
      if(c){
        const u=t*t*t*(t*(t*6-15)+10)
        const turn=tipGoal.angle-c.angle
        point({x:c.x+(tipGoal.x-c.x)*u,y:c.y+(tipGoal.y-c.y)*u,angle:c.angle+turn*u})
        pointer.style.opacity=String((tipOpacity+(1-tipOpacity)*u)*(1-Math.abs(turn)/180*Math.sin(Math.PI*t)))
      }
      if(outgoing){
        const x=Math.min(1,t/.20)
        const old=x*x*(3-2*x)
        outgoing.style.opacity=String(oldAlpha*(1-old))
        outgoing.style.transform='translateY('+px(oldOffset-(direction*4+oldOffset)*old)+')'
      }
      const f=ease((t-.35)/.50)
      body.style.opacity=String(f);body.style.transform='translateY('+px(direction*4*(1-f))+')'
    }
    flight=window.nkMotion!.tween('teaching',duration,advance,true)
  }
  function position(){
    if(!signal.aborted&&!exiting&&!suspended&&!frame)frame=requestAnimationFrame(()=>place())
  }
  const observer=new ResizeObserver(position)
  let timer=0
  const content=new MutationObserver(start)
  function stop(){
    if(signal.aborted)return
    clearTimeout(timer)
    content.disconnect()
    restoreImport()
    dialogObserver.disconnect()
    events.abort()
    observer.disconnect()
    cancelAnimationFrame(frame)
    flight?.(false)
    if(transfer?.panel!==panel){ring.remove();panel.remove();pointer.remove()}
    release=undefined
  }
  let exiting=false
  function finish(){
    if(exiting)return
    exiting=true
    pointer.hidden=true
    const focused=panel.contains(document.activeElement)
    journey=-1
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
    if(n<0||n>steps.length)return
    // A fast Next must not carry the first spotlight fade into a moving step.
    for(const node of [panel,ring,pointer]){
      for(const effect of node.getAnimations())if(effect.id==='nk-tour-entry')effect.finish()
    }
    if(n===steps.length){finish();return}
    if(pages[n][0]!==location.hash){
      journey=n
      if(card&&halo&&tip){
        // Preserve the live shell while the next editor loads. No detached copies
        // of interactive controls, and a cancelled navigation cannot strand it.
        transfer={panel,ring,pointer,body,card,halo,tip,from:index}
        outgoing?.remove()
        panel.dataset.moving=''
        panel.inert=true
        waiting=new AbortController()
        const pending=waiting.signal
        const cancel=()=>{journey=-1;discard()}
        const timer=window.setTimeout(cancel,5000)
        pending.addEventListener('abort',()=>clearTimeout(timer),{once:true})
        window.addEventListener('pagehide',cancel,{signal:pending})
        window.addEventListener('hashchange',()=>{if(location.hash!==pages[n][0])cancel()},{signal:pending})
        document.addEventListener('keydown',e=>{if(e.key==='Escape')cancel()},{signal:pending})
      }
      stop()
      location.hash=pages[n][0]
      return
    }
    direction=n<index?-1:1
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
        outgoing.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'))
        panel.append(outgoing)
      }
    }
    const [selector,title,copy]=steps[index]
    target=findTarget(selector)??null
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
    const small=body.querySelector('small')!
    {
      const page=routes.indexOf(pages[index][0])
      small.textContent=(index===0?'NKDB '+DEEPDB_VERSION+' · ':'')+labels[page]+'   '+(page+1)+' / '+routes.length
      panel.dataset.step=String(index+1)
      progress.replaceChildren(...pages.flatMap(([route],i)=>{
        if(route!==pages[index][0])return []
        const marker=document.createElement('span')
        if(i<=index)marker.className='filled'
        return [marker]
      }))
    }
    body.querySelector('h2')!.textContent=title
    body.querySelector('p')!.textContent=copy
    back.hidden=!index
    next.textContent=index===steps.length-1?t('Done','Fine','完成'):t('Next','Avanti','下一步')
    place(true)
    next.focus({preventScroll:true})
    {
      const animations=target.getAnimations({subtree:false})
      for(let node=target.parentElement;node&&node!==document.body;node=node.parentElement)animations.push(...node.getAnimations())
      for(const animation of animations)animation.finished.then(position,position)
    }
  }
  skip.onclick=()=>finish()
  next.onclick=()=>step(index+1)
  back.onclick=()=>step(index-1)
  release=stop
  function start(){
    if(location.hash!==pages[journey]?.[0]||document.querySelector('.modal,dialog[open],#nk-landing')){stop();return}
    if(!findTarget(steps[journey][0])){
      const view=document.getElementById('view')
      if(previous&&!timer)timer=window.setTimeout(()=>{journey=-1;stop()},5000)
      if(view)content.observe(view,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden','style']})
      return
    }
    content.disconnect()
    clearTimeout(timer)
    if(!previous){
      // A late first mount can overlap either the route or sibling entrance.
      for(const effect of document.getElementById('view')?.getAnimations()??[]){
        if(effect.id==='nk-page-fade'||effect.id==='nk-sibling')effect.finish()
      }
      document.body.append(ring,panel,pointer)
    }
    panel.inert=false
    step(journey)
    const m=window.nkMotion
    if(!previous&&m&&motion()&&m.enabled('page')){
      const timing={duration:m.ms(340),easing:'cubic-bezier(.2,.8,.2,1)'}
      m.track(panel.animate([{opacity:0,translate:pointer.dataset.side==='above'?'0 12px':'0 -12px'},{opacity:1,translate:'0 0'}],timing)).id='nk-tour-entry'
      for(const el of [ring,pointer])m.track(el.animate([{opacity:0},{opacity:1}],timing)).id='nk-tour-entry'
    }
    document.addEventListener('visibilitychange',position,{signal})
    reduce.addEventListener('change',position,{signal})
    window.addEventListener('resize',position,{signal})
    document.addEventListener('transitionend',e=>{
      if(e.target instanceof HTMLElement&&target&&e.target.contains(target))position()
    },{signal})
    document.addEventListener('scroll',position,{capture:true,passive:true,signal})
    document.addEventListener('keydown',e=>{
      if(e.isComposing||panel.hidden||exiting)return
      if(e.key==='Escape'){e.preventDefault();finish()}
      else if(panel.contains(e.target as Node)){
        if(e.key==='ArrowRight')step(index+1)
        if(e.key==='ArrowLeft'&&index)step(index-1)
      }
    },{signal,capture:true})
  }
  // Only watch for dialogs after a real activation. The tour never invokes a tool.
  let suspended=false
  const dialogObserver=new MutationObserver(()=>{
    if(!suspended||document.querySelector('dialog[open],.modal'))return
    dialogObserver.disconnect()
    suspended=false
    panel.hidden=ring.hidden=pointer.hidden=false
    if(!signal.aborted&&location.hash===pages[index][0])step(index)
  })
  document.addEventListener('click',e=>{
    if(!__EXAM__&&suspended&&target?.matches('summary')&&e.target instanceof Element&&e.target.closest('[data-device-account]')){
      journey=index+1
      return
    }
    if(exiting||!target?.contains(e.target as Node)||target.matches('input,a'))return
    if(target.matches('summary')){
      const menu=target.closest('details')!
      suspended=true
      panel.hidden=ring.hidden=pointer.hidden=true
      function resumeMenu(){
        if(menu.open||!suspended||signal.aborted)return
        menu.removeEventListener('toggle',resumeMenu)
        // Closing the dropdown can run before the hashchange callback.
        if(location.hash!==pages[index][0])return
        suspended=false
        panel.hidden=ring.hidden=pointer.hidden=false
        step(index)
      }
      menu.addEventListener('toggle',resumeMenu,{signal})
      return
    }
    const previous=index
    requestAnimationFrame(()=>{
      if(signal.aborted||exiting||previous!==index)return
      if(document.querySelector('dialog[open],.modal')){
        suspended=true
        panel.hidden=ring.hidden=pointer.hidden=true
        dialogObserver.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']})
      }else if(pages[index+1]?.[0]===location.hash)step(index+1)
    })
  },{signal,capture:true})
  if(previous)start()
  else timer=window.setTimeout(start,replay?0:520)
  // The dimmed area is a shield. Leave the highlighted control, the tour
  // and dialogs opened by that control interactive.
  function shield(e:Event){
    if(suspended||exiting||!panel.isConnected||!(e.target instanceof Element))return
    if(panel.contains(e.target)||target?.contains(e.target)||e.target.closest('dialog[open],.modal'))return
    if(target?.closest('.nk-account .ws-row')?.contains(e.target))return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  for(const name of ['pointerdown','mousedown','click','dblclick','contextmenu'])
    window.addEventListener(name,shield,{signal,capture:true})
  window.nkMotion?.signal()?.addEventListener('abort',stop,{signal})
  window.addEventListener('hashchange',stop,{signal,once:true})
  window.addEventListener('pagehide',stop,{signal,once:true})
}
