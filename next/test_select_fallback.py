"""Native touch fallback plus fine-pointer keyboard and viewport boundaries."""
import os
from playwright.sync_api import sync_playwright
base=os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
with sync_playwright() as pw:
    for engine in ['chrome','firefox','webkit']:
        browser=pw.chromium.launch(channel='chrome') if engine=='chrome' else getattr(pw,engine).launch()
        for touch in [False,True]:
            if touch and engine=='firefox':continue
            errors=[]
            p=browser.new_page(viewport={'width':390 if touch else 1280,'height':750},has_touch=touch,service_workers='block')
            p.set_default_timeout(7000)
            p.on('pageerror',lambda err:errors.append(str(err)))
            p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done')")
            p.goto(base+'#/tools/projects')
            p.wait_for_selector('#card-view')
            if touch:
                assert p.evaluate("""()=>{
                  const s=document.querySelector('#card-view')
                  return s.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'touch'}))&&!document.querySelector('.nk-select-list')
                }""")
            else:
                fine=p.evaluate("matchMedia('(hover:hover) and (pointer:fine)').matches && 'showPopover' in HTMLElement.prototype")
                if not fine:
                    print(engine,'native fallback');p.close();continue
                p.evaluate("""()=>{
                  const s=document.createElement('select')
                  s.id='long-list';s.style.cssText='position:fixed;right:2px;bottom:2px;z-index:3000'
                  for(let i=0;i<80;i++)s.add(new Option('Item '+i,String(i)))
                  s.options[79].disabled=true
                  document.body.append(s)
                  window.events=[]
                  for(const type of ['input','change'])s.addEventListener(type,()=>events.push(type))
                }""")
                p.locator('#long-list').click()
                box=p.locator('.nk-select-list')
                box.wait_for()
                p.keyboard.press('End')
                p.wait_for_timeout(300)
                assert box.evaluate("""el=>{
                  const b=el.getBoundingClientRect()
                  const option=document.getElementById(el.getAttribute('aria-activedescendant')).getBoundingClientRect()
                  return b.right<=innerWidth && b.top>=0 && b.height<=353 && el.scrollTop>0 && option.bottom<=b.bottom+1
                }""")
                p.keyboard.press('Enter')
                assert p.evaluate("events.join(',')==='input,change' && document.querySelector('#long-list').value==='78'")
                p.locator('#long-list').press('Home')
                p.keyboard.press('Escape')
                assert p.locator('#long-list').input_value()=='78'
                box.wait_for(state='detached',timeout=900)
            assert not errors,errors
            print('PASS',engine,'touch' if touch else 'long list',flush=True)
            p.close()
        browser.close()
