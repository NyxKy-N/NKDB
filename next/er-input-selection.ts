// Snapshot before React patches the inspector. The merged value always wins.
// Text input selection offsets and JS string indices both use UTF-16 units.
export function captureSelection(input:HTMLInputElement){
  const before=input.value
  const start=input.selectionStart??0,end=input.selectionEnd??start
  const direction=input.selectionDirection??'none'
  return (field:HTMLInputElement)=>{
    field.focus({preventScroll:true})
    const after=field.value
    let a=start,b=end
    if(before!==after){
      let left=0,right=0
      const limit=Math.min(before.length,after.length)
      while(left<limit&&before[left]===after[left])left++
      while(right<limit-left&&before[before.length-1-right]===after[after.length-1-right])right++
      if(start>=before.length-right){
        a+=after.length-before.length
        b+=after.length-before.length
      }else if(end>left){
        // Avoid selecting remote insertions that the next keystroke would erase.
        const selected=before.slice(start,end)
        const found=selected?after.indexOf(selected):-1
        if(found>=left&&found+selected.length<=after.length-right&&after.lastIndexOf(selected)===found){
          a=found
          b=found+selected.length
        }else a=b=after.length-right
      }
    }
    field.setSelectionRange(a,b,direction)
  }
}
