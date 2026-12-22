"""Exercise the actual landing iframe and workspace in isolated Chrome profiles."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base = os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
out = Path(os.getenv('NKDB_EVIDENCE','test-results/about-help'))
out.mkdir(parents=True,exist_ok=True)
errors = []


def check(browser, width, height, lang):
    page = browser.new_page(viewport=dict(width=width,height=height),service_workers="block",has_touch=width<500)
    page.set_default_timeout(7000)
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda m: errors.append(m.text) if m.type=='error' else None)
    page.add_init_script("""localStorage.setItem('nkdb:workspace-tour:1','done')
        if(!localStorage.getItem('designerdb:v1:lang'))localStorage.setItem('designerdb:v1:lang','LANG')
        localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')""".replace('LANG',lang))

    def shot(name):
        page.screenshot(path=out/f'{name}-{width}.png')

    def cookie():
        return {c['name']:c['value'] for c in page.context.cookies() if c['name']=='nkdb_lang'}

    page.goto(base)
    page.locator('#nk-welcome footer button:last-child').click()
    panel=page.locator('.nk-cookie[data-open]')
    toggle=page.locator('.nk-cookie-toggle')
    panel.wait_for()
    page.wait_for_timeout(350)
    assert not cookie()
    expected={'en':'Cookie preferences','it':'Preferenze cookie','zh':'Cookie 偏好'}
    assert panel.locator('strong').inner_text()==expected[lang]
    # No duplicate bottom tab. Keep the two actions on one baseline.
    rect=panel.bounding_box()
    tab=toggle.bounding_box()
    actions=panel.locator('.nk-cookie-actions')
    assert tab['y']-rect['y']<12 and abs(tab['width']-rect['width'])<1
    assert actions.bounding_box()['y']>tab['y']+tab['height']
    assert toggle.locator('span').evaluate('e=>+getComputedStyle(e).opacity===0')
    assert panel.evaluate("e=>e.scrollWidth<=e.clientWidth")
    assert actions.evaluate('e=>Math.abs(e.children[0].offsetWidth-e.children[1].offsetWidth)<2')
    assert not panel.locator('[aria-pressed=true]').count()
    if width<500:
        assert actions.evaluate('e=>new Set(Array.from(e.children,b=>getComputedStyle(b).backgroundColor)).size===1')
    shot('cookie')
    page.mouse.click(width//2,180)
    panel.wait_for(state='detached')
    page.wait_for_timeout(290)
    assert not cookie()
    assert toggle.bounding_box()['width']==136
    shot('folded')
    # Reverse in flight and settle back on the same button.
    page.evaluate("""async()=>{
      const toggle=document.querySelector('.nk-cookie-toggle')
      const frame=()=>new Promise(requestAnimationFrame)
      toggle.click(); await frame(); await frame()
      const a=document.querySelector('.nk-cookie-sheet').getAnimations()
      if(!a.some(x=>x.transitionProperty==='clip-path'))throw Error('Missing opening clip')
      const root=toggle.closest('.nk-cookie')
      const animations=root.getAnimations({subtree:true})
      for(const ms of [65,110,180,255]){
        for(const a of animations){a.pause();a.currentTime=ms}
        const gap=root.querySelector('p').getBoundingClientRect().top-toggle.getBoundingClientRect().bottom
        if(gap<2)throw Error('Cookie header overlaps copy: '+gap)
      }
      for(const a of animations)a.play()
      toggle.click(); await frame(); toggle.click(); await frame(); toggle.click()
    }""")
    page.wait_for_timeout(360)
    assert toggle.get_attribute('aria-expanded')=='false'
    assert not cookie()
    toggle.focus()
    page.keyboard.press('Enter')
    assert page.evaluate("document.activeElement===document.querySelector('.nk-cookie-actions button')")
    panel.wait_for()
    page.wait_for_timeout(280)
    panel.locator('.nk-cookie-actions button').last.click()
    toggle.wait_for(state='detached')
    assert cookie()=={'nkdb_lang':lang},cookie()
    page.evaluate("DDB_I18N.setLang('it')")
    assert cookie()=={'nkdb_lang':'it'}
    page.reload()
    page.locator('#nk-landing').wait_for()
    page.wait_for_timeout(1750)
    assert not toggle.count()
    page.goto(base+'#/about')
    page.wait_for_selector('.about-title')
    page.evaluate("l=>DDB_I18N.setLang(l)",lang)
    page.wait_for_timeout(900)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    shot('about-hero')
    if width>840:
        page.evaluate('scrollTo(0,240)')
        page.wait_for_timeout(450)
        y=page.locator('.about-model>div').evaluate_all("els=>els.map(e=>new DOMMatrix(getComputedStyle(e).transform).m42)")
        assert y[0]>0>y[1]>y[2],y
        shot('deck-scroll')
        page.evaluate('nkMotion.configure({...nkMotion.read(),disabled:["parallax"]})')
        page.wait_for_timeout(80)
        assert page.locator('.model-lid').evaluate("e=>getComputedStyle(e).transform==='none'")
        page.evaluate('nkMotion.configure({...nkMotion.read(),disabled:[]})')
    page.locator('[data-cookie-settings]').click()
    panel.wait_for()
    page.wait_for_timeout(340)
    assert panel.locator('[aria-pressed=true]').count()==1
    assert panel.locator('strong').inner_text()==expected[lang]
    panel.locator('.nk-cookie-actions button').first.click()
    toggle.wait_for(state='detached')
    assert not cookie()
    page.evaluate("DDB_I18N.setLang('zh')")
    assert not cookie()
    page.goto(base+'#/')
    page.locator('#nk-landing').wait_for()
    assert not toggle.count()
    print('Cookie consent, update, reload, revoke and About',width,lang,flush=True)
    if width<500:
        page.close()
        return
    page.evaluate("l=>DDB_I18N.setLang(l)",lang)
    page.goto(base+'#/tools/er')
    page.locator('[data-act=add-entity]').first.click()
    page.wait_for_timeout(560)
    help_buttons=page.locator('#erTabInsp .nk-advice-button')
    if not help_buttons.first.is_visible():
        page.locator('.st-right').first.click()
        page.wait_for_timeout(530)
    assert help_buttons.count()>=4
    assert page.locator('.nk-inspector-head').evaluate('el=>getComputedStyle(el).boxShadow')=='none'
    shot('inspector')
    pop=page.locator('.nk-inspector-help')
    for i,button in enumerate(help_buttons.all()):
        button.click()
        pop.wait_for()
        assert button.get_attribute('aria-expanded')=='true'
        page.wait_for_timeout(240)
        box=pop.bounding_box()
        assert 0<box['x']<width-box['width'] and 0<box['y']<height-box['height']
        if i==0:
            shot('help')
            page.keyboard.press('Escape')
        else:
            page.locator('.nk-inspector-head strong').first.click()
        pop.wait_for(state='detached')
        assert button.get_attribute('aria-expanded')=='false'
    delete=page.locator('#erTabInsp [data-act=del-node]').first
    source=delete.bounding_box()
    delete.click()
    page.wait_for_timeout(310)
    dialog=page.locator('dialog.nk-removal').bounding_box()
    dx=dialog['x']+dialog['width']/2-source['x']-source['width']/2
    assert abs(dx)<1,dx
    shot('confirm')
    page.keyboard.press('Escape')
    page.wait_for_selector('dialog.nk-removal',state='detached')
    zoom=page.locator('#erZoom select')
    if not zoom.is_visible():
        page.locator('.st-right').first.click()
        zoom.wait_for()
        page.wait_for_timeout(480)
    zoom.click()
    options=page.locator('.nk-zoom-options')
    page.wait_for_function("document.getAnimations().some(a=>a.id==='nk-zoom-open')")
    shot('zoom-motion')
    page.wait_for_timeout(300)
    z=zoom.bounding_box()
    b=options.bounding_box()
    gap=z['y']-b['y']-b['height']
    assert 6<=gap<=8,gap
    shot('zoom')
    page.keyboard.press('Escape')
    options.wait_for(state='detached')
    if not help_buttons.first.is_visible():
        page.locator('.st-right').first.click()
        page.wait_for_timeout(530)
    page.emulate_media(reduced_motion='reduce')
    help_buttons.first.click()
    assert pop.evaluate('el=>!el.getAnimations().length')
    page.goto(base+'#/about')
    pop.wait_for(state='detached')
    print('Help, deletion center offset, zoom gap',width,dx,gap,flush=True)
    page.close()


with sync_playwright() as pw:
    chrome=pw.chromium.launch(channel='chrome')
    for params in [(1440,900,'en'),(1024,768,'it'),(390,844,'zh')]:
        check(chrome,*params)
    chrome.close()
    assert not errors,errors
    print('PASS, no console or page errors')
