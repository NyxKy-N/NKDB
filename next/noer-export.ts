import {collectionSchemaWithNotes,type Collection,type Field,type NoerIndex,type NoerModel} from './noer-schema'

/* ---------------- Full-Database mongosh Script Exporter ---------------- */

function indentLines(text:string,spaces:number):string{
  const pad=' '.repeat(spaces)
  return text.split('\n').map(l=>pad+l).join('\n')
}

function formatKeySpec(idx:NoerIndex):Record<string,1|-1|'text'|'hashed'|'2dsphere'>{
  const spec:Record<string,1|-1|'text'|'hashed'|'2dsphere'>={}
  if(idx.kind==='wildcard'){
    const keys=idx.keys?.length?idx.keys:[{field:'$**',order:1 as const}]
    for(const k of keys){
      const raw=(k.field||'').trim()
      const field=!raw?'$**':raw==='$**'||raw.endsWith('.$**')?raw:raw+'.$**'
      // MongoDB wildcard indexes only accept ascending order (1)
      spec[field]=1
    }
    return spec
  }
  for(const k of idx.keys||[]){
    const field=(k.field||'').trim()
    if(!field)continue
    if(idx.kind==='text')spec[field]='text'
    else if(idx.kind==='hashed')spec[field]='hashed'
    else if(idx.kind==='2dsphere')spec[field]='2dsphere'
    else spec[field]=k.order
  }
  return spec
}

function collectUniqueFieldPaths(items:Field[],prefix='',depth=0,out:string[]=[]):string[]{
  if(depth>32)return out
  for(const f of items){
    const name=(f.name||'').trim()
    if(!name)continue
    const path=prefix?prefix+'.'+name:name
    if(f.unique&&path!=='_id')out.push(path)
    if(f.children?.length&&(f.type==='object'||(f.type==='array'&&f.itemType==='object'))){
      collectUniqueFieldPaths(f.children,path,depth+1,out)
    }
  }
  return out
}

export function exportMongoshScript(model:NoerModel):string{
  const cols=Array.isArray(model?.collections)?model.collections:[]
  const lines:string[]=[
    '// ============================================================================',
    '// MongoDB mongosh Initialization Script',
    '// Model: '+(model?.name||'Untitled document model'),
    '// Collections: '+cols.length,
    '// Usage: mongosh "mongodb://localhost:27017/<db_name>" <script>.js',
    '// Note: Review validationLevel, validationAction, indexes, and shard keys',
    '//       before applying to a production cluster.',
    '// ============================================================================',
    ''
  ]
  if(!cols.length){
    lines.push('// Model contains no collections.')
    return lines.map(line=>line.startsWith('//')?line.replace(/[\r\n\u2028\u2029]+/g,' '):line).join('\n')+'\n'
  }

  const targets=new Map<string,string>(
    cols.map(c=>[c.id,(c.fields.find(f=>f.name==='_id')??c.fields.find(f=>f.key))?.type||'objectId'])
  )

  for(const col of cols){
    const colName=(col.name||'collection').trim()||'collection'
    const qName=JSON.stringify(colName)
    lines.push('// ----------------------------------------------------------------------------')
    lines.push('// Collection: '+colName)
    lines.push('// ----------------------------------------------------------------------------')

    // 1. Collection validator ($jsonSchema)
    let schemaObj:Record<string,unknown>|null=null
    let schemaNotes:string[]=[]
    try{
      const built=collectionSchemaWithNotes(col,true,targets)
      schemaObj=built.schema
      schemaNotes=built.notes
    }catch(err){
      lines.push('// Warning: Could not compile $jsonSchema validator ('+(err instanceof Error?err.message:String(err))+')')
    }
    for(const note of schemaNotes){
      lines.push('// Note: '+note)
    }
    const validationLevel=col.validationLevel||'strict'
    const validationAction=col.validationAction||'error'
    if(schemaObj){
      const optsObj={
        validator:schemaObj,
        validationLevel,
        validationAction
      }
      lines.push('db.createCollection('+qName+', '+JSON.stringify(optsObj,null,2)+');')
    }else{
      lines.push('db.createCollection('+qName+');')
    }
    lines.push('')

    // 2. Explicit collection indexes
    const explicitUniqueSingle=new Set<string>()
    const explicitKeySigs=new Set<string>()
    const explicitUniqueKeySigs=new Set<string>()
    for(const idx of col.indexes||[]){
      const keySpec=formatKeySpec(idx)
      const keyEntries=Object.keys(keySpec)
      if(!keyEntries.length){
        lines.push('// Skipped empty index "'+(idx.name||idx.id)+'"')
        continue
      }
      if(Object.values(keySpec).includes('hashed')&&idx.unique){
        lines.push('// Skipped invalid unique hashed index: '+(idx.name||idx.id))
        continue
      }

      const opts:Record<string,unknown>={}
      if(idx.name&&idx.name.trim())opts.name=idx.name.trim()
      if(idx.kind!=='wildcard'){
        if(idx.unique)opts.unique=true
        if(idx.sparse)opts.sparse=true
      }
      if(idx.kind==='ttl'&&typeof idx.expireAfterSeconds==='number'&&Number.isSafeInteger(idx.expireAfterSeconds)&&idx.expireAfterSeconds>=0){
        opts.expireAfterSeconds=idx.expireAfterSeconds
      }
      if(idx.kind==='partial'||(idx.partialFilter&&idx.partialFilter.trim())){
        try{
          const parsed=JSON.parse(idx.partialFilter||'')
          if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed)){
            opts.partialFilterExpression=parsed
          }else{
            lines.push('// Warning: partialFilterExpression for index "'+(idx.name||keyEntries.join('_'))+'" is not a JSON object; index skipped.')
            continue
          }
        }catch{
          lines.push('// Warning: invalid JSON in partialFilterExpression for index "'+(idx.name||keyEntries.join('_'))+'"; index skipped.')
          continue
        }
      }
      if(!idx.sparse&&!opts.partialFilterExpression){
        const sig=JSON.stringify(keySpec)
        explicitKeySigs.add(sig)
        if(idx.unique&&idx.kind!=='wildcard'){
          explicitUniqueKeySigs.add(sig)
          if(keyEntries.length===1)explicitUniqueSingle.add(keyEntries[0])
        }
      }
      const hasOpts=Object.keys(opts).length>0
      lines.push(
        'db.getCollection('+qName+').createIndex('
        +JSON.stringify(keySpec)
        +(hasOpts?', '+JSON.stringify(opts):'')
        +');'
      )
    }

    // 3. Field-level unique flags not already declared as explicit indexes
    const fieldUniques=collectUniqueFieldPaths(col.fields||[])
    for(const path of fieldUniques){
      if(explicitUniqueSingle.has(path))continue
      const spec={[path]:1}
      explicitKeySigs.add(JSON.stringify(spec))
      explicitUniqueKeySigs.add(JSON.stringify(spec))
      lines.push('// Unique index derived from unique field "'+path+'"')
      lines.push('db.getCollection('+qName+').createIndex('+JSON.stringify(spec)+', { "unique": true });')
    }

    // 4. Shard key configuration
    const sk=col.shardKey
    if(sk?.fields?.length){
      const skSpec:Record<string,1|'hashed'>={}
      for(const sf of sk.fields){
        const fname=(sf.field||'').trim()
        if(!fname)continue
        skSpec[fname]=sf.strategy==='hashed'?'hashed':1
      }
      if(sk.unique&&Object.values(skSpec).includes('hashed')){
        lines.push('// Skipped invalid unique hashed shard key.')
      }else if(Object.keys(skSpec).length){
        const skSig=JSON.stringify(skSpec)
        lines.push('')
        lines.push('// Sharding configuration (requires mongos & sh.enableSharding(db.getName()))')
        const hasSupporting=sk.unique?explicitUniqueKeySigs.has(skSig):explicitKeySigs.has(skSig)
        if(!hasSupporting&&!(Object.keys(skSpec).length===1&&skSpec._id===1)){
          lines.push('db.getCollection('+qName+').createIndex('+skSig+(sk.unique?', { "unique": true }':'')+');')
        }
        const skOpts=sk.unique?', { "unique": true }':''
        lines.push('sh.shardCollection(db.getName() + "." + '+qName+', '+skSig+skOpts+');')
      }
    }

    lines.push('')
  }

  lines.push('print("Initialized '+cols.length+' collection(s) for " + db.getName());')
  return lines.map(line=>line.startsWith('//')?line.replace(/[\r\n\u2028\u2029]+/g,' '):line).join('\n')+'\n'
}

/* ---------------- Standalone SVG Diagram Exporter (Standard & Exam) ---------------- */

function escXml(s:string):string{
  return String(s)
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
  return s.length>maxChars?s.slice(0,Math.max(1,maxChars-1))+'…':s
}

type FlatRow={
  field:Field
  depth:number
  path:string
  isRef:boolean
  isArrRef:boolean
  targetId?:string
  targetName?:string
  typeLabel:string
}

type CardBox={
  col:Collection
  x:number
  y:number
  w:number
  h:number
  rows:FlatRow[]
  rowY:Map<string,number>
  metaText:string
}

function flattenRows(col:Collection,byId:Map<string,Collection>):FlatRow[]{
  const rows:FlatRow[]=[]
  function visit(items:Field[],prefix:string,depth:number){
    if(depth>32)return
    for(const f of items){
      const name=f.name||'field'
      const path=prefix?prefix+'.'+name:name
      const isArrRef=f.type==='array'&&f.itemType==='ref'
      const isRef=f.type==='ref'||isArrRef
      const tgt=isRef&&f.ref?byId.get(f.ref):undefined
      const typeLabel=isRef
        ?'→ '+(tgt?.name||'?')+(isArrRef?'[]':'')
        :f.type==='array'
          ?'array<'+(f.itemType||'mixed')+'>'
          :f.type
      rows.push({field:f,depth,path,isRef,isArrRef,targetId:tgt?.id,targetName:tgt?.name,typeLabel})
      const nested=f.type==='object'||(f.type==='array'&&f.itemType==='object')
      if(nested&&f.children?.length){
        visit(f.children,path+(f.type==='array'?'[]':''),depth+1)
      }
    }
  }
  visit(col.fields||[],'',0)
  return rows
}

function rectAnchor(cx:number,cy:number,w:number,h:number,dx:number,dy:number){
  const hw=w/2,hh=h/2
  let t=Infinity
  if(dx)t=Math.min(t,Math.abs(hw/dx))
  if(dy)t=Math.min(t,Math.abs(hh/dy))
  if(!Number.isFinite(t))t=0
  return {x:cx+dx*t,y:cy+dy*t}
}

export function exportNoerSvg(model:NoerModel):string{
  const cols=Array.isArray(model?.collections)?model.collections:[]
  if(!cols.length){
    return [
      '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="200" viewBox="0 0 480 200">',
      '  <rect x="0" y="0" width="480" height="200" fill="#fafafc"/>',
      '  <text x="240" y="104" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif" font-size="14" fill="#6b7280">Empty document model</text>',
      '</svg>'
    ].join('\n')
  }

  const byId=new Map(cols.map(c=>[c.id,c]))
  const HEAD_H=36
  const ROW_H=24
  const PAD_Y=8
  const FOOTER_H=22

  const boxes=new Map<string,CardBox>()
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  const expand=(x1:number,y1:number,x2:number,y2:number)=>{
    minX=Math.min(minX,x1);minY=Math.min(minY,y1)
    maxX=Math.max(maxX,x2);maxY=Math.max(maxY,y2)
  }

  for(const col of cols){
    const rows=flattenRows(col,byId)
    const metaParts:string[]=[]
    if(col.indexes?.length)metaParts.push('IDX '+col.indexes.length)
    if(col.shardKey?.fields?.length)metaParts.push('SHARD '+col.shardKey.fields.map(f=>f.field).join(','))
    if(col.discriminator&&col.variants?.length)metaParts.push('oneOf '+col.variants.length)
    const metaText=metaParts.join(' · ')

    let w=Math.max(248,approxTextWidth(col.name||'collection',8.2)+110)
    for(const r of rows){
      const indent=Math.min(8,r.depth)*14
      const badgeW=(r.field.key||r.field.name==='_id'?26:0)+(r.field.unique&&!r.field.key&&r.field.name!=='_id'?26:0)
      const nameW=approxTextWidth(clipText(r.field.name||'field',28),7.2)
      const typeW=approxTextWidth(clipText(r.typeLabel,24),6.6)+16
      w=Math.max(w,28+indent+nameW+badgeW+typeW+24)
    }
    if(metaText){
      w=Math.max(w,approxTextWidth(metaText,6.4)+28)
    }
    w=Math.min(440,Math.round(w))
    const bodyRows=Math.max(1,rows.length)
    const h=HEAD_H+PAD_Y*2+bodyRows*ROW_H+(metaText?FOOTER_H:0)
    const x=Math.round(Number(col.x)||0)
    const y=Math.round(Number(col.y)||0)

    const rowY=new Map<string,number>()
    rows.forEach((r,i)=>{
      rowY.set(r.path,y+HEAD_H+PAD_Y+i*ROW_H+ROW_H/2)
    })
    boxes.set(col.id,{col,x,y,w,h,rows,rowY,metaText})
    expand(x,y,x+w,y+h)
  }

  // Collect reference links and group by unordered collection pair so parallel curves fan cleanly.
  type EdgeRef={src:CardBox,tgt:CardBox,row:FlatRow}
  const edgeGroups=new Map<string,EdgeRef[]>()
  for(const box of boxes.values()){
    for(const row of box.rows){
      if(!row.isRef||!row.targetId)continue
      const tgt=boxes.get(row.targetId)
      if(!tgt)continue
      const key=[box.col.id,tgt.col.id].sort().join('|')
      const list=edgeGroups.get(key)||[]
      list.push({src:box,tgt,row})
      edgeGroups.set(key,list)
    }
  }

  const edgeSvg:string[]=[]
  const labelSvg:string[]=[]
  for(const list of edgeGroups.values()){
    list.forEach((edge,i)=>{
      const {src,tgt,row}=edge
      const off=(i-(list.length-1)/2)*24
      if(src.col.id===tgt.col.id){
        const sy=src.rowY.get(row.path)??(src.y+HEAD_H+18+i*24)
        const sx=src.x+src.w
        const tx=src.x+src.w
        const ty=Math.min(src.y+src.h-10,sy+26)
        const loopW=78+i*18
        const d='M '+sx+' '+sy+' C '+(sx+loopW)+' '+(sy-28)+', '+(sx+loopW)+' '+(ty+28)+', '+tx+' '+ty
        edgeSvg.push('<path class="ref-edge" d="'+d+'" marker-end="url(#noer-arrow)"/>')
        const lx=sx+loopW*0.76
        const ly=(sy+ty)/2
        const label=clipText(row.path+(row.isArrRef?'[]':''),22)
        const lw=Math.max(40,Math.round(approxTextWidth(label,6.4)+14))
        labelSvg.push(
          '<g><rect class="ref-pill" x="'+(lx-lw/2).toFixed(1)+'" y="'+(ly-9).toFixed(1)+'" width="'+lw+'" height="18" rx="9"/>'
          +'<text class="ref-lbl" x="'+lx.toFixed(1)+'" y="'+(ly+3.2).toFixed(1)+'" text-anchor="middle">'+escXml(label)+'</text></g>'
        )
        expand(sx,sy-32,sx+loopW+lw/2+8,ty+32)
        return
      }

      const scx=src.x+src.w/2,scy=src.y+src.h/2
      const tcx=tgt.x+tgt.w/2,tcy=tgt.y+tgt.h/2
      const dx=tcx-scx,dy=tcy-scy
      const dist=Math.hypot(dx,dy)||1
      let sx:number,sy:number,tx:number,ty:number,c1x:number,c1y:number,c2x:number,c2y:number

      // Prefer horizontal side-exit curves from exact row y when cards are mostly side-by-side.
      if(Math.abs(dx)>=Math.abs(dy)*0.55){
        const goRight=dx>=0
        sx=goRight?src.x+src.w:src.x
        sy=src.rowY.get(row.path)??scy
        tx=goRight?tgt.x:tgt.x+tgt.w
        ty=Math.max(tgt.y+18,Math.min(tgt.y+tgt.h-14,tgt.y+HEAD_H/2+off*0.6))
        const span=Math.max(46,Math.min(160,Math.abs(tx-sx)*0.45))
        c1x=sx+(goRight?span:-span)
        c1y=sy+off*0.5
        c2x=tx+(goRight?-span:span)
        c2y=ty+off*0.5
      }else{
        const ux=dx/dist,uy=dy/dist
        const px=-uy*off,py=ux*off
        const sp=rectAnchor(scx+px,scy+py,src.w,src.h,ux,uy)
        const tp=rectAnchor(tcx+px,tcy+py,tgt.w,tgt.h,-ux,-uy)
        sx=sp.x;sy=sp.y;tx=tp.x;ty=tp.y
        const curve=Math.max(36,Math.min(120,dist*0.28))
        c1x=sx+ux*curve+px*0.4
        c1y=sy+uy*curve+py*0.4
        c2x=tx-ux*curve+px*0.4
        c2y=ty-uy*curve+py*0.4
      }

      const d='M '+sx.toFixed(1)+' '+sy.toFixed(1)+' C '+c1x.toFixed(1)+' '+c1y.toFixed(1)+', '+c2x.toFixed(1)+' '+c2y.toFixed(1)+', '+tx.toFixed(1)+' '+ty.toFixed(1)
      edgeSvg.push('<path class="ref-edge" d="'+d+'" marker-end="url(#noer-arrow)"/>')
      // Midpoint on cubic Bezier at t = 0.5
      const lx=0.125*sx+0.375*c1x+0.375*c2x+0.125*tx
      const ly=0.125*sy+0.375*c1y+0.375*c2y+0.125*ty
      const label=clipText(row.path+(row.isArrRef?'[]':''),24)
      const lw=Math.max(40,Math.round(approxTextWidth(label,6.4)+14))
      labelSvg.push(
        '<g><rect class="ref-pill" x="'+(lx-lw/2).toFixed(1)+'" y="'+(ly-9).toFixed(1)+'" width="'+lw+'" height="18" rx="9"/>'
        +'<text class="ref-lbl" x="'+lx.toFixed(1)+'" y="'+(ly+3.2).toFixed(1)+'" text-anchor="middle">'+escXml(label)+'</text></g>'
      )
      expand(Math.min(sx,tx,c1x,c2x,lx-lw/2),Math.min(sy,ty,c1y,c2y,ly-10),Math.max(sx,tx,c1x,c2x,lx+lw/2),Math.max(sy,ty,c1y,c2y,ly+10))
    })
  }

  const PAD=48
  const vx=Math.round(minX-PAD)
  const vy=Math.round(minY-PAD)
  const vw=Math.max(360,Math.round(maxX-minX+PAD*2))
  const vh=Math.max(220,Math.round(maxY-minY+PAD*2))

  const cardsSvg:string[]=[]
  for(const box of boxes.values()){
    const {col,x,y,w,h,rows,metaText}=box
    const g:string[]=[]
    g.push('<g class="col-card">')
    g.push('  <rect class="card-bg" x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="10" ry="10"/>')
    g.push('  <path class="card-head" d="M '+(x+10)+' '+y+' H '+(x+w-10)+' Q '+(x+w)+' '+y+' '+(x+w)+' '+(y+10)+' V '+(y+HEAD_H)+' H '+x+' V '+(y+10)+' Q '+x+' '+y+' '+(x+10)+' '+y+' Z"/>')
    g.push('  <line class="card-div" x1="'+x+'" y1="'+(y+HEAD_H)+'" x2="'+(x+w)+'" y2="'+(y+HEAD_H)+'"/>')
    g.push('  <circle class="head-dot" cx="'+(x+14)+'" cy="'+(y+HEAD_H/2)+'" r="4"/>')
    g.push('  <text class="head-title" x="'+(x+25)+'" y="'+(y+HEAD_H/2+4.5)+'">'+escXml(clipText(col.name||'collection',28))+'</text>')
    const countLabel=col.fields.length+(col.fields.length===1?' field':' fields')
    g.push('  <text class="head-cnt" x="'+(x+w-12)+'" y="'+(y+HEAD_H/2+3.5)+'" text-anchor="end">'+escXml(countLabel)+'</text>')

    if(!rows.length){
      g.push('  <text class="empty-txt" x="'+(x+14)+'" y="'+(y+HEAD_H+PAD_Y+15)+'">(no fields)</text>')
    }else{
      rows.forEach((r,i)=>{
        const ry=y+HEAD_H+PAD_Y+i*ROW_H
        const cy=ry+ROW_H/2
        const indent=Math.min(8,r.depth)*14
        const leftX=x+12+indent
        if(r.depth>0){
          g.push('  <line class="nest-guide" x1="'+(leftX-8)+'" y1="'+(ry+2)+'" x2="'+(leftX-8)+'" y2="'+(ry+ROW_H-2)+'"/>')
        }
        let cursorX=leftX
        if(r.field.required){
          g.push('  <circle class="dot-req" cx="'+(cursorX+3)+'" cy="'+cy+'" r="3"/>')
          cursorX+=10
        }
        const isPk=!!(r.field.key||r.field.name==='_id')
        const isUq=!!r.field.unique&&!isPk
        if(isPk){
          const lbl=r.field.name==='_id'?'_id':'PK'
          const bw=lbl==='_id'?22:20
          g.push('  <rect class="bdg-pk" x="'+cursorX+'" y="'+(cy-7.5)+'" width="'+bw+'" height="15" rx="4"/>')
          g.push('  <text class="bdg-pk-t" x="'+(cursorX+bw/2)+'" y="'+(cy+3.2)+'" text-anchor="middle">'+lbl+'</text>')
          cursorX+=bw+5
        }
        if(isUq){
          g.push('  <rect class="bdg-uq" x="'+cursorX+'" y="'+(cy-7.5)+'" width="22" height="15" rx="4"/>')
          g.push('  <text class="bdg-uq-t" x="'+(cursorX+11)+'" y="'+(cy+3.2)+'" text-anchor="middle">UQ</text>')
          cursorX+=27
        }
        const typeTxt=clipText(r.typeLabel,24)
        const typeW=Math.max(36,Math.round(approxTextWidth(typeTxt,6.4)+12))
        const typeX=x+w-10-typeW
        const maxNameChars=Math.max(8,Math.floor((typeX-cursorX-8)/7.2))
        const fieldName=clipText(r.field.name||'field',maxNameChars)
        g.push('  <text class="fld-name'+(isPk?' pk':'')+'" x="'+cursorX+'" y="'+(cy+4)+'">'+escXml(fieldName)+'</text>')
        g.push('  <rect class="'+(r.isRef?'type-ref':'type-pill')+'" x="'+typeX+'" y="'+(cy-8)+'" width="'+typeW+'" height="16" rx="4"/>')
        g.push('  <text class="'+(r.isRef?'type-ref-t':'type-t')+'" x="'+(typeX+typeW/2)+'" y="'+(cy+3.2)+'" text-anchor="middle">'+escXml(typeTxt)+'</text>')
      })
    }

    if(metaText){
      const fy=y+h-FOOTER_H
      g.push('  <line class="card-div" x1="'+x+'" y1="'+fy+'" x2="'+(x+w)+'" y2="'+fy+'"/>')
      g.push('  <text class="meta-txt" x="'+(x+12)+'" y="'+(fy+14.5)+'">'+escXml(clipText(metaText,48))+'</text>')
    }
    g.push('</g>')
    cardsSvg.push(g.join('\n'))
  }

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="'+vw+'" height="'+vh+'" viewBox="'+vx+' '+vy+' '+vw+' '+vh+'">',
    '  <defs>',
    '    <marker id="noer-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">',
    '      <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#3341e0"/>',
    '    </marker>',
    '    <filter id="card-shadow" x="-8%" y="-8%" width="116%" height="120%">',
    '      <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#0b1630" flood-opacity="0.08"/>',
    '    </filter>',
    '  </defs>',
    '  <style>',
    '    text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;}',
    '    .card-bg{fill:#ffffff;stroke:#cdd6ea;stroke-width:1.4;filter:url(#card-shadow);}',
    '    .card-head{fill:#f4f7fc;}',
    '    .card-div{stroke:#e2e8f4;stroke-width:1;}',
    '    .head-dot{fill:#0b8f8c;}',
    '    .head-title{font-size:13px;font-weight:700;fill:#0b1630;}',
    '    .head-cnt{font-size:9.5px;font-weight:700;fill:#0b8f8c;letter-spacing:0.04em;text-transform:uppercase;}',
    '    .fld-name{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;fill:#25305a;}',
    '    .fld-name.pk{font-weight:700;fill:#0b1630;}',
    '    .nest-guide{stroke:#d7e0f2;stroke-width:1.2;}',
    '    .dot-req{fill:#b45309;}',
    '    .bdg-pk{fill:#1e293b;}',
    '    .bdg-pk-t{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:8.5px;font-weight:700;fill:#ffffff;}',
    '    .bdg-uq{fill:#dff5f3;}',
    '    .bdg-uq-t{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:8.5px;font-weight:700;fill:#0b8f8c;}',
    '    .type-pill{fill:#dff5f3;}',
    '    .type-t{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:9.5px;font-weight:600;fill:#0b8f8c;}',
    '    .type-ref{fill:#e8eaff;}',
    '    .type-ref-t{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:9.5px;font-weight:600;fill:#2430b8;}',
    '    .meta-txt{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:9.5px;fill:#4a5673;}',
    '    .empty-txt{font-size:11px;fill:#6b7280;font-style:italic;}',
    '    .ref-edge{fill:none;stroke:#3341e0;stroke-width:1.7;stroke-linecap:round;}',
    '    .ref-pill{fill:#ffffff;stroke:#c7d0f7;stroke-width:1;}',
    '    .ref-lbl{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:9.5px;font-weight:600;fill:#2430b8;}',
    '  </style>',
    '  <rect x="'+vx+'" y="'+vy+'" width="'+vw+'" height="'+vh+'" fill="#fafafc"/>',
    '  <g id="edges">',
    indentLines(edgeSvg.join('\n'),4),
    '  </g>',
    '  <g id="cards">',
    indentLines(cardsSvg.join('\n'),4),
    '  </g>',
    '  <g id="labels">',
    indentLines(labelSvg.join('\n'),4),
    '  </g>',
    '</svg>'
  ].join('\n')
}
