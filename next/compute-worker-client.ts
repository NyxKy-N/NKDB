import {parseDDL} from './ddl-parser'
import {registerComputeFallback} from './compute-dispatch'
export * from './compute-dispatch'

function makeLangTr(lang?:string){
  const code=(lang||'en').slice(0,2).toLowerCase()
  return (en:string,it:string,zh:string)=>code==='it'?it:code==='zh'?zh:en
}

function makeUid(prefix='cw'){
  let seq=0
  return (kind:string)=>`${prefix}_${kind}_${++seq}`
}

const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'
registerComputeFallback('parse-ddl',payload=>{
  const req=typeof payload==='string'?{sql:payload}:payload
  if(!isRecord(req)||typeof req.sql!=='string')throw new Error('Invalid parse-ddl payload')
  const existing=Array.isArray(req.existing)?req.existing as {name:string}[]:[]
  const uid=typeof req.uid==='function'
    ?(req.uid as (kind:string)=>string)
    :makeUid(typeof req.idPrefix==='string'&&req.idPrefix?req.idPrefix:'cw')
  const tr=typeof req.tr==='function'
    ?(req.tr as (en:string,it:string,zh:string)=>string)
    :makeLangTr(typeof req.lang==='string'?req.lang:'en')
  return parseDDL(req.sql,existing,uid,tr)
})
