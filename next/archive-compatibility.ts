import type {Translate} from './projects'

type Row=Record<string,unknown>
const object=(value:unknown):value is Row=>!!value&&typeof value==='object'&&!Array.isArray(value)
const rows=(value:unknown):Row[]=>Array.isArray(value)?value.filter(object):[]

// 4.0.0–4.0.3 accept the same envelope as 4.5, but use an older section
// allow-list and a single 30-row history limit. Never mutate the source.
function advancedER(data:Row){
  if(!object(data.er)||!object(data.er.model))return false
  const model=data.er.model
  if(rows(model.constraints).length||rows(model.isas).some(isa=>isa.strategy&&isa.strategy!=='parent-child'))return true
  for(const owner of [...rows(model.entities),...rows(model.relationships)]){
    if(rows(owner.candidateKeys).length||owner.identifying||owner.mapping&&owner.mapping!=='auto'||
      owner.onDelete||owner.onUpdate)return true
    const stack=rows(owner.attributes)
    while(stack.length){
      const field=stack.pop()!
      if(field.derived||field.max!=null&&!['1','N'].includes(String(field.max)))return true
      for(const child of rows(field.children))stack.push(child)
    }
  }
  return false
}

export function archiveWarning(value:unknown,t:Translate):string{
  if(!object(value))return ''
  const issues=new Set<string>()
  for(const project of value.format==='deepDB/batch'?rows(value.projects):[value]){
    if(!object(project.data))continue
    const history=rows(project.history)
    if(Object.hasOwn(project.data,'lintConfig')||history.some(row=>object(row.obj)&&object(row.obj.data)&&Object.hasOwn(row.obj.data,'lintConfig')))
      issues.add(t('lint settings','regole di verifica','检查规则'))
    if(history.length>30)issues.add(t('over 30 versions','oltre 30 versioni','超过 30 条历史'))
    if(history.some(row=>row.pinned))issues.add(t('pinned versions','versioni fissate','置顶版本'))
    if(advancedER(project.data)||history.some(row=>object(row.obj)&&object(row.obj.data)&&advancedER(row.obj.data)))
      issues.add(t('advanced ER rules','regole ER avanzate','高级 ER 规则'))
  }
  if(!issues.size)return ''
  return t('4.0.x may reject this file or ignore features. Keep the original and use 4.5 or later.',
    '4.0.x può rifiutare il file o ignorare alcune funzioni. Conserva l’originale e usa la 4.5 o successiva.',
    '4.0.x 可能拒绝导入或忽略部分功能。请保留原文件，使用 4.5 或更高版本。')+' '+[...issues].join(' · ')
}

function legacyData(data:Row){
  const copy={...data}
  delete copy.lintConfig
  return copy
}

export function legacyCopy(project:{name:string,data:Row,history?:unknown[]}){
  const history=project.history?.slice(0,30).map(row=>{
    if(!object(row)||!object(row.obj)||!object(row.obj.data))return row
    // The 4.0.x restore path validates section names a second time.
    return {...row,obj:{...row.obj,data:legacyData(row.obj.data)}}
  })
  return {...project,name:project.name+' (4.0.x)',data:legacyData(project.data),history}
}
