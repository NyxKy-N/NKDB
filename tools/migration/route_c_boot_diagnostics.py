"""Failure-only diagnostics for disposable local Route C browser profiles."""
from urllib.parse import urlsplit


def watch_boot(page):
    pending = {}
    failures = []

    def started(request):
        if request.resource_type in ('document', 'script', 'stylesheet'):
            pending[request] = urlsplit(request.url).path.split('/')[-1] or 'index'

    def failed(request):
        name = pending.pop(request, None)
        if name:
            failures.append((name, request.failure))

    def response(result):
        if result.request in pending and result.status >= 400:
            failures.append((pending[result.request], result.status))

    page.on('request', started)
    page.on('requestfinished', lambda req: pending.pop(req, None))
    page.on('requestfailed', failed)
    page.on('response', response)
    page.on('pageerror', lambda error: failures.append(('pageerror', error.name)))
    page.on('crash', lambda _: failures.append('crash'))

    def report(target):
        print('Boot failure', target, 'pending', list(pending.values()),
              'failures', failures, flush=True)

    return report
