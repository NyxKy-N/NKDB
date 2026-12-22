"""Chrome regression for interrupted workspace motion. TEST_URL points at next/dist."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base=os.environ['TEST_URL']
def capture(p,name):
    if os.getenv('NKDB_EVIDENCE'):
        p.screenshot(path=Path(os.environ['NKDB_EVIDENCE'])/(name+'.png'))

def run(browser,w,h,lang):
    p=browser.new_page(viewport=dict(width=w,height=h),is_mobile=w<500,has_touch=w<500,service_workers='block')
    p.add_init_script("""localStorage.setItem('designerdb:v1:lang','LANG')
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full',speed:.5}))""".replace('LANG',lang))
    p.set_default_timeout(6500)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.on('console',lambda e: errors.append(e.text) if e.type=='error' else None)
    def visit(tool):
        p.goto(base+'#/tools/'+tool)
        p.wait_for_selector('body[data-route='+tool+'] #view>*')
        p.wait_for_timeout(620)
    try:
        visit('projects')
        p.locator('[data-do=new]').first.click()
        d=p.locator('dialog.ws-dialog[open]')
        d.locator('input').wait_for()
        p.wait_for_timeout(430)
        capture(p,f'{w}-ask')
        p.keyboard.press('Escape')
        assert d.evaluate("d=>d.getAnimations().some(a=>a.id==='nk-dialog-exit')")
        capture(p,f'{w}-exit')
        d.wait_for(state='detached')
        if w==1440:
            visit('er')
            p.locator('[data-act=add-entity]').first.click()
            layout=p.locator('[data-act=layout]').first
            layout.click()
            p.wait_for_selector('dialog.nk-layout-preview[open]')
            p.keyboard.press('Escape')
            p.wait_for_selector('dialog.nk-layout-preview',state='detached')
            assert layout.evaluate('el=>document.activeElement===el')
        p.goto(base+'#/changelog')
        summary=p.locator('details[data-version][open] summary').first
        summary.wait_for()
        p.wait_for_timeout(650)
        samples=summary.evaluate('''async el=>{const d=el.parentElement;el.click()
          const out=[]
          for(let i=0;i<14;i++){await new Promise(requestAnimationFrame);out.push(+getComputedStyle(d,'::details-content').opacity)}
          return out}''')
        assert any(0<x<1 for x in samples) and samples[-1]<samples[0],samples
        print('details',samples[-1])
        p.locator('details[data-version] summary').first.evaluate("""el=>{el.click();el.click();el.click()}""")
        p.wait_for_function("""()=>{const el=document.querySelector('details[data-version][open]')
            return el && +getComputedStyle(el,'::details-content').opacity===1}""")
        visit('translater')
        assert p.evaluate("""()=>{DDB.ui.toast('motion probe');DDB.ui.toast('motion probe')
           const a=document.querySelectorAll('#toastHost .toast')
           return a.length===1 && a[0].getAnimations().length===1}""")
        visit('noer')
        assert not p.locator('#toastHost .toast').count()
        root=dict(id='projected',kind='project',cols='id',children=[
            dict(id='selected',kind='select',pred='id > 0',children=[dict(id='joined',kind='join',children=[dict(id='base1',kind='relation',name='',cols='id'),dict(id='base2',kind='relation',name='Books',cols='id')])])])
        p.evaluate("root=>DDB.draft.save('ra',{model:{name:'Demo',version:1,root}})",root)
        for key in ['noer','ra']:
            if key=='ra':visit('ra')
            scales=p.evaluate("""async key=>{
                const target=document.getElementById(key+'World')
                const out=new Set()
                document.querySelector('#view [data-act=zoom-in]').click()
                for(let i=0;i<18;i++){
                  await new Promise(requestAnimationFrame)
                  out.add(getComputedStyle(target).transform)
                }
                return out.size
            }""",key)
            print(w,key,'camera',scales,flush=True)
            assert scales>=3
            # A second wheel tick must not paint the first tick's destination.
            assert p.evaluate("""async key=>{
                const target=document.getElementById(key+'World')
                const scale=()=>new DOMMatrixReadOnly(getComputedStyle(target).transform).a
                const wheel=dy=>target.dispatchEvent(new WheelEvent('wheel',
                  {bubbles:true,cancelable:true,clientX:240,clientY:200,deltaY:dy}))
                await new Promise(r=>setTimeout(r,360))
                const initial=scale()
                wheel(initial>1?1:-1)
                await new Promise(requestAnimationFrame)
                await new Promise(requestAnimationFrame)
                const mid=scale()
                wheel(initial>1?-1:1)
                return Math.abs(scale()-mid)<.00001
            }""",key)
            fit=p.evaluate("""async key=>{
                const target=document.getElementById(key+'World')
                const out=new Set()
                document.querySelector('#view [data-act=zoom-in]').click()
                await new Promise(r=>setTimeout(r,370))
                document.querySelector('#view [data-act=zoom-fit]').click()
                for(let i=0;i<18;i++){
                  await new Promise(requestAnimationFrame)
                  out.add(getComputedStyle(target).transform)
                }
                return out.size
            }""",key)
            print(w,key,'fit',fit,flush=True)
            assert fit>=3
        assert ['Unnamed base table','Tabella di base senza nome','未命名基表'][['en','it','zh'].index(lang)] in p.locator('#raNodes').text_content()
        p.locator('[data-node=projected]').first.evaluate('el=>el.click()')
        if w<=1024:
            p.locator('.side-toggle[data-side=right]').click()
            p.wait_for_timeout(65)
            if w==1000:
                assert p.locator('.tool-right').first.evaluate("n=>n.getAnimations().some(a=>a.transitionProperty==='transform')")
            capture(p,f'{w}-drawer')
        p.wait_for_timeout(550)
        btn=p.locator('.ra-locate').first
        btn.wait_for()
        assert btn.evaluate("""el=>{const a=el.previousElementSibling.getBoundingClientRect(),b=el.getBoundingClientRect()
          return a.right<=b.left || a.bottom<=b.top}""")
        capture(p,f'{w}-qt')
        p.locator('#raNodes [data-node=selected]').evaluate('el=>el.click()')
        p.locator('[data-act=delete-node]').click()
        p.wait_for_selector('dialog.nk-removal .btn--danger')
        shifted=p.evaluate("""async()=>{document.querySelector('dialog.nk-removal .btn--danger').click()
           await Promise.resolve()
           return Array.from(document.querySelectorAll('#raNodes [data-node]')).some(el=>el.style.translate)}""")
        assert shifted
        capture(p,f'{w}-delete')
        p.wait_for_timeout(600)
        assert not p.evaluate("document.querySelector('#raNodes [style*=translate]')")
        assert not errors,errors
    finally:
        print(w,errors,flush=True)
        p.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for args in [(1440,900,'en'),(1000,800,'it'),(390,844,'zh')]:
        run(browser,*args)
    browser.close()
