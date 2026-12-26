import {primaryFields} from './tr-reference'
import {showDialog,closeDialog} from './dialog-motion'
import {h,render,ref,defineComponent,type VNode} from 'vue'
import type {AnalysisResult,DecompRelation} from './fd-worker'
type Translate=(en:string,it:string,zh:string)=>string
type Attr={id:string,name:string,pk?:boolean}
type Model={attrs:Attr[],name:string,dependencies?:{left:string[],right:string[]}[],atomic?:boolean}
export type AppliedRelation={name:string,attrs:string[],pk:string[],fds:string[]}
export type ApplyDecomp=(mode:'3nf'|'bcnf',relations:AppliedRelation[])=>boolean

function defaultRelationNames(base:string,rels:DecompRelation[],origPk:string[],existingNames:string[]):string[]{
 const cleanBase=base.trim()||'Table'
 const used=new Set(existingNames.map(n=>n.trim().toLowerCase()).filter(Boolean))
 const claim=(cand:string)=>{
  let name=cand
  let n=2
  while(used.has(name.toLowerCase())){name=cand+'_'+n;n++}
  used.add(name.toLowerCase())
  return name
 }
 if(rels.length===1)return [claim(cleanBase)]
 const origPkKey=origPk.length?origPk.slice().sort().join('\0'):''
 const primaryMatches=origPkKey
  ?rels.map((rel,i)=>((rel.keyAttrs[0]||[]).slice().sort().join('\0')===origPkKey?i:-1)).filter(i=>i>=0)
  :[]
 const primaryIdx=primaryMatches.length===1?primaryMatches[0]:-1
 const out:string[]=new Array(rels.length).fill('')
 if(primaryIdx>=0&&!used.has(cleanBase.toLowerCase())){
  out[primaryIdx]=claim(cleanBase)
 }
 rels.forEach((rel,idx)=>{
  if(out[idx])return
  const pk=rel.keyAttrs[0]||rel.attrs
  const hint=pk.length>=1&&pk.length<=2?pk.join('_').replace(/\s+/g,'_'):String(idx+1)
  out[idx]=claim(cleanBase+'_'+hint)
 })
 return out
}

export function dependencyDialog(
 t:Model,
 tr:Translate,
 signal:AbortSignal,
 commit:()=>void,
 applyDecomp?:ApplyDecomp,
 existingNames:string[]=[]
){
 const d=document.createElement('dialog')
 d.className='ws-dialog tr-model-dialog tr-fd-dialog'
 d.setAttribute('aria-labelledby','tr-fd-title')
 const original=JSON.stringify(t)
 const names=t.attrs.map(a=>a.name)
 const display=(ids:string[])=>ids.map(id=>t.attrs.find(a=>a.id===id)?.name||'?').join(', ')
 const draft=ref((t.dependencies||[]).map(r=>display(r.left)+' → '+display(r.right)).join('\n'))
 const atomic=ref(!!t.atomic),seed=ref(names[0]||''),message=ref(''),running=ref(false)
 const result=ref<AnalysisResult|null>(null)
 const errorMsg=ref('')
 const applyErr=ref('')
 const nf3Names=ref<string[]>([])
 const bcnfNames=ref<string[]>([])
 let worker:Worker|undefined
 const cancel=()=>{worker?.terminate();worker=undefined;running.value=false}
 const invalidate=()=>{cancel();message.value='';errorMsg.value='';applyErr.value='';result.value=null;nf3Names.value=[];bcnfNames.value=[]}

 const buildSummaryText=(r:AnalysisResult)=>{
  const lines=[
   tr('Normal form under stated dependencies','Forma normale con le dipendenze indicate','基于所给依赖的范式')+' · '+r.normal,
   tr('Candidate keys','Chiavi candidate','候选键')+' · '+r.keys.join(' / '),
   tr('Prime / non-prime','Primi / non primi','主属性 / 非主属性')+' · '+r.prime+' / '+r.nonprime,
   seed.value+'⁺ = '+r.closure+(r.superkey?' ✓ '+tr('Superkey','Superchiave','超键'):''),
   tr('Minimal cover','Copertura minima','最小覆盖')+' · '+r.cover.join(' / '),
   r.trivial.length?tr('Trivial','Banali','平凡依赖')+' · '+r.trivial.join(' / '):'',
   r.violation?tr('Violation','Violazione','违反依赖')+' · '+r.violation:''
  ]
  if(atomic.value){
   lines.push(
    tr('3NF synthesis','Sintesi 3NF','3NF 综合分解')+' · '+
    (r.nf3.lossless?tr('Lossless join','Senza perdita','无损连接'):tr('Lossy','Con perdita','有损'))+', '+
    (r.nf3.preserved?tr('Dependency preserving','Conserva le dipendenze','保持依赖'):tr('Lost dependencies','Dipendenze perse','丢失依赖')+': '+r.nf3.lost.join(' / '))+
    '\n'+r.split.map(s=>'('+s+')').join('\n')
   )
   lines.push(
    tr('BCNF decomposition','Decomposizione BCNF','BCNF 分解')+' · '+
    (r.bcnf.lossless?tr('Lossless join','Senza perdita','无损连接'):tr('Lossy','Con perdita','有损'))+', '+
    (r.bcnf.preserved?tr('Dependency preserving','Conserva le dipendenze','保持依赖'):tr('Dependencies NOT preserved','Dipendenze NON conservate','未保持全部依赖')+' ('+r.bcnf.lost.join(' / ')+')')+
    '\n'+r.bcnf.relations.map(rel=>'('+rel.label+')').join('\n')
   )
  }
  return lines.filter(Boolean).join('\n')
 }

 const analyze=(save:boolean)=>{
  invalidate()
  if(!draft.value.trim()&&save){apply([]);return}
  const job=worker=new Worker(new URL('assets/js/fd-worker.js',document.baseURI))
  running.value=true
  const errors:Record<string,string>={
   invalid:tr('Check field names and arrows','Verifica campi e frecce','检查字段名和箭头'),
   duplicate:tr('Duplicate dependency','Dipendenza duplicata','依赖重复'),
   unknown:tr('Insufficient dependencies','Dipendenze insufficienti','依赖信息不足'),
   budget:tr('Calculation limit reached. No complete result.','Limite di calcolo raggiunto. Risultato incompleto.','已达计算上限，无完整结论')
  }
  job.onerror=()=>{cancel();errorMsg.value=tr('Analysis failed','Analisi fallita','分析失败');message.value=errorMsg.value}
  job.onmessage=({data})=>{
   if(job!==worker)return
   if(data.progress!=null){message.value=data.progress+'%';return}
   cancel()
   if(data.error){errorMsg.value=errors[data.error]||errors.invalid;message.value=errorMsg.value;return}
   if(save){
    const ids=(s:string)=>[...new Set(s.split(',').flatMap(p=>names.includes(p.trim())?[p.trim()]:Array.from(p.trim())).map(n=>t.attrs[names.indexOf(n)].id))]
    apply(draft.value.split('\n').filter(l=>l.trim()).map(l=>{
     const [a,b]=l.split(/→|->/)
     return {left:ids(a),right:ids(b)}
    }))
    return
   }
   const r=data.result as AnalysisResult
   const origPk=primaryFields(t.attrs).map(a=>a.name)
   const base=(t.name||'Table').trim()||'Table'
   nf3Names.value=defaultRelationNames(base,r.nf3.relations,origPk,existingNames)
   bcnfNames.value=defaultRelationNames(base,r.bcnf.relations,origPk,existingNames)
   applyErr.value=''
   result.value=r
   message.value=buildSummaryText(r)
  }
  job.postMessage({text:draft.value,seed:seed.value,names,atomic:atomic.value})
 }

 const apply=(dependencies:Model['dependencies'])=>{
  if(original!==JSON.stringify(t)){errorMsg.value=tr('Reopen after model changes','Riapri dopo le modifiche','模型已变更，请重新打开');message.value=errorMsg.value;return}
  t.dependencies=dependencies;t.atomic=atomic.value;commit();closeDialog(d)
 }

 const onApplyDecomp=(mode:'3nf'|'bcnf',rels:DecompRelation[])=>{
  if(!applyDecomp)return
  applyErr.value=''
  if(original!==JSON.stringify(t)){
   errorMsg.value=tr('Reopen after model changes','Riapri dopo le modifiche','模型已变更，请重新打开')
   message.value=errorMsg.value
   return
  }
  const edited=(mode==='3nf'?nf3Names.value:bcnfNames.value)
  const base=(t.name||'Table').trim()||'Table'
  const chosen=rels.map((_,idx)=>String(edited[idx]??(rels.length===1?base:base+'_'+(idx+1))).trim())
  if(chosen.some(n=>!n)){
   applyErr.value=tr('Every resulting table must have a name','Ogni tabella risultante deve avere un nome','每张拆分后的表都需要填写表名')
   return
  }
  const seen=new Set<string>()
  for(const n of chosen){
   const k=n.toLowerCase()
   if(seen.has(k)){
    applyErr.value=tr('Resulting table names must be unique','I nomi delle tabelle risultanti devono essere univoci','拆分后的表名不能重复')
    return
   }
   seen.add(k)
  }
  const payload:AppliedRelation[]=rels.map((rel,idx)=>({
   name:chosen[idx],
   attrs:rel.attrs.slice(),
   pk:(rel.keyAttrs[0]||rel.attrs).slice(),
   fds:rel.fds.slice()
  }))
  if(applyDecomp(mode,payload))closeDialog(d)
  else applyErr.value=tr('Decomposition cancelled. Check references, indexes, generated columns and constraints spanning multiple relations.','Decomposizione annullata. Verifica riferimenti, indici, colonne generate e vincoli tra più relazioni.','已取消分解，请检查外键、索引、生成列和跨关系约束。')
 }

 const badge=(text:string,tone:'ok'|'warn'|'accent'='ok')=>{
  const color=tone==='warn'?'var(--danger)':tone==='accent'?'var(--accent)':'var(--ink)'
  const bg=tone==='warn'?'color-mix(in srgb,var(--danger) 14%,transparent)':tone==='accent'?'var(--accent-soft)':'color-mix(in srgb,currentColor 8%,transparent)'
  return h('span',{style:`display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;color:${color};background:${bg};border:1px solid color-mix(in srgb,${color} 28%,transparent)`},text)
 }

 const existingLower=new Set(existingNames.map(n=>n.trim().toLowerCase()).filter(Boolean))
 const renderRelationList=(rels:DecompRelation[],nameListRef:{value:string[]},mode:'3nf'|'bcnf'):VNode=>{
  const list=nameListRef.value
  const counts=new Map<string,number>()
  for(const n of list){
   const k=n.trim().toLowerCase()
   if(k)counts.set(k,(counts.get(k)||0)+1)
  }
  return h('div',{style:'display:grid;gap:6px;margin-top:6px'},rels.map((rel,i)=>{
   const curName=list[i]??''
   const k=curName.trim().toLowerCase()
   const dup=!k||(counts.get(k)||0)>1
   const collides=!!k&&existingLower.has(k)
   return h('div',{style:'padding:6px 8px;border-radius:8px;border:1px solid color-mix(in srgb,currentColor 14%,transparent);font-size:13px'},[
    h('div',{style:'display:flex;flex-wrap:wrap;gap:6px;align-items:center'},[
     applyDecomp
      ?h('input',{
        type:'text',
        value:curName,
        'aria-label':tr('Result table name','Nome tabella risultante','目标表名')+' · '+mode.toUpperCase()+' #'+(i+1),
        spellcheck:false,
        style:`width:160px;min-width:110px;padding:2px 6px;border-radius:6px;font:inherit;font-weight:600;background:transparent;color:inherit;border:1px solid ${dup?'var(--danger)':collides?'var(--accent)':'color-mix(in srgb,currentColor 22%,transparent)'}`,
        onInput:(e:Event)=>{
         const next=list.slice()
         next[i]=(e.target as HTMLInputElement).value
         nameListRef.value=next
         applyErr.value=''
        }
       })
      :h('b',curName||((t.name||'R')+'_'+(i+1))),
     h('span','('+rel.attrs.join(', ')+')'),
     rel.keys.length?h('small',{style:'opacity:.8'},tr('PK / Keys','PK / Chiavi','主键 / 候选键')+': '+rel.keys.join(' | ')):null,
     collides?h('small',{style:'color:var(--accent)'},tr('Will auto-suffix to avoid collision','Verrà aggiunto un suffisso per evitare conflitti','与现有表重名，应用时将自动追加后缀')):null
    ]),
    h('div',{style:'font-size:12px;opacity:.85;margin-top:2px'},
     tr('Projected FDs','FD proiettate','投影函数依赖')+': '+(rel.fds.length?rel.fds.join(' ; '):tr('None (all FDs trivial)','Nessuna (solo banali)','无（仅平凡依赖）'))
    )
   ])
  }))
 }

 const renderResults=(r:AnalysisResult):VNode=>{
  const sections:VNode[]=[
   h('div',{style:'display:grid;gap:4px;padding:10px;border-radius:10px;border:1px solid color-mix(in srgb,currentColor 16%,transparent);font-size:13px'},[
    h('div',{style:'display:flex;flex-wrap:wrap;gap:8px;align-items:center'},[
     h('b',tr('Normal form','Forma normale','范式判定')),
     badge(r.normal,'accent'),
     r.superkey?badge(seed.value+'⁺ '+tr('Superkey','Superchiave','超键'),'ok'):null
    ]),
    h('div',tr('Candidate keys','Chiavi candidate','候选键')+': '+r.keys.join(' / ')),
    h('div',tr('Prime / non-prime','Primi / non primi','主属性 / 非主属性')+': '+r.prime+' / '+r.nonprime),
    h('div',`${seed.value}⁺ = ${r.closure}`),
    h('div',tr('Minimal cover','Copertura minima','最小覆盖')+': '+r.cover.join(' ; ')),
    r.trivial.length?h('div',{style:'opacity:.8'},tr('Trivial','Banali','平凡依赖')+': '+r.trivial.join(' ; ')):null,
    r.violation?h('div',{style:'color:var(--danger)'},tr('Violation','Violazione','违反依赖')+': '+r.violation):null
   ].filter(Boolean) as VNode[])
  ]

  if(!atomic.value){
   sections.push(h('div',{style:'padding:8px 10px;border-radius:10px;border:1px solid color-mix(in srgb,var(--accent) 40%,transparent);font-size:13px'},
    tr('Confirm "All values are atomic" (1NF) to inspect 3NF synthesis and BCNF decomposition.',
       'Conferma "Tutti i valori sono atomici" (1NF) per visualizzare sintesi 3NF e decomposizione BCNF.',
       '勾选“所有值均为原子值”（满足 1NF）后，才展示 3NF 综合分解与 BCNF 分解方案。')
   ))
  }else{
   // Before / After baseline header
   sections.push(h('div',{style:'font-size:12px;opacity:.85'},
    tr('Before','Prima','分解前')+': '+t.name+' ('+names.join(', ')+')'
   ))

   // 3NF Synthesis card
   sections.push(h('section',{style:'padding:10px;border-radius:10px;border:1px solid color-mix(in srgb,currentColor 16%,transparent);display:grid;gap:6px'},[
    h('div',{style:'display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between'},[
     h('b',tr('3NF Synthesis (Bernstein)','Sintesi 3NF (Bernstein)','3NF 综合分解（Bernstein）')),
     h('div',{style:'display:flex;flex-wrap:wrap;gap:6px'},[
      badge(r.nf3.lossless?tr('Lossless join ✓','Senza perdita ✓','无损连接 ✓'):tr('Lossy ⚠','Con perdita ⚠','非无损 ⚠'),r.nf3.lossless?'ok':'warn'),
      badge(r.nf3.preserved?tr('Dependency preserving ✓','Conserva dipendenze ✓','保持依赖 ✓'):tr('Dependencies lost ⚠','Dipendenze perse ⚠','丢失依赖 ⚠'),r.nf3.preserved?'ok':'warn')
     ])
    ]),
    renderRelationList(r.nf3.relations,nf3Names,'3nf'),
    applyDecomp?h('div',{class:'ws-row',style:'justify-content:flex-end;margin-top:4px'},[
     h('button',{type:'button',class:'btn btn--sm',onClick:()=>onApplyDecomp('3nf',r.nf3.relations)},
      tr('Apply 3NF tables','Applica tabelle 3NF','一键应用 3NF 分解'))
    ]):null
   ].filter(Boolean) as VNode[]))

   // BCNF Decomposition card
   sections.push(h('section',{style:'padding:10px;border-radius:10px;border:1px solid color-mix(in srgb,currentColor 16%,transparent);display:grid;gap:6px'},[
    h('div',{style:'display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between'},[
     h('b',tr('BCNF Decomposition','Decomposizione BCNF','BCNF 分解')),
     h('div',{style:'display:flex;flex-wrap:wrap;gap:6px'},[
      badge(r.bcnf.lossless?tr('Lossless join ✓','Senza perdita ✓','无损连接 ✓'):tr('Lossy ⚠','Con perdita ⚠','非无损 ⚠'),r.bcnf.lossless?'ok':'warn'),
      badge(
       r.bcnf.preserved
        ?tr('Dependency preserving ✓','Conserva dipendenze ✓','保持依赖 ✓')
        :tr('Dependencies NOT preserved ⚠','Dipendenze NON conservate ⚠','未保持全部依赖 ⚠'),
       r.bcnf.preserved?'ok':'warn'
      )
     ])
    ]),
    !r.bcnf.preserved?h('div',{role:'alert',style:'padding:8px 10px;border-radius:8px;border:1px solid var(--danger);background:color-mix(in srgb,var(--danger) 10%,transparent);font-size:13px'},[
     h('b',{style:'color:var(--danger)'},tr('Warning — Lost dependencies in BCNF','Attenzione — Dipendenze perse in BCNF','警告 — BCNF 分解未能保持以下函数依赖')),
     h('div',{style:'margin-top:4px;font-family:monospace'},r.bcnf.lost.join('  |  '))
    ]):null,
    r.bcnf.alreadyBcnf
     ?h('div',{style:'font-size:13px;opacity:.85'},tr('Already in BCNF — no decomposition step needed.','Già in BCNF — nessuna decomposizione necessaria.','当前关系已满足 BCNF，无需拆分。'))
     :h('div',{style:'display:grid;gap:4px'},[
       h('div',{style:'font-size:12px;font-weight:600;opacity:.85'},tr('Derivation steps','Passaggi di decomposizione','分步推导过程')),
       ...r.bcnf.steps.map((st,i)=>h('div',{style:'font-size:12px;padding:5px 8px;border-radius:6px;background:color-mix(in srgb,currentColor 5%,transparent)'},[
        h('b',`${tr('Step','Passo','步骤')} ${i+1}: `),
        `(${st.relation}) `,
        h('span',{style:'color:var(--danger)'},tr('violates','viola','违反')+' '+st.violation),
        ` ⇒ (${st.split[0]}) , (${st.split[1]})`
       ]))
      ]),
    renderRelationList(r.bcnf.relations,bcnfNames,'bcnf'),
    applyErr.value?h('div',{role:'alert',style:'color:var(--danger);font-size:12px'},applyErr.value):null,
    applyDecomp?h('div',{class:'ws-row',style:'justify-content:flex-end;margin-top:4px'},[
     h('button',{type:'button',class:'btn btn--sm btn--primary',onClick:()=>onApplyDecomp('bcnf',r.bcnf.relations)},
      tr('Apply BCNF tables','Applica tabelle BCNF','一键应用 BCNF 分解'))
    ]):null
   ].filter(Boolean) as VNode[]))
  }

  return h('div',{style:'display:grid;gap:10px;max-height:42vh;overflow:auto;padding-inline-end:4px'},sections)
 }

 const app=defineComponent(()=>()=>h('div',{class:'tr-dialog-body'},[
  h('h2',{id:'tr-fd-title'},(t.name.trim()?t.name+' · ':'')+tr('Dependencies & Normal Forms','Dipendenze e forme normali','函数依赖与范式分解')),
  h('div',{class:'ws-row'},[...names,'→'].map(n=>h('button',{type:'button',class:'btn btn--sm',onClick:()=>{
   invalidate();draft.value+=(n==='→'?' → ':(/[^\n→\s]$/.test(draft.value)?', ':'')+n)
  }},n))),
  h('textarea',{'aria-label':tr('Functional dependencies','Dipendenze funzionali','函数依赖'),rows:4,value:draft.value,placeholder:'A, B → C',onInput:(e:Event)=>{invalidate();draft.value=(e.target as HTMLTextAreaElement).value}}),
  h('div',{style:'display:flex;flex-wrap:wrap;gap:12px;align-items:center'},[
   h('label',{style:'display:inline-flex;align-items:center;gap:6px'},[tr('Closure','Chiusura','闭包'),h('input',{value:seed.value,style:'width:140px',onInput:(e:Event)=>{invalidate();seed.value=(e.target as HTMLInputElement).value}})]),
   h('label',{style:'display:inline-flex;align-items:center;gap:6px'},[h('input',{type:'checkbox',checked:atomic.value,onChange:()=>{invalidate();atomic.value=!atomic.value}}),tr('All values are atomic (1NF)','Tutti i valori sono atomici (1NF)','所有值均为原子值（1NF）')])
  ]),
  result.value?renderResults(result.value):null,
  h('div',{role:'status',style:result.value?'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)':'white-space:pre-wrap;overflow-wrap:anywhere;max-height:24vh;overflow:auto;font-size:13px;'+(errorMsg.value?'color:var(--danger)':'')},message.value),
  h('div',{class:'ws-row tr-dialog-actions'},[
   h('button',{type:'button',class:'btn',onClick:()=>closeDialog(d)},tr('Close','Chiudi','关闭')),
   h('button',{type:'button',class:'btn',onClick:()=>running.value?invalidate():analyze(false)},running.value?tr('Cancel','Annulla','取消'):tr('Analyze','Analizza','分析')),
   h('button',{type:'button',class:'btn btn--primary',disabled:running.value,onClick:()=>analyze(true)},tr('Save','Salva','保存'))
  ])
 ]))
 const destroy=()=>{cancel();signal.removeEventListener('abort',destroy);render(null,d);d.remove()}
 d.onclose=destroy;signal.addEventListener('abort',destroy,{once:true})
 document.body.append(d);render(h(app),d);showDialog(d)
}
