// Canvas positions are world-space CSS pixels. The editors emit a single
// translate for ordinary nodes. Only composed or external transforms need
// the browser's full CSS matrix parser.
const simple=/^translate\(\s*([-+\d.eE]+)px\s*,\s*([-+\d.eE]+)px\s*\)$/
export function translation(value:string){
  const pair=simple.exec(value)
  if(pair){
    const e=Number(pair[1]),f=Number(pair[2])
    if(Number.isFinite(e)&&Number.isFinite(f))return {e,f}
  }
  return new DOMMatrixReadOnly(value)
}
