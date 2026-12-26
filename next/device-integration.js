import {createRecoveryMerge} from './recovery-merge.ts'
import {semanticDiff} from './semantic-diff.ts'
import {checkSyncGraph} from './sync-graph.ts'
import {validateErReferences,validateNoerModel,validateRaTree} from './restore-change.ts'
import {checkReferences} from './tr-reference.ts'
import {confirmAction,showDialog,closeDialog} from './dialog-motion.ts'
import './device-sync/main.js'
import {confirmRemoval} from './removal.ts'
window.nkConfirmAccountRemoval=confirmRemoval

function check(data){
 checkSyncGraph(data.er)
 if((data.er?.model&&!validateErReferences(data.er.model))||
    !validateNoerModel(data.noer)||!validateRaTree(data.ra)||
    (data.translater?.tables&&checkReferences(data.translater.tables,en=>en).length))throw Error('REFERENCE')
}
const merger=createRecoveryMerge({kinds:[],check})
window.nkDeviceModels={confirmAction,showDialog,closeDialog,
 merge(base,left,right){
   // A SQLite image and a saved timeline are indivisible. Keep concurrent edits for review.
   if([left,right].some(s=>s.database!==base.database||JSON.stringify(s.history)!==JSON.stringify(base.history)))return
   return merger.mergeProject(base,left,right)
 },
 combine(snapshots){
   // For structural conflicts keep entire tool models, including ID arrays, together.
   const parts=['name','database','history',...new Set(snapshots.flatMap(s=>Object.keys(s.data)).map(k=>'data.'+k))]
   const value=(s,k)=>k.startsWith('data.')?s.data[k.slice(5)]:s[k]
   const fields=parts.filter(k=>snapshots.some(s=>JSON.stringify(value(s,k))!==JSON.stringify(value(snapshots[0],k))))
   return {fields,apply(selection){
     const result=structuredClone(snapshots[0])
     for(const key of fields){
       if(!selection.has(key))throw Error('CHOOSE')
       const source=snapshots[selection.get(key)]
       const data=key.startsWith('data.')
       const target=data?result.data:result
       const prop=data?key.slice(5):key
       if(value(source,key)===undefined)delete target[prop]
       else target[prop]=structuredClone(value(source,key))
     }
     check(result.data)
     return result
   }}
 },
 plan(base,left,right){
   const fields=[]
   function apply(values){
     const result=merger.mergeProject(base,left,right,(path,a,b)=>{
       const key=JSON.stringify(path)
       if(!values)fields.push({key,path,a,b})
       return values?.get(key)==='right'?b:a
     })
     if(JSON.stringify(left.history)!==JSON.stringify(right.history)){
       if(!values)fields.push({key:'history',path:['history'],a:left.history?.length||0,b:right.history?.length||0})
       result.history=values?.get('history')==='right'?right.history:left.history
     }
     return result
   }
   apply()
   return {fields,apply}
 },
 compare(a,b,t){return semanticDiff(a.data,b.data,t).changes.map(c=>c.summary)}
}
