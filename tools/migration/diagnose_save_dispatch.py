"""Compare trusted browser input queues in separate empty and editor processes.

Local diagnostic only. The dedicated IndexedDB transaction, Web Lock and other
callbacks add work. These are never substitutes for the acceptance benchmark.
"""
import argparse
import json

from playwright.sync_api import sync_playwright


PROBE = """
(() => {
  localStorage.setItem('nkdb:welcome:4','seen')
  localStorage.setItem('nkdb:workspace-tour:1','done')
  localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
  const marks = window.dispatchProbe = {}
  const mark = name => marks[name] = performance.now()
  const open = indexedDB.open('timing-probe', 1)
  open.onupgradeneeded = () => open.result.createObjectStore('k')
  open.onsuccess = () => mark('dbReady')
  const channel = new MessageChannel()
  channel.port2.onmessage = () => mark('channel')
  const url = URL.createObjectURL(new Blob(['onmessage=()=>postMessage(1)'],
                                          {type:'text/javascript'}))
  const worker = new Worker(url)
  worker.onmessage = () => { mark('worker'); URL.revokeObjectURL(url) }
  addEventListener('keydown', e => {
    if (!e.isTrusted || !e.ctrlKey || e.key !== 's') return
    mark('key')
    if (BLOCK) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const tx = open.result.transaction('k', 'readwrite')
    tx.objectStore('k').put(1, 'a').onsuccess = () => mark('write')
    tx.oncomplete = () => mark('commit')
    navigator.locks.request('timing-probe', () => mark('lock'))
    channel.port1.postMessage(0)
    worker.postMessage(0)
    scheduler.postTask(() => mark('task'), {priority:'user-blocking'})
    setTimeout(() => mark('timer'), 0)
    requestAnimationFrame(() => mark('raf'))
    queueMicrotask(() => mark('microtask'))
  }, true)
  addEventListener('keyup', e => {
    if (e.key === 's') mark('released')
  }, true)
})()
"""


def diagnose(pw, port, headed, mode):
    prevent = mode != 'save'
    with pw.chromium.launch(channel='chrome', headless=not headed) as browser:
        page = browser.new_page(viewport=dict(width=1440, height=900),
                                device_scale_factor=2, service_workers='block')
        page.add_init_script(PROBE.replace('BLOCK', json.dumps(prevent)))
        origin = f'http://127.0.0.1:{port}'
        if mode == 'empty':
            page.route('**/empty', lambda r: r.fulfill(content_type='text/html', body='<p>ready</p>'))
            page.goto(origin + '/empty')
            page.wait_for_function('dispatchProbe.dbReady !== undefined')
        else:
            page.goto(origin + '/#/tools/translater')
            page.locator('#trSrc').wait_for()
        page.keyboard.press('Control+s')
        page.wait_for_function("""prevent => {
          const p = dispatchProbe
          const timing = window[Symbol.for('nkdb.aurora.timing')]
          return p.commit && p.lock && p.timer && p.raf && p.worker && p.channel &&
                 p.task && p.released && (prevent || timing?.mounted)
        }""", arg=prevent)
        marks = page.evaluate("""() => ({
          ...dispatchProbe, ...window[Symbol.for('nkdb.aurora.timing')]
        })""")
        if prevent and ('requested' in marks or 'confirmed' in marks):
            raise RuntimeError('Unexpected business save in the control')
        fields = ('microtask', 'released', 'task', 'channel', 'timer', 'worker',
                  'write', 'commit', 'lock', 'raf', 'requested', 'acquired',
                  'historyRequested', 'historyCommitted', 'confirmed', 'mounted')
        elapsed = {key: round(marks[key] - marks['key'], 2) for key in fields if key in marks}
        return dict(diagnostic=True, browser=browser.version, headed=headed,
                    mode=mode, msFromKey=elapsed)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=4518)
    parser.add_argument('--headed', action='store_true')
    options = parser.parse_args()
    with sync_playwright() as pw:
        for condition in ('empty', 'noop', 'save'):
            print(json.dumps(diagnose(pw, options.port, options.headed, condition)), flush=True)
