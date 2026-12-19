// Control points enclose each absolute Bezier segment. Conservative bounds
// are sufficient for culling and spatial lookup, Path2D handles exact hits.
type Bounds={x:number,y:number,width:number,height:number,arrow?:number[]}
const memo=new WeakMap<Element,{path:string,box:Bounds}>()
export function pathBounds(el:Element,path:string):Bounds{
  const prev=memo.get(el)
  if(prev?.path===path)return prev.box
  let box:Bounds
  if(el.localName==='circle'){
    const r=Number(el.getAttribute('r'))
    box={x:Number(el.getAttribute('cx'))-r,y:Number(el.getAttribute('cy'))-r,width:r*2,height:r*2}
  }else{
    box=commandBounds(path)
  }
  memo.set(el,{path,box})
  return box
}
export function commandBounds(path:string):Bounds{
    const points=(path.match(/[-+]?(?:[0-9]+[.]?[0-9]*|[.][0-9]+)(?:e[-+]?[0-9]+)?/gi)||[]).map(Number)
    const n=points.length
    if(!n||n%2||/[^MLQCSZ0-9., +Ee\s-]/.test(path)){
      // Preserve the original vector if a legacy path uses relative or arc commands.
      return {x:-1e12,y:-1e12,width:2e12,height:2e12}
    }
    let x=Infinity,y=Infinity,u=-Infinity,v=-Infinity
    for(let i=0;i<n;i+=2){
      x=Math.min(x,points[i]);y=Math.min(y,points[i+1])
      u=Math.max(u,points[i]);v=Math.max(v,points[i+1])
    }
    const box:Bounds={x,y,width:u-x,height:v-y}
    for(let i=n-4;i>=0;i-=2){
      const dx=points[n-2]-points[i],dy=points[n-1]-points[i+1]
      if(dx||dy){box.arrow=[points[n-2],points[n-1],Math.atan2(dy,dx)];break}
    }
    return box
}
