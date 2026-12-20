/** Index anchors (one bucket per element). Callers expand the viewport by
 * the maximum footprint so labels and boxes crossing a tile remain visible. */
const tile = (value:number) => Math.floor(value/512)
export class ViewportIndex<K,T extends {x:number,y:number}> {
  private entries=new Map<K,{item:T,key:string,order:number}>()
  private tiles=new Map<string,Set<K>>()
  private order=0
  set(id:K,item:T){
    const key=tile(item.x)+','+tile(item.y)
    const old=this.entries.get(id)
    if(old?.key===key){old.item=item;return}
    if(old)this.unlink(id,old.key)
    let bucket=this.tiles.get(key)
    if(!bucket)this.tiles.set(key,bucket=new Set())
    bucket.add(id)
    this.entries.set(id,{item,key,order:old?.order??this.order++})
  }
  get size(){return this.entries.size}
  get(id:K){return this.entries.get(id)?.item}
  private unlink(id:K,key:string){
    const bucket=this.tiles.get(key)
    bucket?.delete(id)
    if(!bucket?.size)this.tiles.delete(key)
  }
  delete(id:K){
    const entry=this.entries.get(id)
    if(entry)this.unlink(id,entry.key)
    this.entries.delete(id)
  }
  clear(){this.tiles.clear();this.entries.clear();this.order=0}
  *near(left:number,top:number,right:number,bottom:number){
    const x0=tile(left),y0=tile(top),x1=tile(right),y1=tile(bottom)
    // Fit-all and very small zooms are cheaper as ordered linear scans.
    if(this.entries.size<256||![x0,y0,x1,y1].every(Number.isSafeInteger)||
       (x1-x0+1)*(y1-y0+1)>=this.tiles.size/2){
      for(const entry of this.entries.values())yield entry.item
      return
    }
    const local=[]
    for(let i=x0;i<=x1;i++)for(let j=y0;j<=y1;j++){
      const bucket=this.tiles.get(i+','+j)
      if(bucket)for(const id of bucket)local.push(this.entries.get(id)!)
    }
    // Preserve painter order even when dragging across tile boundaries.
    local.sort((a,b)=>a.order-b.order)
    for(const entry of local)yield entry.item
  }
}
