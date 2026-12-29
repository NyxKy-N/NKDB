"""Run an independent XCUITest against an installed Mac build without modifying it."""
import argparse
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
import time

HERE = Path(__file__).resolve().parent
upgrade = runpy.run_path(str(HERE.parent/'test-mac-upgrade.py'))


def probe(archive):
    if os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
        raise RuntimeError('This test requires a disposable hosted Mac')
    upgrade['disposable_account'](None)
    base = Path(os.environ['RUNNER_TEMP'])
    out = base/'mac-ui-xc'
    out.mkdir()
    with tempfile.TemporaryDirectory(prefix='nkdb-ui-xc-',dir=base) as staging:
        folder = Path(staging)
        with upgrade['mounted'](archive.resolve(),folder/'verify','5') as (volume,version):
            apps = folder/'Applications'
            apps.mkdir()
            upgrade['run']('ditto',volume/'NKDB.app',apps/'NKDB.app')
            binary = upgrade['verify'](apps,'NKDB',version)
            subprocess.run(['open','-n',apps/'NKDB.app'],check=True,timeout=20)
            deadline = time.monotonic()+25
            pid = None
            while time.monotonic()<deadline:
                rows = subprocess.check_output(['ps','-axww','-o','pid=,comm='],text=True).splitlines()
                matches = [int(row.split(None,1)[0]) for row in rows
                           if row.strip().endswith(' '+str(binary))]
                if len(matches)==1:
                    pid = matches[0]
                    break
                time.sleep(.25)
            if pid is None:
                raise RuntimeError('Installed NKDB process not found')
            try:
                session = dict(pid=pid,bundle=upgrade['EDITIONS']['NKDB'],environment='github-hosted')
                (out/'session.json').write_text(json.dumps(session))
                env = dict(os.environ,TEST_RUNNER_NKDB_UI_DIR=str(out))
                subprocess.run([
                    'xcodebuild','test','-project',HERE/'NKDBProbe.xcodeproj','-scheme','NKDBProbe',
                    '-destination','platform=macOS','-derivedDataPath',folder/'DerivedData',
                    '-parallel-testing-enabled','NO',
                    'NKDB_UI_DIR='+str(out)
                ],check=True,timeout=420,env=env)
                for name in ['initial.png','tab.png','window.txt']:
                    if not (out/name).stat().st_size:
                        raise ValueError(f'No capture for {name}')
                print('PASS XCUITest actual installed window',flush=True)
            finally:
                # The disposable runner will clean up this installation. Only
                # terminate the exact staged app if its process is still alive.
                row = subprocess.run(['ps','-ww','-p',str(pid),'-o','comm='],text=True,capture_output=True)
                if row.returncode==0 and row.stdout.strip()==str(binary):
                    os.kill(pid,15)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive',type=Path)
    probe(parser.parse_args().archive)
