"""Targeted UI checks in an isolated profile, against the staged preview."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

base=os.environ.get('TEST_URL','http://localhost:4174/')
out=Path(os.environ['NKDB_EVIDENCE'])
phase=int(os.environ.get('NK_PHASE','1'))
errors=[]

def new(w,h,lang='en',seen=True):
    p=browser.new_page(viewport=dict(width=w,height=h),has_touch=w<=900,service_workers='block')
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    p.set_default_timeout(6200)
    p.add_init_script("""localStorage.setItem('designerdb:v1:lang','LANG')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full',speed:.5}))""".replace('LANG',lang))
    if seen:p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen')")
    return p

def shot(p,name):
    p.screenshot(path=out/(name+'.png'))

def drawer():
    p=new(390,844)
    p.goto(base+'#/tools/er')
    p.locator('.st-left').first.click()
    head=p.locator('.m-acc-head').first
    head.click()
    p.wait_for_timeout(520)
    assert p.locator('.m-acc-body').first.evaluate('e=>!e.inert')
    head.click()
    assert p.locator('.m-acc-body').first.evaluate('e=>e.inert && e.getAnimations().length>0')
    p.wait_for_timeout(360)
    grip=p.locator('.tool-left .sheet-grip').first
    b=grip.bounding_box()
    x,y=b['x']+34,b['y']+12
    p.mouse.move(x,y)
    initial=grip.evaluate('e=>e.parentElement.getBoundingClientRect().top')
    p.mouse.down()
    p.mouse.move(x,y+100,steps=6)
    p.evaluate("""()=>{window.samples=new Promise(resolve=>{
      const panel=document.querySelector('.tool-left'),grip=panel.querySelector('.sheet-grip')
      const at=()=>panel.getBoundingClientRect().top,ys=[at()]
      grip.addEventListener('pointerup',()=>{ys.push(at());requestAnimationFrame(()=>{
        ys.push(at());requestAnimationFrame(()=>resolve([...ys,at()]))})},{once:true})
    })}""")
    p.mouse.up()
    data=p.evaluate("window.samples")
    print('drawer y',initial,data,flush=True)
    assert abs(data[0]-initial-100)<2,(initial,data)
    assert all(a<=b+.1 for a,b in zip(data,data[1:])),data
    shot(p,'drawer-exit')
    p.wait_for_function("document.querySelector('.tool-left').inert")
    p.wait_for_timeout(350)
    assert p.evaluate("""()=>{const s=document.querySelector('.tool-canvas').style;return !s.scale&&!s.borderTopLeftRadius&&!s.transformOrigin}""")
    p.close()

def surfaces():
    p=new(1440,900)
    p.goto(base+'#/tools/er')
    p.wait_for_selector('#erCanvas')
    p.wait_for_timeout(650)
    p.locator('.nk-layout-open').click()
    p.locator('[data-dock=performance]').click()
    p.wait_for_timeout(540)
    p.locator('.nk-perf header button').first.click()
    assert p.locator('.nk-perf').evaluate('e=>e.getAnimations().some(a=>a.effect.getKeyframes().some(k=>k.translate))')
    shot(p,'monitor-flight')
    p.wait_for_timeout(550)
    p.locator('.nk-perf header button').last.click()
    p.wait_for_selector('.nk-perf-exit')
    p.wait_for_selector('.nk-perf-exit',state='detached')
    p.evaluate("""()=>{
      const b=document.querySelector('[data-act=add-entity]')
      for(let i=0;i<2;i++)b.dispatchEvent(new CustomEvent('nk:copied',{bubbles:true}))
      const a=b.querySelector('.nk-ack')
      window.ackCount=b.querySelectorAll('.nk-ack').length
      window.ackExit=new Promise(r=>setTimeout(()=>r(a.isConnected&&a.getAnimations().some(x=>x.effect.getKeyframes().some(k=>k.translate))),1290))
    }""")
    assert p.evaluate('ackCount===1')
    assert p.evaluate('ackExit')
    p.wait_for_selector('.nk-ack',state='detached')
    p.evaluate("""()=>{
      const el=document.createElement('input')
      el.type='range'
      el.id='test-slider'
      const wrap=document.createElement('div')
      wrap.className='workspace-prefs'
      wrap.append(el)
      document.body.append(wrap)
      el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))
    }""")
    assert p.locator('.nk-track-value').evaluate('e=>e.getAnimations().length>0')
    p.evaluate("window.dispatchEvent(new PointerEvent('pointerup'))")
    assert p.locator('.nk-track-value').evaluate('e=>e.getAnimations().length>0')
    p.wait_for_selector('.nk-track-value',state='detached')
    p.wait_for_function('nkMotion.count()===0')
    p.close()
    p=new(390,844,seen=False)
    p.goto(base+'#/')
    p.wait_for_selector('#nk-welcome[open]')
    p.locator('#nk-welcome footer button').first.click()
    p.wait_for_function("document.querySelectorAll('#nk-welcome details:not([open])').length===0")
    p.locator('#nk-welcome footer button').last.click()
    assert p.evaluate("document.getAnimations().some(a=>a.animationName==='nk-veil-out')")
    shot(p,'welcome-out')
    p.wait_for_selector('#nk-welcome',state='detached')
    p.close()
    print('PASS monitor, acknowledgement, slider, welcome')

def ink():
    p=new(1440,900)
    p.add_init_script("""window.tips=0
        const arc=CanvasRenderingContext2D.prototype.arc
        CanvasRenderingContext2D.prototype.arc=function(...args){
          if(this.canvas.classList?.contains('nk-node-sheet')&&args[2]>0)tips++
          return arc.apply(this,args)
        }""")
    p.goto(base+'#/tools/er')
    p.wait_for_selector('#erCanvas')
    p.wait_for_timeout(650)
    p.locator('[data-act=add-entity]').first.click()
    p.wait_for_function('window.tips>0')
    shot(p,'entity-stroke')
    p.locator('[data-act=link-isa]').first.click()
    b=p.locator('#erCanvas').bounding_box()
    p.mouse.move(b['x']+85,b['y']+100)
    layer=p.locator('.nk-link-ink')
    layer.wait_for()
    p.wait_for_function("""()=>{const el=document.querySelector('.nk-link-ink');return el&&el.getContext('2d').lineDashOffset!==0}""")
    shot(p,'link')
    p.keyboard.press('Escape')
    assert not layer.count()
    p.locator('[data-act=link-isa]').first.click()
    p.mouse.move(b['x']+150,b['y']+150)
    layer.wait_for()
    p.mouse.click(b['x']+150,b['y']+150,button='right')
    layer.wait_for(state='detached')
    p.close()
    print('PASS Canvas tip and link cancellation')

def inspector():
    for lang in ['en','it','zh']:
        p=new(1440,900,lang)
        p.goto(base+'#/about')
        p.wait_for_selector('.release-page')
        p.evaluate("""()=>{WS.save('er',{model:{name:'Example',entities:[
          {id:'one',name:'Student',x:30,y:100,attributes:Array.from({length:36},(_,i)=>({id:'a'+i,name:'Field '+i,key:i===0})),fks:[{id:'coursefk',refEntityId:'two',refAttrId:'courseid',relId:'rel',inPk:false}]},
          {id:'two',name:'Course',x:640,y:100,attributes:[{id:'courseid',name:'Code',key:true}],fks:[]}],
          relationships:[{id:'rel',name:'Enrols',x:330,y:80,participants:[{entityId:'two',id:'p0',role:'subject',min:0,max:'N'},{entityId:'one',id:'p1',role:'',min:1,max:'N'}],attributes:[]}],
          isas:[],locked:[]},view:{x:70,y:110,s:0.75}});location.hash='#/tools/er'}""")
        p.wait_for_selector('#erNodes [data-node=one]',state='attached')
        p.wait_for_timeout(650)
        host=p.locator('#erTabInsp')
        host.evaluate('''e=>{
            window.leaks=[]
            new MutationObserver(rs=>{
                for(const r of rs)for(const n of r.addedNodes){
                    if(/[一-鿿]/.test(n.textContent))leaks.push(n.textContent.slice(0,40))
                }
            }).observe(e,{subtree:true,childList:true})
        }''')
        p.locator('#erNodes [data-node=one]').first.click(force=True)
        row=host.locator('.attr-row[data-attr-id=a30]')
        row.wait_for()
        row.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
        p.wait_for_timeout(220)
        before=host.evaluate('e=>e.scrollTop')
        assert before>0,before
        row.click()
        back=host.locator('[data-act=attr-close]')
        back.wait_for()
        shot(p,'detail-'+lang)
        p.wait_for_timeout(600)
        shot(p,'detail-settled-'+lang)
        def check():
            leaks=host.evaluate("""e=>[e.textContent,...Array.from(e.querySelectorAll('input,button,[title]'),n=>n.title+n.placeholder+n.ariaLabel)].join(' ').match(/[一-鿿]+/g)""")
            if lang!='zh':assert not leaks,leaks
        check()
        back.click()
        p.wait_for_timeout(450)
        after=host.evaluate('e=>e.scrollTop')
        print(lang,'scroll',before,after,p.evaluate('document.activeElement.dataset.attrId'),flush=True)
        assert abs(before-after)<=1 and row.evaluate('e=>document.activeElement===e')
        check()
        fk=host.locator('[data-act=del-fk]')
        assert fk.count()==1 and 'Course.Code' in host.inner_text()
        fk.scroll_into_view_if_needed()
        shot(p,'fk-'+lang)
        p.locator('#erNodes [data-node=rel]').first.click(force=True)
        host.locator('[data-act=link-part]').wait_for()
        check()
        shot(p,'participants-'+lang)
        host.evaluate("""e=>e.closest('.view-tool')[Symbol.for('nkdb.editor.layout')].services.nkInspector.er(e,{entities:[],relationships:[],isas:[{id:'gen',childIds:[]}]},
          {id:'gen',ntype:'isa'},undefined,'',[],{},[])""")
        check()
        if lang!='zh':assert not p.evaluate('leaks'),p.evaluate('leaks')
        p.wait_for_timeout(475)
        shot(p,'isa-'+lang)
        p.close()

def drafts():
    p=new(1440,900)
    p.goto(base+'#/tools/projects')
    p.wait_for_selector('#sort')
    p.evaluate("WS.save('er',{model:{name:'Example',entities:[],relationships:[],isas:[]}})")
    p.locator('[data-recover-drafts]').click()
    row=p.locator('.nk-draft-list p').first
    row.wait_for()
    row.evaluate("e=>{for(let i=0;i<5;i++)e.querySelectorAll('button')[2].click()}")
    p.wait_for_selector('.nk-draft-diff:not([hidden])')
    assert p.locator('.nk-draft-diff').count()==1
    shot(p,'draft')
    p.wait_for_timeout(750)
    shot(p,'draft-settled')
    row.locator('.nk-discard').click()
    p.locator('dialog.nk-removal .btn--danger').click()
    p.wait_for_selector('.nk-draft-list',state='detached')
    p.close()
    print('PASS draft compare and discard')

def scans():
    p=new(1440,900)
    p.add_init_script("""window.measure={drafts:0,attach:0,scans:0}
        window.MutationObserver=class extends MutationObserver{
          constructor(fn){
            const draft=String(fn).includes('.ws-tabs')
            super((...args)=>{if(draft)measure.drafts++;fn(...args)})
            if(draft)measure.attach++
          }
        }
        const all=Element.prototype.querySelectorAll
        Element.prototype.querySelectorAll=function(s){
            if(this.id==='view'&&s.includes('.ws-report section'))measure.scans++
            return all.call(this,s)
        }""")
    p.goto(base+'#/tools/projects')
    p.wait_for_selector('#sort')
    p.wait_for_timeout(650)
    print('observer control',p.evaluate('measure'),flush=True)
    assert p.evaluate("measure.attach>0 && measure.drafts>0")
    p.goto(base+'#/tools/er')
    p.wait_for_selector('#erCanvas')
    p.wait_for_timeout(850)
    p.evaluate('measure.drafts=0')
    p.locator('[data-act=add-entity]').first.click()
    node=p.locator('#erNodes [data-node]').first
    p.wait_for_timeout(530)
    b=node.bounding_box()
    x,y=b['x']+b['width']/2,b['y']+b['height']/2
    p.mouse.move(x,y)
    p.mouse.down()
    p.mouse.move(x+110,y+80,steps=24)
    p.mouse.up()
    p.wait_for_timeout(400)
    print('drag',node.bounding_box()['x']-b['x'],p.evaluate('measure'),flush=True)
    assert p.evaluate("!measure.drafts") and abs(node.bounding_box()['x']-b['x'])>50
    p.locator('[data-tab=checks]').click()
    p.evaluate("""()=>{
        const panel=document.querySelector('#erTabChecks')
        nkPanels(document.createElement('div'),panel,WS.t).checks({entities:[],relationships:[],isas:[]},[],0)
    }""")
    check=p.locator('.check-ok path').first
    p.wait_for_function("""()=>{const v=parseFloat(getComputedStyle(document.querySelector('.check-ok path')).strokeDashoffset);return v>0&&v<1}""")
    shot(p,'check-stroke')
    p.wait_for_timeout(560)
    p.evaluate("""()=>{
        window.themes=0;window.commits=0
        const vt=document.startViewTransition.bind(document)
        document.startViewTransition=(...a)=>{themes++;return vt(...a)}
        window.swap=()=>nkMotion.theme(()=>{commits++;DDB_BOOT.theme({dark:commits%2===1,contrast:false})},document.querySelector('[data-tab=checks]'))
        swap()
    }""")
    p.wait_for_function("commits===1")
    assert p.evaluate('themes===1')
    p.wait_for_timeout(850)
    print('theme',p.evaluate("""()=>{
        const el=document.querySelector('#erNodes'),f=document.createDocumentFragment()
        for(let i=0;i<121;i++)f.append(document.createElement('b'))
        el.append(f);swap();el.querySelectorAll(':scope>b').forEach(n=>n.remove())
        return [commits,themes]}"""),flush=True)
    assert p.evaluate('commits===2&&themes===1')
    p.goto(base+'#/tools/report')
    p.wait_for_selector('#requirements')
    p.wait_for_timeout(800)
    n=p.evaluate('measure.scans')
    p.locator('#requirements').press_sequentially('Query test '+str(123456789),delay=14)
    p.wait_for_timeout(420)
    print('Report scans',n,p.evaluate('measure.scans'),flush=True)
    assert n>0 and p.evaluate('measure.scans')==n
    p.close()

def expression():
    student = dict(id='student', kind='relation', name='Student', cols='sid, sname, dept, score')
    enrolls = dict(id='enrolls', kind='relation', name='Enrolls', cols='sid, cid, score')
    joined = dict(id='joined', kind='join', cond='Student.sid = Enrolls.sid', children=[student, enrolls])
    selected = dict(id='selected', kind='select', pred='Enrolls.score > 90', children=[joined])
    return dict(id='projected', kind='project', cols='sname, dept', children=[selected])


def lesson():

    p=new(1440,900)
    p.goto(base+'#/tools/er')
    p.wait_for_selector('#erCanvas')
    p.evaluate("root=>DDB.draft.save('ra',{model:{name:'Example',version:1,root}})",expression())
    p.goto(base+'#/tools/ra')
    p.wait_for_selector('#raNodes [data-node=projected]',state='attached')
    p.wait_for_timeout(800)
    p.locator('[data-tour=start]').click()
    for _ in range(2):p.locator('[data-tour=next]').click()
    assert p.locator('.nk-tour-flow').count()==2
    shot(p,'flow')
    p.keyboard.press('Escape')
    p.wait_for_function('!nkMotion.count()&&!document.querySelector(".nk-tour-flow")')
    p.close()
    print('PASS teaching and flow')

def themes():
    p=new(900,700)
    p.goto(base+'#/tools/projects')
    p.wait_for_selector('#sort')
    p.wait_for_timeout(700)
    for dark,contrast in [(False,False),(True,False),(False,True),(True,True)]:
        p.evaluate('opts=>DDB_BOOT.theme(opts)',dict(dark=dark,contrast=contrast))
        p.wait_for_timeout(450)
        sample="""menu=>{
          const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
          function lum(...values){
            c.clearRect(0,0,1,1)
            for(const v of values){c.fillStyle=v;c.fillRect(0,0,1,1)}
            const [r,g,b]=Array.from(c.getImageData(0,0,1,1).data,x=>x/255).map(t=>t<=.04045?t/12.92:((t+.055)/1.055)**2.4)
            return .2126*r+.7152*g+.0722*b+.05
          }
          function ratio(el){
            const bg=['white']
            for(let n=el;n;n=n.parentElement)bg.splice(1,0,getComputedStyle(n).backgroundColor)
            const pane=el.closest('.nk-fly')
            if(pane&&document.querySelector('.nk-morph')){
              bg.splice(pane.contains(el.parentElement)&&el.parentElement!==pane?-3:-2,0,getComputedStyle(document.querySelector('.nk-morph')).backgroundColor)
            }
            if(el.matches('.nk-project-langs [aria-pressed=true]')){
              bg.splice(-1,0,getComputedStyle(el.parentElement,'::before').backgroundColor)
            }
            const a=lum(...bg),b=lum(...bg,getComputedStyle(el).color)
            return Math.max(a/b,b/a)
          }
          return [ratio(document.querySelector('.ws-shell main')||document.querySelector('.ws-shell')),
            ...[...document.querySelectorAll(menu?'.nk-fly button':'.ws-shell button')].filter(el=>el.checkVisibility({visibilityProperty:true,opacityProperty:true})&&!el.disabled&&el.textContent.trim()).map(ratio)]
        }"""
        # Closed details can retain layout boxes. Measure their buttons again
        # while the menu and its real glass backing are both visible.
        values=p.evaluate(sample,False)
        shot(p,'theme-'+str(int(dark))+str(int(contrast)))
        for selector in ('.nk-project-menu summary','.nk-export summary'):
            p.locator(selector).first.click()
            p.wait_for_timeout(600)
            buttons=p.evaluate(sample,True)[1:]
            shot(p,'menu-'+selector.split()[0][4:]+'-'+str(int(dark))+str(int(contrast)))
            assert buttons,selector
            values.extend(buttons)
            p.keyboard.press('Escape')
            p.wait_for_timeout(400)
        print('contrast',dark,contrast,values[0],min(values[1:]),len(values)-1,flush=True)
        assert values[0]>=7 and min(values[1:])>=4.5,values
    p.close()

def erasure():
    p=new(1440,900)
    p.add_init_script("""window.radii=[]
        const arc=CanvasRenderingContext2D.prototype.arc
        CanvasRenderingContext2D.prototype.arc=function(...args){
          if(this.canvas.classList?.contains('nk-node-sheet')&&args[2]>0)radii.push(args[2])
          return arc.apply(this,args)
        }""")
    p.goto(base+'#/tools/er')
    p.wait_for_selector('#erCanvas')
    p.wait_for_timeout(650)
    p.locator('[data-act=add-entity]').first.click()
    p.wait_for_timeout(620)
    p.evaluate('radii.length=0')
    p.locator('#erTabInsp [data-act=del-node]').first.click()
    p.locator('dialog.nk-removal .btn--danger').click()
    p.wait_for_selector('#erNodes [data-node]',state='detached')
    p.wait_for_function('radii.length>0')
    shot(p,'erasure')
    p.wait_for_timeout(530)
    print('erasure tip frames',p.evaluate('radii.length'),flush=True)
    p.close()

def references():
    p=new(1440,900)
    p.goto(base+'#/tools/noer')
    p.wait_for_selector('#noerCanvas')
    p.locator('[data-act=add-col]').first.click()
    p.wait_for_timeout(640)
    p.locator('[data-act=ref-mode]').first.click()
    p.locator('.noer-card').first.click()
    b=p.locator('#noerCanvas').bounding_box()
    p.mouse.move(b['x']+74,b['y']+95)
    layer=p.locator('.nk-link-ink')
    layer.wait_for()
    p.wait_for_function("document.querySelector('.nk-link-ink').getContext('2d').lineDashOffset!==0")
    shot(p,'noer-link')
    p.emulate_media(reduced_motion='reduce')
    p.mouse.move(b['x']+90,b['y']+120)
    p.wait_for_function("document.querySelector('.nk-link-ink').getContext('2d').lineDashOffset===0")
    p.keyboard.press('Escape')
    assert not layer.count()
    p.close()
    print('PASS noER, reduced and Escape')

def silent():
    for w,h in [(1440,900),(844,390),(390,844)]:
        p=new(w,h)
        p.goto(base+'#/tools/er')
        p.wait_for_selector('#erCanvas')
        p.wait_for_timeout(600)
        p.evaluate("""()=>{
          document.documentElement.dataset.roomStatic='1'
          window.dispatchEvent(new Event('nk:room-motion'))
          window.counts=[]
          window.watch=true
          function measure(){
            counts.push(document.getAnimations().length+nkMotion.count())
            if(watch)requestAnimationFrame(measure)
          }
          requestAnimationFrame(measure)
        }""")
        if w==1440:
            b=p.locator('[data-act=add-entity]').first
            b.click()
            b.evaluate("e=>e.dispatchEvent(new CustomEvent('nk:copied',{bubbles:true}))")
            p.locator('[data-act=link-isa]').first.click()
            p.mouse.move(770,490)
            p.wait_for_timeout(110)
            p.keyboard.press('Escape')
            p.locator('.nk-layout-open').click()
            p.locator('[data-dock=performance]').click()
            p.locator('.nk-perf header button').first.click()
            p.locator('.nk-perf header button').last.click()
        else:
            p.locator('.st-left').first.click()
            p.wait_for_timeout(90)
            if w==390:
                head=p.locator('.m-acc-head').first
                head.click()
                head.click()
            p.keyboard.press('Escape')
        p.wait_for_timeout(220)
        frames=p.evaluate('()=>{watch=false;return counts}')
        print('static',w,len(frames),max(frames),flush=True)
        assert frames and not any(frames)
        p.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    if os.getenv('NK_EXTRA'):
        for name in os.environ['NK_EXTRA'].split():
            try:
                dict(inspector=inspector,scans=scans,lesson=lesson,themes=themes,silent=silent,erasure=erasure,references=references)[name]()
            except Exception:
                import traceback
                traceback.print_exc()
                errors.append(name)
    else:
        drawer()
        if phase>=2:surfaces()
        if phase>=3:ink()
        if phase>=4:
            inspector()
            drafts()
    browser.close()
    assert not errors,errors
    print('PASS phase',phase)
