"""Native input, Accessibility, Vision and per-window evidence for installed NKDB."""
import argparse
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
import time


class MacUI:
    def __init__(self, pid, evidence_dir):
        if os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
            raise RuntimeError('Only disposable GitHub runners are supported')
        self.pid = int(pid)
        self.binary = Path(os.environ['RUNNER_TEMP'])/'nk-ui'
        self.out = Path(evidence_dir)
        self.out.mkdir(parents=True, exist_ok=True)

    def call(self, cmd, *args, data=None):
        p = subprocess.run([self.binary, str(self.pid), cmd, *map(str,args)],
                           timeout=40, capture_output=True, input=data)
        if p.returncode:
            raise RuntimeError(f'{cmd} failed ({p.returncode}): {p.stderr.decode(errors="replace")[-500:]}')
        return json.loads(p.stdout)

    def probe(self, timeout=30):
        deadline = time.monotonic()+timeout
        while True:
            try:
                return self.call('probe')
            except RuntimeError as err:
                if 'Waiting for installed window' not in str(err) or time.monotonic() >= deadline:
                    raise
                time.sleep(.25)

    def screenshot(self, name):
        if Path(name).name != name:
            raise ValueError('Expected a local evidence name')
        target = self.out / (name if name.endswith('.png') else name+'.png')
        win = self.probe()
        subprocess.run(['screencapture','-x','-o','-l'+str(win['id']),target],
                       timeout=20, check=True)
        return target

    def click(self, x, y, count=1):
        self.call('click', x,y,count)

    def drag(self, x1,y1,x2,y2):
        self.call('drag',x1,y1,x2,y2)

    def key(self, shortcut):
        self.call('key',shortcut)

    def type(self, text):
        self.call('type',text)

    def tree(self):
        return self.call('tree')

    def ocr(self):
        return self.call('ocr',data=self.screenshot('last').read_bytes())

    def find(self, name, timeout=8, exact=True, index=0, source='auto'):
        if source not in ('auto', 'ax', 'ocr'):
            raise ValueError(source)
        name = name.strip().casefold()
        deadline = time.monotonic()+timeout
        while True:
            for fn in (self.tree,self.ocr) if source=='auto' else (self.tree if source=='ax' else self.ocr,):
                matches = []
                for item in fn():
                    text = item['text'].strip().casefold()
                    if (text==name if exact else name in text):
                        matches.append(item)
                if len(matches) > index:
                    return matches[index]
            if time.monotonic() >= deadline:
                raise TimeoutError(f'Visible {source} control missing: {name}')
            time.sleep(.2)

    def press(self, name, **kwargs):
        item = self.find(name,**kwargs)
        self.click(item['x'],item['y'])
        return item


def probe(archive):
    test = runpy.run_path(str(Path(__file__).with_name('test-mac-upgrade.py')))
    if os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
        raise RuntimeError('Requires a fresh hosted Mac')
    test['disposable_account'](None)
    out = Path(os.environ['RUNNER_TEMP'])/'mac-ui'
    out.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='nkdb-ui-',dir=os.environ['RUNNER_TEMP']) as staging:
        folder = Path(staging)
        with test['mounted'](archive.resolve(),folder/'verify','5') as (volume,version):
            apps = folder/'Applications'
            apps.mkdir()
            test['run']('ditto',volume/'NKDB.app',apps/'NKDB.app')
            binary = test['verify'](apps,'NKDB',version)
            proc = subprocess.Popen([binary])
            try:
                ui = MacUI(proc.pid,out)
                info = ui.probe()
                print('INPUT ACCESS',info,flush=True)
                (out/'probe.json').write_text(json.dumps(info,indent=2))
                deadline = time.monotonic()+30
                while True:
                    shot = ui.screenshot('initial')
                    if shot.stat().st_size>20000 or time.monotonic()>=deadline:
                        break
                    time.sleep(.3)
                for name,fn in [('tree',ui.tree),('ocr',ui.ocr)]:
                    result = fn()
                    (out/(name+'.json')).write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
                    print(name,len(result),[row['text'][:50] for row in result[:18]],flush=True)
                if info['events']:
                    ui.key('tab')
                    ui.screenshot('tab')
                    print('Sent Tab to the installed application',flush=True)
                else:
                    print('Runner does not grant native input posting',flush=True)
            finally:
                if proc.poll() is None:
                    proc.terminate()
                    proc.wait(timeout=15)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive',type=Path)
    probe(parser.parse_args().archive)
