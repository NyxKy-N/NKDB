"""Measure real backdrop attenuation while ER popovers change ownership."""
import io
import os
from PIL import Image
from playwright.sync_api import sync_playwright

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')+'/'
seed="""async()=>{
  const entities=[[300,60],[50,360],[560,360]].map(([x,y],i)=>({
    id:'n'+i,name:'Node '+i,x,y,attributes:[],fks:[]}))
  const rel={id:'r',name:'Link',x:300,y:525,attributes:[],participants:[1,2].map(i=>({
    id:'p'+i,entityId:'n'+i,role:'',min:i-1,max:'N'}))}
  const isas=[{id:'i',parentId:'n0',childIds:['n1','n2'],totality:'t',exclusivity:'e'}]
  WS.save('er',{model:{name:'Check',entities,relationships:[rel],isas},view:{x:50,y:45,s:.78}})
  await WS.saveLocal()
}"""

def stripes(element):
    element.evaluate("""el=>{
      document.getElementById('sampleStripes')?.remove()
      const stripe=document.createElement('div')
      stripe.id='sampleStripes'
      stripe.style.cssText='position:absolute;inset:0;pointer-events:none;'+
        'background:repeating-linear-gradient(90deg,black 0px 4px,white 4px 8px);z-index:'+getComputedStyle(el).zIndex
      el.before(stripe)
    }""")

def contrast(page,el):
    # Compare pixels half a stripe period apart in the blank top padding.
    r=el.bounding_box()
    area=dict(x=round(r['x']+r['width']/2)-32,y=round(r['y'])+4,width=64,height=2)
    image=Image.open(io.BytesIO(page.screenshot(clip=area))).convert('L')
    return max(abs(image.getpixel((x,0))-image.getpixel((x+4,0))) for x in range(60))

def finish(page):
    page.wait_for_function("""()=>!nkMotion.count()&&!document.querySelector('[data-nk-origin],.nk-menu-body')""")

material="""e=>{const s=getComputedStyle(e)
  return [s.backgroundColor,s.backdropFilter,s.borderColor,s.borderRadius,s.boxShadow]}"""

with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
    p=browser.new_page(viewport=dict(width=1440,height=900),device_scale_factor=1,service_workers='block')
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.set_default_timeout(12000)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
      localStorage.setItem('nkdb:workspace-tour:1','done')
      localStorage.setItem('designerdb:v1:lang','zh')""")
    p.goto(base+'#/tools/projects')
    p.locator('#sort').wait_for()
    p.evaluate(seed)
    p.goto(base+'#/tools/er')
    mini=p.locator('.nk-map').first
    mini.wait_for()
    p.evaluate("nkMotion.configure({mode:'full',speed:1,disabled:[]})")
    p.evaluate('document.fonts.ready')
    finish(p)
    menu=p.locator('#erEdgeMenu')
    for dark in (True,False):
        p.evaluate("dark=>DDB_BOOT.theme({auto:false,dark,contrast:false})",dark)
        finish(p)
        stripes(mini)
        colors=set()
        for i in range(3):
            bg,blur,*_=mini.evaluate(material)
            colors.add(bg)
            assert 'blur(' in blur and contrast(p,mini)<=3
            mini.locator('button').nth(2).evaluate('b=>b.click()')
            finish(p)
        assert len(colors)==3
        # Positive control. A translucent fill alone must fail this test.
        plain=p.add_style_tag(content='html body #view .tool .tool-canvas .nk-map{backdrop-filter:none!important}')
        assert contrast(p,mini)>20
        plain.evaluate('e=>e.remove()')
        p.evaluate("document.getElementById('sampleStripes').remove()")
        for selector in ('.isa-label','#erOverlay [data-pid=p1]'):
            label=p.locator(selector).first
            label.evaluate("""el=>{
              el.click()
              const menu=document.querySelector('#erEdgeMenu')
              window.layers=menu.getAnimations({subtree:true})
              for(const a of layers)a.pause()
              if(!layers.some(a=>a.id==='nk-editor-menu'))throw Error('Missing opening animation')
            }""")
            stripes(menu)
            pane=menu.locator('.nk-menu-body')
            surface=pane.evaluate(material)
            assert 'blur(' in surface[1]
            for t in (.68,.999):
                p.evaluate("""t=>{
                  const d=layers.find(a=>a.id==='nk-editor-menu').effect.getTiming().duration
                  for(const a of layers)a.currentTime=t*d
                }""",t)
                assert contrast(p,menu)<=3,(dark,selector,t)
            p.evaluate('()=>layers.forEach(a=>a.finish())')
            finish(p)
            assert surface==menu.evaluate(material)
            assert contrast(p,menu)<=3
            p.evaluate("document.getElementById('sampleStripes').remove()")
            label.evaluate("""el=>{el.click();el.click()}""")
            finish(p)
            assert menu.is_visible()
            assert menu.evaluate('el=>el.contains(document.activeElement)')
            p.keyboard.press('Escape')
            menu.wait_for(state='hidden')
            finish(p)
            print('PASS',dark,selector,'blur, handoff, reverse and Escape',flush=True)
    for dark in (True,False):
        p.evaluate("dark=>DDB_BOOT.theme({auto:false,dark,contrast:true})",dark)
        p.locator('.isa-label').first.click()
        finish(p)
        for el in (mini,menu):
            assert el.evaluate("""el=>{
              const s=getComputedStyle(el),ctx=document.createElement('canvas').getContext('2d')
              ctx.fillStyle=s.backgroundColor;ctx.fillRect(0,0,1,1)
              return s.opacity==='1'&&s.backdropFilter==='none'&&ctx.getImageData(0,0,1,1).data[3]===255
            }""")
        p.keyboard.press('Escape')
        menu.wait_for(state='hidden')
    assert not errors,errors
    print('PASS all three minimap tints, opacity control and high contrast')
