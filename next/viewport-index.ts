/** Keep the original inclusive 512-unit tile contract. Callers expand queries
 * by the maximum footprint, then test precise geometry in painter order. */
const tile=(value:number)=>Math.floor(value/512)
const capacity=16
type Box={x:number,y:number,r:number,b:number}
type Cell<K>=Box&{ids:Set<K>,parent?:Branch<K>}
type Branch<K>=Box&{children:(Cell<K>|Branch<K>)[],parent?:Branch<K>}
function branch<K>(children:(Cell<K>|Branch<K>)[]=[]):Branch<K>{
  const node={children,x:Infinity,y:Infinity,r:-Infinity,b:-Infinity}
  refit(node)
  return node
}
function refit<K>(node:Branch<K>){
  node.x=node.y=Infinity
  node.r=node.b=-Infinity
  for(const item of node.children){
    item.parent=node
    node.x=Math.min(node.x,item.x)
    node.y=Math.min(node.y,item.y)
    node.r=Math.max(node.r,item.r)
    node.b=Math.max(node.b,item.b)
  }
}

// Lazy R-tree over occupied cells. Dense, small queries still use direct
// hash lookups. A move inside a cell never touches the tree.
class CellTree<K>{
  private root:Branch<K>=branch()
  constructor(cells:Cell<K>[]){
    // Sort-tile-recursive bulk load for the first large lookup. Subsequent
    // changes only refit or split branches along the affected path.
    let level:(Cell<K>|Branch<K>)[]=cells
    while(level.length>capacity){
      const width=capacity*Math.ceil(Math.sqrt(level.length/capacity))
      level.sort((a,b)=>a.x-b.x)
      const next:Branch<K>[]=[]
      for(let i=0;i<level.length;i+=width){
        const column=level.slice(i,i+width).sort((a,b)=>a.y-b.y)
        for(let j=0;j<column.length;j+=capacity)next.push(branch(column.slice(j,j+capacity)))
      }
      level=next
    }
    this.root=branch(level)
  }
  insert(cell:Cell<K>){
    let node=this.root
    while(node.children.length&&'children' in node.children[0]){
      let cost=Infinity,area=Infinity,best=node
      for(const child of node.children as Branch<K>[]){
        const current=(child.r-child.x+1)*(child.b-child.y+1)
        const growth=(Math.max(child.r,cell.r)-Math.min(child.x,cell.x)+1)*
                     (Math.max(child.b,cell.b)-Math.min(child.y,cell.y)+1)-current
        if(growth<cost||growth===cost&&current<area){
          best=child;cost=growth;area=current
        }
      }
      node=best
    }
    node.children.push(cell)
    for(;;){
      refit(node)
      const parent:Branch<K>|undefined=node.parent
      if(node.children.length>capacity){
        const axis=node.r-node.x>=node.b-node.y?'x':'y'
        node.children.sort((a,b)=>a[axis]-b[axis])
        const sibling=branch(node.children.splice(capacity/2))
        refit(node)
        if(!parent){this.root=branch([node,sibling]);return}
        parent.children.push(sibling)
      }
      if(!parent)return
      node=parent
    }
  }
  remove(cell:Cell<K>){
    let item:Cell<K>|Branch<K>=cell
    while(item.parent){
      const node:Branch<K>=item.parent
      node.children.splice(node.children.indexOf(item),1)
      item.parent=undefined
      if(node.children.length){
        for(let p:Branch<K>|undefined=node;p;p=p.parent)refit(p)
        break
      }
      item=node
    }
    while(this.root.children.length===1&&'children' in this.root.children[0]){
      this.root=this.root.children[0]
      this.root.parent=undefined
    }
  }
  query(x:number,y:number,r:number,b:number,visit:(cell:Cell<K>)=>void){
    const stack=[this.root]
    while(stack.length){
      for(const item of stack.pop()!.children){
        if(item.x>r||item.r<x||item.y>b||item.b<y)continue
        if('children' in item)stack.push(item)
        else visit(item)
      }
    }
  }
}

type Entry<K,T>={item:T,key:string,order:number,cell:Cell<K>}
export class ViewportIndex<K,T extends {x:number,y:number}> {
  private entries=new Map<K,Entry<K,T>>()
  // Keep only the last tile window. Camera movement within its boundaries
  // reuses painter order, while callers still check exact screen geometry.
  private last?:Box&{rows:Entry<K,T>[]}
  private tiles=new Map<string,Cell<K>>()
  private tree?:CellTree<K>
  private order=0
  set(id:K,item:T){
    const x=tile(item.x),y=tile(item.y),key=x+','+y
    const old=this.entries.get(id)
    if(old?.key===key){old.item=item;return}
    this.last=undefined
    if(old)this.unlink(id,old.key)
    let cell=this.tiles.get(key)
    if(!cell){
      cell={x,y,r:x,b:y,ids:new Set()}
      this.tiles.set(key,cell)
      if(Number.isSafeInteger(x)&&Number.isSafeInteger(y))this.tree?.insert(cell)
    }
    cell.ids.add(id)
    this.entries.set(id,{item,key,cell,order:old?.order??this.order++})
  }
  get size(){return this.entries.size}
  get(id:K){return this.entries.get(id)?.item}
  private unlink(id:K,key:string){
    this.last=undefined
    const cell=this.tiles.get(key)!
    cell.ids.delete(id)
    if(!cell.ids.size){
      this.tree?.remove(cell)
      this.tiles.delete(key)
    }
  }
  delete(id:K){
    const entry=this.entries.get(id)
    if(entry)this.unlink(id,entry.key)
    this.entries.delete(id)
  }
  clear(){this.last=undefined;this.tree=undefined;this.tiles.clear();this.entries.clear();this.order=0}
  *near(left:number,top:number,right:number,bottom:number){
    const x0=tile(left),y0=tile(top),x1=tile(right),y1=tile(bottom)
    const area=(x1-x0+1)*(y1-y0+1)
    if(![x0,y0,x1,y1].every(Number.isSafeInteger)){
      for(const entry of this.entries.values())yield entry.item
      return
    }
    if(x1<x0||y1<y0)return
    const last=this.last
    if(last&&last.x===x0&&last.y===y0&&last.r===x1&&last.b===y1){
      for(const entry of last.rows)yield entry.item
      return
    }
    const local:Entry<K,T>[]=[]
    if(this.entries.size<256||area>=this.tiles.size/2){
      // A large empty gap between clusters must not expose off-screen rows.
      // Linear painter order avoids sorting a nearly full viewport.
      for(const entry of this.entries.values()){
        const {x,y}=entry.cell
        if(x>=x0&&x<=x1&&y>=y0&&y<=y1)local.push(entry)
      }
    }else{
      const collect=(cell:Cell<K>)=>{for(const id of cell.ids)local.push(this.entries.get(id)!)}
      if(area<=64){
        for(let i=x0;i<=x1;i++)for(let j=y0;j<=y1;j++){
          const cell=this.tiles.get(i+','+j)
          if(cell)collect(cell)
        }
      }else{
        this.tree??=new CellTree([...this.tiles.values()].filter(c=>Number.isSafeInteger(c.x)&&Number.isSafeInteger(c.y)))
        this.tree.query(x0,y0,x1,y1,collect)
      }
      local.sort((a,b)=>a.order-b.order)
    }
    this.last={x:x0,y:y0,r:x1,b:y1,rows:local}
    for(const entry of local)yield entry.item
  }
}
