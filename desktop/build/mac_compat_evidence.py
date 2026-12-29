"""Check actual macOS title pixels and both upgrade jobs from one candidate build."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy


def title_pixels(image,dark):
    from PIL import ImageStat
    gray = image.convert('L')
    w, h = gray.size
    if w < 600 or h < 100:
        return False, None
    # Sample the native chrome away from traffic lights, rounded corners
    # and the centered application name. Web page colours are irrelevant.
    bg = ImageStat.Stat(gray.crop((w//4, 6, w//3, 21))).median[0]
    title = ImageStat.Stat(gray.crop((w//2-85, 3, w//2+85, 25)))
    return title.stddev[0] >= 2 and (bg <= 120 if dark else bg >= 165), bg


def check_titles(folder, editions):
    from PIL import Image
    for edition in editions:
        for phase, dark in [('1-light', False), ('3-dark', True)]:
            file = folder / f'{edition}-{phase}.png'
            with Image.open(file) as image:
                valid, bg = title_pixels(image,dark)
                if not valid:
                    raise ValueError(f'Unexpected title or brightness in {file}, gray={bg}')
                print('PASS native title', file.name, bg)


def verify(root, run, archive):
    if not __debug__:
        raise SystemExit('Verification requires assertions')
    test = runpy.run_path(str(Path(__file__).with_name('test-mac-upgrade.py')))
    editions = test['EDITIONS']
    versions = test['RELEASE_SHA256']
    with archive.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    jobs = json.loads((root/f'jobs-{run}.json').read_text('utf8'))['jobs']
    # A replay can download the exact same preflighted ZIP from another run.
    # The per-job digest check below is mandatory in either case.
    assert {j['run_id'] for j in jobs}=={run}
    assert len({j['head_sha'] for j in jobs})==1
    assert all(j['conclusion']=='success' for j in jobs)
    other=[j['name'] for j in jobs if not j['name'].startswith('upgrade (')]
    assert len(other)==len(set(other)) and set(other)<={'candidate','editor-webkit','editor-native','docker'}
    assert len(jobs)-len(other)==2
    candidate = archive.name.removeprefix('NKDB-').removesuffix('-macOS-Universal.zip')
    assert candidate.startswith('5.')
    for cpu in ['arm64','x86_64']:
        job, = [j for j in jobs if j['name'].startswith('upgrade (') and cpu in j['name']]
        log = (root/f"job-{job['id']}.log").read_text('utf-8-sig')
        hashes = re.findall(r'PASS ZIP CRC, metadata, universal binaries NKDB-(\S+)-macOS-Universal.zip ([a-f0-9]{64})',log)
        assert len(hashes)==len(versions)+1 and dict(hashes)=={**versions,candidate:digest}, cpu
        order = re.findall(r'4\.\d+\.\d+', job['name'])
        assert sorted(order)==sorted(versions)
        launches = re.findall(r'PASS installed (NKDB(?: Exam)?) (\S+) migrated and preserved original',log)
        assert launches==[(name,v) for old in order for name in editions for v in (old,candidate,old,candidate)]
        assert log.count('PASS history archive 70 and rollback 30 including new edit, draft and database')==10
        print('PASS',cpu,len(launches),'launches, 10 archives',digest)
        check_titles(root/str(run)/f'mac-title-{cpu}',editions)


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root',type=Path)
    parser.add_argument('run',type=int)
    parser.add_argument('archive',type=Path)
    args = parser.parse_args()
    verify(args.root,args.run,args.archive)
