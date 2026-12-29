"""Exercise real NSIS installers in an isolated Sandboxie box on Windows.

Run on an idle test machine with Sandboxie Plus, Playwright and WebView2.
Provide SHA256-verified historical installers and a local candidate. Each
execution creates a new named sandbox. Its contents are left for inspection.
Use --also OLD1 OLD2 for more rollback cycles on the same profile.
Use --independent to create a fresh profile for every historical release.
"""
import argparse
from contextlib import closing, contextmanager
import ctypes
import hashlib
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import time
import urllib.request
import uuid

from playwright.sync_api import sync_playwright
from test_legacy_roundtrip import ROOT, SEED, compare, database


def run(*args, timeout=240):
    return subprocess.check_output(args, timeout=timeout, creationflags=subprocess.CREATE_NO_WINDOW,
                                   stderr=subprocess.STDOUT).decode(errors='replace').strip()


def powershell(script):
    return run('powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script)


def wait_for(read, timeout=45):
    until = time.monotonic() + timeout
    while time.monotonic() < until:
        value = read()
        if value:
            return value
        time.sleep(.2)
    raise TimeoutError('Desktop application did not reach expected state')


@contextmanager
def configuration_lock():
    # Sandboxie has one configuration database for all users and editions.
    # Windows releases the file lock if an interrupted process disappears.
    import msvcrt
    root = ROOT/'test-results/install6-win'
    root.mkdir(exist_ok=True,parents=True)
    with (root/'profiles.lock').open('a+b') as handle:
        handle.seek(0)
        def acquire():
            try:
                msvcrt.locking(handle.fileno(),msvcrt.LK_NBLCK,1)
                return True
            except OSError:
                return False
        wait_for(acquire,90)
        try:
            yield
        finally:
            msvcrt.locking(handle.fileno(),msvcrt.LK_UNLCK,1)


class Installation:
    def __init__(self, exam):
        with configuration_lock():
            try:
                self.initialize(exam)
            except Exception:
                if hasattr(self, 'lease'):
                    self.stop.touch()
                    self.lease.wait(timeout=20)
                if getattr(self,'registered',False) and Path(self.ini('query','FileRootPath')) == self.root:
                    self.ini('set','Enabled','n')
                raise

    def initialize(self, exam):
        self.box = 'NKDBTest' + uuid.uuid4().hex[:12]
        self.name = 'NKDB Exam' if exam else 'NKDB'
        self.identifier = 'app.nkdb.exam' if exam else 'app.nkdb.desktop'
        self.base = ROOT / 'test-results' / 'windows-installed' / self.box
        self.root = self.base / 'profile'
        self.dest = self.base / 'application'
        self.exe = self.dest / (self.name+'.exe')
        self.local = self.root / 'user/current/AppData/Local'
        self.base.mkdir(parents=True)
        if any(c in str(self.base) for c in "'%&!()"):
            raise RuntimeError('Use a plain working path')
        print('Isolated profile', self.root, flush=True)
        tools = Path(os.environ['ProgramFiles']) / 'Sandboxie-Plus'
        self.start = [tools/'Start.exe', '/box:'+self.box, '/silent', '/wait', '/hide_window']
        def ini(action,*args):
            return run(tools/'SbieIni.exe',action,self.box,*args)
        self.ini = ini
        if ini('query') or self.root.exists():
            raise RuntimeError('Refusing to reuse a box')
        ini('set','FileRootPath',str(self.root))
        self.registered=True
        for key in ('OpenCredentials','OpenProtectedStorage','AutoDelete','AutoRecover'):
            ini('set',key,'n')
        for location in ('%AppData%', '%Local AppData%'):
            for name in ('NKDB','NKDB Exam','deepDB','deepDB Clean','app.nkdb.desktop','app.nkdb.exam'):
                ini('append','WriteFilePath',location+'\\'+name)
        for name in ('NKDB','NKDB Exam'):
            for prefix in ('NyxKy','Microsoft/Windows/CurrentVersion/Uninstall'):
                ini('append','WriteKeyPath',('HKEY_CURRENT_USER/Software/'+prefix+'/'+name).replace('/','\\'))
        for key in ('NKDB Project','NKDB Workspace','.nkdb','.nkspace'):
            ini('append','WriteKeyPath','HKEY_CURRENT_USER\\Software\\Classes\\'+key)
        ini('set','Enabled','y')
        if Path(ini('query','FileRootPath')) != self.root:
            raise RuntimeError('Wrong sandbox root')
        marker = self.box+'.txt'
        cmd = self.base/'isolation.cmd'
        cmd.write_text('@echo off\n' + ''.join(
            f'dir /b /a "%APPDATA%\\{name}" 2>nul | findstr . >nul\nif not errorlevel 1 exit /b 31\n'
            for name in ('NKDB','NKDB Exam','deepDB','deepDB Clean','app.nkdb.desktop','app.nkdb.exam')) +
            f'echo isolated > "%LOCALAPPDATA%\\{marker}"\nreg add HKCU\\Software\\{self.box} /v marker /d isolated /f\n')
        # Keep the sandbox registry hive mounted between NSIS and WebView2.
        # Otherwise a sandbox emptying just as the next process starts can
        # race the launch. Do not retry failed installs or missed launches.
        self.stop = self.base/'finished'
        self.lease = subprocess.Popen([*self.start, 'powershell.exe','-NoProfile','-NonInteractive','-Command',
             f"Set-Content -LiteralPath (Join-Path $env:LOCALAPPDATA '{self.box}.ready') -Value isolated -ErrorAction Stop;$end=(Get-Date).AddMinutes(45);while((Get-Date) -lt $end -and !(Test-Path -LiteralPath '{self.stop}')){{Start-Sleep -Milliseconds 500}}"],
             creationflags=subprocess.CREATE_NO_WINDOW)
        def ready():
            if self.lease.poll() is not None:
                raise RuntimeError(('Isolated profile lease failed',self.lease.returncode))
            return (self.local/(self.box+'.ready')).is_file()
        wait_for(ready)
        run(*self.start,'cmd.exe','/d','/c',cmd)
        if ((Path(os.environ['LOCALAPPDATA'])/marker).exists() or not (self.local/marker).exists() or
                powershell(f"Test-Path HKCU:/Software/{self.box}")!='False'):
            raise RuntimeError('Sandbox isolation check failed')
        if self.lease.poll() is not None:
            raise RuntimeError('Isolated profile lease failed')

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.stop.touch()
        self.lease.wait(timeout=15)
        with configuration_lock():
            if Path(self.ini('query','FileRootPath')) == self.root:
                self.ini('set','Enabled','n')

    def virtual(self,path):
        return self.root/'drive'/path.drive[0]/path.relative_to(path.anchor)

    def wait_image(self, path):
        virtual = self.virtual(path)
        if virtual.exists():
            available = None
            def released():
                nonlocal available
                # Restart Manager and WebView2 may retain the application
                # image after the top-level process has closed.
                create = ctypes.windll.kernel32.CreateFileW
                create.restype = ctypes.c_void_p
                handle = create(str(virtual),0xc0000000,0,None,3,0,None)
                if handle == ctypes.c_void_p(-1).value:
                    available = None
                    return False
                ctypes.windll.kernel32.CloseHandle(ctypes.c_void_p(handle))
                # After the window exits, the last child may still pass its
                # image to a scanner. Require continuous access, not one probe.
                if available is None:
                    available = time.monotonic()
                return time.monotonic()-available>=2
            start = time.monotonic()
            wait_for(released,180)
            print('Image available after',round(time.monotonic()-start,2),'seconds',flush=True)

    def install(self, setup):
        if self.dest.exists() or powershell(f"Get-Process -Name '{self.name}' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id;exit 0"):
            raise RuntimeError('Refusing to touch an existing installation or process')
        print('Install',setup.name,hashlib.sha256(setup.read_bytes()).hexdigest(),flush=True)
        self.wait_image(self.exe)
        # Capture diagnostics from the actual NSIS process in the box.
        cmd=self.base/'install.cmd'
        setup=setup.resolve(strict=True)
        if any(c in str(setup) for c in '%!&"'):
            raise RuntimeError('Use a plain installer path')
        cmd.write_text(f'@echo off\n"{setup}" /S /NS /UPDATE /D={self.dest}\nexit /b %errorlevel%\n')
        try:
            run(*self.start,'cmd.exe','/d','/c',cmd)
        except subprocess.CalledProcessError as error:
            print('NSIS failed',error.returncode,error.output.decode(errors='replace')[-512:],flush=True)
            self.wait_image(self.exe)
            raise
        if self.dest.exists() or not self.virtual(self.exe).is_file():
            raise RuntimeError('Unexpected installation location')

    def launch(self, pw):
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port = sock.getsockname()[1]
        cmd = self.base/'open.cmd'
        cmd.write_text(f'@echo off\nset WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port={port} --remote-debugging-address=127.0.0.1\n"{self.exe}"\n')
        self.process = subprocess.Popen([*self.start,'cmd.exe','/d','/c',cmd],creationflags=subprocess.CREATE_NO_WINDOW)
        url = f'http://127.0.0.1:{port}'
        def ready():
            if self.process.poll() is not None:
                raise ChildProcessError(self.process.returncode)
            try:
                with urllib.request.urlopen(url+'/json/list',timeout=1) as response:
                    return any(p['url'].startswith('http://tauri.localhost/') for p in json.load(response))
            except OSError:
                return False
        wait_for(ready)
        browser = pw.chromium.connect_over_cdp(url)
        session = browser.new_browser_cdp_session()
        def page():
            session.send('Browser.getVersion')
            for ctx in browser.contexts:
                for p in ctx.pages:
                    if p.url.startswith('http://tauri.localhost/') and p.evaluate('!!window.WS && !!window.nkDisk'):
                        return p
        return wait_for(page)

    def window(self):
        return f"$p=Get-Process -Name '{self.name}'|Where-Object Path -eq '{self.exe}';if(@($p).Count -ne 1){{exit 1}};"

    def close(self, crash=False):
        action = '$p.Kill();' if crash else 'if(!$p.CloseMainWindow()){exit 1};'
        powershell(self.window()+action+'if(!$p.WaitForExit(20000)){exit 1}')
        self.process.wait(timeout=15)

    def theme(self,p):
        hwnd = int(powershell(self.window()+'$p.MainWindowHandle.ToInt64()'))
        def matches(dark):
            flag = ctypes.c_int()
            result = ctypes.windll.dwmapi.DwmGetWindowAttribute(ctypes.c_void_p(hwnd),20,ctypes.byref(flag),4)
            if result:
                raise RuntimeError('Windows DWM dark mode attribute unavailable')
            return bool(flag.value)==dark
        old = p.evaluate('WS.json("prefs",{})')
        try:
            for dark in (True,False):
                p.evaluate('dark=>{WS.set("prefs",{auto:false,dark});WS.prefs()}',dark)
                wait_for(lambda:matches(dark),5)
        finally:
            p.evaluate('prefs=>{WS.set("prefs",prefs);WS.prefs()}',old)
        print('PASS native title bar dark/light',flush=True)


def records(path):
    with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True)) as db:
        assert db.execute('PRAGMA integrity_check').fetchall()==[('ok',)]
        return dict(db.execute('SELECT key,value FROM records'))


def edit_library(p, label):
    # Use the same name across two independent editor namespaces. The slash
    # and colon belong to the name, not to the storage key grammar.
    return p.evaluate("""async label=>{
        const name='Shared / 相同: 名', saved={}
        for(const kind of ['er','noer']){
            const model=structuredClone(WS.get(kind).model)
            model.name=label+' '+kind
            const key='designerdb:v1:'+kind+':'+name
            saved[key]={name,kind,model}
            nkDisk.storage.setItem(key,JSON.stringify(saved[key]))
            nkDisk.storage.setItem('designerdb:v1:index:'+kind,JSON.stringify([{name}]))
        }
        // Rename AFTER the snapshot. Pulling the name from its first row
        // would incorrectly report the previous name.
        const projects=WS.list()
        Object.assign(projects.find(x=>x.id===WS.id),{name:label,description:'Memo '+label})
        WS.set('projects',projects)
        await nkDisk.flush()
        return saved
    }""",label)


def check_library(p, saved):
    for key, record in saved.items():
        assert p.evaluate('k=>JSON.parse(nkDisk.storage.getItem(k))',key)==record
        assert p.evaluate('k=>JSON.parse(nkDisk.storage.getItem("designerdb:v1:index:"+k))',
                          record['kind'])==[{'name':record['name']}]


def restore_library(p, generations, copies):
    groups=p.evaluate('WS.rollbackHistory.list()')
    for key, record in generations[-1].items():
        matching=[g for g in groups if g['projectId']==key]
        assert len(matching)==len(generations), (key,len(matching),len(generations))
        for group, original in zip(matching,reversed(generations)):
            assert group['name']==record['name']
            saved=p.evaluate('id=>WS.rollbackHistory.archive(id)',group['id'])
            assert saved['name']==record['name'] and saved['history']==[] and saved['database']==''
            assert saved['data']=={record['kind']:{'model':original[key]['model']}}
        copy=p.evaluate('id=>WS.rollbackHistory.restore(id)',matching[0]['id'])
        assert copy and copy not in copies and copy!=p.evaluate('WS.id')
        copies[copy]=p.evaluate('id=>WS.readProject(id)',copy)
        assert copies[copy]['data']=={record['kind']:{'model':record['model']}}
    print('PASS same-name model recovery, isolated by editor',len(copies),flush=True)


def exercise(pw, host, releases, candidate, crash=False, mirrors=False):
    suffix = 'Exam' if host.name.endswith('Exam') else 'standard'
    frozen = None
    generations = []
    recovered = {}
    library = []
    model_copies = {}
    live_library = {}
    workspace = host.local/host.identifier
    for i,setup in enumerate(releases):
        host.install(setup)
        p = host.launch(pw)
        try:
            p.evaluate('window.nkReady')
            version = p.evaluate('DEEPDB_VERSION')
            assert version.startswith('5.' if setup==candidate else '4.') and version in setup.name, (setup.name,version)
            assert p.evaluate('window.NKDB_EDITION||"standard"')==suffix.lower()
            if not i:
                assert len(p.evaluate('WS.list()'))==1
                seed = p.evaluate(SEED,database())
                expected = seed['original']
                inactive = p.evaluate('id=>WS.readProject(id)',seed['other'])
                compare(expected,inactive,'inactive copy',name=False)
            else:
                compare(expected,p.evaluate('WS.pack()'),'installed app')
                compare(inactive,p.evaluate('id=>WS.readProject(id)',seed['other']),'inactive')
                check_library(p,live_library)
                if setup==candidate:
                    assert p.evaluate("window.__TAURI_INTERNALS__.invoke('workspace_snapshot_available')")
                    directory = p.evaluate("window.__TAURI_INTERNALS__.invoke('workspace_recover_copy')")
                    assert records(workspace/'workspace.pre-v5.sqlite3') == frozen
                    assert records(workspace/Path(directory).name/'workspace.sqlite3') == frozen
                    host.theme(p)
                    if mirrors:
                        assert p.evaluate('!!WS.rollbackHistory')
                        if generations:
                            groups = p.evaluate('async()=> (await WS.rollbackHistory.list()).filter(x=>x.projectId===WS.id)')
                            assert len(groups)==len(generations),(len(groups),len(generations))
                            for group, original in zip(groups,reversed(generations)):
                                saved=p.evaluate('id=>WS.rollbackHistory.archive(id)',group['id'])
                                compare(original,saved,'protected history')
                                assert group['name']==original['name']
                                assert saved['metadata']['description']=='Memo '+original['name']
                            copy=p.evaluate('id=>WS.rollbackHistory.restore(id)',groups[0]['id'])
                            assert copy!=seed['id'] and copy!=seed['other'] and copy not in recovered
                            recovered[copy]=generations[-1]
                            compare(generations[-1],p.evaluate('id=>WS.readProject(id)',copy),'new recovery copy',name=False)
                            item=p.evaluate('id=>WS.list().find(row=>row.id===id)',copy)
                            assert item['name'].startswith(generations[-1]['name'])
                            assert item['description']=='Memo '+generations[-1]['name']
                            restore_library(p,library,model_copies)
                            check_library(p,live_library)
                            compare(expected,p.evaluate('WS.pack()'),'active edits after restore')
                            print('PASS protected history, full copy and preserved rollback edits',len(groups),flush=True)
                        # Exercise the historical 30-row limit with real SQLite
                        # data, pinned milestones, and an independent active edit.
                        expected=p.evaluate("""async generation=>{
                          const old=await WS.pack()
                          const rows=old.history
                          while(rows.length<34){
                            const n=rows.length
                            rows.push({revisionId:'test-'+generation+'-'+n,label:'legacy-'+n,at:100-n,
                              manual:true,obj:{...rows.at(-1).obj,data:{...old.data,notes:{text:'early '+n}}}})
                          }
                          for(const row of rows.slice(-10))row.pinned=true
                          await WS.file(WS.id+'/history',rows)
                          return WS.pack()
                        }""",i)
                edited = p.evaluate("""async text=>{
                    if(!WS.save('notes',{text}))throw Error('editing failed')
                    await WS.snapshot(text)
                    return WS.pack()
                }""",f'{version}-{i}')
                if mirrors and version.startswith('4.0.'):
                    assert len(edited['history'])==30
                    assert edited['history'][1:]==expected['history'][:29]
                else:
                    assert all(row in edited['history'] for row in expected['history'])
                assert edited['database']==expected['database']
                assert edited['data']['notes']['text']==f'{version}-{i}'
                for key in expected['data']:
                    if key!='notes':
                        assert expected['data'][key]==edited['data'][key]
                expected=edited
                if mirrors:
                    expected['name']=f'Renamed {version} #{i}'
                    live_library=edit_library(p,expected['name'])
                if mirrors and setup==candidate:
                    generations.append(expected)
                    library.append(live_library)
            p.evaluate('nkDisk.flush()')
        finally:
            host.close(crash=crash and i==1)
        current = records(workspace/'workspace.sqlite3')
        if not i:
            frozen = current
        print('PASS',suffix,version,len(expected['history']),'versions',len(current),'records',flush=True)
    if crash or mirrors:
        p = host.launch(pw)
        try:
            p.evaluate('window.nkReady')
            compare(expected,p.evaluate('WS.pack()'),'reopened')
            for copy,original in recovered.items():
                compare(original,p.evaluate('id=>WS.readProject(id)',copy),'reopened recovery copy',name=False)
            if mirrors:
                assert len(recovered)==(len(releases)-2)//2
                assert len(model_copies)==len(recovered)*2
                check_library(p,live_library)
                for copy,original in model_copies.items():
                    compare(original,p.evaluate('id=>WS.readProject(id)',copy),'reopened named model')
                print('PASS reopened independent named models',len(model_copies),flush=True)
                print('PASS reopened independent copies',len(recovered),flush=True)
            if crash:
                print('PASS committed edits after forced exit and reopen',flush=True)
        finally:
            host.close()


if __name__=='__main__':
    if not __debug__ or os.name!='nt':
        raise SystemExit('Run with assertions enabled on Windows')
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('old',type=Path)
    parser.add_argument('new',type=Path)
    parser.add_argument('--exam',action='store_true')
    parser.add_argument('--also',type=Path,nargs='+',default=[])
    parser.add_argument('--independent',action='store_true')
    parser.add_argument('--crash',action='store_true',help='Force exit only the sandbox app after first 5.x commit')
    parser.add_argument('--mirrors',action='store_true',help='Recover pinned histories cut by older writers')
    args=parser.parse_args()
    old=[args.old,*args.also]
    with sync_playwright() as playwright:
        for group in ([[x] for x in old] if args.independent else [old]):
            with Installation(args.exam) as installation:
                sequence=[group[0],args.new]+[item for previous in group for item in (previous,args.new)]
                exercise(playwright,installation,sequence,args.new,args.crash,args.mirrors)
