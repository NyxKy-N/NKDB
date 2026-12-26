import {compareValue} from './query-value'
import type {Row,Value} from './algebra-predicate'

const field=/^[\p{L}_][\p{L}\d_]*(?:\.[\p{L}_][\p{L}\d_]*)?$/u
export function windowSpec(source:string){
  const frame=/\s+(ROWS|GROUPS|RANGE)\s+(?:BETWEEN\s+(.+?)\s+AND\s+(.+?)|(.+?))\s*\)$/i.exec(source.trim())
  const unit=frame?.[1].toUpperCase()||'RANGE'
  function bound(raw:string){
    const text=raw.toUpperCase().replace(/\s+/g,' ').trim()
    if(text==='CURRENT ROW')return 0
    const part=/^(UNBOUNDED|\d+(?:\.\d+)?) (PRECEDING|FOLLOWING)$/.exec(text)
    if(!part)throw Error('Window bound: '+text)
    const n=part[1]==='UNBOUNDED'?Infinity:Number(part[1])
    if(part[1]!=='UNBOUNDED'&&(n>Number.MAX_SAFE_INTEGER||unit!=='RANGE'&&!Number.isSafeInteger(n)))throw Error('Window offset: '+text)
    return part[2]==='PRECEDING'?-n:n
  }
  const lo=frame?bound(frame[2]||frame[4]):-Infinity
  const hi=frame?.[3]?bound(frame[3]):0
  if(lo===Infinity||hi===-Infinity||lo>hi)throw Error('Window frame order')
  const core=frame?source.trim().slice(0,frame.index)+')':source.trim()
  const m=/^(ROW_NUMBER|DENSE_RANK|RANK|LAG|LEAD|COUNT|SUM|AVG|MIN|MAX)\s*\(\s*([^()]*)\)\s+OVER\s*\(\s*(?:PARTITION\s+BY\s+(.+?)(?=\s+ORDER\s+BY|\s*\)))?\s*(?:ORDER\s+BY\s+(.+?))?\s*\)$/iu.exec(core)
  if(!m)throw Error('Invalid window: '+source)
  const fn=m[1].toUpperCase(),args=m[2].split(',').map(s=>s.trim()),arg=args[0]
  const offset=args[1]===undefined?1:Number(args[1])
  if(args.length>1&&(!['LAG','LEAD'].includes(fn)||args.length!==2||!/^\d+$/.test(args[1])||!Number.isSafeInteger(offset)))throw Error(fn+' offset')
  const rank=['ROW_NUMBER','RANK','DENSE_RANK'].includes(fn)
  if(rank?!!arg:!field.test(arg)&&!(arg==='*'&&fn==='COUNT'))throw Error(fn+' argument')
  const partition=m[3]?m[3].split(',').map(s=>s.trim()):[]
  const order=m[4]?m[4].split(',').map(s=>{
    const [name,dir='ASC',extra]=s.trim().split(/\s+/)
    if(!field.test(name)||extra||!/^(ASC|DESC)$/i.test(dir))throw Error('ORDER BY '+s)
    return {name,dir:dir.toUpperCase()==='DESC'?-1:1}
  }):[]
  if(partition.some(k=>!field.test(k))||(!order.length&&(rank||fn==='LEAD'||fn==='LAG'||frame)))throw Error('Window partition/order')
  if(unit==='RANGE'&&frame&&/\d/.test(frame[0])&&order.length!==1)throw Error('RANGE requires one sort key')
  return {fn,arg,partition,order,unit,lo,hi,offset}
}

export function windowValues(expr:string,rows:Row[],find:(name:string)=>number){
  const spec=windowSpec(expr)
  const by=spec.partition.map(find),sort=spec.order.map(k=>({...k,index:find(k.name)}))
  const arg=spec.arg&&spec.arg!=='*'?find(spec.arg):-1
  const partitions=new Map<string,number[]>(),out:Value[]=Array(rows.length)
  rows.forEach((row,i)=>{
    const k=JSON.stringify(by.map(j=>row[j]))
    if(!partitions.has(k))partitions.set(k,[])
    partitions.get(k)!.push(i)
  })
  function compare(i:number,j:number){
    for(const {index,dir} of sort){
      const order=compareValue(rows[i][index],rows[j][index])
      if(order)return order*dir
    }
    return 0
  }
  for(const ids of partitions.values()){
    ids.sort(compare)
    const starts=[0]
    for(let i=1;i<ids.length;i++)if(compare(ids[i-1],ids[i]))starts.push(i)
    starts.push(ids.length)
    const {fn,unit,lo,hi}=spec
    const value=(j:number)=>arg<0?1:rows[ids[j]][arg]
    const clamp=(n:number,length:number)=>Math.max(0,Math.min(length,n))
    function edge(g:number,j:number,delta:number,after:number){
      if(unit==='ROWS')return clamp(j+delta+after,ids.length)
      if(unit==='GROUPS'||!delta||!Number.isFinite(delta))return starts[clamp(g+delta+after,starts.length-1)]
      const {index,dir}=sort[0],x=rows[ids[j]][index]
      // SQLite compares nonnumeric RANGE keys by peer equality.
      if(typeof x!=='number')return starts[g+after]
      const boundary=dir*x+delta
      let a=0,b=ids.length
      while(a<b){
        const mid=(a+b)>>>1,v=rows[ids[mid]][index]
        const key=v===null?-dir*Infinity:dir*Number(v)
        if(key<boundary||after&&key===boundary)a=mid+1
        else b=mid
      }
      return a
    }
    // Frame edges advance monotonically. Each row enters and leaves at most once.
    const deque:number[]=[]
    let head=0,left=0,right=0,count=0,sum=0
    for(let g=0;g<starts.length-1;g++){
      for(let j=starts[g];j<starts[g+1];j++){
        const i=ids[j]
        switch(fn){
          case 'ROW_NUMBER':out[i]=j+1;continue
          case 'RANK':out[i]=starts[g]+1;continue
          case 'DENSE_RANK':out[i]=g+1;continue
          case 'LAG':case 'LEAD':out[i]=rows[ids[j+(fn==='LAG'?-spec.offset:spec.offset)]]?.[arg]??null;continue
        }
        const start=edge(g,j,lo,0),end=edge(g,j,hi,1)
        while(left<start){
          const v=value(left++)
          if(v!==null&&left<=right){
            count--
            if(fn==='SUM'||fn==='AVG'){
              sum=count?sum-Number(v):0
              if(!Number.isFinite(sum))throw Error(fn+' · numeric overflow')
            }
          }
        }
        while(head<deque.length&&deque[head]<left)head++
        right=Math.max(left,right)
        while(right<end){
          const k=right++,v=value(k)
          if(v===null)continue
          count++
          if(fn==='SUM'||fn==='AVG'){
            if(typeof v!=='number')throw Error('Numeric window argument required')
            sum+=v
            if(!Number.isFinite(sum))throw Error(fn+' · numeric overflow')
          }else if(fn==='MIN'||fn==='MAX'){
            while(deque.length>head){
              const other=value(deque[deque.length-1])!
              if(fn==='MIN'?compareValue(other,v)<0:compareValue(other,v)>0)break
              deque.pop()
            }
            deque.push(k)
          }
        }
        out[i]=fn==='COUNT'?count:!count?null:fn==='SUM'?sum:fn==='AVG'?sum/count:value(deque[head])
      }
    }
  }
  return out
}
