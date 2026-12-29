"""Build exact release tags under test-results without checking out or changing local files."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import argparse
import os
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'test-results' / 'migration-cross-version'
TAGS = ('v4.0.0', 'v4.0.1', 'v4.0.2', 'v4.0.3', 'v4.5.0')


def build(tag):
    target = BASE / tag
    rev = subprocess.check_output(['git', 'rev-parse', tag + '^{commit}'], cwd=ROOT, text=True).strip()
    done = target / 'commit.txt'
    if done.exists():
        if done.read_text().strip() != rev or not (target / 'next/dist/index.html').is_file():
            raise ValueError(f'Stale build at {target}. Move it aside before re-running.')
        print('Reusing', tag, rev, flush=True)
        return
    target.mkdir(parents=True, exist_ok=True)
    with subprocess.Popen(['git', 'archive', rev], cwd=ROOT, stdout=subprocess.PIPE) as proc:
        with tarfile.open(fileobj=proc.stdout, mode='r|') as archive:
            archive.extractall(target, filter='data')
        if proc.wait():
            raise RuntimeError(f'Cannot extract {rev}')
    npm = 'npm.cmd' if os.name == 'nt' else 'npm'
    with (target / 'build.log').open('w', encoding='utf8') as log:
        ci = ['ci', '--ignore-scripts', '--no-fund', '--no-audit', '--prefer-offline', '--fetch-retries=1']
        for folder, args in [('tools/collab', ci), ('desktop', ci), ('next', ci), ('next', ['run', 'build'])]:
            print(tag, folder, args[0], flush=True)
            subprocess.run([npm, *args], cwd=target / folder, stdout=log, stderr=subprocess.STDOUT, check=True)
    done.write_text(rev + '\n')
    print('Built', tag, rev, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jobs', type=int, default=2)
    args = parser.parse_args()
    with ThreadPoolExecutor(args.jobs) as executor:
        list(executor.map(build, TAGS[::-1]))
