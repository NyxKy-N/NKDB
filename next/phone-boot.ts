import {largeForm,phoneOnly,type FormInfo} from './phone-policy'

type Hints={mobile:boolean,platform?:string,getHighEntropyValues?:(names:string[])=>Promise<{model?:string,formFactors?:string[]}>}
const nav=navigator as Navigator&{userAgentData?:Hints,devicePosture?:{type:string}}
const ua=nav.userAgent
const hints=nav.userAgentData
const folded=nav.devicePosture?.type==='folded'||
  matchMedia('(horizontal-viewport-segments: 2), (vertical-viewport-segments: 2), (device-posture: folded)').matches
const info:FormInfo={ua,mobile:hints?.mobile,folded}
const initial=phoneOnly(info)
const runtime=window as Window&{nkPhone?:boolean,nkFormReady?:Promise<void>}
runtime.nkPhone=initial
// Some Chromium devices only expose the actual model through client hints.
// Never persist or send model data. A declined request uses the UA fallback.
// Desktop mode can mask both Android signals as Linux. Touch permits a
// one-time hints query here, but never classifies the device on its own.
const platform=ua+' '+(hints?.platform??'')
const desktopSite=!initial&&!largeForm(info)&&(/Android|HarmonyOS/i.test(platform)||
  (/\bLinux\b/i.test(platform)&&(nav.maxTouchPoints>0||matchMedia('(any-pointer: coarse)').matches)))
if((initial||desktopSite)&&hints?.getHighEntropyValues){
  // While the model is unknown, avoid speculative editor/room preloads.
  runtime.nkPhone=true
  // Keep the conservative result on timeout. A late answer must never switch
  // an already mounted shell or resume a suspended deep link.
  runtime.nkFormReady=new Promise<void>(resolve=>{
    let settled=false
    const finish=(extra?:Partial<FormInfo>)=>{
      if(settled)return
      settled=true
      clearTimeout(timer)
      runtime.nkPhone=extra?phoneOnly({...info,...extra}):initial
      resolve()
    }
    const timer=setTimeout(()=>finish(),800)
    Promise.resolve().then(()=>hints.getHighEntropyValues!(['model','formFactors']))
      .then(({model,formFactors})=>finish({model,forms:Array.isArray(formFactors)?formFactors:[]}))
      .catch(()=>finish())
  })
}
