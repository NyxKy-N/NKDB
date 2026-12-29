"""Use the in-memory local device fixture and a clean browser on localhost:4174."""
import os,subprocess,socket,urllib.request as req,urllib.parse as url
from pathlib import Path
from playwright.sync_api import sync_playwright
with socket.socket() as sock:
 sock.bind(('127.0.0.1',0))
 port=sock.getsockname()[1]
origin='http://127.0.0.1:'+str(port)
server=subprocess.Popen(['node','device-service/test-only.mjs',str(port),'web'],stdout=subprocess.PIPE)
try:
 assert server.stdout.readline().strip()==b'READY'
 with sync_playwright() as pw:
  b=pw.chromium.launch(channel='chrome')
  p=b.new_page(locale='zh-CN',service_workers='block',viewport=dict(width=1440,height=900),reduced_motion='no-preference')
  errors=[]
  p.on('pageerror',lambda e: errors.append(type(e).__name__))
  p.set_default_timeout(9000)
  p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('designerdb:v1:lang','zh');window.open=u=>window.auth=u""")
  p.add_init_script("localStorage.setItem('nkdb:workspace-tour:1','done')")
  p.add_init_script("""localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
   window.moves=[]
   const animate=Element.prototype.animate
   Element.prototype.animate=function(...args){
     const a=animate.apply(this,args)
     if(this.closest('.nk-account-body'))queueMicrotask(()=>{
       const {delay,duration}=a.effect.getTiming()
       const batch=document.timeline.currentTime
       moves.push({id:a.id,body:this.matches('.nk-account-body'),delay,duration,batch})
     })
     return a
   }""")
  p.goto('http://localhost:4174/#/login')
  field=p.locator('.nk-account input[type=url]')
  p.locator('.nk-providers').wait_for()

  p.locator('.nk-advanced summary').click()
  p.locator('.nk-advanced input[type=checkbox]').check()
  field.fill(origin)
  p.locator('.nk-account button.btn--primary').click()
  code=p.locator('input[type=password]')
  code.wait_for()
  q=url.parse_qs(url.urlparse(p.evaluate('window.auth')).query)
  assert q['redirect_uri'][0].startswith(origin+'/')
  with req.urlopen(q['redirect_uri'][0]+'?'+url.urlencode(dict(state=q['state'][0],code=q['code_challenge'][0]))) as r:code.fill(r.read().decode().strip().splitlines()[-1])
  p.locator('.nk-account button.btn--primary').click()
  p.locator('.nk-account[data-page=account] h3').first.wait_for()
  # The fixture allows localhost:4174 only. Never connect to a real account.
  p.locator('.nk-account a[href="#/tools/projects"]').click()
  p.locator('#sort').wait_for()
  p.goto('http://localhost:4174/#/tools/er')
  for keyboard in [False, True]:
   p.evaluate('moves.length=0')
   p.locator('[data-menu-trigger]').click()
   link=p.locator('.nk-nav-options a[href="#/account"]')
   if keyboard:link.press('Enter')
   else:link.click()
   row=p.locator('.nk-sync-diagnostics > summary')
   row.wait_for()
   focus=p.evaluate("""()=> {
      const view=document.querySelector('#view')
      return {page:getComputedStyle(view).outlineStyle, visible:view.matches(':focus-visible'),
              title:getComputedStyle(view.querySelector('.nk-account h1')).outlineStyle}
   }""")
   assert focus['page']=='none', focus
   if keyboard:assert focus['visible'] and focus['title']=='solid', focus
   moves=p.evaluate('moves')
   entered=[m for m in moves if m['id']=='nk-account-enter']
   assert not any(m['body'] for m in moves),moves
   title=[m for m in moves if m['id']=='nk-tool-title']
   assert len(title)==1 and title[0]['duration']==280,moves
   assert len(entered)==p.locator('.nk-account-body > section').count()>1,moves
   assert all(m['duration']==title[0]['duration'] for m in entered),moves
   assert len({(m['batch'],m['duration']) for m in entered})==1 and all(m['delay']==0 for m in entered),moves
   print('PASS route focus',keyboard,focus)
   if not keyboard:
    p.go_back()
    p.locator('#erCanvas').wait_for()
  p.evaluate("window.originalHeader=document.querySelector('.nk-account header')")
  for page in ['devices','account']:
   p.evaluate('moves.length=0')
   p.locator('.nk-account nav a[href="#/'+page+'"]').click()
   p.locator('.nk-account[data-page='+page+'] .nk-profile').wait_for()
   moves=p.evaluate('moves')
   assert p.evaluate("originalHeader===document.querySelector('.nk-account header')")
   if page=='devices':assert p.locator('.nk-account .nk-back').get_attribute('href')=='#/account'
   assert any(m['id']=='nk-account-slide' for m in moves),moves
   assert not any(m['body'] or m['id']=='nk-account-enter' for m in moves),moves
  p.wait_for_function("""()=>!nkMotion.count() &&
     !document.querySelector('.nk-account-flight,[data-shared-view],.nk-morph')""")
  print('PASS one entrance batch and clean Account → Devices → Account')
  for width,dark,contrast,forced in [(2560,True,False,False),(1440,False,False,False),
                                     (1024,False,True,False),(390,True,True,False),(390,True,False,True)]:
   p.set_viewport_size(dict(width=width,height=1260 if width==2560 else 920))
   p.evaluate('opts=>DDB_BOOT.theme(opts)',dict(auto=False,dark=dark,contrast=contrast))
   p.emulate_media(forced_colors='active' if forced else 'none')
   data=row.evaluate("""s=>{
     const style=getComputedStyle(s),icon=getComputedStyle(s,'::after')
     return [style.listStyleType,style.display,s.offsetHeight,parseFloat(icon.marginInlineStart),
       icon.maskImage!=='none',s.scrollWidth<=s.clientWidth,document.documentElement.scrollWidth<=innerWidth]
   }""")
   assert data[:2]==['none','flex'] and data[2]>=36 and data[3]>0 and all(data[4:]), data
   def shot(state):
    if os.getenv('NKDB_EVIDENCE'):
     p.wait_for_function("""()=>!document.getAnimations().some(a=>a.playState==='running' &&
         Number.isFinite(a.effect?.getComputedTiming().endTime))""")
     name=f"account-{width}-{'forced' if forced else 'contrast' if contrast else 'normal'}-{state}.png"
     p.screenshot(path=Path(os.environ['NKDB_EVIDENCE'])/name,full_page=True)
   shot('closed')
   row.press('Enter')
   p.locator('.nk-sync-diagnostics[open] p').wait_for()
   p.wait_for_function("""()=>getComputedStyle(document.querySelector('.nk-sync-diagnostics summary'),'::after')
       .transform.startsWith('matrix(-1,')""")
   shot('open')
   row.press('Space')
   p.wait_for_function("""()=>!document.querySelector('.nk-sync-diagnostics').open &&
      getComputedStyle(document.querySelector('.nk-sync-diagnostics summary'),'::after').transform==='none'""")
   print('PASS disclosure',width,dark,contrast,forced,data)
  assert not errors,errors
  b.close()
finally:server.terminate();server.wait()
