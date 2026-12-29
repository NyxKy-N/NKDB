"""Run the Windows candidate gate using only local installers and isolated profiles.

Requires an idle Windows test machine with Sandboxie Plus, Playwright and WebView2.
Use the digests printed by next/package-windows.ps1 and a folder containing
the ten historical Windows NSIS releases. Never download or execute an
unverified package. No installer is launched during --verify-only.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
VERSIONS = ('4.0.0', '4.0.1', '4.0.2', '4.0.3', '4.5.0')
# Release digests verified against GitHub release assets.
HISTORY = {
    'NKDB-4.0.0-windows-x64-setup.exe':
        'c4d6d8d1b5d5d3aa45bb8937b844704911caa2e28faeb82320bc245ab0482b95',
    'NKDB-Exam-4.0.0-windows-x64-setup.exe':
        '06b42607cadaef6189188d98a3fd9dc1f8bd561eced70fa2e8a3be36703b7d50',
    'NKDB-4.0.1-windows-x64-setup.exe':
        '91c265e245df08bec94fab2e23e78780a34cdbc4fca142528f3f6b975abf721e',
    'NKDB-Exam-4.0.1-windows-x64-setup.exe':
        'b10ef47f2b3a21cc753ecc7d56f026a90f5d9201dcba2089de5557d66612c918',
    'NKDB-4.0.2-windows-x64-setup.exe':
        '2641b785b88c2566eebba51aa0c3c87186185e4af2e72f4689e17c1d243ee284',
    'NKDB-Exam-4.0.2-windows-x64-setup.exe':
        'fcaaad3c3209494097c1c0bf619c3931a31fba1eab000e66897e9ec3d31a0dc6',
    'NKDB-4.0.3-windows-x64-setup.exe':
        '357780a17c254f03573593f9068e039369899ed9e75fd444fdbee20b68b984c6',
    'NKDB-Exam-4.0.3-windows-x64-setup.exe':
        'f0ff81fa1469c44a041ca2189256088506ee03234f1c934c99d3577ce6b9c3be',
    'NKDB-4.5.0-windows-x64-setup.exe':
        'd51595d6c620c6f4e3c5c30250c6fd857e00f29d2735adba3913ff8da5b2c950',
    'NKDB-Exam-4.5.0-windows-x64-setup.exe':
        'b7f8d66490a1d809138f1cb8ec744abfbee74d2c06e673bc0aeabaafd7908e0f',
}


def verify(path, expected):
    with path.open('rb') as f:
        digest = hashlib.file_digest(f, 'sha256').hexdigest()
    if digest != expected.lower():
        raise ValueError(f'Unexpected SHA-256 for {path.name}')
    print('PASS SHA-256', digest, path.name, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('history', type=Path)
    parser.add_argument('standard_sha256')
    parser.add_argument('exam_sha256')
    parser.add_argument('--release', type=Path, default=ROOT/'next/release')
    parser.add_argument('--verify-only', action='store_true')
    parser.add_argument('--fresh-profiles', action='store_true',
                        help='Also repeat with one clean profile per subsequent historical release')
    args = parser.parse_args()
    version = json.loads((ROOT/'next/src-tauri/tauri.conf.json').read_text('utf-8'))['version']
    for name, digest in HISTORY.items():
        verify(args.history/name, digest)
    candidates = []
    jobs = []
    for prefix, digest in (('NKDB-', args.standard_sha256), ('NKDB-Exam-', args.exam_sha256)):
        old = [args.history/f'{prefix}{v}-windows-x64-setup.exe' for v in VERSIONS]
        if any(path.name not in HISTORY for path in old):
            raise ValueError('Missing historical SHA-256')
        new = args.release/f'{prefix}{version}-windows-x64-setup.exe'
        verify(new, digest)
        candidates.append(new)
        flags = ['--crash', '--mirrors'] + (['--exam'] if prefix=='NKDB-Exam-' else [])
        jobs.append(['test_windows_installed.py', old[0], new, *flags, '--also', *old[1:]])
        if args.fresh_profiles:
            # The continuous chain already began from a clean first-tag profile.
            jobs.append(['test_windows_installed.py', old[1], new, *flags, '--independent', '--also', *old[2:]])
    if args.verify_only:
        return
    if not __debug__ or os.name != 'nt' or not (Path(os.environ['ProgramFiles'])/'Sandboxie-Plus/SbieIni.exe').is_file():
        raise SystemExit('An isolated Windows test host with Sandboxie Plus and assertions enabled is required')
    jobs.append(['test_windows_setup.py', *candidates, '--legacy',
                 args.history/'NKDB-4.5.0-windows-x64-setup.exe',
                 args.history/'NKDB-Exam-4.5.0-windows-x64-setup.exe'])
    for script, *params in jobs:
        subprocess.run([sys.executable, '-u', Path(__file__).with_name(script), *params], check=True)
    print('PASS Windows installed compatibility gate')


if __name__ == '__main__':
    main()
