"""Chrome emulation only. Independent contexts, real rAF samples and geometry."""
import os, json
from playwright.sync_api import sync_playwright

cases = [
    (1366,768,1), (1440,900,1), (1536,864,1), (1920,1080,1),
    (2560,1440,1), (3440,1440,1), (3840,2160,1), (1920,1080,2),
    (1536,864,1.25), (1280,720,1.5), (1097,617,1.75),
    (390,844,3), (844,390,3), (820,1180,2), (1280,800,1),
]

probe="""async lang=>{
  nkMotion.configure({mode:'full',speed:1,disabled:[]})
  DDB_I18N.setLang(lang)
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
  await frame(); await frame()
  const modal=DDB.ui.modal({title:'NKDB',body:'<span>Progetti · 项目 · Projects</span>'})
  const panel=document.querySelector('#modalHost .modal')
  const rows=[], start=performance.now()
  do{
    const time=await frame()
    const {x,y,width,height}=panel.getBoundingClientRect()
    rows.push([time,x,y,width,height,Number(getComputedStyle(panel).opacity)])
    if(performance.now()-start>2000)throw Error('dialog failed to settle')
  }while(performance.now()-start<500 || panel.getAnimations().some(a=>a.playState==='running'))
  const end=rows.at(-1), [_,x,y,w,h,alpha]=end
  const inside=x>=-1&&y>=-1&&x+w<=innerWidth+1&&y+h<=innerHeight+1&&h>0&&w>0
  const dist=r=>Math.hypot(...r.slice(1,5).map((v,i)=>v-end[i+1]))
  const first=rows.findIndex(r=>dist(r)>1)
  const moved=first>=0&&rows.slice(first+1).some(r=>dist(r)>.05&&dist(r)<dist(rows[first])&&r[5]>0&&r[5]<1)
  const elapsed=rows.at(-1)[0]-rows[0][0]
  return {inner:[innerWidth,innerHeight],ratio:devicePixelRatio,touch:navigator.maxTouchPoints,
    inside,moved,alpha,frames:rows,fps:elapsed>0?1000*(rows.length-1)/elapsed:null}
}"""
failures=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for index,(w,h,dpr) in enumerate(cases):
        touch=index>=11
        lang=('en','zh','it')[index%3]
        page=browser.new_page(viewport=dict(width=w,height=h),device_scale_factor=dpr,
                              has_touch=touch,is_mobile=touch and w<1000,
                              service_workers='block',reduced_motion='no-preference')
        page.set_default_timeout(12000)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        try:
            page.goto(os.environ['TEST_URL']+'#/about')
            page.wait_for_selector('.release-page')
            page.wait_for_function('!!window.nkMotion')
            result=page.evaluate(probe,lang)
            print(json.dumps(dict(width=w,height=h,deviceScale=dpr,language=lang,**result)),flush=True)
            close=page.locator('#modalHost [data-close]').first
            if touch:
                close.tap()
            else:
                close.click()
            page.wait_for_selector('#modalHost .modal',state='detached')
            assert result['inside'] and result['moved'] and result['alpha']>=.99
            assert not errors,errors
        except Exception as exc:
            failures.append((w,h,dpr,str(exc)[:240]))
        finally:
            page.close()
    browser.close()
assert not failures,failures
print('PASS',len(cases),'emulated modal opens, interpolation, bounds and dismissals')
