"""Run with isolated profiles against next/dist. Check real keys, position, focus and persisted trash."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
out=Path(os.getenv('NKDB_EVIDENCE','test-results/commands'))
out.mkdir(parents=True,exist_ok=True)

def check(browser,w,h,lang,mode):
    p=browser.new_page(viewport=dict(width=w,height=h),service_workers="block",has_touch=w<500)
    p.set_default_timeout(5500)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','LANG')
      localStorage.setItem('nkdb.motion.v1','{"mode":"full","speed":0.5}')""".replace('LANG',lang))
    def shot(name):
        p.screenshot(path=out/f'{w}-{mode}-{name}.png')
    try:
        p.goto(base+'#/tools/projects')
        p.wait_for_selector('#sort')
        p.evaluate("async()=>{window.pid=await WS.create('Test <Alpha>',{},null)}")
        p.reload()
        p.wait_for_selector('[data-do^="trash:"]',state='attached')
        p.wait_for_timeout(650)
        if mode=='reduced':p.emulate_media(reduced_motion='reduce')
        if mode=='forced':p.emulate_media(forced_colors='active')
        if mode=='manual':p.evaluate("nkMotion.configure({...nkMotion.read(),mode:'reduced'})")
        if mode=='room':p.evaluate("document.documentElement.dataset.roomStatic='1'")
        p.keyboard.press('Control+k')
        cmd=p.locator('dialog.nk-commands')
        cmd.wait_for()
        def motion(name):
            result=p.evaluate("""id=>{
                const a=document.getAnimations().find(a=>a.id===id)
                if(!a)return false
                const t=a.effect.getTiming().duration
                const el=a.effect.target
                a.pause()
                const poses=[.05,.35,.85].map(f=>{
                  a.currentTime=t*f
                  const s=getComputedStyle(el)
                  return [s.transform,s.clipPath,s.opacity].join(',')
                })
                a.currentTime=t*.35
                a.play()
                return new Set(poses).size===3
            }""",name)
            assert result==(mode=='full'),(name,mode,result)
        motion('nk-command-results')
        motion('nk-dialog-enter')
        p.wait_for_timeout(550)
        search=cmd.locator('input')
        y=search.bounding_box()['y']
        p.wait_for_timeout(160)
        search.fill('trans')
        motion('nk-command-results')
        p.wait_for_timeout(370)
        assert abs(search.bounding_box()['y']-y)<1 or w<640
        shot('search')
        search.fill('zzzzzzzzzzzz')
        assert not search.get_attribute('aria-activedescendant')
        p.keyboard.press('Enter')
        first=search.get_attribute('aria-activedescendant')
        p.keyboard.press('ArrowDown')
        assert search.get_attribute('aria-activedescendant')!=first
        p.keyboard.press('Escape')
        cmd.wait_for(state='detached')
        trigger=p.locator('[data-do^="trash:"]').first
        def ask():
            if not trigger.is_visible():
                p.locator('.nk-manage').filter(has=trigger).locator('summary').click()
            trigger.scroll_into_view_if_needed()
            p.wait_for_timeout(480)
            trigger.click()
            pop.wait_for()
        pop=p.locator('dialog.nk-removal')
        ask()
        motion('nk-removal-enter')
        p.wait_for_timeout(460)
        a,b=trigger.bounding_box(),pop.bounding_box()
        assert b['x']>=0 and b['x']+b['width']<=w+1 and b['y']>=0 and b['y']+b['height']<=h+1,b
        assert min(abs(a['y']-b['y']),abs(a['y']+a['height']-b['y']-b['height']))<3,(a,b)
        assert 'Test <Alpha>' in pop.inner_text()
        assert pop.locator('button[value=cancel]').evaluate('b=>document.activeElement===b')
        shot('delete')
        p.keyboard.press('Escape')
        motion('nk-removal-exit')
        pop.wait_for(state='detached')
        assert trigger.evaluate('b=>document.activeElement===b')
        assert not p.evaluate("WS.workspaceProjects().some(item=>item.deleted)")
        ask()
        pop.locator('button[value=ok]').click()
        pop.wait_for(state='detached')
        p.wait_for_function('WS.workspaceProjects().filter(item=>item.deleted).length===1')
        p.locator('[data-do=showtrash]').click()
        pop.locator('button[value=ok]').click()
        pop.wait_for(state='detached')
        trigger.click()
        p.wait_for_function('WS.workspaceProjects().every(item=>!item.deleted)')
        assert not errors,errors
        print('PASS',w,lang,mode,flush=True)
    except Exception:
        shot('failure')
        print('errors',errors,flush=True)
        raise
    finally:
        p.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for args in [(1440,900,'en','full'),(980,720,'it','full'),(390,844,'zh','full'),
                 (1280,800,'en','reduced'),(1280,800,'en','manual'),(1280,800,'en','forced'),(1280,800,'en','room')]:
        check(browser,*args)
    browser.close()
