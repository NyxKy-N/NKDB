// Bounds apply to the complete UTF-8 archive, including any encrypted wrapper.
// The importer and exporter must agree so downloads can be reopened locally.
const maxMiB=128
export const MAX_BACKUP_BYTES=maxMiB*1024*1024
export function backupSizeError(t:(en:string,it:string,zh:string)=>string){
  return t(`Backup exceeds ${maxMiB} MiB. Keep the original file and local snapshot.`,
    `Il backup supera ${maxMiB} MiB. Conserva il file originale e la copia locale.`,
    `备份超过 ${maxMiB} MiB。请保留原始文件和本地快照。`)
}

// Avoid expanding large attachments into one JS array entry per byte. Modern
// WebViews can go straight to typed arrays. Keep the fallback aligned to whole
// base64 groups and reject padding in the middle of the input.
export function encodeBase64(input:Uint8Array|ArrayBuffer){
  // Legacy IndexedDB records can be raw ArrayBuffers. Without this view
  // their missing .length silently yielded an empty attachment.
  const bytes=input instanceof Uint8Array?input:new Uint8Array(input)
  const native=bytes as Uint8Array & {toBase64?:()=>string}
  if(native.toBase64)return native.toBase64()
  const parts:string[]=[]
  for(let i=0;i<bytes.length;i+=12288)
    parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+12288))))
  return parts.join('')
}
export function decodeBase64(value:string){
  const native=Uint8Array as typeof Uint8Array & {fromBase64?:(s:string)=>Uint8Array<ArrayBuffer>}
  if(native.fromBase64)return native.fromBase64(value)
  const text=value.replace(/[\t\n\f\r ]/g,'')
  const count=text.endsWith('==')?2:text.endsWith('=')?1:0
  const size=text.length-count
  if(text.indexOf('=')!== (count?size:-1)||size%4===1||(count&&text.length%4))
    throw Error('Invalid base64')
  const result=new Uint8Array(Math.floor(size*3/4))
  for(let start=0,offset=0;start<text.length;start+=65536){
    const chunk=atob(text.slice(start,start+65536))
    for(let i=0;i<chunk.length;i++)result[offset++]=chunk.charCodeAt(i)
  }
  return result
}
