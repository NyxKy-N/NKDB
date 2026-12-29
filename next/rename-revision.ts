type StagedName={from:string,to:string}
type Item={name:string,deleted?:boolean}
export function renameRevision(current:Item|undefined,pending:StagedName|undefined,to:string,expected?:string){
  if(!current||current.deleted||!to.trim())return
  // A second local rename may change the proposed text. It cannot adopt
  // another window's newer name as the baseline for that proposal.
  if(pending&&current.name!==pending.from)return
  if(expected!==undefined&&expected!==(pending?.to??current.name))return
  return {from:current.name,to:to.trim()}
}
