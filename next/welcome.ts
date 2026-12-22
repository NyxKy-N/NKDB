import {readPreferences} from './motion-policy'
import {upgradeNotes} from './upgrade-notes'

type Language=keyof typeof upgradeNotes
const labels = {
  en:['What changed in NKDB 4','The four editors now share a Vue 3 workspace. Explore the changes, from project migration to real-time collaboration. You can reopen these notes in the changelog.','Expand all','Collapse all','Continue','Language'],
  zh:['NKDB 4 有哪些变化','四个编辑器改用 Vue 3 工作区。从旧项目迁移到多人协作，下面逐项介绍这次重构。以后可以在「更新日志」中重新查看。','展开全部','收起全部','继续使用','语言'],
  it:['Le novità di NKDB 4','I quattro editor condividono uno spazio di lavoro in Vue 3. Scopri le modifiche, dalla migrazione dei progetti alla collaborazione in tempo reale. Puoi rileggere queste note nella cronologia delle versioni.','Espandi tutto','Comprimi tutto','Continua','Lingua']
}
const key='nkdb:welcome:4'
let started=false
export function welcome(language:()=>Language){
  if(started||window.top!==window)return
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',()=>welcome(language),{once:true})
    return
  }
  started=true
  function seen(){
    try{return localStorage.getItem(key)==='seen'}catch{return false}
  }
  if(seen())return
  const intro=document.getElementById('nk-intro')
  const delay=intro?.dataset.show?Math.max(0,Number(intro.dataset.show)+1350-performance.now()):0
  setTimeout(()=>{
    if(seen()||location.hash!=='#/'||!document.getElementById('nk-landing')){started=false;return}
    const dialog=document.createElement('dialog')
    dialog.id='nk-welcome'
    dialog.dataset.i18nSkip=''
    dialog.setAttribute('aria-labelledby','nk-heading')
    dialog.innerHTML='<header><strong>NK.<span>DB</span></strong><select class="nk-language"><option lang="en" value="en">English</option><option lang="zh" value="zh">简体中文</option><option lang="it" value="it">Italiano</option></select></header><article tabindex="0"><small>3.x → 4.0.0</small><h1 id="nk-heading"></h1><p></p><div></div></article><footer><button></button><button autofocus></button></footer>'
    const menu=dialog.querySelector('select')!
    const content=dialog.querySelector('article')!
    const list=content.querySelector('div')!
    const [toggle,done]=dialog.querySelectorAll('button')
    const groups:HTMLDetailsElement[]=[]
    function draw(lang:Language){
      const words=labels[lang]
      dialog.lang=lang
      menu.value=lang
      menu.setAttribute('aria-label',words[5])
      content.querySelector('h1')!.textContent=words[0]
      content.querySelector('p')!.textContent=words[1]
      done.textContent=words[4]
      const prev=groups.map(g=>g.open)
      list.replaceChildren()
      groups.length=0
      const expanded=()=>groups.every(g=>g.open)
      const update=()=>{toggle.textContent=words[expanded()?3:2]}
      for(const [i,section] of upgradeNotes[lang].entries()){
        const group=document.createElement('details')
        group.open=prev[i]??(i===0)
        const summary=document.createElement('summary')
        const number=document.createElement('small')
        number.textContent=String(i+1).padStart(2,'0')
        summary.append(number,section.title)
        const ul=document.createElement('ul')
        for(const text of section.items){
          const li=document.createElement('li')
          li.textContent=text
          ul.append(li)
        }
        group.append(summary,ul)
        group.ontoggle=update
        summary.addEventListener('click',()=>group.style.removeProperty('--fold-delay'))
        list.append(group)
        groups.push(group)
      }
      toggle.onclick=()=>{
        const open=!expanded()
        for(const [i,g] of groups.entries()){
          g.style.setProperty('--fold-delay',Math.min(110,i*22)/pref.speed+'ms')
          g.open=open
        }
        content.scrollTop=0
        update()
      }
      update()
    }
    menu.onchange=()=>draw(menu.value as Language)
    draw(language())
    // The browser queues the native close event. A fast navigation or locale
    // change can otherwise leave the previous modal mounted for another frame.
    const leave=()=>finish('route')
    const hidden=()=>{
      if(document.hidden&&dialog.hasAttribute('data-leaving'))finish('read')
    }
    const finish=(reason:string)=>{
      dialog.onclose=null
      window.removeEventListener('hashchange',leave)
      window.removeEventListener('pagehide',leave)
      document.removeEventListener('visibilitychange',hidden)
      if(dialog.open)dialog.close(reason)
      if(reason!=='route'){
        try{localStorage.setItem(key,'seen')}catch{}
      }else started=false
      dialog.remove()
      if(reason!=='route')document.getElementById('nk-landing')?.focus({preventScroll:true})
    }
    // Landing intentionally does not import the editor motion runtime.
    const pref=window.nkMotion?.read()??readPreferences()
    const quiet=matchMedia('(prefers-reduced-motion:reduce),(forced-colors:active)').matches||
      document.documentElement.hasAttribute('data-nk-economy')||pref.mode==='off'||pref.mode==='reduced'||document.documentElement.hasAttribute('data-room-static')
    dialog.style.setProperty('--welcome-rate',String(1/pref.speed))
    dialog.toggleAttribute('data-fold',!quiet&&!pref.disabled.includes('page'))
    const animate=!quiet&&!pref.disabled.includes('dialog')
    dialog.toggleAttribute('data-animate',animate)
    if(!animate)dialog.style.animation='none'
    function dismiss(){
      if(!animate||document.hidden)return finish('read')
      if(dialog.hasAttribute('data-leaving'))return
      dialog.setAttribute('data-leaving','')
      const exit=dialog.getAnimations().find(a=>a instanceof CSSAnimation&&a.animationName==='nk-welcome-out')
      if(!exit)return finish('read')
      const complete=()=>{if(dialog.open)finish('read')}
      exit.finished.then(complete,complete)
    }
    done.onclick=dismiss
    dialog.oncancel=e=>{e.preventDefault();dismiss()}
    dialog.onclose=()=>finish(dialog.returnValue)
    window.addEventListener('hashchange',leave)
    window.addEventListener('pagehide',leave)
    document.addEventListener('visibilitychange',hidden)
    document.body.append(dialog)
    dialog.showModal()
  },delay)
}
