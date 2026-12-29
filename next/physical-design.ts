import {primaryFields} from './reference-model'
import type {Table} from './tables'
import {targetOf,resolveTableFk} from './reference-model'
import type {Model} from './er-types'
export {
  generateMigrationSql,
  type MigrationKind,
  type MigrationResult,
  type MigrationStatement,
  type MigrationSummary,
  type MigrationWarning
} from './migration-diff'

export function reverseSchema(tables:Table[],name:string,uid:(k:string)=>string):Model{
  const entities=tables.map((t,i)=>({
    id:uid('e'),name:t.name,type:'entity',weak:false,fks:[],
    x:240+640*(i%3),y:180+360*Math.floor(i/3),
    attributes:t.attrs.map(a=>({id:uid('a'),name:a.name,type:a._type||'',key:a.pk,
      min:a._nn||a.pk?1:0,max:'1',multi:false,nocard:false}))
  }))
  const relationships:Model['relationships']=[]
  tables.forEach((t,i)=>{
    const groups=new Map<string,{target:number,columns:string[],label:string}>()
    function add(key:string,id:string|undefined,columns:string[],label?:string){
      const target=tables.findIndex(x=>x.id===id)
      if(target<0)throw Error('Missing target: '+t.name)
      const group=groups.get(key)
      if(group&&group.target!==target)throw Error('Ambiguous FK: '+key)
      if(group)group.columns.push(...columns)
      else groups.set(key,{target,columns,label:label||t.name+'_'+columns.join('_')})
    }
    for(const a of t.attrs)if(a.fk&&a._fk){
      const {t:dest,a:col}=targetOf(tables,a._fk)
      if(!col)throw Error('Missing FK: '+a.name)
      add('field:'+(a._fkGroup||a._fk.group||a.id),dest?.id,[a.name],a._fk.name)
    }
    for(const [j,f] of (t.foreignKeys||[]).entries()){
      const r=resolveTableFk(tables,t,f)
      if(!r.sourceCols.length||r.sourceCols.length!==r.targetCols.length||[...r.sourceCols,...r.targetCols].some(x=>!x))throw Error('Invalid FK: '+t.name)
      add('table:'+j,r.target?.id,r.sourceCols.map(a=>a!.name),f.name)
    }
    for(const {target,columns,label} of groups.values()){
      const a=entities[i],b=entities[target]
      const keys=[primaryFields(t.attrs).map(c=>c.name),...(t._uniqueGroups||[]),
        ...t.attrs.filter(c=>c._uniq).map(c=>[c.name]),...(t._indexes||[]).filter(x=>x.unique&&!x.where).map(x=>x.columns)]
      const unique=keys.some(k=>k.length&&k.every(c=>columns.includes(c)))
      const required=columns.every(n=>t.attrs.some(c=>c.name===n&&(c._nn||c.pk)))
      relationships.push({id:uid('r'),name:label,type:'relationship',attributes:[],
        x:(a.x+b.x)/2+(i===target?220:0),y:(a.y+b.y)/2+60*(relationships.length%3),
        participants:[a,b].map((e,j)=>({id:uid('p'),entityId:e.id,role:j?'parent':'child',
          min:!j&&required?1:0,max:j&&!unique?'N':'1',bendX:0,bendY:0}))})
    }
  })
  return {version:1,name,entities,relationships,isas:[],locked:[]}
}

export function diagramText(tables:Table[],mermaid:boolean){
  const lines=mermaid?['erDiagram']:[]
  const asciiIdent=/^[A-Za-z_]\w*$/
  const unicodeIdent=/^[\p{L}_][\p{L}\p{N}_]*$/u
  const clean=(s:string)=>String(s??'').replace(/[\r\n\u2028\u2029]+/g,' ').trim()
  const dbmlIdent=(s:string)=>{
    const v=clean(s)
    if(!v)return '"_unnamed"'
    if(asciiIdent.test(v))return v
    return '"'+v.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"'
  }
  const mermaidEntity=(s:string)=>{
    const v=clean(s)
    if(!v)return '"_unnamed"'
    if(asciiIdent.test(v))return v
    return '"'+v.replace(/"/g,"'")+'"'
  }
  const mermaidAttr=(s:string)=>{
    const v=clean(s)
    if(!v)return '_col'
    if(asciiIdent.test(v)||unicodeIdent.test(v))return v
    const sanitized=v.replace(/[^\p{L}\p{N}_]+/gu,'_').replace(/^_+|_+$/g,'')
    if(!sanitized)return '_col'
    return /^\d/.test(sanitized)?'_'+sanitized:sanitized
  }
  const mermaidLabel=(s:string)=>{
    const v=clean(s)
    if(!v)return 'ref'
    if(asciiIdent.test(v)||unicodeIdent.test(v))return v
    return '"'+v.replace(/"/g,"'")+'"'
  }
  const refs:string[]=[]
  for(const t of tables){
    const table=mermaid?mermaidEntity(t.name):dbmlIdent(t.name)
    lines.push((mermaid?'':'Table ')+table+' {')
    const pk=primaryFields(t.attrs)
    for(const a of t.attrs){
      const type=(a._type||'text').replace(/[^\w]/g,'_')
      const colIdent=mermaid?mermaidAttr(a.name):dbmlIdent(a.name)
      const flags=[a.pk&&pk.length===1?'pk':'',a._nn?'not null':'',a._uniq?'unique':''].filter(Boolean)
      lines.push('  '+(mermaid?type+' '+colIdent+(a.pk?' PK':a.fk?' FK':''):
        colIdent+' '+type+(flags.length?' ['+flags.join(', ')+']':'')))
      if(a.fk&&a._fk){
        const {t:dest,a:col}=targetOf(tables,a._fk)
        if(!dest||!col)throw Error('Invalid reference')
        refs.push(mermaid?mermaidEntity(dest.name)+(a._nn||a.pk?' ||':' |o')+'--o{ '+table+' : '+mermaidLabel(colIdent):
          'Ref: '+table+'.'+colIdent+' > '+dbmlIdent(dest.name)+'.'+dbmlIdent(col.name))
      }
    }
    if(!mermaid&&pk.length>1)lines.push('  indexes { ('+pk.map(a=>dbmlIdent(a.name)).join(', ')+') [pk] }')
    lines.push('}')
    for(const fk of t.foreignKeys||[]){
      const r=resolveTableFk(tables,t,fk)
      if(!r.target||!r.sourceCols.length||r.sourceCols.some(c=>!c)||r.targetCols.some(c=>!c))throw Error('Invalid reference')
      const dest=mermaid?mermaidEntity(r.target.name):dbmlIdent(r.target.name)
      const src=r.sourceCols.map(c=>mermaid?mermaidAttr(c!.name):dbmlIdent(c!.name)).join(', ')
      const dst=r.targetCols.map(c=>mermaid?mermaidAttr(c!.name):dbmlIdent(c!.name)).join(', ')
      refs.push(mermaid?dest+' |o--o{ '+table+' : '+mermaidLabel(src.replaceAll(', ','_')):
        'Ref: '+table+'.('+src+') > '+dest+'.('+dst+')')
    }
  }
  return [...lines,...refs].join('\n')
}

// Fail closed on changes which would require SQLite's table rebuild procedure.
export function sqliteChanges(before:Table[],after:Table[]){
  const q=(s:string)=>'"'+s.replaceAll('"','""')+'"'
  const lines=['BEGIN TRANSACTION;']
  if(after.length!==before.length)throw Error('Table added or dropped: manual migration required')
  for(const old of before){
    const table=after.find(t=>t.id===old.id)
    if(!table||table.name!==old.name)throw Error('Table changed: '+old.name)
    const shape=(t:Table)=>JSON.stringify({...t,attrs:undefined})
    if(shape(old)!==shape(table))throw Error('Table constraints changed: '+old.name)
    for(const [j,col] of old.attrs.entries()){
      const current=table.attrs[j]
      if(!current||current.id!==col.id||JSON.stringify({...current,name:col.name})!==JSON.stringify(col))
        throw Error('Manual migration required: '+col.name)
      if(current.name!==col.name)lines.push('ALTER TABLE '+q(table.name)+' RENAME COLUMN '+q(col.name)+' TO '+q(current.name)+';')
    }
    for(const a of table.attrs.slice(old.attrs.length)){
      const type=a._type?.trim()||'TEXT'
      if(!a._type||!/^(INTEGER|REAL|TEXT|BLOB|NUMERIC)$/i.test(type)||a.pk||a.fk||a._nn||a._uniq||a._check||a._generated||a._default||a.domainId||a._auto)
        throw Error('Manual migration required: '+a.name)
      lines.push('ALTER TABLE '+q(table.name)+' ADD COLUMN '+q(a.name)+' '+type+';')
    }
  }
  return [...lines,'COMMIT;'].join('\n')
}
