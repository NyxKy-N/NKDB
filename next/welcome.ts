import {readPreferences} from './motion-policy'
declare const DEEPDB_VERSION:string
const labels = {
  en:['Welcome to NKDB','Start a project or open a local copy in Projects. All four editors share the same workspace.','Expand all','Collapse all','Continue','Language'],
  zh:['欢迎使用 NKDB','在项目中心新建项目，或打开本地副本。四个编辑器共用同一个工作区。','展开全部','收起全部','继续使用','语言'],
  it:['Benvenuto in NKDB','Crea un progetto o apri una copia locale dal centro progetti. I quattro editor condividono lo stesso spazio di lavoro.','Espandi tutto','Comprimi tutto','Continua','Lingua']
}
type Language=keyof typeof labels
const sections={
  zh:[
    ['打开已有项目','迁移旧项目之前，请先导出备份。在预览版中使用副本，保留原文件。'],
    ['保存与离线使用','保存会写入当前设备。更换设备或清除浏览器数据前，请导出需要保留的项目。'],
    ['从检查结果定位对象','在 designER 的「检查」中选择一条问题，即可定位相应对象。问题与建议分开统计。'],
    ['预览与导出报告','在作业报告中跳到分页预览，检查版面后导出。返回编辑时可以接着修改。']
  ],
  en:[
    ['Open an existing project','Export a backup before migrating older projects. In preview builds, work on copies and keep the original files.'],
    ['Save and work offline','Saving writes to this device. Export your projects before switching devices or clearing browser data.'],
    ['Find an object from a check','In designER, select an issue in Checks to locate the object. Issues and suggestions are counted separately.'],
    ['Preview and export a report','Jump to the page preview in your report and review the layout before exporting. Return to editing to pick up where you left off.']
  ],
  it:[
    ['Apri un progetto esistente','Esporta un backup prima di migrare i vecchi progetti. Nelle versioni di anteprima lavora su copie e conserva i file originali.'],
    ['Salva e lavora offline','Il salvataggio avviene su questo dispositivo. Esporta i progetti prima di cambiare dispositivo o cancellare i dati del browser.'],
    ['Individua un oggetto','In designER seleziona un problema nei controlli per individuare l’oggetto. Problemi e suggerimenti hanno conteggi separati.'],
    ['Anteprima ed esportazione','Vai all’anteprima delle pagine della relazione e controlla il layout prima di esportare. Puoi poi tornare al punto che stavi modificando.']
  ]
} satisfies Record<Language,[string,string][]>
// Keep the original dismissal key so an upgrade does not interrupt returning users.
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
    dialog.innerHTML='<header><strong>NK.<span>DB</span></strong><select class="nk-language"><option lang="en" value="en">English</option><option lang="zh" value="zh">简体中文</option><option lang="it" value="it">Italiano</option></select></header><article tabindex="0"><small></small><h1 id="nk-heading"></h1><p></p><div></div></article><footer><button></button><button autofocus></button></footer>'
    const menu=dialog.querySelector('select')!
    const content=dialog.querySelector('article')!
    content.querySelector('small')!.textContent='NKDB · v'+DEEPDB_VERSION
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
      for(const [i,[title,body]] of sections[lang].entries()){
        const group=document.createElement('details')
        group.open=prev[i]??(i===0)
        const summary=document.createElement('summary')
        const number=document.createElement('small')
        number.textContent=String(i+1).padStart(2,'0')
        summary.append(number,title)
        const ul=document.createElement('ul')
        const item=document.createElement('li')
        item.textContent=body
        ul.append(item)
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
