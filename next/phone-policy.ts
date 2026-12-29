// Classify the device once per document. A split window, zoom or soft keyboard
// must not evict an active editor. This is a UI policy, not an auth boundary.
export type FormInfo={ua:string,model?:string,mobile?:boolean,forms?:string[],folded?:boolean}
export function largeForm({ua,model='',forms=[],folded}:FormInfo){
  if(folded||forms.some(f=>/^(tablet|foldable|xr)$/i.test(f)))return true
  const identity=ua+' '+model
  if(/iPad|Tablet|Kindle|Silk\/|PlayBook|Nexus (7|9|10)|SM-[TX]\d|(?:Xiaomi|OnePlus|OPPO|Redmi|HONOR|Lenovo|vivo)\s*Pad/i.test(identity))return true
  // Some devices identify as Android Mobile even with a specific model.
  // Match named device families, never an isolated "Tab", "N" or "V".
  if(/\b(?:MatePad|(?:Lenovo|Galaxy)\s+Tab)(?:\b|\d)/i.test(identity))return true
  if(/\b(?:OPPO\s*Find\s*N|HONOR\s*Magic\s*Vs?|vivo\s*X\s*(?:Fold|Flip)|(?:Xiaomi\s*)?MIX\s*(?:Fold|Flip)|Mate\s*X[st]?)(?:\b|\d)/i.test(identity))return true
  if(/\b(?:Pura\s*X(?:Max)?|P50\s*Pocket|Pocket\s*(?:2|S))\b/i.test(identity))return true
  return /\b(?:fold(?:able)?\d*|flip\d*|razr\w*)\b|SM-F[079]\d{2}|Pixel (?:\d+ Pro )?Fold|OnePlus Open|Surface Duo|Magic V\d/i.test(identity)
}
export function phoneOnly(info:FormInfo){
  if(largeForm(info))return false
  const {ua,mobile,forms=[]}=info
  // Some Chromium contexts advertise both a Desktop form factor and an
  // Android Mobile UA. Only positive tablet/foldable evidence overrides a phone.
  if(/iPhone|iPod|Windows Phone|IEMobile|Opera Mini/i.test(ua))return true
  return mobile===true||forms.some(f=>/^mobile$/i.test(f))||/Android.*\bMobile\b|HarmonyOS.*\bMobile\b|\bMobi\b/i.test(ua)||
    /\b(?:iPhone|SM-S\d{3}\w*|Pixel\s+\d+[a-z]?)\b/i.test(info.model??'')
}

export function phoneDestination(hash:string,exam:boolean){
  if(!hash||hash==='#'||hash==='#/'||hash==='#/classic'||exam)return '#/'
  return '#/login'
}
