"""Local incremental checks. From repository root:
python tools/local-monitor/impact.py --base HEAD~1 --dry-run --level 2
python tools/local-monitor/impact.py --level 2 --snapshot next/dist --environment-id chrome-159
An explicit --snapshot must match the checkout. No release or soak jobs are run.
"""
import argparse
import contextlib
import hashlib
import http.server
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STORE = Path(tempfile.gettempdir()) / 'nk4-rc28' / 'impact'
# Overlap is intentional. A changed module can affect several controllers.
RULES = {
 'collab': ('tools/collab/|next/(live|room-|peer-|sync-)', 'tools/collab/test_*.mjs tools/collab/test_*.cjs', 'invite_boot discussion sync_graph'),
 'storage': ('next/(model-store|disk|draft-|recovery|workspace|project-|import-|json-|history-|cloud)', 'next/test_draft_port.cjs next/test_recovery_*.mjs', 'quota_reopen draft_recovery disk_queue model_store history_view @storage @save_sync'),
 'layout': ('next/(geometry/|er-layout)', 'next/test_geometry.cjs', 'guides layout render_profiles'),
 'board': ('next/(board|attribute-canvas|er-|node-|minimap|marker-|edges|viewport|interaction|performance-profile)', 'next/test_viewport.mjs', 'board interaction zoom_settle guides large render_profiles'),
 'motion': ('next/(motion|desktop-motion|shared-view|tool-surface|app[.]|performance-profile|workspace-polish)', '', 'motion motion_interrupt shared_view tool_polish'),
 'home': ('assets/(css|js)/home-alt[.]', '', '@home_motion @responsive'),
 'tools': ('next/(algebra|ra-|translater-|noer-|models|field-tree|serializers|templates)', 'next/test_algebra_engine.mjs', 'serializers views nested_fields algebra_tour'),
 'shell': ('next/(router|main[.]|stage[.]|i18n|core[.]|preferences|panel|settings|projects[.])|assets/css/(?!home-alt[.])|index[.]html', '', 'routes_rc settings_link @themes'),
}
def git(*args):
    raw=subprocess.check_output(['git',*args],cwd=ROOT)
    return set(filter(None,raw.decode('utf8').split(chr(0))))

def source_id():
    # Re-enumerate on each check. A new source file can affect TS glob
    # inclusion even if every file known at the start is unchanged.
    paths=git('ls-files','-z','--cached','--others','--exclude-standard','--',
              'next','tools/collab','assets','tools/studio','index.html','sw.js','desktop/build')
    paths={ROOT/p for p in paths if Path(p).suffix in
           ('.py','.ts','.mjs','.cjs','.js','.css','.html','.json','.rs','.wasm','.toml','.lock','.mts','.vue')}
    paths.add(Path(__file__).resolve())
    for folder in ('next','tools/collab'):
        paths.add(ROOT/folder/'node_modules/.package-lock.json')
    try:return fingerprint(paths)
    except FileNotFoundError:return None

def select(changes):
    selected,unknown=set(),set()
    for path in changes:
        modules={k for k,(pattern,_,_) in RULES.items() if re.match(pattern,path)}
        if not modules:unknown.add(path)
        selected.update(modules)
    return selected,unknown

def plan(modules):
    jobs={}
    if modules-{'home'}:
        jobs['types']=(1,['node','next/node_modules/typescript/bin/tsc','--noEmit','-p','next'])
    if 'collab' in modules:
        jobs['collab-types']=(1,['node','next/node_modules/typescript/bin/tsc','--noEmit','-p','tools/collab'])
    if 'home' in modules:
        jobs['home-syntax']=(1,['node','--check','assets/js/home-alt.js'])
    for k in sorted(modules):
        _,units,browser=RULES[k]
        for pattern in units.split():
            for test in sorted(ROOT.glob(pattern)) or [ROOT/pattern]:
                path=test.relative_to(ROOT).as_posix()
                jobs[path]=(1,['node',path])
        for name in browser.split():
            path=('tools/studio/' if name.startswith('@') else 'next/')+'test_'+name.lstrip('@')+'.py'
            jobs[path]=(2,[sys.executable,path])
    return jobs

def fingerprint(paths,base=None):
    h=hashlib.sha256()
    for path in sorted(set(paths)):
        h.update(str(path.relative_to(base) if base else path).encode())
        h.update(hashlib.sha256(path.read_bytes()).digest() if path.is_file() else b'absent')
    return h.hexdigest()

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args):pass

def verified_tree(path):
    if path.is_symlink() or getattr(path,'is_junction',lambda:False)():
        raise ValueError('Snapshot root must be a real directory')
    files=list(path.rglob('*'))
    if any(f.is_symlink() or getattr(f,'is_junction',lambda:False)() for f in files):
        raise ValueError('Snapshot contains links')
    return fingerprint(files,path)

@contextlib.contextmanager
def serve(snapshot):
    with tempfile.TemporaryDirectory() as tmp:
        target=Path(tmp)/'web'
        expected=verified_tree(snapshot)
        shutil.copytree(snapshot,target,symlinks=True)
        if verified_tree(target)!=expected or verified_tree(snapshot)!=expected:
            raise ValueError('Snapshot changed during copy')
        with http.server.ThreadingHTTPServer(('127.0.0.1',0),lambda *a:Quiet(*a,directory=str(target))) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:yield 'http://127.0.0.1:%s/'%server.server_port,expected
            finally:server.shutdown()

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base',default='HEAD')
    parser.add_argument('--level',type=int,choices=[1,2],default=1)
    parser.add_argument('--dry-run',action='store_true')
    parser.add_argument('--snapshot',type=Path)
    parser.add_argument('--environment-id',help='Stable browser and installed dependency identity. Omit to avoid cache reuse.')
    args=parser.parse_args()
    base=subprocess.check_output(['git','rev-parse','--verify','--end-of-options',args.base+'^{commit}'],cwd=ROOT,text=True).strip()
    changes=git('diff','--name-only','-z',base,'--')|git('ls-files','--others','--exclude-standard','-z')
    changes={p for p in changes if not p.startswith('docs/')}
    modules,unknown=select(changes)
    # Test-only changes must exercise themselves. Keep unrecognised test
    # harnesses in review instead of inventing their environment.
    known=plan(set(RULES))
    jobs={k:v for k,v in plan(modules).items() if v[0]<=args.level}
    for path in sorted(changes.intersection(known)):
        if known[path][0]<=args.level and (ROOT/path).is_file():
            jobs[path]=known[path]
            unknown.discard(path)
    print(json.dumps(dict(modules=sorted(modules),review=sorted(unknown),checks=list(jobs))))
    if args.dry_run:return 2 if unknown else 0
    if not jobs:return 2
    STORE.mkdir(exist_ok=True,parents=True)
    env=dict(os.environ,PYTHONUTF8='1',NKDB_BROWSERS='chrome')
    node=subprocess.check_output(['node','--version'],text=True).strip()
    identity=[platform.platform(),sys.version,node,args.environment_id,env.get('CHROMIUM_PATH'),env.get('NKDB_TEST_EDITION')]
    # Include runtime switches in the fingerprint, never in the ledger.
    identity.append(sorted((k,v) for k,v in env.items() if k.startswith(
        ('NKDB_','DDB_','DEEPDB_','PLAYWRIGHT_','NODE_','PYTHON','TEST_'))))
    source=source_id()
    if source is None:return 2
    result=2 if unknown else 0
    with contextlib.ExitStack() as stack:
        artifact=None
        if args.level==2 and args.snapshot and (args.snapshot/'index.html').is_file():
            env['TEST_URL'],artifact=stack.enter_context(serve(args.snapshot.absolute()))
        for name,(level,cmd) in jobs.items():
            key=hashlib.sha256(json.dumps([source,identity,cmd,artifact if level==2 else None]).encode()).hexdigest()
            marker=STORE/key
            start=time.time()
            if source_id()!=source:state='STALE'
            elif level==2 and not artifact:state='BLOCKED'
            elif args.environment_id and marker.is_file():state='CACHED'
            else:
                try:
                    code=subprocess.run(cmd,cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=90 if level==1 else 180).returncode
                    state='PASS' if code==0 else 'FAIL'
                except subprocess.TimeoutExpired:state='TIMEOUT'
                except OSError:state='BLOCKED'
                if source_id()!=source:state='STALE'
                if state=='PASS' and args.environment_id:marker.touch()
                elif state!='PASS':marker.unlink(missing_ok=True)
            if state not in ('PASS','CACHED'):result=1
            row=dict(test=name,level=level,state=state,at=start,seconds=round(time.time()-start,2),key=key,modules=sorted(modules))
            with (STORE/'results.jsonl').open('a',encoding='utf8') as f:f.write(json.dumps(row)+chr(10))
            print(name,state,flush=True)
            if state=='STALE':break
    return result

if __name__=='__main__':sys.exit(main())
