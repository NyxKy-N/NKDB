"""Sample actual Chrome presentation geometry. Run with TEST_URL pointed at next/dist."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base=os.environ['TEST_URL']
contrast_probe="""async el=>{
              const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
              function lum(...colors){
                ctx.clearRect(0,0,1,1)
                for(const color of colors){ctx.fillStyle=color;ctx.fillRect(0,0,1,1)}
                const x=Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3).map(c=>c/255).map(t=>t<=.04045?t/12.92:((t+.055)/1.055)**2.4)
                return .2126*x[0]+.7152*x[1]+.0722*x[2]+.05
              }
              const values=[];const surface=el.closest(".nk-select-list")||document.querySelector(".nk-morph")
              for(const [dark,contrast] of [[false,false],[true,false],[false,true],[true,true]]){
                DDB_BOOT.theme({dark,contrast})
                for(const a of DDB_BOOT.ACCENTS){
                  DDB_BOOT.applyAccent(a.id)
                  const fg=lum(getComputedStyle(el).color),bg=lum(dark?'white':'black',getComputedStyle(surface).backgroundColor,
                    getComputedStyle(document.querySelector('.nk-glide')).backgroundColor,getComputedStyle(el).backgroundColor)
                  values.push(Math.max(fg/bg,bg/fg))
                }
              }
              DDB_BOOT.theme({dark:false,contrast:false})
              return values
            }"""

def menu_colors(p):
    rows={}
    for route,menus in [('projects',['.nk-project-menu summary','.nk-export summary','#sort']),
                        ('er',['.nk-language summary','.nk-navigation summary','.dd-file-sum','#erZoom select'])]:
        p.goto(base+'#/tools/'+route)
        for sel in menus:
            p.locator(sel).first.click()
            p.wait_for_timeout(520)
            items=p.locator('.nk-fly>button:visible,.nk-fly>a:visible,.nk-select-list [role=option]:visible')
            assert items.count(),sel
            for i in range(items.count()):
                row=items.nth(i)
                if row.is_disabled():continue
                row.hover()
                p.wait_for_timeout(260)
                ratios=row.evaluate(contrast_probe)
                rows[sel+':'+str(i)]=min(ratios)
            p.keyboard.press('Escape')
            p.wait_for_timeout(395)
    print('menu contrast',rows,flush=True)
    assert min(rows.values())>=4.5,rows

def check(browser,w,h):
    touch=w in (390,844)
    p=browser.new_page(viewport=dict(width=w,height=h),is_mobile=touch,has_touch=touch,service_workers='block')
    p.set_default_timeout(8000)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','en')
      localStorage.setItem('nkdb.motion.v1',JSON.stringify({mode:'full',speed:.5}))""")
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
    p.on('dialog',lambda d:(errors.append(d.type),d.dismiss()))
    def shot(name):
        if os.getenv('NKDB_EVIDENCE'):
            p.screenshot(path=Path(os.environ['NKDB_EVIDENCE'])/f'{w}-{name}.png')
    def route(key):
        shell=p.locator('[data-shared-view="'+key+'"]')
        shell.wait_for(state='attached')
        values=shell.evaluate("""el=>{
          const a=el.getAnimations()[0],t=a.effect.getTiming().duration
          a.pause()
          const masks=[0,.18,1].map(f=>{a.currentTime=t*f;return getComputedStyle(el).clipPath})
          a.currentTime=t*.18
          return [el.dataset.w,el.dataset.radius,...masks]
        }""")
        assert values[0] and values[1] and len(set(values[2:]))==3,(key,values)
        shot(key+'-mid')
        shell.evaluate("el=>el.getAnimations()[0].play()")
        shell.wait_for(state='detached')
    try:
        if w==1440:
            p.goto(base+'#/')
            f=p.frame_locator('#nk-landing')
            btn=f.locator('header [data-app]')
            btn.wait_for()
            p.wait_for_timeout(1750)
            btn.click()
            route('projects')
            p.wait_for_url('**/#/tools/projects')
            p.go_back()
            route('home')
            f.locator('#intro.active').wait_for()
            faq=f.locator('#faq details').first
            assert faq.evaluate("""async el=>{
              const out=[]
              for(const open of [true,false]){
                el.open=open
                let mid=false
                for(let i=0;i<60;i++){
                  await new Promise(requestAnimationFrame)
                  const a=+getComputedStyle(el,'::details-content').opacity
                  if(a>0&&a<1)mid=true
                  if(mid&&a===Number(open))break
                }
                out.push(mid)
              }
              return out.every(Boolean)
            }""")
            f.locator('#list .tool').first.evaluate('el=>{go("#tools",true);el.click()}')
            p.wait_for_url('**/#/tools/er')
            p.locator('#erCanvas').wait_for()
        p.goto(base+'#/tools/projects')
        menu=p.locator('.nk-project-menu summary')
        menu.click()
        settings=p.locator('[data-project-settings]')
        settings.hover()
        p.wait_for_timeout(550)
        shot('menu')
        if w==1440:
            contrast=settings.evaluate(contrast_probe)
            print('contrast',min(contrast),len(contrast))
            assert min(contrast)>=4.5,contrast
        settings.click()
        p.wait_for_selector('.modal')
        p.wait_for_timeout(90)
        if w>640:
            assert p.locator('.modal').last.evaluate("e=>getComputedStyle(e).clipPath!=='none'")
        shot('settings-mid')
        p.keyboard.press('Escape')
        p.wait_for_selector('.modal',state='detached')
        p.wait_for_timeout(420)
        p.locator('[data-do=new]').first.click()
        p.wait_for_timeout(130)
        shot('enter')
        p.wait_for_timeout(460)
        dlg=p.locator('dialog.ws-dialog[open]')
        assert dlg.evaluate("e=>{let b=e.getBoundingClientRect();return b.x>=-1&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1}")
        shot('stable')
        p.keyboard.press('Escape')
        dlg.wait_for(state='detached')
        if w==1440:
            menu.click()
            p.locator('.nk-fly a[href="#/changelog"]').click()
            route('changelog')
            p.go_back()
            p.wait_for_selector('[data-card]')
            p.go_forward()
            p.wait_for_selector('.release-page')
            p.go_back()
            p.wait_for_selector('[data-card]')
        p.locator('[data-card] [data-do^="open:"]').first.click()
        route('er')
        p.wait_for_selector('#erCanvas')
        if not touch:
            p.wait_for_timeout(460)
            series=p.evaluate("""async ()=>{
              const el=document.querySelector('.nk-language summary'),range=document.createRange()
              range.selectNodeContents(el)
              const start=range.getBoundingClientRect().x
              el.click()
              const title=document.querySelector('.nk-morph>span')
              const points=[start]
              for(let i=0;i<2;i++){
                if(i)el.click()
                const a=title.getAnimations().find(x=>x.effect.getKeyframes().some(k=>k.transform))
                for(const f of [0,.15,.4,.98]){
                  a.pause();a.currentTime=a.effect.getTiming().duration*f
                  if(+getComputedStyle(el).opacity!==0)throw Error('double title')
                  points.push(title.getBoundingClientRect().x)
                }
                if(!i)a.finish()
                else a.play()
              }
              return points
            }""")
            print(w,series)
            assert abs(series[0]-series[1])<2 and abs(series[0]-series[-1])<2 and series[1]>series[2]>series[3]>series[4] and series[5]<series[6]<series[7]<series[8]
        if w==1440:menu_colors(p)
        assert not errors,errors
    finally:
        print(w,errors,flush=True)
        p.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    for w,h in [(390,844),(844,390),(900,700),(1440,900),(2560,1440)]:
        check(browser,w,h)
    browser.close()
