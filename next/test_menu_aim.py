"""File submenu hit testing with real pointer, keys and touch. Synthetic local data only."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
output=os.getenv('NKDB_EVIDENCE')
with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
    errors=[]
    for tool,width,touch in [('er',1440,False),('noer',1024,False),('er',390,True)]:
        p=browser.new_page(viewport=dict(width=width,height=900),has_touch=touch,service_workers='block')
        p.set_default_timeout(5000)
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.on('console',lambda e:errors.append(e.text) if e.type=='error' else None)
        p.add_init_script('''window.showSaveFilePicker=undefined
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('designerdb:v1:lang','zh')''')
        p.goto(base+'#/tools/'+tool)
        trigger=p.locator('.dd-file-sum').first
        trigger.wait_for()
        p.wait_for_function('()=>!nkMotion.count()')
        drill=p.locator('.nk-drill')
        side=p.locator('.nk-cascade:popover-open')
        exports=p.locator('.dd-file-menu [data-act^="export-"]')
        def settled():
            p.wait_for_function('''()=>!document.getAnimations().some(a=>
              a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime))''')
        if touch:
            trigger.tap()
            drill.tap()
            settled()
            assert not side.count() and exports.first.is_visible()
            drill.tap()
            assert not exports.first.is_visible()
            p.keyboard.press('Escape')
            print(tool,width,'touch back OK')
        else:
            p.evaluate('''()=>{
              window.reveals=[]
              const original=Element.prototype.animate
              Element.prototype.animate=function(frames,timing){
                const a=original.call(this,frames,timing)
                if(this.matches('.dd-file-pop,.nk-cascade')&&frames[0].clipPath){
                  reveals.push([a.effect.getTiming().easing,frames.map(f=>[f.clipPath,f.opacity,f.scale])])
                }
                return a
              }
            }''')
            trigger.click()
            drill.wait_for()
            settled()
            p.evaluate('''()=>{
              const targets=['.nk-morph','.dd-file-pop.nk-fly','.nk-drill'].map(s=>document.querySelector(s))
              const boxes=()=>targets.map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})
              window.orig=JSON.stringify(boxes())
              window.shifted=[]
              function check(){
                const actual=JSON.stringify(boxes())
                if(actual!==orig)shifted.push(actual)
                window.frame=requestAnimationFrame(check)
              }
              check()
            }''')
            drill.hover()
            side.wait_for()
            settled()
            b=drill.bounding_box()
            c=side.bounding_box()
            r=p.locator('.dd-file-pop.nk-fly').first.bounding_box()
            print(tool,width,b,c,r,flush=True)
            assert abs(c['x']-(r['x']+r['width']+7-20))<=1
            shape=p.evaluate('''()=>{cancelAnimationFrame(frame);return {shifted,reveals}}''')
            assert not shape['shifted'],shape
            parent,child=shape['reveals'][:2]
            assert parent[0]==child[0],shape
            for frames in [parent[1],child[1]]:
                assert frames[0][0]!=frames[-1][0] and frames[0][1]==0 and frames[-1][1]==1,frames
            assert parent[1][0][2]==child[1][0][2] and parent[1][-1][2]==child[1][-1][2]
            print('stationary parent, shared reveal OK')
            assert c['x']+c['width']<=width-6
            if output:p.screenshot(path=Path(output)/('cascade-'+tool+'.png'))
            x=b['x']+b['width']*.28
            y=b['y']+b['height']/2
            p.mouse.move(x,y)
            p.mouse.move(c['x']-4,c['y']+c['height']*.74,steps=9)
            assert drill.get_attribute('aria-expanded')=='true'
            p.mouse.move(c['x']+15,c['y']+c['height']*.74,steps=3)
            assert side.is_visible()
            drill.hover()
            p.mouse.move(x,y)
            p.mouse.move(x,y+40)
            side.wait_for(state='detached')
            drill.hover()
            side.wait_for()
            p.keyboard.press('Escape')
            side.wait_for(state='detached')
            assert drill.evaluate('e=>document.activeElement===e')
            drill.focus()
            p.keyboard.press('ArrowRight')
            side.wait_for()
            assert exports.first.evaluate('e=>document.activeElement===e')
            p.keyboard.press('End')
            assert exports.last.evaluate('e=>document.activeElement===e')
            p.keyboard.press('Escape')
            assert drill.evaluate('e=>document.activeElement===e')
            p.keyboard.press('ArrowRight')
            p.keyboard.press('ArrowLeft')
            p.keyboard.press('Escape')
            assert trigger.evaluate('e=>document.activeElement===e')
            settled()
            assert not side.count()
            trigger.press('ArrowDown')
            drill.focus()
            drill.press('Enter')
            side.wait_for()
            with p.expect_download() as download:
                side.locator('[data-act=export-json]').click()
            assert download.value.suggested_filename.endswith('.json')
            settled()
            assert not p.locator('.nk-cascade,.nk-morph,.nk-drill').count()
            print(tool,width,'diagonal, reversal, keys and download OK')
        p.context.close()
    assert not errors,errors
