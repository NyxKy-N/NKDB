import {detour} from './orthogonal'
declare const WS:{t:(en:string,it:string,zh:string)=>string}
import {fields} from './field-tree'
import {ViewportIndex} from './viewport-index'
type Point={x:number,y:number}
type Shape=Point&{w:number,h:number,ntype?:string}
type Geo=Record<string,Shape>
import type {Entity,Relation,Field,SemanticConstraint} from './er-types'
type Owner=Entity|Relation
type Participant={id:string,entityId:string,min:number,max:number|string,role?:string,bendX?:number,bendY?:number,labelX?:number,labelY?:number}
type Link={pa:Point,pb:Point,lbl:Point,ctrl:Point|null}
type Key={p:Point,u:Point,pb?:Point,lbl?:Point,isExternal:boolean}
type Primitive={setAttribute:(name:string,value:string)=>void,dataset:{[key:string]:string|undefined}}
type Tag='line'|'path'|'circle'|'polygon'
type Recording={createElementNS:(namespace:string,tag:Tag)=>Primitive,appendChild:(item:Primitive)=>void,labels:(Point&{text:string,total?:boolean,role?:string,isa?:boolean,constraint?:boolean})[]}
type Stem={cls:string,parent:Shape,attr:Shape,line?:Primitive,p1:Point,p2:Point}
type MakeLine=(x:number,y:number,u:number,v:number,cls:string)=>Primitive
type Isa={id:string,parentId:string|null,childIds:string[]}
type Selection={id:string,ntype:string}|null
declare const nkIsa:typeof import('./isa').nkIsa
type IsaPath={id:string,d:string,filled:boolean}
import type {RouteSegment,ScenePath} from './edges'
import type {KeyHit} from './hits'
type Hooks<Entry extends {fk:unknown}>={
  state:{model:{entities:Entity[],relationships:Relation[],isas:Isa[],constraints?:SemanticConstraint[]},selected:Selection}
  edgesEl:SVGElement,overlayEl:HTMLElement,setScene?:(keys:KeyHit[],isas:IsaPath[])=>void,
  board:{track:(el:HTMLElement,x:number,y:number)=>void,cardViewport:(render:(bounds?:CardBounds)=>void)=>void,stemLayer:(rows:Record<string,Stem>|null,routes?:RouteSegment[],scene?:ScenePath[])=>void,paint:()=>void,config:{lines?:string,bridges?:boolean,crowFoot?:boolean}},
  connections?:(stems:Record<string,Stem>,routes:RouteSegment[],scene:ScenePath[])=>void
  raster?:{nativeStems:boolean,onFailure:(fn:()=>void)=>void,update:(stems:Record<string,Stem>,routes:RouteSegment[],scene:ScenePath[])=>void},
  computeGeo:()=>Geo,layoutAttrs:(geo:Geo)=>Geo,edgePoint:(a:Point,b:Point,c:Shape)=>Point,
  externalIdRelIds:(o:Entity)=>{relId:string,labels:string[]}[],
  keyNamesOf:(o:Owner)=>string[],fkEntries:(o:Entity)=>Entry[],
  fkIsIdentifying:(o:Entity,fk:Entry['fk'])=>boolean,fkLabel:(entry:Entry)=>string
}
function clamp(n:number,min:number,max:number){return Math.max(min,Math.min(max,n))}
// Keep model anchors independent from CSS and preserve focused controls during
// drags. A vector export must never replace the mounted screen coordinates.
type CardBounds={left:number,top:number,right:number,bottom:number}
type Cardinality=Point&{relId:string,pid:string,text:string,total:boolean,role?:string,title:string}
function cardinalities(host:HTMLElement){
  type Rows=Map<string,Map<string,Cardinality>>
  let rows:Rows=new Map()
  let cards:Cardinality[]=[]
  let index:ViewportIndex<Cardinality,Cardinality>|undefined
  const visible=new Map<Cardinality,HTMLButtonElement>()
  let dirty=true,previous:CardBounds|undefined
  function move(view:Cardinality,x:number,y:number){
    if(view.x===x&&view.y===y)return
    // The existing button moves in place. A rigid drag only needs to
    // reconcile the visible set when a label crosses the camera boundary.
    if(!dirty&&previous){
      const {left,right,top,bottom}=previous
      const wasOutside=view.x<left||view.x>right||view.y<top||view.y>bottom
      dirty=wasOutside!==(x<left||x>right||y<top||y>bottom)
    }
    view.x=x;view.y=y
    index?.set(view,view)
    const button=visible.get(view)
    if(button){
      button.style.left=x+'px'
      button.style.top=y+'px'
    }
  }
  function mount(view:Cardinality){
    const {x,y,text,total,relId,pid,role,title}=view
    const button=document.createElement('button')
    button.type='button'
    button.className='er-edge-label er-card'+(total?' total':'')
    button.style.left=x+'px'
    button.style.top=y+'px'
    Object.assign(button.dataset,{act:'edit-card',relId,pid})
    button.title=title
    const card=document.createElement('span')
    card.className='card'+(total?' total':'')
    card.textContent=text
    button.append(card)
    if(role){
      const detail=document.createElement('span')
      detail.className='role'
      detail.textContent=role
      button.append(detail)
    }
    visible.set(view,button)
    return button
  }
  // Large scenes retain all model anchors, but only the viewport needs DOM
  // controls. Keep the focused button mounted across pan, zoom and drag.
  function render(bounds?:CardBounds){
    if(!dirty&&previous?.left===bounds?.left&&previous?.top===bounds?.top&&
        previous?.right===bounds?.right&&previous?.bottom===bounds?.bottom)return
    previous=bounds;dirty=false
    const virtual=!!bounds&&cards.length>512
    const outside=({x,y}:Cardinality)=>!!bounds&&
      (x<bounds.left||x>bounds.right||y<bounds.top||y>bounds.bottom)
    const focused=document.activeElement
    for(const [view,button] of visible){
      if(rows.get(view.relId)?.get(view.pid)!==view||(virtual&&button!==focused&&outside(view))){
        visible.delete(view)
        button.remove()
      }
    }
    let cursor=host.firstChild
    const candidates=index&&bounds?
      index.near(bounds.left,bounds.top,bounds.right,bounds.bottom):cards
    for(const view of candidates){
      const hidden=outside(view)
      if(virtual&&hidden&&!visible.has(view))continue
      const button=visible.get(view)??mount(view)
      button.toggleAttribute('data-er-culled',hidden)
      if(cursor===button)cursor=cursor.nextSibling
      else host.insertBefore(button,cursor)
    }
  }
  function frame(){
    // Most full geometry reconciliations after a drag only change positions.
    // Keep the ordered rows and their spatial index until an identity,
    // caption, locale or relative ordering actually changes.
    let updated:Cardinality[]|undefined,offset=0
    const title=WS.t('Edit cardinality','Modifica cardinalità','点击修改基数')
    function add(x:number,y:number,text:string,total:boolean,relId:string,pid:string,role?:string){
      const current=cards[offset]
      let view=current?.relId===relId&&current.pid===pid?current:rows.get(relId)?.get(pid)
      if(!view||view.text!==text||view.total!==total||view.role!==role||view.title!==title){
        view={relId,pid,x,y,text,total,role,title}
      }else move(view,x,y)
      if(!updated&&view!==current)updated=cards.slice(0,offset)
      updated?.push(view)
      offset++
    }
    function finish(){
      if(!updated&&offset===cards.length)return
      cards=updated??cards.slice(0,offset)
      rows=new Map();dirty=true
      index=cards.length>512?new ViewportIndex():undefined
      for(const card of cards){
        let group=rows.get(card.relId)
        if(!group)rows.set(card.relId,group=new Map())
        group.set(card.pid,card)
        index?.set(card,card)
      }
    }
    return {add,finish}
  }
  function centre(relId:string,pid:string){
    const view=rows.get(relId)?.get(pid)
    if(view)return {x:view.x,y:view.y}
  }
  function reposition(relId:string,pid:string,x:number,y:number){
    const view=rows.get(relId)?.get(pid)
    if(view)move(view,x,y)
  }
  return {frame,render,centre,reposition}
}
export function createConnections<Entry extends {fk:unknown}>(hooks:Hooks<Entry>){
  const {state,edgesEl,overlayEl,board,raster,computeGeo,layoutAttrs,edgePoint,externalIdRelIds,keyNamesOf,fkEntries,fkIsIdentifying,fkLabel}=hooks
    const cards=cardinalities(overlayEl)
    board.cardViewport(cards.render)
    const isaLabels=new Map<string,HTMLButtonElement>()
    const constraintLabels=new Map<string,HTMLDivElement>()
    function patchDrawing(layer:Element, next:DocumentFragment, start:ChildNode|null = layer.firstChild) {
      if (!layer.firstChild) { layer.append(next); return; }
      let current=start;
      for(let node=next.firstChild;node;){
        if(!current){layer.append(next);break;}
        const after=current.nextSibling, following=node.nextSibling;
        if(!current.isEqualNode(node))current.replaceWith(node)
        else node.remove()
        current=after;
        node=following;
      }
      while(current){const after=current.nextSibling;current.remove();current=after;}
    }
    const stemGeometry = new WeakMap<ChildNode,Stem>();
    const sameShape = (a:Shape,b:Shape) => a.x===b.x && a.y===b.y && a.w===b.w && a.h===b.h && a.ntype===b.ntype;
    function paintEdges(preGeo?:Geo,record?:Recording,positions?:Geo,paint=board.paint){
      const keyHits:KeyHit[]=[]
      const scene:ScenePath[]|undefined=!record&&raster?.nativeStems?[]:undefined
      const batch=record||document.createDocumentFragment()
      const mounted=record?null:cards.frame()
      let participantIds:{from:string,to:string}|undefined
      let participant:Participant|undefined
      const routes:RouteSegment[]=[]
      const externalLinks=new Set<string>()
      function emit(item:Primitive){
        if(participantIds)Object.assign(item.dataset,participantIds)
        if(batch instanceof DocumentFragment){
          if(!(item instanceof SVGElement))throw Error('Missing SVG primitive')
          batch.append(item)
        }else batch.appendChild(item)
      }
      const create=(tag:Tag):Primitive=>record?record.createElementNS('http://www.w3.org/2000/svg',tag):document.createElementNS('http://www.w3.org/2000/svg',tag)
      const makeLine:MakeLine=(x,y,u,v,cls)=>{
        const line=create('line')
        line.setAttribute('x1',String(x));line.setAttribute('y1',String(y))
        line.setAttribute('x2',String(u));line.setAttribute('y2',String(v))
        line.setAttribute('class','e-line '+cls)
        return line
      }
      const geo = preGeo || computeGeo();
      const pos = positions||layoutAttrs(geo);

      const attrStems:Record<string,Stem> = Object.create(null);
      const relStems:Record<string,Link[]> = Object.create(null);
      // Stems form a contiguous prefix. Reconcile curves from its end.
      // Screen strokes go to the renderer. Only the fallback reconciles SVG.
      let cursor=record||scene?null:edgesEl.firstChild
      function attrLink(parentShape:Shape,attrId:string,cls:string) {
        const ap = pos[attrId];
        if (!ap || !parentShape) return;
        if(scene){
          const p1=edgePoint(parentShape,ap,parentShape),p2=edgePoint(ap,parentShape,ap)
          attrStems[attrId]={p1,p2,cls,parent:parentShape,attr:ap}
          return
        }
        const old = cursor && stemGeometry.get(cursor);
        const line = old && cursor instanceof SVGLineElement ? cursor : null;
        if (line) cursor = line.nextSibling;
        if (old && old.attr===ap && old.cls===cls && sameShape(old.parent,parentShape) && sameShape(old.attr,ap)) {
          attrStems[attrId] = old;
          return;
        }
        const p1 = edgePoint(parentShape, ap, parentShape);
        const p2 = edgePoint(ap, parentShape, ap);
        const ln = line || makeLine(p1.x, p1.y, p2.x, p2.y, cls);
        if (line) {
          ln.setAttribute('x1',String(p1.x)); ln.setAttribute('y1',String(p1.y));
          ln.setAttribute('x2',String(p2.x)); ln.setAttribute('y2',String(p2.y));
          if (old?.cls!==cls) ln.setAttribute('class','e-line '+cls);
        } else {
          ln.setAttribute('stroke-linecap', 'round');
          emit(ln);
        }
        attrStems[attrId] = {p1,p2,cls,parent:parentShape,attr:ap,line:ln};
        if(ln instanceof SVGLineElement)stemGeometry.set(ln, attrStems[attrId]);
      }
      // 实体 / 关系 → 属性小球，以及复合属性 → 子属性
      function descendants(parent:Field){
        if(!parent.children?.length)return
        for(const child of parent.children){
          attrLink(pos[parent.id],child.id,'attr child')
          descendants(child)
        }
      }
      state.model.entities.forEach(function (ent) {
        const g = geo[ent.id];
        if (!g) return;
        ent.attributes.forEach(function (a) {
          attrLink(g, a.id, 'attr');
          descendants(a);
        });
      });
      state.model.relationships.forEach(function (rel) {
        const g = geo[rel.id];
        if (!g) return;
        rel.attributes.forEach(function (a) {
          attrLink(g, a.id, 'attr');
          descendants(a);
        });
      });
      function routePath(d:string,role:'keychain'|'total'|'route'|'constraint',owner?:string){
        if(scene){
          scene.push(owner?{d,role,from:owner}:{d,role,...participantIds})
          return
        }
        const path=create('path')
        path.setAttribute('d',d)
        path.setAttribute('class','e-line '+(role==='route'?'':role))
        path.setAttribute('fill','none')
        emit(path)
      }
      function offsetPolyline(pts:Point[],offset:number):Point[]{
        const out:Point[]=[]
        const normals:Point[]=[]
        for(let i=0;i<pts.length-1;i++){
          const dx=pts[i+1].x-pts[i].x,dy=pts[i+1].y-pts[i].y,len=Math.hypot(dx,dy)||1
          normals.push({x:-dy/len,y:dx/len})
        }
        for(let i=0;i<pts.length;i++){
          if(i===0){
            out.push({x:pts[0].x+normals[0].x*offset,y:pts[0].y+normals[0].y*offset})
          }else if(i===pts.length-1){
            const n=normals[normals.length-1]
            out.push({x:pts[i].x+n.x*offset,y:pts[i].y+n.y*offset})
          }else{
            const n1=normals[i-1],n2=normals[i]
            const denom=Math.max(.5,1+n1.x*n2.x+n1.y*n2.y)
            const mx=(n1.x+n2.x)/denom,my=(n1.y+n2.y)/denom
            const scale=Math.min(2,Math.hypot(mx,my)||1)/(Math.hypot(mx,my)||1)
            out.push({x:pts[i].x+mx*scale*offset,y:pts[i].y+my*scale*offset})
          }
        }
        return out
      }
      function polylineD(pts:Point[]){
        return pts.map((p,i)=>(i?'L':'M')+p.x.toFixed(1)+','+p.y.toFixed(1)).join(' ')
      }
      function offsetQuad(p0:Point,p1:Point,p2:Point,offset:number){
        const l0=Math.hypot(p1.x-p0.x,p1.y-p0.y)||1
        const l2=Math.hypot(p2.x-p1.x,p2.y-p1.y)||1
        const n0={x:-(p1.y-p0.y)/l0,y:(p1.x-p0.x)/l0}
        const n2={x:-(p2.y-p1.y)/l2,y:(p2.x-p1.x)/l2}
        const denom=Math.max(.5,1+n0.x*n2.x+n0.y*n2.y)
        const n1={x:(n0.x+n2.x)/denom,y:(n0.y+n2.y)/denom}
        const q0={x:p0.x+n0.x*offset,y:p0.y+n0.y*offset}
        const q1={x:p1.x+n1.x*offset,y:p1.y+n1.y*offset}
        const q2={x:p2.x+n2.x*offset,y:p2.y+n2.y*offset}
        return 'M'+q0.x.toFixed(1)+','+q0.y.toFixed(1)+' Q'+q1.x.toFixed(1)+','+q1.y.toFixed(1)+' '+q2.x.toFixed(1)+','+q2.y.toFixed(1)
      }
      // Per-paint index shared by live routing and export. Expand by maximum extent
      // to retain crossings and boxes spanning a tile boundary.
      const crossings=board.config.bridges?new ViewportIndex<number,Point&{a:Point,b:Point}>():null;
      let bridgeId=0, reachX=0, reachY=0;
      const obstacles=board.config.lines==='avoid'||board.config.lines==='elbow'?new ViewportIndex<string,Shape&{id:string}>():null;
      // Score a small set of alternatives against the actual earlier segments,
      // including double participation. Never change a manually placed bend.
      const occupied=obstacles?new ViewportIndex<number,Point&{a:Point,b:Point}>():null
      let strokeNo=0,halfW=0,halfH=0
      function remember(a:Point,b:Point){
        if(!occupied)return
        halfW=Math.max(halfW,Math.abs(a.x-b.x)/2)
        halfH=Math.max(halfH,Math.abs(a.y-b.y)/2)
        occupied.set(strokeNo++,{x:(a.x+b.x)/2,y:(a.y+b.y)/2,a,b})
      }
      function intersects(start:Point,end:Point){
        if(!occupied||!strokeNo)return false
        const dx=end.x-start.x,dy=end.y-start.y
        let budget=96
        for(const {a,b} of occupied.near(Math.min(start.x,end.x)-halfW,Math.min(start.y,end.y)-halfH,
            Math.max(start.x,end.x)+halfW,Math.max(start.y,end.y)+halfH)){
          if(--budget<0)break
          const ex=b.x-a.x,ey=b.y-a.y,x=a.x-start.x,y=a.y-start.y,det=dx*ey-dy*ex
          if(Math.abs(det)<.01){
            if(Math.abs(x*dy-y*dx)>.01)continue
            const axis=Math.abs(dx)>Math.abs(dy)?'x':'y'
            if(Math.min(Math.max(a[axis],b[axis]),Math.max(start[axis],end[axis]))-
               Math.max(Math.min(a[axis],b[axis]),Math.min(start[axis],end[axis]))>12)return true
          }else{
            const u=(x*ey-y*ex)/det,v=(x*dy-y*dx)/det
            if(u>0&&u<1&&v>0&&v<1)return true
          }
        }
        return false
      }
      let marginX=0,marginY=0;
      if(obstacles)for(const [id,g] of Object.entries(geo)){
        obstacles.set(id,{...g,id});
        marginX=Math.max(marginX,g.w/2+13);
        marginY=Math.max(marginY,g.h/2+13);
      }
      function segment(start:Point,end:Point,total:boolean) {
        const dx=end.x-start.x,dy=end.y-start.y,len=Math.hypot(dx,dy);
        if(len<0.1)return;
        if(scene&&!crossings&&participant&&participantIds){
          routes.push({p1:start,p2:end,from:participantIds.from,field:participant,total,
            fromBox:geo[participantIds.from],toBox:geo[participant.entityId]})
          return
        }
        const hits=[];
        if(crossings)for(const {a,b} of crossings.near(
          Math.min(start.x,end.x)-reachX,Math.min(start.y,end.y)-reachY,
          Math.max(start.x,end.x)+reachX,Math.max(start.y,end.y)+reachY)){
          const ex=b.x-a.x,ey=b.y-a.y,det=dx*ey-dy*ex;
          if(Math.abs(det)<.01)continue;
          const x=a.x-start.x,y=a.y-start.y;
          const s=(x*ey-y*ex)/det,u=(x*dy-y*dx)/det;
          if(s*len>9&&(1-s)*len>9&&u>.05&&u<.95)hits.push(s*len);
        }
        if(crossings){
          crossings.set(bridgeId++,{x:(start.x+end.x)/2,y:(start.y+end.y)/2,a:start,b:end});
          reachX=Math.max(reachX,Math.abs(dx)/2+1);
          reachY=Math.max(reachY,Math.abs(dy)/2+1);
        }
        const pt=(s:number,o=0)=>(start.x+(dx*s-dy*o)/len)+','+(start.y+(dy*s+dx*o)/len);
        const sortedHits=hits.sort((a,b)=>a-b);
        const shifts=total?[-2,2]:[0];
        for(const shift of shifts){
          let d='M'+pt(0,shift),last=-16;
          for(const h of sortedHits){
            if(h-last<15)continue;
            d+=' L'+pt(h-6,shift)+' Q'+pt(h,shift+11)+' '+pt(h+6,shift);last=h;
          }
          routePath(d+' L'+pt(len,shift),total?'total':'route')
        }
      }
      function emitPolyline(pts:Point[],total:boolean){
        if(occupied)for(let i=1;i<pts.length;i++)remember(pts[i-1],pts[i])
        if(total&&!crossings&&pts.length>=2){
          routePath(polylineD(offsetPolyline(pts,-2)),'total')
          routePath(polylineD(offsetPolyline(pts,2)),'total')
          return
        }
        for(let i=1;i<pts.length;i++)segment(pts[i-1],pts[i],total)
      }
      function drawRelationLink(pa:Point,pb:Point,double:boolean,curveOffset:number,participant:Participant,relId:string) {
        const dx = pb.x - pa.x, dy = pb.y - pa.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len;
        if(participant.bendX||participant.bendY){
          const corner={x:(pa.x+pb.x)/2+(participant.bendX||0),y:(pa.y+pb.y)/2+(participant.bendY||0)};
          emitPolyline([pa,corner,pb],double);
          return {x:corner.x+12,y:corner.y-12,ctrl:null};
        }
        if(!curveOffset&&obstacles){
          const blocked=(s:Point,e:Point)=>{
            for(const g of obstacles.near(Math.min(s.x,e.x)-marginX,Math.min(s.y,e.y)-marginY,
                                          Math.max(s.x,e.x)+marginX,Math.max(s.y,e.y)+marginY)){
              if(g.id===relId||g.id===participant.entityId)continue;
              const x=g.w/2+12,y=g.h/2+12;
              const tx=(e.x-s.x)||1e-8,ty=(e.y-s.y)||1e-8;
              const x0=(g.x-x-s.x)/tx,x1=(g.x+x-s.x)/tx,y0=(g.y-y-s.y)/ty,y1=(g.y+y-s.y)/ty;
              if(Math.max(0,Math.min(x0,x1),Math.min(y0,y1))<=Math.min(1,Math.max(x0,x1),Math.max(y0,y1)))return true;
            }
            return false;
          };
          const routeAround=()=>{
            const local=obstacles.near(Math.min(pa.x,pb.x)-marginX-64,Math.min(pa.y,pb.y)-marginY-64,
              Math.max(pa.x,pb.x)+marginX+64,Math.max(pa.y,pb.y)+marginY+64)
            const entityId=participant.entityId
            function* nearby(){
              for(const g of local)if(g.id!==relId&&g.id!==entityId)yield g
            }
            const path=detour(pa,pb,nearby(),blocked)
            if(!path||path.length<2)return
            let mid=pa,longest=0
            for(let i=1;i<path.length;i++){
              const a=path[i-1],b=path[i],length=Math.abs(a.x-b.x)+Math.abs(a.y-b.y)
              if(length>longest){longest=length;mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2}}
            }
            emitPolyline(path,double)
            return {x:mid.x+8,y:mid.y-12,ctrl:null}
          }
          if(board.config.lines==='elbow'){
            const x=(pa.x+pb.x)/2,start={x,y:pa.y},end={x,y:pb.y}
            if(blocked(pa,start)||blocked(start,end)||blocked(end,pb)){
              const result=routeAround()
              if(result)return result
            }
            else if(intersects(pa,start)||intersects(start,end)||intersects(end,pb)){
              const my=(pa.y+pb.y)/2,a={x:pa.x,y:my},b={x:pb.x,y:my}
              if(!blocked(pa,a)&&!blocked(a,b)&&!blocked(b,pb)&&!intersects(pa,a)&&!intersects(a,b)&&!intersects(b,pb)){
                emitPolyline([pa,a,b,pb],double)
                return {x:x+8,y:my-12,ctrl:null}
              }
            }
          }else if(blocked(pa,pb)){
            // Prefer a short diagonal. For staggered obstacles a single
            // midpoint cannot reach a clear lane near either endpoint.
            for(const step of [24,48,80,128,192,288,384,496]){
              if(step===128){
                const result=routeAround()
                if(result)return result
              }
              for(const sign of [1,-1]){
                const mid={x:(pa.x+pb.x)/2+nx*step*sign,y:(pa.y+pb.y)/2+ny*step*sign}
                if(blocked(pa,mid)||blocked(mid,pb))continue
                emitPolyline([pa,mid,pb],double)
                return {x:mid.x+8,y:mid.y-12,ctrl:null}
              }
            }
          }else if(intersects(pa,pb)){
            for(const step of [24,-24,48,-48,80,-80]){
              if(Math.abs(step)>len*.45)continue
              const mid={x:(pa.x+pb.x)/2+nx*step,y:(pa.y+pb.y)/2+ny*step}
              if(blocked(pa,mid)||blocked(mid,pb)||intersects(pa,mid)||intersects(mid,pb))continue
              emitPolyline([pa,mid,pb],double)
              return {x:mid.x+8,y:mid.y-12,ctrl:null}
            }
          }
        }
        if (!curveOffset && board.config.lines==='elbow') {
          const mx=(pa.x+pb.x)/2;
          emitPolyline([{x:pa.x,y:pa.y},{x:mx,y:pa.y},{x:mx,y:pb.y},{x:pb.x,y:pb.y}],double);
          return {x:mx+16,y:(pa.y+pb.y)/2-12,ctrl:null};
        }
        if(!curveOffset && board.config.lines==='curve')curveOffset=54;
        if (!curveOffset) {
          remember(pa,pb)
          segment(pa,pb,double);
          const t = 0.58;
          const mx = pa.x + dx * t, my = pa.y + dy * t;
          return { x: mx + nx * 14, y: my + ny * 14, ctrl: null };
        }
        const cx = (pa.x + pb.x) / 2 + nx * curveOffset;
        const cy = (pa.y + pb.y) / 2 + ny * curveOffset;
        if(double){
          routePath(offsetQuad(pa,{x:cx,y:cy},pb,-2),'total')
          routePath(offsetQuad(pa,{x:cx,y:cy},pb,2),'total')
        }else{
          routePath('M'+pa.x.toFixed(1)+','+pa.y.toFixed(1)+' Q'+cx.toFixed(1)+','+cy.toFixed(1)+' '+pb.x.toFixed(1)+','+pb.y.toFixed(1),'route')
        }
        const t = 0.5, mt = 0.5;
        const qx = mt * mt * pa.x + 2 * mt * t * cx + t * t * pb.x;
        const qy = mt * mt * pa.y + 2 * mt * t * cy + t * t * pb.y;
        const sign = curveOffset >= 0 ? 1 : -1;
        return { x: qx + nx * sign * 14, y: qy + ny * sign * 14, ctrl: { x: cx, y: cy } };
      }
      state.model.relationships.forEach(function (rel) {
        const a = geo[rel.id];
        if (!a) return;
        const counts:Record<string,number> = Object.create(null);
        rel.participants.forEach(function (p) { counts[p.entityId] = (counts[p.entityId] || 0) + 1; });
        const seen:Record<string,number> = Object.create(null);
        rel.participants.forEach(function (p) {
          const b = geo[p.entityId];
          if (!b) return;
          const totalOcc = counts[p.entityId] || 1;
          const idxOcc = seen[p.entityId] || 0;
          seen[p.entityId] = idxOcc + 1;
          const curveOffset = totalOcc > 1 ? (idxOcc - (totalOcc - 1) / 2) * 56 : 0;
          const pa = edgePoint(a, b, a);
          const pb = edgePoint(b, a, b);
          participantIds={from:rel.id,to:p.entityId};participant=p
          // Participation belongs to this role in Chen, but describes the
          // opposite endpoint in a binary Crow's Foot relationship.
          const other=rel.participants[0]===p?rel.participants[1]:rel.participants[0]
          const length=Math.hypot(pa.x-pb.x,pa.y-pb.y)
          const crow=board.config.crowFoot&&rel.participants.length===2&&other&&
            !curveOffset&&!p.bendX&&!p.bendY&&length>38&&
            (!board.config.lines||board.config.lines==='straight')&&
            (String(other.max)==='1'||other.max==='N')&&(other.min===0||other.min===1)
          const lbl = drawRelationLink(pa, pb, !crow&&p.min >= 1, curveOffset,p,rel.id);
          if(crow){
            const ux=(pa.x-pb.x)/length,uy=(pa.y-pb.y)/length
            const pt=(d:number,s:number)=>({x:pb.x+ux*d-uy*s,y:pb.y+uy*d+ux*s})
            const mark=(points:Point[])=>routePath(polylineD(points),'route')
            mark(other.max==='N'?[pt(1,-6),pt(12,0),pt(1,6)]:[pt(9,-6),pt(9,6)])
            if(other.min)mark([pt(18,-6),pt(18,6)])
            else mark(Array.from({length:17},(_,j)=>pt(19+4*Math.cos(j*Math.PI/8),4*Math.sin(j*Math.PI/8))))
          }
          participantIds=undefined;participant=undefined
          const x=lbl.x+(p.labelX||0),y=lbl.y+(p.labelY||0),text='('+p.min+','+p.max+')'
          if(obstacles){
            const w=Math.min(240,Math.max(44,(p.role?.length??0)*9+12))
            const h=p.role?36:20
            const id='label:'+rel.id+':'+p.id
            obstacles.set(id,{id,x,y,w,h})
            marginX=Math.max(marginX,w/2+13);marginY=Math.max(marginY,h/2+13)
          }
          if(record)record.labels.push({x,y,text,total:p.min>=1,role:p.role})
          else mounted?.add(x,y,text,p.min>=1,rel.id,p.id,p.role)
          const stemKey = rel.id + ':' + p.entityId;
          if (!relStems[stemKey]) relStems[stemKey] = [];
          relStems[stemKey].push({ pb: pb, pa: pa, ctrl: lbl.ctrl, lbl: lbl });
        });
      });
      // chiave composta（多键弧线 + 交叉小圆点 + 端头实心黑圆）与 chiave esterna（外部标识横杠 + 实心黑圆）
      function sampleRelStem(rs:Link,targetDist:number) {
        if (!rs.ctrl) {
          const dx = rs.pa.x - rs.pb.x, dy = rs.pa.y - rs.pb.y;
          const fullLen = Math.hypot(dx, dy) || 1;
          const d = clamp(targetDist, 12, Math.min(26, Math.max(12, fullLen * 0.34)));
          const ux = dx / fullLen, uy = dy / fullLen;
          return {
            p: { x: rs.pb.x + ux * d, y: rs.pb.y + uy * d },
            u: { x: ux, y: uy },
            fullLen: fullLen
          };
        }
        const P0 = rs.pb, P1 = rs.ctrl, P2 = rs.pa;
        const approxLen = Math.hypot(P1.x - P0.x, P1.y - P0.y) + Math.hypot(P2.x - P1.x, P2.y - P1.y);
        const goal = clamp(targetDist, 12, Math.min(26, Math.max(12, approxLen * 0.30)));
        let acc = 0, prevX = P0.x, prevY = P0.y, bestT = 0.22;
        const STEPS = 32;
        for (let s = 1; s <= STEPS; s += 1) {
          const t = s / STEPS, mt = 1 - t;
          const x = mt * mt * P0.x + 2 * mt * t * P1.x + t * t * P2.x;
          const y = mt * mt * P0.y + 2 * mt * t * P1.y + t * t * P2.y;
          acc += Math.hypot(x - prevX, y - prevY);
          prevX = x; prevY = y;
          if (acc >= goal) { bestT = t; break; }
        }
        const mt = 1 - bestT;
        const px = mt * mt * P0.x + 2 * mt * bestT * P1.x + bestT * bestT * P2.x;
        const py = mt * mt * P0.y + 2 * mt * bestT * P1.y + bestT * bestT * P2.y;
        const tx = 2 * mt * (P1.x - P0.x) + 2 * bestT * (P2.x - P1.x);
        const ty = 2 * mt * (P1.y - P0.y) + 2 * bestT * (P2.y - P1.y);
        const tl = Math.hypot(tx, ty) || 1;
        return { p: { x: px, y: py }, u: { x: tx / tl, y: ty / tl }, fullLen: approxLen };
      }
      function drawKeyChains(owner:Owner,rootKind:string,rootId:string) {
        const g = geo[rootId];
        if (!g) return;
        const cx = g.x, cy = g.y;
        const unit = function (ax:number,ay:number,bx:number,by:number) {
          const dx = bx - ax, dy = by - ay;
          const l = Math.hypot(dx, dy) || 1;
          return { x: dx / l, y: dy / l, len: l };
        };
        const boxMargin = {
          left: cx - g.w / 2 - 7,
          right: cx + g.w / 2 + 7,
          top: cy - g.h / 2 - 7,
          bottom: cy + g.h / 2 + 7
        };
        const safeBox = {
          left: cx - g.w / 2 - 11,
          right: cx + g.w / 2 + 11,
          top: cy - g.h / 2 - 11,
          bottom: cy + g.h / 2 + 11
        };
        const ptInside = function (pt:Point,rect:typeof boxMargin) {
          return pt.x >= rect.left && pt.x <= rect.right && pt.y >= rect.top && pt.y <= rect.bottom;
        };
        const pushOut = function (pt:Point,fallback:Point) {
          if (!ptInside(pt, safeBox)) return pt;
          let d:Point = unit(cx, cy, pt.x, pt.y);
          if (Math.hypot(pt.x - cx, pt.y - cy) < 2 && fallback) d = fallback;
          let tx = Infinity, ty = Infinity;
          if (d.x > 1e-5) tx = (safeBox.right - pt.x) / d.x;
          else if (d.x < -1e-5) tx = (safeBox.left - pt.x) / d.x;
          if (d.y > 1e-5) ty = (safeBox.bottom - pt.y) / d.y;
          else if (d.y < -1e-5) ty = (safeBox.top - pt.y) / d.y;
          const tExit = Math.min(tx, ty);
          if (!isFinite(tExit) || tExit < 0) return pt;
          return { x: pt.x + d.x * (tExit + 2), y: pt.y + d.y * (tExit + 2) };
        };
        const stems:Key[]=[];
        const usedAttrStems:Record<string,boolean> = Object.create(null);
        const isWeakOwner=rootKind==='entity'&&'weak' in owner&&owner.weak
        ;(owner.attributes || []).forEach(function (a) {
          if ((a.key || (isWeakOwner && a.partial)) && attrStems[a.id]) {
            const st = attrStems[a.id];
            const u = unit(st.p1.x, st.p1.y, st.p2.x, st.p2.y);
            const d = Math.min(22, Math.max(12, u.len * 0.46), Math.max(8, u.len - 6));
            stems.push({
              p: { x: st.p1.x + u.x * d, y: st.p1.y + u.y * d },
              u: { x: u.x, y: u.y },
              isExternal: false
            });
            usedAttrStems[a.id] = true;
          }
          fields(a.children || []).forEach(function (c) {
            if (!c.key && !(isWeakOwner && c.partial)) return;
            const st = attrStems[c.id] || (!usedAttrStems[a.id] && attrStems[a.id]);
            if (!st) return;
            const u = unit(st.p1.x, st.p1.y, st.p2.x, st.p2.y);
            const d = Math.min(22, Math.max(12, u.len * 0.46), Math.max(8, u.len - 6));
            stems.push({
              p: { x: st.p1.x + u.x * d, y: st.p1.y + u.y * d },
              u: { x: u.x, y: u.y },
              isExternal: false
            });
            usedAttrStems[a.id] = true;
          });
        });
        const extList = rootKind === 'entity' && 'fks' in owner ? externalIdRelIds(owner) : [];
        extList.forEach(function (item) {
          externalLinks.add(item.relId)
          const rsList = relStems[item.relId + ':' + owner.id];
          const rs = rsList && rsList[0];
          if (!rs) return;
          const approx = Math.hypot(rs.pa.x - rs.pb.x, rs.pa.y - rs.pb.y);
          const samp = sampleRelStem(rs, approx * 0.22);
          stems.push({
            p: samp.p,
            u: samp.u,
            pb: rs.pb,
            isExternal: true,
            lbl: rs.lbl
          });
        });
        if (!stems.length) return;
        const ownNames = keyNamesOf(owner);
        const fkNames = rootKind === 'entity' && 'fks' in owner ? fkEntries(owner).filter(function (e) { return fkIsIdentifying(owner, e.fk); }).map(fkLabel) : [];
        const allKeyNames = ownNames.concat(fkNames.length ? fkNames : extList.reduce<string[]>(function (acc, it) { return acc.concat(it.labels); }, []));
        const addHit = function (x:number,y:number,isComposite:boolean) {
          if (!record && allKeyNames.length) {
            keyHits.push({x:Number(x.toFixed(1)),y:Number(y.toFixed(1)),r:10,names:allKeyNames,composite:isComposite})
          }
        };
        function keyDot(pt:Point,role:'cross'|'dot'){
          const cx=pt.x.toFixed(1),cy=pt.y.toFixed(1),r=role==='dot'?5.2:2.6
          if(scene){
            const x=+cx,y=+cy
            scene.push({d:'M'+(x-r)+','+y+'a'+r+','+r+' 0 1,0 '+(2*r)+',0a'+r+','+r+' 0 1,0 '+(-2*r)+',0',
              role,box:{x:x-r,y:y-r,width:r*2,height:r*2}})
            return
          }
          const dot=create('circle')
          dot.setAttribute('cx',cx);dot.setAttribute('cy',cy);dot.setAttribute('r',String(r))
          dot.setAttribute('class','e-key'+role)
          emit(dot)
        }
        const addCross=(pt:Point)=>keyDot(pt,'cross')
        const addMainDot = function (pt:Point,isComposite:boolean) {
          keyDot(pt,'dot')
          addHit(pt.x, pt.y, isComposite);
        };

        // Case A: chiave esterna（单外部标识关系，无自有键）
        if (stems.length === 1 && stems[0].isExternal && ownNames.length === 0) {
          const st = stems[0];
          const P = st.p;
          const pb = st.pb || P;
          // Align bar cleanly with entity face when stem exits top/bottom/side edges
          let bx = -st.u.y, by = st.u.x;
          if (Math.abs(pb.y - cy) >= g.h / 2 - 3 && Math.abs(st.u.y) > 0.35) {
            bx = 1; by = 0;
          } else if (Math.abs(pb.x - cx) >= g.w / 2 - 3 && Math.abs(st.u.x) > 0.35) {
            bx = 0; by = 1;
          }
          const scoreSide = function (sx:number,sy:number) {
            const tip = { x: P.x + sx * 25, y: P.y + sy * 25 };
            const mid = { x: P.x + sx * 12, y: P.y + sy * 12 };
            let score = 0;
            if (ptInside(tip, boxMargin) || ptInside(mid, boxMargin)) score -= 1000;
            if (st.lbl) score += Math.hypot(tip.x - st.lbl.x, tip.y - st.lbl.y);
            score += (-sx * 3 - sy * 4);
            return score;
          };
          if (scoreSide(-bx, -by) > scoreSide(bx, by)) { bx = -bx; by = -by; }
          let S = { x: P.x + bx * 25, y: P.y + by * 25 };
          if (ptInside(S, boxMargin)) {
            S = { x: S.x + st.u.x * 7, y: S.y + st.u.y * 7 };
          }
          const Q = { x: P.x - bx * 7, y: P.y - by * 7 };
          const E = { x: P.x - bx * 13 - st.u.x * 4.5, y: P.y - by * 13 - st.u.y * 4.5 };
          routePath('M' + S.x.toFixed(1) + ',' + S.y.toFixed(1) +
            ' L' + P.x.toFixed(1) + ',' + P.y.toFixed(1) +
            ' Q' + Q.x.toFixed(1) + ',' + Q.y.toFixed(1) + ' ' + E.x.toFixed(1) + ',' + E.y.toFixed(1),'keychain');
          addCross(P);
          addMainDot(S, false);
          return;
        }
        if (stems.length < 2) return;

        // Case B: chiave composta（按角度排序，C1 平滑贝塞尔走线，对边绕开矩形边界）
        const ordered = stems.map(function (st) {
          return { st: st, p: st.p, ang: Math.atan2(st.p.y - cy, st.p.x - cx) };
        }).sort(function (a, b) { return a.ang - b.ang; });
        let maxGap = -1, gapIdx = 0;
        for (let i = 0; i < ordered.length; i += 1) {
          const nextIdx = (i + 1) % ordered.length;
          let gap = ordered[nextIdx].ang - ordered[i].ang;
          if (gap <= 0) gap += Math.PI * 2;
          if (gap > maxGap) { maxGap = gap; gapIdx = i; }
        }
        const seq = [];
        for (let i = 0; i < ordered.length; i += 1) {
          seq.push(ordered[(gapIdx + 1 + i) % ordered.length]);
        }
        const quadCtrl = function (A:Point,B:Point,mode:string) {
          const dx = B.x - A.x, dy = B.y - A.y;
          const chord = Math.hypot(dx, dy) || 1;
          const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
          let ox = dy / chord, oy = -dx / chord;
          const rdx = mx - cx, rdy = my - cy;
          const dist = Math.hypot(rdx, rdy);
          if (mode === 'narrow') {
            const push = clamp(chord * 0.24, 11, 20);
            const raw = { x: mx + ox * push, y: my + oy * push };
            return ptInside(raw, safeBox) ? pushOut(raw, unit(cx, cy, mx, my)) : raw;
          }
          if (dist > 6) {
            if (ox * rdx + oy * rdy < 0) { ox = rdx / dist; oy = rdy / dist; }
            else { ox = (ox + rdx / dist) * 0.5; oy = (oy + rdy / dist) * 0.5; const l = Math.hypot(ox, oy) || 1; ox /= l; oy /= l; }
          }
          const boxR = 1 / (Math.abs(ox) / (g.w / 2 + 16) + Math.abs(oy) / (g.h / 2 + 16));
          const needed = Math.max(14, (boxR + 6) - dist);
          const push = clamp(needed * 1.85, 16, 62);
          const raw = { x: mx + ox * push, y: my + oy * push };
          return ptInside(raw, safeBox) ? pushOut(raw, unit(cx, cy, mx, my)) : raw;
        };
        const segs:{h1:Point,h2:Point,end:Point}[]=[];
        for (let i = 0; i < seq.length - 1; i += 1) {
          const A = seq[i].p, B = seq[i + 1].p;
          let dAng = seq[i + 1].ang - seq[i].ang;
          if (dAng <= 0) dAng += Math.PI * 2;
          if (dAng <= 2.35) {
            const c = quadCtrl(A, B, dAng < 1.05 ? 'narrow' : 'corner');
            segs.push({
              h1: { x: A.x + (2 / 3) * (c.x - A.x), y: A.y + (2 / 3) * (c.y - A.y) },
              h2: { x: B.x + (2 / 3) * (c.x - B.x), y: B.y + (2 / 3) * (c.y - B.y) },
              end: B
            });
          } else {
            // Wide / opposite-face span: two C1-continuous cubic arcs smoothly wrapping a padded side tangent
            const midAng = seq[i].ang + dAng / 2;
            const W = {
              x: cx + (g.w / 2 + 24) * Math.cos(midAng),
              y: cy + (g.h / 2 + 24) * Math.sin(midAng)
            };
            const tW = { x: -Math.sin(midAng), y: Math.cos(midAng) };
            const d1 = Math.hypot(W.x - A.x, W.y - A.y);
            const d2 = Math.hypot(B.x - W.x, B.y - W.y);
            const hLen1 = clamp(d1 * 0.42, 16, 44);
            const hLen2 = clamp(d2 * 0.42, 16, 44);
            const projCorner = function (P:Point) {
              if (Math.abs(tW.y) >= Math.abs(tW.x)) return { x: W.x, y: P.y };
              return { x: P.x, y: W.y };
            };
            const cAW = projCorner(A), cWB = projCorner(B);
            segs.push({
              h1: { x: A.x + (cAW.x - A.x) * 0.56, y: A.y + (cAW.y - A.y) * 0.56 },
              h2: { x: W.x - tW.x * hLen1, y: W.y - tW.y * hLen1 },
              end: W
            });
            segs.push({
              h1: { x: W.x + tW.x * hLen2, y: W.y + tW.y * hLen2 },
              h2: { x: B.x + (cWB.x - B.x) * 0.56, y: B.y + (cWB.y - B.y) * 0.56 },
              end: B
            });
          }
        }
        const firstSeg = segs[0];
        const lastSeg = segs[segs.length - 1];
        const startOut = unit(cx, cy, seq[0].p.x, seq[0].p.y);
        const t0 = unit(seq[0].p.x, seq[0].p.y, firstSeg.h1.x, firstSeg.h1.y);
        const startPt = pushOut({ x: seq[0].p.x - t0.x * 6, y: seq[0].p.y - t0.y * 6 }, startOut);
        const t1 = unit(lastSeg.h2.x, lastSeg.h2.y, lastSeg.end.x, lastSeg.end.y);
        const outDir = unit(cx, cy, lastSeg.end.x, lastSeg.end.y);
        const rawDot = { x: lastSeg.end.x + t1.x * 11, y: lastSeg.end.y + t1.y * 11 };
        let dotPt, endCmd;
        if (!ptInside(rawDot, safeBox)) {
          dotPt = rawDot;
          endCmd = 'L' + dotPt.x.toFixed(1) + ',' + dotPt.y.toFixed(1);
        } else {
          const bend = unit(0, 0, t1.x * 0.45 + outDir.x * 0.85, t1.y * 0.45 + outDir.y * 0.85);
          dotPt = pushOut({ x: lastSeg.end.x + bend.x * 11, y: lastSeg.end.y + bend.y * 11 }, outDir);
          const ctrlEnd = { x: lastSeg.end.x + t1.x * 5, y: lastSeg.end.y + t1.y * 5 };
          endCmd = 'Q' + ctrlEnd.x.toFixed(1) + ',' + ctrlEnd.y.toFixed(1) + ' ' + dotPt.x.toFixed(1) + ',' + dotPt.y.toFixed(1);
        }
        const dParts = [
          'M' + startPt.x.toFixed(1) + ',' + startPt.y.toFixed(1),
          'L' + seq[0].p.x.toFixed(1) + ',' + seq[0].p.y.toFixed(1)
        ];
        segs.forEach(function (s) {
          dParts.push('C' + s.h1.x.toFixed(1) + ',' + s.h1.y.toFixed(1) + ' ' +
            s.h2.x.toFixed(1) + ',' + s.h2.y.toFixed(1) + ' ' +
            s.end.x.toFixed(1) + ',' + s.end.y.toFixed(1));
        });
        dParts.push(endCmd);
        routePath(dParts.join(' '),'keychain',owner.id+':'+seq.length)
        seq.forEach(function (item) { addCross(item.p); });
        addMainDot(dotPt, true);
      }
      state.model.entities.forEach(function (ent) { drawKeyChains(ent, 'entity', ent.id); });
      state.model.relationships.forEach(function (rel) { drawKeyChains(rel, 'relationship', rel.id); });
      const used=new Set<string>()
      const isaPaths=nkIsa.draw(state.model.isas,geo,{
        line(id,x,y,u,v){
          const line=makeLine(x,y,u,v,'isa')
          if(!record)line.dataset.isa=id
          emit(line)
        },
        curve(id,d){
          const path=create('path')
          path.setAttribute('d',d);path.setAttribute('class','e-line isa');path.setAttribute('fill','none')
          if(!record)path.dataset.isa=id
          emit(path)
        },
        triangle(id,points){
          const triangle=create('polygon')
          triangle.setAttribute('points',points);triangle.setAttribute('class','e-isa-tri')
          triangle.dataset.isa=id
          emit(triangle)
        },
        label(id,x,y,text){
          if(record){record.labels.push({x,y,text:'('+text+')',isa:true});return}
          used.add(id)
          let el=isaLabels.get(id)
          if(!el){
            el=document.createElement('button')
            el.type='button';el.className='isa-label'
            el.dataset.node=id;el.dataset.ntype='isa'
            isaLabels.set(id,el)
          }
          if(el.parentNode!==overlayEl)overlayEl.append(el)
          const label=el
          label.classList.toggle('selected',state.selected?.ntype==='isa'&&state.selected.id===id)
          const aria=WS.t('Select generalization ','Seleziona generalizzazione ','选择泛化约束 ')+text
          if(label.getAttribute('aria-label')!==aria)label.setAttribute('aria-label',aria)
          if(label.textContent!=='('+text+')')label.textContent='('+text+')'
          const move=(x:number,y:number)=>{
            if(label.style.left!==x+'px')label.style.left=x+'px'
            if(label.style.top!==y+'px')label.style.top=y+'px'
            board.track(label,x,y)
          }
          move(x,y)
          return move
        }
      },scene)
      const usedConstraints=new Set<string>()
      if(state.model.constraints?.length){
        const tagMap:Record<string,string>={inclusion:'INCL',exclusion:'EXCL',equality:'EQ',xor:'XOR',total:'TOT',identifying:'ID'}
        const isaById=new Map(state.model.isas.map(i=>[i.id,i]))
        const targetAnchor=(tid:string):Shape|null=>{
          const g=geo[tid]
          if(g&&(g.w>0||g.h>0))return g
          const isa=isaById.get(tid)
          if(isa&&isa.parentId&&geo[isa.parentId]){
            const pg=geo[isa.parentId]
            const kids=isa.childIds.map(cid=>geo[cid]).filter(Boolean)
            if(kids.length){
              const cx=(pg.x+kids.reduce((s,k)=>s+k.x,0)/kids.length)/2
              const cy=(pg.y+kids.reduce((s,k)=>s+k.y,0)/kids.length)/2
              return {x:cx,y:cy,w:24,h:20,ntype:'isa'}
            }
            return pg
          }
          return g||null
        }
        for(const c of state.model.constraints){
          const boxes=c.targets.map(targetAnchor).filter((b):b is Shape=>!!b)
          if(!boxes.length)continue
          const tag=tagMap[c.kind]||String(c.kind).toUpperCase()
          let mid:Point
          if(boxes.length===1){
            const b=boxes[0]
            mid={x:b.x,y:b.y-b.h/2-24}
            const ep=edgePoint(b,mid,b)
            routePath('M'+ep.x.toFixed(1)+','+ep.y.toFixed(1)+' L'+mid.x.toFixed(1)+','+(mid.y+10).toFixed(1),'constraint')
          }else{
            const ax=boxes.reduce((s,b)=>s+b.x,0)/boxes.length
            const ay=boxes.reduce((s,b)=>s+b.y,0)/boxes.length
            if(boxes.length===2){
              const dx=boxes[1].x-boxes[0].x,dy=boxes[1].y-boxes[0].y,len=Math.hypot(dx,dy)||1
              mid={x:ax+(-dy/len)*24,y:ay+(dx/len)*24}
            }else{
              mid={x:ax,y:ay}
            }
            for(const b of boxes){
              const ep=edgePoint(b,mid,b)
              routePath('M'+ep.x.toFixed(1)+','+ep.y.toFixed(1)+' L'+mid.x.toFixed(1)+','+mid.y.toFixed(1),'constraint')
            }
          }
          if(record){
            record.labels.push({x:mid.x,y:mid.y,text:tag,role:c.name||undefined,constraint:true})
          }else{
            usedConstraints.add(c.id)
            let el=constraintLabels.get(c.id)
            if(!el){
              el=document.createElement('div')
              el.className='er-constraint-pill'
              el.dataset.constraintId=c.id
              constraintLabels.set(c.id,el)
            }
            if(el.parentNode!==overlayEl)overlayEl.append(el)
            if(el.textContent!==tag)el.textContent=tag
            const tip=(c.name||tag)+(c.note?' — '+c.note:'')
            if(el.title!==tip)el.title=tip
            const lx=Math.round(mid.x),ly=Math.round(mid.y)
            if(el.style.left!==lx+'px')el.style.left=lx+'px'
            if(el.style.top!==ly+'px')el.style.top=ly+'px'
            board.track(el,lx,ly)
          }
        }
      }
      if(!(batch instanceof DocumentFragment))return
      if(!scene)patchDrawing(edgesEl,batch,cursor)
      for(const [id,el] of isaLabels)if(!used.has(id)){el.remove();isaLabels.delete(id)}
      for(const [id,el] of constraintLabels)if(!usedConstraints.has(id)){el.remove();constraintLabels.delete(id)}
      mounted?.finish()
      // Index the complete frame once, including freshly reconciled cardinalities.
      // Painting before labels arrive invalidates the index on the next camera event.
      paint();
      hooks.setScene?.(keyHits,isaPaths)
      board.stemLayer(scene?attrStems:null,routes.length?routes:undefined,scene)
      if(scene){
        if(externalLinks.size)for(const route of routes)route.external=externalLinks.has(route.from)
        hooks.connections?.(attrStems,routes,scene)
        raster?.update(attrStems,routes,scene)
      }
    }
    raster?.onFailure(()=>paintEdges())
    return Object.assign(paintEdges,{isaLabels,cardCentre:cards.centre,moveCard:cards.reposition})
}
