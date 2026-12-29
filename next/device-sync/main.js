import {saveAurora} from './aurora.js'
import {publicOrigin,publicClient,beginPublic,completePublic,cancelAuth,pendingAuth,ownPending} from './public-auth.js'
import {nativeLan} from './lan.js'
import {accountClient,serviceOrigin,selectService,selectedService,serviceHint} from './account.js'
import {engine,companionService} from './engine.js'
import {channelReady,visiblePeerIssue} from './link.js'
import {heads,ensure,ordered} from './vault.js'

const companion=document.querySelector('[data-companion]')
const phone=!companion&&document.documentElement.dataset.phoneOnly==='1'
const lang=(document.documentElement.lang||navigator.language).slice(0,2)
const t=(en,it,zh)=>{
 const current=window.DDB_I18N?.lang||lang
 return window.WS?.t?WS.t(en,it,zh):current==='zh'?zh:current==='it'?it:en
}
function connectionNotice(issue){
 if(issue==='direct-stalled')return t(
   'Direct setup failed repeatedly. No data channel opened on the last attempt. Check network settings on both devices.',
   'Connessione diretta non riuscita dopo più tentativi. Nell’ultimo tentativo il canale dati non si è aperto. Verifica le impostazioni di rete su entrambi i dispositivi.',
   '多次直连失败。上次尝试未建立数据通道，尚未开始传输。请检查两台设备的网络设置。')
 if(issue==='interrupted')return t(
   'The data channel was interrupted. Check the last confirmed copy and retry.',
   'Canale dati interrotto. Verifica l’ultima copia confermata e riprova.',
   '数据通道已中断。请核对最近确认的副本后重试。')
}
const ask=message=>window.nkDeviceModels?.confirmAction(t,message)??window.confirm(message)
const pref='nkdb:account-origin:1'
let auth,run,modal,refresh,login,error='',epoch=0
const el=(tag,text,cls)=>{const a=document.createElement(tag);if(text!==undefined)a.textContent=text;if(cls)a.className=cls;return a}
window.nkDeviceExit=async()=>{
 if(!run?.prefs.enabled)return true
 run.wake()
 const pending=await Promise.race([run.pending().catch(()=>true),new Promise(resolve=>setTimeout(()=>resolve(true),1800))])
 return !pending||await ask(t('Another device has not confirmed the latest copy. Exit with local changes saved? Cancel to keep syncing.','La copia più recente non è confermata. Uscire con le modifiche locali salvate? Annulla per continuare la sincronizzazione.','其他设备尚未确认最新副本。保留本地修改并退出？取消可继续同步。'))
}
const updateCompanion=companionService(enabled=>window.NKCompanion.background(enabled))
function notify(){
 window.nkBackground=!!(run?.prefs.enabled&&run?.prefs.background&&run?.status==='trusted')
 if(window.NKCompanion)updateCompanion(run)
 if(run&&['401','403','signed-out'].includes(run.status)){
   const old=auth
   error=failures()[run.status]||failures()['401']
   run.stop();run=auth=refresh=null
   if(modal){modal.replaceChildren();go('login')}
   if(old.public)old.current().then(s=>s&&old.logout()).catch(()=>{})
   else old.current().then(s=>{if(s?.ticket===old.session?.ticket)return old.db.del('session')}).catch(()=>{})
   return
 }
 refresh?.()
}
async function connect(origin){
 run?.stop()
 run=null
 auth=origin===publicOrigin?await publicClient():await accountClient(origin)
 if(auth?.session&&!phone)run=await engine(auth,notify)
}
const failures=()=>({
 PUBLIC:t('Account service unavailable. Retry or continue offline.','Servizio non disponibile. Riprova o continua offline.','账号服务暂不可用，请重试或继续离线使用。'),
 COORD:t('Device service unavailable. Your projects stay local.','Servizio dispositivi non disponibile. I progetti restano locali.','设备服务暂不可用，项目仍保存在本机。'),
 CANCELLED:t('Sign-in cancelled.','Accesso annullato.','已取消登录。'),
 EXPIRED:t('Sign-in expired. Try again.','Accesso scaduto. Riprova.','授权已过期，请重新登录。'),
 PENDING:t('An authorization is in progress. Cancel it before retrying.','Autorizzazione in corso. Annullala prima di riprovare.','已有授权请求，请取消后重试。'),
 '401':t('Session or code expired. Sign in again.','Sessione o codice scaduto. Accedi di nuovo.','会话或验证码已过期，请重新登录。'),
 '403':t('Access denied or device revoked','Accesso negato o dispositivo revocato','访问被拒绝或设备已撤销'),
 '409':t('Identity already linked or stale request','Identità già collegata o richiesta scaduta','身份已绑定或请求已过期'),
 '429':t('Rate limit reached','Limite di richieste raggiunto','请求达到上限'),
 '503':t('OAuth provider not configured','Provider OAuth non configurato','服务端尚未配置登录提供商'),
 BUSY:t('Save edits and leave collaboration first','Salva ed esci dalla collaborazione','请先保存修改并退出协作'),
 SIZE:t('Snapshot exceeds 32 MiB','Istantanea oltre 32 MiB','快照超过 32 MiB'),
 CHOOSE:t('Choose a version for every field.','Scegli una versione per ogni campo.','请为每个冲突项选择一个版本。'),
 QR:t('Cannot read this pairing QR. Try another image.','QR illeggibile. Prova un’altra immagine.','未识别到配对二维码，请更换图片。'),
 LAN:t('LAN unavailable','LAN non disponibile','局域网不可用'),
 QUOTA:t('Storage limit reached','Limite di archiviazione raggiunto','已达存储上限')
})
function failure(e){
 error=failures()[e.message]||t('Operation failed. Check service, permissions and storage.','Operazione non riuscita. Verifica servizio, permessi e spazio.','操作失败，请检查服务、权限和存储。')
 const p=modal?.querySelector('[role=alert]')
 if(p){p.textContent=error;p.scrollIntoView({block:'nearest'})}
 else if(modal)modal.textContent=error
}
function button(label,fn,primary=false){
 const b=el('button',label,'btn'+(primary?' btn--primary':''))
 b.type='button'
 b.onclick=async()=>{
   b.disabled=true;error=''
   try{if(await fn()!==false&&modal)await render()}catch(e){failure(e)}finally{
     b.disabled=false;b.removeAttribute('aria-busy')
     if(b.parentElement?.matches('.nk-providers'))for(const other of b.parentElement.children)other.disabled=false
   }
 }
 return b
}
const row=(...items)=>{const r=el('div',undefined,'ws-row');r.append(...items);return r}
function input(label,value='',type='text'){
 const l=el('label',label),i=el('input')
 i.type=type;i.value=value;i.autocomplete='off'
 l.append(i)
 if(type==='password'){
   const form=el('form')
   form.style.display='contents'
   form.onsubmit=event=>event.preventDefault()
   form.append(l)
   return [form,i]
 }
 return [l,i]
}
function toggle(label,value,change){
 const l=el('label'),i=el('input')
 i.type='checkbox';i.checked=!!value
 i.onchange=async()=>{try{await change(i.checked);await render()}catch(e){i.checked=!i.checked;failure(e)}}
 l.append(i,' '+label);return l
}
function close(){if(!companion)location.hash='#/tools/projects'}
const homeText=()=>t('Home','Home','首页')
const phoneNotice=()=>t('On this phone you can visit the home page and sign in to verify your account. To edit projects, use a computer, tablet or foldable device.',
 'Su questo telefono puoi visitare la home e accedere per verificare il tuo account. Per modificare progetti usa un computer, un tablet o un dispositivo pieghevole.',
 '普通手机可浏览首页、登录验证账号。编辑项目请使用电脑、平板或折叠屏设备。')
const route=()=>location.hash.slice(2)
const go=key=>location.replace('#/'+key)
let confirmation
let destination='account',qrTask,pairCode
const linkTo=(text,href)=>{
 const a=el('a',text);a.href=href
 if(href===location.hash)a.setAttribute('aria-current','page')
 return a
}
function qr(){
 if(!qrTask)qrTask=new Promise((resolve,reject)=>{
   const script=el('script')
   script.src=companion?'./device-qr.js':'assets/js/device-qr.js'
   script.onload=()=>resolve(window.nkQr)
   script.onerror=()=>{qrTask=null;reject(Error('QR'))}
   document.head.append(script)
 })
 return qrTask
}
async function pairing(root){
 if(window.NKCompanion)return
 if(run.status==='pending'){
   root.append(button(t('Show pairing QR','Mostra QR di abbinamento','显示配对二维码'),async()=>{
     const client=auth
     const {code}=await client.api('pair')
     if(client!==auth||!modal)return
     pairCode={code,expires:Date.now()+120000}
   }))
   if(pairCode&&pairCode.expires>Date.now()){
     const canvas=(await qr()).draw(pairCode.code)
     const box=el('div',undefined,'nk-pair')
     box.append(canvas,el('p',t('Scan on a trusted device within 2 minutes.','Scansiona da un dispositivo attendibile entro 2 minuti.','请在 2 分钟内用可信设备扫描。')))
     root.append(box)
     setTimeout(()=>box.remove(),Math.max(0,pairCode.expires-Date.now()))
   }
 }else if(run.status==='trusted'){
   const label=el('label',t('Scan pairing QR','Scansiona QR','扫描配对二维码'),'nk-scan')
   const file=el('input')
   file.type='file';file.accept='image/*'
   file.onchange=async()=>{
     const client=auth,host=modal
     if(!file.files[0])return
     try{
       const code=await (await qr()).read(file.files[0])
       const d=await client.api('scan',{code})
       if(client!==auth||host!==modal)return
       if(await ask(t('Check the fingerprint and approve this device?','Verificare impronta e autorizzare il dispositivo?','核对指纹后，授权这台设备？')+'\n'+d.name+' · '+d.os+'\n'+d.id)&&client===auth&&host===modal){
         await client.api('confirmPair',{code,target:d.id})
         await run.tick();await render()
       }
     }catch(e){failure(e)}finally{file.value=''}
   }
   label.append(file)
   root.append(label)
 }
}
async function conflictForm(rows,siblings,card){
 if(!window.nkDeviceModels||siblings.some(r=>r.meta.deleted))return
 const base=siblings.length===2&&run.sharedBase(rows,siblings)
 const versions=await Promise.all(siblings.map(run.repo.read))
 let plan
 if(base)try{plan=nkDeviceModels.plan(await run.repo.read(base),...versions)}catch{/* Offer whole models below. */}
 const whole=!plan
 if(whole)plan=nkDeviceModels.combine(versions)
 const panel=el('details'),values=new Map()
 panel.append(el('summary',t('Merge changes','Unisci modifiche','逐项合并')))
 for(const field of plan.fields){
   if(whole){
     const label=el('label',field),select=el('select')
     select.append(new Option(t('Choose a version','Scegli una versione','选择版本'),'',true,true))
     siblings.forEach((s,i)=>select.append(new Option(versions[i].name+' · '+s.id.slice(0,9),String(i))))
     select.onchange=()=>select.value===''?values.delete(field):values.set(field,Number(select.value))
     label.append(select);panel.append(label)
     continue
   }
   const group=el('fieldset',undefined,'nk-choice')
   group.append(el('legend',field.path.join(' / ')))
   for(const [index,value] of [field.a,field.b].entries()){
     const label=el('label'),choice=el('input')
     choice.type='radio';choice.name='merge-'+siblings[0].id+field.key
     choice.onchange=()=>values.set(field.key,index?'right':'left')
     const text=field.path[0]==='database'?'SQLite · '+value.length:JSON.stringify(value)
     label.append(choice,' '+siblings[index].id.slice(0,9)+' · '+text)
     group.append(label)
   }
   panel.append(group)
 }
 panel.append(button(t('Save merged version','Salva versione unita','保存合并版本'),async()=>{
   ensure(values.size===plan.fields.length,'CHOOSE')
   const result=plan.apply(values)
   if(await ask(t('Keep both source versions and create a merged revision?','Conservare entrambe le versioni e crearne una unita?','保留两个原版本并创建新的合并版本？')))await run.resolve(siblings[0].id,false,siblings.map(r=>r.id),result)
 },true))
 card.append(panel)
}
// Static line icons only. Account and project data never enter the illustration.
function loginIcon(kind){
 const paths={
   model:'M4 3h7v6H4zM13 15h7v6h-7zM7 9v9h6M11 6h6v9',
   table:'M3 4h18v16H3zM3 10h18M3 15h18M10 10v10',
   code:'M7 6l-5 6 5 6M17 6l5 6-5 6M14 3l-4 18',
   sync:'M4 10a8 8 0 0 1 14-4l2 3m0-5v5h-5M20 14a8 8 0 0 1-14 4l-2-3m0 5v-5h5',
   GitHub:'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82A7.65 7.65 0 0 1 8 3.86c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z'
 }
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 const path=document.createElementNS(svg.namespaceURI,'path')
 svg.setAttribute('viewBox','0 0 24 24')
 svg.setAttribute('aria-hidden','true')
 if(kind==='Google'||kind==='GitHub'){
   svg.setAttribute('class','nk-provider-icon')
   svg.setAttribute('viewBox',kind==='Google'?'0 0 18 18':'0 0 16 16')
   if(kind==='Google'){
     for(const [color,d] of [
       ['#4285F4','M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.258h2.909c1.702-1.567 2.683-3.875 2.683-6.614Z'],
       ['#34A853','M9 18c2.43 0 4.467-.806 5.957-2.181l-2.909-2.258c-.806.54-1.836.859-3.048.859-2.344 0-4.328-1.583-5.036-3.711H.957v2.332A9 9 0 0 0 9 18Z'],
       ['#FBBC05','M3.964 10.709A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.96H.957A8.996 8.996 0 0 0 0 9c0 1.452.347 2.827.957 4.041Z'],
       ['#EA4335','M9 3.58c1.321 0 2.508.454 3.44 1.346l2.582-2.58C13.462.891 11.426 0 9 0A9 9 0 0 0 .957 4.96l3.007 2.33C4.672 5.163 6.656 3.58 9 3.58Z']
     ]){
       const part=document.createElementNS(svg.namespaceURI,'path')
       part.setAttribute('fill',color);part.setAttribute('d',d);svg.append(part)
     }
     return svg
   }
 }
 path.setAttribute('d',paths[kind])
 svg.append(path)
 return svg
}
// Local vector studies based on the four teaching tools. No project DOM or data.
let posterTemplate
function loginScene(root){
 const scene=el('div',undefined,'nk-login-layout')
 const copy=el('div',undefined,'nk-hero-title')
 copy.lang=t('en','it','zh')
 const heading=el('h2')
 heading.append(el('span',t('Your projects.','I tuoi progetti.','你的项目，')),' ',
   el('em',t('Wherever you are.','Ovunque tu sia.','随处接续。')))
 copy.append(heading,el('p',t('Connect your devices and continue where you left off.',
   'Collega i tuoi dispositivi e riprendi da dove avevi interrotto.','连接你的设备，随时继续上次的设计。')))
 // Cache only the fixed, non-interactive SVG artwork, never the form.
 if(posterTemplate){
   scene.append(posterTemplate.cloneNode(true),copy,root)
   return scene
 }
 const sky=el('div',undefined,'nk-prints')
 sky.setAttribute('aria-hidden','true')
 const rings=Array.from({length:20},(_,i)=>
   '<ellipse cx="96" cy="'+(55+i*3)+'" rx="68" ry="25" transform="rotate('+(i*3-35)+' 96 84)"/>').join('')
 const sheets=[
   ['er','designER',`<path d="M66 74H126M34 59V43M158 89V106" stroke="currentColor"/>
    <g fill="#f3efff" stroke="#6740cd"><rect x="4" y="59" width="62" height="30" rx="4"/><rect x="126" y="59" width="62" height="30" rx="4"/><path d="M96 59L112 74 96 89 80 74Z"/></g>
    <g text-anchor="middle" font-size="12"><text x="35" y="78">Student</text><text x="157" y="78">Course</text></g>
    <circle cx="34" cy="43" r="3"/><circle cx="158" cy="106" r="3"/>`],
   ['query','designQT',`<path d="M96 64V77Q96 88 79 88H52Q40 88 40 102M96 77Q96 88 113 88H140Q152 88 152 102" fill="none" stroke="#b49cff" stroke-width="2"/>
    <g fill="#ded4ff"><rect x="64" y="33" width="64" height="32" rx="9"/><rect x="9" y="101" width="62" height="25" rx="8"/><rect x="121" y="101" width="62" height="25" rx="8"/></g>
    <g text-anchor="middle" fill="#231544"><text x="96" y="55" font-size="20">∪</text><text x="40" y="118">A</text><text x="152" y="118">B</text></g>`],
   ['table','translatER',`<path stroke="#7974a0" d="M12 38H180M12 65H180M12 92H180M12 119H180M108 38V119"/>
    <g font-family="monospace" font-size="13"><text x="18" y="56">id</text><text x="120" y="56">INT</text><text x="18" y="83">title</text><text x="120" y="83">TEXT</text><text x="18" y="110">year</text><text x="120" y="110">INT</text></g>`],
   ['orbit','NK.DB','<g stroke="#fff" stroke-width="1.3" fill="none">'+rings+'</g>'],
   ['doc','noER','<text x="10" y="115" font-size="99" letter-spacing="-8">{ }</text>'],
   ['wire','NK.DB','<g stroke="#c1a8ff" fill="none">'+rings+'</g>']
 ]
 for(const [key,name,diagram] of sheets){
   const poster=el('div',undefined,'nk-print nk-print-'+key)
   // All markup is fixed above. No translations, URL parameters or user strings.
   poster.innerHTML='<svg viewBox="0 0 192 144" focusable="false"><text x="12" y="24" font-size="16" font-weight="700">'+name+'</text>'+diagram+'</svg>'
   sky.append(poster)
 }
 posterTemplate=sky.cloneNode(true)
 scene.append(sky,copy,root)
 return scene
}

let endHero
const reduced=matchMedia('(prefers-reduced-motion:reduce),(forced-colors:active),(prefers-reduced-transparency:reduce)')
function heroMotion(scene,first){
 const m=window.nkMotion
 const enabled=key=>!reduced.matches&&!document.hidden&&!document.querySelector('.nk-workspace-tour')&&
   !document.documentElement.matches('.ws-contrast,[data-room-static="1"]')&&(m?m.enabled(key):!!companion)
 if(!enabled('page'))return
 const life=new AbortController(),{signal}=life,animations=[]
 const posters=[...scene.querySelectorAll('.nk-print')]
 const play=(node,from,duration,delay=0)=>{
   const a=node.animate([from,{opacity:1,transform:'none'}],{duration:m?m.ms(duration):duration,
     delay:m?m.ms(delay):delay,fill:'backwards',easing:'cubic-bezier(.2,.8,.25,1)'})
   animations.push(m?m.track(a):a)
 }
 // Only a new login scene owns an entrance. Validation and language
 // refreshes replace its content without replaying the posters or form.
 if(first){
   scene.querySelectorAll('.nk-hero-title span,.nk-hero-title em,.nk-hero-title p').forEach((node,i)=>
     play(node,{opacity:0,transform:'translateY(16px)'},520,i*65))
   if(enabled('decoration'))posters.forEach((node,i)=>play(node,{opacity:0,
     transform:'translateY('+(i%2?-26:26)+'px) rotate('+(i%2?7:-7)+'deg) scale(.93)'},610,35*i))
   play(scene.lastElementChild,{opacity:.35,transform:'translateY(12px)'},425,55)
 }
 const depths=[17,9,13,22,7,10]
 let x=0,y=0,tx=0,ty=0,frame=0,last=0
 function tick(now){
   frame=0
   if(!scene.isConnected||!enabled('parallax'))return reset()
   const gain=1-Math.exp(-Math.max(0,Math.min(64,now-last))/(m?m.ms(108):108))
   last=now
   x+=(tx-x)*gain;y+=(ty-y)*gain
   const done=Math.hypot(tx-x,ty-y)<.002
   if(done){x=tx;y=ty}
   posters.forEach((node,i)=>{
     const depth=depths[i]
     node.style.translate=x*depth+'px '+y*depth+'px'
   })
   if(!done)frame=requestAnimationFrame(tick)
 }
 function aim(a,b){
   tx=a;ty=b
   if(!frame){last=performance.now();frame=requestAnimationFrame(tick)}
 }
 function reset(){
   cancelAnimationFrame(frame);frame=x=y=tx=ty=0
   for(const node of posters)node.style.translate=''
 }
 function stop(){
   life.abort();reset()
   for(const a of animations)a.cancel()
 }
 endHero=stop
 if(matchMedia('(pointer:fine)').matches){
   window.addEventListener('pointermove',e=>{
     if(e.pointerType==='mouse'&&enabled('parallax')&&enabled('decoration'))aim(e.clientX/innerWidth*2-1,e.clientY/innerHeight*2-1)
   },{signal,passive:true})
   document.documentElement.addEventListener('pointerleave',()=>aim(0,0),{signal})
 }
 for(const event of ['blur','resize'])window.addEventListener(event,reset,{signal})
 for(const event of ['pagehide','hashchange','nk:room-motion','nk:motion'])window.addEventListener(event,stop,{signal})
 document.addEventListener('visibilitychange',()=>{if(document.hidden){reset();animations.forEach(a=>a.cancel())}},{signal})
 reduced.addEventListener('change',stop,{signal})
 m?.signal()?.addEventListener('abort',stop,{signal,once:true})
}

// Only a short-lived source rectangle crosses the OAuth redirect.
const anchorKey='nkdb:login-rect'
function rememberWindow(){
 const box=modal?.querySelector('.nk-login-layout .nk-account-body')?.getBoundingClientRect()
 if(!box)return
 try{sessionStorage.setItem(anchorKey,JSON.stringify([Date.now(),innerWidth,innerHeight,box.x,box.y,box.width,box.height]))}catch{}
}
function arrive(root){
 const m=window.nkMotion
 root.querySelector('.nk-signed-in')?.setAttribute('role','status')
 let data
 try{data=JSON.parse(sessionStorage.getItem(anchorKey));sessionStorage.removeItem(anchorKey)}catch{}
 if(!Array.isArray(data)||data.length!==7||!data.every(Number.isFinite)||reduced.matches||
    (m?!m.enabled('shared'):!companion)||document.hidden||document.documentElement.matches('.ws-contrast,[data-room-static="1"]'))return
 const [at,w,h,x,y,width,height]=data
 if(Date.now()-at>300000||w!==innerWidth||h!==innerHeight||document.querySelector('.nk-workspace-tour'))return
 const box=root.getBoundingClientRect()
 // Animate a blank surface only, keeping live text and inputs undistorted.
 const shell=el('div',undefined,'nk-arrival')
 shell.setAttribute('aria-hidden','true')
 Object.assign(shell.style,{left:box.x+'px',top:box.y+'px',width:box.width+'px',height:box.height+'px'})
 document.body.append(shell)
 const move=shell.animate([
   {transform:'translate('+(x-box.x)+'px,'+(y-box.y)+'px) scale('+width/box.width+','+height/box.height+')',opacity:.88},
   {transform:'none',opacity:0}
 ],{duration:m?m.ms(410):410,easing:'cubic-bezier(.2,.76,.22,1)'})
 m?.track(move)
 const life=new AbortController()
 const clear=()=>{life.abort();shell.remove();move.cancel()}
 for(const event of ['hashchange','pagehide','resize','visibilitychange'])window.addEventListener(event,clear,{signal:life.signal})
 move.finished.then(clear,clear)
}
async function render(){
 if(!modal||!modal.isConnected)return
 const seq=++epoch,scroll=modal.scrollTop
 const root=el('div',undefined,'nk-account-body')
 if(phone&&auth?.session&&!login){
   const client=auth
   const header=el('header')
   header.append(el('h1',t('Signed in','Accesso effettuato','已登录')),linkTo(homeText(),'#/'))
   const warning=el('p',error)
   warning.setAttribute('role','alert')
   root.append(header,el('p',phoneNotice(),'nk-intro-copy'),warning,
     button(t('Sign out','Esci','退出登录'),async()=>{
       try{
         await client.logout()
       }catch(cause){
         if(client!==auth)return false
         // A remote request may fail after the local session was removed.
         // Keep the sign-out control when local revocation is unconfirmed.
         const saved=await client.current()
         if(client!==auth)return false
         if(!saved){auth=null;confirmation=null;await render()}
         else if(!client.session||saved.ticket!==client.session.ticket){
           await connect(client.endpoint)
           await render()
         }
         throw cause
       }
       if(client===auth){auth=null;confirmation=null;await render()}
       return false
     }))
   endHero?.()
   endHero=undefined
   modal.dataset.page=modal.dataset.ready='login'
   modal.replaceChildren(loginScene(root))
   document.title=t('Signed in','Accesso effettuato','已登录')+' · NKDB'
   return
 }
 const signed=!!auth?.session&&!!run
 const page=login||!signed?'login':route()==='devices'?'devices':'account'
 const account=t('Account','Account','账号'),devices=t('Devices','Dispositivi','设备')
 const heading=page==='login'?t('Sign in','Accedi','登录'):page==='devices'?devices:account
 const header=el('header')
 if(companion)header.append(el('small','NKDB  /  Companion'))
 header.append(el('h1',heading))
 const nav=el('nav')
 if(phone||!companion){
   const target=phone?'#/':modal.dataset.back||'#/tools/projects'
   const label=t('Back','Indietro','返回')
   const back=linkTo('',target)
   back.className='nk-back'
   back.title=label
   back.setAttribute('aria-label',label)
   if(page==='login')nav.append(back)
   else header.prepend(back)
   if(!phone&&target!=='#/tools/projects'&&page!=='login')
     nav.append(linkTo(t('Projects','Progetti','项目中心'),'#/tools/projects'))
 }
 if(signed&&!login)nav.append(linkTo(account,'#/account'),linkTo(devices,'#/devices'))
 header.append(nav)
 root.append(header)
 if(phone)root.append(el('p',phoneNotice(),'nk-intro-copy'))
 else if(page==='login'&&!login)root.append(el('p',t('Choose a sign-in method to connect your devices.','Scegli come accedere per collegare i dispositivi.','选择登录方式，连接你的设备。'),'nk-intro-copy'))
 if(companion&&!window.NKCompanion)root.append(el('p',t('Keep this page open while syncing. For quick access, add it to your Home Screen.','Tieni aperta questa pagina durante la sincronizzazione. Aggiungila alla schermata Home.','同步时请保持网页在前台。可通过浏览器菜单添加到主屏幕。'),'nk-context'))
 const warning=el('p',error);warning.setAttribute('role','alert');warning.style.color='var(--danger)'
 root.append(warning)
 const origin=serviceHint()||publicOrigin
 if(!auth?.session||login){
   if(login==='public'){
     root.append(el('p',t('Finish signing in in your browser.','Completa l’accesso nel browser.','请在系统浏览器中完成授权。')),button(t('Cancel','Annulla','取消'),()=>{cancelAuth();login=null;window.__TAURI_INTERNALS__?.invoke('device_cancel_authorize').catch(()=>{})}))
   }else if(login){
     root.append(el('p',t('Complete authorization in your browser and paste the one-time code here.','Autorizza nel browser e incolla qui il codice monouso.','请在系统浏览器完成授权，然后粘贴一次性验证码。')))
     const link=el('a',t('Open browser','Apri browser','打开浏览器'))
     link.href=login;link.rel='noopener noreferrer';link.target='_blank'
     const [box,code]=input(t('Code','Codice','验证码'),'','password')
     code.autocomplete='one-time-code'
     box.onsubmit=event=>{event.preventDefault();box.nextElementSibling?.querySelector('button.btn--primary')?.click()}
     root.append(link,box,row(button(t('Cancel','Annulla','取消'),()=>{login=null}),button(t('Continue','Continua','继续'),async()=>{
       const client=auth,host=modal
       const result=await client.redeem(code.value,window.NKCompanion?'Android':companion?'Mobile Web':navigator.platform)
       login=null
       if(phone){
         if(client!==auth||modal!==host||!host?.isConnected||route()!=='login')return false
         confirmation={page:'login',client}
         await mount(host)
         return false
       }
       if(result.linked){
         // Linking stays on the account route, so hashchange won't refresh the form.
         if(client===auth&&run)await run.tick()
         return
       }
       run?.stop()
       run=await engine(auth,notify)
       await run.tick()
       if(run&&client===auth&&modal===host&&host?.isConnected){
         const page=companion?'devices':destination
         rememberWindow()
         confirmation={page,client}
         go(page)
         return false
       }
     },true)))
   }else{
     const [config,endpoint]=input(t('Account service URL','URL servizio account','账号服务地址'),origin===publicOrigin?'':origin,'url')
     endpoint.placeholder='https://…'
     endpoint.required=true
     warning.id='nk-service-error'
     endpoint.setAttribute('aria-describedby',warning.id)
     const advanced=el('details',undefined,'nk-advanced')
     const custom=el('input');custom.type='checkbox';custom.checked=origin!==publicOrigin
     const customLabel=el('label')
     customLabel.append(custom,t('Use a self-hosted service','Usa un servizio privato','使用自建账号服务'))
     const update=()=>{config.hidden=!custom.checked;endpoint.disabled=!custom.checked}
     custom.onchange=()=>{error=warning.textContent='';update()}
     update()
     advanced.append(el('summary',t('Advanced settings','Impostazioni avanzate','高级设置')),customLabel,config,
       button(t('Restore NKDB default','Ripristina servizio NKDB','恢复 NKDB 默认服务'),async()=>{
         await selectService(publicOrigin)
         custom.checked=false;endpoint.value='';custom.onchange();advanced.open=false;return false
       }))
     if(origin!==publicOrigin)advanced.open=true
     function validate(){
       const value=endpoint.value.trim(),url=serviceOrigin(value)
       warning.textContent=!value?t('Enter the account service URL.','Inserisci l’indirizzo del servizio account.','请输入账号服务地址。'):
         !url?t('Use an HTTPS address without a path, e.g. https://sync.example.org.','Usa un indirizzo HTTPS senza percorso, ad esempio https://sync.example.org.','请输入不带路径的 HTTPS 地址，例如 https://sync.example.org。'):''
       endpoint.setAttribute('aria-invalid',String(!url))
       return url
     }
     endpoint.onblur=e=>{if(!e.relatedTarget?.closest('button'))validate()}
     endpoint.oninput=e=>{
       if(e.isComposing)return
       error=''
       if(!endpoint.value.trim()||endpoint.getAttribute('aria-invalid')==='true')validate()
       else warning.textContent=''
     }
     const start=provider=>async()=>{
       rememberWindow()
       if(!custom.checked)return startPublic(provider,false)
       const url=validate()
       if(!url){endpoint.focus();return false}
       await selectService(url)
       await connect(url)
       try{await authorize(provider)}catch(e){
         if(!['TypeError','TimeoutError'].includes(e.name))throw e
         warning.textContent=t('Cannot reach the account service. Check the URL and connection.','Servizio account non raggiungibile. Verifica indirizzo e connessione.','无法连接账号服务，请检查地址和网络连接。')
         return false
       }
     }
     const providers=row(...['Google','GitHub'].map(name=>{
       const provider=button(t('Continue with ','Continua con ','使用 ')+name,start(name.toLowerCase()),name==='Google')
       provider.classList.add('nk-provider');provider.prepend(loginIcon(name))
       return provider
     }))
     providers.classList.add('nk-providers')
     root.append(providers)
     for(const b of providers.children)b.addEventListener('click',()=>{
       if(!b.isConnected)return
       b.setAttribute('aria-busy','true')
       for(const other of providers.children)if(other!==b)other.disabled=true
     })
     const mine=ownPending()
     if(mine?.until>Date.now())root.append(button(t('Cancel authorization','Annulla autorizzazione','取消授权'),()=>cancelAuth(mine.id)))
     if(!companion&&!phone){
       const offline=button(t('Continue offline','Continua offline','继续离线使用'),close)
       offline.classList.add('nk-offline')
       root.append(offline)
     }
     root.append(advanced)
     if(localStorage.getItem('nkdb:previous-origin'))advanced.append(restoreLegacy())
   }
 }else{
   const {profile,device}=auth.session
   const cfg=run.prefs,db=run.repo.db
   const status=el('p');status.setAttribute('role','status')
   root.classList.add('nk-dashboard')
   const state=k=>({offline:t('Offline · waiting for network','Offline · in attesa della rete','已离线，等待网络恢复'),trusted:t('Trusted','Attendibile','可信'),pending:t('Awaiting approval','In attesa','待授权'),revoked:t('Revoked','Revocato','已撤销')})[k]||failures()[k]||t('Waiting for service','In attesa del servizio','等待服务')
   const deviceList=()=>JSON.stringify(run.devices.map(d=>[d.id,d.status]).sort(([a],[b])=>a.localeCompare(b)))
   const initialDevices=deviceList()
   const initialStatus=run.status
   if(auth.public&&!['trusted','pending'].includes(initialStatus)){
     root.append(el('p',failures().COORD,'nk-context'),button(t('Reconnect','Riconnetti','重新连接'),()=>run.tick()))
   }
   const updates=[]
   const live=(node,read)=>{
     const update=()=>{const value=String(read());if(node.textContent!==value)node.textContent=value}
     updates.push(update);update()
     return node
   }
   const retryInfo=el('p','','nk-context')
   retryInfo.setAttribute('role','status')
   root.append(live(retryInfo,()=>run.retrying?t('Sync interrupted. Retrying in about 15 minutes.','Sincronizzazione interrotta. Nuovo tentativo tra circa 15 minuti.','同步中断，约 15 分钟后自动重试。'):''))
   refresh=()=>{if(!run||seq!==epoch)return
     for(const update of updates)update()
     retryInfo.hidden=!run.retrying
     if(initialStatus!==run.status&&['trusted','pending'].includes(run.status)&&seq===epoch){render().catch(failure);return}
     status.textContent=(run.offline?'LAN · ':'')+state(run.status)+' · '+(cfg.enabled?t('Auto','Automatico','自动'):t('Paused','In pausa','已暂停'))}
   refresh()
   const initials=el('strong',(profile.name||profile.email||'?').slice(0,1).toUpperCase())
   const identity=el('section',undefined,'nk-profile')
   const info=el('div',undefined,'nk-identity')
   const title=el('strong',profile.name||profile.email||device.slice(0,12))
   const nameRow=el('div',undefined,'nk-profile-name')
   nameRow.append(title,el('span',t('Signed in','Accesso effettuato','已登录'),'nk-signed-in'))
   info.append(nameRow)
   if(profile.name&&profile.email)info.append(el('small',profile.email))
   const provider=auth.session.provider
   if(provider)info.append(el('small',provider==='github'?'GitHub':provider==='google'?'Google':provider))
   initials.setAttribute('aria-hidden','true')
   identity.append(initials,info)
   const flow=el('div',undefined,'nk-profile-flow')
   flow.setAttribute('aria-hidden','true')
   identity.append(flow)
   if(!auth.public)info.append(el('small',t('Self-hosted','Server privato','自建服务')))
   root.append(identity)
   if(page==='account'){
   const overview=el('section',undefined,'nk-overview')
   const current=run.devices.find(d=>d.id===device)
   const [revisions,receipts,localLinks]=await Promise.all([run.repo.all(),db.list('ack:'),db.list('l:')])
   if(seq!==epoch||!run)return
   const tips=heads(revisions)
   const counts=new Map()
   for(const tip of tips)counts.set(tip.meta.project,(counts.get(tip.meta.project)||0)+1)
   const conflicts=[...counts.values()].filter(n=>n>1).length
   const trusted=new Set(run.devices.filter(d=>d.status==='trusted').map(d=>d.id))
   const confirmed=new Set()
   let last=0
   for(const receipt of receipts){
     if(!trusted.has(receipt.peer))continue
     last=Math.max(last,receipt.at||0)
     confirmed.add(receipt.id)
   }
   const queue=localLinks.filter(l=>!l.detached&&l.base&&!confirmed.has(l.base))
   const metrics=el('dl',undefined,'nk-metrics')
   const metric=(label,value)=>{
     const entry=el('div')
     entry.append(el('dt',label),typeof value==='function'?live(el('dd'),value):el('dd',String(value)))
     metrics.append(entry)
     return entry
   }
   const deviceHead=el('div',undefined,'nk-account-head')
   deviceHead.append(el('h3',devices),status)
   overview.append(deviceHead,metrics)

   const count=fn=>()=>['trusted','pending'].includes(run.status)?run.devices.filter(fn).length:'—'
   metric(t('Trusted devices','Dispositivi attendibili','可信设备'),count(d=>d.status==='trusted'))
   metric(t('Online','Online','在线'),count(d=>d.online&&d.status==='trusted'))
   metric(t('Pending approval','In attesa','待授权'),count(d=>d.status==='pending'))
   metric(t('Conflicts','Conflitti','冲突'),conflicts).classList.toggle('nk-has-conflict',conflicts>0)
   metric(t('Connected peers','Dispositivi connessi','已连接设备'),()=>[...run.peers.links.values()].filter(channelReady).length)
   metric(t('Awaiting receipt','In attesa di conferma','等待确认'),queue.length)
   const receipt=el('div',undefined,'nk-last-copy')
   receipt.append(el('span',t('Last confirmed copy','Ultima copia confermata','最近确认副本')),
     el('strong',last?new Date(last).toLocaleString():'—'))
   overview.append(receipt)
   const diagnostics=el('details',undefined,'nk-sync-diagnostics')
   diagnostics.append(el('summary',t('Sync diagnostics','Diagnostica sincronizzazione','同步诊断')))
   const diagnosis=()=>{
     if(navigator.onLine===false)return state('offline')
     if(run.status!=='trusted')return state(run.status)
     if(!run.prefs.enabled)return t('Paused in transfer settings','In pausa nelle impostazioni','传输设置已暂停同步')
     if(run.retrying)return retryInfo.textContent
     if(!run.active)return t('Waiting for transfer conditions','In attesa delle condizioni di trasferimento','正在等待传输条件满足')
     const peers=run.devices.filter(d=>d.id!==device&&d.status==='trusted')
     if(!peers.length)return t('Approve another device to sync','Autorizza un altro dispositivo','请先授权另一台设备')
     if(!peers.some(d=>d.online))return t('No trusted peer online','Nessun dispositivo attendibile online','其他可信设备均离线')
     const links=peers.filter(d=>channelReady(run.peers.links.get(d.id)))
     const failed=peers.find(d=>visiblePeerIssue(run,d.id))
     if(failed){
       const issue=visiblePeerIssue(run,failed.id)
       const reason=connectionNotice(issue)||(issue==='credentials'?t('Renew TURN credentials','Rinnova le credenziali TURN','请更新 TURN 凭据'):
         issue==='signaling'?t('Retry connection setup','Riprova la connessione','请重试连接协商'):
         t('Check the network and relay settings','Controlla rete e relay','请检查网络与中继设置'))
       return failed.name+' · '+reason
     }
     return links.length?t('Connected','Connesso','已连接')+' · '+links.length:t('Connecting…','Connessione…','正在连接…')
   }
   diagnostics.append(live(el('p'),diagnosis),
     button(t('Check again','Verifica di nuovo','重新检查'),async()=>{await run.tick();refresh?.();return false}))
   overview.append(diagnostics,
     linkTo(t('Manage devices and sync','Gestisci dispositivi e sincronizzazione','管理设备和同步'),'#/devices'))
   root.append(overview)
   const session=el('section',undefined,'nk-session')
   const sessionHead=el('div',undefined,'nk-account-head')
   sessionHead.append(el('h3',t('This device','Questo dispositivo','当前设备')),el('small',current?.name||navigator.platform||'NKDB'))
   session.append(sessionHead)
   root.append(session)
   if(auth.public&&localStorage.getItem('nkdb:previous-origin'))session.append(restoreLegacy())
   if(!auth.public&&run.status==='trusted'){
     const migrate=button(t('Switch to NKDB · keep this service','Passa a NKDB mantenendo il servizio','切换至 NKDB 并保留旧服务'),async()=>{
       if(!await ask(t('Keep this account and all projects here. Sign in again and approve devices separately.','Mantieni account e progetti. Accedi di nuovo e autorizza i dispositivi separatamente.','保留旧账号和项目，另行登录并重新授权设备。不会自动合并项目。')))return false
       if((await auth.current())?.ticket!==auth.session.ticket)throw Error('401')
       localStorage.setItem('nkdb:previous-origin',origin)
       await selectService(publicOrigin)
       location.replace(location.pathname+'#/login');location.reload();return false
     })
     session.append(migrate)
   }
   const clearBox=el('input');clearBox.type='checkbox'
   const clearLabel=el('label');clearLabel.append(clearBox,' ',t('Clear sync copies here on sign out. Keep workspace projects.','Rimuovi le copie sincronizzate locali alla disconnessione. Conserva i progetti.','退出时清除此账号在本机的同步副本，保留工作区项目。'));session.append(clearLabel)
   session.append(row(button(t('Refresh','Aggiorna','刷新'),()=>run.tick()),button(t('Sign out / switch','Esci / cambia','退出或切换账号'),async()=>{
     if(clearBox.checked&&!await ask(t('Remove all local sync copies, including any without a remote receipt?','Eliminare tutte le copie sincronizzate, anche quelle non confermate?','清除本机所有同步副本？包含尚未获得其他设备确认的副本。')))return
     run.stop();refresh=null
     try{
       const active=run
       try{await auth.logout()}finally{
           await active.repo.db.del('grant')
           if(clearBox.checked)await active.clearCopies()
       }
     }finally{run=null;auth=null;notify();go('login')}
   })))
   if(!companion&&!window.__TAURI_INTERNALS__)session.append(linkTo(t('Open mobile companion','Apri Companion per smartphone','打开手机中转网页'),'./companion/'))
   }else{
   const actions=el('div',undefined,'nk-device-actions')
   actions.append(button(t('Refresh','Aggiorna','刷新'),()=>run.tick()))
   const fleet=el('section',undefined,'nk-fleet')
   const fleetHead=el('div',undefined,'nk-account-head')
   fleetHead.append(el('h3',t('My devices','I miei dispositivi','我的设备')),status)
   fleet.append(fleetHead,actions)
   root.append(fleet)
   // Avoid replacing transfer fields while the user is entering session settings.
   const changed=el('p',t('Device list changed. Refresh to see approval requests and access changes.',
     'Elenco dispositivi modificato. Aggiorna per vedere le richieste e le modifiche agli accessi.',
     '设备列表已变化。请刷新查看授权请求和访问权限变更。'),'nk-context')
   changed.setAttribute('role','status')
   changed.hidden=true
   updates.push(()=>{changed.hidden=initialDevices===deviceList()})
   fleet.append(changed)
   await pairing(actions)
   if(seq!==epoch||!run)return
   const acks=await db.list('ack:')
   if(seq!==epoch||!run)return
   const lastByPeer=new Map()
   const [stun,networkInput]=input('STUN URL')
   for(const a of acks)lastByPeer.set(a.peer,Math.max(a.at||0,lastByPeer.get(a.peer)||0))

   for(const d of run.devices){
     const current=d.id===device
     const item=el('div',undefined,'nk-device-card')
     item.dataset.kind=/android|iphone|ipad|mobile/i.test(d.os+' '+d.name)?'mobile':'desktop'
     const latest=()=>run.devices.find(peer=>peer.id===d.id)??d
     const presence=live(el('p'),()=>{
       const peer=latest()
       item.dataset.online=String(!!peer.online)
       return state(peer.status)+' · '+(peer.online?t('Online','Online','在线'):t('Offline','Offline','离线'))
     })
     const meta=el('details')
     meta.append(el('summary',t('Device details','Dettagli dispositivo','设备详情')),el('small',d.id))
     if(d.approved)meta.append(el('small',t('Approved','Autorizzato','授权时间')+' · '+new Date(d.approved).toLocaleString()))
     const label=el('strong',d.name)
     if(current)label.append(el('span',t('This device','Questo dispositivo','当前设备'),'nk-local-device'))
     const platform=el('small',d.os)
     item.append(label,platform,presence,meta)
     if(d.provider)meta.append(el('small',d.provider))
     meta.append(live(el('small'),()=>t('Last seen','Ultimo accesso','上次在线')+' · '+(latest().seen?new Date(latest().seen).toLocaleString():'—')))
     const act=op=>async()=>{await auth.api(op,{target:d.id});run.peers.close();await run.tick()}
     if(current&&d.status==='trusted')item.append(button(t('Rename','Rinomina','改名'),async()=>{
       const name=prompt(t('Device name','Nome dispositivo','设备名称'),d.name)
       if(name){await auth.api('rename',{name});await run.tick()}
     }))
     if(!current&&d.status!=='revoked'){
       const controls=row()
       if(d.status==='pending')controls.append(button(t('Approve','Autorizza','授权'),async()=>{
         if(await ask(t('Verify the fingerprint. Allow receiving and forwarding shared copies?','Verifica impronta. Consenti ricezione e inoltro delle copie?','请核对指纹。允许接收和转发共享副本？')+'\n'+d.id))await act('approve')()
       }))
       else{
         const lastAck=lastByPeer.get(d.id)
         item.insertBefore(live(el('small'),()=>{
           const link=run.peers.links.get(d.id)
           const issue=visiblePeerIssue(run,d.id)
           if(issue){
             const notice=connectionNotice(issue)
             if(notice)return notice
             if(issue==='credentials')return t('TURN rejected access. Renew the temporary credentials.','Accesso TURN rifiutato. Rinnova le credenziali temporanee.','TURN 授权失败，请更新临时凭据。')
             if(issue==='unreachable')return t('Check the STUN or TURN address and network.','Verifica rete e indirizzo STUN o TURN.','请检查网络和 STUN 或 TURN 地址。')
             if(issue==='signaling')return t('Connection setup failed. Refresh to retry.','Connessione non riuscita. Aggiorna per riprovare.','连接协商失败，请刷新重试。')
             if(issue)return run.iceMode==='TURN'?
               t('No path found. Check the relay on both devices.','Nessun percorso. Verifica il relay su entrambi i dispositivi.','连接未建立，请检查两端的中继设置。'):
               t('Direct connection failed. Try a trusted TURN relay.','Connessione diretta non riuscita. Prova un relay TURN affidabile.','直连失败，可在传输设置中配置可信 TURN 中继。')
           }
           if(link&&!channelReady(link)&&['new','connecting','connected'].includes(link.pc.connectionState))return t('Connecting…','Connessione…','正在连接…')
           if(!channelReady(link))return t('Disconnected','Non connesso','未连接')
           return link.progress?t('Receiving blocks','Blocchi in ricezione','接收数据块')+' · '+link.progress:
             t('Connected','Connesso','已连接')+' · '+link.path
         }),meta)
         meta.append(el('small',t('Last confirmed copy','Ultima copia confermata','最近确认副本')+' · '+(lastAck?new Date(lastAck).toLocaleString():'—')))
         controls.append(pause('blocked',d.id))
         const network=el('button',t('Network settings','Impostazioni di rete','网络设置'),'btn')
         network.type='button'
         network.onclick=()=>{
           if(!networkInput.isConnected||visiblePeerIssue(run,d.id)!=='direct-stalled')return
           networkInput.closest('details').open=true
           networkInput.focus()
         }
         const updateNetwork=()=>{
           if(visiblePeerIssue(run,d.id)==='direct-stalled'){
             if(!network.parentElement)controls.prepend(network)
           }else network.remove()
         }
         updates.push(updateNetwork)
         updateNetwork()
       }
       const revoke=button(t('Revoke','Revoca','撤销'),async()=>{
         if(await ask(t('Revoke access? Offline copies will remain.','Revocare? Le copie offline rimarranno.','撤销访问权限？无法清除已保存的离线副本。')))await act('revoke')()
       })
       revoke.classList.add('btn--danger')
       controls.append(revoke)
       item.append(controls)
     }
     fleet.append(item)
   }
   function pause(key,id){
     const list=cfg[key]
     return toggle(t('Pause','Pausa','暂停'),list.includes(id),v=>run.configure({[key]:v?[...list,id]:list.filter(x=>x!==id)}))
   }
   if(run.status==='trusted'){
     const sync=el('section',undefined,'nk-device-sync-panel')
     root.append(sync)
     const section=(name,...items)=>{
       const group=el('details'),body=el('div')
       body.style.cssText='display:grid;gap:12px;padding-block:12px;min-width:0'
       body.append(...items);group.append(el('summary',name),body);sync.append(group)
     }
     const line=(k,en,it,zh)=>toggle(t(en,it,zh),cfg[k],async v=>{
       if(k==='trim'&&v&&!await ask(t('Remove older confirmed sync snapshots automatically? This cannot be undone. Workspace history is unchanged.','Rimuovere automaticamente le vecchie copie confermate? Operazione irreversibile. La cronologia locale resta invariata.','自动清理较早且已获确认的同步快照？清理不可撤销，工作区保存历史不受影响。')))return
       await run.configure({[k]:v})
       if(k==='background'||k==='enabled')notify()
     })
     sync.append(el('h3',t('Device Sync','Sincronizzazione','设备同步')),el('small',t('Only selected projects. Receiving also allows forwarding to trusted devices. Local originals are never replaced.','Solo progetti selezionati. Le copie ricevute possono essere inoltrate ai dispositivi autorizzati. Gli originali restano intatti.','默认只发送选中项目。接收副本后允许转发给可信设备。工作区原件不会被覆盖。')),
       line('enabled','Automatic sync','Sincronizzazione automatica','自动同步'),
       line('accept','Receive and relay','Ricevi e inoltra','接收并中转'),
       button(t('Sync now','Sincronizza ora','立即同步'),async()=>{run.wake();await run.tick()},true))
     sync.lastElementChild.disabled=!run.active
     if(!run.compatible)sync.append(el('p',t('This browser lacks WebRTC or gzip streams. Open a supported browser to transfer projects.','WebRTC o gzip non disponibili. Usa un browser compatibile per trasferire progetti.','浏览器缺少 WebRTC 或 gzip 流支持，请改用支持这些功能的浏览器传输项目。'),'nk-context'))
     if(run.compatible&&cfg.enabled&&!run.active)sync.append(el('p',t('Waiting for network, power or workspace availability.','In attesa di rete, alimentazione o area di lavoro disponibile.','等待网络、电量或工作区恢复可用。')))
     const [links,revs]=await Promise.all([db.list('l:'),run.repo.all()])
     if(seq!==epoch||!run)return
     if(window.WS){
       const scope=el('select')
       scope.setAttribute('aria-label',t('Scope','Ambito','范围'))
       for(const [id,label] of [['selected',t('Choose projects','Scegli progetti','仅选中项目')],['future',t('Also new projects','Anche nuovi progetti','也同步未来项目')],['all',t('All local projects','Tutti i progetti','全部本地项目')]])scope.append(new Option(label,id,false,id===cfg.scope))
       scope.onchange=async()=>{
         if(scope.value!=='selected'&&!await ask(scope.selectedOptions[0].text+'?')){scope.value=cfg.scope;return}
         await run.configure({scope:scope.value,existing:scope.value==='future'?WS.list().map(p=>p.id):[]})
         await render()
       }
       section(t('Local projects','Progetti locali','本地项目'),scope,...WS.list().filter(p=>!p.temporary&&!p.deleted).map(p=>{
         const link=links.find(l=>l.local===p.id&&!l.detached)
         return row(el('span',p.name),link?pause('paused',link.project):button(t('Include','Includi','加入同步'),()=>run.select(p.id)))
       }))
     }
     const copiesPanel=el('section',undefined,'nk-synced-copies')
     const tips=heads(revs)
     if(tips.length){
       copiesPanel.append(el('h3',t('Synced copies','Copie sincronizzate','同步副本')))
       root.append(copiesPanel)
     }
     const trustedNames=new Map(run.devices.filter(d=>d.status==='trusted').map(d=>[d.id,d.name]))
     const copiesByTip=new Map(tips.map(r=>[r.id,[]]))
     const byProject=new Map()
     for(const r of tips){
       if(!byProject.has(r.meta.project))byProject.set(r.meta.project,[])
       byProject.get(r.meta.project).push(r)
     }
     for(const a of acks){
       const name=trustedNames.get(a.peer)
       if(name)copiesByTip.get(a.id)?.push(name)
     }
     for(const r of tips){
       const obj=await run.repo.read(r),project=r.meta.project
       if(seq!==epoch||!run)return
       const siblings=byProject.get(project)
       const copies=copiesByTip.get(r.id)
       const card=el('div',undefined,'nk-device-card')
       card.append(el('strong',obj.name+' · '+r.id.slice(0,9)),el('p',r.meta.deleted?t('Tombstone','Eliminato','已标记删除'):copies.length?t('Confirmed','Confermato','已确认')+' · '+copies.join(', '):t('Local copy · no remote receipt','Copia locale · nessuna conferma remota','本地副本 · 暂无远端确认')))
       const controls=row(pause('paused',project))
       if(window.WS&&!r.meta.deleted)controls.append(button(t('Open as new copy','Apri come copia','作为新副本打开'),async()=>{
         const local=await run.checkout(r.id);await WS.open(local,'er')
       }))
       if(siblings.length>1){
         if(window.nkDeviceModels){
           const other=await run.repo.read(siblings.find(x=>x.id!==r.id))
           try{
             const diff=window.nkDeviceModels.compare(other,obj,t)
             for(const summary of diff.slice(0,12))card.append(el('p',summary))
           }catch{/* Keep both branches available even for unsupported drafts. */}
         }
         card.append(el('p',t('Conflict · all branches retained','Conflitto · versioni conservate','冲突 · 所有分支均已保留')))
         if(siblings[0]===r)await conflictForm(revs,siblings,card)
         controls.append(button(t('Keep this version','Mantieni questa versione','采用此版本'),async()=>{
           if(await ask(obj.name+' · '+r.id.slice(0,9)+'?'))await run.resolve(r.id,r.meta.deleted,siblings.map(x=>x.id))
         }))
       }else controls.append(button(r.meta.deleted?t('Restore','Ripristina','恢复'):t('Mark deleted on devices','Segna eliminato sui dispositivi','在各设备标记删除'),async()=>{
         if(await ask(obj.name+' · '+t('Sync copies only. Keep local projects and history?','Solo copie sincronizzate. Conservare originali e cronologia?','仅影响同步副本，保留本地项目和历史。确认？')))await run.resolve(r.id,!r.meta.deleted,[r.id])
       }))
       card.append(controls)
       if(window.WS&&siblings[0]===r){
         const older=ordered(revs.filter(x=>x.meta.project===project)).reverse().filter(x=>!x.meta.deleted&&!x.compact&&!siblings.includes(x))
         if(older.length){
           const archive=el('details')
           archive.append(el('summary',t('Earlier copies','Copie precedenti','历史副本')+' · '+older.length))
           for(const old of older)archive.append(button(t('Open as copy','Apri copia','打开副本')+' · '+old.id.slice(0,9),async()=>{
             const local=await run.checkout(old.id)
             await WS.open(local,'er')
           }))
           card.append(archive)
         }
       }
       copiesPanel.append(card)
     }
     if(window.__TAURI_INTERNALS__){
       const startup=enabled=>window.__TAURI_INTERNALS__.invoke('device_startup',{enabled})
       const value=await startup(null).catch(()=>null)
       if(value!==null)sync.append(toggle(t('Open NKDB at system login','Apri NKDB al login di sistema','登录系统时启动 NKDB'),value,async v=>{ensure(await startup(v)===v)}))
     }
     const [turn,u]=input('TURN URL'),[user,n]=input('TURN '+t('User','Utente','用户名')),[password,p]=input('TURN '+t('Temporary credential','Credenziale temporanea','临时凭据'),'','password')
     const [space,limit]=input(t('Storage limit','Limite spazio','存储上限')+' (MiB)',cfg.limit,'number')
     const [speed,rate]=input(t('Upload limit','Limite invio','上传限速')+' (KB/s)',cfg.rate,'number')
     section(t('Transfer settings','Trasferimento','传输设置'),...nativeLan?[line('lan','LAN discovery · allow cached trust for 1 hour offline','Rilevamento LAN · fiducia offline per 1 ora','局域网发现 · 允许离线沿用授权 1 小时')]:[],line('trim','Auto-clean confirmed sync history · keep the latest 30 per project, pins and branches','Pulisci cronologia confermata · conserva le ultime 30 versioni, quelle fissate e i rami','自动清理已确认的同步历史 · 每项目保留最近 30 版、置顶和分支'),line('history','Include saved history','Includi cronologia','包含已保存历史'),...companion&&!window.NKCompanion?[]:[line('background','Allow background and minimize to tray on desktop close','Consenti attività in background e riduci a icona alla chiusura','允许后台同步，桌面端关闭窗口后最小化到托盘')],line('wifi','Wi-Fi or Ethernet only','Solo Wi-Fi o Ethernet','仅 Wi-Fi 或有线网络'),line('battery','Pause at low battery','Pausa con batteria scarica','低电量暂停'),space,speed,
       button(t('Save','Salva','保存'),()=>{ensure(+limit.value>0&&+rate.value>=0);return run.configure({limit:+limit.value,rate:+rate.value})}),
       el('p',run.iceMode?
         t('Active for this session','Attivo per questa sessione','本次会话已启用')+' · '+run.iceMode:
         t('No STUN or TURN configured. Across networks, try STUN on both devices. If direct connections fail, use a trusted TURN relay.',
           'STUN e TURN non configurati. Tra reti diverse prova STUN su entrambi i dispositivi. Se la connessione diretta non riesce, usa un relay TURN affidabile.',
           '尚未配置 STUN 或 TURN。跨网时可在两端配置 STUN，直连失败时请使用可信的 TURN 中继。'),'nk-context'),
       stun,turn,user,password,button(t('Apply ICE for this session','Applica ICE per la sessione','本次会话应用 ICE 设置'),()=>{
         const list=[]
         networkInput.value=networkInput.value.trim();u.value=u.value.trim()
         if(networkInput.value){ensure(/^stuns?:/.test(networkInput.value));list.push({urls:networkInput.value})}
         if(u.value){ensure(/^turns?:/.test(u.value));list.push({urls:u.value,username:n.value,credential:p.value})}
         new RTCPeerConnection({iceServers:list}).close();run.setIce(list)
       }))
   }
   }
   if(page==='account'&&(auth.public||run.status==='trusted')){
     const security=el('section',undefined,'nk-security')
     root.append(security)
     const bindings=['google','github'].map(provider=>{
       const methods=auth.public?auth.bound:run.bound
       const linked=methods.includes(provider),name=provider==='google'?'Google':'GitHub'
       const label=(linked?t('Unlink','Scollega','解除绑定'):t('Link','Collega','绑定'))+' '+name
       const b=button(label,async()=>{
         if(!linked)return auth.public?startPublic(provider,true):authorize(provider)
         if(await ask(label+'?')){await auth.api('unlink',{provider});await run.tick()}
       })
       const entry=el('div',undefined,'nk-binding')
       const method=el('div')
       method.append(el('strong',name),el('small',linked?t('Linked','Collegato','已绑定'):t('Not linked','Non collegato','未绑定')))
       b.setAttribute('aria-label',label)
       b.textContent=linked?t('Unlink','Scollega','解除绑定'):t('Link','Collega','绑定')
       entry.append(loginIcon(name),method,b)
       b.classList.add('nk-provider')
       b.disabled=linked&&methods.length<2
       if(b.disabled)method.lastChild.textContent=t('Only sign-in method','Unico metodo di accesso','唯一登录方式')
       return entry
     })
     const erase=button(t('Delete account','Elimina account','注销账号'),async()=>{
       const client=auth,active=run,ticket=client.session?.ticket
       if(!ticket||active.status!=='trusted')return false
       const message=t('Delete this account and revoke access on all devices? Local copies will remain. This cannot be undone.',
         'Eliminare questo account e revocare tutti i dispositivi? Le copie locali restano. Questa azione è irreversibile.',
         '注销此账号并撤销全部设备授权？本地副本会保留。此操作不可撤销。')
       const ok=await window.nkConfirmAccountRemoval(t,message,{
         source:erase,hold:true,label:t('Hold to delete','Tieni premuto per eliminare','长按注销')
       })
       if(!erase.isConnected)return false
       if(!ok){
         if(!document.querySelector('dialog.nk-removal')&&document.activeElement===document.body){
           erase.disabled=false
           erase.focus({preventScroll:true})
         }
         return false
       }
       const current=await client.current()
       if(!erase.isConnected||route()!=='account'||document.hidden)return false
       if(auth!==client||run!==active||active.status!=='trusted'||current?.ticket!==ticket||client.session?.ticket!==ticket)throw Error('401')
       await client.api('erase')
       active.stop()
       await active.repo.db.del('grant')
       await client.db.del('session')
       if(auth!==client||run!==active)return false
       auth=null;run=null;refresh=null;notify();go('login')
     })
     erase.classList.add('btn--danger','nk-erase-account')
     erase.setAttribute('aria-haspopup','dialog')
     erase.disabled=run.status!=='trusted'
     const danger=el('div',undefined,'nk-account-danger')
     danger.append(el('small',t('Permanently remove your account and revoke device access.',
       'Elimina definitivamente il tuo account e revoca gli accessi dei dispositivi.',
       '永久注销账号并撤销所有设备授权。')),erase)
     security.append(el('h3',t('Account security','Sicurezza account','账号安全')),...bindings,danger)
   }
 }
 if(seq!==epoch||!modal)return
 const switching=!companion&&signed&&page!==modal.dataset.ready&&
   ['account','devices'].includes(page)&&['account','devices'].includes(modal.dataset.ready)
 const open=switching?[]:[...modal.querySelectorAll('details')].map(e=>e.open)
 for(const box of root.querySelectorAll('input:not([type=checkbox]),select,label,.ws-row,button')){
   box.style.maxWidth='100%'
   box.style.minWidth='0'
   box.style.boxSizing='border-box'
   if(box.matches('.ws-row'))box.style.flexWrap='wrap'
   if(box.matches('button'))box.style.whiteSpace='normal'
 }
 endHero?.();endHero=undefined
 modal.dataset.page=page
 document.title=heading+' · NKDB'
 const first=modal.dataset.ready!==page
 if(page==='login'){
   const layout=loginScene(root)
   modal.replaceChildren(layout)
   heroMotion(layout,first)
 }else{
   const previous=switching&&modal.querySelector('.nk-account-body')
   if(previous){
     // Commit a tab only after its async data is ready. Keep the same focus,
     // navigation strip and identity while replacing just the tab content.
     const bar=previous.querySelector('header')
     const profile=previous.querySelector('.nk-profile')
     const incoming=root.querySelector('.nk-profile')
     bar.querySelector('h1').textContent=heading
     const back=bar.querySelector('.nk-back')
     if(back)back.href=page==='devices'?'#/account':modal.dataset.back||'#/tools/projects'
     for(const a of bar.querySelectorAll('nav a:not(.nk-back)')){
       if(a.hash===location.hash)a.setAttribute('aria-current','page')
       else a.removeAttribute('aria-current')
     }
     header.remove()
     if(profile&&incoming){
       if(profile.textContent===incoming.textContent)incoming.remove()
       else profile.remove()
     }
     for(const child of [...previous.children])if(child!==bar&&child!==profile)child.remove()
     previous.append(...root.childNodes)
   }else modal.replaceChildren(root)
   const m=window.nkMotion
   if(first&&companion&&m?.enabled('page')&&!document.querySelector('.nk-workspace-tour')){
     for(const [i,node] of [...root.querySelectorAll('.nk-identity,.nk-device-card,.nk-overview,.nk-security')].slice(0,5).entries()){
       m.track(node.animate([{opacity:.42,translate:'0 7px'},{opacity:1,translate:'0 0'}],{duration:m.ms(225),delay:m.ms(i*24),easing:'cubic-bezier(.2,.8,.25,1)',fill:'backwards'}))
     }
   }
 }
 modal.dataset.ready=page
 modal.querySelectorAll('details').forEach((d,i)=>{if(i<open.length)d.open=open[i]})
 modal.scrollTop=switching?0:scroll
}
function restoreLegacy(){
 return button(t('Return to private service','Torna al servizio privato','返回旧服务'),async()=>{
   const value=serviceOrigin(localStorage.getItem('nkdb:previous-origin')||'')
   if(value&&await ask(t('Switch services without moving projects?','Cambiare servizio senza spostare progetti?','切换回旧服务，项目保留在原处？'))){
     await selectService(value);location.reload()
   }
   return false
 })
}
let departing
async function startPublic(provider,link){
 const page=link?'account':companion?'devices':destination
 const url=await beginPublic(provider,page,link)
 if(window.NKCompanion){login='public';NKCompanion.authorize(url);return}
 if(window.__TAURI_INTERNALS__){
   login='public'
   const id=pendingAuth().id
   window.__TAURI_INTERNALS__.invoke('device_authorize',{url}).then(code=>receiveNative(code,id)).catch(()=>{if(pendingAuth()?.id===id){cancelAuth();login=null;failure(Error('PUBLIC'));render()}})
   return
 }
 departing=ownPending()?.id
 location.assign(url)
 return false
}
async function receiveNative(code,id=pendingAuth()?.id){
 if(!id||pendingAuth()?.id!==id)return
 try{
   const record=await completePublic({code,id})
   await activate(record)
   if(modal?.isConnected&&route()===record.target)await mount(modal)
 }catch(e){login=null;failure(e);await render()}
}
async function activate(record){
 await connect(publicOrigin)
 if(phone){
   ensure(auth?.session,'PUBLIC')
   login=null
   if(route()==='login'&&!record.link)confirmation={page:'login',client:auth}
   return
 }
 ensure(run,'PUBLIC')
 if(!record.link)confirmation={page:record.target,client:auth}
 login=null
 await run.tick()
 if(run&&route()!==record.target)go(record.target)
}
async function authorize(provider){
 const url=new URL(await auth.begin(provider))
 ensure(['https://accounts.google.com','https://github.com'].includes(url.origin))
 login=url.href
 if(window.NKCompanion)NKCompanion.authorize(login)
 else if(window.__TAURI_INTERNALS__)await window.__TAURI_INTERNALS__.invoke('device_authorize',{url:login})
 else window.open(login,'_blank','noopener,noreferrer')
}
window.addEventListener('nkdb-device-pause',()=>run?.configure({enabled:false}).then(notify))
const ready=(async()=>{
 if(window.nkPublicReturn){
   const linking=pendingAuth()?.link
   try{
     const record=await completePublic(window.nkPublicReturn())
     await activate(record)
     return
   }catch(e){
     if(!linking)throw e
     failure(e)
   }
 }
 const origin=await selectedService()
 if(origin){
   await connect(origin)
   if(run)await run.tick()
   notify()
 }
})().catch(failure)
// Skip the transient account skeleton only after authentication has settled.
// Keep the original URL replacement and the post-login destination.
let resolved=false
ready.then(()=>{resolved=true},()=>{})
if(!companion)window.nkRedirectSignedOut=page=>{
 if(!resolved||auth?.session||route()!==page||!['account','devices'].includes(page))return false
 destination=page
 go('login')
 return true
}
window.addEventListener('nk:public-user',e=>{
 if(auth?.public&&auth.session.account!==e.detail){
   run?.stop();auth=run=refresh=null
   if(phone&&modal?.isConnected){confirmation=null;render().catch(failure);return}
   if(modal?.isConnected)go('login')
 }
})
window.addEventListener('storage',e=>{
 if(e.key===pref&&e.newValue!==auth?.endpoint){
   run?.stop();auth=run=refresh=null
   if(modal?.isConnected){modal.replaceChildren();location.reload();return}
 }
 if(e.key==='nkdb:oauth:pending'&&!e.newValue&&modal?.isConnected&&route()==='login'&&localStorage.getItem(pref)===publicOrigin)location.reload()
})
window.addEventListener('pageshow',e=>{
 if(!e.persisted||!departing)return
 const id=departing
 departing=undefined
 if(ownPending()?.id===id)cancelAuth(id).then(()=>{login=null;return render()}).catch(failure)
})
if(window.NKCompanion){
 window.addEventListener('pagehide',event=>{if(!event.persisted)updateCompanion(null)})
 const consume=()=>{const code=NKCompanion.takeCallback?.();if(code)receiveNative(code)}
 window.addEventListener('nk:oauth',consume)
 ready.then(consume)
}
let mountTicket=0
async function mount(host){
 const ticket=++mountTicket
 if(modal===host&&!companion&&route()!==host.dataset.ready){epoch++;refresh=null}
 if(confirmation&&route()!==confirmation.page&&route()!=='login')confirmation=null
 if(!companion&&modal!==host){refresh=login=pairCode=null;epoch++}
 modal=host
 host.dataset.i18nSkip=''
 await ready
 if(ticket!==mountTicket||host!==modal||!host.isConnected)return
 const client=auth
 if(client?.session&&(await client.current())?.ticket!==client.session?.ticket&&client===auth){run?.stop();auth=run=null;refresh=null;notify()}
 if(ticket!==mountTicket||host!==modal||!host.isConnected)return
 if(!auth?.session&&route()!=='login'){
   destination=route()==='devices'?'devices':'account'
   go('login');return
 }
 if(!phone&&auth?.session&&route()==='login'&&!document.querySelector('.nk-workspace-tour')){go('account');return}
 if(!phone&&auth?.session&&route()==='login'){
   const body=el('div',undefined,'nk-account-body'),header=el('header')
   header.append(el('h1',t('Signed in','Accesso effettuato','已登录')))
   body.append(header,linkTo(t('Account','Account','账号'),'#/account'),linkTo(t('Devices','Dispositivi','设备'),'#/devices'))
   host.replaceChildren(body);return
 }
 if(!phone&&auth?.session&&(!['account','devices'].includes(route()))){go('account');return}
 await render()
 // Browser OAuth leaves this document. Only allocate the effect on confirmation.
 if(confirmation&&modal===host&&host.isConnected&&confirmation.client===auth&&
    route()===confirmation.page&&host.dataset.page===confirmation.page){
   confirmation=null
   const content=host.querySelector('.nk-account-body')
   if(!content)return
   const box=content.getBoundingClientRect()
   const top=Math.max(0,box.top),bottom=Math.min(innerHeight,box.bottom)
   const left=Math.max(0,box.left),right=Math.min(innerWidth,box.right)
   if(top>=bottom||left>=right)return
   arrive(content)
   const timing={confirmationObserved:performance.now()}
   Reflect.set(window,Symbol.for('nkdb.aurora.login.timing'),timing)
   saveAurora({x:(left+right)/2,y:(top+bottom)/2},timing)
 }
}
window.addEventListener('nk:account-page',e=>{
 const host=e.detail
 const timer=setTimeout(()=>{
   if(host===modal&&host.isConnected&&!host.firstChild)host.textContent=t('Loading…','Caricamento…','加载中…')
 },150)
 mount(host).catch(failure).finally(()=>clearTimeout(timer))
})
window.addEventListener('ddb:lang',()=>render().catch(failure))
// The router may already have mounted the new form in this event.
window.addEventListener('hashchange',event=>{
 if(phone&&route()!=='login')confirmation=null
 if(event.newURL&&event.newURL!==location.href)return
 if(!companion&&modal?.isConnected)return
 modal=refresh=login=pairCode=null;epoch++
 if(companion)mount(companion).catch(failure)
})
if(companion)mount(companion).catch(failure)
