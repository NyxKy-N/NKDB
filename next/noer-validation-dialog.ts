import {generateSampleDocument,validateDocument,type Collection} from './noer-schema'
import {createPanelStore,reactElement,type UIElement} from './react-ui'
import type {Translate} from './projects'

type ValidationUI={
  toast:(message:string,status?:string)=>void
  modal:(props:{title:string,content:UIElement,wide?:boolean,onMount:(panel:HTMLElement,close:()=>void)=>void})=>void
}
type Result={ok:boolean,title:string,errors?:{path:string,message:string}[]}

export function validationDialog(col:Collection,collectionKeyMap:()=>Map<string,string>,ui:ValidationUI,
  t:Translate,copy:(text:string)=>Promise<boolean>){
  const store=createPanelStore()
  const source=store.field(''),result=store.field<Result|undefined>(undefined),limit=store.field(50)
  let close:()=>void
  function check(){
    limit.value=50
    const text=source.value
    if(text.length>2**20||new TextEncoder().encode(text).length>2**20){
      result.value={ok:false,title:t('JSON exceeds 1 MiB','JSON supera 1 MiB','JSON 超过 1 MiB')}
      return
    }
    let parsed:unknown
    try{parsed=JSON.parse(text)}
    catch{
      result.value={ok:false,title:t('JSON syntax error','Errore di sintassi JSON','JSON 语法错误')}
      return
    }
    const res=validateDocument(col,parsed,collectionKeyMap())
    result.value=res.ok
      ?{ok:true,title:'✓ '+t('Valid document for collection "'+col.name+'".','Documento valido per la collezione "'+col.name+'".','校验通过：该 JSON 文档符合集合「'+col.name+'」的模式约束。')}
      :{ok:false,title:'✕ '+t(res.errors.length+' validation error(s)','Errori di validazione: '+res.errors.length,'发现 '+res.errors.length+' 处校验错误'),errors:res.errors}
  }
  function generate(){
    try{
      source.value=JSON.stringify(generateSampleDocument(col,collectionKeyMap()),null,2)
      check()
    }catch{
      result.value={ok:false,title:t('Cannot generate a valid sample. Check constraints and size limits.','Impossibile generare un esempio valido. Controlla vincoli e limiti.','无法生成有效示例，请检查约束和生成上限。')}
    }
  }
  async function copySample(){
    let ok=false
    try{ok=await copy(source.value)}catch{/* Clipboard access may be unavailable. */}
    ui.toast(ok?t('Copied JSON','JSON copiato','已复制 JSON'):t('Copy failed','Copia non riuscita','复制失败'),ok?'ok':'err')
  }
  const Panel=store.view(()=>{
    const status=result.value,errors=status?.errors??[]
    return reactElement('div',{style:{display:'grid',gap:10}},
      reactElement('div',{style:{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}},
        reactElement('button',{type:'button',className:'btn btn--sm','data-vj-gen':'',onClick:generate},t('Generate sample','Genera esempio','生成示例')),
        reactElement('button',{type:'button',className:'btn btn--sm btn--primary','data-vj-run':'',onClick:check},t('Validate','Valida','校验')),
        reactElement('button',{type:'button',className:'btn btn--sm','data-vj-copy':'',onClick:copySample},t('Copy JSON','Copia JSON','复制 JSON'))),
      reactElement('textarea',{'data-vj-input':'','aria-label':t('JSON sample','Esempio JSON','JSON 样本'),spellCheck:false,
        value:source.value,onChange:(e:{currentTarget:HTMLTextAreaElement})=>{source.value=e.currentTarget.value;result.value=undefined},
        style:{width:'100%',minHeight:220,fontFamily:'var(--mono)',fontSize:12,lineHeight:1.45,padding:10,border:'1px solid var(--border-strong)',borderRadius:'var(--radius-sm)',background:'var(--surface)',color:'var(--ink)',boxSizing:'border-box',resize:'vertical'}}),
      reactElement('div',{'data-vj-out':'',role:'status',style:{display:'grid',gap:6,maxHeight:180,overflow:'auto',padding:'8px 10px',borderRadius:'var(--radius-sm)',border:'1px solid var(--border)',background:'var(--surface)'}},
        status&&reactElement('div',{style:{color:status.ok?'var(--ok)':'var(--danger)',fontSize:12.5,fontWeight:600}},status.title),
        errors.slice(0,limit.value).map((error,key)=>reactElement('div',{key,style:{display:'flex',gap:8,alignItems:'baseline',fontSize:12,borderTop:'1px solid var(--border)',paddingTop:4}},
          reactElement('code',{style:{fontFamily:'var(--mono)',fontWeight:600,color:'var(--ink)',whiteSpace:'normal',overflowWrap:'anywhere'}},error.path),
          reactElement('span',{style:{color:'var(--danger)',overflowWrap:'anywhere'}},error.message))),
        errors.length>limit.value&&reactElement('button',{type:'button',className:'btn btn--sm',onClick:()=>{limit.value+=50}},t('Show more errors','Mostra altri errori','显示更多错误'))),
      reactElement('div',{style:{display:'flex',justifyContent:'flex-end'}},
        reactElement('button',{type:'button',className:'btn','data-vj-close':'',onClick:()=>close()},t('Close','Chiudi','关闭'))))
  })
  generate()
  ui.modal({title:t('Validate JSON sample · ','Valida esempio JSON · ','校验 JSON 样本 · ')+col.name,
    wide:true,content:reactElement(Panel,null),onMount(_panel,dismiss){close=dismiss}})
}
