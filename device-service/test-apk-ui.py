"""Check the actual packaged Companion login without connecting to a provider."""
from pathlib import Path
from zipfile import ZipFile
from playwright.sync_api import sync_playwright

apk = Path(__file__).resolve().parents[1]/'android-companion/app/build/outputs/apk/debug/app-debug.apk'
with ZipFile(apk) as assets, sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    for lang,width in [('zh-CN',400),('it-IT',320),('en-US',390)]:
        page = browser.new_page(locale=lang,viewport=dict(width=width,height=801),has_touch=True)
        page.route('https://companion.nkdb.invalid/**',lambda r:r.fulfill(
            body=assets.read('assets/'+r.request.url.split('/')[-1]),
            content_type={'css':'text/css','js':'application/javascript','html':'text/html'}[r.request.url.split('.')[-1]]))
        page.goto('https://companion.nkdb.invalid/companion.html')
        page.locator('button.btn--primary').wait_for(timeout=5000)
        for theme in ['light','dark']:
            page.emulate_media(color_scheme=theme)
            result=page.evaluate("""()=>{
              const b=document.querySelector('button.btn--primary'),s=getComputedStyle(b)
              function lum(color){
                const values=color.match(/[0-9]+/g).slice(0,3).map(n=>n/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
                return .2126*values[0]+.7152*values[1]+.0722*values[2]
              }
              const [lo,hi]=[lum(s.color),lum(s.backgroundColor)].sort((a,b)=>a-b)
              return [(hi+.05)/(lo+.05),document.documentElement.scrollWidth,
                [...document.querySelectorAll('.nk-provider')].every(e=>e.getBoundingClientRect().bottom<=innerHeight&&e.offsetHeight>=44&&e.querySelector('svg').clientWidth===21)]
            }""")
            assert result[0]>=4.5 and result[1]<=width and result[2],result
            print('PASS',lang,width,theme,round(result[0],2))
        page.close()
    browser.close()
