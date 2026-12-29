"""Local diagnostics only: compare navigation with and without NKDB, never a save gate."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

from route_c_bench import assets
from route_c_heap import census
from route_c_optics_lifetime import SELECTORS, SETTLED


def sample(pw, port, synthetic, emit, gpu=False):
    with pw.chromium.launch(channel='chrome') as browser:
        context = browser.new_context(viewport={'width': 1440, 'height': 900},
                                      device_scale_factor=2, locale='en-US', service_workers='block')
        if synthetic:
            # Keep the same navigation and wait calls without loading application code.
            context.route('**/*', lambda route: route.fulfill(
                status=200, content_type='text/html',
                body='<p id="sort">List</p><p id="erCanvas">Canvas</p>'
                     '<script>window.nkMotion={count:()=>0}</script>'))
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(type(e).__name__))
        page.on('console', lambda e: errors.append('console.error') if e.type == 'error' else None)
        if not synthetic:
            page.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
                localStorage.setItem('nkdb:workspace-tour:1','done')
                localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')""")
        session = context.new_cdp_session(page)
        if gpu:
            from route_c_gpu_memory import memory
            gpu_session = browser.new_browser_cdp_session()

        def visit(route):
            page.goto(f'http://127.0.0.1:{port}/#/tools/{route}')
            page.locator(SELECTORS[route]).wait_for()
            page.wait_for_function(SETTLED)
            if errors:
                raise RuntimeError('page or console error during control')

        visit('projects')
        for iteration in range(1, 66):
            visit('er')
            visit('projects')
            if iteration in (5, 25, 45, 65):
                # Deliberately sample immediately after navigation. This control
                # does not simulate the save, GPU lease, or idle-timer checks.
                session.send('HeapProfiler.collectGarbage')
                usage = session.send('Runtime.getHeapUsage')
                row = dict(browser=browser.version, syntheticDocument=synthetic,
                           iteration=iteration, usage=usage, counts=census(session))
                if gpu:
                    row['windows'] = memory(gpu_session)
                emit(row)
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    parser.add_argument('--port', type=int, default=4518)
    parser.add_argument('--gpu-memory', action='store_true',
                        help='Also sample Windows GPU process counters (diagnostic only)')
    args = parser.parse_args()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open('x', encoding='utf8') as stream:
        def emit(row):
            print(json.dumps(row), file=stream, flush=True)

        start = assets(args.port)
        emit(dict(diagnostic=True, saves=0, assets=start))
        try:
            with sync_playwright() as pw:
                for synthetic in (True, False):
                    sample(pw, args.port, synthetic, emit, args.gpu_memory)
        except Exception as exc:
            emit(dict(failure=type(exc).__name__))
            raise SystemExit(1) from None
        end = assets(args.port)
        emit(dict(assetsUnchanged=start == end, assets=end))
        if start != end:
            raise SystemExit(1)


if __name__ == '__main__':
    main()
