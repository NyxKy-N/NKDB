// Local fixture entry only. Both functions enter the same built-ins as
// the product. This module is not exported or imported by either app.
import {exportRaSvg} from '../../../next/vector-export'
import {executeComputeTask} from '../../../next/compute-worker'

export function sampleQuery(){
  const root={id:'r',kind:'relation',name:'<Orders>',cols:'tenant, id',
    pred:'',map:'',cond:'',groupBy:'',aggs:'',children:[]}
  const svg=exportRaSvg(root,'Example',{includeSchema:false})
  return {root,svg}
}

export function sampleDdl(){
  return executeComputeTask('parse-ddl',{
    sql:'CREATE TABLE Ledger (tenant INTEGER, id INTEGER, PRIMARY KEY (tenant,id));',
    existing:[],lang:'en'
  })
}
