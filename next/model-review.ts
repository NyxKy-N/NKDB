import type {Issue,Model,Target,Translate} from './er-types'
import {h} from 'vue'

const keywords=new Set('SELECT INSERT UPDATE DELETE CREATE DROP ALTER FROM JOIN TABLE INDEX GROUP ORDER BY WHERE INTO VALUES PRIMARY KEY FOREIGN REFERENCES UNIQUE NOT NULL AND OR VIEW AS HAVING ON UNION DEFAULT LIMIT'.split(' '))
type Rename={field:{name:string},before:string,after:string,target:Target}
type Options={ignored:string[],save:(rules:string[])=>void,apply:()=>void,editable:()=>boolean}

// Inspect live objects synchronously. A rename is offered only for whitespace
// without a collision in the corresponding name scope. No implied type changes.
export function review(model:Model,t:Translate,options:Options){
  const issues:Issue[]=[],renames:Rename[]=[]
  const labels={
    names:t('SQL identifiers','Identificatori SQL','SQL 标识符'),
    repeated:t('Repeated relationships','Associazioni ripetute','重复关系'),
    types:t('Key types','Tipi delle chiavi','键类型')
  }
  const ignored=new Set(options.ignored)
  const issue=(target:Target,msg:string,level='warn')=>issues.push({target,msg,level})
  const entities=new Map(model.entities.map(e=>[e.id,e]))
  function scope<T extends {name:string,id:string}>(rows:T[],target:(row:T)=>Target){
    if(ignored.has('names'))return
    let counts:Map<string,number>|undefined
    for(const field of rows){
      const before=field.name,after=before.trim()
      if(!after)continue
      if(after!==before&&!counts){
        counts=new Map()
        for(const entry of rows){
          const key=entry.name.trim().toLowerCase()
          counts.set(key,(counts.get(key)||0)+1)
        }
      }
      if(after!==before&&counts?.get(after.toLowerCase())===1){
        renames.push({field,before,after,target:target(field)})
        issue(target(field),after+' · '+t('Trim spaces','Elimina gli spazi esterni','可移除首尾空格'),'suggestion')
      }
      if(keywords.has(after.toUpperCase())||!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(after))
        issue(target(field),after+' · '+t('Consider quoting this SQL identifier','Valuta di delimitare questo identificatore SQL','建议在 SQL 中为此名称加标识符引号'),'suggestion')
    }
  }
  scope(model.entities,e=>({ntype:'entity',id:e.id}))
  scope(model.relationships,r=>({ntype:'relationship',id:r.id}))
  function fields(owner:Model['entities'][number]|Model['relationships'][number],ntype:string){
    const target=(a:{id:string})=>({ntype,id:owner.id,attrId:a.id})
    scope(owner.attributes,target)
    for(const a of owner.attributes)if(a.children?.length)scope(a.children,target)
  }
  for(const entity of model.entities){
    fields(entity,'entity')
    if(ignored.has('types'))continue
    for(const fk of entity.fks||[]){
      const source=entities.get(fk.refEntityId)
      const key=source?.attributes.find(a=>a.id===fk.refAttrId)
      if(!key?.type)continue
      const local=entity.attributes.find(a=>a.name===key.name&&a.type)
      if(local&&local.type.trim().toUpperCase()!==key.type.trim().toUpperCase())
        issue({ntype:'entity',id:entity.id,attrId:local.id},local.name+' · '+
          t('Check the type against the same-named referenced key','Verifica il tipo rispetto alla chiave omonima referenziata','请核对与同名引用键的类型')+' ('+local.type+' / '+key.type+')','suggestion')
    }
  }
  const signatures=new Set<string>()
  for(const rel of model.relationships){
    fields(rel,'relationship')
    const target={ntype:'relationship',id:rel.id}
    for(const p of rel.participants)if(![0,1].includes(p.min)||!['1','N'].includes(p.max))
      issue(target,rel.name+' · '+t('Check participation bounds','Controlla i limiti di partecipazione','请检查参与基数'),'err')
    if(ignored.has('repeated')||!rel.participants.length)continue
    const signature=JSON.stringify([rel.name.trim().toLowerCase(),rel.participants.map(p=>JSON.stringify([p.entityId,p.role,p.min,p.max])).sort()])
    if(signatures.has(signature))issue(target,rel.name+' · '+t('Same name, roles and endpoints','Stesso nome, stessi ruoli ed estremi','名称、角色和连接端相同'))
    signatures.add(signature)
  }
  // Iterative DFS catches back edges even in imported multi-parent hierarchies.
  const children=new Map<string,{child:string,id:string}[]>()
  for(const a of model.isas)if(a.parentId){
    const list=children.get(a.parentId)||[]
    for(const child of a.childIds)if(child!==a.parentId)list.push({child,id:a.id})
    children.set(a.parentId,list)
  }
  const active=new Set<string>(),done=new Set<string>()
  for(const id of children.keys()){
    if(done.has(id))continue
    const stack=[{id,i:0}]
    while(stack.length){
      const frame=stack[stack.length-1]
      active.add(frame.id)
      const edge=children.get(frame.id)?.[frame.i++]
      if(!edge){active.delete(frame.id);done.add(frame.id);stack.pop();continue}
      if(active.has(edge.child))issue({ntype:'isa',id:edge.id},t('Inheritance cycle','Ciclo di ereditarietà','继承关系存在循环'),'err')
      else if(!done.has(edge.child))stack.push({id:edge.child,i:0})
    }
  }
  function controls(){
    return h('div',[
      h('details',{class:'nk-review-fold'},[h('summary',t('Optional checks','Controlli facoltativi','可选检查')),
        ...Object.entries(labels).map(([id,label])=>h('label',{class:'ws-row'},[
          h('input',{type:'checkbox',checked:!ignored.has(id),'data-check-rule':id,onChange:(e:Event)=>{
            if((e.target as HTMLInputElement).checked)ignored.delete(id)
            else ignored.add(id)
            options.save([...ignored])
          }}),label]))]),
      renames.length?h('details',{class:'nk-review-fold','data-review-renames':''},[
        h('summary',t('Preview name cleanup','Anteprima pulizia dei nomi','预览名称清理')+' · '+renames.length),
        ...renames.map(({before,after})=>h('p',{style:{whiteSpace:'pre-wrap'},'data-i18n-skip':''},'“'+before+'” → “'+after+'”')),
        h('button',{class:'btn',type:'button',onClick:()=>{
          if(!options.editable()||renames.some(row=>row.field.name!==row.before))return
          for(const row of renames)row.field.name=row.after
          options.apply()
        }},t('Apply all','Applica tutto','应用全部'))
      ]):null
    ])
  }
  return {issues,controls}
}
