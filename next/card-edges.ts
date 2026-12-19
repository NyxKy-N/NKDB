import type {mountEdges} from './edges'
import type {minimap} from './minimap'

export type CardPath={d:string,role:'reference'|'active'|'slot'|'algebra'}
type Raster=ReturnType<typeof mountEdges>
type MapLayer=ReturnType<typeof minimap>

// noER and designQT share the worker, minimap and fallback geometry.
export function cardEdges(svg:SVGElement,raster:Raster,map:MapLayer){
  const ns='http://www.w3.org/2000/svg'
  let current:CardPath[]=[]
  function fallback(){
    map.setStems(null)
    const fragment=document.createDocumentFragment()
    if(current.some(row=>row.role==='reference'||row.role==='active')){
      const defs=document.createElementNS(ns,'defs')
      const marker=document.createElementNS(ns,'marker')
      for(const [key,value] of Object.entries({id:'noerArrow',viewBox:'0 0 10 10',refX:'9',refY:'5',markerWidth:'7',markerHeight:'7',orient:'auto-start-reverse'}))
        marker.setAttribute(key,value)
      const arrow=document.createElementNS(ns,'path')
      arrow.setAttribute('d','M0,0 L10,5 L0,10 z')
      arrow.setAttribute('fill','context-stroke')
      marker.append(arrow);defs.append(marker);fragment.append(defs)
    }
    for(const {d,role} of current){
      const path=document.createElementNS(ns,'path')
      path.setAttribute('d',d)
      if(role==='reference'||role==='active'){
        path.setAttribute('class',role==='active'?'e-line active':'e-line')
        path.setAttribute('marker-end','url(#noerArrow)')
      }else path.setAttribute('class',role==='slot'?'ra-edge slot':'ra-edge')
      fragment.append(path)
    }
    svg.replaceChildren(fragment)
  }
  raster?.onFailure(fallback)
  return (paths:CardPath[])=>{
    current=paths
    if(!raster?.nativeStems)return fallback()
    raster.update({},[],paths)
    map.setStems(null,undefined,paths)
  }
}
