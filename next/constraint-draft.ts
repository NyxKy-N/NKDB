import {resolveTableFk,type RefTable,type TableForeignKey} from './reference-model'

// Keep unresolved positions visible. An obsolete stable ID cannot be rescued
// by another column with the same display name, even on a legacy table.
export function foreignKeyMapping(tables:RefTable[],owner:RefTable,fk:TableForeignKey){
  const {sourceCols,target,targetCols}=resolveTableFk(tables,owner,fk)
  const length=Math.max(1,sourceCols.length,targetCols.length)
  return {
    refTableId:target?.id||'',
    pairs:Array.from({length},(_,i)=>({
      srcId:sourceCols[i]?.id||'',
      dstId:targetCols[i]?.id||''
    }))
  }
}

// The constraints dialog doesn't edit NOT VALID, initial deferral, or vendor
// extensions. Carry those through a normal edit, but allow options to be reset.
export function mergeForeignKey(original:TableForeignKey|undefined,edited:TableForeignKey){
  if(!original)return edited
  const copy={...original,...edited}
  if(!edited.name)delete copy.name
  if(!edited.match)delete copy.match
  if(!edited.onDelete)delete copy.onDelete
  if(!edited.onUpdate)delete copy.onUpdate
  if(!edited.deferrable){
    delete copy.deferrable
    delete copy.initiallyDeferred
  }
  return copy
}
