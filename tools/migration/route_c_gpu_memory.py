"""Windows diagnostic. Keep the existing lifetime run and its failure status intact."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import sys
from threading import Thread
import time

from playwright.sync_api import sync_playwright
from route_c_bench import assets
from route_c_optics_lifetime import SELECTORS, run


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def memory(session):
    # Chrome has its own temporary profile. Never include a user's other
    # browsers or combine counters across a GPU process restart.
    processes = session.send('SystemInfo.getProcessInfo')['processInfo']
    ids = [int(p['id']) for p in processes if p['type'].lower() == 'gpu']
    if len(ids) != 1:
        raise RuntimeError('No unique GPU process')
    command = f"""
    $ErrorActionPreference='Stop'
    $rows=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory |
      Where-Object {{ $_.Name.StartsWith('pid_{ids[0]}_') }} |
      Select-Object Name,DedicatedUsage,SharedUsage,TotalCommitted)
    ConvertTo-Json -Compress -InputObject $rows
    """
    rows = json.loads(subprocess.check_output(
        ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', command],
        timeout=15, creationflags=subprocess.CREATE_NO_WINDOW))
    if not rows:
        raise RuntimeError('No GPU counters')
    return dict(pid=ids[0], adapters=rows, **{
        k: sum(int(row[k]) for row in rows)
        for k in ('DedicatedUsage', 'SharedUsage', 'TotalCommitted')})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    parser.add_argument('--dist', type=Path, required=True)
    parser.add_argument('--route', choices=SELECTORS, default='er')
    args = parser.parse_args()
    if sys.platform != 'win32' or not (args.dist/'index.html').is_file():
        parser.error('Requires Windows and a local build')
    handler = partial(Static, directory=str(args.dist.resolve()))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, args.out.open('x') as stream:
        Thread(target=server.serve_forever, daemon=True).start()
        args.port = server.server_port
        initial = assets(args.port)
        def emit(row):
            print(json.dumps(row), file=stream, flush=True)

        with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
            session = browser.new_browser_cdp_session()
            emit(dict(browser=browser.version, route=args.route, assets=initial))
            samples = []
            def measure(row):
                emit(row)
                if row.get('stage') == 'idle' or (
                    row.get('stage') == 'effect' and row['step'] == 0):
                    start = time.monotonic()
                    result = memory(session)
                    result.update(group=row['group'], phase=row['stage'],
                                  queryMs=round((time.monotonic()-start)*1000))
                    emit(dict(stage='windows', **result))
                    samples.append(result)

            try:
                run(browser, args, measure)
            finally:
                idle = [s for s in samples if s['phase']=='idle' and s['group']]
                stable = initial == assets(args.port)
                complete = (len(idle)==3 and len(samples)==8 and stable and
                            len({s['pid'] for s in samples})==1)
                increasing = [key for key in ('DedicatedUsage','SharedUsage','TotalCommitted')
                              if complete and idle[0][key]<idle[1][key]<idle[2][key]]
                emit(dict(stage='windows-trend', complete=complete, increasing=increasing,
                          assetsUnchanged=stable))
                server.shutdown()
            if not complete or increasing:
                raise RuntimeError('Windows process memory check failed')


if __name__ == '__main__':
    main()
