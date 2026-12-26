import {checkDdlOrder,preserveDDL} from './ddl-roundtrip'
import type {Table} from './tables'
import {reverseSchema,diagramText,sqliteChanges} from './physical-design'
import {erToNoerDraft} from './noer-schema'
import {chaseDesign} from './chase-design'

type T=(en:string,it:string,zh:string)=>string
export function sqlPanel(host:HTMLElement,initial:string,t:T,signal:AbortSignal){
  const area=document.createElement('textarea'),out=document.createElement('pre')
  area.rows=9
  area.style.width='100%'
  area.spellcheck=false
  area.value=initial
  area.setAttribute('aria-label','SQLite')
  out.style.cssText='max-height:28vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere'
  out.setAttribute('role','status')
  const run=document.createElement('button')
  run.type='button'
  run.textContent=t('Run in memory','Esegui in memoria','在内存中执行')
  let timer=0,worker:Worker|undefined
  function stop(){
    clearTimeout(timer)
    worker?.terminate()
    worker=undefined
  }
  function execute(){
    stop()
    if(signal.aborted||!host.isConnected)return
    if(area.value.length>500000||/^\s*-- ERROR:/m.test(area.value)){
      out.textContent=t('Check DDL or size','Verifica DDL o dimensione','检查 DDL 或输入长度')
      return
    }
    out.textContent='…'
    const w=worker=new Worker(new URL('assets/js/sqlite-lab-worker.js',document.baseURI))
    function finish(s:string){
      if(worker!==w)return
      stop()
      out.textContent=s
    }
    w.onmessage=e=>finish(String(e.data))
    w.onerror=e=>finish(e.message)
    timer=window.setTimeout(()=>finish('SQLite timeout · 4s'),4000)
    w.postMessage(area.value)
  }
  run.onclick=execute
  area.oninput=()=>{stop();timer=window.setTimeout(execute,650)}
  signal.addEventListener('abort',stop,{once:true})
  const plan=document.createElement('button')
  plan.type='button'
  plan.textContent=t('Query plan','Piano di esecuzione','查询计划')
  plan.onclick=()=>{
    const start=area.selectionStart,end=area.selectionEnd
    const query=area.value.slice(start,end).trim().replace(/;$/,'')
    if(!/^SELECT\b/i.test(query)||query.includes(';')){
      stop()
      out.textContent=t('Select one SELECT statement first','Seleziona prima una query SELECT','请先选中一条 SELECT 查询')
      return
    }
    const original=area.value
    area.value=original.slice(0,start)+'EXPLAIN QUERY PLAN '+query+';'
    execute()
    area.value=original
    area.setSelectionRange(start,end)
  }
  host.append(area,run,plan,out)
  return {area,out,execute,stop}
}

export function designLab(button:HTMLButtonElement,tables:Table[],name:string,ddl:string,t:T,route:AbortSignal,uid:(k:string)=>string,snapshot:{tables?:Table[]}){
  const d=document.createElement('dialog')
  d.className='ws-dialog'
  d.style.cssText='width:min(760px,94vw);max-height:90dvh;overflow:auto'
  const title=document.createElement('h2')
  title.textContent='SQLite · '+name
  const actions=document.createElement('div')
  actions.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-block:12px'
  const panel=document.createElement('section')
  d.append(title,actions,panel)
  document.body.append(d)
  const lifetime=new AbortController()
  const close=()=>{lifetime.abort();d.remove();if(button.isConnected)button.focus()}
  route.addEventListener('abort',close,{signal:lifetime.signal})
  d.onclose=close
  const {out,execute,stop}=sqlPanel(panel,ddl,t,lifetime.signal)
  function action(label:string,fn:()=>void){
    const b=document.createElement('button')
    b.type='button';b.textContent=label
    b.onclick=()=>{stop();try{fn()}catch(err){out.textContent=String(err)}}
    actions.append(b)
  }
  const download=(file:string,data:string)=>{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}))
    a.download=file;a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }
  action(t('Check SQL column and key order','Verifica ordine colonne e chiavi SQL','检查 SQL 列序与键顺序'),()=>{
    const mismatch=checkDdlOrder(ddl,tables)
    out.textContent=mismatch.length
      ?t('Order differs','Ordine diverso','顺序不一致')+' · '+mismatch.join(', ')
      :t('Column, primary, unique and foreign key order match','Ordine di colonne e chiavi primarie, univoche ed esterne confermato','列、主键、唯一键和外键顺序一致')
  })
  const sources=new Set(tables.map(table=>table._ddl).filter((s):s is string=>!!s))
  for(const [i,sql] of [...sources].entries())action(t('Original DDL','DDL originale','原始 DDL')+' '+(i+1),()=>download('source-'+(i+1)+'.sql',sql))
  if(sources.size===1)action(t('Export preserving SQL','Esporta preservando SQL','保留原文导出'),()=>{
    const result=preserveDDL([...sources][0],tables)
    out.textContent=result
    download('schema-preserved.sql',result)
  })
  action(t('Capture snapshot','Cattura istantanea','记录快照'),()=>{
    snapshot.tables=structuredClone(tables)
    out.textContent=t('Session snapshot saved','Istantanea della sessione salvata','已记录本次编辑会话快照')
  })
  action('ALTER · SQLite',()=>{
    if(!snapshot.tables)throw Error(t('Capture a snapshot first','Prima crea una istantanea','请先记录快照'))
    out.textContent=sqliteChanges(snapshot.tables,tables)
    download('migration.sql',out.textContent)
  })
  for(const mermaid of [false,true])action(mermaid?'Mermaid':'DBML',()=>{
    out.textContent=diagramText(tables,mermaid)
    download(mermaid?'schema.mmd':'schema.dbml',out.textContent)
  })
  for(const doc of [false,true])action(doc?'→ noER':'→ designER',()=>{
    const model=reverseSchema(tables,name,uid)
    const result=doc?erToNoerDraft(model,{},uid).model:model
    download(doc?'schema.noer.json':'schema.er.json',JSON.stringify(result,null,2))
  })
  const chase=document.createElement('details')
  const summary=document.createElement('summary')
  summary.textContent='4NF · Chase'
  const select=document.createElement('select')
  select.setAttribute('aria-label',t('Table','Tabella','表'))
  tables.forEach((v,i)=>select.add(new Option(v.name,String(i))))
  const inputs=['A -> B; A ->> C','A,B; A,C'].map(label=>{
    const el=document.createElement('input')
    el.placeholder=label;el.setAttribute('aria-label',label)
    return el
  })
  const score=document.createElement('button')
  score.textContent='Chase'
  score.onclick=()=>{
    stop()
    try{out.textContent=JSON.stringify(chaseDesign(tables[select.selectedIndex].attrs.map(a=>a.name),inputs[0].value,inputs[1].value),null,2)}
    catch(e){out.textContent=String(e)}
  }
  chase.append(summary,select,...inputs,score)
  panel.before(chase)
  action(t('Close','Chiudi','关闭'),()=>d.close())
  d.showModal()
  execute()
}
