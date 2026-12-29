"""Read-only preflight for a local NKDB Universal distribution or its hosted test evidence.

Neither mode signs, submits, publishes, disables Gatekeeper nor runs the application.
A compatibility test can pass with ad hoc builds. Distribution checks must fail closed.
"""
import argparse
from pathlib import Path
import re
import runpy
import subprocess
import sys
import tempfile

checks = runpy.run_path(str(Path(__file__).with_name('test-mac-upgrade.py')))


def evidence(path):
    """Report existing negative evidence. Logs can never authorize a release."""
    lines = path.read_text(encoding='utf-8-sig').splitlines()
    failures = []
    for edition in checks['EDITIONS']:
        for label in ('Gatekeeper', 'Stapled ticket'):
            prefix = f'{label} {edition}.app '
            observations = [line.split(prefix, 1)[1] for line in lines if prefix in line]
            ok = observations and all(re.match(r'^exit 0(?:\s|$)', item) for item in observations)
            if not ok:
                failures.append(prefix + ('failed or timed out' if observations else 'missing'))
    return failures


def verify(archive):
    if sys.platform != 'darwin' or not __debug__:
        raise SystemExit('Local assessment requires macOS and assertions enabled')
    failures = []

    def assess(package, image=False):
        gate = ['spctl','--assess','--verbose=4','--type']
        gate += ['open','--context','context:primary-signature'] if image else ['execute']
        for command in (['codesign','--verify','--deep','--strict'],gate,['xcrun','stapler','validate']):
            try:
                subprocess.run([*command, package], check=True, timeout=120)
            except (OSError,subprocess.CalledProcessError,subprocess.TimeoutExpired):
                failures.append(f'{package.name} {command[0]}')

    with tempfile.TemporaryDirectory(prefix='nkdb-preflight-') as tmp:
        target = Path(tmp)/'distribution'
        with checks['mounted'](archive.resolve(),target,'5') as (volume,version):
            unpacked = target/f'NKDB-{version}-macOS'
            for folder in (unpacked,volume):
                for edition in checks['EDITIONS']:
                    assess(folder/(edition+'.app'))
            assess(unpacked/f'NKDB-{version}.dmg',True)
    return failures


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--archive',type=Path)
    source.add_argument('--evidence',type=Path)
    args = parser.parse_args()
    issues = evidence(args.evidence) if args.evidence else verify(args.archive)
    if issues:
        for problem in issues:
            print('BLOCKED',problem)
        sys.exit(1)
    print('Evidence checks passed. Verify the final ZIP separately.' if args.evidence else 'PASS final ZIP, both applications and DMG')
