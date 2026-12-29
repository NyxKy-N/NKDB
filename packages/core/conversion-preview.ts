// Models in project archives are JSON. Keep ordered fields and composite keys
// in the comparison. Never retain a mutable object as its own baseline.
type Revision={project:string,room:boolean,guest:boolean,source:unknown,target:unknown}

export function conversionPreview(read:()=>Revision){
  const baseline=JSON.stringify(read())
  let consumed=false
  function current(){
    return !consumed&&baseline===JSON.stringify(read())
  }
  return {
    current,
    consume(){
      if(!current())return false
      consumed=true
      return true
    }
  }
}
