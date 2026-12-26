import type {Model,Translate} from './er-types'
import {fields} from './field-tree'

// Use an allow-list, never serialize the live workspace, annotations or scripts.
export function boardDocument(model:Model,ids:string[],t:Translate,interactive:boolean){
  const selected=new Set(ids)
  const esc=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const rows=[...model.entities,...model.relationships].filter(n=>!selected.size||selected.has(n.id))
  if(!rows.length||rows.some(n=>!Number.isFinite(n.x)||!Number.isFinite(n.y)))return
  // Expanded cards can be much taller than their diagram symbols.
  const boxes=new Map<string,{x:number,y:number}>()
  const lanes=new Map<number,number>()
  for(const n of [...rows].sort((a,b)=>a.y-b.y)){
    const first=Math.floor(n.x/160),last=Math.floor((n.x+159)/160)
    const y=Math.max(n.y,lanes.get(first)??n.y,lanes.get(last)??n.y)
    boxes.set(n.id,{x:n.x,y})
    const end=y+60+(fields(n.attributes).length+('participants' in n?n.participants.length:0))*21
    lanes.set(first,end);lanes.set(last,end)
  }
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  const lines:string[]=[],nodes:string[]=[]
  for(const n of rows){
    const {x,y}=boxes.get(n.id)!
    const attrs=fields(n.attributes)
    const relation='participants' in n
    const detail=attrs.map(a=>(a.key?'◆ ':'')+a.name+(a.type?' · '+a.type:''))
    if(relation)for(const p of n.participants){
      const target=boxes.get(p.entityId)
      if(!target){detail.push('↗ '+t('Outside selection','Fuori selezione','选区外'));continue}
      lines.push('<line x1="'+(x+80)+'" y1="'+(y+22)+'" x2="'+(target.x+80)+'" y2="'+(target.y+22)+'" stroke="#8877b9" stroke-width="2"/>')
    }
    const height=44+detail.length*21
    left=Math.min(left,x-16);top=Math.min(top,y-16)
    right=Math.max(right,x+176);bottom=Math.max(bottom,y+height+16)
    function label(value:string,y:number){
      const chars=Array.from(value)
      return '<text x="10" y="'+y+'" font-size="12" fill="#222232"><title>'+esc(value)+'</title>'+esc(chars.length>18?chars.slice(0,17).join('')+'…':value)+'</text>'
    }
    nodes.push('<g transform="translate('+x+' '+y+')"><rect width="160" height="'+height+'" rx="13" fill="'+(relation?'#e7dcff':'#faf9ff')+'" stroke="#8877b9"/>'+label(n.name,24)+detail.map((v,i)=>label(v,46+i*21)).join('')+'</g>')
  }
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+(right-left)+'" height="'+(bottom-top)+'" viewBox="'+[left,top,right-left,bottom-top].join(' ')+'" font-family="sans-serif">'+lines.join('')+nodes.join('')+'</svg>'
  if(!interactive)return svg
  return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>NKDB · ER</title>'+
    '<style>body{margin:0;font:15px system-ui;background:#f4f3fa}header{position:sticky;top:0;left:0;padding:12px;background:white}button,input{padding:10px;border:1px solid #8877b9;border-radius:12px}svg{display:block}g{cursor:pointer}g:hover rect,g:focus rect{stroke-width:3}output{display:block;max-height:24vh;overflow:auto;overflow-wrap:anywhere}#pages{display:none}@page{size:A4 portrait;margin:10mm}@media print{body{background:white}header,body>svg{display:none}#pages{display:block}section{break-after:page}section:last-child{break-after:auto}section svg{width:187mm;height:260mm}section text{fill:black}section line{stroke:#444}}</style>'+
    '<header><input type="search" aria-label="'+esc(t('Search','Cerca','搜索'))+'" placeholder="'+esc(t('Search','Cerca','搜索'))+'"> <button>−</button> <button>＋</button> <button id="print">'+esc(t('Print tiles','Stampa su più pagine','分页打印'))+'</button><output></output></header>'+svg+'<main id="pages"></main>'+
    `<script>
    const svg=document.querySelector('svg'),nodes=svg.querySelectorAll('g'),out=document.querySelector('output')
    let scale=1
    document.querySelectorAll('button:not(#print)').forEach((b,i)=>b.onclick=()=>{
      scale=Math.min(4,Math.max(.1,scale*(i?1.2:1/1.2)))
      svg.style.width=svg.viewBox.baseVal.width*scale+'px'
      svg.style.height=svg.viewBox.baseVal.height*scale+'px'
    })
    for(const n of nodes){
      n.setAttribute('tabindex','0')
      n.onclick=n.onfocus=()=>out.textContent=Array.from(n.querySelectorAll('title'),e=>e.textContent).join(' · ')
    }
    document.querySelector('input').oninput=e=>{
      let first
      for(const n of nodes){
        const hit=n.textContent.toLowerCase().includes(e.target.value.toLowerCase())
        n.style.opacity=hit?1:.18
        if(hit&&!first)first=n
      }
      out.textContent=''
      if(first&&e.target.value){first.onclick();first.scrollIntoView({block:'center',inline:'center'})}
    }
    const pages=document.querySelector('#pages')
    document.querySelector('#print').onclick=()=>window.print()
    window.addEventListener('beforeprint',()=>{
      pages.replaceChildren()
      const v=svg.viewBox.baseVal
      let w=700/scale,h=970/scale
      while(Math.ceil(v.width/w)*Math.ceil(v.height/h)>128){w*=1.25;h*=1.25}
      const cols=Math.ceil(v.width/w),rows=Math.ceil(v.height/h)
      const edges=Array.from(svg.querySelectorAll('line'))
      for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
        const left=v.x+i*w,top=v.y+j*h
        const section=document.createElement('section')
        const view=svg.cloneNode(false)
        view.setAttribute('viewBox',[left,top,w,h].join(' '))
        const page=(i,j)=>j*cols+i+1
        section.textContent='NKDB · '+page(i,j)+' / '+(cols*rows)
        for(const [k,line] of edges.entries()){
          const x=line.x1.baseVal.value,y=line.y1.baseVal.value
          const dx=line.x2.baseVal.value-x,dy=line.y2.baseVal.value-y
          if(Math.max(x,x+dx)<left||Math.min(x,x+dx)>left+w||Math.max(y,y+dy)<top||Math.min(y,y+dy)>top+h)continue
          view.append(line.cloneNode(true))
          function crossing(t,a,b){
            if(!(t>0&&t<1)||a<0||a>=cols||b<0||b>=rows)return
            const px=x+t*dx-left,py=y+t*dy-top
            if(px<-.001||px>w+.001||py<-.001||py>h+.001)return
            const tag=document.createElementNS(svg.namespaceURI,'text')
            tag.setAttribute('x',left+Math.max(w*.015,Math.min(w*.85,px)))
            tag.setAttribute('y',top+Math.max(h*.02,Math.min(h*.985,py)))
            tag.setAttribute('font-size',w*.016)
            tag.textContent='L'+(k+1)+' ↔ '+page(a,b)
            view.append(tag)
          }
          if(dx){crossing((left-x)/dx,i-1,j);crossing((left+w-x)/dx,i+1,j)}
          if(dy){crossing((top-y)/dy,i,j-1);crossing((top+h-y)/dy,i,j+1)}
        }
        for(const n of nodes){
          const m=n.transform.baseVal.getItem(0).matrix
          if(m.e<=left+w&&m.e+160>=left&&m.f<=top+h&&m.f+n.firstElementChild.height.baseVal.value>=top){
            const copy=n.cloneNode(true);copy.style.opacity=1;view.append(copy)
          }
        }
        section.append(view);pages.append(section)
      }
    })
    window.addEventListener('afterprint',()=>pages.replaceChildren())
    </script>`
}
