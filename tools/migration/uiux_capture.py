"""Capture isolated, unmodified NKDB workspaces. Pass before or after and optional groups."""
import os,sys,threading,functools,http.server,traceback,json,hashlib
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image
root=Path(__file__).resolve().parents[2]
phase=sys.argv[1]
dist=root/('next/dist' if phase=='after' else 'test-results/refactor5/uiux/baseline-dist')
evidence=root/'docs/handoffs/2026-12-28-nkdb-ui-ux'
out=evidence/phase
out.mkdir(parents=True,exist_ok=True)
class Local(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
class Host(http.server.ThreadingHTTPServer):
    request_queue_size=128
server=Host(('127.0.0.1',0),functools.partial(Local,directory=str(dist)))
threading.Thread(target=server.serve_forever,daemon=True).start()
base='http://localhost:'+str(server.server_port)+'/'
targets={'home':'#nk-landing','projects':'#sort','er':'#erCanvas','translater':'#trSrc','noer':'#noerCanvas','ra':'#raCanvas','report':'#cover','settings':'.nk-motion-options','login':'.nk-providers','changelog':'.release-page'}
errors=[]
def new(b,w=1440,h=900,lang='zh',first=False,phone=False,touch=False,reduced=False,fixed=True):
 opts=dict(has_touch=True,is_mobile=True,user_agent='Mozilla/5.0 (Linux; Android 13; K) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36') if phone else dict(has_touch=touch)
 p=b.new_page(viewport=dict(width=w,height=h),locale={'zh':'zh-CN','en':'en-US','it':'it-IT'}[lang],service_workers='block',reduced_motion='reduce' if reduced else 'no-preference',**opts)
 p.set_default_timeout(16000)
 p.route("**/*",lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
 p.on('pageerror',lambda e: errors.append(['exception',str(e)[:90]]))
 p.on('console',lambda m:errors.append(['console',m.text[:110]]) if m.type=='error' else None)
 p.on('response',lambda r:errors.append(['status',r.status,r.url.split('?')[0]]) if r.status>=400 else None)
 if fixed:p.clock.set_fixed_time("2026-12-28T11:00:00Z")
 p.add_init_script("localStorage.setItem('designerdb:v1:lang','"+lang+"');"+("" if first else "localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');"))
 return p
def settled(p):
 p.evaluate('document.fonts.ready')
 p.wait_for_function("""()=>!document.querySelector('[data-shared-view]')&&!window.nkMotion?.count()&&document.getAnimations().every(a=>a.playState!=='running'||a.effect?.getTiming().iterations===Infinity||a.effect?.getComputedTiming().endTime>3500)""")
 p.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))")
def go(p,route,expected=None):
 target=expected or route
 p.goto(base+'#/'+('' if route=='home' else ('' if route in ['login','changelog','account','devices'] else 'tools/')+route))
 p.locator(targets[target]).first.wait_for()
 if target=='home':
  p.frame_locator('#nk-landing').locator('#intro.active').wait_for()
 settled(p)
def resize(p,w,h):
 p.set_viewport_size(dict(width=w,height=h))
 settled(p)
def populate(p):
 p.evaluate("""async()=>{
  for (const name of ['图书借阅','InventoryLogisticsManagementSystem_OrderFulfillment_2026_Archive','学生选课与成绩管理']) {
   const id=await WS.create(name,{},false)
  }
  WS.save('er',{model:{name:'大学选课',entities:['学生','课程'].map((name,i)=>({name,id:'e'+i,x:500*i,y:50,fks:[],attributes:[{id:'a'+i,name:i?'课程编号':'学号',key:true,type:'int'},{id:'n'+i,name:i?'课程名称':'姓名',type:'text'}]})),
  relationships:[{id:'r',name:'选课',x:250,y:150,attributes:[],participants:[0,1].map(i=>({id:'p'+i,entityId:'e'+i,role:'',min:i,max:'N'}))}],isas:[]}})
  await WS.snapshot('初稿')
  await WS.saveLocal()
 }""")
 p.reload()
 p.locator('#sort').wait_for()
 settled(p)

def contrast(rgb1,rgb2):
 def lum(rgb):
  return sum(w*(c/3294.6 if c<=10 else ((c/255+.055)/1.055)**2.4) for c,w in zip(rgb,[.2126,.7152,.0722]))
 a,b=sorted([lum(rgb1),lum(rgb2)])
 return round((b+.05)/(a+.05),2)
metrics='''()=>{let $=q=>document.querySelector(q),visible=e=>e&&e.clientWidth>0,
 box=e=>{if(typeof e==='string')e=$(e);if(!e)return;let r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)},
 active=document.activeElement,field=q=>$(q)?.textContent.trim().slice(0,200),
 qs=['.tool-left','.tool-right','.tool-canvas','.nk-map','.nk-map canvas','.canvas-legend','.zoom-chip','.tool-bar [data-act=undo]','.tool-bar [data-act=redo]','#nk-save','#nk-save-state','article[data-card]','.nk-paper-actions','#paperBody','#pageControls','#cover','#school','#student','.nk-legend-toggle'],
 rects=Object.fromEntries(qs.map(q=>[q,box(q)])),font=['.tool-left .panel-title','.tool-right .tab','.canvas-legend','#nk-save','.check-item','.tool-bar [data-act=add-entity]','#cover'],
 map=$('.nk-map canvas'),overlap={};
 if(visible(map))for(let q of ['.canvas-legend','.zoom-chip','.st-left','.st-right']){
  const e=$(q);if(!visible(e))continue
  let a=map.getBoundingClientRect(),b=e.getBoundingClientRect(),x=Math.max(a.x,b.x),y=Math.max(a.y,b.y),w=Math.max(0,Math.min(a.right,b.right)-x),h=Math.max(0,Math.min(a.bottom,b.bottom)-y)
  overlap[q]=[Math.round(w*h),w*h?document.elementFromPoint(x+w/2,y+h/2)?.closest('aside,.canvas-legend,.zoom-chip')?.className:'']
 }
 return {id:window.NKDB_BUILD,route:document.body.dataset.route,width:innerWidth,height:innerHeight,dpr:devicePixelRatio,lang:document.documentElement.lang,theme:document.documentElement.dataset.theme,motion:document.documentElement.dataset.nkMotion,touch:navigator.maxTouchPoints,overflow:document.documentElement.scrollWidth-innerWidth,
 focus:[active?.tagName,active?.id,active?.className,active?.textContent?.trim().slice(0,30)],rects,overlap,
 fonts:Object.fromEntries(font.filter(q=>visible($(q))).map(q=>[q,parseFloat(getComputedStyle($(q)).fontSize)])),
 titles:[...document.querySelectorAll('article[data-card]')].map(e=>[e.querySelector('h2')?.innerText,box(e),box(e.querySelector('button[data-do=open],button[data-do^="open:"],.primary'))]),
 checks:field('#erTabChecks'),tab:field('[data-tab=checks]'),selection:field('.outline-item.active'),zoom:$('.zoom-chip select')?.value,sheet:field('#sheetNumber'),dirty:$('#nk-save-state')?.dataset.phase,
 nodes:[...document.querySelectorAll('#erNodes [data-node]')].slice(0,3).map(e=>[e.textContent.slice(0,30),box(e)]),
 animation:document.getAnimations().filter(a=>a.playState!=='finished').slice(0,6).map(a=>[a.id,a.animationName,Math.round(a.currentTime)])}}'''
def shot(p,name,step,stable=True):
 if stable:settled(p)
 target=out/(name+'.png')
 data=p.evaluate(metrics)
 data.update(browser=p.context.browser.version,step=step,stable=stable,phase=phase)
 p.screenshot(path=target)
 with Image.open(target) as img:
  assert img.size==(data['width'],data['height']),img.size
  data['contrast']=[]
  for key in ['#cover','#school','#student']:
   r=data['rects'].get(key)
   if r and 6<r[0]<img.width-6 and 0<r[1]+r[3]/2<img.height:
    pixels=[img.getpixel((r[0]+i,round(r[1]+r[3]/2))) for i in [-5,0,5]]
    data['contrast'].append([key,contrast(pixels[0],pixels[1]),contrast(pixels[1],pixels[2]),pixels])
 data['sha256']=hashlib.sha256(target.read_bytes()).hexdigest()
 (out/(name+'.json')).write_text(json.dumps(data,ensure_ascii=False,indent=1),encoding='utf8')
 print(name,step,data['overflow'],data['overlap'],flush=True)
def A(b):
 for w,h in [(1440,900),(390,844)]:
  p=new(b,w,h)
  go(p,'projects')
  populate(p)
  auto=p.locator('.nk-workspace-bar input[type=checkbox]')
  if not auto.is_checked():auto.check()
  p.wait_for_function('WS.autoSaveEnabled()')
  shot(p,'A-projects-'+str(w),'项目中心 · 自动保存成功')
  auto.uncheck()
  p.wait_for_function('!WS.autoSaveEnabled()')
  p.evaluate("WS.save('notes',{text:'待保存'+innerWidth})")
  p.wait_for_function("()=>WS.hasUnsaved()")
  shot(p,'A-dirty-'+str(w),'项目中心 · 有未保存修改')
  p.keyboard.press('Control+s')
  p.wait_for_function("()=>!WS.hasUnsaved()&&!document.querySelector('.nk-save-aurora')")
  p.close()
def B(b):
 p=new(b)
 go(p,'er')
 p.locator('[data-tab=checks]').click()
 shot(p,'B-empty','空模型 · 检查')
 p.locator('[data-tab=insp]').click()
 for name in ['Name','名称']:
  p.locator('.tool-bar [data-act=add-entity]').click()
  p.wait_for_function("document.activeElement?.matches('#erTabInsp input')")
  p.keyboard.insert_text(name)
  p.keyboard.press('Tab')
  settled(p)
  p.locator('#erCanvas').click(position={'x':90,'y':85})
  settled(p)
 print('names created',p.locator('.oi-name').all_inner_texts())
 p.locator('#nk-save').click()
 p.wait_for_function("()=>!WS.hasUnsaved() && !document.querySelector('.nk-save-aurora')")
 settled(p)
 p.reload()
 p.locator('#erCanvas').wait_for()
 p.locator('.oi-name').first.wait_for()
 print('after reload',p.evaluate("WS.get('er').model.entities.map(e=>e.name)"))
 p.locator('[data-tab=checks]').click()
 p.locator('.check-item').first.wait_for()
 shot(p,'B-names','手工创建 Name、名称 · 保存、刷新后打开检查')
 print('matching warnings',p.locator('.check-item.warn').evaluate_all("aa=>aa.map(e=>[e.innerText,e.querySelector('.cgo')?.dataset.id])"))
 p.locator('.check-item.warn .cgo').first.click()
 settled(p)
 shot(p,'B-locate','点击第一条警告定位')
 print('locate',p.locator('.tool-right').inner_text()[:175],p.locator('.outline-item.active').all_inner_texts())
 p.locator('[data-tab=insp]').click()
 p.locator('.outline-item').first.click()
 settled(p)
 p.locator('#erTabInsp [data-act=del-node]').first.click()
 p.locator('dialog[open]').first.wait_for()
 shot(p,'B-delete','删除 Name · 确认与默认焦点')
 print('delete',p.locator('dialog[open]').first.inner_text(),p.evaluate('document.activeElement?.className'))
 p.keyboard.press('Escape')
 settled(p)
 print('cancel',p.evaluate('document.activeElement?.className'),p.locator('.oi-name').all_inner_texts(),p.locator('dialog[open]').count())

 shot(p,'B-cancel','Esc 取消删除')
 p.close()
def C(b):
 p=new(b,1024,768)
 go(p,'projects')
 populate(p)
 go(p,'er')
 p.locator('#erNodes [data-node]').first.click()
 settled(p)
 done=set()
 for w in [1024,1025,1219,1220,1280,1355,1356,1440,1340,1339,1204,1203,1025,1024]:
  resize(p,w,768)
  shot(p,'C-'+str(w)+('-back' if p.viewport_size and w in done else ''),'选课模型 · 选中学生后连续调整宽度')
  done.add(w)
 p.close()
def D(b):
 for r,w,h in [('er',1024,768),('noer',1024,768),('ra',1024,768),('er',820,1180),('er',390,844),('er',844,390)]:
  p=new(b,w,h,touch=True)
  if r=='er':
   go(p,'projects')
   populate(p)
  go(p,r)
  if r!='er':p.locator('.tool-bar [data-act=add-col]' if r=='noer' else '#raHint button').tap()
  p.locator('.nk-map').wait_for()
  settled(p)
  if not p.locator('.nk-map canvas').is_visible():p.locator('.nk-map-head button').first.tap()
  p.locator('.nk-map canvas').wait_for()
  name='D-'+r+'-'+str(w)
  shot(p,name,r+' · 触控展开小地图')
  rect=p.locator('.nk-map-head button').first.bounding_box()
  p.mouse.move(rect['x']+8,rect['y']+12)
  p.mouse.down()
  p.mouse.move(w-80,h/2,steps=12)
  p.mouse.up()
  shot(p,name+'-snap',r+' · 地图标题拖向右侧中点吸附')
  p.close()
def E(b):
 p=new(b)
 go(p,'projects')
 populate(p)
 for r in ['er','translater','noer','ra']:
  resize(p,1440,900)
  go(p,r)
  shot(p,'E-'+r+'-1440',r+' · 桌面工具栏')
  resize(p,390,844)
  shot(p,'E-'+r+'-390',r+' · 窄屏工具栏')
 p.close()
 for lang in ['zh','it']:
  p=new(b,lang=lang)
  go(p,'er')
  shot(p,'E-'+lang+'-14','标准字号 · '+lang)
  go(p,'settings')
  p.locator('#font').press('End')
  p.keyboard.press('Escape')
  p.locator('.workspace-prefs').wait_for(state='hidden')
  go(p,'er')
  shot(p,'E-'+lang+'-21','设置中调至 21px · '+lang)
  p.close()

def F(b):
 for w,h in [(1440,900),(390,844)]:
  p=new(b,w,h)
  go(p,'report')
  for dark in [False,True]:
   p.evaluate('dark=>DDB_BOOT.theme({auto:false,dark,contrast:false})',dark)
   p.mouse.move(0,0)
   p.evaluate("document.activeElement?.blur()")
   theme='dark' if dark else 'light'
   shot(p,'F-'+theme+'-'+str(w),'报告编辑入口 · '+theme)
   p.locator('#cover').focus()
   p.keyboard.press('Tab')
   shot(p,'F-'+theme+'-focus-'+str(w),'键盘 Tab · 学校字段焦点')
  p.evaluate('DDB_BOOT.theme({auto:false,dark:false,contrast:false})')
  p.locator('#manualNotes').fill(('学生选课，学号和课程编号分别构成关系的标识。'*10+'\n')*28)
  p.locator('#cover').focus()
  p.evaluate("()=>{for(let a=document.querySelector('#cover');a;a=a.parentElement)a.scrollTop=0;window.scrollTo(0,0)}")
  shot(p,'F-start-'+str(w),'长报告 · 标题位置')
  if p.locator('#jumpPreview').count():p.locator('#jumpPreview').click()
  else:p.locator('.nk-paper-actions').evaluate("e=>e.scrollIntoView({block:'start',behavior:'instant'})")
  shot(p,'F-target-'+str(w),'到达预览和导出 · 原版滚动，新版跳转')
  p.locator('[data-do=pages]').click()
  settled(p)
  p.locator('[data-do=nextSheet]').click()
  shot(p,'F-page2-'+str(w),'翻到第 2 页')
  if p.locator('#jumpEdit').count():p.locator('#jumpEdit').click()
  else:p.evaluate("()=>{document.querySelector('#cover').focus();for(let a=document.querySelector('#cover');a;a=a.parentElement)a.scrollTop=0;window.scrollTo(0,0)}")
  shot(p,'F-return-'+str(w),'返回编辑 · 原版滚动，新版返回')
  p.close()
def G(b):
 for w,h in [(1440,900),(390,844)]:
  p=new(b,w,h,first=True)
  go(p,'home')
  p.locator('#nk-welcome[open]').wait_for()
  shot(p,'H-welcome-'+str(w),'首页 · 首次访问')
  p.locator('#nk-welcome footer button').last.click()
  p.locator('#nk-welcome').wait_for(state='detached')
  shot(p,'H-home-'+str(w),'首页 · 关闭欢迎弹窗')
  p.frame_locator('#nk-landing').locator('header [data-app]').click()
  p.locator('.nk-workspace-tour').wait_for()
  shot(p,'G-tour-'+str(w),'从首页进入 · 首次引导')
  p.keyboard.press('Escape')
  p.locator('.nk-workspace-tour').wait_for(state='detached')
  p.close()
 p=new(b)
 go(p,'changelog')
 shot(p,'G-upgrade','更新日志 · 迁移与备份入口')
 if p.locator('.nk-migration summary').count():p.locator('.nk-migration summary').click()
 shot(p,'G-help','查看历史版本提示')
 go(p,'login')
 shot(p,'G-desktop','桌面登录和离线入口')
 p.close()
 p=new(b,390,844,phone=True)
 go(p,'home')
 p.frame_locator('#nk-landing').locator('header [data-app]').click()
 p.locator('.nk-providers').wait_for()
 shot(p,'G-phone','普通手机从首页到登录')
 p.close()
def H(b):
 p=new(b)
 go(p,'projects')
 populate(p)
 p.locator('.nk-project-menu summary').click()
 shot(p,'H-menu','打开项目菜单')
 p.keyboard.press('Escape')
 settled(p)
 p.keyboard.press('Control+k')
 p.locator('.nk-commands').wait_for()
 shot(p,'H-command','Ctrl+K 命令面板')
 p.keyboard.press('Escape')
 settled(p)
 p.keyboard.press('Control+s')
 p.wait_for_function("()=>document.querySelector('.nk-save-aurora')?.getAnimations()[0]?.currentTime>=400")
 shot(p,'H-saved','Ctrl+S 确认后 · 动画时钟 400ms 起捕获',False)
 p.wait_for_function("!document.querySelector('.nk-save-aurora')")
 p.evaluate("DDB_BOOT.theme({auto:false,dark:true,contrast:true})")
 shot(p,'H-contrast','项目中心 · 深色高对比度')
 p.close()
 p=new(b,390,844,reduced=True)
 go(p,'er')
 shot(p,'H-reduced','designER · 系统减少动态')
 p.close()
def I(b):
 p=new(b)
 go(p,'projects')
 populate(p)
 go(p,'er')
 # Record from the trigger until reversal. Capture complete state separately.
 for name,selector in [('file','.dd-file-sum'),('panel','.st-right'),('map','.nk-map-head button')]:
  loc=p.locator(selector).first
  loc.wait_for()
  shot(p,'I-'+name+'-start',name+' · 触发前')
  loc.click()
  shot(p,'I-'+name+'-mid',name+' · 点击后的首个绘制机会',False)
  if name=='file':p.keyboard.press('Escape')
  else:loc.evaluate('e=>e.click()')
  shot(p,'I-'+name+'-reverse',name+' · 立即反向',False)
  settled(p)
  shot(p,'I-'+name+'-end',name+' · 反向结束')
 p.keyboard.press('Control+s')
 p.wait_for_function('()=>document.querySelector(".nk-save-aurora")?.getAnimations()[0]?.currentTime>=0')
 shot(p,'I-save-start','保存 · 确认并开始回弹',False)
 p.wait_for_function('()=>document.querySelector(".nk-save-aurora")?.getAnimations()[0]?.currentTime>=1300')
 shot(p,'I-save-mid','保存 · 1300ms 起捕获水波',False)
 p.wait_for_function("!document.querySelector('.nk-save-aurora')")
 shot(p,'I-save-end','保存 · 已完成')
 p.close()
def J(b):
 p=new(b,390,844,touch=True)
 go(p,'projects')
 populate(p)
 go(p,'er')
 p.locator('.nk-map-head button').first.tap()
 p.locator('.nk-map canvas').wait_for()
 shot(p,'J-key','窄屏图例入口 · 地图展开')
 if p.locator('.nk-legend-toggle').count():p.locator('.nk-legend-toggle').tap()
 shot(p,'J-legend','图例内容 · 原版在当前尺寸无入口')
 p.close()
def run():
 failures=[]
 with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as b:
  for key in sys.argv[2:] or list('ABCDEFGHIJ'):
   try: globals()[key](b)
   except Exception:
    failures.append(key)
    traceback.print_exc()
   finally:
    for context in b.contexts:context.close()
 server.shutdown()
 print('failed',failures,'errors',errors,flush=True)
 if failures or errors:sys.exit(1)
if __name__=='__main__':run()
