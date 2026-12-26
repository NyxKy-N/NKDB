"""Measure the actual first frame after translation, including an interrupted FLIP."""
import os
from playwright.sync_api import sync_playwright
base=os.getenv('TEST_URL','http://localhost:4174/')
with sync_playwright() as pw:
 for name in ['chromium','webkit','firefox']:
  browser=getattr(pw,name).launch(**({'channel':'chrome'} if name=='chromium' else {}))
  for width in [390,1440]:
   p=browser.new_page(viewport=dict(width=width,height=890),service_workers='block',has_touch=width==390)
   p.set_default_timeout(12000)
   errors=[]
   p.on('pageerror',lambda e: errors.append(str(e)))
   p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en');localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')""")
   p.goto(base+'#/tools/projects')
   p.locator('.nk-project-menu summary').click()
   p.evaluate('document.fonts.ready')
   result=p.evaluate("""async()=>{
    const $=s=>document.querySelector(s)
    const keys=['#query','.ws-tabs','[data-card]','[data-do=templates]','.nk-project-menu summary']
    const rects=()=>keys.map(k=>{const r=$(k).getBoundingClientRect();return [r.x,r.y,r.width,r.height]})
    const diff=(a,b)=>a.map((r,i)=>Math.max(...r.map((v,j)=>Math.abs(v-b[i][j]))))
    const tick=()=>new Promise(requestAnimationFrame)
    const native=Element.prototype.animate
    const moves=[]
    Element.prototype.animate=function(k,o){
      const a=native.call(this,k,o)
      if(['nk-locale-box','nk-locale-in'].includes(o?.id)){a.pause();a.currentTime=0;moves.push(a)}
      return a
    }
    const picker=$('[data-pick]')
    if(picker)picker.checked=true
    const change=async lang=>{
      const from=rects()
      $('.nk-project-langs [lang='+lang+']').click()
      for(let i=0;i<160&&!document.documentElement.lang.startsWith(lang);i++)await tick()
      if(!document.documentElement.lang.startsWith(lang))throw Error('missing switch')
      return diff(from,rects())
    }
    await Promise.allSettled(document.getAnimations().filter(a=>isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished))
    const first=await change('zh')
    if(!moves.some(a=>a.id==='nk-locale-box'))throw Error('no layout animation')
    for(const a of moves)a.currentTime=116
    await tick()
    const mid=await change('it')
    const button=$('[data-do=templates]')
    const ink=[getComputedStyle(button).opacity,getComputedStyle(button.querySelector('[data-nk-ink]')).opacity]
    for(const a of moves)if(a.playState!=='idle')a.finish()
    await Promise.allSettled(document.getAnimations().filter(a=>a.id.startsWith('nk-locale')).map(a=>a.finished))
    await tick()
    return {first,mid,ink,picked:!picker||$('[data-pick]').checked,left:document.getAnimations().filter(a=>a.id.startsWith('nk-locale')).length}
   }""")
   print(name,width,result,errors,flush=True)
   assert result['ink']==['1','0'],result
   assert max(result['first']+result['mid'])<1 and result['picked'] and not errors and not result['left']
   p.close()
  browser.close()
