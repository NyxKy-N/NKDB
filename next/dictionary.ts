import {domainEditor} from './domains'
import {h,render,ref,defineComponent} from 'vue'
import {showDialog,closeDialog} from './dialog-motion'
import {designIndex,dataType,renameFields,renameImpact,titles,type RenameImpactItem} from './design-index'
import type {Translate} from './projects'

export function dictionary<T>(original:T,t:Translate,signal:AbortSignal,commit:(data:T)=>Promise<void>,
  locate?:(target:{kind:string,id:string,attr?:string})=>void){
  const dialog=document.createElement('dialog')
  dialog.className='ws-dialog'
  dialog.style.width='min(46rem,94vw)'
  const title=t('Dictionary & checks','Dizionario e controlli','数据字典与检查')
  dialog.setAttribute('aria-label',title)
  const rows=designIndex(original,t)
  type Entry=typeof rows[number]
  const query=ref(''),errors=ref(false),page=ref(0),editing=ref(-1),name=ref(''),busy=ref(false),error=ref(''),selTick=ref(0)
  const selected=new Set<Entry>()
  const canEdit=(r:Entry)=>r.owner&&r.tool!=='ra'&&r.item.name&&r.item.id
  let linked:Entry[]=[]
  function begin(r:Entry){
    editing.value=rows.indexOf(r)
    name.value=r.item.name
    error.value=''
    selected.clear()
    selected.add(r)
    linked=rows.filter(v=>v===r||canEdit(v)&&(v.links.includes(r)||r.links.includes(v)))
    selTick.value++
  }
  async function apply(){
    if(signal.aborted||busy.value)return
    const copy=structuredClone(original)
    const preview=designIndex(copy,t)
    if(!renameFields(preview,new Set(preview.filter((_,i)=>selected.has(rows[i]))),name.value)){
      error.value=t('Check the name, selection and duplicate IDs.','Controlla nome, selezione e ID duplicati.','请检查名称、选择范围和重复 ID。')
      return
    }
    busy.value=true
    try{
      await commit(copy)
      if(dialog.open)closeDialog(dialog)
    }catch{
      error.value=t('Not saved. Reopen the project and check for conflicts.','Non salvato. Riapri il progetto e verifica i conflitti.','未保存，请重新打开项目并检查冲突。')
    }finally{busy.value=false}
  }
  const action=(text:string,fn:()=>void,disabled=false)=>h('button',{type:'button',class:'btn',disabled:disabled||busy.value,onClick:fn},text)
  const rename=t('Rename','Rinomina','重命名')
  const domains=ref(false),alpha=ref(false)
  const editor=(original as {er?:{model?:unknown}}).er?.model?defineComponent({setup:()=>{
    const form=domainEditor(original,t,async data=>{
    await commit(data)
    if(dialog.open)closeDialog(dialog)
    },()=>domains.value=false)
    return ()=>h(form)
  }}):null
  function download(result:Entry[],csv:boolean){
    const header=[t('Tool','Strumento','工具'),t('Field','Campo','字段'),t('Type','Tipo','类型'),t('Source','Origine','来源'),t('Issues','Problemi','问题')]
    const cells=[header,...result.map(r=>[titles[r.tool],r.path,dataType(r.item),r.links.map(v=>v.path).join(', '),r.issues.join(', ')])]
    const quote=(s:string)=>'"'+(/^\s*[=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
    const md=(s:string)=>s.replace(/[\r\n]+/g,' ').replaceAll('<','&lt;').replaceAll('|','&#124;')
    if(!csv)cells.splice(1,0,header.map(()=>'---'))
    const text=cells.map(row=>csv?row.map(quote).join(','):'| '+row.map(md).join(' | ')+' |').join('\r\n')
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([csv?'\uFEFF':'',text],{type:csv?'text/csv':'text/markdown'}))
    link.download='NKDB-dictionary.'+(csv?'csv':'md')
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
  const toolTitle=(k:RenameImpactItem['tool'])=>Object.hasOwn(titles,k)?titles[k as keyof typeof titles]:k==='report'?t('Report','Relazione','作业报告'):k.toUpperCase()
  const impactGroup=(heading:string,items:RenameImpactItem[],tone:'ok'|'warn'|'err'|'info')=>{
    if(!items.length)return null
    const border=tone==='err'?'var(--danger)':tone==='warn'?'var(--warn,#c97a16)':tone==='ok'?'var(--accent)':'var(--border)'
    return h('div',{style:{borderInlineStart:'3px solid '+border,paddingInlineStart:'10px',marginBlock:'6px',display:'grid',gap:'4px'}},[
      h('strong',{style:{fontSize:'12px'}},heading+' ('+items.length+')'),
      ...items.slice(0,12).map(it=>h('small',{style:{overflowWrap:'anywhere'}},toolTitle(it.tool)+' · '+it.path+' — '+it.detail)),
      items.length>12?h('small','… +'+(items.length-12)):null
    ])
  }
  const view=defineComponent({setup:()=>()=>{
    const result=rows.filter(r=>(!errors.value||r.issues.length)&&[titles[r.tool],r.path,dataType(r.item),...r.issues].join(' ').toLowerCase().includes(query.value.toLowerCase()))
    if(alpha.value)result.sort((a,b)=>a.path.localeCompare(b.path))
    const start=page.value*30
    void selTick.value
    const impact=editing.value>=0?renameImpact(original,rows,selected,name.value,t):null
    return h('div',{style:{display:'grid',gap:'12px'}},[
      h('div',{class:'ws-row'},[h('h2',title),action(t('Close','Chiudi','关闭'),()=>closeDialog(dialog))]),
      domains.value&&editor?h(editor):editing.value>=0?h('div',{style:{display:'grid',gap:'8px'}},[
        h('label',[rename,h('input',{value:name.value,disabled:busy.value,onInput:(e:Event)=>name.value=(e.target as HTMLInputElement).value})]),
        ...linked.map(r=>h('label',{class:'ws-row'},[
          h('input',{type:'checkbox',checked:selected.has(r),disabled:busy.value,onChange:(e:Event)=>{
            if((e.target as HTMLInputElement).checked)selected.add(r)
            else selected.delete(r)
            selTick.value++
          }}),
          titles[r.tool]+' · '+r.path+' → '+name.value.trim()
        ])),
        impact?h('div',{style:{maxHeight:'28vh',overflow:'auto',padding:'8px',border:'1px solid var(--border)',borderRadius:'10px'}},[
          impactGroup(t('Blocking issues','Problemi bloccanti','阻塞问题'),impact.blocking,'err'),
          impactGroup(t('Direct changes','Modifiche dirette','直接变更'),impact.direct,'ok'),
          impactGroup(t('Indirect references','Riferimenti indiretti','间接影响'),impact.indirect,'info'),
          impactGroup(t('Free text & expressions (manual review)','Testo libero ed espressioni (verifica manuale)','自由文本与表达式（需人工核对）'),impact.indeterminate,'warn')
        ]):null,
        h('p',t('Only selected fields and their structured references change. Free text, expressions and reports are never modified automatically.','Cambiano solo i campi selezionati e i riferimenti strutturati. Testo libero, espressioni e relazioni non vengono modificati automaticamente.','仅修改所选字段及其结构化外键/索引引用。自由文本、查询表达式与报告备注不会自动修改。')),
        h('p',{role:'alert'},error.value),
        h('div',{class:'ws-row'},[action(t('Cancel','Annulla','取消'),()=>editing.value=-1),action(t('Apply','Applica','应用'),apply,!name.value.trim()||!!impact?.blocking.length)])
      ]):h('div',[
        h('div',{class:'ws-row'},[
          h('input',{type:'search','aria-label':title,placeholder:t('Search','Cerca','搜索'),value:query.value,onInput:(e:Event)=>{query.value=(e.target as HTMLInputElement).value;page.value=0}}),
          action('A–Z',()=>{alpha.value=!alpha.value;page.value=0}),
          editor?action('Domain',()=>domains.value=true):null,
          action('CSV',()=>download(result,true)),action('Markdown',()=>download(result,false)),
          action(t('Issues','Problemi','问题')+' · '+rows.filter(r=>r.issues.length).length,()=>{errors.value=!errors.value;page.value=0})
        ]),
        h('div',{style:{maxHeight:'52vh',overflow:'auto'},key:page.value+query.value+errors.value},
          result.slice(start,start+30).map(r=>h('div',{class:'store-item'},[
            h('div',{style:{overflowWrap:'anywhere',minWidth:0}},[
              h('small',titles[r.tool]+' · '+[dataType(r.item),r.item.key||r.item.pk?'PK':'',r.item._nn||r.item.required?'NOT NULL':'',r.item._uniq||r.item.unique?'UNIQUE':''].filter(Boolean).join(' ')),
              h('div',r.path),
              ...r.links.map(v=>h('small',' ← '+titles[v.tool]+' · '+v.path)),
              ...r.issues.map(msg=>h('div','⚠ '+msg))
            ]),
            canEdit(r)?action(rename,()=>begin(r)):null,
            locate&&r.tool==='er'?action(t('Locate','Trova','定位'),()=>{
              closeDialog(dialog)
              locate({kind:r.root.type||'entity',id:r.root.id,attr:r.owner?r.item.id:undefined})
            }):null
          ]))),
        h('div',{class:'ws-row'},[action(t('Previous','Indietro','上一页'),()=>page.value--,!start),
          result.length?String(start+1)+'–'+Math.min(start+30,result.length)+' / '+result.length:'0',
          action(t('Next','Avanti','下一页'),()=>page.value++,start+30>=result.length)])
      ])
    ])
  }})
  render(h(view),dialog)
  document.body.append(dialog)
  const dispose=()=>{signal.removeEventListener('abort',dispose);render(null,dialog);dialog.remove()}
  signal.addEventListener('abort',dispose,{once:true})
  dialog.onclose=dispose
  showDialog(dialog)
}
