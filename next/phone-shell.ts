import {routeLoading} from './route-loading'
import {mountLanding} from './landing'
import {cookieDrawer} from './cookie-preferences'
import {welcome} from './welcome'
import {phoneDestination} from './phone-policy'

declare const __EXAM__:boolean
type Lang='zh'|'en'|'it'
const app=window as Window&{DDB_I18N?:{lang:Lang,setLang:(v:string)=>void}}
const language=()=>app.DDB_I18N?.lang??'en'
const t=(en:string,it:string,zh:string)=>language()==='it'?it:language()==='zh'?zh:en
const view=document.querySelector<HTMLElement>('#view')!
const header=document.querySelector<HTMLElement>('.app-header')!
header.hidden=true
header.style.display='none'
document.documentElement.dataset.phoneOnly='1'
let leave:(()=>void)|undefined
let current='',generation=0
const scripts=new Map<string,Promise<void>>()
function load(name:string){
  let task=scripts.get(name)
  if(!task){
    task=new Promise<void>((ok,no)=>{
      const el=document.createElement('script')
      el.src='assets/js/'+name+'.js'
      el.onload=()=>ok()
      el.onerror=()=>{scripts.delete(name);el.remove();no(Error('offline'))}
      document.head.append(el)
    })
    scripts.set(name,task)
  }
  return task
}
function homeLink(){
  const link=document.createElement('a')
  link.textContent=t('Home','Home','首页')
  link.href='#/'
  return link
}
function notice(){
  const panel=document.createElement('section')
  panel.className='nk-phone-notice'
  panel.dataset.i18nSkip=''
  const message=document.createElement('p')
  message.textContent=t('Open the workspace on a computer, tablet or foldable device.',
    'Apri lo spazio di lavoro su un computer, un tablet o un dispositivo pieghevole.',
    '请在电脑、平板或折叠屏设备上打开工作区。')
  panel.append(message)
  if(!__EXAM__){
    const link=document.createElement('a')
    link.className='btn btn--primary'
    link.href='#/login'
    link.textContent=t('Sign in','Accedi','登录')
    panel.append(link)
  }
  return panel
}
function showHome(){
  document.title='NKDB · database design tools'
  welcome(language)
  const unmount=mountLanding(view,{
    language,change:v=>app.DDB_I18N?.setLang(v),
    preload:async()=>{},
    prepare(){view.replaceChildren(notice())},
    enter(){
      if(!__EXAM__)location.hash='#/login'
      else {
        const dialog=document.createElement('dialog')
        dialog.className='ws-dialog'
        const close=document.createElement('button')
        close.type='button'
        close.textContent=t('Close','Chiudi','关闭')
        close.onclick=()=>dialog.close()
        dialog.onclose=()=>dialog.remove()
        dialog.append(notice(),close)
        document.body.append(dialog)
        dialog.showModal()
      }
    }
  })
  const cookies=cookieDrawer(t,language)
  return ()=>{unmount();cookies()}
}
async function login(ticket:number){
  const host=document.createElement('section')
  host.className='nk-account'
  host.dataset.i18nSkip=''
  host.append(homeLink(),routeLoading('login',t('Loading…','Caricamento…','加载中…')))
  view.replaceChildren(host)
  try{
    await Promise.all([load('device-account'),load('motion').catch(()=>undefined)])
    if(ticket!==generation||!host.isConnected||location.hash!=='#/login')return
    window.nkMotion?.prepare('login')
    window.dispatchEvent(new CustomEvent('nk:account-page',{detail:host}))
    window.nkMotion?.route('login')
  }catch{
    if(ticket!==generation)return
    const retry=document.createElement('button')
    retry.type='button'
    retry.className='btn'
    retry.textContent=t('Retry sign-in','Riprova ad accedere','重新加载登录页')
    retry.onclick=()=>void login(++generation)
    host.replaceChildren(homeLink(),retry)
  }
}
function route(){
  const target=phoneDestination(location.hash,__EXAM__)
  if(location.hash!==target||location.search)history.replaceState(null,'',location.pathname+target)
  if(target===current)return
  current=target
  const ticket=++generation
  leave?.()
  leave=undefined
  view.replaceChildren()
  const home=target==='#/'
  document.body.dataset.route=home?'home':'login'
  if(home){
    window.nkMotion?.route('home')
    leave=showHome()
  }else if(!__EXAM__)void login(ticket)
}
async function installPhone(){
  const sw=navigator.serviceWorker
  if(!sw)return
  // A full installation already supports both entry points. Keep it when
  // hints temporarily disappear or a device returns from desktop mode.
  const reg=await sw.getRegistration()
  const desktop=new URL('./sw.js',document.baseURI).href
  const full=reg&&[reg.active,reg.waiting,reg.installing].some(worker=>worker?.scriptURL===desktop)
  await sw.register(full?'./sw.js':'./sw.js?profile=phone')
}
function start(){
  window.addEventListener('hashchange',route)
  window.addEventListener('pageshow',route)
  window.addEventListener('popstate',route)
  route()
  installPhone().catch(()=>{})
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true})
else start()
