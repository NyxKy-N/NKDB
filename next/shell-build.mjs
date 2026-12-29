import {loadingPanel} from './loading-panel.mjs'
import {parse} from 'parse5'
import {readFileSync,writeFileSync} from 'node:fs'
import {transformWithEsbuild} from 'vite'

// This bootstrap runs at the old shell position after all body markup. Wait
// for model hints before requesting either entry. A newly corrected tablet
// may still be controlled by the previous compact installation while offline.
function chooseShell(placeholder){
  // The service-worker version check and shell download can both take time
  // on a cold refresh. Render the same structure before either starts.
  const key=location.hash.match(/^#\/(?:tools\/)?(er|translater|noer|ra|projects|report|changelog|devices|account|login)(?:$|[/?])/)
  const host=key&&document.getElementById('view')
  const lang=(document.documentElement.lang||navigator.language).slice(0,2)
  if(host&&!host.firstElementChild){
    host.append(placeholder(key[1],lang==='zh'?'加载中…':lang==='it'?'Caricamento…':'Loading…'))
  }
  const load=()=>{
    const script=document.createElement('script')
    const compact=navigator.serviceWorker?.controller?.scriptURL.endsWith('/sw.js?profile=phone')
    if(compact&&!navigator.onLine)window.nkPhone=true
    script.src=window.nkPhone?'assets/js/phone-shell.js':'assets/js/shell.js'
    if(compact&&!window.nkPhone)script.onerror=()=>{
      window.nkPhone=true
      load()
    }
    if(host&&!script.onerror)script.onerror=()=>{
      if(!host.querySelector('.router-loading'))return
      const note=document.createElement('p'),retry=document.createElement('button')
      note.setAttribute('role','alert')
      note.textContent=lang==='zh'?'页面加载失败':lang==='it'?'Caricamento non riuscito':'Could not load the page'
      retry.type='button'
      retry.className='btn'
      retry.textContent=lang==='zh'?'重试':lang==='it'?'Riprova':'Retry'
      retry.onclick=()=>location.reload()
      host.replaceChildren(note,retry)
    }
    document.body.append(script)
  }
  const start=()=>window.nkFormReady?window.nkFormReady.then(load):load()
  const sw=navigator.serviceWorker
  // Check before mounting on an explicit refresh only. Existing tabs stay
  // on their pinned shell until their own reload, even with unsaved edits.
  if(location.origin!=='http://localhost:4174'||!sw?.controller||!navigator.onLine||
     performance.getEntriesByType('navigation')[0]?.type!=='reload')return start()
  async function check(){
    const controller=sw.controller
    const base=new URL('./',document.baseURI)
    const reg=await sw.getRegistration()
    if(!reg||reg.scope!==base.href)return false
    const channel=new MessageChannel()
    const active=new Promise(resolve=>{
      channel.port1.onmessage=e=>resolve(e.data?.revision)
      controller.postMessage({type:'NKDB_RELEASE'},[channel.port2])
    })
    const response=await fetch(new URL('assets/js/version.js?check=preview',base),
      {cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(1500)})
    const revision=response.ok&&(await response.text()).match(/NKDB_BUILD='([0-9a-f]{16})'/)?.[1]
    if(!revision)return false
    if(revision===await active){
      // Activation may have overtaken navigation. This document could still
      // belong to the previous client generation despite its new controller.
      const pinned=await fetch(new URL('assets/js/version.js',base),{cache:'no-store'})
      return pinned.ok&&!(await pinned.text()).includes("NKDB_BUILD='"+revision+"'")
    }
    const changed=new Promise(resolve=>sw.addEventListener('controllerchange',()=>resolve(true),{once:true}))
    if(sw.controller!==controller)return true
    await reg.update()
    return changed
  }
  Promise.race([check(),new Promise(resolve=>setTimeout(()=>resolve(false),8000))])
    .then(changed=>changed?location.reload():start(),start)
}

// Use the same entry order as the standalone site, after the Exam pass and
// native migration guards. Leave the visual markup and external config intact.
export async function packShell(out,phone){
  const entry=out+'/index.html'
  const html=readFileSync(entry,'utf8')
  const child=(root,name)=>root.childNodes.find(el=>el.tagName===name)
  const body=child(child(parse(html,{sourceCodeLocationInfo:true}),'html'),'body')
  const scripts=body.childNodes.filter(el=>el.tagName==='script')
  const names=scripts.map(el=>el.attrs.find(p=>p.name==='src')?.value)
  const expected=['version','core','i18n-dict','i18n','live','workspace','router','app','site-update']
  if(names.length!==expected.length||expected.some((key,i)=>names[i]!=='assets/js/'+key+'.js'))
    throw Error('Review shell dependency order before packaging')
  const parts=await Promise.all(names.map(async name=>{
    const code=readFileSync(out+'/'+name,'utf8')
    return name.endsWith('i18n-dict.js')?(await transformWithEsbuild(code,name,{loader:'js',minifyWhitespace:true})).code:code
  }))
  const bundle=list=>';(()=>{\n'+list.join('\n;\n')+'\n})();\n'
  writeFileSync(out+'/assets/js/shell.js',bundle(parts))
  writeFileSync(out+'/assets/js/phone-shell.js',bundle([parts[0],parts[2],parts[3],phone]))
  let result=html
  for(const node of [...scripts].reverse()){
    const tag=node===scripts[0]?'<script>('+chooseShell.toString()+')('+loadingPanel.toString()+')</script>':''
    result=result.slice(0,node.sourceCodeLocation.startOffset)+tag+result.slice(node.sourceCodeLocation.endOffset)
  }
  writeFileSync(entry,result)
}
