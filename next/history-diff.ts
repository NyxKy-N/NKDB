import {semanticDiff,formatMarkdownChangelog,type SemanticChange,type SemanticDiffResult,type DiffSeverity,type DiffTool,type ChangelogMeta} from './semantic-diff'
export {semanticDiff,formatMarkdownChangelog,type SemanticChange,type SemanticDiffResult,type DiffSeverity,type DiffTool,type ChangelogMeta}
type Kind='add'|'remove'|'edit'|'move'
type Target={kind:string,id:string,attr?:string}
export type Change={position?:number,trail?:(string|{id:string})[],target?:Target,tool:string,path:string,kind:Kind,before?:string,after?:string}
type Row=Record<string,unknown>
const record=(o:unknown):o is Row=>o!==null&&typeof o==='object'&&!Array.isArray(o)
const show=(v:unknown)=>v===undefined?undefined:JSON.stringify(v)
const part=(s:string)=>s.replace(/~/g,'~0').replace(/\//g,'~1')

const reversibleArrays=new Set(['entities','relationships','attributes','children','isas','attrs','tables','fields','collections','candidateKeys','fks'])
const reversibleScalars=new Set([
  'name','type','_type','required','_nn','_uniq','unique','nullable','role','description','x','y','ox','oy',
  'minimum','maximum','multipleOf','exclusiveMinimum','exclusiveMaximum','minLength','maxLength','pattern','format',
  'minItems','maxItems','uniqueItems','additionalProperties','defaultValue','example',
  'cols','pred','map','cond','groupBy','aggs'
])

function ids(rows:unknown[]){
  const map=new Map<string,Row>()
  for(const row of rows){
    if(!record(row)||typeof row.id!=='string'||!row.id||map.has(row.id))return
    map.set(row.id,row)
  }
  return map
}

/** Use persistent IDs when available. Legacy arrays without unique IDs remain positional. */
export function differences(saved:Row,current:Row){
  const result:Change[]=[]
  for(const tool of new Set([...Object.keys(saved),...Object.keys(current)])){
    const compare=(a:unknown,b:unknown,path:string,depth:number,target?:Target,trail:(string|{id:string})[]|null=[])=>{
      if(Object.is(a,b))return
      if(depth<100){
        if(record(a)&&record(b)){
          for(const k of new Set([...Object.keys(a),...Object.keys(b)]))
            compare(Object.hasOwn(a,k)?a[k]:undefined,Object.hasOwn(b,k)?b[k]:undefined,path+'/'+part(k),depth+1,target,trail&&[...trail,k])
          return
        }
        if(Array.isArray(a)&&Array.isArray(b)){
          const left=ids(a),right=ids(b)
          if(left&&right){
            // A new insertion shifts positions but does not reorder existing objects.
            const order=[...left.keys()].filter(k=>right.has(k))
            const next=[...right.keys()].filter(k=>left.has(k))
            if(order.some((id,i)=>next[i]!==id))
              result.push({target,tool,path,kind:'move',before:show(order),after:show(next)})
            let position=0
            for(const id of new Set([...left.keys(),...right.keys()])){
              const prev=left.get(id),now=right.get(id)
              const name=now?.name??prev?.name
              const title=typeof name==='string'&&name?part(name)+' ':''
              let focus=target
              if(tool==='er'&&now){
                if(path==='/model/entities'||path==='/model/relationships')
                  focus={kind:path.endsWith('entities')?'entity':'relationship',id}
                else if(target&&(path.endsWith('/attributes')||path.endsWith('/children')))focus={...target,attr:id}
              }
              compare(prev,now,path+'/'+title+'['+part(id)+']',depth+1,focus,trail&&[...trail,{id}])
              if(prev&&!now&&result.at(-1)?.trail)result[result.length-1].position=position
              position++
            }
          }else for(let i=0;i<Math.max(a.length,b.length);i++)compare(a[i],b[i],path+'/'+i,depth+1,target,null)
          return
        }
      }
      const tail=trail?.at(-1)
      const parentKey=String(trail?.at(-2))
      const reversible=trail&&['er','translater','noer','ra'].includes(tool)&&(
        typeof tail==='object'&&b===undefined&&record(a)&&reversibleArrays.has(parentKey)&&!(tool==='ra'&&parentKey==='children')||
        typeof tail==='string'&&trail.some(v=>typeof v==='object')&&reversibleScalars.has(tail)&&
        a!=null&&typeof a!=='object'&&typeof a===typeof b)
      result.push({trail:reversible?trail!:undefined,target,tool,path:path||'/',kind:a===undefined?'add':b===undefined?'remove':'edit',before:show(a),after:show(b)})
    }
    compare(Object.hasOwn(saved,tool)?saved[tool]:undefined,Object.hasOwn(current,tool)?current[tool]:undefined,'',0)
  }
  return result
}
