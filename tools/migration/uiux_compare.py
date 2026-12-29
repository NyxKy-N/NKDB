"""Make a standalone, offline index. Never write to the captured PNG files."""
import hashlib,json,re
from pathlib import Path
from PIL import Image,ImageChops
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2]
out=root/'docs/handoffs/2026-12-28-nkdb-ui-ux'
before=root/'test-results/refactor5/uiux/baseline-dist'
def build(path):
    js=(path/'assets/js/version.js').read_text('utf8')
    return re.search("NKDB_BUILD='([^']+)'",js)[1]
builds=dict(before=build(before),after=build(root/'next/dist'),
            beforeExam=build(before.with_name('baseline-dist-exam')),afterExam=build(root/'next/dist-exam'))
samples={
'A':'本地四项目，短名与 InventoryLogisticsManagementSystem_OrderFulfillment_2026_Archive，切换自动保存并更改笔记',
'B':'从空模型手工创建 Name 与 名称，保存后重开，检查、定位、删除和取消',
'C':'学生、课程、选课，选中学生，120% 缩放，1024 → 1440 → 1024，含分栏恢复与收起临界点',
'D':'触控模拟，选课图或新建集合和查询，展开地图，再拖标题到右侧中点',
'E':'四工具共用选课项目，字号对照使用空图和设置页的字体滑块',
'F':'报告模板及 28 行手工结论，使用原操作栏分页，再回到报告标题输入框',
'G':'首次访问、迁移入口与登录页，未提交账号',
'H':'首页或隔离工作区，保留入口、键盘与系统偏好',
'I':'选课图，依次单击及反向操作文件、侧栏、小地图，再按 Ctrl+S',
'J':'390 宽触控选课图，展开地图后查看图例'}
def measure(key,m):
    r=m['rects']
    if key.startswith('A'):
        return '首卡 y={}，打开 y={} px'.format(m['titles'][0][1][1],' / '.join(str(v[2][1]) for v in m['titles'][:3 if m['width']>1000 else 1]))
    if key.startswith('B'):
        return (m.get('checks') or '选中 '+str(m.get('selection')))[:46]+' · '+str(m.get('tab'))
    if key.startswith('C'):
        return '画布 {} px · 缩放 {}% · 学生 x={}'.format(r['.tool-canvas'][2],str(m['zoom'])[:3],m['nodes'][0][1][0])
    if key[0] in 'DJ':
        return '地图与图例 / 缩放交集 '+ ' / '.join(str(m['overlap'].get(q,[0])[0]) for q in ('.canvas-legend','.zoom-chip'))+' px²'
    if key.startswith('E'):
        return ' · '.join(label+' '+str(m['fonts'][s])+' px' for label,s in [('标题','.tool-left .panel-title'),('页签','.tool-right .tab'),('图例','.canvas-legend'),('保存','#nk-save')] if s in m['fonts'])
    if key.startswith('F'):
        if 'light' in key or 'dark' in key:
            return '输入框边线 '+' / '.join(str(a[1]) for a in m['contrast'])+' ∶ 1'
        return '操作栏 y={} px · {}'.format(r['.nk-paper-actions'][1],m['sheet'] or m['focus'][1] or m['focus'][0])
    if not m['stable']:return '运行中的动画 '+str(len(m['animation']))+' 条（最多记录 6 条）'
    return '页面横溢 '+str(m['overflow'])+' px'
def note(key,old,new):
    if key.startswith(('H-home','H-welcome')):
        return '首页保持原样。旧版迁移弹窗受首页维护约定保护，仍会出现。'
    if key.startswith('B-'):
        return '原来 Name 被替换为名称。现在按原始名称与 ID 定位，标签只计错误和警告，列表另列建议、提示和总数。'
    if key.startswith('A-'):
        return '新建为主操作。已自动保存时降低保存按钮权重，未保存时恢复。核对同一行卡片按钮基线与窄屏首卡位置。'
    if key[0]=='C':
        return '原来在 1025 px 同时恢复两栏。现在按容器逐栏过渡，回缩预留 16 px 缓冲，维持缩放并优先保留已选对象。'
    if key[0] in 'DJ':
        return '地图避让图例、缩放和侧栏开关。空间不足时可用问号查看图例。未展开或不显示的控件交集为零。'
    if key[0]=='E':
        return '历史操作成组，界面文字随字号设置变化。图形几何与字号保持独立。'
    if key[0]=='F':
        return '对照实际边线像素。原版滚动到导出区，新版使用标题附近的跳转和返回按钮。翻页沿用原预览。'
    if key[0]=='G':
        if key=='G-phone':return '登录前说明普通手机仅可浏览首页和验证账号，编辑仍需受支持设备。'
        if key=='G-desktop':return '桌面离线入口保持不变。'
        return '引导使用运行版本，迁移与备份说明可在更新日志按需展开。'
    return '保留原交互。动态帧按相同触发点采集，截图时刻可能相差数帧。精确时点见每张图的动画记录。'
names=lambda phase:{f.stem for f in (out/phase).glob('*.png')}
assert names('before')==names('after'),names('before')^names('after')
pairs=[]
for key in sorted(names('before')):
    frames=[]
    for phase in ('before','after'):
        path=out/phase/(key+'.png')
        m=json.loads(path.with_suffix('.json').read_text('utf8'))
        assert hashlib.sha256(path.read_bytes()).hexdigest()==m['sha256']
        with Image.open(path) as im:
            assert im.size==(m['width'],m['height'])
            im.verify()
        m.update(file=path.relative_to(out).as_posix(),build=builds[phase],caption=measure(key,m))
        frames.append(m)
    old,new=frames
    for attr in ['browser','width','height','dpr','lang','theme','touch','motion','step','stable','route']:
        assert old[attr]==new[attr],(key,attr,old[attr],new[attr])
    assert not new['overflow'],key
    result=dict(name=key,step=old['step'],sample=samples[key[0]],description=note(key,old,new),before=old,after=new)
    if key.startswith(('H-home','H-welcome')):
        with Image.open(out/old['file']) as a,Image.open(out/new['file']) as b:
            delta=ImageChops.difference(a.convert('RGB'),b.convert('RGB'))
            r,g,b=delta.split()
            histogram=ImageChops.lighter(r,ImageChops.lighter(g,b)).histogram()
            changed=sum(histogram[1:])
            peak=max(i for i,count in enumerate(histogram) if count)
            result.update(identicalPixels=not changed,changedPixels=changed,maxChannelDelta=peak)
            result['description']+=f' 此组原图有 {changed} 个像素不同，单通道最大差值 {peak} / 255。'
            print(key,'identical pixels',not changed,'changed',changed,'peak',peak)
    pairs.append(result)
manifest=dict(builds=builds,conditions='Windows · Chrome · DPR 1 · 100% · 默认系统字体 · 独立数据 · 固定日期 2026-12-28 · 时间线按浏览器实际采样，不模拟真实设备',replay='tools/migration/uiux_capture.py before / after',pairs=pairs)
(out/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')
html=r'''<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>NKDB 5.0 · 工作区对照</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;width:min(100%,1840px);padding:clamp(12px,3vw,44px);color:#242435;background:#f6f6fb;font:15px/1.6 system-ui,sans-serif}
header,nav,.line{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header{justify-content:space-between}
h1{font-size:clamp(21px,3vw,31px);letter-spacing:-.03em;margin:0}h2{font-size:18px;margin:12px 0 0}
a{color:#5633b9}button,select{font:inherit;min-height:44px;background:white;color:inherit;border:1px solid #bbbaca;border-radius:12px;padding:6px 12px;cursor:pointer}
select{max-width:100%;min-width:0;flex:1 1 270px}button:hover,select:hover{border-color:#6143c2}
button[aria-pressed=true]{color:white;background:#6143c2;border-color:#6143c2}
nav{margin:18px 0}.line{margin:6px 0}.line span{margin-left:auto}p{margin:5px 0;color:#525266;overflow-wrap:anywhere}
main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:16px}main.single{grid-template-columns:minmax(0,1fr)}
figure{margin:0;min-width:0}figcaption{min-height:76px}img{display:block;cursor:zoom-in}
figure button{width:100%;padding:0;overflow:hidden;background:#e6e5f1}
figure img{width:100%;height:auto;max-height:76vh;object-fit:contain}
dialog{max-width:97vw;max-height:95vh;overflow:auto;border:0;border-radius:12px;padding:0}
dialog::backdrop{background:#121224cd}dialog button{position:sticky;top:8px;left:8px}dialog img{max-width:none;cursor:zoom-out}
@media(max-width:850px){main{grid-template-columns:minmax(0,1fr)}figcaption{min-height:0}.line span{margin:0}}
</style>
<header><h1>NKDB 5.0 · 工作区对照</h1><a href="manifest.json">完整测量记录</a></header>
<nav><select aria-label="场景"></select><button id="prev">上一组</button><button id="next">下一组</button></nav>
<div class="line"><button data-mode="both">并排</button><button data-mode="before">修改前</button><button data-mode="after">修改后</button><span id="counter"></span></div>
<section aria-live="polite"><h2></h2><p id="desc"></p><p id="condition"></p></section>
<main></main><p>左右方向键切换场景，空格对照前后，点击截图按原始尺寸查看，Esc 关闭。</p>
<dialog aria-label="原始截图"><button id="close">关闭</button><img alt=""></dialog>
<script>
const data=DATA, $=s=>document.querySelector(s), sel=$('select'),dialog=$('dialog')
let mode='both'
for(const item of data)sel.add(new Option(item.name+' · '+item.step,item.name))
function draw(){
 const i=sel.selectedIndex, item=data[i],f=item.after
 $('h2').textContent=item.step
 $('#desc').textContent=item.description
 $('#condition').textContent=[f.width+' × '+f.height,f.lang,f.theme,f.motion,f.touch?'触控模拟':'鼠标和键盘',item.sample].join(' · ')
 $('#counter').textContent=(i+1)+' / '+data.length
 for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',mode===b.dataset.mode)
 const grid=$('main')
 grid.replaceChildren()
 grid.classList.toggle('single',mode!=='both')
 for(const phase of ['before','after']){
  if(mode!=='both'&&mode!==phase)continue
  const p=item[phase], box=document.createElement('figure'), cap=document.createElement('figcaption'),
  link=document.createElement('a'), label=phase==='before'?'修改前':'修改后', button=document.createElement('button'), photo=new Image()
  link.textContent=label+' · 查看原图';link.href=p.file;link.target='_blank'
  cap.append(link,' · '+p.build,document.createElement('br'),p.caption)
  photo.alt=label+' · '+item.step;photo.src=p.file
  button.append(photo);button.onclick=()=>{$('dialog img').src=p.file;dialog.showModal();dialog.scrollTo(0,0)}
  box.append(cap,button);grid.append(box)
 }
 location.hash=item.name
}
function move(step){sel.selectedIndex=(sel.selectedIndex+step+data.length)%data.length;draw()}
$('#next').onclick=()=>move(1);$('#prev').onclick=()=>move(-1);sel.onchange=draw
$('dialog img').onclick=$('#close').onclick=()=>dialog.close()
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{mode=b.dataset.mode;draw()}
document.addEventListener('keydown',e=>{
 if(dialog.open||e.target===sel)return
 if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(e.key==='ArrowRight'?1:-1)}
 if(e.code==='Space'&&e.target===document.body){e.preventDefault();mode=mode==='after'?'before':'after';draw()}
})
sel.value=location.hash.slice(1)||'C-1025';if(sel.selectedIndex<0)sel.selectedIndex=0;draw()
</script></html>'''
(out/'compare.html').write_text(html.replace('DATA',json.dumps(pairs,ensure_ascii=False).replace('</','<\\/')),encoding='utf8')
with sync_playwright() as pw,pw.chromium.launch(channel='chrome') as b:
    for w in [1440,390]:
        page=b.new_page(viewport=dict(width=w,height=900))
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto((out/'compare.html').as_uri())
        page.locator('#next').click()
        page.locator('#prev').click()
        for mode in ('before','after','both'):
            page.locator('[data-mode='+mode+']').click()
            assert page.locator('figure').count()==(2 if mode=='both' else 1)
        page.locator('figure button').first.click()
        page.locator('dialog').wait_for()
        page.keyboard.press('Escape')
        page.locator('dialog').wait_for(state='hidden')
        count=page.evaluate("""async()=>{let n=0
        for(let i=0;i<sel.length;i++){
          sel.selectedIndex=i;draw()
          for(const image of document.querySelectorAll('figure img')){
             if(image.closest('figure').querySelector('a').href!==image.src)throw Error('wrong link')
             await image.decode();n++
          }
          if(document.documentElement.scrollWidth>innerWidth)throw Error('overflow '+sel.value)
        }
        return n}""")
        assert count==len(pairs)*2 and not errors,(count,errors)
        print('PASS offline',w,len(pairs),'pairs',count,'images and links')
        page.close()
