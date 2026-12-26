import type {Point} from './er-types'
type Box=Point&{w:number,h:number}
type Step={key:number,cost:number,rank:number,prev?:Step}
// Coordinate-compressed visibility graph. Limit expansion per edge so an
// adversarial arrangement cannot stall an interactive drag.
export function detour(a:Point,b:Point,near:Iterable<Box>,blocked:(p:Point,q:Point)=>boolean){
  const xs=new Set([a.x,b.x]),ys=new Set([a.y,b.y])
  // Keep the limited grid focused on actual obstructions, independent of
  // the spatial index's insertion order. Include wide boxes by their edges.
  const left=Math.min(a.x,b.x),right=Math.max(a.x,b.x)
  const top=Math.min(a.y,b.y),bottom=Math.max(a.y,b.y)
  type Candidate={box:Box,distance:number,center:number}
  const candidates:Candidate[]=[]
  const compare=(p:Candidate,q:Candidate)=>p.distance-q.distance||p.center-q.center||p.box.x-q.box.x||p.box.y-q.box.y||p.box.w-q.box.w||p.box.h-q.box.h
  // Bound scratch storage even if the spatial query covers the whole model.
  const limit=32
  for(const box of near){
    const dx=Math.max(0,left-box.x-box.w/2,box.x-box.w/2-right)
    const dy=Math.max(0,top-box.y-box.h/2,box.y-box.h/2-bottom)
    const item={box,distance:dx+dy,center:Math.abs(box.x-(left+right)/2)+Math.abs(box.y-(top+bottom)/2)}
    if(candidates.length===limit&&compare(item,candidates[limit-1])>=0)continue
    if(candidates.length===limit)candidates.pop()
    let i=candidates.length
    while(i&&compare(item,candidates[i-1])<0){candidates[i]=candidates[i-1];i--}
    candidates[i]=item
  }
  for(const {box} of candidates){
    if(xs.size>28||ys.size>28)break
    xs.add(box.x-box.w/2-16);xs.add(box.x+box.w/2+16)
    ys.add(box.y-box.h/2-16);ys.add(box.y+box.h/2+16)
  }
  const x=[...xs].sort((a,b)=>a-b),y=[...ys].sort((a,b)=>a-b)
  // Test straight corridors before spending the expansion budget on
  // subdivisions from unrelated obstacles. Equal costs prefer the first.
  let lane:Point[]|undefined,length=Infinity
  for(const vertical of [false,true]){
    for(const n of vertical?x:y){
      const p=vertical?{x:n,y:a.y}:{x:a.x,y:n}
      const q=vertical?{x:n,y:b.y}:{x:b.x,y:n}
      const cost=Math.abs(p.x-a.x)+Math.abs(p.y-a.y)+Math.abs(q.x-p.x)+Math.abs(q.y-p.y)+Math.abs(b.x-q.x)+Math.abs(b.y-q.y)
      if(cost>=length||blocked(a,p)||blocked(p,q)||blocked(q,b))continue
      lane=[a,p,q,b].filter((v,i,rows)=>!i||v.x!==rows[i-1].x||v.y!==rows[i-1].y)
      length=cost
    }
  }
  if(lane&&length===right-left+bottom-top)return lane
  const point=(k:number)=>({x:x[(k>>1)%x.length],y:y[Math.floor((k>>1)/x.length)]})
  const src=2*(x.indexOf(a.x)+x.length*y.indexOf(a.y))
  const goal=2*(x.indexOf(b.x)+x.length*y.indexOf(b.y))
  const best=new Float64Array(x.length*y.length*2).fill(Infinity)
  const open:Step[]=[{key:src,cost:0,rank:0}]
  best[src]=best[src+1]=0
  for(let budget=192;open.length&&budget--;){
    let idx=0
    for(let i=1;i<open.length;i++)if(open[i].rank<open[idx].rank||
      open[i].rank===open[idx].rank&&open[i].cost>open[idx].cost)idx=i
    const cur=open[idx]
    open[idx]=open[open.length-1];open.pop()
    if(cur.cost!==best[cur.key])continue
    if((cur.key&~1)===goal){
      const path:Point[]=[]
      for(let n:Step|undefined=cur;n;n=n.prev){
        const p=point(n.key),[first,second]=path
        if(second&&((first.x===second.x&&first.x===p.x)||(first.y===second.y&&first.y===p.y)))path.shift()
        path.unshift(p)
      }
      return path
    }
    const p=point(cur.key),i=(cur.key>>1)%x.length,j=Math.floor((cur.key>>1)/x.length)
    for(const dir of [-1,1,-2,2]){
      const axis=Number(Math.abs(dir)===2)
      const u=i+(axis?0:dir),v=j+(axis?dir/2:0)
      if(u<0||u>=x.length||v<0||v>=y.length)continue
      const key=2*(u+x.length*v)+axis,q=point(key)
      const cost=cur.cost+Math.abs(q.x-p.x)+Math.abs(q.y-p.y)+(cur.prev&&(cur.key&1)!==axis?28:0)
      if(cost>=best[key]||blocked(p,q))continue
      best[key]=cost
      open.push({key,cost,rank:cost+Math.abs(q.x-b.x)+Math.abs(q.y-b.y),prev:cur})
    }
  }
  return lane
}
