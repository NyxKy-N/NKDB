import {inferSchema,type Expression} from './algebra-engine'
import type {Table,Field as TableField} from './tables'
import {targetOf,resolveTableFk} from './reference-model'
import type {Entity,Field,Isa,Relation} from './er-types'

declare const __EXAM__:boolean

export type ErNotation='crowsfoot'|'chen'|'uml'

// Reports can read a saved diagram before the editor adds its runtime fields.
type ErField=Pick<Field,'name'|'type'|'key'|'min'|'max'> & {
  id?:string,multi?:boolean,derived?:unknown,children?:ErField[]
}
type ErNode=Pick<Entity,'id'|'name'|'x'|'y'> & {attributes:ErField[]}
type ErModel={
  entities:(ErNode & Partial<Pick<Entity,'weak'|'candidateKeys'>>)[]
  relationships:(ErNode & {
    identifying?:boolean,participants?:Pick<Relation['participants'][number],'entityId'|'min'|'max'|'role'>[]
  })[]
  isas?:(Pick<Isa,'parentId'|'childIds'> & Partial<Pick<Isa,'totality'|'exclusivity'>>)[]
}

function escXml(s:string):string{
  return String(s??'')
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;')
}

function approxTextWidth(s:string,charPx:number):number{
  let w=0
  for(let i=0;i<s.length;i++){
    w+=s.charCodeAt(i)>0x2e7f?charPx*1.75:charPx
  }
  return w
}

function clipText(s:string,maxChars:number):string{
  if(s.length<=maxChars)return s
  // Keep encoded SVG data URLs valid when the cut falls inside a surrogate pair.
  const end=Math.max(1,maxChars-1)
  return s.slice(0,/[\uD800-\uDBFF]/.test(s[end-1])?end-1:end)+'…'
}

/* ============================================================================
 * 1. designQT Relational Algebra Query Tree SVG Exporter
 * ========================================================================== */

const RA_OP_META:Record<string,{sym:string,label:string,tone:'rel'|'unary'|'binary'|'slot'}>={
  relation:{sym:'▤',label:'Relation',tone:'rel'},
  unit:{sym:'ι',label:'Unit',tone:'rel'},
  select:{sym:'σ',label:'Select',tone:'unary'},
  project:{sym:'π',label:'Project',tone:'unary'},
  rename:{sym:'ρ',label:'Rename',tone:'unary'},
  group:{sym:'γ',label:'Aggregate',tone:'unary'},
  sort:{sym:'τ',label:'Sort',tone:'unary'},
  distinct:{sym:'δ',label:'Distinct',tone:'unary'},
  fixpoint:{sym:'μ',label:'Fixpoint',tone:'unary'},
  join:{sym:'⋈',label:'Join',tone:'binary'},
  njoin:{sym:'⋈',label:'Natural Join',tone:'binary'},
  ljoin:{sym:'⟕',label:'Left Outer Join',tone:'binary'},
  rjoin:{sym:'⟖',label:'Right Outer Join',tone:'binary'},
  fjoin:{sym:'⟗',label:'Full Outer Join',tone:'binary'},
  lsemi:{sym:'⋉',label:'Left Semi-Join',tone:'binary'},
  rsemi:{sym:'⋊',label:'Right Semi-Join',tone:'binary'},
  anti:{sym:'▷',label:'Anti-Join',tone:'binary'},
  product:{sym:'×',label:'Product',tone:'binary'},
  union:{sym:'∪',label:'Union',tone:'binary'},
  intersect:{sym:'∩',label:'Intersect',tone:'binary'},
  diff:{sym:'−',label:'Difference',tone:'binary'},
  division:{sym:'÷',label:'Division',tone:'binary'},
  slot:{sym:'＋',label:'Slot',tone:'slot'}
}

function raParamText(n:Expression):string{
  if(n.kind==='relation')return n.cols||''
  if(n.kind==='select')return n.pred||''
  if(n.kind==='project'||n.kind==='sort')return n.cols||''
  if(n.kind==='rename'||n.kind==='fixpoint')return n.map||''
  if(n.kind==='join'||n.kind==='ljoin'||n.kind==='rjoin'||n.kind==='fjoin'||n.kind==='lsemi'||n.kind==='rsemi'||n.kind==='anti')return n.cond||''
  if(n.kind==='group')return [n.groupBy,n.aggs].filter(Boolean).join(' ; ')
  return ''
}

type RaBox={
  node:Expression
  w:number
  h:number
  x:number
  y:number
  subW:number
  title:string
  sym:string
  tone:'rel'|'unary'|'binary'|'slot'
  param:string
  chips:string[]
  children:RaBox[]
}

import {runBuiltin,type Capability} from '../packages/plugin-sdk'
export function exportRaSvg(root:Expression|null|undefined,modelName?:string,options?:{includeSchema?:boolean}):string{
  const exam=typeof __EXAM__!=='undefined'&&__EXAM__
  const allowed=new Set<Capability>(['query.svg'])
  if(!exam)allowed.add('schema.read')
  const schema=!exam&&options?.includeSchema!==false
  return runBuiltin<{root:typeof root},string>({
    version:1,id:'designQT.svg',requires:schema?['query.svg','schema.read']:['query.svg'],
    execute:snapshot=>renderRaSvg(snapshot.root as typeof root,modelName,{includeSchema:schema})
  },{root},allowed)
}
function renderRaSvg(root:Expression|null|undefined,modelName?:string,options?:{includeSchema?:boolean}):string{
  const isExam=typeof __EXAM__!=='undefined'&&__EXAM__
  const includeSchema=!isExam&&options?.includeSchema!==false
  if(!root||root.kind==='slot'){
    return [
      '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180">',
      '  <rect x="0" y="0" width="480" height="180" fill="#fafafc"/>',
      '  <text x="240" y="94" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="14" fill="#64748b">Empty query tree</text>',
      '</svg>'
    ].join('\n')
  }

  const GAP_X=34
  const GAP_Y=56

  const measure=(n:Expression,depth=0):RaBox=>{
    const meta=RA_OP_META[n.kind]||{sym:'?',label:n.kind,tone:'unary' as const}
    const title=n.kind==='relation'?(n.name||'Relation'):meta.label
    const param=clipText(raParamText(n),42)
    let chips:string[]=[]
    if(includeSchema){
      try{
        const cols=inferSchema(n)
        if(cols?.length){
          const counts=new Map<string,number>()
          for(const c of cols)counts.set(c.name,(counts.get(c.name)||0)+1)
          const names=cols.map(c=>c.src&&(counts.get(c.name)||0)>1?`${c.src}.${c.name}`:c.name)
          chips=names.length>5?[...names.slice(0,5),`+${names.length-5}`]:names
        }
      }catch{/* ignore schema inference errors on partial trees */}
    }

    const headerW=46+approxTextWidth(clipText(title,28),7.8)+16
    const paramW=param?approxTextWidth(param,6.8)+28:0
    const chipW=chips.length?chips.reduce((s,c)=>s+approxTextWidth(clipText(c,16),6.2)+16,18):0
    const w=Math.max(156,Math.min(340,Math.round(Math.max(headerW,paramW,chipW))))
    const h=34+(param?22:0)+(chips.length?26:0)+10
    const kids=depth<32?(n.children||[]).map(c=>measure(c,depth+1)):[]
    const kidsW=kids.length?kids.reduce((s,k)=>s+k.subW,0)+GAP_X*(kids.length-1):0
    return {node:n,w,h,x:0,y:0,subW:Math.max(w,kidsW),title,sym:meta.sym,tone:meta.tone,param,chips,children:kids}
  }

  const tree=measure(root)
  const titleOffset=modelName?.trim()?40:0

  const place=(b:RaBox,left:number,top:number)=>{
    b.x=Math.round(left+(b.subW-b.w)/2)
    b.y=Math.round(top)
    if(!b.children.length)return
    const kidsTotal=b.children.reduce((s,k)=>s+k.subW,0)+GAP_X*(b.children.length-1)
    let cur=left+(b.subW-kidsTotal)/2
    for(const k of b.children){
      place(k,cur,top+b.h+GAP_Y)
      cur+=k.subW+GAP_X
    }
  }
  place(tree,48,48+titleOffset)

  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  const edges:string[]=[]
  const cards:string[]=[]

  const walk=(b:RaBox)=>{
    minX=Math.min(minX,b.x)
    minY=Math.min(minY,b.y)
    maxX=Math.max(maxX,b.x+b.w)
    maxY=Math.max(maxY,b.y+b.h)

    for(const k of b.children){
      const x1=b.x+b.w/2,y1=b.y+b.h
      const x2=k.x+k.w/2,y2=k.y
      const my=(y1+y2)/2
      edges.push(`    <path class="ra-edge" d="M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${my.toFixed(1)}, ${x2.toFixed(1)} ${my.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}"/>`)
      walk(k)
    }

    const headCls=b.tone==='rel'?'head-rel':b.tone==='binary'?'head-bin':b.tone==='slot'?'head-slot':'head-un'
    const parts:string[]=[
      '    <g class="ra-card">',
      `      <rect class="card-bg${b.tone==='slot'?' slot':''}" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="10" ry="10"/>`,
      `      <rect class="op-badge ${headCls}" x="${b.x+10}" y="${b.y+8}" width="24" height="20" rx="6"/>`,
      `      <text class="op-sym ${headCls}-t" x="${b.x+22}" y="${b.y+22}" text-anchor="middle">${escXml(b.sym)}</text>`,
      `      <text class="op-title" x="${b.x+42}" y="${b.y+22.5}">${escXml(clipText(b.title,28))}</text>`
    ]
    let curY=b.y+36
    if(b.param){
      parts.push(`      <text class="op-param" x="${b.x+12}" y="${curY+12}">${escXml(b.param)}</text>`)
      curY+=22
    }
    if(b.chips.length){
      let cx=b.x+10
      const maxRight=b.x+b.w-10
      for(const ch of b.chips){
        const lbl=clipText(ch,14)
        const cw=Math.max(26,Math.round(approxTextWidth(lbl,6)+10))
        if(cx+cw>maxRight)break
        parts.push(`      <rect class="chip-bg" x="${cx}" y="${curY+2}" width="${cw}" height="17" rx="4"/>`)
        parts.push(`      <text class="chip-t" x="${cx+cw/2}" y="${curY+13.5}" text-anchor="middle">${escXml(lbl)}</text>`)
        cx+=cw+4
      }
    }
    parts.push('    </g>')
    cards.push(parts.join('\n'))
  }
  walk(tree)

  const PAD=44
  const vx=Math.round(minX-PAD)
  const vy=Math.round(minY-PAD-titleOffset)
  const vw=Math.max(360,Math.round(maxX-minX+PAD*2))
  const vh=Math.max(200,Math.round(maxY-minY+PAD*2+titleOffset))

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}">`,
    '  <defs>',
    '    <filter id="ra-shadow" x="-8%" y="-8%" width="116%" height="120%">',
    '      <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#0f172a" flood-opacity="0.08"/>',
    '    </filter>',
    '  </defs>',
    '  <style>',
    '    text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;}',
    '    .doc-title{font-size:14px;font-weight:700;fill:#0f172a;}',
    '    .card-bg{fill:#ffffff;stroke:#cbd5e1;stroke-width:1.4;filter:url(#ra-shadow);}',
    '    .card-bg.slot{stroke-dasharray:5 4;fill:#f8fafc;}',
    '    .head-rel{fill:#dcfce7;}.head-rel-t{fill:#15803d;}',
    '    .head-un{fill:#eef2ff;}.head-un-t{fill:#4338ca;}',
    '    .head-bin{fill:#fef3c7;}.head-bin-t{fill:#b45309;}',
    '    .head-slot{fill:#f1f5f9;}.head-slot-t{fill:#64748b;}',
    '    .op-sym{font-size:13px;font-weight:700;}',
    '    .op-title{font-size:12.5px;font-weight:700;fill:#0f172a;}',
    '    .op-param{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;fill:#334155;}',
    '    .chip-bg{fill:#f1f5f9;stroke:#e2e8f0;stroke-width:0.8;}',
    '    .chip-t{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:9.5px;fill:#475569;}',
    '    .ra-edge{fill:none;stroke:#6366f1;stroke-width:1.8;stroke-linecap:round;}',
    '  </style>',
    `  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#fafafc"/>`,
    ...(modelName?.trim()?[`  <text class="doc-title" x="${vx+24}" y="${vy+28}">${escXml(clipText(modelName.trim(),64))}</text>`]:[]),
    '  <g id="edges">',
    ...edges,
    '  </g>',
    '  <g id="nodes">',
    ...cards,
    '  </g>',
    '</svg>'
  ].join('\n')
}

/* ============================================================================
 * 2. translatER Relational Tables SVG Exporter
 * ========================================================================== */

type TrBox={
  table:Table
  x:number
  y:number
  w:number
  h:number
  rowY:Map<string,number>
  footer:string
}

export function exportTranslaterSvg(tables:Table[],modelName?:string):string{
  const valid=(tables||[]).filter(t=>t.name||t.attrs?.length)
  if(!valid.length){
    return [
      '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180">',
      '  <rect x="0" y="0" width="480" height="180" fill="#fafafc"/>',
      '  <text x="240" y="94" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="14" fill="#64748b">No relational tables</text>',
      '</svg>'
    ].join('\n')
  }

  const HEAD_H=34
  const ROW_H=24
  const PAD_Y=6
  const FOOT_H=20
  const GAP_X=96
  const GAP_Y=64
  const colsPerRow=Math.max(1,Math.min(3,Math.ceil(Math.sqrt(valid.length))))

  const sizes=valid.map(t=>{
    const footParts:string[]=[]
    if(t._indexes?.length)footParts.push(`IDX ${t._indexes.length}`)
    if(t._uniqueGroups?.length)footParts.push(`UQ ${t._uniqueGroups.length}`)
    if(t._checks?.length)footParts.push(`CHK ${t._checks.length}`)
    const footer=footParts.join(' · ')
    let w=Math.max(236,approxTextWidth(clipText(t.name||'Table',28),8)+84)
    for(const a of t.attrs||[]){
      const badges=(a.pk?24:0)+(a.fk?24:0)+(a._uniq?24:0)+(a._nn&&!a.pk?24:0)
      const nameW=approxTextWidth(clipText(a.name,26),7.2)
      const typeW=approxTextWidth(clipText(a._type||'',20),6.4)+18
      w=Math.max(w,26+badges+nameW+typeW+18)
    }
    w=Math.min(410,Math.round(w))
    const h=HEAD_H+PAD_Y*2+Math.max(1,t.attrs.length)*ROW_H+(footer?FOOT_H:0)
    return {t,w,h,footer}
  })

  const colWidths=new Array(colsPerRow).fill(0)
  const rowHeights:number[]=[]
  sizes.forEach((s,i)=>{
    const c=i%colsPerRow,r=Math.floor(i/colsPerRow)
    colWidths[c]=Math.max(colWidths[c],s.w)
    rowHeights[r]=Math.max(rowHeights[r]||0,s.h)
  })

  const titleOffset=modelName?.trim()?36:0
  const boxes=new Map<Table,TrBox>()
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  const expand=(x1:number,y1:number,x2:number,y2:number)=>{
    minX=Math.min(minX,x1);minY=Math.min(minY,y1)
    maxX=Math.max(maxX,x2);maxY=Math.max(maxY,y2)
  }

  sizes.forEach((s,i)=>{
    const c=i%colsPerRow,r=Math.floor(i/colsPerRow)
    let x=48
    for(let k=0;k<c;k++)x+=colWidths[k]+GAP_X
    let y=48+titleOffset
    for(let k=0;k<r;k++)y+=rowHeights[k]+GAP_Y
    const rowY=new Map<string,number>()
    s.t.attrs.forEach((a,idx)=>{
      rowY.set(a.id,y+HEAD_H+PAD_Y+idx*ROW_H+ROW_H/2)
    })
    boxes.set(s.t,{table:s.t,x,y,w:s.w,h:s.h,rowY,footer:s.footer})
    expand(x,y,x+s.w,y+s.h)
  })

  // Collect FK edges (both column-level and table-level)
  type TrEdge={src:TrBox,srcCol:TableField,dst:TrBox,dstCol:TableField,label:string}
  const fkEdges:TrEdge[]=[]
  const seenEdge=new Set<string>()
  for(const t of valid){
    const srcBox=boxes.get(t)!
    for(const a of t.attrs||[]){
      if(!a.fk||!a._fk)continue
      const {t:dest,a:col}=targetOf(valid,a._fk)
      const dstBox=dest?boxes.get(dest as Table):undefined
      if(!dstBox||!col)continue
      const key=`${t.id}:${a.id}->${dest!.id}:${col.id}`
      if(seenEdge.has(key))continue
      seenEdge.add(key)
      fkEdges.push({src:srcBox,srcCol:a,dst:dstBox,dstCol:col as TableField,label:a.name})
    }
    for(const fk of t.foreignKeys||[]){
      const r=resolveTableFk(valid,t,fk)
      const dstBox=r.target?boxes.get(r.target as Table):undefined
      if(!dstBox||!r.sourceCols[0]||!r.targetCols[0])continue
      const sCol=r.sourceCols[0] as TableField
      const dCol=r.targetCols[0] as TableField
      const key=`${t.id}:${sCol.id}->${r.target!.id}:${dCol.id}`
      if(seenEdge.has(key))continue
      seenEdge.add(key)
      fkEdges.push({src:srcBox,srcCol:sCol,dst:dstBox,dstCol:dCol,label:fk.columns.join(',')})
    }
  }

  const edgeSvg:string[]=[]
  fkEdges.forEach((e,idx)=>{
    const sy=e.src.rowY.get(e.srcCol.id)??(e.src.y+HEAD_H/2)
    const ty=e.dst.rowY.get(e.dstCol.id)??(e.dst.y+HEAD_H/2)
    if(e.src===e.dst){
      const sx=e.src.x+e.src.w
      const loop=56+(idx%4)*14
      const d=`M ${sx} ${sy} C ${sx+loop} ${sy-22}, ${sx+loop} ${ty+22}, ${sx} ${ty}`
      edgeSvg.push(`    <path class="fk-edge" d="${d}" marker-end="url(#tr-fk-arrow)"/>`)
      expand(sx,Math.min(sy,ty)-24,sx+loop+8,Math.max(sy,ty)+24)
      return
    }
    const scx=e.src.x+e.src.w/2,tcx=e.dst.x+e.dst.w/2
    const goRight=tcx>=scx
    const sx=goRight?e.src.x+e.src.w:e.src.x
    const tx=goRight?e.dst.x:e.dst.x+e.dst.w
    const offset=((idx%5)-2)*10
    const span=Math.max(42,Math.min(130,Math.abs(tx-sx)*0.44))
    const c1x=sx+(goRight?span:-span)
    const c2x=tx+(goRight?-span:span)
    const d=`M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${(sy+offset).toFixed(1)}, ${c2x.toFixed(1)} ${(ty+offset).toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`
    edgeSvg.push(`    <path class="fk-edge" d="${d}" marker-end="url(#tr-fk-arrow)"/>`)
    expand(Math.min(sx,tx,c1x,c2x),Math.min(sy,ty)+offset-8,Math.max(sx,tx,c1x,c2x),Math.max(sy,ty)+offset+8)
  })

  const cardsSvg:string[]=[]
  for(const b of boxes.values()){
    const {table:t,x,y,w,h,footer}=b
    const g:string[]=[
      '    <g class="tr-card">',
      `      <rect class="card-bg" x="${x}" y="${y}" width="${w}" height="${h}" rx="10" ry="10"/>`,
      `      <path class="card-head" d="M ${x+10} ${y} H ${x+w-10} Q ${x+w} ${y} ${x+w} ${y+10} V ${y+HEAD_H} H ${x} V ${y+10} Q ${x} ${y} ${x+10} ${y} Z"/>`,
      `      <line class="card-div" x1="${x}" y1="${y+HEAD_H}" x2="${x+w}" y2="${y+HEAD_H}"/>`,
      `      <text class="head-title" x="${x+12}" y="${y+22}">${escXml(clipText(t.name||'Table',28))}</text>`,
      `      <text class="head-cnt" x="${x+w-12}" y="${y+21}" text-anchor="end">${t.attrs.length} cols</text>`
    ]
    t.attrs.forEach((a,idx)=>{
      const ry=y+HEAD_H+PAD_Y+idx*ROW_H
      const cy=ry+ROW_H/2
      let cx=x+10
      const addBadge=(txt:string,cls:string,bw=20)=>{
        g.push(`      <rect class="bdg ${cls}" x="${cx}" y="${cy-7}" width="${bw}" height="14" rx="3.5"/>`)
        g.push(`      <text class="bdg-t ${cls}-t" x="${cx+bw/2}" y="${cy+3}" text-anchor="middle">${txt}</text>`)
        cx+=bw+4
      }
      if(a.pk)addBadge('PK','b-pk')
      if(a.fk)addBadge('FK','b-fk')
      if(a._uniq&&!a.pk)addBadge('UQ','b-uq')
      if(a._nn&&!a.pk)addBadge('NN','b-nn')

      const typeTxt=clipText(a._type||'',20)
      const typeW=typeTxt?Math.max(30,Math.round(approxTextWidth(typeTxt,6)+10)):0
      const maxChars=Math.max(8,Math.floor((x+w-10-typeW-cx-6)/7))
      g.push(`      <text class="col-name${a.pk?' pk':''}" x="${cx}" y="${cy+4}">${escXml(clipText(a.name,maxChars))}</text>`)
      if(typeTxt){
        g.push(`      <text class="col-type" x="${x+w-10}" y="${cy+3.5}" text-anchor="end">${escXml(typeTxt)}</text>`)
      }
    })
    if(footer){
      const fy=y+h-FOOT_H
      g.push(`      <line class="card-div" x1="${x}" y1="${fy}" x2="${x+w}" y2="${fy}"/>`)
      g.push(`      <text class="meta-txt" x="${x+12}" y="${fy+13.5}">${escXml(footer)}</text>`)
    }
    g.push('    </g>')
    cardsSvg.push(g.join('\n'))
  }

  const PAD=44
  const vx=Math.round(minX-PAD)
  const vy=Math.round(minY-PAD-titleOffset)
  const vw=Math.max(360,Math.round(maxX-minX+PAD*2))
  const vh=Math.max(200,Math.round(maxY-minY+PAD*2+titleOffset))

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}">`,
    '  <defs>',
    '    <marker id="tr-fk-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '      <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#4f46e5"/>',
    '    </marker>',
    '    <filter id="tr-shadow" x="-8%" y="-8%" width="116%" height="120%">',
    '      <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#0f172a" flood-opacity="0.08"/>',
    '    </filter>',
    '  </defs>',
    '  <style>',
    '    text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;}',
    '    .doc-title{font-size:14px;font-weight:700;fill:#0f172a;}',
    '    .card-bg{fill:#ffffff;stroke:#cbd5e1;stroke-width:1.4;filter:url(#tr-shadow);}',
    '    .card-head{fill:#eef2ff;}',
    '    .card-div{stroke:#e2e8f0;stroke-width:1;}',
    '    .head-title{font-size:13px;font-weight:700;fill:#0f172a;}',
    '    .head-cnt{font-size:9.5px;font-weight:600;fill:#4f46e5;text-transform:uppercase;}',
    '    .col-name{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;fill:#1e293b;}',
    '    .col-name.pk{font-weight:700;fill:#0f172a;}',
    '    .col-type{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10px;fill:#64748b;}',
    '    .bdg-t{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:8px;font-weight:700;}',
    '    .b-pk{fill:#1e293b;}.b-pk-t{fill:#ffffff;}',
    '    .b-fk{fill:#e0e7ff;}.b-fk-t{fill:#3730a3;}',
    '    .b-uq{fill:#dcfce7;}.b-uq-t{fill:#166534;}',
    '    .b-nn{fill:#fef3c7;}.b-nn-t{fill:#92400e;}',
    '    .meta-txt{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:9.5px;fill:#475569;}',
    '    .fk-edge{fill:none;stroke:#4f46e5;stroke-width:1.65;stroke-linecap:round;}',
    '  </style>',
    `  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#fafafc"/>`,
    ...(modelName?.trim()?[`  <text class="doc-title" x="${vx+24}" y="${vy+28}">${escXml(clipText(modelName.trim(),64))}</text>`]:[]),
    '  <g id="edges">',
    ...edgeSvg,
    '  </g>',
    '  <g id="tables">',
    ...cardsSvg,
    '  </g>',
    '</svg>'
  ].join('\n')
}

/* ============================================================================
 * 3. Multi-Notation Conceptual ER Exporter (Crow's Foot / Chen / UML)
 * ========================================================================== */

type BoxRect={x:number,y:number,w:number,h:number}

function rectBorderPoint(box:BoxRect,tx:number,ty:number){
  const cx=box.x+box.w/2,cy=box.y+box.h/2
  const dx=tx-cx,dy=ty-cy
  const hw=box.w/2,hh=box.h/2
  let t=Infinity
  if(dx)t=Math.min(t,Math.abs(hw/dx))
  if(dy)t=Math.min(t,Math.abs(hh/dy))
  if(!Number.isFinite(t))t=0
  return {x:cx+dx*t,y:cy+dy*t}
}

function diamondBorderPoint(box:BoxRect,tx:number,ty:number){
  const cx=box.x+box.w/2,cy=box.y+box.h/2
  const dx=tx-cx,dy=ty-cy
  const hw=box.w/2,hh=box.h/2
  const denom=Math.abs(dx)/hw+Math.abs(dy)/hh
  const t=denom>0?1/denom:0
  return {x:cx+dx*t,y:cy+dy*t}
}

function flattenErAttrs(attrs:ErField[],prefix=''):{field:ErField,label:string}[]{
  const out:{field:ErField,label:string}[]=[]
  for(const a of attrs||[]){
    const lbl=prefix?`${prefix}.${a.name}`:a.name
    out.push({field:a,label:lbl})
    if(a.children?.length)out.push(...flattenErAttrs(a.children,lbl))
  }
  return out
}

function drawCrowsFootEnd(px:number,py:number,ux:number,uy:number,min:number,max:string):string{
  // (ux, uy) points FROM the entity border TOWARD the relationship line
  const nx=-uy,ny=ux
  const parts:string[]=[]
  const isMany=max==='N'||max==='*'||Number(max)>1
  // Outer symbol (closer to entity border): crow's foot or bar
  if(isMany){
    const baseX=px+ux*13,baseY=py+uy*13
    parts.push(`<line class="cf-mark" x1="${baseX.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${(px+nx*8).toFixed(1)}" y2="${(py+ny*8).toFixed(1)}"/>`)
    parts.push(`<line class="cf-mark" x1="${baseX.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${(px-nx*8).toFixed(1)}" y2="${(py-ny*8).toFixed(1)}"/>`)
    parts.push(`<line class="cf-mark" x1="${baseX.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}"/>`)
  }else{
    const bx=px+ux*9,by=py+uy*9
    parts.push(`<line class="cf-mark" x1="${(bx+nx*7).toFixed(1)}" y1="${(by+ny*7).toFixed(1)}" x2="${(bx-nx*7).toFixed(1)}" y2="${(by-ny*7).toFixed(1)}"/>`)
  }
  // Inner symbol (minimum participation): circle for 0, bar for >=1
  if(min===0){
    const cx=px+ux*20,cy=py+uy*20
    parts.push(`<circle class="cf-zero" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5"/>`)
  }else{
    const bx=px+ux*17,by=py+uy*17
    parts.push(`<line class="cf-mark" x1="${(bx+nx*7).toFixed(1)}" y1="${(by+ny*7).toFixed(1)}" x2="${(bx-nx*7).toFixed(1)}" y2="${(by-ny*7).toFixed(1)}"/>`)
  }
  return parts.join('')
}

function exportCrowsFootSvg(model:ErModel):string{
  const entities=model.entities||[]
  const rels=model.relationships||[]
  const isas=model.isas||[]
  if(!entities.length&&!rels.length){
    return '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180"><rect width="480" height="180" fill="#fafafc"/><text x="240" y="94" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#64748b">Empty ER model</text></svg>'
  }

  const boxes=new Map<string,BoxRect>()
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  const expand=(x1:number,y1:number,x2:number,y2:number)=>{
    minX=Math.min(minX,x1);minY=Math.min(minY,y1)
    maxX=Math.max(maxX,x2);maxY=Math.max(maxY,y2)
  }

  const entSvg:string[]=[]
  const HEAD_H=32,ROW_H=21
  for(const e of entities){
    const flat=flattenErAttrs(e.attributes||[])
    const akIds=new Set((e.candidateKeys||[]).flatMap(ck=>ck.members||[]))
    let w=Math.max(180,approxTextWidth(clipText(e.name,26),8)+36)
    for(const item of flat){
      const tStr=item.field.type||''
      w=Math.max(w,48+approxTextWidth(clipText(item.label,22),6.8)+approxTextWidth(clipText(tStr,14),6)+24)
    }
    w=Math.min(320,Math.round(w))
    const h=HEAD_H+Math.max(1,flat.length)*ROW_H+10
    const x=Math.round(Number(e.x)||0),y=Math.round(Number(e.y)||0)
    boxes.set(e.id,{x,y,w,h})
    expand(x,y,x+w,y+h)

    const g:string[]=[
      '    <g class="cf-entity">',
      `      <rect class="ent-bg" x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/>`,
      ...(e.weak?[`      <rect class="ent-weak" x="${x+3}" y="${y+3}" width="${w-6}" height="${h-6}" rx="4"/>`]:[]),
      `      <rect class="ent-head" x="${x}" y="${y}" width="${w}" height="${HEAD_H}" rx="6"/>`,
      `      <line class="ent-div" x1="${x}" y1="${y+HEAD_H}" x2="${x+w}" y2="${y+HEAD_H}"/>`,
      `      <text class="ent-title" x="${x+w/2}" y="${y+21}" text-anchor="middle">${escXml(clipText(e.name,26))}</text>`
    ]
    flat.forEach(({field:a,label},idx)=>{
      const ry=y+HEAD_H+6+idx*ROW_H+13
      const badge=a.key?(e.weak?'PPK':'PK'):a.id&&akIds.has(a.id)?'AK':a.derived?'ƒ':''
      if(badge){
        g.push(`      <text class="attr-tag" x="${x+10}" y="${ry}">${badge}</text>`)
      }
      g.push(`      <text class="attr-name${a.key?' pk':''}" x="${x+36}" y="${ry}">${escXml(clipText(label,22))}</text>`)
      if(a.type){
        g.push(`      <text class="attr-type" x="${x+w-10}" y="${ry}" text-anchor="end">${escXml(clipText(a.type,14))}</text>`)
      }
    })
    g.push('    </g>')
    entSvg.push(g.join('\n'))
  }

  const edgeSvg:string[]=[]
  for(const r of rels){
    const parts=r.participants||[]
    const hasAttrs=!!(r.attributes&&r.attributes.length)
    if(parts.length===2&&!hasAttrs){
      const b1=boxes.get(parts[0].entityId),b2=boxes.get(parts[1].entityId)
      if(!b1||!b2)continue
      if(b1===b2){
        // Self-relationship loop
        const x1=b1.x+b1.w,y1=b1.y+b1.h*0.35,y2=b1.y+b1.h*0.72
        const lx=x1+76
        edgeSvg.push(`    <path class="rel-line" d="M ${x1} ${y1} C ${lx} ${y1-16}, ${lx} ${y2+16}, ${x1} ${y2}"/>`)
        edgeSvg.push('    '+drawCrowsFootEnd(x1,y1,1,0,parts[0].min,parts[0].max))
        edgeSvg.push('    '+drawCrowsFootEnd(x1,y2,1,0,parts[1].min,parts[1].max))
        edgeSvg.push(`    <text class="rel-lbl" x="${lx+6}" y="${(y1+y2)/2+4}">${escXml(r.name)}</text>`)
        expand(x1,y1-24,lx+approxTextWidth(r.name,7)+16,y2+24)
        continue
      }
      const c1x=b1.x+b1.w/2,c1y=b1.y+b1.h/2
      const c2x=b2.x+b2.w/2,c2y=b2.y+b2.h/2
      const p1=rectBorderPoint(b1,c2x,c2y)
      const p2=rectBorderPoint(b2,c1x,c1y)
      const dx=p2.x-p1.x,dy=p2.y-p1.y
      const dist=Math.hypot(dx,dy)||1
      const ux=dx/dist,uy=dy/dist
      edgeSvg.push(`    <line class="rel-line" x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}"/>`)
      // designER stores look-here participation bounds: parts[0] describes how many times entity 0 participates
      // (i.e. how many entity 1s relate to one entity 0), so in look-across IE Crow's Foot notation parts[0]
      // belongs on entity 1's end (p2) and parts[1] belongs on entity 0's end (p1).
      edgeSvg.push('    '+drawCrowsFootEnd(p1.x,p1.y,ux,uy,parts[1].min,parts[1].max))
      edgeSvg.push('    '+drawCrowsFootEnd(p2.x,p2.y,-ux,-uy,parts[0].min,parts[0].max))
      const mx=(p1.x+p2.x)/2,my=(p1.y+p2.y)/2
      const lw=Math.max(44,Math.round(approxTextWidth(r.name,6.8)+14))
      edgeSvg.push(`    <rect class="rel-pill" x="${(mx-lw/2).toFixed(1)}" y="${(my-10).toFixed(1)}" width="${lw}" height="20" rx="10"/>`)
      edgeSvg.push(`    <text class="rel-lbl" x="${mx.toFixed(1)}" y="${(my+3.5).toFixed(1)}" text-anchor="middle">${escXml(r.name)}</text>`)
      expand(mx-lw/2,my-12,mx+lw/2,my+12)
    }else if(parts.length){
      // Associative entity box for N-ary or attributed relationships
      const flat=flattenErAttrs(r.attributes||[])
      const w=Math.max(150,Math.round(approxTextWidth(r.name,7.5)+32))
      const h=28+flat.length*19+8
      const x=Math.round(Number(r.x)||0),y=Math.round(Number(r.y)||0)
      const rBox:BoxRect={x,y,w,h}
      expand(x,y,x+w,y+h)
      const g:string[]=[
        '    <g class="cf-assoc">',
        `      <rect class="assoc-bg" x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/>`,
        `      <text class="ent-title" x="${x+w/2}" y="${y+19}" text-anchor="middle">${escXml(clipText(r.name,22))}</text>`
      ]
      if(flat.length){
        g.push(`      <line class="ent-div" x1="${x}" y1="${y+26}" x2="${x+w}" y2="${y+26}"/>`)
        flat.forEach(({label},idx)=>{
          g.push(`      <text class="attr-name" x="${x+10}" y="${y+42+idx*19}">${escXml(clipText(label,22))}</text>`)
        })
      }
      g.push('    </g>')
      entSvg.push(g.join('\n'))
      for(const p of parts){
        const eb=boxes.get(p.entityId)
        if(!eb)continue
        const p1=rectBorderPoint(eb,rBox.x+rBox.w/2,rBox.y+rBox.h/2)
        const p2=rectBorderPoint(rBox,eb.x+eb.w/2,eb.y+eb.h/2)
        const dx=p2.x-p1.x,dy=p2.y-p1.y
        const dist=Math.hypot(dx,dy)||1
        edgeSvg.push(`    <line class="rel-line" x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}"/>`)
        edgeSvg.push('    '+drawCrowsFootEnd(p1.x,p1.y,dx/dist,dy/dist,p.min,p.max))
      }
    }
  }

  // ISA hierarchies
  for(const isa of isas){
    const pb=isa.parentId?boxes.get(isa.parentId):undefined
    const kids=(isa.childIds||[]).map(id=>boxes.get(id)).filter((b):b is BoxRect=>!!b)
    if(!pb||!kids.length)continue
    const hx=Math.round(kids.reduce((s,b)=>s+b.x+b.w/2,0)/kids.length)
    const hy=Math.round((pb.y+pb.h+Math.min(...kids.map(k=>k.y)))/2)
    edgeSvg.push(`    <line class="isa-line" x1="${pb.x+pb.w/2}" y1="${pb.y+pb.h}" x2="${hx}" y2="${hy-12}"/>`)
    edgeSvg.push(`    <circle class="isa-node" cx="${hx}" cy="${hy}" r="12"/>`)
    edgeSvg.push(`    <text class="isa-txt" x="${hx}" y="${hy+3.5}" text-anchor="middle">${escXml(`${isa.totality||'t'},${isa.exclusivity||'e'}`)}</text>`)
    for(const kb of kids){
      edgeSvg.push(`    <line class="isa-line" x1="${hx}" y1="${hy+12}" x2="${kb.x+kb.w/2}" y2="${kb.y}"/>`)
    }
    expand(hx-18,hy-18,hx+18,hy+18)
  }

  if(!Number.isFinite(minX)||!Number.isFinite(minY)||!Number.isFinite(maxX)||!Number.isFinite(maxY)){
    return '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180"><rect width="480" height="180" fill="#fafafc"/><text x="240" y="94" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#64748b">Empty ER model</text></svg>'
  }
  const PAD=48
  const vx=Math.round(minX-PAD),vy=Math.round(minY-PAD)
  const vw=Math.max(360,Math.round(maxX-minX+PAD*2)),vh=Math.max(220,Math.round(maxY-minY+PAD*2))

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}">`,
    '  <style>',
    '    text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;}',
    '    .ent-bg{fill:#ffffff;stroke:#1e293b;stroke-width:1.8;}',
    '    .ent-weak{fill:none;stroke:#1e293b;stroke-width:1.2;}',
    '    .ent-head{fill:#eef2ff;stroke:#1e293b;stroke-width:1.8;}',
    '    .assoc-bg{fill:#fff7ed;stroke:#9a3412;stroke-width:1.6;}',
    '    .ent-div{stroke:#cbd5e1;stroke-width:1.2;}',
    '    .ent-title{font-size:13px;font-weight:700;fill:#0f172a;}',
    '    .attr-tag{font-family:ui-monospace,monospace;font-size:9.5px;font-weight:700;fill:#4338ca;}',
    '    .attr-name{font-family:ui-monospace,monospace;font-size:11px;fill:#1e293b;}',
    '    .attr-name.pk{font-weight:700;text-decoration:underline;}',
    '    .attr-type{font-family:ui-monospace,monospace;font-size:10px;fill:#64748b;}',
    '    .rel-line{stroke:#334155;stroke-width:1.6;fill:none;}',
    '    .cf-mark{stroke:#1e293b;stroke-width:1.6;stroke-linecap:round;}',
    '    .cf-zero{fill:#ffffff;stroke:#1e293b;stroke-width:1.6;}',
    '    .rel-pill{fill:#ffffff;stroke:#cbd5e1;stroke-width:1;}',
    '    .rel-lbl{font-size:11px;font-weight:600;fill:#1e293b;}',
    '    .isa-line{stroke:#1e293b;stroke-width:1.6;}',
    '    .isa-node{fill:#ffffff;stroke:#1e293b;stroke-width:1.6;}',
    '    .isa-txt{font-family:ui-monospace,monospace;font-size:9px;font-weight:700;fill:#1e293b;}',
    '  </style>',
    `  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#fafafc"/>`,
    '  <g id="edges">',
    ...edgeSvg,
    '  </g>',
    '  <g id="entities">',
    ...entSvg,
    '  </g>',
    '</svg>'
  ].join('\n')
}

function exportChenSvg(model:ErModel):string{
  const entities=model.entities||[]
  const rels=model.relationships||[]
  const isas=model.isas||[]
  if(!entities.length&&!rels.length){
    return '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180"><rect width="480" height="180" fill="#fafafc"/><text x="240" y="94" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#64748b">Empty ER model</text></svg>'
  }

  const boxes=new Map<string,BoxRect>()
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  const expand=(x1:number,y1:number,x2:number,y2:number)=>{
    minX=Math.min(minX,x1);minY=Math.min(minY,y1)
    maxX=Math.max(maxX,x2);maxY=Math.max(maxY,y2)
  }

  const lineSvg:string[]=[]
  const shapeSvg:string[]=[]
  const attrSvg:string[]=[]

  const drawAttrOvals=(ownerBox:BoxRect,attrs:ErField[],isWeak:boolean)=>{
    const count=attrs.length
    if(!count)return
    const cx=ownerBox.x+ownerBox.w/2,cy=ownerBox.y+ownerBox.h/2
    const rxBase=ownerBox.w/2+84,ryBase=ownerBox.h/2+58
    attrs.forEach((a,idx)=>{
      const angle=(-Math.PI/2)+(idx/count)*Math.PI*2
      const ax=cx+Math.cos(angle)*rxBase
      const ay=cy+Math.sin(angle)*ryBase
      const ow=Math.max(40,Math.round(approxTextWidth(clipText(a.name,18),6.5)/2+16))
      const oh=16
      const anchor=rectBorderPoint(ownerBox,ax,ay)
      lineSvg.push(`    <line class="chen-attr-line" x1="${anchor.x.toFixed(1)}" y1="${anchor.y.toFixed(1)}" x2="${ax.toFixed(1)}" y2="${ay.toFixed(1)}"/>`)
      const cls='chen-oval'+(a.derived?' derived':'')
      attrSvg.push(`    <ellipse class="${cls}" cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" rx="${ow}" ry="${oh}"/>`)
      if(a.multi){
        attrSvg.push(`    <ellipse class="chen-oval-inner" cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" rx="${ow-4}" ry="${oh-3.5}"/>`)
      }
      const txtCls='chen-attr-txt'+(a.key&&!isWeak?' pk':'')
      attrSvg.push(`    <text class="${txtCls}" x="${ax.toFixed(1)}" y="${(ay+3.8).toFixed(1)}" text-anchor="middle">${escXml(clipText(a.name,18))}</text>`)
      if(a.key&&isWeak){
        const uw=Math.max(18,approxTextWidth(clipText(a.name,18),6.2))
        attrSvg.push(`    <line class="chen-ppk" x1="${(ax-uw/2).toFixed(1)}" y1="${(ay+6).toFixed(1)}" x2="${(ax+uw/2).toFixed(1)}" y2="${(ay+6).toFixed(1)}"/>`)
      }
      expand(ax-ow-6,ay-oh-6,ax+ow+6,ay+oh+6)
      // Composite sub-attributes
      function drawChildren(children:ErField[],ax:number,ay:number,ow:number,oh:number,angle:number){
        children.forEach((ch,ci)=>{
          const subAngle=angle+((ci-(children.length-1)/2)*0.42)
          const sx=ax+Math.cos(subAngle)*(ow+52)
          const sy=ay+Math.sin(subAngle)*(oh+34)
          const sw=Math.max(32,Math.round(approxTextWidth(clipText(ch.name,14),6)/2+12))
          const sh=13
          lineSvg.push(`    <line class="chen-attr-line" x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${sx.toFixed(1)}" y2="${sy.toFixed(1)}"/>`)
          attrSvg.push(`    <ellipse class="chen-oval" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" rx="${sw}" ry="${sh}"/>`)
          attrSvg.push(`    <text class="chen-attr-txt" x="${sx.toFixed(1)}" y="${(sy+3.5).toFixed(1)}" text-anchor="middle">${escXml(clipText(ch.name,14))}</text>`)
          expand(sx-sw-4,sy-sh-4,sx+sw+4,sy+sh+4)
          if(ch.children?.length)drawChildren(ch.children,sx,sy,sw,sh,subAngle)
        })
      }
      if(a.children?.length)drawChildren(a.children,ax,ay,ow,oh,angle)
    })
  }

  for(const e of entities){
    const w=Math.max(128,Math.round(approxTextWidth(clipText(e.name,20),8)+32))
    const h=50
    const x=Math.round(Number(e.x)||0),y=Math.round(Number(e.y)||0)
    const box:BoxRect={x,y,w,h}
    boxes.set(e.id,box)
    expand(x,y,x+w,y+h)
    shapeSvg.push(`    <rect class="chen-ent" x="${x}" y="${y}" width="${w}" height="${h}"/>`)
    if(e.weak){
      shapeSvg.push(`    <rect class="chen-ent-weak" x="${x+4}" y="${y+4}" width="${w-8}" height="${h-8}"/>`)
    }
    shapeSvg.push(`    <text class="chen-title" x="${x+w/2}" y="${y+h/2+4.5}" text-anchor="middle">${escXml(clipText(e.name,20))}</text>`)
    drawAttrOvals(box,e.attributes||[],!!e.weak)
  }

  for(const r of rels){
    const w=Math.max(132,Math.round(approxTextWidth(clipText(r.name,18),7.6)+44))
    const h=66
    const x=Math.round(Number(r.x)||0),y=Math.round(Number(r.y)||0)
    const box:BoxRect={x,y,w,h}
    boxes.set(r.id,box)
    expand(x,y,x+w,y+h)
    const cx=x+w/2,cy=y+h/2
    const pts=`${cx},${y} ${x+w},${cy} ${cx},${y+h} ${x},${cy}`
    shapeSvg.push(`    <polygon class="chen-rel" points="${pts}"/>`)
    if(r.identifying){
      const inPts=`${cx},${y+5} ${x+w-8},${cy} ${cx},${y+h-5} ${x+8},${cy}`
      shapeSvg.push(`    <polygon class="chen-rel-inner" points="${inPts}"/>`)
    }
    shapeSvg.push(`    <text class="chen-rel-txt" x="${cx}" y="${cy+4}" text-anchor="middle">${escXml(clipText(r.name,18))}</text>`)
    drawAttrOvals(box,r.attributes||[],false)

    for(const p of r.participants||[]){
      const eb=boxes.get(p.entityId)
      if(!eb)continue
      const p1=diamondBorderPoint(box,eb.x+eb.w/2,eb.y+eb.h/2)
      const p2=rectBorderPoint(eb,cx,cy)
      if(p.min>=1){
        // Double line for total participation in Chen notation
        const dx=p2.x-p1.x,dy=p2.y-p1.y
        const dist=Math.hypot(dx,dy)||1
        const nx=(-dy/dist)*2.2,ny=(dx/dist)*2.2
        lineSvg.push(`    <line class="chen-edge" x1="${(p1.x+nx).toFixed(1)}" y1="${(p1.y+ny).toFixed(1)}" x2="${(p2.x+nx).toFixed(1)}" y2="${(p2.y+ny).toFixed(1)}"/>`)
        lineSvg.push(`    <line class="chen-edge" x1="${(p1.x-nx).toFixed(1)}" y1="${(p1.y-ny).toFixed(1)}" x2="${(p2.x-nx).toFixed(1)}" y2="${(p2.y-ny).toFixed(1)}"/>`)
      }else{
        lineSvg.push(`    <line class="chen-edge" x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}"/>`)
      }
      const mx=(p1.x+p2.x)/2,my=(p1.y+p2.y)/2
      const card=`(${p.min},${p.max})`
      shapeSvg.push(`    <rect class="chen-card-bg" x="${(mx-18).toFixed(1)}" y="${(my-9).toFixed(1)}" width="36" height="17" rx="4"/>`)
      shapeSvg.push(`    <text class="chen-card-txt" x="${mx.toFixed(1)}" y="${(my+3.2).toFixed(1)}" text-anchor="middle">${escXml(card)}</text>`)
    }
  }

  for(const isa of isas){
    const pb=isa.parentId?boxes.get(isa.parentId):undefined
    const kids=(isa.childIds||[]).map(id=>boxes.get(id)).filter((b):b is BoxRect=>!!b)
    if(!pb||!kids.length)continue
    const hx=Math.round(kids.reduce((s,b)=>s+b.x+b.w/2,0)/kids.length)
    const hy=Math.round((pb.y+pb.h+Math.min(...kids.map(k=>k.y)))/2)
    lineSvg.push(`    <line class="chen-edge" x1="${pb.x+pb.w/2}" y1="${pb.y+pb.h}" x2="${hx}" y2="${hy-16}"/>`)
    for(const kb of kids){
      lineSvg.push(`    <line class="chen-edge" x1="${hx}" y1="${hy+14}" x2="${kb.x+kb.w/2}" y2="${kb.y}"/>`)
    }
    shapeSvg.push(`    <polygon class="chen-isa" points="${hx},${hy-16} ${hx+22},${hy+14} ${hx-22},${hy+14}"/>`)
    shapeSvg.push(`    <text class="chen-isa-txt" x="${hx}" y="${hy+8}" text-anchor="middle">ISA</text>`)
    shapeSvg.push(`    <text class="chen-card-txt" x="${hx+30}" y="${hy+4}">(${escXml(isa.totality||'t')},${escXml(isa.exclusivity||'e')})</text>`)
    expand(hx-28,hy-20,hx+58,hy+20)
  }

  const PAD=48
  const vx=Math.round(minX-PAD),vy=Math.round(minY-PAD)
  const vw=Math.max(360,Math.round(maxX-minX+PAD*2)),vh=Math.max(220,Math.round(maxY-minY+PAD*2))

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}">`,
    '  <style>',
    '    text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;}',
    '    .chen-ent{fill:#e0e7ff;stroke:#1e293b;stroke-width:1.8;}',
    '    .chen-ent-weak{fill:none;stroke:#1e293b;stroke-width:1.3;}',
    '    .chen-rel{fill:#ffedd5;stroke:#9a3412;stroke-width:1.8;stroke-linejoin:round;}',
    '    .chen-rel-inner{fill:none;stroke:#9a3412;stroke-width:1.2;stroke-linejoin:round;}',
    '    .chen-title{font-size:13px;font-weight:700;fill:#0f172a;}',
    '    .chen-rel-txt{font-size:12px;font-weight:700;fill:#7c2d12;}',
    '    .chen-oval{fill:#ffffff;stroke:#334155;stroke-width:1.4;}',
    '    .chen-oval.derived{stroke-dasharray:5 3;}',
    '    .chen-oval-inner{fill:none;stroke:#334155;stroke-width:1.1;}',
    '    .chen-attr-line{stroke:#64748b;stroke-width:1.3;}',
    '    .chen-attr-txt{font-size:10.5px;fill:#1e293b;}',
    '    .chen-attr-txt.pk{font-weight:700;text-decoration:underline;}',
    '    .chen-ppk{stroke:#1e293b;stroke-width:1.1;stroke-dasharray:3 2;}',
    '    .chen-edge{stroke:#334155;stroke-width:1.6;}',
    '    .chen-card-bg{fill:#ffffff;stroke:#cbd5e1;stroke-width:0.9;}',
    '    .chen-card-txt{font-family:ui-monospace,monospace;font-size:10px;font-weight:600;fill:#334155;}',
    '    .chen-isa{fill:#ffffff;stroke:#1e293b;stroke-width:1.6;stroke-linejoin:round;}',
    '    .chen-isa-txt{font-size:10px;font-weight:700;fill:#0f172a;}',
    '  </style>',
    `  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#fafafc"/>`,
    '  <g id="lines">',
    ...lineSvg,
    '  </g>',
    '  <g id="attributes">',
    ...attrSvg,
    '  </g>',
    '  <g id="shapes">',
    ...shapeSvg,
    '  </g>',
    '</svg>'
  ].join('\n')
}

function umlMultiplicity(min:number,max:string):string{
  const m=max==='N'?'*':max
  if(String(min)===m)return m
  return `${min}..${m}`
}

function exportUmlSvg(model:ErModel):string{
  const entities=model.entities||[]
  const rels=model.relationships||[]
  const isas=model.isas||[]
  if(!entities.length&&!rels.length){
    return '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180"><rect width="480" height="180" fill="#fafafc"/><text x="240" y="94" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#64748b">Empty ER model</text></svg>'
  }

  const boxes=new Map<string,BoxRect>()
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  const expand=(x1:number,y1:number,x2:number,y2:number)=>{
    minX=Math.min(minX,x1);minY=Math.min(minY,y1)
    maxX=Math.max(maxX,x2);maxY=Math.max(maxY,y2)
  }

  const classSvg:string[]=[]
  const edgeSvg:string[]=[]
  const ROW_H=20

  for(const e of entities){
    const flat=flattenErAttrs(e.attributes||[])
    const attrLines=flat.map(({field:a,label})=>{
      const prefix=a.derived?'/':'+ '
      const mult=a.multi?` [${a.min??0}..${a.max==='N'||!a.max?'*':a.max}]`:''
      const tags=[a.key?'PK':'',a.derived?'derived':''].filter(Boolean)
      return `${prefix}${label}${a.type?': '+a.type:''}${mult}${tags.length?' {'+tags.join(', ')+'}':''}`
    })
    const opLines=(e.candidateKeys||[]).map(ck=>`«unique» ${ck.name||'AK'}`)
    const headH=e.weak?44:32
    const attrH=Math.max(24,attrLines.length*ROW_H+10)
    const opH=Math.max(22,opLines.length*ROW_H+10)
    let w=Math.max(190,approxTextWidth(clipText(e.name,26),8)+36)
    for(const l of [...attrLines,...opLines])w=Math.max(w,approxTextWidth(clipText(l,38),6.6)+24)
    w=Math.min(340,Math.round(w))
    const h=headH+attrH+opH
    const x=Math.round(Number(e.x)||0),y=Math.round(Number(e.y)||0)
    boxes.set(e.id,{x,y,w,h})
    expand(x,y,x+w,y+h)

    const g:string[]=[
      '    <g class="uml-class">',
      `      <rect class="uml-box" x="${x}" y="${y}" width="${w}" height="${h}"/>`,
      `      <rect class="uml-head" x="${x}" y="${y}" width="${w}" height="${headH}"/>`,
      ...(e.weak?[`      <text class="uml-stereo" x="${x+w/2}" y="${y+15}" text-anchor="middle">«weak entity»</text>`]:[]),
      `      <text class="uml-title" x="${x+w/2}" y="${y+(e.weak?33:21)}" text-anchor="middle">${escXml(clipText(e.name,26))}</text>`,
      `      <line class="uml-div" x1="${x}" y1="${y+headH}" x2="${x+w}" y2="${y+headH}"/>`,
      ...attrLines.map((l,idx)=>`      <text class="uml-member" x="${x+10}" y="${y+headH+16+idx*ROW_H}">${escXml(clipText(l,40))}</text>`),
      `      <line class="uml-div" x1="${x}" y1="${y+headH+attrH}" x2="${x+w}" y2="${y+headH+attrH}"/>`,
      ...opLines.map((l,idx)=>`      <text class="uml-op" x="${x+10}" y="${y+headH+attrH+16+idx*ROW_H}">${escXml(clipText(l,40))}</text>`),
      '    </g>'
    ]
    classSvg.push(g.join('\n'))
  }

  // Associations
  for(const r of rels){
    const parts=r.participants||[]
    const hasAttrs=!!(r.attributes&&r.attributes.length)
    if(parts.length===2){
      const b1=boxes.get(parts[0].entityId),b2=boxes.get(parts[1].entityId)
      if(!b1||!b2)continue
      if(b1===b2){
        const x1=b1.x+b1.w,y1=b1.y+b1.h*0.35,y2=b1.y+b1.h*0.72,lx=x1+72
        edgeSvg.push(`    <path class="uml-assoc" d="M ${x1} ${y1} C ${lx} ${y1-16}, ${lx} ${y2+16}, ${x1} ${y2}"/>`)
        const m1=umlMultiplicity(parts[1].min,parts[1].max)
        const m2=umlMultiplicity(parts[0].min,parts[0].max)
        edgeSvg.push(`    <text class="uml-mult" x="${(x1+18).toFixed(1)}" y="${(y1-6).toFixed(1)}" text-anchor="start">${escXml(m1)}</text>`)
        edgeSvg.push(`    <text class="uml-mult" x="${(x1+18).toFixed(1)}" y="${(y2+14).toFixed(1)}" text-anchor="start">${escXml(m2)}</text>`)
        edgeSvg.push(`    <text class="uml-assoc-lbl" x="${(lx+6).toFixed(1)}" y="${((y1+y2)/2+4).toFixed(1)}">${escXml(r.name)}</text>`)
        expand(x1,y1-24,lx+approxTextWidth(r.name,7)+16,y2+24)
        continue
      }
      const c1x=b1.x+b1.w/2,c1y=b1.y+b1.h/2
      const c2x=b2.x+b2.w/2,c2y=b2.y+b2.h/2
      const p1=rectBorderPoint(b1,c2x,c2y)
      const p2=rectBorderPoint(b2,c1x,c1y)
      edgeSvg.push(`    <line class="uml-assoc" x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}"/>`)
      const dx=p2.x-p1.x,dy=p2.y-p1.y,dist=Math.hypot(dx,dy)||1
      const ux=dx/dist,uy=dy/dist,nx=-uy,ny=ux
      // UML Class Diagrams are look-across: entity 0's participation bound appears at entity 1's end (p2).
      const m1=umlMultiplicity(parts[1].min,parts[1].max)
      const m2=umlMultiplicity(parts[0].min,parts[0].max)
      edgeSvg.push(`    <text class="uml-mult" x="${(p1.x+ux*20+nx*12).toFixed(1)}" y="${(p1.y+uy*20+ny*12).toFixed(1)}" text-anchor="middle">${escXml(m1)}</text>`)
      edgeSvg.push(`    <text class="uml-mult" x="${(p2.x-ux*20+nx*12).toFixed(1)}" y="${(p2.y-uy*20+ny*12).toFixed(1)}" text-anchor="middle">${escXml(m2)}</text>`)
      const mx=(p1.x+p2.x)/2,my=(p1.y+p2.y)/2
      edgeSvg.push(`    <text class="uml-assoc-lbl" x="${mx.toFixed(1)}" y="${(my-8).toFixed(1)}" text-anchor="middle">${escXml(r.name)}</text>`)

      if(hasAttrs){
        // UML Association Class attached by dashed line to midpoint
        const flat=flattenErAttrs(r.attributes||[])
        const aw=Math.max(140,Math.round(approxTextWidth(r.name,7.5)+28))
        const ah=28+flat.length*19+10
        const ax=Math.round(mx-aw/2),ay=Math.round(my+28)
        edgeSvg.push(`    <line class="uml-dash" x1="${mx.toFixed(1)}" y1="${my.toFixed(1)}" x2="${(ax+aw/2).toFixed(1)}" y2="${ay}"/>`)
        const ag:string[]=[
          '    <g class="uml-assoc-class">',
          `      <rect class="uml-box" x="${ax}" y="${ay}" width="${aw}" height="${ah}"/>`,
          `      <rect class="uml-head" x="${ax}" y="${ay}" width="${aw}" height="26"/>`,
          `      <text class="uml-title" x="${ax+aw/2}" y="${ay+18}" text-anchor="middle">${escXml(clipText(r.name,20))}</text>`,
          `      <line class="uml-div" x1="${ax}" y1="${ay+26}" x2="${ax+aw}" y2="${ay+26}"/>`,
          ...flat.map(({field:a,label},idx)=>`      <text class="uml-member" x="${ax+8}" y="${ay+42+idx*19}">+ ${escXml(clipText(label+(a.type?': '+a.type:''),24))}</text>`),
          '    </g>'
        ]
        classSvg.push(ag.join('\n'))
        expand(ax,ay,ax+aw,ay+ah)
      }
    }else if(parts.length){
      // N-ary UML diamond node
      const rx=Math.round(Number(r.x)||0),ry=Math.round(Number(r.y)||0)
      edgeSvg.push(`    <polygon class="uml-nary" points="${rx},${ry-18} ${rx+22},${ry} ${rx},${ry+18} ${rx-22},${ry}"/>`)
      edgeSvg.push(`    <text class="uml-assoc-lbl" x="${rx}" y="${ry-24}" text-anchor="middle">${escXml(r.name)}</text>`)
      expand(rx-30,ry-32,rx+30,ry+24)
      for(const p of parts){
        const eb=boxes.get(p.entityId)
        if(!eb)continue
        const p2=rectBorderPoint(eb,rx,ry)
        edgeSvg.push(`    <line class="uml-assoc" x1="${rx}" y1="${ry}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}"/>`)
        edgeSvg.push(`    <text class="uml-mult" x="${((rx+p2.x)/2).toFixed(1)}" y="${((ry+p2.y)/2-6).toFixed(1)}" text-anchor="middle">${escXml(umlMultiplicity(p.min,p.max))}</text>`)
      }
    }
  }

  // Generalization (ISA) arrows with hollow triangle pointing to superclass
  for(const isa of isas){
    const pb=isa.parentId?boxes.get(isa.parentId):undefined
    const kids=(isa.childIds||[]).map(id=>boxes.get(id)).filter((b):b is BoxRect=>!!b)
    if(!pb||!kids.length)continue
    const tipX=pb.x+pb.w/2,tipY=pb.y+pb.h
    const baseY=tipY+16
    const midY=Math.round((baseY+Math.min(...kids.map(k=>k.y)))/2)
    const minKx=Math.min(...kids.map(k=>k.x+k.w/2))
    const maxKx=Math.max(...kids.map(k=>k.x+k.w/2))
    edgeSvg.push(`    <line class="uml-gen-line" x1="${tipX}" y1="${baseY}" x2="${tipX}" y2="${midY}"/>`)
    edgeSvg.push(`    <line class="uml-gen-line" x1="${Math.min(minKx,tipX)}" y1="${midY}" x2="${Math.max(maxKx,tipX)}" y2="${midY}"/>`)
    for(const kb of kids){
      const kx=kb.x+kb.w/2
      edgeSvg.push(`    <line class="uml-gen-line" x1="${kx}" y1="${midY}" x2="${kx}" y2="${kb.y}"/>`)
    }
    // Hollow triangle arrowhead pointing to parent bottom center
    edgeSvg.push(`    <polygon class="uml-gen-tri" points="${tipX},${tipY} ${tipX-9},${baseY} ${tipX+9},${baseY}"/>`)
    const constraint=`{${isa.totality==='p'?'incomplete':'complete'}, ${isa.exclusivity==='o'?'overlapping':'disjoint'}}`
    edgeSvg.push(`    <text class="uml-stereo" x="${tipX+14}" y="${baseY+4}">${escXml(constraint)}</text>`)
    expand(tipX-12,tipY,tipX+140,midY+8)
  }

  if(!Number.isFinite(minX)||!Number.isFinite(minY)||!Number.isFinite(maxX)||!Number.isFinite(maxY)){
    return '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180"><rect width="480" height="180" fill="#fafafc"/><text x="240" y="94" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#64748b">Empty ER model</text></svg>'
  }
  const PAD=48
  const vx=Math.round(minX-PAD),vy=Math.round(minY-PAD)
  const vw=Math.max(360,Math.round(maxX-minX+PAD*2)),vh=Math.max(220,Math.round(maxY-minY+PAD*2))

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}">`,
    '  <style>',
    '    text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;}',
    '    .uml-box{fill:#ffffff;stroke:#1e293b;stroke-width:1.6;}',
    '    .uml-head{fill:#f1f5f9;stroke:#1e293b;stroke-width:1.6;}',
    '    .uml-div{stroke:#1e293b;stroke-width:1.2;}',
    '    .uml-title{font-size:13px;font-weight:700;fill:#0f172a;}',
    '    .uml-stereo{font-size:10px;font-style:italic;fill:#475569;}',
    '    .uml-member{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;fill:#1e293b;}',
    '    .uml-op{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;fill:#4338ca;}',
    '    .uml-assoc{stroke:#1e293b;stroke-width:1.5;fill:none;}',
    '    .uml-dash{stroke:#475569;stroke-width:1.4;stroke-dasharray:5 4;}',
    '    .uml-mult{font-family:ui-monospace,monospace;font-size:10.5px;font-weight:600;fill:#0f172a;}',
    '    .uml-assoc-lbl{font-size:11px;font-weight:600;fill:#334155;}',
    '    .uml-nary{fill:#ffffff;stroke:#1e293b;stroke-width:1.6;}',
    '    .uml-gen-line{stroke:#1e293b;stroke-width:1.6;}',
    '    .uml-gen-tri{fill:#ffffff;stroke:#1e293b;stroke-width:1.6;stroke-linejoin:round;}',
    '  </style>',
    `  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#fafafc"/>`,
    '  <g id="edges">',
    ...edgeSvg,
    '  </g>',
    '  <g id="classes">',
    ...classSvg,
    '  </g>',
    '</svg>'
  ].join('\n')
}

export function exportErNotationSvg(model:ErModel,notation:ErNotation):string{
  if(notation==='crowsfoot')return exportCrowsFootSvg(model)
  if(notation==='chen')return exportChenSvg(model)
  if(notation==='uml')return exportUmlSvg(model)
  throw Error('Unsupported ER notation: '+String(notation))
}

/* ============================================================================
 * 4. SVG -> PNG Canvas Rasterization Helper
 * ========================================================================== */

function parseSvgSize(svgText:string):{width:number,height:number}{
  const wMatch=/\bwidth="([0-9.]+)"/.exec(svgText)
  const hMatch=/\bheight="([0-9.]+)"/.exec(svgText)
  if(wMatch&&hMatch){
    const w=Number(wMatch[1]),h=Number(hMatch[1])
    if(w>0&&h>0)return {width:w,height:h}
  }
  const vb=/\bviewBox="[^"]*?([0-9.]+)\s+([0-9.]+)\s*"/.exec(svgText)
  if(vb){
    const w=Number(vb[1]),h=Number(vb[2])
    if(w>0&&h>0)return {width:w,height:h}
  }
  return {width:800,height:600}
}

export async function svgToPngBlob(svgText:string,scale=2):Promise<Blob>{
  const {width,height}=parseSvgSize(svgText)
  const clampedScale=Math.max(0.5,Math.min(scale,8192/Math.max(width,height,1)))
  const url=URL.createObjectURL(new Blob([svgText],{type:'image/svg+xml;charset=utf-8'}))
  const canvas=document.createElement('canvas')
  try{
    const img=new Image()
    img.src=url
    await img.decode()
    canvas.width=Math.max(1,Math.round(width*clampedScale))
    canvas.height=Math.max(1,Math.round(height*clampedScale))
    const ctx=canvas.getContext('2d')
    if(!ctx)throw Error('Canvas 2D context unavailable')
    ctx.fillStyle='#fafafc'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.scale(clampedScale,clampedScale)
    ctx.drawImage(img,0,0,width,height)
    return await new Promise<Blob>((resolve,reject)=>{
      canvas.toBlob(b=>b?resolve(b):reject(Error('PNG encoding failed')),'image/png')
    })
  }finally{
    URL.revokeObjectURL(url)
    canvas.width=0
    canvas.height=0
  }
}

export function downloadBlob(filename:string,blob:Blob):void{
  const url=URL.createObjectURL(blob)
  const a=document.createElement('a')
  a.href=url
  a.download=filename
  document.body.append(a)
  try{a.click()}finally{
    a.remove()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
}
