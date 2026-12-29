"""Inventory source entry points only. This never executes the application."""
from pathlib import Path
import re,csv,sys,difflib
from collections import Counter
root=Path(__file__).resolve().parents[2]
base=root/'docs/5.0'
source=Path(sys.argv[1]).resolve()
if not (source/'next'/'package.json').exists() or source==root:
 raise SystemExit('Pass the extracted, independent 4.5 source snapshot')
counts=Counter()

def test_for(path,kind):
 if path.startswith('android-'): return 'assembleDebug / testDebugUnitTest / lintDebug'
 if path.endswith('.rs'): return 'cargo test / smoke.ps1'
 if path.startswith('device-service'): return 'test-auth.mjs / test-flow.py'
 if path.startswith('docker/'): return 'Docker loopback'
 if path.startswith('preview-motion/'): return 'test_home.py / test_landing41.py'
 if 'collab' in path or 'live' in path:return 'test_shared_import.py / test_room_checkpoint.py'
 if path=='next/editor-history.ts': return 'test_editor_history.mjs / test_history_keyboard.py'
 if 'aurora' in path:return 'test_save_cold.py / test_save_ready.py / test_save_rim.py'
 if 'device' in path:return 'test_devices39.py / test-pages.py'
 if 'motion' in path or 'animate' in kind:return 'test_motion.py / test_motion_interrupt.py'
 if 'history' in path or 'draft' in path or 'storage' in path:return 'test_draft_recovery.py / test_save_conflict.py'
 if 'worker' in path:return 'test_web_offline.py / test_layout.py'
 return 'test_routes_rc.py / test_four_editor_ui.py'

# Resolve renamed entry points by unique handler/command, not by the
# nearest edit block. Candidate tests still require dynamic verification.
def replacement(path,kind,command,lines,original):
 if path=='next/editor-history.ts' and kind=='.getItem(':
  path='packages/storage/read-slots.ts'
  lines=(root/path).read_text('utf8').splitlines()
  locations=[i for i,line in enumerate(lines,1) if 'storage.getItem(key)' in line]
  if locations:return ';'.join(path+'#L'+str(i) for i in locations)
 if path=='device-service/server.mjs':
  path='device-service/service.ts'
  lines=(root/path).read_text('utf8').splitlines()
 if path.startswith('next/layouts/'):
  if kind.startswith('data-'):
   token=kind+'"'+command+'"'
  else:
   token={('@click','.stop'):'data-stop-click',('@click',''):'data-toggle-source',
          ('@pointerdown','.stop'):'data-stop-pointer',('keydown','.esc'):'data-close-escape'}.get((kind,command))
 else:
  token={
   ('device-service/service.ts',".on("):"server.on('close'",
   ('next/component-placement.ts','addEventListener('):"box.addEventListener('cancel'",
   ('next/device-sync/aurora.js','.postMessage('):'worker.postMessage({id:',
   ('next/er-guides.ts','.animate('):'track(sheet.animate(',
   ('next/er-layout-preview.ts','onmessage'):'worker.onmessage=',
   ('next/er-layout-preview.ts','.postMessage('):'worker.postMessage(',
   ('next/layout-worker.ts','onmessage'):'self.onmessage=',
   ('next/layout-worker.ts','.postMessage('):'self.postMessage({...stamp,positions})',
   ('next/menus.ts','.animate('):'track(el.animate(',
   ('next/motion.ts','.animate('):'track(el.animate([{opacity:.55}',
   ('next/motion.ts','addEventListener('):"document.addEventListener('pointerdown',()=>{cancelAnimationFrame(frame)",
   ('next/peer-motion.ts','.animate('):'state.fade=window.nkMotion.track(',
   ('next/peer-motion.ts','nkMotion.'):'state.fade=window.nkMotion.track(',
   ('next/screens.ts','#/tools/'):"href:'#/tools/'+key"
  }.get((path,kind))
 matches=[i for i,line in enumerate(lines,1) if token and token in line]
 if len(matches)>1 and path.startswith('next/layouts/'):
  # Toolbar and empty-state controls can use the same command.
  context=[new for old,new in (('@pointerdown.stop','data-stop-pointer'),
           ('@click.stop','data-stop-click'),('data-act="add-op"','data-act="add-op"')) if old in original]
  matches=[i for i in matches if all(attr in lines[i-1] for attr in context)]
 if len(matches)==1:return path+'#L'+str(matches[0])

with (base/'entrypoints.csv').open('w',encoding='utf-8-sig',newline='') as f:
 out=csv.writer(f,lineterminator='\n')
 out.writerow(['源码','行','入口类型','原功能/命令','平台','权限初筛','输入输出/格式','交互与动效','新实现','候选用例','状态','证据'])
 for folder in ('next','assets/js','tools/collab','device-service','docker','android-companion/app/src/main','preview-motion'):
  for p in sorted((source/folder).rglob('*')):
   if p.suffix not in ('.ts','.js','.mjs','.cjs','.rs','.kt','.html') or set(p.parts)&{'target','node_modules','dist','dist-exam','release','test-results','vendor'} or p.name.startswith('test'):continue
   path=p.relative_to(source).as_posix()
   platform='Android' if p.suffix=='.kt' else 'Tauri' if p.suffix=='.rs' else 'Server' if folder in ('device-service','docker') else 'Web/Tauri'
   access='Exam' if '.exam.' in path else 'Standard' if '/layouts/' in path or 'device-' in path else '待核对'
   old=p.read_text('utf8',errors='replace').splitlines()
   new=(root/path).read_text('utf8',errors='replace').splitlines() if (root/path).is_file() else []
   mapping={}
   for tag,a,b,c,d in difflib.SequenceMatcher(None,old,new).get_opcodes():
    for k in range(a,b):
     if tag=='equal': mapping[k]=(str(c+k-a+1),'同文定位')
     elif tag=='replace': mapping[k]=(str(c+1)+'-'+str(d),'改写块待复核')
   for i,line in enumerate(old,1):
    for match in re.finditer(r"""(data-(?:act|tr|op|cmd|history)=|register\(|addEventListener\(|invoke(?:<[^>]+>)?\(|new Worker\(|\.on\(|#\/tools\/|@(?:click|pointerdown)|tauri::command|onmessage|contextmenu|keydown|nkMotion\.|\.animate\(|\.getItem\(|\.put\(|\.getObjectStore\(|indexedDB\.open\(|\.postMessage\(|onCreate\(|\.onerror|\.onabort|\.onupgradeneeded)\s*['"]?([\w.:-]{0,80})""",line):
     kind,command=match.groups()
     span,status=mapping.get(i-1,('','旧行已移除'))
     target=path+'#L'+span if span else ''
     if status!='同文定位':
      resolved=replacement(path,kind,command,new,line)
      if resolved:target,status=resolved,'改写入口定位'
     counts[status]+=1
     io='事件参数' if 'Listener' in kind or kind.startswith('@') else '消息' if 'essage' in kind or 'Worker' in kind else '本地存储' if 'Item' in kind or 'indexedDB' in kind else '待核对'
     action=command if io=='事件参数' else '动效' if 'Motion' in kind or 'animate' in kind else '待核对'
     out.writerow([path,i,kind,command,platform,access,io,action,target,test_for(path,kind),status,path+'#L'+str(i)])
print(counts)
