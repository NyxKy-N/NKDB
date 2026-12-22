import {defaultSections,type ReportHooks,type Model,type ReportSections} from './report'
import {fields as flattenFields} from './field-tree'
import {documentSchemaWithNotes,type Collection as NoerCollection,type Field as NoerField} from './noer-schema'
import {formatAlgebra} from './algebra-text'
import {inferSchema,type Expression} from './algebra-engine'
import {designIndex,titles} from './design-index'
import {checkReferences} from './tr-reference'
import type {Translate} from './projects'

type Column={name:string,type?:string,nn?:boolean,uniq?:boolean,pk?:boolean,fkGroup?:string,
  fk?:{table:string,group?:string,column:string}}
declare const nkSchemaExport:{schemaSqlOf:(schema:Schema)=>string,ddlOf:(tables:unknown[],name:string)=>string}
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
  const nameOf=(id:string)=>table.attrs.find(a=>a.id===id)?.name||'?'
  const lines=deps.map(d=>d.left.map(nameOf).join(', ')+' → '+d.right.map(nameOf).join(', '))
  const attrs=table.attrs.map(a=>a.id)
  if(attrs.length>16){
    return {lines,keys:[] as string[],normal:rt('Too many columns (>16) for automatic NF check','Troppe colonne (>16) per la verifica FN','字段超过 16 个，跳过自动范式计算'),atomic:!!table.atomic}
  }
  const idxOf=new Map(attrs.map((id,i)=>[id,i]))
  const allMask=(1<<attrs.length)-1
  const bitFds=deps.map(d=>{
    let l=0,r=0
    for(const id of d.left){const i=idxOf.get(id);if(i!=null)l|=1<<i}
    for(const id of d.right){const i=idxOf.get(id);if(i!=null)r|=1<<i}
    return {l,r}
  }).filter(f=>f.l&&f.r)
  const closure=(mask:number)=>{
    let cur=mask,changed=true
    while(changed){
      changed=false
      for(const fd of bitFds){
        if((cur&fd.l)===fd.l&&(cur&fd.r)!==fd.r){cur|=fd.r;changed=true}
      }
    }
    return cur
  }
  // Bounded candidate key search (up to 16 attrs, early pruning).
  const candidateMasks:number[]=[]
  const maxStates=40000
  let visited=0
  const queue:number[]=[0]
  const seen=new Set<number>([0])
  while(queue.length&&visited<maxStates){
    const m=queue.shift()!
    visited++
    if(candidateMasks.some(k=>(m&k)===k))continue
    if(closure(m)===allMask){candidateMasks.push(m);continue}
    const lastBit=m?31-Math.clz32(m):-1
    for(let i=lastBit+1;i<attrs.length;i++){
      const next=m|(1<<i)
      if(!seen.has(next)){seen.add(next);queue.push(next)}
    }
  }
  let primeMask=0
  for(const k of candidateMasks)primeMask|=k
  const maskNames=(m:number)=>attrs.filter((_,i)=>(m&(1<<i))!==0).map(nameOf).join(', ')
  let normal='BCNF'
  if(!table.atomic){
    normal=rt('Unconfirmed 1NF (atomic values unchecked)','1FN non confermata (valori atomici non spuntati)','未确认原子值（1NF 前提未勾选）')
  }else if(candidateMasks.length){
    let hasPartial=false,hasTransitive=false,hasNonSuperBcnf=false
    for(const fd of bitFds){
      const rhs=fd.r&~fd.l
      if(!rhs)continue
      const isSuper=closure(fd.l)===allMask
      if(!isSuper){
        hasNonSuperBcnf=true
        const nonPrimeRhs=rhs&~primeMask
        if(nonPrimeRhs){
          const partial=candidateMasks.some(k=>(fd.l&k)===fd.l&&fd.l!==k)
          if(partial)hasPartial=true
          else hasTransitive=true
        }
      }
    }
    normal=hasPartial?'1NF':hasTransitive?'2NF':hasNonSuperBcnf?'3NF':'BCNF'
  }
  return {lines,keys:candidateMasks.map(maskNames),normal,atomic:!!table.atomic}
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

export function reportExtras(get:(key:string)=>Record<string,unknown>,pre:(v:string)=>string):Pick<ReportHooks,'extras'|'sql'>{
  return {
    extras:(m,rt,secArg)=>{
      const sections:ReportSections={...defaultSections,...(secArg||{})}
      const out:string[]=[]
      let num=sections.er&&m?2:1
      const heading=(title:string)=>'<h2>'+String(num++).padStart(2,'0')+' / '+esc(title)+'</h2>'

      // 1. ISA Strategy & Semantic Constraints
      if(sections.isa&&m){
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
        if(blocks.length){
          out.push(heading(rt('ISA Strategy & Semantic Constraints','Strategia ISA e vincoli semantici','ISA 策略与语义约束'))+blocks.join(''))
        }
      }

      // 2. Relational Schema + FKs + FD/Normalization Summary + SQL
      if(sections.relational&&DDB.sqlUnlocked()){
        const trRaw=get('translater') as {tables?:TrTable[],sql?:string}|null
        const manualTables=Array.isArray(trRaw?.tables)&&trRaw!.tables.length?trRaw!.tables:null
        const derivedSchema=m?ERSCHEMA.build(m):null
        if(manualTables||derivedSchema){
          const blocks:string[]=[]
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
            ?nkSchemaExport.ddlOf(manualTables,m?.name||'schema')
            :(typeof trRaw?.sql==='string'&&trRaw.sql)||((derivedSchema&&nkSchemaExport.schemaSqlOf(derivedSchema))||'')
          out.push(heading(rt('Relational Schema & FKs','Schema relazionale e FK','关系模式与外键'))+blocks.join(''))
          if(sqlText.trim()){
            out.push(heading('SQL DDL')+pre(sqlText))
          }
        }
      }

      // 3. NoSQL Document Model (noER)
      if(sections.noer){
        const noerModel=(get('noer') as {model?:{name?:string,collections?:NoerCollection[]}}|null)?.model
        const cols=Array.isArray(noerModel?.collections)?noerModel!.collections:[]
        if(cols.length){
          const colById=new Map(cols.map(c=>[c.id,c.name]))
          const keyTypes=new Map(cols.map(c=>[c.id,(c.fields.find(f=>f.name==='_id')??c.fields.find(f=>f.key))?.type||'objectId']))
          const blocks:string[]=['<p>'+esc(rt('Collections','Collezioni','集合'))+' · '+cols.length+'</p>']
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
          out.push(heading(rt('NoSQL Document Model (noER)','Modello documentale (noER)','NoSQL 文档模型 (noER)'))+blocks.join(''))
        }
      }

      // 4. Relational Algebra Expressions (designQT)
      if(sections.ra&&DDB.sqlUnlocked()){
        const raModel=(get('ra') as {model?:{name?:string,root?:Expression}}|null)?.model
        const root=raModel?.root
        if(root&&root.kind!=='slot'){
          const unicodeExpr=formatAlgebra(root,'unicode')
          const asciiExpr=formatAlgebra(root,'ascii')
          const latexExpr=formatAlgebra(root,'latex')
          const outCols=inferSchema(root)
          const blocks=[
            '<p><strong>'+esc(rt('Unicode','Unicode','标准符号'))+'</strong></p>'+pre(unicodeExpr),
            '<p><strong>ASCII</strong></p>'+pre(asciiExpr),
            '<p><strong>LaTeX</strong></p>'+pre(latexExpr)
          ]
          if(outCols?.length){
            blocks.push('<p><strong>'+esc(rt('Output Schema','Schema di uscita','输出模式'))+':</strong> '
              +esc(outCols.map(c=>c.src?c.src+'.'+c.name:c.name).join(', '))+'</p>')
          }
          out.push(heading(rt('Relational Algebra (designQT)','Algebra relazionale (designQT)','关系代数表达式 (designQT)'))+blocks.join(''))
        }
      }

      // 5. Model Check Summary (ER + FK + Cross-Model Dictionary)
      if(sections.checks){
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
        out.push(heading(rt('Model Check Summary','Riepilogo controlli','模型检查汇总'))
          +summary+pre(checkLines.join('\n')||'✓'))
      }

      return out.join('')
    },
    sql:()=>{
      const code=get('sql')?.code
      return typeof code==='string'&&code.trim()?pre(code):''
    }
  }
}
