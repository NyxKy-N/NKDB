"""Observe presented Chrome screencast samples during cold and repeated saves."""
import base64
import os
from io import BytesIO
from PIL import Image,ImageStat
from playwright.sync_api import sync_playwright

base=os.getenv('TEST_URL','http://localhost:4174/').rstrip('/')
with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as browser:
    for dark in (True,False):
        p=browser.new_page(viewport=dict(width=1440,height=900),service_workers='block')
        p.set_default_timeout(12000)
        errors=[]
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.add_init_script("""
          localStorage.setItem('nkdb:welcome:4','seen')
          localStorage.setItem('nkdb:workspace-tour:1','done')
          Object.defineProperty(navigator,'hardwareConcurrency',{value:8})
          Object.defineProperty(navigator,'deviceMemory',{value:8})
          localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
        """)
        p.goto(base+'/#/tools/er')
        p.locator('#erCanvas').wait_for()
        p.evaluate("dark=>DDB_BOOT.theme({auto:false,dark,contrast:false})",dark)
        p.wait_for_function('()=>!nkMotion.count()')
        assert p.evaluate("!nkMotion.read().saveEffect")
        client=p.context.new_cdp_session(p)
        frames=[]
        def sample(event):
            client.send('Page.screencastFrameAck',dict(sessionId=event['sessionId']))
            frames.append(event['data'])
        client.on('Page.screencastFrame',sample)
        client.send('Page.startScreencast',dict(format='jpeg',quality=84,maxWidth=480,maxHeight=300,everyNthFrame=1))
        for repeat in range(2):
            start=len(frames)
            p.keyboard.press('Control+s')
            p.locator('canvas.nk-save-aurora').wait_for(state='attached')
            p.wait_for_function("()=>!document.querySelector('.nk-save-aurora,.nk-wave-lens,.nk-wave-surface')")
            levels=[]
            for frame in frames[start:]:
                with Image.open(BytesIO(base64.b64decode(frame))) as img:
                    gray=img.convert('L')
                    levels.append((ImageStat.Stat(gray).mean[0],sum(gray.histogram()[:6])/(gray.width*gray.height)))
            assert len(levels)>5,len(levels)
            lo=min(v for v,_ in levels)
            black=max(v for _,v in levels)
            print('dark',dark,'repeat',repeat,'frames',len(levels),'min mean',round(lo,2),'max near black',round(black,3),flush=True)
            assert lo>12 and black<.25,(lo,black)
        client.send('Page.stopScreencast')
        assert not errors,errors
        p.close()
