import {size} from './dimensions'
import type {Field,Issue,Model,Target,Translate} from './er-types'
import {fields as allFields} from './field-tree'
import {SQL_RESERVED_WORDS,isSimpleSqlIdentifier} from './schema-linter'
import {reactElement,nativeRef} from './react-ui'

function validBounds(min:unknown,max:unknown){
  if(typeof min!=='number'||!Number.isSafeInteger(min)||min<0)return false
  if(max==='N')return true
  const raw=typeof max==='string'?max.trim():typeof max==='number'?String(max):''
  if(!/^\d+$/.test(raw))return false
  const n=Number(raw)
  return Number.isSafeInteger(n)&&n>=1&&n>=min
}
type Rename={field:{name:string},before:string,after:string,target:Target}
type Options={ignored:string[],save:(rules:string[])=>void,apply:()=>void,editable:()=>boolean}

// Inspect live objects synchronously. A rename is offered only for whitespace
// without a collision in the corresponding name scope. No implied type changes.
export function review(model:Model,t:Translate,options:Options){
  const issues:Issue[]=[],renames:Rename[]=[]
  const labels={
    geometry:t('Spacing and overlap','Spazi e sovrapposizioni','间距与重叠'),
    structure:t('Isolation and coupling','Isolamento e accoppiamento','孤立与耦合'),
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
      if(SQL_RESERVED_WORDS.has(after.toUpperCase())||!isSimpleSqlIdentifier(after))
        issue(target(field),after+' · '+t('Consider quoting this SQL identifier','Valuta di delimitare questo identificatore SQL','建议在 SQL 中为此名称加标识符引号'),'suggestion')
    }
  }
  scope(model.entities,e=>({ntype:'entity',id:e.id}))
  scope(model.relationships,r=>({ntype:'relationship',id:r.id}))
  function checkFields(owner:Model['entities'][number]|Model['relationships'][number],ntype:string){
    const target=(a:{id:string})=>({ntype,id:owner.id,attrId:a.id})
    const seen=new Set<Field>()
    function walk(rows:Field[],depth:number){
      if(depth>64||!rows.length)return
      scope(rows,target)
      for(const a of rows){
        if(seen.has(a))continue
        seen.add(a)
        if(a.children?.length)walk(a.children,depth+1)
      }
    }
    walk(owner.attributes||[],0)
  }
  for(const entity of model.entities){
    checkFields(entity,'entity')
    if(ignored.has('types'))continue
    const localAttrs=allFields(entity.attributes||[])
    for(const fk of entity.fks||[]){
      const source=entities.get(fk.refEntityId)
      const key=source?allFields(source.attributes||[]).find(a=>a.id===fk.refAttrId):undefined
      if(!key?.type)continue
      const local=localAttrs.find(a=>a.name===key.name&&a.type)
      if(local&&local.type.trim().toUpperCase()!==key.type.trim().toUpperCase())
        issue({ntype:'entity',id:entity.id,attrId:local.id},local.name+' · '+
          t('Check the type against the same-named referenced key','Verifica il tipo rispetto alla chiave omonima referenziata','请核对与同名引用键的类型')+' ('+local.type+' / '+key.type+')','suggestion')
    }
  }
  if(!ignored.has('structure')){
    const connected=new Map<string,Set<string>>()
    function connect(id:string,via:string){
      if(!connected.has(id))connected.set(id,new Set())
      connected.get(id)!.add(via)
    }
    for(const r of model.relationships)for(const p of r.participants)connect(p.entityId,r.id)
    for(const i of model.isas){
      if(i.parentId)connect(i.parentId,i.id)
      for(const id of i.childIds)connect(id,i.id)
    }
    for(const e of model.entities)for(const fk of e.fks??[]){
      connect(e.id,fk.relId||fk.id);connect(fk.refEntityId,fk.relId||fk.id)
    }
    for(const e of model.entities){
      const target={ntype:'entity',id:e.id},degree=connected.get(e.id)?.size??0
      if(!degree&&entities.size>1)issue(target,e.name+' · '+t('Isolated. Check missing links','Isolata. Verifica i collegamenti','孤立实体，检查是否遗漏关联'),'suggestion')
      if(degree>=10||e.attributes.length>=30)issue(target,e.name+' · '+t('Review responsibilities and coupling','Verifica responsabilità e accoppiamento','建议复核职责和耦合度')+' ('+degree+' / '+e.attributes.length+')','suggestion')
    }
  }
  if(!ignored.has('geometry')){
    const nodes=[...model.entities,...model.relationships].map(n=>{
      const ntype='participants' in n?'relationship':'entity'
      return {...size(ntype,n.name),x:n.x,y:n.y,id:n.id,name:n.name,ntype}
    }).sort((a,b)=>a.x-b.x)
    const active:typeof nodes=[]
    for(const n of nodes){
      for(let i=active.length-1;i>=0;i--){
        const other=active[i],dx=n.x-other.x-other.w
        if(dx>=16){active.splice(i,1);continue}
        const dy=Math.max(n.y-other.y-other.h,other.y-n.y-n.h)
        if(dy>=16)continue
        issue({ntype:n.ntype,id:n.id},n.name+' / '+other.name+' · '+(dx<0&&dy<0?
          t('Overlap. Move apart','Sovrapposizione. Separa i nodi','节点重叠，建议分开'):
          t('Increase gap to 16 px','Aumenta la distanza a 16 px','建议将间距增至 16 px')),'suggestion')
        break
      }
      active.push(n)
    }
  }
  const signatures=new Set<string>()
  for(const rel of model.relationships){
    checkFields(rel,'relationship')
    const target={ntype:'relationship',id:rel.id}
    for(const p of rel.participants)if(!validBounds(p.min,p.max))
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
    return reactElement('div',null,[
      reactElement('details',{className:'nk-review-fold'},[reactElement('summary',null,t('Optional checks','Controlli facoltativi','可选检查')),
        ...Object.entries(labels).map(([id,label])=>reactElement('label',{className:'ws-row'},[
          reactElement('input',{type:'checkbox','data-check-rule':id,ref:nativeRef({checked:!ignored.has(id),events:{onChange:(e:Event)=>{
            if((e.target as HTMLInputElement).checked)ignored.delete(id)
            else ignored.add(id)
            options.save([...ignored])
          }}})}),label]))]),
      renames.length?reactElement('details',{className:'nk-review-fold','data-review-renames':''},[
        reactElement('summary',null,t('Preview name cleanup','Anteprima pulizia dei nomi','预览名称清理')+' · '+renames.length),
        ...renames.map(({before,after})=>reactElement('p',{style:{whiteSpace:'pre-wrap'},'data-i18n-skip':''},'“'+before+'” → “'+after+'”')),
        reactElement('button',{className:'btn',type:'button',onClick:()=>{
          if(!options.editable()||renames.some(row=>row.field.name!==row.before))return
          for(const row of renames)row.field.name=row.after
          options.apply()
        }},t('Apply all','Applica tutto','应用全部'))
      ]):null
    ])
  }
  return {issues,controls}
}
