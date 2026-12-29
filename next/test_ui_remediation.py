"""Production build checks. Use isolated Chrome profiles and real native controls."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

url=os.getenv('TEST_URL','http://localhost:4174/')
out=Path(os.environ['NKDB_EVIDENCE'])
errors=[]

def new(route='er',w=1440,h=900,lang='en',dark=False,contrast=False):
    p=browser.new_page(viewport=dict(width=w,height=h),service_workers='block',has_touch=w<=844)
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    p.set_default_timeout(5800)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','LANG')
      localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full',speed:.5}))""".replace('LANG',lang))
    p.goto(url+'#/tools/'+route)
    p.wait_for_function('!!window.nkMotion')
    p.evaluate('opts=>DDB_BOOT.theme(opts)',dict(dark=dark,contrast=contrast))
    p.wait_for_timeout(880)
    return p

def shot(p,name):
    p.screenshot(path=out/(name+'.png'))

def fade(p,key,layer='.nk-morph'):
    p.wait_for_timeout(540)
    p.wait_for_selector(layer.split()[0])
    if layer.startswith('#er'):
        b=p.locator('#erCanvas').bounding_box()
        p.mouse.click(b['x']+34,b['y']+54)
    else:
        p.mouse.click(4,4)
    data=p.evaluate("""sel=>{
        window.dispatchEvent(new Event('resize'))
        const el=document.querySelector(sel)
        if(!el)return null
        const a=el.getAnimations().find(a=>a.effect.getKeyframes().at(-1).opacity==='0')
        if(!a)return null
        a.pause()
        const frames=[0,.35,.55,.72,.91,.999].map(t=>{
          a.currentTime=t*a.effect.getTiming().duration
          return +getComputedStyle(el).opacity
        })
        a.currentTime=.35*a.effect.getTiming().duration
        window.flight=a
        return frames
    }""",layer)
    print(key,data,flush=True)
    assert data and data[0]>.95 and data[-1]<.05 and any(.01<x<.99 for x in data)
    shot(p,key+'-exit')
    p.evaluate('flight.play()')
    p.wait_for_selector(layer,state='detached')

def menus():
    p=new()
    for current,dest in [('er','translater'),('translater','noer'),('noer','ra'),('ra','er'),('er','changelog')]:
        if dest!='changelog':
            p.locator('.dd-file-menu summary').first.click()
            fade(p,current+'-file')
            if current=='translater':
                p.locator('.tr-exports summary').click()
                fade(p,'tr-export')
                p.locator('.tr-table-name').first.fill('Customer')
                f=p.locator('.tr-attr-input').first
                f.fill('id, name')
                f.press('Enter')
                p.locator('.tr-chip').first.click()
                fade(p,'tr-chip','#trMenu .nk-menu-body')
            p.locator('.nk-navigation summary').click()
            fade(p,current+'-nav')
        p.locator('.nk-navigation summary').click()
        p.wait_for_timeout(510)
        p.locator('.nk-navigation a[href$="/'+dest+'"]').click()
        p.wait_for_selector('[data-shared-view="'+dest+'"]',state='attached')
        shot(p,'route-'+dest)
        p.wait_for_selector('[data-shared-view],.nk-morph',state='detached')
        print('transition',dest,flush=True)
    p.goto(url+'#/tools/projects')
    for s,k in [('.nk-export summary','export'),('.nk-project-menu summary','project-menu'),('#sort','sort')]:
        p.locator(s).first.click()
        fade(p,k,'.nk-select-list' if k=='sort' else '.nk-morph')
    p.close()

def relation():
    p=new('projects')
    p.evaluate("""()=>{WS.save('er',{model:{name:'Demo',entities:[0,1].map(i=>({id:'e'+i,name:'Node'+i,x:500*i,y:50,attributes:[],fks:[]})),
       relationships:[{id:'r',name:'Link',x:240,y:160,attributes:[],participants:[0,1].map(i=>({id:'p'+i,entityId:'e'+i,role:'',min:i,max:'N'}))}],isas:[]},
       view:{x:85,y:85,s:.9}});location.hash='#/tools/er'}""")
    p.wait_for_selector('#erOverlay [data-pid=p0]')
    p.wait_for_timeout(600)
    p.locator('#erOverlay [data-pid=p0]').first.click()
    fade(p,'cardinality','#erEdgeMenu .nk-menu-body')
    p.locator('#erNodes [data-node=r]').first.click(force=True)
    fade(p,'relation','#erMenu .nk-menu-body')
    p.close()


def fold(p,sel,name):
    head=p.locator(sel).first
    head.scroll_into_view_if_needed()
    for opening in [True,False]:
        heights=head.evaluate("""async el=>{
          const box=el.parentElement
          const a=[box.offsetHeight]
          el.click()
          for(let i=0;i<64;i++){
            await new Promise(requestAnimationFrame)
            a.push(box.offsetHeight)
          }
          return a
        }""")
        print(name,opening,heights[0],heights[-1],len(set(heights)),flush=True)
        assert len(set(heights))>=3 and (heights[-1]>heights[0])==opening
    head.focus()
    head.press('Enter')
    p.wait_for_timeout(125)
    shot(p,name+'-mid')
    p.wait_for_timeout(510)
    shot(p,name)
    head.press('Space')
    p.wait_for_timeout(93)
    shot(p,name+'-closing')
    head.press('Space')
    p.wait_for_timeout(570)
    assert head.evaluate('el=>el.parentElement.open && !el.parentElement.style.height')

def controls():
    for w,h,lang,dark,hc in [(1440,900,'en',False,False),(900,700,'it',True,False),(844,390,'zh',False,True),(390,844,'it',False,False)]:
        p=new('er',w,h,lang,dark,hc)
        bar=p.locator('.nk-outline-filter')
        if w<=1024:
            p.locator('.st-left').first.click()
            head=p.locator('.m-acc:has(.nk-outline-filter) .m-acc-head').first
            if head.get_attribute('aria-expanded')=='false':head.click()
        bar.wait_for()
        p.wait_for_timeout(600)
        sizes=bar.locator('button').evaluate_all("bs=>bs.map(b=>[b.offsetTop,b.scrollWidth-b.clientWidth])")
        print('segments',w,sizes,flush=True)
        assert len(sizes)==4 and len(set(a for a,b in sizes))==1 and max(b for a,b in sizes)<=1
        bar.locator('button').nth(2).click()
        assert bar.locator('i').evaluate("e=>!!e.getAnimations().length")
        shot(p,'filters-'+str(w))
        p.wait_for_timeout(460)
        assert bar.locator('button').nth(2).get_attribute('aria-pressed')=='true'
        shot(p,'filters-'+str(w)+'-stable')
        if w<=700:
            gap=p.evaluate("""()=>{
                const sheet=document.querySelector('.tool-left').getBoundingClientRect()
                return Math.min(...Array.from(document.querySelectorAll('.side-toggle'),el=>el.getBoundingClientRect().top))-sheet.bottom
            }""")
            print('active sheet clearance',w,gap,flush=True)
            assert gap>=4
        if w==1440:
            p.locator('[data-tab=checks]').click()
            p.wait_for_timeout(620)
            fold(p,'.nk-review-fold summary','checks')
        p.goto(url+'#/tools/settings')
        p.wait_for_selector('.workspace-prefs .nk-section summary')
        p.wait_for_timeout(640)
        if w==1440:fold(p,'.workspace-prefs .nk-section summary','backup')
        else:p.locator('.workspace-prefs .nk-section summary').first.click()
        p.wait_for_timeout(560)
        f=p.locator('.nk-file-choice').first
        f.scroll_into_view_if_needed()
        assert f.locator('label').inner_text().strip()==dict(en='Choose file',it='Scegli file',zh='选择文件')[lang]
        assert p.locator('.nk-file-choice input[type=file]').count()==3
        f.locator('input').set_input_files(dict(name='NKDB-test.json',mimeType='application/json',buffer=b'{}'))
        p.wait_for_timeout(320)
        assert 'NKDB-test.json' in f.inner_text() and '2 B' in f.inner_text()
        assert f.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        shot(p,'backup-'+str(w))
        f.locator('button').click()
        assert f.locator('input').evaluate('e=>!e.files.length && document.activeElement===e')
        p.close()

def projects():
    for w,h,lang,dark,hc in [(1440,900,'en',False,False),(900,700,'it',True,False),(844,390,'zh',False,True),(390,844,'it',False,False)]:
        p=new('projects',w,h,lang,dark,hc)
        p.evaluate("""async()=>{WS.save('notes',{text:'example'})
          WS.save('er',{model:{name:'University',entities:['Student','Course'].map((name,i)=>({name,id:'e'+i,x:500*i,y:50,fks:[],attributes:[{id:'a'+i,name:'id',key:true,type:'int'}]})),
            relationships:[{id:'r',name:'Enrols',x:250,y:150,attributes:[],participants:[0,1].map(i=>({id:'p'+i,entityId:'e'+i,role:'',min:i,max:'N'}))}],isas:[]}})
          await WS.snapshot('First')
          await WS.snapshot('Second')
          const id=await WS.create('University',{},null)
          WS.meta({tags:'Design,SQL',star:true,description:'Students and courses',folder:'ER'},id)
        }""")
        p.reload()
        p.wait_for_selector('.nk-manage')
        p.evaluate('opts=>DDB_BOOT.theme(opts)',dict(dark=dark,contrast=hc))
        p.wait_for_timeout(710)
        box=p.locator('article[data-card]:not(.ws-active)').first
        bounds=box.evaluate("""el=>['button[data-do^="open:"]','.nk-manage summary'].map(sel=>{
          const {x,y,width,height}=el.querySelector(sel).getBoundingClientRect();return [x,y,width,height]})""")
        print('buttons',w,bounds,flush=True)
        a,b=bounds
        assert abs(a[1]-b[1])<=2 and abs(a[2]-b[2])<=2 and a[0]+a[2]<b[0] and abs(a[3]-b[3])<=1
        if w==1440:fold(p,'article:not(.ws-active)[data-card] .nk-manage summary','manage')
        else:box.locator('.nk-manage summary').click()
        p.wait_for_timeout(560)
        box.locator('.nk-card-group').last.scroll_into_view_if_needed()
        assert box.locator('.nk-card-group').count()==3
        assert box.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        measure(p,'card-'+str(w),'article[data-card] h2,article[data-card] p','article[data-card] button,article[data-card] summary,.nk-card-tags span,.nk-card-state')
        shot(p,'cards-'+str(w))
        if w==1440:
            fold(p,'article.ws-active .ws-versions > summary','history')
            p.select_option('#card-view','list')
            p.wait_for_timeout(710)
            shot(p,'list')
        p.goto(url+'#/tools/report')
        p.wait_for_selector('#paperBody')
        p.wait_for_timeout(820)
        p.locator('.ws-er-import').evaluate("""el=>{
          const d=new DataTransfer()
          d.items.add(new File(['{}'],'class.er'))
          el.dispatchEvent(new DragEvent('dragover',{dataTransfer:d,bubbles:true,cancelable:true}))
        }""")
        p.wait_for_selector('.nk-drop-ready')
        p.wait_for_timeout(360)
        measure(p,'report-'+str(w),'#paperBody h1,#paperBody h2,.nk-paper-grid label','.nk-paper-actions button,.ws-er-import button')
        shot(p,'drag-'+str(w))
        p.locator('.ws-er-import').dispatch_event('dragleave')
        for sel,value in [('#outlang','1'),('#orientation','landscape'),('#paper','A3')]:
            p.select_option(sel,value=value)
            assert p.locator('#paperBody').evaluate("el=>el.getAnimations().some(a=>a.effect.getKeyframes().some(k=>k.transform))")
            if sel=='#paper':
                p.wait_for_timeout(100)
                shot(p,'paper-mid-'+str(w))
            p.wait_for_timeout(420)
        p.locator('#paperBody').evaluate("el=>el.scrollIntoView({block:'start'})")
        p.wait_for_timeout(240)
        assert p.locator('#paperBody h3').count()>=2
        shot(p,'paper-'+str(w))
        if w==1440:
            # Headless Chrome cannot accept the OS save sheet. Verify cancellation
            # first, then exercise the real Blob download fallback.
            p.evaluate("""()=>{window.showSaveFilePicker=async()=>{throw new DOMException('Cancel','AbortError')}}""")
            p.locator('[data-do=word]').click()
            p.wait_for_timeout(120)
            assert not p.locator('[data-do=word] .nk-ack').count()
            p.evaluate("()=>{window.showSaveFilePicker=undefined}")
            with p.expect_download() as downloading:
                p.locator('[data-do=word]').click()
            assert downloading.value.suggested_filename.endswith('.html')
            assert 'Student' in downloading.value.path().read_text(encoding='utf-8')
            p.wait_for_selector('[data-do=word] .nk-ack')
            p.evaluate("""()=>{window.print=()=>window.dispatchEvent(new Event('beforeprint'))}""")
            p.locator('[data-do=print]').click()
            assert p.locator('[data-do=print] .nk-ack').inner_text()=='Preview'
        assert not p.locator('.nk-drop-ready').count()
        p.close()

def silent():
    for route in ['er','translater','noer','ra','projects','report','settings']:
        p=new(route)
        p.evaluate("""()=>{
          document.documentElement.dataset.roomStatic='1'
          window.dispatchEvent(new Event('nk:room-motion'))
          window.framesCount=[]
          function measure(){
            framesCount.push(document.getAnimations().length+nkMotion.count())
            requestAnimationFrame(measure)
          }
          requestAnimationFrame(measure)
        }""")
        if route=='settings':
            p.locator('.workspace-prefs .nk-section summary').first.click()
        elif route=='projects':
            p.locator('.nk-manage summary').first.click()
            p.locator('.ws-versions summary').first.click()
        elif route=='report':
            p.select_option('#paper','A3')
        else:
            p.locator('.dd-file-menu summary').first.click()
            p.mouse.click(4,4)
            if route=='er':
                p.locator('.nk-outline-filter button').nth(1).click()
                p.locator('[data-tab=checks]').click()
                p.locator('.nk-review-fold summary').first.click()
        p.wait_for_timeout(240)
        counts=p.evaluate('framesCount')
        print('static',route,len(counts),max(counts),flush=True)
        assert not any(counts)
        p.close()

def measure(p,name,copy,actions):
    values=p.evaluate("""([copy,actions])=>{
      const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
      function luminance(){
        const [r,g,b]=Array.from(c.getImageData(0,0,1,1).data,x=>x/255).map(t=>t<=.04045?t/12.92:((t+.055)/1.055)**2.4)
        return .2126*r+.7152*g+.0722*b+.05
      }
      function ratio(el){
        const layers=['white']
        for(let e=el;e;e=e.parentElement)layers.splice(1,0,getComputedStyle(e).backgroundColor)
        for(const color of layers){c.fillStyle=color;c.fillRect(0,0,1,1)}
        const a=luminance()
        c.fillStyle=getComputedStyle(el).color;c.fillRect(0,0,1,1)
        const b=luminance()
        return [Math.max(a/b,b/a),el.textContent.slice(0,26)]
      }
      return [copy,actions].map(sel=>Array.from(document.querySelectorAll(sel)).filter(e=>e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&!e.disabled).map(ratio).sort((a,b)=>a[0]-b[0])[0])
    }""",[copy,actions])
    print('contrast',name,values,flush=True)
    assert values[0][0]>=7 and values[1][0]>=4.5,values

def fallback():
    for engine in (pw.firefox,pw.webkit):
        other=engine.launch()
        try:
            p=other.new_page(viewport=dict(width=1250,height=800),service_workers='block')
            p.set_default_timeout(6500)
            p.on('pageerror',lambda e:errors.append(str(e)))
            p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
              localStorage.setItem('nkdb:workspace-tour:1','done')
              localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full'}))""")
            p.goto(url+'#/tools/projects')
            button=p.locator('.nk-manage summary').first
            button.wait_for()
            p.wait_for_timeout(650)
            native=p.evaluate("CSS.supports('interpolate-size:allow-keywords')&&CSS.supports('selector(details::details-content)')")
            print(engine.name,'native',native,flush=True)
            button.focus()
            for key,opened in [('Enter',True),('Space',False),('Enter',True)]:
                button.press(key)
                p.wait_for_timeout(410)
                assert button.evaluate("e=>e.parentElement.open && !e.parentElement.style.height")==opened
            button.press('Enter')
            p.wait_for_timeout(60)
            button.press('Enter')
            p.wait_for_timeout(540)
            assert button.evaluate("e=>e.parentElement.open && !e.parentElement.style.height")
            shot(p,'manage-'+engine.name)
            p.emulate_media(reduced_motion='reduce')
            p.wait_for_timeout(260)
            button.press('Space')
            assert button.evaluate("e=>!e.parentElement.open && !e.parentElement.getAnimations({subtree:true}).length")
        finally:
            other.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for func in os.getenv('NK_CASES','menus relation controls projects silent').split():
        try:
            globals()[func]()
        except Exception:
            import traceback
            traceback.print_exc()
            errors.append(func)
    browser.close()
    assert not errors,errors
    print('PASS UI remediation')
