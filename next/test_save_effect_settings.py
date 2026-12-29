"""Verify user-selected rendering, speed, origin and cross-tab motion changes."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright


base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/')
with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
    ctx = browser.new_context(service_workers='block', viewport=dict(width=1440, height=900))
    ctx.add_init_script("""
      localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
    """)
    editor, settings = ctx.new_page(), ctx.new_page()
    errors = []
    for page in [editor, settings]:
        page.on('pageerror', lambda e: errors.append(str(e)))
    editor.goto(base + '/#/tools/er')
    editor.locator('#nk-save').wait_for()
    settings.goto(base + '/#/tools/settings')
    settings.locator('.nk-motion-options summary').click()
    effect = settings.locator('[data-motion-control=saveEffect]')
    assert effect.input_value() == 'auto'
    settings.locator('[data-motion-control=mode]').select_option('full')
    effect.select_option('aurora')
    editor.wait_for_function("nkMotion.read().saveEffect==='aurora'")
    editor.bring_to_front()
    editor.keyboard.press('Control+s')
    editor.locator('canvas.nk-save-aurora').wait_for(state='attached')
    effect.select_option('echo')
    editor.wait_for_function("""()=>nkMotion.read().saveEffect==='echo' &&
        !document.querySelector('.nk-save-aurora,.nk-wave-lens') &&
        !window[Symbol.for('nkdb.aurora.gpu')]""")
    # Settings opens as a dialog over the underlying route. Reopen its
    # entry URL in a fresh document to verify persisted preferences.
    settings.reload()
    settings.goto(base + '/#/tools/settings')
    settings.locator('.nk-motion-options summary').click()
    assert effect.input_value() == 'echo'
    editor.bring_to_front()
    editor.evaluate("""()=>{window.ripple=()=>document.querySelector('.nk-save-echo')
      new MutationObserver(list=>{
        for(const row of list)for(const el of row.addedNodes)
          if(el.matches?.('.nk-save-echo'))el.getAnimations()[0].pause()
      }).observe(document.body,{childList:true})
    }""")
    for speed in [.5, 1, 2]:
        editor.evaluate("speed=>nkMotion.configure({...nkMotion.read(),speed})", speed)
        settings.wait_for_function("s=>nkMotion.read().speed===s", arg=speed)
        if speed == 1:
            editor.keyboard.press('Control+s')
        else:
            editor.locator('#nk-save').click(position=dict(x=8, y=8))
        editor.wait_for_function("()=>ripple()?.getAnimations()[0]?.playState==='paused'")
        result = editor.evaluate("""()=> {
          const el=ripple(),a=el.getAnimations()[0],duration=a.effect.getTiming().duration
          const b=document.querySelector('#nk-save').getBoundingClientRect()
          const samples=[0,.21,.65,.95].map(f=>{
            a.currentTime=f*duration
            const s=getComputedStyle(el),r=el.getBoundingClientRect()
            return [r.width,+s.opacity]
          })
          a.currentTime=duration*.21
          return {duration,samples,x:parseFloat(el.style.left)-b.x,y:parseFloat(el.style.top)-b.y,
                  w:b.width,h:b.height,events:getComputedStyle(el).pointerEvents}
        }""")
        assert result['duration'] == round(940/speed) and result['events'] == 'none', result
        x, y = (result['w']/2, result['h']/2) if speed == 1 else (8, 8)
        assert abs(result['x']-x) < 2 and abs(result['y']-y) < 2, result
        widths, opacity = zip(*result['samples'])
        assert all(a < b for a,b in zip(widths,widths[1:])), result
        assert opacity[0] < opacity[1] > opacity[2] > opacity[3], result
        if speed == 1 and os.getenv('NKDB_EVIDENCE'):
            editor.screenshot(path=Path(os.environ['NKDB_EVIDENCE'])/'echo.png')
        editor.evaluate('ripple().getAnimations()[0].play()')
        editor.wait_for_function('()=>!ripple()')
        print('PASS', speed, result)
    assert not errors, errors
