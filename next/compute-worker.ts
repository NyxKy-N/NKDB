import {differences} from './history-diff'
import {parseDDL} from './ddl-parser'
import {buildSchema} from './er-schema'
import type {Model} from './er-types'

declare const __EXAM__:boolean

export type ComputeOp='parse-json'|'history-diff'|'parse-ddl'|'er-schema'

export type ComputeRequest={
  id:number
  op:ComputeOp
  payload:unknown
}

export type ComputeResponse=
  |{id:number,ok:true,value:unknown}
  |{id:number,ok:false,error:string}

export type ParseDdlPayload={
  sql:string
  existing?:{name:string}[]
  lang?:string
  idPrefix?:string
}

export type HistoryDiffPayload={
  saved:Record<string,unknown>
  current:Record<string,unknown>
}

export type ErSchemaPayload={
  model:Model
  linked?:boolean
}

const isRecord=(v:unknown):v is Record<string,unknown>=>
  v!==null&&typeof v==='object'&&!Array.isArray(v)

function makeLangTr(lang?:string){
  const code=(lang||'en').slice(0,2).toLowerCase()
  return (en:string,it:string,zh:string)=>code==='it'?it:code==='zh'?zh:en
}

function makeUid(prefix='cw'){
  let seq=0
  return (kind:string)=>`${prefix}_${kind}_${++seq}`
}

function isExamMode(){
  return typeof __EXAM__!=='undefined'&&__EXAM__
}

export async function executeComputeTask(op:ComputeOp,payload:unknown):Promise<unknown>{
  switch(op){
    case 'parse-json':{
      const raw=isRecord(payload)&&'input' in payload?payload.input:payload
      if(typeof raw==='string')return JSON.parse(raw)
      if(typeof Blob!=='undefined'&&raw instanceof Blob)return JSON.parse(await raw.text())
      throw new Error('Invalid parse-json payload')
    }
    case 'history-diff':{
      if(!isRecord(payload)||!isRecord(payload.saved)||!isRecord(payload.current)){
        throw new Error('Invalid history-diff payload')
      }
      return differences(payload.saved,payload.current)
    }
    case 'parse-ddl':{
      if(isExamMode())throw new Error('Operation parse-ddl is disabled in Exam edition')
      const req=typeof payload==='string'?{sql:payload}:payload
      if(!isRecord(req)||typeof req.sql!=='string')throw new Error('Invalid parse-ddl payload')
      const existing=Array.isArray(req.existing)?req.existing as {name:string}[]:[]
      const uid=makeUid(typeof req.idPrefix==='string'&&req.idPrefix?req.idPrefix:'cw')
      const tr=makeLangTr(typeof req.lang==='string'?req.lang:'en')
      return parseDDL(req.sql,existing,uid,tr)
    }
    case 'er-schema':{
      if(isExamMode())throw new Error('Operation er-schema is disabled in Exam edition')
      if(!isRecord(payload))throw new Error('Invalid er-schema payload')
      const model=('model' in payload&&isRecord(payload.model)?payload.model:payload) as unknown as Model
      if(!Array.isArray(model.entities)||!Array.isArray(model.relationships)){
        throw new Error('Invalid ER model for er-schema')
      }
      return buildSchema(model,Boolean(payload.linked))
    }
    default:
      throw new Error('Unsupported compute operation: '+String(op))
  }
}

const inWorker=
  typeof window==='undefined'&&
  typeof document==='undefined'&&
  typeof self!=='undefined'&&
  typeof self.postMessage==='function'

if(inWorker){
  self.onmessage=async(event:MessageEvent<ComputeRequest>)=>{
    const msg=event.data
    if(!msg||typeof msg.id!=='number')return
    try{
      const value=await executeComputeTask(msg.op,msg.payload)
      self.postMessage({id:msg.id,ok:true,value} satisfies ComputeResponse)
    }catch(error){
      self.postMessage({
        id:msg.id,
        ok:false,
        error:error instanceof Error?error.message:String(error)
      } satisfies ComputeResponse)
    }
  }
}
