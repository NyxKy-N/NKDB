"""Exercise live GPU output at each requested viewport and DPR with disposable data."""
from playwright.sync_api import sync_playwright
import json
import os

sizes=[(320,568,[1,2]),(390,844,[2,3]),(768,1024,[1,2]),(1024,768,[1,1.25,2]),
       (1440,900,[1,1.25,1.5,2]),(1920,1080,[1,1.5,2]),(2560,1440,[1,1.5,2]),(3840,2160,[1])]
routes=['projects','report','er','translater','noer','ra']
errors=[]
with sync_playwright() as pw,pw.chromium.launch(channel=os.getenv('CHANNEL','chrome')) as b:
    for i,(w,h,r) in enumerate((w,h,r) for w,h,ratios in sizes for r in ratios):
        route=routes[i%6]
        p=b.new_page(viewport=dict(width=w,height=h),device_scale_factor=r,service_workers='block',
                     color_scheme='dark' if i%2 else 'light',has_touch=w<=768,
                     locale=['it','en','zh-CN'][i%3])
        p.on("pageerror",lambda e:errors.append(str(e)[:90]))
        p.set_default_timeout(12000)
        try:
            p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
              localStorage.setItem('nkdb:workspace-tour:1','done')
              localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')""")
            p.goto('http://127.0.0.1:4518/#/tools/'+route)
            p.locator('#nk-save').wait_for()
            p.keyboard.press('Control+s')
            p.wait_for_function("document.querySelector('.nk-save-aurora')?.dataset.backend==='three'")
            data=p.evaluate("""()=>{
              const el=document.querySelector('.nk-save-aurora'),gpu=nkMotion.diagnostics().gpu
              return {size:[el.width,el.height],clock:el.getAnimations()[0].effect.getTiming(),
                gpu,overflow:document.documentElement.scrollWidth-innerWidth}
            }""")
            print(json.dumps([b.version,route,w,h,r,data]),flush=True)
            assert data['clock']['duration']==1200 and data['clock']['delay']==850
            assert data['gpu']['frames'] and data['gpu']['programs']==2
            assert data['size']==[round(w*min(r,2,(2100000/(w*h))**.5)),round(h*min(r,2,(2100000/(w*h))**.5))]
            p.evaluate("dispatchEvent(new Event('blur'))")
            assert p.evaluate("!document.querySelector('.nk-save-aurora,.nk-wave-lens,.nk-wave-surface')&&nkMotion.diagnostics().gpu.state==='DISPOSED'")
        except Exception as e:
            errors.append((route,w,h,r,str(e)[:110],p.evaluate('window.nkMotion?.diagnostics?.()')))
        finally:
            p.close()
assert not errors,errors
