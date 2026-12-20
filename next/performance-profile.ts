export const profiles=['auto','fast','balanced','saving','compatibility'] as const
export type Profile=typeof profiles[number]
const key='nkdb.performance.v1'
export function currentProfile():Profile {
  try{
    const p=localStorage.getItem(key) as Profile
    if(profiles.includes(p))return p
  }catch{}
  return 'auto'
}
export function setProfile(p:Profile){
  if(!profiles.includes(p))return
  try{localStorage.setItem(key,p)}catch{return}
  window.dispatchEvent(new Event('nk:performance'))
}
export const economical=(p:Profile)=>p==='saving'||p==='compatibility'
