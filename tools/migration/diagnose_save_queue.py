"""Cold input scheduling diagnostics only. Never count these runs as acceptance data."""
import argparse
import json

from playwright.sync_api import sync_playwright


PROBE = """
(() => {
  localStorage.setItem('nkdb:welcome:4','seen')
  localStorage.setItem('nkdb:workspace-tour:1','done')
  localStorage.setItem('nkdb.motion.v1','{"mode":"full"}')
  const mode = 'MODE'
  const marks = window.saveQueueProbe = {}
  const mark = name => marks[name] = performance.now()
  if(mode === 'query') navigator.locks.query().then(() => mark('queryReady'))
  addEventListener('keydown', e => {
    if(e.key !== 's' || !e.ctrlKey) return
    mark('key')
    if(mode === 'noop') {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    setTimeout(() => mark('timer'), 0)
    requestAnimationFrame(() => mark('frame'))
    scheduler.postTask(() => mark('scheduler'), {priority:'user-blocking'})
  }, true)
  const observer = new MutationObserver(() => {
    if(document.querySelector('.nk-save-aurora')) {
      mark('observer')
      observer.disconnect()
    }
  })
  observer.observe(document, {subtree:true, childList:true})
})()
"""


def diagnose(pw, port, mode):
    with pw.chromium.launch(channel="chrome", headless=True) as browser:
        page = browser.new_page(viewport={"width": 1440, "height": 900},
                                device_scale_factor=2, service_workers="block")
        page.add_init_script(PROBE.replace("MODE", mode))
        page.goto(f"http://127.0.0.1:{port}/#/tools/translater")
        page.locator("#trSrc").wait_for()
        if mode == "synthetic":
            page.evaluate("dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,cancelable:true}))")
        else:
            page.keyboard.press("Control+s")
        page.wait_for_function("""noop => {
          const p = window.saveQueueProbe
          return p.frame && p.timer && p.scheduler && (noop || p.observer)
        }""", arg=mode == "noop")
        marks = page.evaluate("""() => ({
          ...window.saveQueueProbe, ...window[Symbol.for('nkdb.aurora.timing')]
        })""")
        if mode == "noop" and ("observer" in marks or "requested" in marks):
            raise RuntimeError("Save ran during the no-op control")
        keys = ("queryReady", "requested", "scheduler", "timer", "frame", "acquired",
                "historyRequested", "historyCommitted", "confirmed", "mounted", "observer")
        relative = {k: round(marks[k] - marks["key"], 2) for k in keys if k in marks}
        return dict(diagnostic=True, browser=browser.version, mode=mode, msFromKey=relative)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4518)
    parser.add_argument("--mode", nargs="+", choices=("normal", "query", "noop", "synthetic"),
                        default=["normal", "query", "noop", "synthetic"])
    args = parser.parse_args()
    with sync_playwright() as pw:
        for mode in args.mode:
            print(json.dumps(diagnose(pw, args.port, mode)), flush=True)
