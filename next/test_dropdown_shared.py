"""Playwright checks against next/dist. NKDB_EVIDENCE optionally captures full frames."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
base=os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
out=os.environ.get('NKDB_EVIDENCE')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    p=browser.new_page(viewport={'width':1440,'height':900},service_workers='block')
    p.set_default_timeout(5000)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en');localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full'}))""")
    p.add_init_script('''(()=>{
      const animate=Element.prototype.animate
      window.menuClips=[]
      Element.prototype.animate=function(keys,options){
        if(this.matches('.nk-morph,.nk-select-list') && Array.isArray(keys)){
          const masks=keys.filter(k=>k.clipPath).map(k=>k.clipPath.split('round ').at(-1))
          if(masks.length>1)menuClips.push(masks)
        }
        return animate.call(this,keys,options)
      }
    })()''')
    def shot(name,sel=None):
        if out:
            p.screenshot(path=Path(out)/(name+'.png'))
            if sel:p.locator(sel).first.screenshot(path=Path(out)/(name+'-detail.png'))
        print(name,errors,flush=True)
    def visit(tool,sel):
        p.goto(base+'#/tools/'+tool)
        p.wait_for_selector(sel)
        p.wait_for_timeout(600)
    def click(sel):p.locator(sel).first.click()
    def esc():
        p.keyboard.press('Escape')
        p.wait_for_timeout(235)
    def menu(sel,name):
        click(sel)
        p.wait_for_selector('.nk-fly')
        p.wait_for_timeout(350)
        shot(name,'.nk-morph')
    def select(sel,name):
        click(sel)
        p.wait_for_selector('.nk-select-list:popover-open')
        p.wait_for_timeout(300)
        assert p.locator('.nk-select-list [aria-selected=true]').count()==1
        assert p.locator(sel).first.get_attribute('aria-expanded')=='true'
        shot(name,'.nk-select-list')
    def pair(name,selector):
        p.wait_for_function("""selector=>{const a=document.querySelector(selector)?.getAnimations().find(a=>a.id.startsWith('nk-')||a.effect.target.dataset.sharedView)
            if(!a)return false
            window.held=document.getAnimations().filter(x=>x.playState==='running'&&Number.isFinite(x.effect.getComputedTiming().endTime))
            if(!held.includes(a))held.push(a)
            for(const x of held){x.pause();x.currentTime=Math.min(x.effect.getComputedTiming().endTime,a.effect.getTiming().duration*.35)}
            return true}""",arg=selector)
        shot(name+'-mid')
        p.evaluate('held.forEach(x=>x.play())')
        p.wait_for_timeout(500)
        shot(name+'-end')
    visit('projects','#card-view')
    menu('.nk-project-menu summary','project-menu')
    widths=p.locator('.nk-project-langs button').evaluate_all('els=>els.map(e=>e.offsetWidth)')
    assert max(widths)-min(widths)<=1,widths
    esc()
    select('#sort','sort')
    esc()
    masks=p.evaluate('menuClips')
    assert len(masks)>=4 and all(len(set(pair))==1 for pair in masks),masks
    select('#card-view','view')
    p.keyboard.press('End')
    p.keyboard.press('Enter')
    pair('cards','[data-card]')
    assert p.locator('#card-view').input_value()=='list'
    p.select_option('#card-view','cards')
    p.wait_for_timeout(400)
    click('[data-card] [data-do^="open:"]')
    pair('project-open','[data-shared-view=er]')
    menu('.nk-language summary','language')
    esc()
    menu('.nk-navigation summary','editor-menu')
    assert p.locator('.nk-fly [aria-current=page]').count()==1
    esc()
    menu('.dd-file-sum','file')
    click('.nk-drill')
    pair('drill','.nk-cascade:popover-open')
    shot('export','.nk-cascade')
    p.keyboard.press('ArrowLeft')
    p.wait_for_selector('.nk-drill[aria-expanded=false]')
    p.wait_for_selector('.nk-cascade',state='detached')
    esc()
    assert p.locator('.app-header .dd-nav-pill summary').evaluate_all(
        "els=>els.length===2&&els.every(e=>getComputedStyle(e).borderTopWidth==='0px')")
    shot('nav-pill','.app-header .dd-nav-pill')
    zoom=p.locator('#erZoom select')
    for delay in (340,35):
        zoom.click()
        p.wait_for_timeout(delay)
        zoom.click()
        p.wait_for_selector('.nk-select-list',state='detached')
        assert zoom.input_value()=='100' and zoom.get_attribute('aria-expanded')!='true'
    zoom.click()
    click('.nk-select-list [aria-selected=true]')
    p.wait_for_selector('.nk-select-list',state='detached')
    assert zoom.input_value()=='100'
    select('#erZoom select','zoom')
    s=p.locator('#erZoom select').bounding_box()
    r=p.locator('.nk-select-list').bounding_box()
    assert abs(r['x']+r['width']/2-s['x']-s['width']/2)<2 and 5<s['y']-r['y']-r['height']<9,(s,r)
    p.keyboard.press('ArrowDown')
    p.keyboard.press('Enter')
    p.wait_for_timeout(450)
    assert p.locator('#erZoom select').input_value()=='125'
    click('.tool-left .nk-grab')
    pair('dock','.nk-shared-frame')
    click('.tool-left .nk-grab')
    p.wait_for_timeout(500)
    click('[data-act=add-entity]')
    p.wait_for_timeout(450)
    click('.nk-map [aria-label=Size]')
    pair('minimap','.nk-map')
    assert not p.locator('.nk-shared-frame').count()
    click('#nk-save')
    p.wait_for_timeout(500)
    click('.nk-navigation summary')
    click('.nk-navigation a[href="#/tools/projects"]')
    pair('return','[data-shared-view=projects]')
    click('.ws-shell aside a[href="#/tools/report"]')
    pair('nav','.nk-nav-flight')
    click('#paperBody > [role=button]')
    pair('lightbox','.nk-lightbox')
    esc()
    p.wait_for_selector('.nk-lightbox',state='detached')
    click('.ws-shell aside a[href="#/tools/projects"]')
    click('[data-do=templates]')
    click('.nk-templates summary')
    click('[data-template=create]')
    pair('template','dialog[open]:not(.nk-templates)')
    esc();esc()
    visit('translater','.tr-table-name')
    p.locator('.tr-table-name').first.fill('Customer')
    entry=p.locator('.tr-attr-input').first
    entry.fill('id, name')
    entry.press('Enter')
    click('.tr-chip')
    pair('chip','#trMenu .nk-menu-body')
    click('#trMenu [data-chip-act=pk]')
    p.wait_for_selector('.tr-chip.pk')
    visit('er','#erCanvas')
    p.emulate_media(reduced_motion='reduce')
    p.wait_for_function("document.documentElement.dataset.nkMotion==='reduced'")
    click('#erZoom select')
    assert p.locator('.nk-select-list').evaluate('e=>!e.getAnimations({subtree:true}).length')
    esc()
    p.emulate_media(forced_colors='active')
    p.locator('#erZoom select').focus()
    p.keyboard.press('Home')
    assert not p.locator('.nk-select-list').count()
    p.goto(base+'#/')
    p.wait_for_timeout(550)
    assert not p.locator('.nk-select-list,.nk-shared-frame,.nk-morph').count()
    print('Console errors',errors)
    assert not errors
    browser.close()
