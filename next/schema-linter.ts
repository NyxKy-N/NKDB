import {primaryFields} from './reference-model'
import type {Translate} from './projects'
import {designIndex,renameFields,type Item,type Row} from './design-index'
import type {Field as NoerField} from './noer-schema'

export const SQL_RESERVED_WORDS:ReadonlySet<string>=/*#__PURE__*/new Set(
  'SELECT INSERT UPDATE DELETE CREATE DROP ALTER FROM JOIN TABLE INDEX GROUP ORDER BY WHERE INTO VALUES PRIMARY KEY FOREIGN REFERENCES UNIQUE NOT NULL AND OR VIEW AS HAVING ON UNION DEFAULT LIMIT CHECK CONSTRAINT CASE WHEN THEN ELSE END IN IS LIKE BETWEEN EXISTS DISTINCT ALL ANY SOME INNER OUTER LEFT RIGHT CROSS FULL SET GRANT REVOKE TRIGGER SCHEMA DATABASE COLUMN ADD RENAME TO DESC ASC OFFSET FETCH TRUE FALSE WITH RECURSIVE WINDOW OVER PARTITION BEGIN COMMIT ROLLBACK TRANSACTION USER CAST COALESCE NULLIF'.split(' ')
)

export function isSqlReservedWord(name:string):boolean{
  return SQL_RESERVED_WORDS.has(String(name||'').trim().toUpperCase())
}

export function isSimpleSqlIdentifier(name:string):boolean{
  return /^[\p{L}_][\p{L}\p{N}_]*$/u.test(String(name||''))
}

export type NamingStyle='any'|'snake_case'|'UPPER_SNAKE_CASE'|'camelCase'|'PascalCase'
export type PluralityRule='any'|'plural'|'singular'

export type LintConfig={
  namingStyle:NamingStyle
  tableNamingStyle?:NamingStyle
  columnNamingStyle?:NamingStyle
  tablePlurality:PluralityRule
  fkNamingTemplate:string
  indexNamingTemplate:string
  minCommentCoverage:number
  requirePrimaryKey:boolean
  requireFkIndex:boolean
  requireNoerId:boolean
  maxNestingDepth:number
  checkReservedWords:boolean
  disabledRules:string[]
}

export type LintSeverity='error'|'warning'|'info'
export type LintTool='er'|'translater'|'noer'|'project'

export type LintIssue={
  id:string
  rule:string
  severity:LintSeverity
  tool:LintTool
  path:string
  targetId?:string
  ownerId?:string
  message:string
  fixId?:string
}

export type LintFix={
  id:string
  rule:string
  tool:'er'|'translater'|'noer'
  kind:'rename-object'|'rename-field'|'rename-fk'|'rename-index'|'add-fk-index'|'add-noer-id'
  targetId:string
  ownerId?:string
  fkIndex?:number
  indexPos?:number
  columns?:string[]
  columnIds?:string[]
  path:string
  before:string
  after:string
  description:string
  safe:boolean
  blockedReason?:string
}

export type LintReport={
  issues:LintIssue[]
  stats:{
    errors:number
    warnings:number
    infos:number
    commentCoverage:number
    documentedItems:number
    totalItems:number
  }
  fixes:LintFix[]
}

const VALID_STYLES=/*#__PURE__*/new Set<NamingStyle>(['any','snake_case','UPPER_SNAKE_CASE','camelCase','PascalCase'])
const VALID_PLURALITY=/*#__PURE__*/new Set<PluralityRule>(['any','plural','singular'])

export function defaultLintConfig():LintConfig{
  return {
    namingStyle:'any',
    tablePlurality:'any',
    fkNamingTemplate:'',
    indexNamingTemplate:'',
    minCommentCoverage:0,
    requirePrimaryKey:true,
    requireFkIndex:true,
    requireNoerId:true,
    maxNestingDepth:4,
    checkReservedWords:true,
    disabledRules:[]
  }
}

export function normalizeLintConfig(raw:unknown):LintConfig{
  const base=defaultLintConfig()
  if(!raw||typeof raw!=='object')return base
  const src=raw as Record<string,unknown>
  const style=(v:unknown,fallback:NamingStyle)=>typeof v==='string'&&VALID_STYLES.has(v as NamingStyle)?(v as NamingStyle):fallback
  const namingStyle=style(src.namingStyle,base.namingStyle)
  const tableNamingStyle=typeof src.tableNamingStyle==='string'&&VALID_STYLES.has(src.tableNamingStyle as NamingStyle)?(src.tableNamingStyle as NamingStyle):undefined
  const columnNamingStyle=typeof src.columnNamingStyle==='string'&&VALID_STYLES.has(src.columnNamingStyle as NamingStyle)?(src.columnNamingStyle as NamingStyle):undefined
  const tablePlurality=typeof src.tablePlurality==='string'&&VALID_PLURALITY.has(src.tablePlurality as PluralityRule)?(src.tablePlurality as PluralityRule):base.tablePlurality
  const minCov=Number(src.minCommentCoverage)
  const maxDepth=Number(src.maxNestingDepth)
  return {
    namingStyle,
    ...(tableNamingStyle?{tableNamingStyle}:{}),
    ...(columnNamingStyle?{columnNamingStyle}:{}),
    tablePlurality,
    fkNamingTemplate:typeof src.fkNamingTemplate==='string'?src.fkNamingTemplate.trim().slice(0,120):base.fkNamingTemplate,
    indexNamingTemplate:typeof src.indexNamingTemplate==='string'?src.indexNamingTemplate.trim().slice(0,120):base.indexNamingTemplate,
    minCommentCoverage:Number.isFinite(minCov)?Math.max(0,Math.min(100,Math.round(minCov))):base.minCommentCoverage,
    requirePrimaryKey:typeof src.requirePrimaryKey==='boolean'?src.requirePrimaryKey:base.requirePrimaryKey,
    requireFkIndex:typeof src.requireFkIndex==='boolean'?src.requireFkIndex:base.requireFkIndex,
    requireNoerId:typeof src.requireNoerId==='boolean'?src.requireNoerId:base.requireNoerId,
    maxNestingDepth:Number.isFinite(maxDepth)?Math.max(1,Math.min(32,Math.round(maxDepth))):base.maxNestingDepth,
    checkReservedWords:typeof src.checkReservedWords==='boolean'?src.checkReservedWords:base.checkReservedWords,
    disabledRules:Array.isArray(src.disabledRules)?[...new Set(src.disabledRules.filter((x):x is string=>typeof x==='string'&&x.trim().length>0))]:[]
  }
}

/* ---------------- Naming & Plurality Helpers ---------------- */
function splitWords(raw:string):string[]{
  const trimmed=raw.trim()
  if(!trimmed)return []
  // Split camelCase, PascalCase, acronyms (e.g. userID -> user, ID; XMLParser -> XML, Parser), underscores, spaces, hyphens
  const spaced=trimmed
    .replace(/([a-z0-9])([A-Z])/g,'$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g,'$1 $2')
    .replace(/[_\-\s]+/g,' ')
    .trim()
  return spaced.split(' ').filter(Boolean)
}

export function matchesNamingStyle(name:string,style:NamingStyle):boolean{
  if(style==='any')return true
  const s=name.trim()
  if(!s||/[^\x00-\x7F]/.test(s))return true
  if(style==='UPPER_SNAKE_CASE')return /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/.test(s)
  if(style==='snake_case')return /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(s)
  if(style==='camelCase')return /^[a-z][a-zA-Z0-9]*$/.test(s)
  if(style==='PascalCase')return /^[A-Z][a-zA-Z0-9]*$/.test(s)
  return true
}

export function convertNamingStyle(name:string,style:NamingStyle):string{
  if(style==='any'||/[^\x00-\x7F]/.test(name))return name
  const words=splitWords(name).map(w=>w.replace(/[^a-zA-Z0-9]/g,'')).filter(Boolean)
  if(!words.length)return name
  if(style==='UPPER_SNAKE_CASE')return words.map(w=>w.toUpperCase()).join('_')
  if(style==='snake_case')return words.map(w=>w.toLowerCase()).join('_')
  if(style==='camelCase'){
    return words.map((w,i)=>i===0?w.toLowerCase():w[0].toUpperCase()+w.slice(1).toLowerCase()).join('')
  }
  if(style==='PascalCase'){
    return words.map(w=>w[0].toUpperCase()+w.slice(1).toLowerCase()).join('')
  }
  return name
}

const IRREGULAR_PLURALS=/*#__PURE__*/new Set(['people','children','men','women','data','media','criteria','phenomena','indices','matrices','vertices','alumni','feet','teeth','mice','geese'])
const SINGULAR_ENDING_S=/*#__PURE__*/new Set(['status','address','class','bus','news','alias','campus','analysis','basis','axis','series','species','lens','bonus','focus','process','access','progress','success','business','glass','grass','pass','mass','loss','cross','boss','canvas','atlas','plus','minus','virus','focus','census','consensus','status','goods'])

function isLikelyPluralWord(word:string):boolean{
  const w=word.toLowerCase()
  if(w.length<=2)return false
  if(IRREGULAR_PLURALS.has(w))return true
  if(SINGULAR_ENDING_S.has(w))return false
  if(w.endsWith('ss')||w.endsWith('us')||w.endsWith('is')||w.endsWith('ous'))return false
  if(w.endsWith('ies')&&w.length>3)return true
  if(w.endsWith('ses')||w.endsWith('xes')||w.endsWith('zes')||w.endsWith('ches')||w.endsWith('shes'))return true
  if(w.endsWith('s'))return true
  return false
}

export function matchesPlurality(name:string,rule:PluralityRule):boolean{
  if(rule==='any')return true
  const words=splitWords(name)
  if(!words.length)return true
  const last=words[words.length-1]
  if(!/^[A-Za-z]+$/.test(last))return true
  const plural=isLikelyPluralWord(last)
  return rule==='plural'?plural:!plural
}

function renderTemplate(template:string,vars:Record<string,string>):string{
  return template.replace(/\{(table|col|cols|refTable|refCol|refCols)\}/g,(_,k:string)=>vars[k]??'')
}

function isPrefixMatch(prefix:readonly string[],full:readonly string[]):boolean{
  if(!prefix.length||prefix.length>full.length)return false
  for(let i=0;i<prefix.length;i++){
    if(prefix[i].toLowerCase()!==full[i].toLowerCase())return false
  }
  return true
}

function sanitizeIdentPart(s:string):string{
  const words=splitWords(s).map(w=>w.replace(/[^a-zA-Z0-9]/g,'').toLowerCase()).filter(Boolean)
  return words.length?words.join('_'):(s.trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'')||'x')
}

type ProjectData={
  er?:{model?:{
    entities?:Array<{id:string,name:string,weak?:boolean,description?:string,attributes?:Array<Item&{key?:boolean,children?:Item[]}>,candidateKeys?:{members:string[]}[],fks?:{inPk?:boolean|null}[]}>
    relationships?:Array<{id:string,name:string,description?:string,attributes?:Item[]}>
  }}
  translater?:{tables?:Array<Item&{
    attrs?:Array<Item&{pk?:boolean,fk?:boolean,_uniq?:boolean,_fkGroup?:string,_fk?:{table:string,column:string,tableId?:string,columnId?:string,group?:string,name?:string},_comment?:string}>
    _indexes?:Array<{name?:string,columns:string[],unique?:boolean,where?:string}>
    _uniqueGroups?:string[][]
    foreignKeys?:Array<{id?:string,name?:string,columns:string[],columnIds?:string[],refTable:string,refTableId?:string,refColumns:string[],refColumnIds?:string[]}>
    _comment?:string
  }>}
  noer?:{model?:{collections?:Array<{id:string,name:string,description?:string,fields?:NoerField[]}>}}
  lintConfig?:Partial<LintConfig>
}

function hasAnyKeyAttr(attrs:readonly Item[]|undefined):boolean{
  if(!Array.isArray(attrs))return false
  for(const a of attrs){
    if(a.key)return true
    if(a.children?.length&&hasAnyKeyAttr(a.children))return true
  }
  return false
}

export function lintProject(raw:unknown,rawConfig:Partial<LintConfig>|undefined,t:Translate):LintReport{
  const data=(raw&&typeof raw==='object'?raw:{}) as ProjectData
  const cfg=normalizeLintConfig(rawConfig)
  const disabled=new Set(cfg.disabledRules)
  const ruleOn=(r:string)=>!disabled.has(r)
  const issues:LintIssue[]=[]
  const fixes:LintFix[]=[]
  let issueSeq=0,fixSeq=0
  const nextIssueId=()=>'lint-'+(++issueSeq)
  const nextFixId=()=>'fix-'+(++fixSeq)

  const objStyle=cfg.tableNamingStyle??cfg.namingStyle
  const colStyle=cfg.columnNamingStyle??cfg.namingStyle

  let totalItems=0
  let documentedItems=0
  const countDoc=(desc:unknown)=>{
    totalItems++
    if(typeof desc==='string'&&desc.trim().length>0)documentedItems++
  }

  const pushIssue=(item:Omit<LintIssue,'id'>)=>{
    issues.push({id:nextIssueId(),...item})
  }

  function checkNamingAndReserved(
    tool:'er'|'translater'|'noer',
    kind:'object'|'field',
    target:{id?:string,name:string},
    scope:{id?:string,name:string}[],
    path:string,
    ownerId?:string
  ){
    const name=String(target.name||'').trim()
    if(!name)return
    if(tool==='noer'&&kind==='field'&&name==='_id')return

    if(cfg.checkReservedWords&&ruleOn('reserved-word')&&isSqlReservedWord(name)){
      pushIssue({
        rule:'reserved-word',
        severity:'warning',
        tool,
        path,
        targetId:target.id,
        ownerId,
        message:name+' · '+t('Uses a SQL reserved keyword','Usa una parola chiave SQL riservata','使用了 SQL 保留关键字')
      })
    }

    const style=kind==='object'?objStyle:colStyle
    const rule=kind==='object'?'naming-object':'naming-field'
    if(style!=='any'&&ruleOn(rule)&&!matchesNamingStyle(name,style)){
      const suggested=convertNamingStyle(name,style)
      let fixId:string|undefined
      if(suggested&&suggested!==name&&target.id){
        const collides=scope.some(s=>s!==target&&String(s.name||'').trim().toLowerCase()===suggested.toLowerCase())
        const fid=nextFixId()
        fixes.push({
          id:fid,
          rule,
          tool,
          kind:kind==='object'?'rename-object':'rename-field',
          targetId:target.id,
          ownerId,
          path,
          before:name,
          after:suggested,
          description:path+': '+name+' → '+suggested,
          safe:!collides&&matchesNamingStyle(suggested,style),
          ...(collides?{blockedReason:t('Target name collides with sibling in scope','Il nome proposto entra in conflitto nello stesso ambito','目标名称与同级项冲突')}:{})
        })
        if(!collides)fixId=fid
      }
      pushIssue({
        rule,
        severity:'warning',
        tool,
        path,
        targetId:target.id,
        ownerId,
        fixId,
        message:name+' · '+t('Does not match naming style','Non rispetta lo stile di denominazione','不符合命名规范')+' ('+style+')'
      })
    }

    if(kind==='object'&&cfg.tablePlurality!=='any'&&ruleOn('table-plurality')&&!matchesPlurality(name,cfg.tablePlurality)){
      pushIssue({
        rule:'table-plurality',
        severity:'info',
        tool,
        path,
        targetId:target.id,
        message:name+' · '+t('Expected '+cfg.tablePlurality+' name','Atteso nome '+cfg.tablePlurality,'建议使用'+(cfg.tablePlurality==='plural'?'复数':'单数')+'表名/实体名')
      })
    }
  }

  // 1. designER checks
  const entities=Array.isArray(data.er?.model?.entities)?data.er!.model!.entities!:[]
  const rels=Array.isArray(data.er?.model?.relationships)?data.er!.model!.relationships!:[]
  for(const e of entities){
    countDoc(e.description)
    checkNamingAndReserved('er','object',e,entities,e.name)
    const attrs=Array.isArray(e.attributes)?e.attributes:[]
    if(cfg.requirePrimaryKey&&ruleOn('require-pk')&&!e.weak){
      const hasKey=hasAnyKeyAttr(attrs)||(e.candidateKeys?.some(k=>k.members?.length>0))||(e.fks?.some(f=>f.inPk===true))
      if(!hasKey){
        pushIssue({
          rule:'require-pk',
          severity:'error',
          tool:'er',
          path:e.name,
          targetId:e.id,
          message:t('Strong entity has no primary key attribute','Entità forte senza attributo chiave primaria','强实体缺少主键属性')
        })
      }
    }
    const walkErAttrs=(list:Item[],prefix:string)=>{
      for(const a of list){
        const p=prefix+' / '+a.name
        countDoc(a.description)
        checkNamingAndReserved('er','field',a,list,p,e.id)
        if(a.children?.length)walkErAttrs(a.children,p)
      }
    }
    walkErAttrs(attrs,e.name)
  }
  for(const r of rels){
    countDoc(r.description)
    if(cfg.checkReservedWords&&ruleOn('reserved-word')&&isSqlReservedWord(r.name)){
      pushIssue({
        rule:'reserved-word',severity:'warning',tool:'er',path:r.name,targetId:r.id,
        message:r.name+' · '+t('Uses a SQL reserved keyword','Usa una parola chiave SQL riservata','使用了 SQL 保留关键字')
      })
    }
    const attrs=Array.isArray(r.attributes)?r.attributes:[]
    for(const a of attrs){
      countDoc(a.description)
      checkNamingAndReserved('er','field',a,attrs,r.name+' / '+a.name,r.id)
    }
  }

  // 2. translatER checks
  const tables=Array.isArray(data.translater?.tables)?data.translater!.tables!:[]
  for(const tbl of tables){
    countDoc(tbl._comment)
    checkNamingAndReserved('translater','object',tbl,tables,tbl.name)
    const attrs=Array.isArray(tbl.attrs)?tbl.attrs:[]
    const pkCols=primaryFields(attrs).map(a=>a.name)
    if(cfg.requirePrimaryKey&&ruleOn('require-pk')&&!pkCols.length){
      pushIssue({
        rule:'require-pk',
        severity:'error',
        tool:'translater',
        path:tbl.name,
        targetId:tbl.id,
        message:t('Table has no primary key column','Tabella senza chiave primaria','数据表缺少主键列')
      })
    }
    for(const col of attrs){
      countDoc(col._comment)
      checkNamingAndReserved('translater','field',col,attrs,tbl.name+' / '+col.name,tbl.id)
    }

    const indexes=Array.isArray(tbl._indexes)?tbl._indexes:[]
    const uniqueGroups=Array.isArray(tbl._uniqueGroups)?tbl._uniqueGroups:[]
    const isCoveredByIndex=(cols:string[]):boolean=>{
      if(!cols.length)return true
      if(isPrefixMatch(cols,pkCols))return true
      if(cols.length===1){
        const c=attrs.find(a=>a.name.toLowerCase()===cols[0].toLowerCase())
        if(c?._uniq)return true
      }
      if(indexes.some(ix=>!(ix.where&&ix.where.trim())&&isPrefixMatch(cols,ix.columns||[])))return true
      if(uniqueGroups.some(g=>isPrefixMatch(cols,g)))return true
      return false
    }

    // Collect FK column groups (column-level _fk + table-level foreignKeys[])
    const checkedFkColSets=new Set<string>()
    const fkGroups=new Map<string|Item,typeof attrs>()
    for(const a of attrs){
      if(a.fk&&a._fk){
        const k=a._fkGroup||a._fk.group||a
        if(!fkGroups.has(k))fkGroups.set(k,[])
        fkGroups.get(k)!.push(a)
      }
    }
    for(const groupCols of fkGroups.values()){
      const colNames=groupCols.map(c=>c.name)
      const sig=colNames.map(c=>c.toLowerCase()).join(',')
      checkedFkColSets.add(sig)
      const firstFk=groupCols[0]._fk!
      if(cfg.requireFkIndex&&ruleOn('require-fk-index')&&!isCoveredByIndex(colNames)){
        const idxName=cfg.indexNamingTemplate
          ?renderTemplate(cfg.indexNamingTemplate,{
            table:sanitizeIdentPart(tbl.name),
            col:sanitizeIdentPart(colNames[0]),
            cols:colNames.map(sanitizeIdentPart).join('_')
          })
          :'idx_'+sanitizeIdentPart(tbl.name)+'_'+colNames.map(sanitizeIdentPart).join('_')
        const fid=nextFixId()
        fixes.push({
          id:fid,rule:'require-fk-index',tool:'translater',kind:'add-fk-index',
          targetId:tbl.id,columns:colNames,columnIds:groupCols.map(c=>c.id),path:tbl.name+' ('+colNames.join(', ')+')',
          before:'',after:idxName,
          description:t('Add index on FK columns','Aggiungi indice sulle colonne FK','为外键列添加索引')+': '+idxName+' ('+colNames.join(', ')+')',
          safe:true
        })
        pushIssue({
          rule:'require-fk-index',severity:'warning',tool:'translater',
          path:tbl.name+' / '+colNames.join(', '),targetId:groupCols[0].id,ownerId:tbl.id,fixId:fid,
          message:t('Foreign key columns are not indexed','Le colonne della chiave esterna non sono indicizzate','外键列缺少索引，可能影响关联查询与删除性能')
        })
      }
      if(cfg.fkNamingTemplate&&ruleOn('fk-naming')){
        const expected=renderTemplate(cfg.fkNamingTemplate,{
          table:sanitizeIdentPart(tbl.name),
          col:sanitizeIdentPart(colNames[0]),
          cols:colNames.map(sanitizeIdentPart).join('_'),
          refTable:sanitizeIdentPart(firstFk.table||''),
          refCol:sanitizeIdentPart(firstFk.column||''),
          refCols:groupCols.map(c=>sanitizeIdentPart(c._fk?.column||'')).join('_')
        })
        const current=String(firstFk.name||'').trim()
        if(expected&&current!==expected){
          const fid=nextFixId()
          fixes.push({
            id:fid,rule:'fk-naming',tool:'translater',kind:'rename-fk',
            targetId:groupCols[0].id,ownerId:tbl.id,path:tbl.name+' / '+colNames.join(', '),
            before:current||'(unnamed)',after:expected,
            description:tbl.name+' FK → '+expected,safe:true
          })
          pushIssue({
            rule:'fk-naming',severity:'info',tool:'translater',
            path:tbl.name+' / '+colNames.join(', '),targetId:groupCols[0].id,ownerId:tbl.id,fixId:fid,
            message:t('FK name does not match template','Il nome FK non corrisponde al modello','外键约束名不符合模板')+' ('+(current||'—')+' → '+expected+')'
          })
        }
      }
    }

    const tableFks=Array.isArray(tbl.foreignKeys)?tbl.foreignKeys:[]
    tableFks.forEach((tfk,fkIndex)=>{
      const colNames=(tfk.columns||[]).filter(Boolean)
      if(!colNames.length)return
      const sig=colNames.map(c=>c.toLowerCase()).join(',')
      if(cfg.requireFkIndex&&ruleOn('require-fk-index')&&!checkedFkColSets.has(sig)&&!isCoveredByIndex(colNames)){
        checkedFkColSets.add(sig)
        const idxName=cfg.indexNamingTemplate
          ?renderTemplate(cfg.indexNamingTemplate,{
            table:sanitizeIdentPart(tbl.name),
            col:sanitizeIdentPart(colNames[0]),
            cols:colNames.map(sanitizeIdentPart).join('_')
          })
          :'idx_'+sanitizeIdentPart(tbl.name)+'_'+colNames.map(sanitizeIdentPart).join('_')
        const fid=nextFixId()
        fixes.push({
          id:fid,rule:'require-fk-index',tool:'translater',kind:'add-fk-index',
          targetId:tbl.id,columns:colNames,columnIds:Array.isArray(tfk.columnIds)&&tfk.columnIds.length===colNames.length?tfk.columnIds.slice():undefined,path:tbl.name+' ('+colNames.join(', ')+')',
          before:'',after:idxName,
          description:t('Add index on FK columns','Aggiungi indice sulle colonne FK','为外键列添加索引')+': '+idxName+' ('+colNames.join(', ')+')',
          safe:true
        })
        pushIssue({
          rule:'require-fk-index',severity:'warning',tool:'translater',
          path:tbl.name+' / '+colNames.join(', '),targetId:tfk.id||tbl.id,ownerId:tbl.id,fixId:fid,
          message:t('Foreign key columns are not indexed','Le colonne della chiave esterna non sono indicizzate','外键列缺少索引，可能影响关联查询与删除性能')
        })
      }
      if(cfg.fkNamingTemplate&&ruleOn('fk-naming')){
        const expected=renderTemplate(cfg.fkNamingTemplate,{
          table:sanitizeIdentPart(tbl.name),
          col:sanitizeIdentPart(colNames[0]),
          cols:colNames.map(sanitizeIdentPart).join('_'),
          refTable:sanitizeIdentPart(tfk.refTable||''),
          refCol:sanitizeIdentPart(tfk.refColumns?.[0]||''),
          refCols:(tfk.refColumns||[]).map(sanitizeIdentPart).join('_')
        })
        const current=String(tfk.name||'').trim()
        if(expected&&current!==expected){
          const fid=nextFixId()
          fixes.push({
            id:fid,rule:'fk-naming',tool:'translater',kind:'rename-fk',
            targetId:tfk.id||tbl.id,ownerId:tbl.id,fkIndex,path:tbl.name+' ('+colNames.join(', ')+')',
            before:current||'(unnamed)',after:expected,
            description:tbl.name+' FK → '+expected,safe:true
          })
          pushIssue({
            rule:'fk-naming',severity:'info',tool:'translater',
            path:tbl.name+' ('+colNames.join(', ')+')',targetId:tfk.id||tbl.id,ownerId:tbl.id,fixId:fid,
            message:t('FK name does not match template','Il nome FK non corrisponde al modello','外键约束名不符合模板')+' ('+(current||'—')+' → '+expected+')'
          })
        }
      }
    })

    // Index naming template check
    if(cfg.indexNamingTemplate&&ruleOn('index-naming')){
      const existingNames=new Set(indexes.map(ix=>String(ix.name||'').trim().toLowerCase()).filter(Boolean))
      indexes.forEach((ix,indexPos)=>{
        const cols=(ix.columns||[]).filter(Boolean)
        if(!cols.length)return
        const expected=renderTemplate(cfg.indexNamingTemplate,{
          table:sanitizeIdentPart(tbl.name),
          col:sanitizeIdentPart(cols[0]),
          cols:cols.map(sanitizeIdentPart).join('_')
        })
        const current=String(ix.name||'').trim()
        if(expected&&current!==expected){
          const collides=existingNames.has(expected.toLowerCase())&&current.toLowerCase()!==expected.toLowerCase()
          const fid=nextFixId()
          fixes.push({
            id:fid,rule:'index-naming',tool:'translater',kind:'rename-index',
            targetId:tbl.id,ownerId:tbl.id,indexPos,path:tbl.name+' ['+(current||cols.join(','))+']',
            before:current||'(unnamed)',after:expected,
            description:tbl.name+' index → '+expected,
            safe:!collides,
            ...(collides?{blockedReason:t('Index name already exists on table','Nome indice già presente sulla tabella','表中已存在同名索引')}:{})
          })
          pushIssue({
            rule:'index-naming',severity:'info',tool:'translater',
            path:tbl.name+' ['+(current||cols.join(','))+']',targetId:tbl.id,ownerId:tbl.id,
            fixId:collides?undefined:fid,
            message:t('Index name does not match template','Il nome dell’indice non corrisponde al modello','索引名不符合模板')+' ('+(current||'—')+' → '+expected+')'
          })
        }
      })
    }
  }

  // 3. noER checks
  const collections=Array.isArray(data.noer?.model?.collections)?data.noer!.model!.collections!:[]
  for(const col of collections){
    countDoc(col.description)
    checkNamingAndReserved('noer','object',col,collections,col.name)
    const fields=Array.isArray(col.fields)?col.fields:[]
    if(cfg.requireNoerId&&ruleOn('require-noer-id')){
      const hasId=fields.some(f=>f.name==='_id')
      if(!hasId){
        const fid=nextFixId()
        fixes.push({
          id:fid,rule:'require-noer-id',tool:'noer',kind:'add-noer-id',
          targetId:col.id,path:col.name,before:'',after:'_id: objectId',
          description:t('Add _id objectId key field to collection','Aggiungi campo chiave _id objectId alla collezione','为集合添加 _id (objectId) 主键字段')+' '+col.name,
          safe:true
        })
        pushIssue({
          rule:'require-noer-id',severity:'warning',tool:'noer',
          path:col.name,targetId:col.id,fixId:fid,
          message:t('MongoDB collection is missing _id field','La collezione MongoDB non contiene il campo _id','MongoDB 集合缺少 _id 主键字段')
        })
      }
    }
    const walkNoer=(list:NoerField[],prefix:string,depth:number)=>{
      for(const f of list){
        const path=prefix+' / '+f.name
        countDoc(f.description)
        checkNamingAndReserved('noer','field',f,list,path,col.id)
        if(ruleOn('max-nesting-depth')&&depth>cfg.maxNestingDepth){
          pushIssue({
            rule:'max-nesting-depth',severity:'warning',tool:'noer',
            path,targetId:f.id,ownerId:col.id,
            message:t('Document nesting depth exceeds limit','La profondità di annidamento supera il limite','文档嵌套深度超过上限')+' ('+depth+' > '+cfg.maxNestingDepth+')'
          })
        }
        if(f.children?.length)walkNoer(f.children,path,depth+1)
      }
    }
    walkNoer(fields,col.name,1)
  }

  // 4. Comment coverage check
  const commentCoverage=totalItems>0?Math.round((documentedItems/totalItems)*100):100
  if(cfg.minCommentCoverage>0&&ruleOn('comment-coverage')&&totalItems>0&&commentCoverage<cfg.minCommentCoverage){
    pushIssue({
      rule:'comment-coverage',
      severity:'info',
      tool:'project',
      path:t('Project documentation','Documentazione progetto','项目文档覆盖率'),
      message:t('Comment coverage is below target','Copertura commenti inferiore alla soglia','注释/说明覆盖率低于目标阈值')+` (${commentCoverage}% < ${cfg.minCommentCoverage}%, ${documentedItems}/${totalItems})`
    })
  }

  const errors=issues.filter(i=>i.severity==='error').length
  const warnings=issues.filter(i=>i.severity==='warning').length
  const infos=issues.filter(i=>i.severity==='info').length

  return {
    issues,
    stats:{errors,warnings,infos,commentCoverage,documentedItems,totalItems},
    fixes
  }
}

export function applyLintFixes<T>(
  original:T,
  fixes:readonly LintFix[],
  t:Translate=(en)=>en
):{data:T,applied:LintFix[],skipped:{fix:LintFix,reason:string}[]}{
  const copy=structuredClone(original)
  const data=copy as ProjectData
  const applied:LintFix[]=[]
  const skipped:{fix:LintFix,reason:string}[]=[]
  let seq=0

  for(const fix of fixes){
    if(!fix.safe){
      skipped.push({fix,reason:fix.blockedReason||'Unsafe fix skipped'})
      continue
    }
    if(fix.kind==='rename-object'||fix.kind==='rename-field'){
      const rows=designIndex(copy,t)
      const match=rows.find((r:Row)=>
        r.tool===fix.tool&&
        r.item.id===fix.targetId&&
        (fix.kind==='rename-object'?!r.owner:!!r.owner&&(!fix.ownerId||r.root.id===fix.ownerId||r.owner.id===fix.ownerId))
      )
      if(!match){
        skipped.push({fix,reason:'Target not found'})
        continue
      }
      if(match.item.name===fix.after){
        skipped.push({fix,reason:'Already matches target name'})
        continue
      }
      const ok=renameFields(rows,new Set([match]),fix.after)
      if(ok)applied.push(fix)
      else skipped.push({fix,reason:'Name collision or invalid rename in scope'})
      continue
    }

    if(fix.kind==='add-fk-index'&&fix.tool==='translater'){
      const tbl=data.translater?.tables?.find(v=>v.id===fix.targetId)
      if(!tbl||!fix.columns?.length){skipped.push({fix,reason:'Table not found'});continue}
      const resolvedCols=fix.columnIds?.length
        ? fix.columnIds.map((cid,i)=>tbl.attrs?.find(a=>a.id===cid)?.name??fix.columns![i]).filter(Boolean)
        : fix.columns.slice()
      if(!resolvedCols.length){skipped.push({fix,reason:'Columns not found'});continue}
      const indexes=tbl._indexes??=[]
      const already=indexes.some(ix=>isPrefixMatch(resolvedCols,ix.columns||[]))
      if(already){skipped.push({fix,reason:'Already indexed'});continue}
      const taken=new Set(indexes.map(ix=>String(ix.name||'').toLowerCase()))
      const baseName=fix.after||'idx_'+sanitizeIdentPart(tbl.name)+'_'+resolvedCols.map(sanitizeIdentPart).join('_')
      let name=baseName
      let n=2
      while(taken.has(name.toLowerCase())){name=baseName+'_'+(n++)}
      indexes.push({name,columns:resolvedCols})
      applied.push(fix)
      continue
    }

    if(fix.kind==='rename-fk'&&fix.tool==='translater'){
      const tbl=data.translater?.tables?.find(v=>v.id===fix.ownerId)
      if(!tbl){skipped.push({fix,reason:'Table not found'});continue}
      if(fix.fkIndex!==undefined&&tbl.foreignKeys?.[fix.fkIndex]){
        tbl.foreignKeys[fix.fkIndex].name=fix.after
        applied.push(fix)
      }else{
        const col=tbl.attrs?.find(a=>a.id===fix.targetId) as (Item&{_fkGroup?:string})|undefined
        if(col?._fk){
          const grpKey=col._fkGroup||col._fk.group
          if(grpKey){
            for(const a of (tbl.attrs||[]) as (Item&{fk?:boolean,_fkGroup?:string})[]){
              if(a.fk&&a._fk&&(a._fkGroup||a._fk.group)===grpKey)a._fk.name=fix.after
            }
          }else{
            col._fk.name=fix.after
          }
          applied.push(fix)
        }else skipped.push({fix,reason:'FK not found'})
      }
      continue
    }

    if(fix.kind==='rename-index'&&fix.tool==='translater'){
      const tbl=data.translater?.tables?.find(v=>v.id===fix.ownerId)
      const ix=fix.indexPos!==undefined?tbl?._indexes?.[fix.indexPos]:undefined
      if(!tbl||!ix){skipped.push({fix,reason:'Index not found'});continue}
      const collides=(tbl._indexes||[]).some((other,idx)=>idx!==fix.indexPos&&String(other.name||'').toLowerCase()===fix.after.toLowerCase())
      if(collides){skipped.push({fix,reason:'Index name collision'});continue}
      ix.name=fix.after
      applied.push(fix)
      continue
    }

    if(fix.kind==='add-noer-id'&&fix.tool==='noer'){
      const col=data.noer?.model?.collections?.find(c=>c.id===fix.targetId)
      if(!col){skipped.push({fix,reason:'Collection not found'});continue}
      col.fields??=[]
      if(col.fields.some(f=>f.name==='_id')){skipped.push({fix,reason:'_id already exists'});continue}
      col.fields.unshift({
        id:'fld_id_'+(++seq)+'_'+col.id,
        name:'_id',
        type:'objectId',
        required:true,
        unique:true,
        key:true,
        ref:''
      })
      applied.push(fix)
      continue
    }

    skipped.push({fix,reason:'Unsupported fix kind'})
  }

  return {data:copy,applied,skipped}
}
