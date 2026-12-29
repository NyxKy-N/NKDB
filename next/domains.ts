import {createPanelStore,reactElement,nativeRef} from './react-ui'
import type {Translate} from './projects'
import {designIndex,sqlDomainToNoerType} from './design-index'
import {SAFE_TYPE_RE,safeSqlExpr} from './reference-model'

export type Domain={id:string,name:string,type:string,description:string,min:string,max:string,values:string,defaultValue:string}
type Data={er?:{model?:{domains?:Domain[]}}}
type Rows=ReturnType<typeof designIndex>
const empty=():Domain=>({id:'',name:'',type:'VARCHAR(255)',description:'',min:'',max:'',values:'',defaultValue:''})

const isNumericType=(type:string)=>/^(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|DECIMAL|NUMERIC|NUMBER|FLOAT|DOUBLE|DOUBLE\s+PRECISION|REAL|SERIAL|BIGSERIAL|SMALLSERIAL)\b/i.test(type.trim())
const isBoolType=(type:string)=>/^(?:BOOL|BOOLEAN|BIT)\b/i.test(type.trim())
const isStringType=(type:string)=>/^(?:N?(?:VAR)?CHAR|VARCHAR2|NVARCHAR2|TEXT|CLOB|NCLOB|UUID|UNIQUEIDENTIFIER)\b/i.test(type.trim())
const isSqlKeywordLiteral=(v:string)=>/^(?:TRUE|FALSE|NULL|CURRENT_TIMESTAMP|CURRENT_DATE|CURRENT_TIME|LOCALTIME|LOCALTIMESTAMP|CURRENT_USER|USER|SYSDATE)$/i.test(v)
const isNumericLiteral=(v:string)=>/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(v)
const quoteSqlStr=(v:string)=>"'"+v.replace(/[\r\n\0]/g,' ').replace(/'/g,"''")+"'"
const NOER_NUMERIC_TYPES=/*#__PURE__*/new Set(['integer','long','decimal128','double','number'])

function unquoteSqlLiteral(raw:string):string{
  const v=String(raw||'').trim()
  if(v.length>=2&&v.startsWith("'")&&v.endsWith("'"))return v.slice(1,-1).replaceAll("''","'")
  return v
}

function coerceNoerScalar(raw:string,noerType:string):unknown{
  const v=unquoteSqlLiteral(raw)
  if(NOER_NUMERIC_TYPES.has(noerType)&&isNumericLiteral(v))return Number(v)
  if(noerType==='boolean'){
    const lower=v.toLowerCase()
    if(lower==='true'||lower==='1')return true
    if(lower==='false'||lower==='0')return false
  }
  return v
}

export function mapSqlTypeToNoerType(sqlType:string):{type:string,maxLength?:number}{
  const upper=String(sqlType||'').trim().toUpperCase().replace(/\s+/g,' ')
  const lenMatch=/^(?:N?(?:VAR)?CHAR|VARCHAR2|NVARCHAR2|CHARACTER\s+VARYING)\s*\(\s*(\d+)\s*\)/.exec(upper)
  const type=sqlDomainToNoerType(upper)
  if(type==='string'&&lenMatch){
    const n=Number(lenMatch[1])
    if(Number.isSafeInteger(n)&&n>0)return {type,maxLength:n}
  }
  return {type}
}

export function formatDomainDefault(raw:string,sqlType:string):string{
  const v=String(raw||'').trim()
  if(!v)return ''
  if(/^'(?:[^']|'')*'$/.test(v))return v
  if(isSqlKeywordLiteral(v)||/^[A-Z_][A-Z0-9_]*\s*\([^;]*\)$/i.test(v))return v
  if(isBoolType(sqlType)&&/^(?:TRUE|FALSE|0|1)$/i.test(v))return v.toUpperCase()
  if(isNumericLiteral(v)&&(isNumericType(sqlType)||!isStringType(sqlType)))return v
  return quoteSqlStr(v)
}

export function formatDomainValue(raw:string,sqlType:string):string{
  const v=String(raw||'').trim()
  if(!v)return ''
  if(/^'(?:[^']|'')*'$/.test(v))return v
  if(isBoolType(sqlType)&&/^(?:TRUE|FALSE|0|1)$/i.test(v))return v.toUpperCase()
  if(isNumericLiteral(v)&&(isNumericType(sqlType)||!isStringType(sqlType)))return v
  return quoteSqlStr(v)
}

export function buildDomainCheck(colName:string,domain:Pick<Domain,'type'|'min'|'max'|'values'>):string{
  const col=String(colName||'').trim()
  if(!col)return ''
  const colRef=/^[A-Za-z_][A-Za-z0-9_]*$/.test(col)?col:'"'+col.replace(/"/g,'""')+'"'
  const parts:string[]=[]
  const min=String(domain.min||'').trim()
  const max=String(domain.max||'').trim()
  if(isStringType(domain.type)){
    if(min&&Number.isSafeInteger(Number(min))&&Number(min)>=0)parts.push(`LENGTH(${colRef}) >= ${min}`)
    if(max&&Number.isSafeInteger(Number(max))&&Number(max)>=0)parts.push(`LENGTH(${colRef}) <= ${max}`)
  }else{
    if(min&&Number.isFinite(Number(min)))parts.push(`${colRef} >= ${min}`)
    if(max&&Number.isFinite(Number(max)))parts.push(`${colRef} <= ${max}`)
  }
  const vals=String(domain.values||'').split(',').map(s=>s.trim()).filter(Boolean)
  if(vals.length){
    parts.push(`${colRef} IN (${vals.map(v=>formatDomainValue(v,domain.type)).join(', ')})`)
  }
  return parts.join(' AND ')
}

export function materializeDomainToColumn(
  domain:Pick<Domain,'id'|'type'|'min'|'max'|'values'|'defaultValue'|'description'>,
  col:{name:string,domainId?:string,_type?:string,_default?:string,_check?:string,_comment?:string}
){
  col.domainId=domain.id
  col._type=domain.type
  const defVal=formatDomainDefault(domain.defaultValue,domain.type)
  if(!col._default&&defVal&&safeSqlExpr(defVal))col._default=defVal
  const checkExpr=buildDomainCheck(col.name,domain)
  if(!col._check&&checkExpr&&safeSqlExpr(checkExpr))col._check=checkExpr
  const desc=String(domain.description||'').trim()
  if(desc&&!(col._comment&&String(col._comment).trim()))col._comment=desc
}

export type NoerDomainField={
  name:string
  domainId?:string
  type?:string
  minimum?:number
  maximum?:number
  minLength?:number
  maxLength?:number
  enumValues?:unknown[]
  defaultValue?:unknown
  description?:string
}

export function materializeDomainToNoerField(
  domain:Pick<Domain,'id'|'type'|'min'|'max'|'values'|'defaultValue'|'description'>,
  field:NoerDomainField
){
  const mapped=mapSqlTypeToNoerType(domain.type)
  field.domainId=domain.id
  field.type=mapped.type
  const minStr=String(domain.min||'').trim()
  const maxStr=String(domain.max||'').trim()
  if(NOER_NUMERIC_TYPES.has(mapped.type)){
    if(minStr&&Number.isFinite(Number(minStr)))field.minimum=Number(minStr)
    if(maxStr&&Number.isFinite(Number(maxStr)))field.maximum=Number(maxStr)
  }else if(mapped.type==='string'){
    const minN=Number(minStr),maxN=Number(maxStr)
    if(minStr&&Number.isSafeInteger(minN)&&minN>=0)field.minLength=minN
    if(maxStr&&Number.isSafeInteger(maxN)&&maxN>=0)field.maxLength=maxN
    else if(mapped.maxLength!==undefined&&field.maxLength===undefined)field.maxLength=mapped.maxLength
  }
  const rawVals=String(domain.values||'').split(',').map(s=>s.trim()).filter(Boolean)
  if(rawVals.length){
    field.enumValues=rawVals.map(v=>coerceNoerScalar(v,mapped.type))
  }
  const rawDef=String(domain.defaultValue||'').trim()
  if(rawDef&&(field.defaultValue===undefined||field.defaultValue==='')){
    field.defaultValue=coerceNoerScalar(rawDef,mapped.type)
  }
  const desc=String(domain.description||'').trim()
  if(desc&&!(field.description&&String(field.description).trim())){
    field.description=desc
  }
}

export function domainEditor<T>(data:T,t:Translate,save:(value:T)=>Promise<void>,back:()=>void){
  const copy=structuredClone(data)
  const model=(copy as Data).er!.model!
  const domains=model.domains??=[]
  const rows=designIndex(copy,t).filter(r=>r.owner&&(r.tool==='er'||r.tool==='translater'||r.tool==='noer'))
  const panelStore=createPanelStore()
  const active=panelStore.field(empty()),error=panelStore.field(''),busy=panelStore.field(false),search=panelStore.field(''),preview=panelStore.field(false)
  const selected=new Set<Rows[number]>()
  const used=(d:Domain)=>rows.filter(r=>!!d.id&&r.item.domainId===d.id)
  const label=(r:Rows[number])=>r.tool+' · '+r.path
  function select(d:Domain){
    active.value={...d};error.value='';selected.clear();search.value=''
    used(d).forEach(r=>selected.add(r))
  }
  const deleting=panelStore.field(false)
  function review(remove=false){
    const d=active.value
    error.value=''
    if(!remove){
      d.name=d.name.trim()
      d.type=d.type.trim().replace(/\s+/g,' ').toUpperCase()
      const valid=(n:string)=>!n||Number.isFinite(Number(n))
      const rawDefault=d.defaultValue.trim()
      const unquotedDefault=rawDefault.startsWith("'")&&rawDefault.endsWith("'")?rawDefault.slice(1,-1).replaceAll("''","'"):rawDefault
      const enumVals=d.values?d.values.split(',').map(s=>s.trim()).filter(Boolean):[]
      const defSql=formatDomainDefault(rawDefault,d.type)
      const checkSample=buildDomainCheck('col',d)
      const strDomain=isStringType(d.type)
      const defaultOutOfRange=rawDefault&&(d.min||d.max)&&(strDomain
        ?((d.min&&unquotedDefault.length<Number(d.min))||(d.max&&unquotedDefault.length>Number(d.max)))
        :(!valid(unquotedDefault)||!!(d.min&&Number(unquotedDefault)<Number(d.min))||!!(d.max&&Number(unquotedDefault)>Number(d.max))))
      if(!d.name||domains.some(v=>v.id!==d.id&&v.name.toLowerCase()===d.name.toLowerCase())||
        !SAFE_TYPE_RE.test(d.type)||
        !valid(d.min)||!valid(d.max)||d.min&&d.max&&Number(d.min)>Number(d.max)||
        (defSql&&!safeSqlExpr(defSql))||(checkSample&&!safeSqlExpr(checkSample))||
        defaultOutOfRange||
        (rawDefault&&enumVals.length&&!enumVals.includes(rawDefault)&&!enumVals.includes(unquotedDefault))){
        error.value=t('Check name, type, range and default','Verifica nome, tipo, intervallo e valore predefinito','检查名称、类型、范围与默认值')
        return
      }
    }
    deleting.value=remove;preview.value=true
  }
  async function apply(){
    if(busy.value)return
    busy.value=true
    const d={...active.value}
    const previous=domains.findIndex(v=>v.id===d.id)
    const changes=used(d)
    const originalDomains=domains.slice()
    if(deleting.value){
      if(previous<0)return
      domains.splice(previous,1)
    }else if(previous<0){
      d.id='domain-'+Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
      domains.push(d)
    }else domains[previous]=d
    for(const r of changes)if(deleting.value||!selected.has(r))delete r.item.domainId
    if(!deleting.value)for(const r of selected){
      if(r.tool==='er'){
        r.item.domainId=d.id
        r.item.type=d.type
      }else if(r.tool==='noer'){
        const old=originalDomains.find(v=>v.id===r.item.domainId)
        if(old){
          const oldInfo=mapSqlTypeToNoerType(old.type)
          const oldMapped=oldInfo.type
          if(old.defaultValue&&r.item.defaultValue===coerceNoerScalar(old.defaultValue,oldMapped))delete r.item.defaultValue
          if(old.min&&r.item.minimum===Number(old.min))delete r.item.minimum
          if(old.max&&r.item.maximum===Number(old.max))delete r.item.maximum
          if(old.min&&r.item.minLength===Number(old.min))delete r.item.minLength
          if((old.max&&r.item.maxLength===Number(old.max))||(oldInfo.maxLength!==undefined&&r.item.maxLength===oldInfo.maxLength))delete r.item.maxLength
          const oldVals=String(old.values||'').split(',').map(s=>s.trim()).filter(Boolean).map(v=>coerceNoerScalar(v,oldMapped))
          if(oldVals.length&&Array.isArray(r.item.enumValues)&&JSON.stringify(r.item.enumValues)===JSON.stringify(oldVals))delete r.item.enumValues
        }
        materializeDomainToNoerField(d,r.item)
      }else{
        const old=originalDomains.find(v=>v.id===r.item.domainId)
        if(old){
          if(r.item._check===buildDomainCheck(r.item.name,old))delete r.item._check
          if(r.item._default===formatDomainDefault(old.defaultValue,old.type))delete r.item._default
        }
        materializeDomainToColumn(d,r.item)
      }
    }
    try{await save(copy)}catch{
      error.value=t('Reopen and check conflicts','Riapri e verifica i conflitti','请重新打开并检查冲突')
      preview.value=false
    }finally{busy.value=false}
  }
  const btn=(label:string,click:()=>void)=>reactElement('button',{type:'button',disabled:busy.value,ref:nativeRef({events:{onClick:click}})},label)
  const inputs:[keyof Domain,string][]=[
    ['name',t('Name','Nome','名称')],['type',t('SQL type including size','Tipo SQL con dimensione','SQL 类型（含长度或精度）')],
    ['min','Min'],['max','Max'],['values',t('Values separated by commas','Valori separati da virgole','枚举值（逗号分隔）')],
    ['defaultValue',t('Default','Predefinito','默认值')],['description',t('Description','Descrizione','说明')]]
  const describeTarget=(r:Rows[number],d:Domain)=>{
    if(deleting.value||!selected.has(r))return t('Keep independent type','Mantieni il tipo indipendente','保留独立类型')
    if(r.tool==='er')return d.type
    if(r.tool==='noer'){
      const mapped=mapSqlTypeToNoerType(d.type)
      const parts=[mapped.type]
      if(NOER_NUMERIC_TYPES.has(mapped.type)){
        if(d.min.trim())parts.push('min '+d.min.trim())
        if(d.max.trim())parts.push('max '+d.max.trim())
      }else if(mapped.type==='string'){
        if(d.min.trim())parts.push('minLength '+d.min.trim())
        if(d.max.trim())parts.push('maxLength '+d.max.trim())
        else if(mapped.maxLength!==undefined)parts.push('maxLength '+mapped.maxLength)
      }
      if(d.values.trim())parts.push('enum ['+d.values.trim()+']')
      if(d.defaultValue.trim())parts.push('default '+d.defaultValue.trim())
      if(d.description.trim()&&!(r.item.description&&String(r.item.description).trim()))parts.push('description')
      return parts.join(' · ')
    }
    const parts=[d.type]
    const defSql=formatDomainDefault(d.defaultValue,d.type)
    if(defSql)parts.push('DEFAULT '+defSql)
    const chk=buildDomainCheck(r.item.name,d)
    if(chk)parts.push('CHECK ('+chk+')')
    if(d.description.trim()&&!(r.item._comment&&String(r.item._comment).trim()))parts.push('COMMENT')
    return parts.join(' · ')
  }
  return panelStore.view(()=>{
    const d=active.value
    const affected=new Set([...used(d),...selected])
    return reactElement('div',{style:{display:'grid',gap:'12px',maxHeight:'68vh',overflow:'auto'}},[
      preview.value?reactElement('div',null,[
        reactElement('strong',null,d.name+' · '+affected.size),
        ...Array.from(affected,r=>reactElement('p',null,label(r)+' → '+describeTarget(r,d))),
        btn(t('Back','Indietro','返回'),()=>preview.value=false),
        btn(t('Apply','Applica','应用'),apply)
      ]):reactElement('div',null,[
        reactElement('div',{className:'ws-row'},[btn(t('Back','Indietro','返回'),back),btn('+ Domain',()=>select(empty())),...domains.map(v=>btn(v.name+' · '+used(v).length,()=>select(v)))]),
        ...inputs.map(([key,text])=>reactElement('label',{style:{display:'grid',marginBlock:'8px'}},[text,reactElement('input',{maxLength:240,ref:nativeRef({value:d[key],events:{onInput:(e:Event)=>d[key]=(e.target as HTMLInputElement).value}})})])),
        reactElement('input',{type:'search',placeholder:t('Find fields','Cerca campi','查找字段'),ref:nativeRef({value:search.value,events:{onInput:(e:Event)=>search.value=(e.target as HTMLInputElement).value}})}),
        ...rows.filter(r=>label(r).toLowerCase().includes(search.value.toLowerCase())).slice(0,40).map(r=>reactElement('label',{className:'ws-row'},[
          reactElement('input',{type:'checkbox',ref:nativeRef({checked:selected.has(r),events:{onChange:(e:Event)=>(e.target as HTMLInputElement).checked?selected.add(r):selected.delete(r)}})}),label(r)
        ])),
        reactElement('div',{className:'ws-row'},[btn(t('Preview','Anteprima','预览'),()=>review()),d.id?btn(t('Delete and detach','Elimina e scollega','删除并解除绑定'),()=>review(true)):null])
      ]),
      reactElement('p',{role:'alert'},error.value)
    ])
  })
}
