export type Shape={x:number,y:number,w:number,h:number}
type Match={value:number,line:number,gap:number,shape?:Shape}
export type Index={x:Match[],y:Match[]}
export const axes=['x','y'] as const
export function index(points:Shape[],box:Shape){
  const result:Index={x:[],y:[]}
  for(const key of axes){
    const size=key==='x'?'w':'h'
    const half=box[size]/2
    const values=new Map<number,Match>()
    const add=(value:number,line:number,gap=0,shape?:Shape)=>{
      if(!values.has(value))values.set(value,{value,line,gap,shape})
    }
    const centers=new Set<number>()
    for(const p of points){
      const center=p[key],extent=p[size]/2
      add(center,center,0,p)
      if(half&&extent){
        add(center-extent+half,center-extent,0,p)
        add(center+extent-half,center+extent,0,p)
      }
      centers.add(center)
    }
    const sorted=[...centers].sort((a,b)=>a-b)
    for(let i=1;i<sorted.length;i++){
      const a=sorted[i-1],b=sorted[i]
      if(b-a<Math.max(28,2*half))continue
      if(b-a>Math.max(56,half*4))add((a+b)/2,(a+b)/2,(b-a)/2)
      add(2*b-a,2*b-a,b-a)
      add(2*a-b,2*a-b,b-a)
    }
    result[key]=[...values.values()].sort((a,b)=>a.value-b.value)
  }
  return result
}
export function nearest(rows:Match[],v:number,t:number):Match|undefined{
  let l=0,r=rows.length
  while(l<r){
    const m=(l+r)>>>1
    if(rows[m].value<v)l=m+1;else r=m
  }
  const a=rows[l-1],b=rows[l]
  const best=!a?b:!b||Math.abs(v-a.value)<Math.abs(v-b.value)?a:b
  return best&&Math.abs(best.value-v)<=t?best:undefined
}
