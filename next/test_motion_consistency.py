"""Real pointer hits, exact menu reversal poses and localized route first frames."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
init = """
localStorage.setItem('nkdb:welcome:4','seen')
localStorage.setItem('nkdb:workspace-tour:1','done')
localStorage.setItem('designerdb:v1:lang','zh')
localStorage.setItem('nkdb.motion.v1','{"mode":"full","speed":1}')
window.freeze=null
window.cues=[]
window.tables=[]
window.samples=[]
window.observeRoute=false
const animate=Element.prototype.animate
Element.prototype.animate=function(frames, opts){
  const a=animate.call(this,frames,opts)
  if(a.id==='nk-tool-title'){
    const {duration,easing,delay}=a.effect.getTiming()
    cues.push([document.body.dataset.route,duration,easing,delay])
  }
  if(this.matches('.tr-table'))tables.push(frames[0].opacity)
  if(freeze!==null && this.closest('.nk-select-list,.nk-morph,.nk-fly')){
    a.pause()
    a.currentTime=freeze*a.effect.getTiming().duration
  }
  return a
}
window.sample=()=>{
  const shell=document.querySelector('.nk-select-list,.nk-morph')
  const content=document.querySelector('.nk-fly,.nk-morph-exit,.nk-select-head')
  const arrow=document.querySelector('.nk-select-head i,.nk-morph-arrow')
  const c=content&&getComputedStyle(content),s=getComputedStyle(shell)
  return [s.clipPath,s.transform,s.opacity,arrow&&getComputedStyle(arrow).transform,c?.opacity,c?.translate]
}
window.frame=()=>new Promise(r=>requestAnimationFrame(r))
window.settle=async()=>{
  for(let i=0,quiet=0;i<240;i++){
    await frame()
    if(document.getAnimations().some(a=>a.playState==='running'&&isFinite(a.effect.getTiming().iterations)))quiet=0
    else if(++quiet===3)return
  }
  throw Error('animation still running')
}
addEventListener('nk:route-ready',()=>{
  if(!observeRoute||document.body.dataset.route!=='translater')return
  const read=()=>{
    const title=document.querySelector('.tool-title')
    const table=document.querySelector('.tr-table')
    samples.push([title.textContent,title.offsetWidth,getComputedStyle(table).opacity,
      getComputedStyle(view).opacity,getComputedStyle(view).transform])
    if(observeRoute)requestAnimationFrame(read)
  }
  read()
})
"""


def reverse(page, selector):
    trigger=page.locator(selector).first
    trigger.press('Enter')
    page.wait_for_selector('.nk-select-list,.nk-morph')
    page.evaluate('settle()')
    page.evaluate('freeze=.2')
    page.keyboard.press('Escape')
    mid=page.evaluate('sample()')
    page.evaluate('freeze=0')
    page.keyboard.press('Enter')
    resumed=page.evaluate('sample()')
    assert mid==resumed,(selector,mid,resumed)
    assert page.locator('.nk-select-list,.nk-morph').count()==1
    page.evaluate("""()=>{
      freeze=null
      document.getAnimations().filter(a=>a.playState==='paused').forEach(a=>a.play())
      return settle()
    }""")
    page.keyboard.press('Escape')
    page.evaluate('settle()')
    assert trigger.evaluate("e=>e===document.activeElement && !e.hasAttribute('data-nk-covered')")
    assert not page.locator('.nk-select-list,.nk-morph,.nk-morph-exit').count()
    print('PASS reversal',selector,mid,flush=True)


def edge_click(page):
    el=page.locator('[data-do=new]').first
    rect=el.bounding_box()
    # Moving outside before release must still cancel an actual press.
    page.mouse.move(rect['x']+3,rect['y']+rect['height']/2)
    page.mouse.down()
    page.mouse.move(1,1)
    page.mouse.up()
    page.evaluate('settle()')
    assert not page.locator('dialog[open]').count()
    page.mouse.move(rect['x']+2,rect['y']+rect['height']/2)
    page.mouse.down()
    page.evaluate('settle()')
    assert el.bounding_box()==rect,(rect,el.bounding_box())
    page.mouse.up()
    page.wait_for_selector('dialog.ws-dialog[open]')
    page.keyboard.press('Escape')
    page.wait_for_selector('dialog.ws-dialog[open]',state='detached')
    page.evaluate('settle()')


def menu_policy(page):
    for disabled in ('hover','dialog','shared'):
        page.evaluate("d=>nkMotion.configure({mode:'full',speed:2,disabled:[d]})",disabled)
        for selector in ('#sort','.nk-project-menu summary'):
            page.evaluate("freeze=0")
            page.locator(selector).first.press('Enter')
            shell=page.locator('.nk-select-list,.nk-morph')
            times=shell.evaluate("n=>n.getAnimations().map(a=>a.effect.getTiming().duration)")
            if disabled=='hover':
                assert times and all(100<=t<=120 for t in times),times
            else:
                assert not times,(selector,disabled,times)
            page.evaluate("freeze=null")
            page.keyboard.press('Escape')
            page.evaluate('settle()')
    page.evaluate("nkMotion.configure({mode:'full',speed:1,disabled:[]})")


with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
    for width in (390,1440):
        page=browser.new_page(viewport=dict(width=width,height=900), service_workers='block')
        errors=[]
        page.on('pageerror',lambda error: errors.append(str(error)))
        page.set_default_timeout(12000)
        page.add_init_script(init)
        page.goto(base+'#/tools/projects')
        page.locator('#sort').wait_for()
        page.evaluate('document.fonts.ready')
        page.evaluate('settle()')
        edge_click(page)
        reverse(page,'#sort')
        if width==1440:
            reverse(page,'#card-view')
            reverse(page,'.nk-project-menu summary')
            menu_policy(page)
            page.locator('.ws-shell aside a[href="#/tools/report"]').click()
            page.locator('#paper').wait_for()
            page.evaluate('settle()')
            reverse(page,'#paper')
            page.locator('.ws-shell aside a[href="#/tools/projects"]').click()
            page.locator('#sort').wait_for()
            page.evaluate('settle()')
            assert page.evaluate('cues.map(c=>c[0])')==['report','projects']
            page.evaluate('cues.length=0')
        page.evaluate('observeRoute=true')
        page.locator('.ws-shell aside a[href="#/tools/translater"]').click()
        page.wait_for_function("samples.length>=3")
        page.evaluate('settle()')
        page.evaluate('observeRoute=false')
        rows=page.evaluate('samples')
        assert len({tuple(row) for row in rows})==1,rows[:5]
        assert 'ER 转' in rows[0][0] and rows[0][2:]==['1','1','none'], rows[0]
        assert page.evaluate('tables.length')==0
        print('PASS edge hit and localized first frame',width,len(rows),rows[0],flush=True)
        if width==1440:
            reverse(page,'.dd-file-sum')
            reverse(page,'[data-menu-trigger]')
            for target in ['noer','ra','er','account']:
                page.locator('[data-menu-trigger]').press('Enter')
                path=('#/' if target=='account' else '#/tools/')+target
                page.locator(f'.nk-nav-options a[href="{path}"]').press('Enter')
                page.wait_for_function('key=>document.body.dataset.route===key',arg='login' if target=='account' else target)
                if target=='account':
                    page.locator('.nk-providers').wait_for()
                page.evaluate('settle()')
                if target=='er':
                    reverse(page,'#erZoom select')
            cues=page.evaluate('cues')
            assert [v[0] for v in cues]==['translater','noer','ra','er','login'],cues
            assert len({tuple(v[1:]) for v in cues})==1 and cues[0][1]==280,cues
            print('PASS matching route cues',[(v[0],v[1]) for v in cues],flush=True)
        else:
            page.locator('[data-tr=add-table]').first.click()
            page.wait_for_function('tables.length>0')
            assert page.locator('.tr-table').count()==2
        assert not errors,errors
        page.close()
