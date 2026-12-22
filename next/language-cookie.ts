// Consent is per origin. A cookie may also be visible on other ports of this host.
export const cookieChoiceKey='nkdb:cookie-choice:v1'
type Choice='language'|'necessary'
let temporary:Choice|undefined
export const cookieSite=()=>window.top===window&&/^https?:$/.test(location.protocol)&&
  !('__TAURI_INTERNALS__' in window)&&!('deepdbDesktop' in window)
export function cookieChoice(){
  try{
    const pref=localStorage.getItem(cookieChoiceKey)
    if(pref==='language'||pref==='necessary')return pref
  }catch{}
  return temporary
}
export function cookieLanguage(){
  if(!cookieSite()||cookieChoice()!=='language')return
  try{return document.cookie.match(/(?:^|; *)nkdb_lang=(it|zh|en)(?:;|$)/)?.[1]}catch{}
}
export function syncLanguageCookie(lang:string,choice=cookieChoice()){
  if(!cookieSite()||choice!=='language'||!['en','zh','it'].includes(lang))return
  write(lang)
}
function write(value:string){
  try{
    document.cookie='nkdb_lang='+value+'; Path=/; Max-Age='+(value?180*86400:0)+'; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'')
  }catch{}
}
export function chooseCookies(choice:Choice,lang:string){
  if(!cookieSite())return
  try{localStorage.setItem(cookieChoiceKey,choice);temporary=undefined}catch{temporary=choice}
  if(choice==='language')syncLanguageCookie(lang,choice)
  else write('')
}
