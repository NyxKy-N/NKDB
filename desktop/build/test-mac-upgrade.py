"""Test real 4.x and 5.x packages on a disposable hosted Mac or fresh local test account."""
import argparse
from contextlib import closing, contextmanager
import hashlib
import json
import os
from pathlib import Path
import plistlib
import shutil
import sqlite3
import struct
import subprocess
import sys
import tempfile
import time
import zipfile
import zlib

EDITIONS = {'NKDB': 'app.nkdb.desktop', 'NKDB Exam': 'app.nkdb.exam'}
MARKER = 'deepdb:2:electron-import-v1'
HISTORY = 'file:local/history'
READER = 'Resources/reader/Electron.app'
RELEASE_SHA256 = {
    '4.0.0':'89261e18f7ee426f37ec1a98a43e44859df4839bf97fbcaa1d5f6ec05f3fe6b1',
    '4.0.1':'af8c367ba144b3dc397839c79fa0acf661e892ed7d3a09cea6a6ad4e2e97c1b4',
    '4.0.2':'3062e2287876eb72515c7df2e75f0f542e09343237ff04e907895125eb55f78e',
    '4.0.3':'f119ae18da06268d8264fa60a6bd466151f8c489528c64f023563f8cf017f372',
    '4.5.0':'5719f85120677c12e8c2acd46755ebb8f19914387d123173dcdc17462edc660b',
}


def executable(data, edition, version):
    info = plistlib.loads(data)
    assert info['CFBundleIdentifier'] == EDITIONS[edition]
    assert info['CFBundleShortVersionString'] == version
    name = info['CFBundleExecutable']
    assert name and name not in ('.', '..') and Path(name).name == name
    return 'MacOS/' + name


def inspect(archive):
    """ZIP integrity and metadata are also testable without a Mac."""
    with archive.open('rb') as f:
        digest = hashlib.file_digest(f, 'sha256').hexdigest()
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        prefix, = [name.split('/')[0] for name in z.namelist()
                   if name.endswith('.dmg') and name.count('/') == 1]
        version = prefix.removeprefix('NKDB-').removesuffix('-macOS')
        assert prefix == 'NKDB-'+version+'-macOS'
        if version.startswith('4.'):
            assert RELEASE_SHA256.get(version)==digest, 'unknown or damaged historical release'
        assert z.getinfo(f'{prefix}/NKDB-{version}.dmg').file_size > 0
        for edition in EDITIONS:
            path = prefix+'/'+edition+'.app/Contents/'
            binary = executable(z.read(path+'Info.plist'), edition, version)
            for item in (binary, READER+'/Contents/MacOS/Electron'):
                with z.open(path+item) as f:
                    header = f.read(128)
                magic, count = struct.unpack_from('>II',header)
                assert magic in (0xcafebabe,0xcafebabf) and count == 2
                size = 20 if magic == 0xcafebabe else 32
                assert {struct.unpack_from('>I',header,8+i*size)[0] for i in range(count)} == {0x1000007,0x100000c}
        print('PASS ZIP CRC, metadata, universal binaries', archive.name, digest, flush=True)
    return prefix, version


def run(*args, **kw):
    subprocess.run(args, check=True, timeout=180, **kw)


def assessment(app):
    """Assess without changing host policy or removing quarantine attributes."""
    for label,command in (
        ('Gatekeeper',('spctl','--assess','--type','execute','--verbose=4',app)),
        ('Stapled ticket',('xcrun','stapler','validate',app)),
    ):
        try:
            result = subprocess.run(command, capture_output=True, text=True, timeout=90)
            print(label,app.name,'exit',result.returncode,
                  (result.stdout+result.stderr).strip()[-500:],flush=True)
        except subprocess.TimeoutExpired:
            print(label,app.name,'timed out',flush=True)


def fixture_theme(edition, dark):
    """Set the NKDB preference only in the hosted test user's freshly created WebKit store."""
    root = Path.home()/'Library/WebKit'/EDITIONS[edition]
    if os.environ.get('RUNNER_ENVIRONMENT')!='github-hosted' or not os.environ.get('NKDB_MAC_WINDOW'):
        return 'default'
    assert root.resolve()==root
    for candidate in root.rglob('*.sqlite3'):
        if candidate.name.lower()!='localstorage.sqlite3' or candidate.resolve()!=candidate:
            continue
        try:
            with closing(sqlite3.connect(candidate.as_uri()+'?mode=rw',uri=True)) as conn:
                # Only change the origin the application populated. Never create an origin.
                row = conn.execute("SELECT typeof(value) FROM ItemTable WHERE key LIKE 'deepdb:2:%' OR key LIKE 'nkdb:%' LIMIT 1").fetchone()
                if not row or row[0] not in ('text','blob'):
                    continue
                value = json.dumps({'auto':False,'dark':dark})
                conn.execute('INSERT OR REPLACE INTO ItemTable(key,value) VALUES(?,?)',
                             ('deepdb:2:prefs',value.encode('utf-16le') if row[0]=='blob' else value))
                conn.commit()
                return 'dark' if dark else 'light'
        except sqlite3.OperationalError as err:
            print('WebKit fixture preference unavailable',err.sqlite_errorname,flush=True)
    return 'default'


def titlebar(proc, edition, phase):
    """Only take process-specific screenshots in a disposable hosted session."""
    if os.environ.get('RUNNER_ENVIRONMENT')!='github-hosted' or not os.environ.get('NKDB_MAC_WINDOW'):
        return
    try:
        from PIL import Image,ImageStat
        out = Path(os.environ['RUNNER_TEMP'])/'mac-title'
        out.mkdir(exist_ok=True)
        window = subprocess.check_output([os.environ['NKDB_MAC_WINDOW'],str(proc.pid)],
                                          timeout=18,text=True).strip()
        if not window.isdigit() or int(window)<=0 or proc.poll() is not None:
            raise RuntimeError('Test window not visible')
        with tempfile.TemporaryDirectory() as tmp:
            full = Path(tmp)/'window.png'
            run('screencapture','-x','-o','-l'+window,full)
            with Image.open(full) as screen:
                w,h = screen.size
                assert w>=600 and h>=350
                region = screen.crop((0,0,w,min(140,h)))
                assert ImageStat.Stat(region.convert('L')).stddev[0] > 2
                region.save(out/f'{edition}-{phase}.png')
                print('PASS window capture',edition,phase,w,h,flush=True)
    except Exception as exc:
        print('Window capture unavailable',edition,phase,exc,flush=True)


def verify(folder, edition, version):
    app = folder / (edition+'.app')
    root = app / 'Contents'
    binary = root / executable((root/'Info.plist').read_bytes(),edition,version)
    for package, exe in [(app, binary),(root/READER,root/READER/'Contents/MacOS/Electron')]:
        run('codesign','--verify','--deep','--strict',package)
        run('lipo',exe,'-verify_arch','arm64','x86_64')
        assert os.access(exe, os.X_OK)
    return binary


@contextmanager
def mounted(archive, target, major):
    prefix,version = inspect(archive)
    assert version.startswith(major+'.')
    folder = target / prefix
    run('ditto','-x','-k',archive,target)
    mount = target / 'volume'
    run('hdiutil','attach',folder/f'NKDB-{version}.dmg','-readonly','-nobrowse','-mountpoint',mount)
    try:
        assert os.readlink(mount/'Applications') == '/Applications'
        for edition in EDITIONS:
            assert verify(folder,edition,version).read_bytes() == verify(mount,edition,version).read_bytes()
        yield mount,version
    finally:
        run('hdiutil','detach',mount)


def read(db):
    with closing(sqlite3.connect(db.as_uri()+'?mode=ro', uri=True)) as conn:
        assert conn.execute('PRAGMA integrity_check').fetchall() == [('ok',)]
        return dict(conn.execute('SELECT key,value FROM records'))


def fixture_edit(conn, phase, original):
    """Model an intervening save while the app is closed, only in the synthetic store."""
    envelope = json.loads(original[HISTORY])
    history = envelope['rows']
    assert isinstance(history,list) and isinstance(envelope['pool'],list)
    if phase == 1:
        history += [
            {'at': n, 'revisionId': f'compat-{n}', 'pinned': n <= 40,
             'label': f'版本 {n}', 'obj': {'data': {'notes': {'text': f'保存 {n}'}}}}
            for n in range(70-len(history),0,-1)
        ]
    else:
        assert phase == 3 and len(history) == 70
        envelope['rows'] = [{'at':100,'revisionId':'rollback','label':'Edited in 4.x',
                    'obj':{'data':{'notes':{'text':'回退编辑'}}}}] + history[:29]
    text = json.dumps(envelope,ensure_ascii=False,separators=(',',':'))
    assert conn.execute(
        'UPDATE records SET value=?, revision=revision+1 WHERE key=? AND value=?',
        (text,HISTORY,original[HISTORY])).rowcount == 1
    return text


def verify_mirror(db, archived, current):
    with closing(sqlite3.connect(db.as_uri()+'?mode=ro', uri=True)) as conn:
        frozen = conn.execute('SELECT generation FROM history_v5 WHERE key=? AND active=0 AND value=?',
                              (HISTORY,archived[HISTORY])).fetchone()
        assert frozen, 'original history not recoverable'
        copies = {}
        group = conn.execute('SELECT key,value,crc,expected FROM history_v5 WHERE generation=? AND active=0',
                             frozen).fetchall()
        for key,value,crc,expected in group:
            assert expected == len(group) and key not in copies
            assert zlib.crc32(value.encode()) == crc
            copies[key] = value
        assert {HISTORY,'file:local/db','designerdb:v1:draft:notes'} <= copies.keys()
        for key,value in copies.items():
            assert archived[key]==value
            live = conn.execute('SELECT value,crc FROM history_v5 WHERE key=? AND active=1',(key,)).fetchone()
            assert live==(current[key],zlib.crc32(current[key].encode())), 'rollback edit missing'
    print('PASS history archive 70 and rollback 30 including new edit, draft and database',flush=True)


def roundtrip(temp, old, new, edition, diagnostics):
    support = Path.home() / 'Library/Application Support'
    db = support / EDITIONS[edition] / 'workspace.sqlite3'
    snapshot = db.with_name('workspace.pre-v5.sqlite3')
    legacy = support / edition
    install = temp / 'Applications'
    install.mkdir(exist_ok=True)
    app = edition + '.app'
    # Run the fixture from the installed bundle too. Never launch a helper
    # directly from a read-only disk image.
    run('ditto',old[0]/app,install/app)
    helper = install / app / 'Contents' / READER / 'Contents/MacOS/Electron'
    with tempfile.TemporaryDirectory(prefix='nkdb-import-') as profile:
        flags = ['--fixture'] + (['--nkdb-exam'] if edition=='NKDB Exam' else [])
        run(helper,*flags,profile)
        for part in ('Local Storage','IndexedDB'):
            shutil.copytree(Path(profile)/part,legacy/part)
    for i,(volume,version) in enumerate((old,new,old,new)):
        if i:
            # Replace the entire app bundle instead of merging stale resources.
            (install/app).rename(temp/f'{edition}-{i}.app')
            # Re-arm only the synthetic importer. Its successful commit proves
            # this installed release actually read and wrote the shared store.
            with closing(sqlite3.connect(db.as_uri()+'?mode=rw',uri=True)) as conn:
                assert conn.execute('DELETE FROM records WHERE key=?',(MARKER,)).rowcount == 1
                if i==1:
                    original[HISTORY] = fixture_edit(conn,i,original)
                    expected = original.copy()
                elif i==3:
                    expected[HISTORY] = fixture_edit(conn,i,original)
                    for key,value in [('file:local/db','AQID'),('designerdb:v1:draft:notes',
                                       json.dumps({'kind':'notes','data':{'text':'回退编辑'}}))]:
                        assert conn.execute('UPDATE records SET value=?,revision=revision+1 WHERE key=? AND value=?',
                                            (value,key,original[key])).rowcount==1
                        expected[key]=value
                conn.commit()
            run('ditto',volume/app,install/app)
        binary = verify(install,edition,version)
        if diagnostics and i in (1,3):
            appearance = fixture_theme(edition,i==3)
        print('Launching',edition,version,flush=True)
        proc = subprocess.Popen([binary])
        try:
            rows = {}
            last_error = None
            deadline = time.monotonic()+90
            while time.monotonic() < deadline:
                assert proc.poll() is None, (edition,version,'early exit')
                if db.exists():
                    try:
                        rows = read(db)
                        if MARKER in rows:
                            break
                    except sqlite3.OperationalError as err:
                        last_error = err.sqlite_errorname
                time.sleep(.25)
            else:
                print('Database exists',db.exists(),'rows',len(rows),'sqlite',last_error,flush=True)
                run('ps','-p',str(proc.pid),'-o','stat,etime,comm')
                raise TimeoutError((edition,version,'migration failed'))
            if not i:
                assert rows['file:local/db'] == 'AH//' and 'Legacy' in rows['file:local/history']
                assert sum(k.endswith('/history') for k in rows) >= 2
                original = {k:v for k,v in rows.items() if k.startswith(('file:', 'designerdb:v1:draft:'))}
                assert any(k.startswith('designerdb:v1:draft:notes') for k in original)
            if i:
                assert all(rows.get(k)==v for k,v in expected.items())
                backup = read(snapshot)
                assert all(backup.get(k)==v for k,v in original.items())
            if i==3:
                verify_mirror(db,original,expected)
            if diagnostics and i in (1,3):
                titlebar(proc,edition,f'{i}-{appearance}')
            print('PASS installed',edition,version,'migrated and preserved original',flush=True)
        finally:
            if proc.poll() is None:
                proc.terminate()
                proc.wait(timeout=15)
    if diagnostics:
        assessment(install/app)


def profile_paths():
    library = Path.home() / 'Library'
    for sub in ('Application Support','WebKit','Caches','Preferences','Saved Application State'):
        root = library / sub
        if root.resolve()!=root:
            raise SystemExit('Refusing redirected profile directory')
        for name in (*EDITIONS,*EDITIONS.values(),'deepDB','deepDB Clean'):
            for suffix in ('','.plist','.savedState'):
                yield root/(name+suffix)


def disposable_account(opt_in):
    if sys.platform!='darwin':
        raise SystemExit('Requires macOS, or use --inspect-only')
    import pwd
    user = pwd.getpwuid(os.getuid())
    if os.getuid()==0 or Path(user.pw_dir)!=Path.home() or os.environ.get('CFFIXED_USER_HOME'):
        raise SystemExit('Refusing to run as root or with redirected profile paths')
    if os.environ.get('RUNNER_ENVIRONMENT')!='github-hosted':
        if not opt_in or opt_in!=user.pw_name:
            raise SystemExit('Use --disposable-user NAME only in a fresh macOS test account')
    if any(os.path.lexists(p) for p in profile_paths()):
        raise SystemExit('Refusing to touch existing application profiles')


def main():
    if not __debug__:
        raise SystemExit('Verification requires assertions')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archives',nargs='+',type=Path)
    parser.add_argument('--inspect-only',action='store_true')
    parser.add_argument('--disposable-user',metavar='NAME',
                        help='opt in on a fresh local test account. Creates test profiles and leaves them in that account.')
    args = parser.parse_args()
    if args.inspect_only:
        for archive in args.archives:
            inspect(archive)
        return
    if len(args.archives)<2:
        parser.error('Supply a historical archive followed by the candidate')
    *releases,candidate = args.archives
    if len(releases)>1 and os.environ.get('RUNNER_ENVIRONMENT')!='github-hosted':
        parser.error('Batch mode requires a disposable GitHub runner')
    disposable_account(args.disposable_user)
    with tempfile.TemporaryDirectory(prefix='nkdb-candidate-',dir=os.environ.get('RUNNER_TEMP')) as staging:
        with mounted(candidate,Path(staging)/'new','5') as new:
            for index,previous in enumerate(releases):
                if index:
                    disposable_account(args.disposable_user)
                with tempfile.TemporaryDirectory(prefix='nkdb-mac-',dir=os.environ.get('RUNNER_TEMP')) as folder:
                    temp = Path(folder)
                    with mounted(previous,temp/'old','4') as old:
                        for edition in EDITIONS:
                            roundtrip(temp,old,new,edition,index==0)
                if index+1<len(releases):
                    # Only in the hosted batch, after confirming every path absent before launch.
                    saved = Path(tempfile.mkdtemp(prefix='nkdb-tested-',dir=os.environ['RUNNER_TEMP']))
                    for path in profile_paths():
                        if os.path.lexists(path):
                            dest = saved/path.relative_to(Path.home()/'Library')
                            dest.parent.mkdir(parents=True,exist_ok=True)
                            path.rename(dest)
    if os.environ.get('RUNNER_ENVIRONMENT')=='github-hosted' and os.environ.get('NKDB_MAC_WINDOW'):
        # Validate all four screenshots after the data checks, so a failed
        # capture cannot silently pass or hide the remaining rollback results.
        from mac_compat_evidence import check_titles
        check_titles(Path(os.environ['RUNNER_TEMP'])/'mac-title',EDITIONS)


if __name__ == '__main__':
    main()
