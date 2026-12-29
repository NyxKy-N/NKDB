import {cookieSite,cookieChoice,cookieChoiceKey,chooseCookies} from './language-cookie'
import {readPreferences} from './motion-policy'
import type {Translate} from './projects'

export function cookieDrawer(t:Translate,language:()=>string,trigger?:HTMLElement){
  if(!cookieSite()||(!trigger&&cookieChoice()))return ()=>{}
  const life=new AbortController(),signal=life.signal
  const root=document.createElement('aside')
  root.className='nk-cookie'
  root.dataset.i18nSkip=''
  root.innerHTML=`<div class="nk-cookie-sheet">
    <div class="nk-cookie-track">
    <button type="button" class="nk-cookie-toggle" aria-expanded="false" aria-controls="nk-cookie-options">
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
    <path d="M13 2a10 10 0 1 0 9 10 5 5 0 0 1-5-5 5 5 0 0 1-4-5Z"/><path stroke-width="3" stroke-linecap="round" d="M8 9h0m6 7h0m-6-1h0"/></svg>
    <span>Cookies</span><strong></strong><i aria-hidden="true"></i></button>
    <div id="nk-cookie-options" inert>
      <p></p><p></p>
      <div class="nk-cookie-actions"><button type="button"></button><button type="button"></button></div>
    </div></div></div>`
  const [toggle,reject,accept]=root.querySelectorAll('button')
  const [question,details]=root.querySelectorAll('p')
  const options=root.querySelector<HTMLElement>('#nk-cookie-options')!
  const prefs=readPreferences()
  if(!['reduced','off'].includes(prefs.mode)&&!prefs.disabled.includes('dialog')){
    root.dataset.motion=''
    root.style.setProperty('--cookie-rate',String(1/prefs.speed))
  }
  function labels(){
    const title=t('Cookie preferences','Preferenze cookie','Cookie 偏好')
    root.setAttribute('aria-label',title)
    root.querySelector('strong')!.textContent=title
    toggle.setAttribute('aria-label',title)
    question.textContent=t(
      'Allow a cookie to remember your language for 180 days?',
      'Vuoi usare un cookie per ricordare la lingua per 180 giorni?',
      '允许使用 Cookie 记住你的语言 180 天吗？')
    details.textContent=t(
      'Only the language cookie is optional. Projects and offline files stay in browser storage. Change this choice in Settings.',
      'Il cookie è facoltativo e ricorda solo la lingua. Progetti e file offline restano nel browser. Puoi cambiare scelta nelle Impostazioni.',
      '可选 Cookie 只用于记住语言。项目和离线文件由浏览器单独保存。可在「设置」中更改选择。')
    reject.textContent=t('Decline','Rifiuta','不允许')
    accept.textContent=t('Allow','Consenti','允许')
    const choice=cookieChoice()
    reject.setAttribute('aria-pressed',String(choice==='necessary'))
    accept.setAttribute('aria-pressed',String(choice==='language'))
  }
  labels()
  document.body.append(root)
  let timer=0,frame=0,disposing=false
  function dispose(){
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    life.abort()
    root.remove()
  }
  function expand(on:boolean){
    clearTimeout(timer)
    if(disposing)return
    if(!on&&options.contains(document.activeElement))toggle.focus({preventScroll:true})
    toggle.setAttribute('aria-expanded',String(on))
    root.toggleAttribute('data-open',on)
    options.inert=!on
  }
  function save(allowed:boolean){
    if(disposing)return
    chooseCookies(allowed?'language':'necessary',language())
    expand(false)
    disposing=true
    if(trigger?.isConnected)trigger.focus({preventScroll:true})
    root.setAttribute('inert','')
    root.dataset.saved=''
    Promise.allSettled(root.getAnimations({subtree:true}).map(a=>a.finished)).then(dispose)
  }
  toggle.onclick=e=>{
    expand(options.inert)
    if(!options.inert&&e.detail===0)reject.focus({preventScroll:true})
  }
  reject.onclick=()=>save(false)
  accept.onclick=()=>save(true)
  function outside(e:Event){
    if(!options.inert&&!root.contains(e.target as Node)&&e.target!==trigger)expand(false)
  }
  function escape(e:KeyboardEvent){
    if(e.key==='Escape'&&!options.inert){e.preventDefault();expand(false);toggle.focus({preventScroll:true})}
  }
  function listen(doc:Document){
    doc.addEventListener('keydown',escape,{signal})
    doc.addEventListener('pointerdown',outside,{capture:true,signal})
    doc.addEventListener('focusin',outside,{signal})
    doc.addEventListener('scroll',outside,{capture:true,signal,passive:true})
  }
  listen(document)
  const landing=document.querySelector<HTMLIFrameElement>('#nk-landing')
  landing?.addEventListener('load',()=>{if(landing.contentDocument)listen(landing.contentDocument)},{signal})
  window.addEventListener('ddb:lang',labels,{signal})
  window.addEventListener('storage',e=>{
    if(e.key!==null&&e.key!==cookieChoiceKey)return
    if(cookieChoice()&&!trigger)dispose()
    else labels()
  },{signal})
  // The home shell can mount before i18n restores the document language.
  function open(){
    labels()
    expand(true)
    if(trigger)reject.focus({preventScroll:true})
  }
  if(trigger)frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(open)})
  else timer=window.setTimeout(()=>{
    const welcome=document.querySelector('#nk-welcome')
    if(welcome)welcome.addEventListener('close',open,{once:true,signal})
    else open()
  },1600)
  return dispose
}
