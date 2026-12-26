import {defaultSections,type ReportHooks,type Model,type ReportSections,type ReportSectionKey,type ReportLatexExtras,type ReportLatexCollection} from './report'
import {fields as flattenFields} from './field-tree'
import {documentSchemaWithNotes,type Collection as NoerCollection,type Field as NoerField} from './noer-schema'
import {exportNoerSvg} from './noer-export'
import {exportTranslaterSvg,exportRaSvg} from './vector-export'
import {formatAlgebra} from './algebra-text'
import {inferSchema,type Expression} from './algebra-engine'
import {designIndex,titles} from './design-index'
import {checkReferences} from './tr-reference'
import {analyze as analyzeFds} from './fd-worker'
import type {Table as FullTrTable} from './tables'
import type {Translate} from './projects'

type Column={name:string,type?:string,nn?:boolean,uniq?:boolean,pk?:boolean,fkGroup?:string,
  fk?:{table:string,group?:string,column:string}}
declare const nkSchemaExport:{schemaSqlOf:(schema:Schema,dialect?:string)=>string,ddlOf:(tables:unknown[],name:string,dialect?:string,domains?:Model['domains'])=>string}
type Schema={tables:{name:string,columns:Column[],uniqueGroups?:string[][]}[]}
declare const ERSCHEMA:{build:(model:Model)=>Schema,checks:(model:Model)=>{level?:string,msg?:string,text?:string,message?:string}[]}
declare const DDB:{sqlUnlocked:()=>boolean}
declare const DDB_I18N:{text:(value:string)=>string}
const translate=(value:string)=>DDB_I18N.text(value)||value

type TrAttr={id:string,name:string,_type?:string,pk?:boolean,fk?:boolean,_nn?:boolean,_uniq?:boolean,_fkGroup?:string,
  _fk?:{table:string,column:string,group?:string,onDelete?:string,onUpdate?:string}}
type TrTable={id:string,name:string,attrs:TrAttr[],_uniqueGroups?:string[][],dependencies?:{left:string[],right:string[]}[],atomic?:boolean}

function esc(value:unknown){
  return String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
}

function htmlTable(headers:string[],rows:unknown[][],rt:Translate){
  return '<div class="ws-table"><table><thead><tr>'
    +headers.map(h=>'<th>'+esc(h)+'</th>').join('')
    +'</tr></thead><tbody>'
    +rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v===null?'NULL':v)+'</td>').join('')+'</tr>').join('')
    +'</tbody></table></div><small>'+rows.length+' '+rt('rows','righe','行')+'</small>'
}

function summarizeFDs(table:TrTable,rt:Translate){
  const deps=table.dependencies||[]
  if(!deps.length)return null
  const attrs=table.attrs||[]
  const nameById=new Map(attrs.map(a=>[a.id,a.name]))
  const nameOf=(id:string)=>nameById.get(id)||'?'
  const lines=deps.map(d=>d.left.map(nameOf).join(', ')+' → '+d.right.map(nameOf).join(', '))
  if(attrs.length>16){
    return {lines,keys:[] as string[],normal:rt('Too many columns (>16) for automatic NF check','Troppe colonne (>16) per la verifica FN','字段超过 16 个，跳过自动范式计算'),atomic:!!table.atomic}
  }
  const names=attrs.map(a=>a.name)
  if(!names.length||new Set(names).size!==names.length||names.some(n=>!n||/[,→]|->/.test(n))){
    return {lines,keys:[] as string[],normal:rt('Invalid column names for FD check','Nomi colonna non validi per verifica FD','字段名无效，无法执行范式计算'),atomic:!!table.atomic}
  }
  const dedupedLines:string[]=[]
  const seenPairs=new Set<string>()
  for(const d of deps){
    const leftNames=d.left.map(id=>nameById.get(id)).filter((n):n is string=>!!n)
    const rightNames=d.right.map(id=>nameById.get(id)).filter((n):n is string=>!!n)
    if(!leftNames.length||!rightNames.length)continue
    const leftUnique=[...new Set(leftNames)]
    const leftKey=leftUnique.slice().sort().join('\0')
    const keptRight:string[]=[]
    for(const r of rightNames){
      const pk=leftKey+'->'+r
      if(!seenPairs.has(pk)){seenPairs.add(pk);keptRight.push(r)}
    }
    if(keptRight.length)dedupedLines.push(leftUnique.join(', ')+' → '+keptRight.join(', '))
  }
  const unconfirmed=rt('Unconfirmed 1NF (atomic values unchecked)','1FN non confermata (valori atomici non spuntati)','未确认原子值（1NF 前提未勾选）')
  if(!dedupedLines.length){
    return {lines,keys:[names.join(', ')],normal:table.atomic?'BCNF':unconfirmed,atomic:!!table.atomic}
  }
  try{
    const res=analyzeFds(names,dedupedLines.join('\n'),!!table.atomic,names[0],2_000_000,()=>{})
    return {
      lines,
      keys:res.keys,
      normal:table.atomic?res.normal:unconfirmed,
      atomic:!!table.atomic
    }
  }catch(e){
    const code=e instanceof Error?e.message:''
    if(code==='unknown'){
      return {lines,keys:[names.join(', ')],normal:table.atomic?'BCNF':unconfirmed,atomic:!!table.atomic}
    }
    if(code==='budget'){
      return {lines,keys:[] as string[],normal:rt('Calculation limit reached','Limite di calcolo raggiunto','超出自动范式计算预算'),atomic:!!table.atomic}
    }
    return {lines,keys:[] as string[],normal:rt('Check dependencies','Verifica dipendenze','请检查函数依赖定义'),atomic:!!table.atomic}
  }
}

function summarizeConstraints(f:NoerField){
  const parts:string[]=[]
  if(f.minimum!=null||f.maximum!=null)parts.push('['+(f.minimum??'−∞')+', '+(f.maximum??'+∞')+']')
  if(f.exclusiveMinimum!=null)parts.push('> '+f.exclusiveMinimum)
  if(f.exclusiveMaximum!=null)parts.push('< '+f.exclusiveMaximum)
  if(f.minLength!=null||f.maxLength!=null)parts.push('len '+(f.minLength??0)+'..'+(f.maxLength??'∞'))
  if(f.minItems!=null||f.maxItems!=null)parts.push('items '+(f.minItems??0)+'..'+(f.maxItems??'∞'))
  if(f.uniqueItems)parts.push('uniqueItems')
  if(f.pattern)parts.push('/'+f.pattern+'/')
  if(f.format)parts.push('format:'+f.format)
  if(Array.isArray(f.enumValues)&&f.enumValues.length)parts.push('enum('+f.enumValues.join('|')+')')
  if(typeof f.additionalProperties==='boolean')parts.push('additionalProps:'+f.additionalProperties)
  if(f.defaultValue!==undefined&&f.defaultValue!=='')parts.push('default:'+String(f.defaultValue))
  if(f.description)parts.push(f.description)
  return parts.join('; ')||'—'
}

function derivedToFullTables(schema:Schema):FullTrTable[]{
  return schema.tables.map((t,i)=>({
    id:'d'+i,
    name:t.name,
    attrs:t.columns.map((c,j)=>({
      id:'d'+i+'_'+j,
      name:c.name,
      pk:!!c.pk,
      fk:!!c.fk,
      _type:c.type,
      _nn:!!c.nn,
      _uniq:!!c.uniq,
      _fk:c.fk?{table:c.fk.table,column:c.fk.column,group:c.fk.group}:undefined
    })),
    _uniqueGroups:t.uniqueGroups
  }))
}

export function reportExtras(get:(key:string)=>Record<string,unknown>,pre:(v:string)=>string):Pick<ReportHooks,'extras'|'sql'|'sectionHtml'|'latexData'>{
  const renderSection=(key:Exclude<ReportSectionKey,'er'>,m:Model|undefined,rt:Translate,nextNum:()=>number):string=>{
    const heading=(title:string)=>'<h2>'+String(nextNum()).padStart(2,'0')+' / '+esc(title)+'</h2>'

    if(key==='isa'&&m){
      const blocks:string[]=[]
      const entById=new Map((m.entities||[]).map(e=>[e.id,e]))
      const isas=m.isas||[]
      if(isas.length){
        const strategy=(tot:string,exc:string)=>{
          const code=tot+','+exc
          if(code==='t,e')return rt('Table-per-class (or fold parent into disjoint subtypes)','Tabella per classe (o accorpa padre nelle figlie disgiunte)','每类一表（或将父实体属性下沉到互斥子表）')
          if(code==='t,o')return rt('Table-per-class with subtype FK; coverage check required','Tabella per classe con FK; richiede controllo di copertura','每类一表 + 子表外键；需额外保证总覆盖约束')
          if(code==='p,e')return rt('Table-per-class with disjointness check','Tabella per classe con vincolo di disgiunzione','每类一表 + 互斥约束检查')
          return rt('Table-per-class with independent optional subtype tables','Tabella per classe con sottotabelle facoltative indipendenti','每类一表（可选重叠子表）')
        }
        const rows=isas.map(isa=>{
          const tot=isa.totality==='p'?'p':'t'
          const exc=isa.exclusivity==='o'?'o':'e'
          const parent=isa.parentId?(entById.get(isa.parentId)?.name||isa.parentId):'—'
          const kids=(isa.childIds||[]).map(id=>entById.get(id)?.name||id).join(', ')||'—'
          return [
            parent,kids,
            tot==='t'?rt('Total (t)','Totale (t)','完全 (t)'):rt('Partial (p)','Parziale (p)','部分 (p)'),
            exc==='e'?rt('Disjoint (e)','Esclusiva (e)','互斥 (e)'):rt('Overlapping (o)','Sovrapposta (o)','重叠 (o)'),
            strategy(tot,exc)
          ]
        })
        blocks.push('<h3>'+esc(rt('ISA Hierarchies & Mapping Strategy','Gerarchie ISA e strategia di traduzione','ISA 层次与映射策略'))+'</h3>'
          +htmlTable([
            rt('Parent','Padre','父实体'),
            rt('Subtypes','Sottotipi','子实体'),
            rt('Totality','Totalità','完全性'),
            rt('Exclusivity','Esclusività','互斥性'),
            rt('Recommended Strategy','Strategia consigliata','推荐映射策略')
          ],rows,rt))
      }

      const constraintRows:unknown[][]=[]
      for(const ent of m.entities||[]){
        const attrById=new Map(flattenFields(ent.attributes||[]).map(a=>[a.id||'',a]))
        for(const ck of ent.candidateKeys||[]){
          const members=ck.members.map(id=>attrById.get(id)?.name||id).join(', ')
          constraintRows.push([ent.name,rt('Candidate key','Chiave candidata','候选键'),ck.name||'AK',members])
        }
        for(const f of flattenFields(ent.attributes||[])){
          if(f.derived){
            const srcs=(f.derived.sources||[]).map(id=>attrById.get(id)?.name||id).join(', ')
            constraintRows.push([ent.name+'.'+f.name,rt('Derived attribute','Attributo derivato','派生属性'),
              f.derived.stored?rt('Stored','Memorizzato','存储'):rt('Virtual','Virtuale','虚拟'),
              f.derived.expression+(srcs?' ('+srcs+')':'')])
          }
          if(f.max!==undefined||((f.min??0)>1)){
            constraintRows.push([ent.name+'.'+f.name,rt('Cardinality bound','Vincolo di cardinalità','基数边界'),
              '('+(f.min??0)+', '+(f.max??(f.multi?'N':'1'))+')',rt('Enforce via trigger or application check','Verificare con trigger o logica applicativa','需通过触发器或应用层约束验证')])
          }
        }
      }
      for(const rel of m.relationships||[]){
        for(const p of rel.participants||[]){
          if(p.min>1||!['1','N'].includes(p.max)){
            const en=entById.get(p.entityId)?.name||p.entityId
            constraintRows.push([rel.name+' · '+(p.role||en),rt('Participation bound','Vincolo di partecipazione','参与基数边界'),
              '('+p.min+', '+p.max+')',rt('Custom multiplicity bound','Molteplicità personalizzata','自定义重数上下界')])
          }
        }
      }
      for(const dom of m.domains||[]){
        constraintRows.push([dom.name,rt('Domain','Dominio','自定义域'),dom.type,'—'])
      }
      if(constraintRows.length){
        blocks.push('<h3>'+esc(rt('Semantic Constraints','Vincoli semantici','语义约束'))+'</h3>'
          +htmlTable([
            rt('Target','Elemento','对象'),
            rt('Kind','Tipo','类别'),
            rt('Rule','Regola','规则'),
            rt('Details','Dettagli','详情')
          ],constraintRows,rt))
      }
      return blocks.length?heading(rt('ISA Strategy & Semantic Constraints','Strategia ISA e vincoli semantici','ISA 策略与语义约束'))+blocks.join(''):''
    }

    if(key==='relational'&&DDB.sqlUnlocked()){
      const trRaw=get('translater') as {tables?:TrTable[],sql?:string,dialect?:string,model?:Model}|null
      const dialect=typeof trRaw?.dialect==='string'&&trRaw.dialect.trim()?trRaw.dialect.trim():'PostgreSQL'
      const manualTables=Array.isArray(trRaw?.tables)&&trRaw!.tables.length?trRaw!.tables:null
      const derivedSchema=m?ERSCHEMA.build(m):null
      if(!manualTables&&!derivedSchema)return ''
      const out:string[]=[]
      const blocks:string[]=[]
      const svgTables:FullTrTable[]=manualTables
        ?(manualTables as unknown as FullTrTable[])
        :(derivedSchema?derivedToFullTables(derivedSchema):[])
      const diagramSvg=svgTables.length?exportTranslaterSvg(svgTables,m?.name||'Relational Schema'):''
      if(manualTables){
        const schemaLines=manualTables.map(tb=>{
          const cols=tb.attrs.map(a=>{
            const tags=[a.pk?'PK':'',a.fk?'FK':'',a._nn&&!a.pk?'NN':'',a._uniq?'UQ':''].filter(Boolean).join('/')
            return a.name+(a._type?': '+a._type:'')+(tags?' ['+tags+']':'')
          })
          return tb.name+'('+cols.join(', ')+')'
        })
        blocks.push(pre(schemaLines.join('\n')))
        const fkRows:unknown[][]=[]
        for(const tb of manualTables){
          for(const a of tb.attrs){
            if(!a.fk)continue
            const fk=a._fk
            fkRows.push([
              tb.name,a.name,
              fk?.table&&fk.column?fk.table+'.'+fk.column:rt('Unbound','Non collegata','未绑定'),
              a._fkGroup||fk?.group||'—',
              [fk?.onDelete?'DEL:'+fk.onDelete:'',fk?.onUpdate?'UPD:'+fk.onUpdate:''].filter(Boolean).join(' / ')||'NO ACTION'
            ])
          }
          for(const fk of (tb as {foreignKeys?:{name?:string,columns?:string[],refTable?:string,refColumns?:string[],onDelete?:string,onUpdate?:string}[]}).foreignKeys||[]){
            if(!fk?.columns?.length)continue
            fkRows.push([
              tb.name,fk.columns.join(', '),
              fk.refTable&&fk.refColumns?.length?`${fk.refTable}(${fk.refColumns.join(', ')})`:rt('Unbound','Non collegata','未绑定'),
              fk.name||'table-fk',
              [fk.onDelete?'DEL:'+fk.onDelete:'',fk.onUpdate?'UPD:'+fk.onUpdate:''].filter(Boolean).join(' / ')||'NO ACTION'
            ])
          }
        }
        if(fkRows.length){
          blocks.push('<h3>'+esc(rt('Foreign Keys','Chiavi esterne (FK)','外键汇总'))+'</h3>'
            +htmlTable([
              rt('Table','Tabella','表'),
              rt('Column','Colonna','列'),
              rt('References','Riferimento','引用目标'),
              rt('Composite Group','Gruppo','复合分组'),
              rt('Actions','Azioni','级联动作')
            ],fkRows,rt))
        }
        const fdRows:unknown[][]=[]
        for(const tb of manualTables){
          const info=summarizeFDs(tb,rt)
          if(!info)continue
          fdRows.push([
            tb.name,
            info.lines.join('; '),
            info.keys.join(' / ')||'—',
            info.normal
          ])
        }
        if(fdRows.length){
          blocks.push('<h3>'+esc(rt('Functional Dependencies & Normalization','Dipendenze funzionali e normalizzazione','函数依赖与范式分析'))+'</h3>'
            +htmlTable([
              rt('Table','Tabella','表'),
              rt('Dependencies (FDs)','Dipendenze funzionali','函数依赖'),
              rt('Candidate Keys','Chiavi candidate','候选键'),
              rt('Normal Form','Forma normale','范式评估')
            ],fdRows,rt))
        }
      }else if(derivedSchema){
        blocks.push(pre(derivedSchema.tables.map(x=>x.name+'('+x.columns.map(c=>c.name).join(', ')+')').join('\n')))
        const fkRows:unknown[][]=[]
        for(const tb of derivedSchema.tables){
          for(const c of tb.columns){
            if(!c.fk)continue
            fkRows.push([tb.name,c.name,c.fk.table+'.'+c.fk.column,c.fk.group||'—'])
          }
        }
        if(fkRows.length){
          blocks.push('<h3>'+esc(rt('Foreign Keys','Chiavi esterne (FK)','外键汇总'))+'</h3>'
            +htmlTable([
              rt('Table','Tabella','表'),
              rt('Column','Colonna','列'),
              rt('References','Riferimento','引用目标'),
              rt('Group','Gruppo','分组')
            ],fkRows,rt))
        }
      }
      const sqlText=manualTables
        ?nkSchemaExport.ddlOf(manualTables,m?.name||'schema',dialect,trRaw?.model?.domains?.length?trRaw.model.domains:m?.domains)
        :(typeof trRaw?.sql==='string'&&trRaw.sql)||((derivedSchema&&nkSchemaExport.schemaSqlOf(derivedSchema,dialect))||'')
      out.push(heading(rt('Relational Schema & FKs','Schema relazionale e FK','关系模式与外键'))+diagramSvg+blocks.join(''))
      if(sqlText.trim()){
        out.push(heading('SQL DDL')+pre(sqlText))
      }
      return out.join('')
    }

    if(key==='noer'){
      const noerModel=(get('noer') as {model?:{name?:string,collections?:NoerCollection[]}}|null)?.model
      const cols=Array.isArray(noerModel?.collections)?noerModel!.collections:[]
      if(!cols.length)return ''
      const colById=new Map(cols.map(c=>[c.id,c.name]))
      const keyTypes=new Map(cols.map(c=>[c.id,(c.fields.find(f=>f.name==='_id')??c.fields.find(f=>f.key))?.type||'objectId']))
      const diagramSvg=exportNoerSvg({name:noerModel?.name||'NoSQL Model',collections:cols})
      const blocks:string[]=['<p>'+esc(rt('Collections','Collezioni','集合'))+' · '+cols.length+'</p>',diagramSvg]
      const allNotes:string[]=[]
      for(const c of cols){
        const rows:unknown[][]=[]
        const walk=(items:NoerField[],prefix:string,depth:number)=>{
          if(depth>32)return
          for(const f of items){
            const path=prefix?prefix+'.'+f.name:f.name
            const typeStr=f.type==='array'
              ?(f.itemType==='ref'?'array<ref → '+(colById.get(f.ref||'')||'?')+'>':'array<'+(f.itemType||'mixed')+'>')
              :f.type==='ref'?'ref → '+(colById.get(f.ref||'')||'?'):f.type
            const flags=[f.key?'PK':'',f.required?'REQ':'',f.unique?'UNIQ':'',f.nullable?'NULL':''].filter(Boolean).join(', ')||'—'
            rows.push([path,typeStr,flags,summarizeConstraints(f)])
            if(f.children?.length)walk(f.children,path+(f.type==='array'?'[]':''),depth+1)
          }
        }
        walk(c.fields||[],'',0)
        blocks.push('<h3>'+esc(c.name)+'</h3>'+htmlTable([
          rt('Field Path','Percorso campo','字段路径'),
          rt('Type','Tipo','类型'),
          rt('Flags','Vincoli base','标记'),
          rt('Constraints & Metadata','Vincoli e metadati','详细约束')
        ],rows,rt))
        try{
          const {notes}=documentSchemaWithNotes(c.fields||[],false,keyTypes,c.name)
          allNotes.push(...notes)
        }catch{/* invalid ref/field surfaced in Model Checks */}
      }
      if(allNotes.length){
        blocks.push('<h3>'+esc(rt('Document Schema Notes','Note sullo schema documentale','文档模式设计说明'))+'</h3>'+pre(allNotes.join('\n')))
      }
      return heading(rt('NoSQL Document Model (noER)','Modello documentale (noER)','NoSQL 文档模型 (noER)'))+blocks.join('')
    }

    if(key==='ra'&&DDB.sqlUnlocked()){
      const raModel=(get('ra') as {model?:{name?:string,root?:Expression}}|null)?.model
      const root=raModel?.root
      if(!root||root.kind==='slot')return ''
      const diagramSvg=exportRaSvg(root,raModel?.name||'Query Tree')
      const unicodeExpr=formatAlgebra(root,'unicode')
      const asciiExpr=formatAlgebra(root,'ascii')
      const latexExpr=formatAlgebra(root,'latex')
      const outCols=inferSchema(root)
      const blocks=[
        diagramSvg,
        '<p><strong>'+esc(rt('Unicode','Unicode','标准符号'))+'</strong></p>'+pre(unicodeExpr),
        '<p><strong>ASCII</strong></p>'+pre(asciiExpr),
        '<p><strong>LaTeX</strong></p>'+pre(latexExpr)
      ]
      if(outCols?.length){
        blocks.push('<p><strong>'+esc(rt('Output Schema','Schema di uscita','输出模式'))+':</strong> '
          +esc(outCols.map(c=>c.src?c.src+'.'+c.name:c.name).join(', '))+'</p>')
      }
      return heading(rt('Relational Algebra (designQT)','Algebra relazionale (designQT)','关系代数表达式 (designQT)'))+blocks.join('')
    }

    if(key==='checks'){
      const checkLines:string[]=[]
      let errCount=0,warnCount=0
      if(m){
        const erChecks=ERSCHEMA.checks(m)
        for(const x of erChecks){
          const lv=x.level||'info'
          if(lv==='err')errCount++
          else if(lv==='warn')warnCount++
          checkLines.push('[designER · '+lv.toUpperCase()+'] '+translate(x.msg||x.text||x.message||''))
        }
      }
      const trRaw=get('translater') as {tables?:TrTable[]}|null
      if(Array.isArray(trRaw?.tables)&&trRaw!.tables.length){
        const fkErrs=checkReferences(trRaw!.tables,rt)
        errCount+=fkErrs.length
        for(const msg of fkErrs)checkLines.push('[translatER · FK] '+msg)
      }
      const allData={er:get('er'),translater:get('translater'),noer:get('noer'),ra:get('ra')}
      const dictIssues=designIndex(allData,rt).filter(r=>r.issues.length)
      for(const r of dictIssues){
        warnCount+=r.issues.length
        checkLines.push('['+titles[r.tool]+' · '+r.path+'] '+r.issues.join('; '))
      }
      const summary='<p>'+esc(rt('Errors','Errori','错误'))+' · '+errCount+' &nbsp; '
        +esc(rt('Warnings','Avvisi','警告'))+' · '+warnCount+'</p>'
      return heading(rt('Model Check Summary','Riepilogo controlli','模型检查汇总'))+summary+pre(checkLines.join('\n')||'✓')
    }

    return ''
  }

  return {
    extras:(m,rt,secArg)=>{
      const sections:ReportSections={...defaultSections,...(secArg||{})}
      let num=sections.er&&m?2:1
      const nextNum=()=>num++
      const keys:Exclude<ReportSectionKey,'er'>[]=['isa','relational','noer','ra','checks']
      return keys.map(k=>sections[k]?renderSection(k,m,rt,nextNum):'').filter(Boolean).join('')
    },
    sectionHtml:(key,m,rt,nextNum)=>renderSection(key,m,rt,nextNum),
    latexData:(m,rt):ReportLatexExtras=>{
      const data:ReportLatexExtras={}
      if(DDB.sqlUnlocked()){
        const trRaw=get('translater') as {tables?:TrTable[],sql?:string,dialect?:string,model?:Model}|null
        const dialect=typeof trRaw?.dialect==='string'&&trRaw.dialect.trim()?trRaw.dialect.trim():'PostgreSQL'
        const manualTables=Array.isArray(trRaw?.tables)&&trRaw!.tables.length?trRaw!.tables:null
        const derivedSchema=m?ERSCHEMA.build(m):null
        if(manualTables){
          data.tables=manualTables
          data.sql=nkSchemaExport.ddlOf(manualTables,m?.name||'schema',dialect,trRaw?.model?.domains?.length?trRaw.model.domains:m?.domains)
        }else if(derivedSchema){
          data.tables=derivedToFullTables(derivedSchema)
          data.sql=(typeof trRaw?.sql==='string'&&trRaw.sql)||nkSchemaExport.schemaSqlOf(derivedSchema,dialect)||''
        }
        const sqlCode=get('sql')?.code
        if(typeof sqlCode==='string'&&sqlCode.trim())data.sqlNotes=sqlCode.trim()

        const raModel=(get('ra') as {model?:{name?:string,root?:Expression}}|null)?.model
        const root=raModel?.root
        if(root&&root.kind!=='slot'){
          data.raUnicode=formatAlgebra(root,'unicode')
          data.raLatex=formatAlgebra(root,'latex')
          const outCols=inferSchema(root)
          if(outCols?.length)data.raOutputCols=outCols.map(c=>c.src?c.src+'.'+c.name:c.name)
        }
      }

      const noerModel=(get('noer') as {model?:{name?:string,collections?:NoerCollection[]}}|null)?.model
      const cols=Array.isArray(noerModel?.collections)?noerModel!.collections:[]
      if(cols.length){
        const colById=new Map(cols.map(c=>[c.id,c.name]))
        const list:ReportLatexCollection[]=[]
        for(const c of cols){
          const fields:{path:string,type:string,flags:string,constraints:string}[]=[]
          const walk=(items:NoerField[],prefix:string,depth:number)=>{
            if(depth>32)return
            for(const f of items){
              const path=prefix?prefix+'.'+f.name:f.name
              const typeStr=f.type==='array'
                ?(f.itemType==='ref'?'array<ref -> '+(colById.get(f.ref||'')||'?')+'>':'array<'+(f.itemType||'mixed')+'>')
                :f.type==='ref'?'ref -> '+(colById.get(f.ref||'')||'?'):f.type
              const flags=[f.key?'PK':'',f.required?'REQ':'',f.unique?'UNIQ':'',f.nullable?'NULL':''].filter(Boolean).join(', ')||'--'
              fields.push({path,type:typeStr,flags,constraints:summarizeConstraints(f)})
              if(f.children?.length)walk(f.children,path+(f.type==='array'?'[]':''),depth+1)
            }
          }
          walk(c.fields||[],'',0)
          list.push({name:c.name,fields})
        }
        data.noerCollections=list
      }

      const checks:string[]=[]
      if(m){
        for(const x of ERSCHEMA.checks(m)){
          checks.push('[designER · '+(x.level||'info').toUpperCase()+'] '+translate(x.msg||x.text||x.message||''))
        }
      }
      const trRaw=get('translater') as {tables?:TrTable[]}|null
      if(Array.isArray(trRaw?.tables)&&trRaw!.tables.length){
        for(const msg of checkReferences(trRaw!.tables,rt))checks.push('[translatER · FK] '+msg)
      }
      const allData={er:get('er'),translater:get('translater'),noer:get('noer'),ra:get('ra')}
      for(const r of designIndex(allData,rt).filter(row=>row.issues.length)){
        checks.push('['+titles[r.tool]+' · '+r.path+'] '+r.issues.join('; '))
      }
      data.checks=checks
      return data
    },
    sql:()=>{
      const code=get('sql')?.code
      return typeof code==='string'&&code.trim()?pre(code):''
    }
  }
}
