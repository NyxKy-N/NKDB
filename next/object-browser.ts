import {designIndex,itemDescription,titles,type Row} from './design-index'
import {showDialog,closeDialog} from './dialog-motion'
import type {Project,Translate} from './projects'

// Index only explicit local searches. Do not retain project data after close.
export function browseObjects(projects:Project[],read:(id:string)=>Promise<{data:unknown}>,t:Translate,signal:AbortSignal){
  const dialog=document.createElement('dialog')
  dialog.className='ws-dialog'
  dialog.style.width='min(52rem,94vw)'
  const heading=document.createElement('h2'),input=document.createElement('input')
  const results=document.createElement('div'),status=document.createElement('p'),close=document.createElement('button')
  heading.textContent=t('Search local models','Cerca nei modelli locali','搜索本地模型')
  dialog.setAttribute('aria-label',heading.textContent)
  input.type='search';input.placeholder=t('Object or description','Oggetto o descrizione','对象或描述')
  input.setAttribute('aria-label',input.placeholder)
  input.style.width='100%'
  status.setAttribute('role','status')
  close.textContent=t('Close','Chiudi','关闭')
  close.onclick=()=>closeDialog(dialog)
  dialog.append(heading,input,status,results,close)
  document.body.append(dialog)
  let timer=0,version=0
  function stop(){
    ++version;clearTimeout(timer)
    signal.removeEventListener('abort',stop)
    dialog.remove()
  }
  dialog.onclose=stop
  signal.addEventListener('abort',stop,{once:true})
  const describe=(r:Row)=>titles[r.tool]+' · '+r.path
  async function search(term:string,token:number){
    let matches=0,failed=0
    for(const project of projects){
      if(project.deleted||project.temporary)continue
      if(token!==version||!dialog.open)return
      try{
        const data=(await read(project.id)).data
        if(token!==version||!dialog.open)return
        const rows=designIndex(data,t)
        const adj=new Map<Row,Set<Row>>(rows.map(r=>[r,new Set(r.links)]))
        for(const row of rows)for(const link of row.links)adj.get(link)?.add(row)
        for(const row of rows){
          const label=describe(row),note=itemDescription(row)
          if(!(label+' '+note).toLocaleLowerCase().includes(term))continue
          const box=document.createElement('details'),summary=document.createElement('summary')
          summary.textContent=project.name+' / '+label
          box.append(summary)
          const seen=new Set([row])
          for(const node of seen)for(const next of adj.get(node)??[])seen.add(next)
          seen.delete(row)
          for(const line of [note,...row.issues,...Array.from(seen,r=>'↔ '+describe(r))]){
            if(!line)continue
            const p=document.createElement('p');p.textContent=line;box.append(p)
          }
          if(!box.querySelector('p'))box.append(t('No explicit links','Nessun collegamento esplicito','无显式关联'))
          results.append(box)
          if(++matches===100)break
        }
      }catch{failed++}
      if(matches>=100)break
      await new Promise(resolve=>setTimeout(resolve,0))
    }
    if(token===version)status.textContent=t('Results','Risultati','结果')+' · '+matches+
      (matches===100?t(' (first 100)',' (primi 100)','（前 100 项）'):'')+
      (failed?' · '+t('Unreadable','Non leggibili','无法读取')+' '+failed:'')
  }
  input.oninput=()=>{
    clearTimeout(timer)
    const token=++version,term=input.value.trim().toLocaleLowerCase()
    results.replaceChildren()
    status.textContent=term?'…':''
    if(term)timer=window.setTimeout(()=>search(term,token),220)
  }
  showDialog(dialog);input.focus()
}
