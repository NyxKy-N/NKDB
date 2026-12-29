"""Real desktop interactions, stable hit rectangles and P2P motion boundaries."""
import os
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
out = os.getenv('NKDB_EVIDENCE')

def shot(page,name):
    if out:
        page.screenshot(path=Path(out)/(name+'.png'))

def probe(page,port):
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('dialog',lambda d: d.accept('Host') if d.type=='prompt' else d.accept())
    page.set_default_timeout(10000)
    page.add_init_script("""
        localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('designerdb:v1:lang','en')
        localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full',saveEffect:'aurora'}))
        window.RTCPeerConnection=undefined
        window.WebSocket=class extends WebSocket {
          constructor(url,...args){super('ws://127.0.0.1:PORT',...args)}}
    """.replace('PORT',str(port)))
    page.goto(base+'assets/landing/index.html')
    page.wait_for_selector('#intro.active')
    page.evaluate("document.fonts.ready")
    nav=page.locator('header nav a').first
    rect=nav.bounding_box()
    nav.hover()
    page.wait_for_timeout(380)
    assert rect==nav.bounding_box()
    assert nav.locator('.roll-clip span').evaluate('e=>new DOMMatrix(getComputedStyle(e).transform).m42 < -10')
    page.locator('header .pill').hover()
    page.wait_for_timeout(360)
    shot(page,'action')
    page.locator('#intro h1 span').first.hover()
    page.wait_for_function("document.querySelector('[data-nk-economy]') || document.getAnimations().some(a=>a.animationName==='glyph-lift')")
    page.emulate_media(reduced_motion='reduce')
    page.wait_for_function("document.documentElement.hasAttribute('data-static')")
    assert page.evaluate('!document.getAnimations().length')
    page.emulate_media(reduced_motion='no-preference')
    page.set_viewport_size(dict(width=375,height=812))
    page.locator('#burger').click()
    page.wait_for_selector('header.open nav')
    page.keyboard.press('Escape')
    page.wait_for_selector('header.open nav',state='hidden')
    page.set_viewport_size(dict(width=1440,height=900))
    print('PASS roll, wave, reduced motion and mobile menu',flush=True)
    page.goto(base+'#/tools/projects')
    save=page.locator('#nk-save')
    save.wait_for()
    page.wait_for_timeout(650)
    before=save.bounding_box()
    save.click()
    page.wait_for_selector('#nk-save[data-nk-saved]')
    page.wait_for_selector('.nk-save-aurora')
    assert page.evaluate("""()=>{const layer=document.querySelector('.nk-save-aurora')
      const [wave]=layer.getAnimations()
      return layer instanceof HTMLCanvasElement && layer.getAnimations().length===1
        && wave.effect.getTiming().duration===1200 && getComputedStyle(layer).pointerEvents==='none'
        && wave.effect.getKeyframes().at(-1).opacity==='0'}""")
    # Compare stable geometry after the deliberate whole-viewport rebound.
    page.wait_for_function("!document.documentElement.getAnimations().some(a=>a.id==='nk-save-rebound')")
    assert before==save.bounding_box(), (before, save.bounding_box())
    shot(page,'confirmation')
    page.wait_for_selector('#nk-save[data-nk-saved]',state='detached')
    page.locator('.nk-save-aurora').wait_for(state='detached')
    page.keyboard.press('Control+s')
    page.wait_for_selector('#nk-save[data-nk-saved]')
    page.locator('.nk-project-menu summary').click()
    page.locator('.nk-project-options').wait_for()
    page.keyboard.press('Escape')
    print('PASS click and shortcut confirm after save, no button displacement',flush=True)
    page.goto(base+'#/tools/er')
    page.wait_for_selector('#erCanvas')
    page.evaluate("nkMotion.configure({mode:'full',speed:.5,disabled:[]})")
    page.locator('.tabbar .tab[data-tab=checks]').click()
    page.wait_for_function("document.getAnimations().some(a=>a.animationName==='nk-tab-slide')")
    assert page.evaluate('''()=>{
      const bar=document.querySelector('.tabbar[data-nk-slide]')
      if(!bar)return false
      const a=bar.getAnimations({subtree:true}).find(a=>a.animationName==='nk-tab-slide')
      const layers=bar.getAnimations({subtree:true}).filter(x=>x===a||x.id==='nk-selection-ink')
      if(layers.length!==3)throw Error('Missing synchronized selection ink')
      const labels=['insp','checks'].map(key=>bar.querySelector('[data-tab='+key+']'))
      for(const layer of layers)layer.pause()
      const x=t=>{
        for(const layer of layers)layer.currentTime=t*layer.effect.getTiming().duration
        if(labels.some(label=>getComputedStyle(label).mixBlendMode!=='normal'))throw Error('Inverted label')
        const s=getComputedStyle(bar,'::before')
        if(s.opacity!=='1'||s.backgroundColor==='rgba(0, 0, 0, 0)')throw Error('Missing selection')
        return new DOMMatrixReadOnly(s.transform).e
      }
      const colors=()=>labels.map(label=>getComputedStyle(label).color)
      const left=x(0),initial=colors(),mid=x(.18)
      x(.85)
      const end=colors()
      if(initial[0]===initial[1]||initial[0]!==end[1]||initial[1]!==end[0])throw Error('Ink did not follow selection')
      return left<mid&&mid<0
    }''')
    page.locator('.tabbar .tab[data-tab=insp]').click()
    page.wait_for_selector('[data-nk-slide]',state='detached')
    add=page.locator('[data-act=add-entity]').first
    add.hover()
    page.wait_for_selector('.nk-action-mark')
    page.wait_for_function("""getComputedStyle(document.querySelector('[data-act=add-entity] .nk-create-label'),'::before').opacity==='1'""")
    page.locator('[data-act=zoom-in]').click()
    page.wait_for_function('''() => {
        const roll=document.querySelector('.nk-roll-value')
        if(!roll || !roll.getAnimations().length) return false
        const box=roll.closest('.zval'), select=box.querySelector('select')
        const r=roll.getBoundingClientRect(), b=select.getBoundingClientRect()
        return getComputedStyle(roll).overflow==='hidden' && getComputedStyle(box).opacity==='1'
          && getComputedStyle(select).webkitTextFillColor==='rgba(0, 0, 0, 0)'
          && getComputedStyle(box,'::after').content!=='none'
          && Math.abs((r.top+r.bottom-b.top-b.bottom)/2)<1
          && document.elementFromPoint(b.right-7,b.top+b.height/2)===select
    }''')
    page.locator('.dd-file-sum').first.hover()
    page.wait_for_function("document.getAnimations().some(a=>a.animationName==='nk-menu-item')")
    page.keyboard.press('Escape')
    page.locator('[data-act=live]').click()
    page.locator('.modal .btn--primary').click()
    page.wait_for_selector('.collab-panel input[readonly]')
    page.wait_for_function("document.documentElement.dataset.roomStatic==='1' && nkMotion.count()===0")
    samples=page.evaluate("""async()=>{
      const samples=[]
      const record=()=>samples.push([nkMotion.count(),document.getAnimations().length])
      for(const i of [1,2,'details',0]){
        const el=typeof i==='number'?document.querySelectorAll('.nk-room-pages nav button')[i]:
          [...document.querySelectorAll('.nk-room-detail summary')].find(x=>x.offsetWidth)
        el.click()
        record()
        await new Promise(requestAnimationFrame)
        record()
      }
      return samples
    }""")
    assert samples==[[0,0]]*8,samples
    page.locator('.collab-panel button').last.click()
    add.hover()
    add.click()
    page.locator('.tabbar .tab[data-tab=checks]').click()
    page.wait_for_timeout(80)
    state=page.evaluate("""()=>[document.documentElement.dataset.nkMotion,nkMotion.count(),
        document.querySelectorAll('.nk-action-mark,[data-nk-saved],[data-nk-slide]').length,
        document.getAnimations().map(a=>a.animationName||a.transitionProperty||'WAAPI')]""")
    assert state==['off',0,0,[]],state
    page.locator('#erZoom select').click()
    page.wait_for_selector('.nk-select-list:popover-open')
    assert page.evaluate('!document.getAnimations().length && nkMotion.count()===0')
    page.keyboard.press('Escape')
    page.locator('[data-act=zoom-out]').click()
    page.locator('.dd-file-sum').first.hover()
    page.wait_for_timeout(50)
    assert page.evaluate('!document.getAnimations().length && nkMotion.count()===0')
    page.keyboard.press('Escape')
    page.locator('[data-act=live]').click()
    page.locator('.collab-panel button').filter(has_text='Leave room').click()
    page.wait_for_function("!document.documentElement.dataset.roomStatic&&nkMotion.enabled('hover')")
    add.hover()
    page.wait_for_selector('.nk-action-mark')
    assert not errors,errors
    print('PASS tabs, loopback room zero animations, solo hover restored',flush=True)
    page.goto(base+'#/tools/translater')
    page.locator('[data-tr=add-table]').click()
    page.locator('[data-table-name]').first.fill('Orders')
    copy=page.locator('[data-tr=copy]')
    page.wait_for_timeout(650)
    page.context.grant_permissions(['clipboard-read','clipboard-write'])
    copy.click()
    page.wait_for_selector('[data-nk-copied]')
    page.wait_for_timeout(285)
    assert 'ORDERS' in page.evaluate('navigator.clipboard.readText()')
    assert copy.evaluate("e=>getComputedStyle(e).webkitTextFillColor==='rgba(0, 0, 0, 0)'")
    if out: page.locator('.tr-out-bar').screenshot(path=Path(out)/'copy.png')
    page.wait_for_selector('[data-nk-copied]',state='detached')
    page.evaluate("""()=>{
      navigator.clipboard.writeText=async()=>{throw new Error('test denied')}
      document.execCommand=()=>false
    }""")
    copy.click()
    page.locator('.toast').filter(has_text='Copy failed').wait_for()
    assert not page.locator('[data-nk-copied]').count()
    assert not errors,errors
    print('PASS real clipboard confirmation and rejected write',flush=True)

if __name__=='__main__':
    broker=subprocess.Popen(['node','tools/collab/loopback.mjs'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    try:
        with sync_playwright() as pw:
            b=pw.chromium.launch(channel='chrome')
            probe(b.new_page(viewport=dict(width=1440,height=900),service_workers='block'),int(broker.stdout.readline()))
            b.close()
    finally:
        broker.stdin.close()
        broker.wait(timeout=10)
