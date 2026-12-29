"""Check both packaged editions on a disposable GitHub runner only."""
import os
from pathlib import Path
import plistlib
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time

if not __debug__ or sys.platform != 'darwin' or os.environ.get('RUNNER_ENVIRONMENT') != 'github-hosted':
    raise SystemExit('Run only with assertions on a disposable hosted macOS runner')
root = Path(sys.argv[1])
support = Path.home() / 'Library/Application Support'


def launch(bundle, edition, identifier):
    contents = bundle / 'Contents'
    info = plistlib.loads((contents / 'Info.plist').read_bytes())
    assert info['CFBundleIdentifier'] == identifier
    binary = contents / 'MacOS' / info['CFBundleExecutable']
    helper = contents / 'Resources/reader/Electron.app/Contents/MacOS/Electron'
    old = support / edition
    db = support / identifier / 'workspace.sqlite3'
    if os.path.lexists(old) or os.path.lexists(db.parent):
        raise SystemExit('Refusing to use an existing application profile')
    with tempfile.TemporaryDirectory(prefix='nkdb-import-') as tmp:
        args = ['--fixture']
        if edition.endswith('Exam'):
            args.append('--nkdb-exam')
        subprocess.run([helper, *args, tmp], check=True, timeout=90)
        for folder in ('Local Storage', 'IndexedDB'):
            shutil.copytree(Path(tmp) / folder, old / folder)
    proc = subprocess.Popen([binary])
    try:
        for _ in range(240):
            assert proc.poll() is None, f'{edition} failed to start'
            if db.exists():
                try:
                    with sqlite3.connect(db.as_uri()+'?mode=ro', uri=True) as conn:
                        rows = dict(conn.execute('SELECT key,value FROM records'))
                        if 'deepdb:2:electron-import-v1' in rows:
                            assert rows['file:local/db'] == 'AH//'
                            assert 'Legacy' in rows['file:local/history']
                            assert sum(k.endswith('/history') for k in rows) >= 2
                            assert conn.execute('PRAGMA quick_check').fetchone() == ('ok',)
                            print(edition, 'launched, migrated and verified')
                            return
                except sqlite3.OperationalError:
                    pass  # The first-run schema transaction may still be open.
            time.sleep(.25)
        raise TimeoutError(edition + ' migration did not complete')
    finally:
        if proc.poll() is None:
            proc.terminate()
            proc.wait(timeout=10)


launch(root/'NKDB.app', 'NKDB', 'app.nkdb.desktop')
launch(root/'NKDB Exam.app', 'NKDB Exam', 'app.nkdb.exam')
