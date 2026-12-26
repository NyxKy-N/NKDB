"""Production Chrome checks for route ownership, modal continuity and the scroll portal."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base=os.environ.get('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
out=Path(os.environ['NKDB_EVIDENCE'])
out.mkdir(parents=True,exist_ok=True)
errors=[]
sizes=[(1440,900,'en',False,False),(900,700,'it',True,False),
       (844,390,'zh',False,True),(390,844,'it',False,False)]

def new(browser,w,h,lang):
    p=browser.new_page(viewport=dict(width=w,height=h),service_workers='block',has_touch=w<=844)
    p.set_default_timeout(8500)
    p.on('pageerror',lambda error:errors.append(str(error)))
    p.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','LANG')
      localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full'}))""".replace('LANG',lang))
    return p

def hit(p):
    p.wait_for_function("""()=>['.app-header .brand','.nk-navigation summary'].every(s=>{
      const a=document.querySelector(s),b=a.getBoundingClientRect()
      return b.width&&b.height&&!a.closest('[inert]')&&a.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
    })""")
    assert not p.locator('#nk-landing,[data-landing-curtain],.nk-modal-exit,.nk-morph,#nk-select-list').count()

def projects(p):
    p.locator('.nk-navigation summary').click()
    p.locator('.nk-navigation a[href="#/tools/projects"]').click()

def stress(browser):
    p=new(browser,1440,900,'en')
    p.goto(base+'#/tools/projects')
    p.wait_for_selector('#sort')
    targets={'er':'#erCanvas','translater':'#trSrc','noer':'#noerCanvas','ra':'#raCanvas'}
    for n in range(24):
        tool=list(targets)[n%4]
        p.evaluate("k=>location.hash='#/tools/'+k",tool)
        p.wait_for_selector(targets[tool])
        hit(p)
        if n%3==0:
            p.locator('.nk-language summary').click()
        home=n%5==0
        if home:p.locator('.app-header .brand').click()
        else:projects(p)
        if home:
            p.wait_for_selector('#nk-landing')
            p.evaluate("location.hash='#/tools/projects'")
        p.wait_for_selector('#sort')
        assert p.evaluate("!document.querySelector('#view').inert")
        if n%4==0:
            p.locator('.nk-project-menu summary').click()
            p.locator('[data-project-settings]').click()
            p.wait_for_selector('.workspace-prefs')
            p.keyboard.press('Escape')
            p.evaluate("location.hash='#/about'")
            p.wait_for_url('**/#/changelog')
            p.wait_for_selector('.release-list')
            p.evaluate("location.hash='#/tools/report'")
            p.wait_for_selector('#paperBody')
    print('24 editor cycles, 48 hit tests',errors,flush=True)
    p.close()

def run(browser,w,h,lang,dark,hc):
    p=new(browser,w,h,lang)
    def shot(name,wait=320):
        p.wait_for_timeout(wait)
        p.screenshot(path=out/f'{w}-ux-{name}.png')
    def check_contrast(name,copy,actions):
        minima=p.evaluate('''sels=>{
          const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
          function lum(){
            const [r,g,b]=Array.from(ctx.getImageData(0,0,1,1).data,x=>x/255).map(t=>t<=.04045?t/12.92:((t+.055)/1.055)**2.4)
            return .2126*r+.7152*g+.0722*b+.05
          }
          function ratio(el){
            const layers=[]
            for(let e=el;e;e=e.parentElement)layers.unshift(getComputedStyle(e).backgroundColor)
            for(const color of ['white',...layers]){ctx.fillStyle=color;ctx.fillRect(0,0,1,1)}
            const a=lum()
            ctx.fillStyle=getComputedStyle(el).color;ctx.fillRect(0,0,1,1)
            const b=lum()
            return Math.max(a/b,b/a)
          }
          return sels.map(s=>Math.min(...Array.from(document.querySelectorAll(s)).filter(e=>e.offsetWidth&&!e.disabled).map(ratio)))
        }''',[copy,actions])
        print(w,name,minima,flush=True)
        if not (minima[0]>=7 and minima[1]>=4.5):errors.append((w,name,minima))
    def sizes_of(sel):
        return p.locator(sel).evaluate_all("""els=>els.filter(el=>el.offsetWidth).map(el=>{
          const s=getComputedStyle(el)
          return [el.id||el.className,s.fontSize,s.fontWeight,s.lineHeight,s.borderRadius,el.offsetHeight]
        })""")
    p.goto(base)
    f=p.frame_locator('#nk-landing')
    f.locator('#intro.active').wait_for()
    frame=p.frames[1]
    p.locator('#nk-intro').wait_for(state='hidden')
    if w>844:f.locator('header .pill').hover()
    shot('cta')
    frame.evaluate("lenis.scrollTo(portal,{immediate:true,offset:-innerHeight*.72})")
    frame.wait_for_function('loaded')
    shot('footer',1750)
    assert frame.evaluate("document.querySelector('header').classList.contains('hide')")
    for t in [-.25,.25,.83]:
        frame.evaluate("t=>lenis.scrollTo(dock.offsetTop+t*innerHeight,{immediate:true})",t)
        shot('dock'+str(t),120)
        assert p.evaluate("""()=>{const v=document.querySelector('#view'),b=v.getBoundingClientRect(),r=v.querySelector('h1').getBoundingClientRect()
          return v.inert&&b.y>=-1&&r.top>=b.y&&r.bottom<innerHeight&&v.style.clipPath.startsWith('inset(0')}""")
    frame.evaluate("requestAnimationFrame(()=>lenis.scrollTo('bottom',{immediate:true}))")
    p.wait_for_url('**/#/tools/projects')
    p.evaluate('opts=>DDB_BOOT.theme(opts)',dict(dark=dark,contrast=hc))
    shot('projects')
    check_contrast('hub','.ws-shell h1,.ws-cards h2,.nk-connections summary','.nk-project-actions>button,.nk-project-menu summary')
    metrics=sizes_of('.nk-space-trigger,#card-view,#sort,.nk-project-menu summary,.nk-export summary')
    p.locator('.nk-connections').scroll_into_view_if_needed()
    shot('connections')
    # Measure menu and settings entry without a screenshot interrupting rAF.
    p.evaluate('''()=>{window.gaps=[];let last=0
      function sample(now){if(last)gaps.push(now-last);last=now;if(gaps.length<130)requestAnimationFrame(sample)}
      requestAnimationFrame(sample)
    }''')
    p.locator('.nk-project-menu summary').click()
    p.locator('[data-project-settings]').click()
    p.wait_for_selector('.workspace-prefs>article')
    p.wait_for_function('gaps.length===130')
    shot('settings')
    metrics+=sizes_of('.workspace-prefs select')[:1]
    sampled=p.evaluate("""()=>{
      const el=document.querySelector('.modal')
      el.querySelector('[data-close]').click()
      const a=el.getAnimations().find(x=>x.id==='nk-dialog-exit')
      if(!a)return null
      const time=a.effect.getTiming().duration
      for(const node of [el,el.parentElement])for(const x of node.getAnimations()){
        x.pause();x.currentTime=.56*x.effect.getTiming().duration
      }
      return [time,+getComputedStyle(el).opacity,el.innerText.length,el.closest('[inert]')!=null]
    }""")
    if sampled:
        assert 0<sampled[1]<1 and sampled[2]>10 and sampled[3],sampled
        shot('closing',5)
        p.evaluate("document.querySelectorAll('.nk-modal-exit,.nk-modal-exit .modal').forEach(e=>e.getAnimations().forEach(a=>a.play()))")
    elif not hc:raise AssertionError('missing close')
    p.wait_for_selector('.modal',state='detached')
    shot('closed',50)
    print(w,'rAF sample',p.evaluate('''()=>{const x=gaps.slice().sort((a,b)=>a-b)
      return [x.length,x[Math.floor(x.length*.5)],x[Math.floor(x.length*.95)],x.filter(t=>t>50).length]}'''),flush=True)
    p.locator('[data-card] [data-do^="open:"]').first.click()
    p.wait_for_selector('#erCanvas')
    shot('er',240)
    metrics+=sizes_of('.dd-file-menu summary,.nk-language summary,.nk-navigation summary')
    for key in ['translater','noer','ra']:
        if w==1440:hit(p)
        p.locator('.nk-navigation summary').click()
        p.locator('.nk-navigation a[href$="/'+key+'"]').click()
        p.wait_for_selector('body[data-route='+key+'] '+{'translater':'#trSrc','noer':'#noerCanvas','ra':'#raCanvas'}[key],state='attached')
        p.locator('.nk-navigation summary').wait_for()
        shot(key,110)
    projects(p)
    p.wait_for_selector('#sort')
    shot('return',80)
    p.wait_for_selector('[data-shared-view]',state='detached')
    shot('returned',50)
    assert p.locator('[data-card]').first.is_visible()
    p.locator('aside a[href="#/tools/report"]').click()
    p.wait_for_selector('#paperBody')
    metrics+=sizes_of('#outlang,#paper,#orientation')
    shot('report')
    p.locator('.nk-project-menu summary').click()
    p.locator('.nk-project-options [data-device-account]').click()
    p.wait_for_selector('.nk-providers')
    shot('login',630)
    check_contrast('login','.nk-account h1,.nk-account label','.nk-providers button')
    p.locator('.nk-account nav a[href="#/tools/projects"]').click()
    p.wait_for_selector('#sort')
    p.locator('.nk-project-menu summary').click()
    p.locator('.nk-project-options a[href="#/changelog"]').click()
    p.wait_for_selector('.release-list summary')
    shot('history',520)
    check_contrast('history','.release-title,.release-list li span,.release-list li b','.release-shortcuts button,.to-latest')
    p.locator('.more-releases').click()
    assert p.locator('.release-list [data-version]').count()==20
    assert p.evaluate("document.activeElement===document.querySelectorAll('.release-list summary')[10]")
    shot('older',115)
    p.locator('[data-filter=fix]').click()
    assert p.locator('.release-filters select').input_value()=='fix'
    shot('filtered')
    if w==1440:
        p.evaluate('''()=>{
          document.documentElement.dataset.roomStatic='1'
          window.dispatchEvent(new Event('nk:room-motion'))
        }''')
        p.locator('[data-filter=fix]').click()
        counts=p.evaluate('''async()=>{
          const frames=[]
          for(let i=0;i<24;i++){
            await new Promise(requestAnimationFrame)
            frames.push([document.getAnimations().length,nkMotion.count()])
          }
          return frames
        }''')
        assert counts==[[0,0]]*24,counts
        print('history static 24 frames',counts[-1],flush=True)
        p.evaluate('''()=>{
          delete document.documentElement.dataset.roomStatic
          window.dispatchEvent(new Event('nk:room-motion'))
        }''')
    # Only the two halves of the unified toolbar pill have fully rounded ends.
    for name, _, weight, _, radius, height in metrics:
        expected = '999px' if name in ('nk-lang-key', 'dd-menu-btn') else ('16px' if w<=844 else '15px')
        assert weight == '550' and radius == expected and height >= 36, metrics
    print(w,'close',sampled,'controls',metrics,'errors',errors,flush=True)
    p.locator('.nk-project-menu summary').click()
    p.locator('.nk-project-options a[href="#/"]').click()
    f.locator('#intro.active').wait_for()
    p.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    cases=os.getenv('NK_UX','stress 1440 900 844 390').split()
    import traceback
    for case in cases:
        try:
            if case=='stress':stress(browser)
            else:run(browser,*next(row for row in sizes if str(row[0])==case))
        except Exception as exc:
            traceback.print_exc()
            errors.append((case,str(exc)[:240]))
            for context in browser.contexts:
                for page in context.pages:page.screenshot(path=out/f'{case}-issue.png')
                context.close()
    assert not errors,errors
    browser.close()
