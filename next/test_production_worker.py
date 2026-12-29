"""Verify the shipped Worker policy in isolated browsers without external requests."""
from pathlib import Path
from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parent
ORIGIN = "https://worker-fixture.invalid/"


def verify(browser, edition):
    worker = (ROOT / edition / "assets/js/compute-worker.js").read_bytes()
    unexpected = []

    def serve(route):
        url = route.request.url
        if url == ORIGIN:
            route.fulfill(content_type="text/html", body="<title>Isolated worker</title>")
        elif url == ORIGIN + "compute-worker.js":
            route.fulfill(content_type="text/javascript", body=worker)
        else:
            unexpected.append(route.request.resource_type)
            route.abort()

    context = browser.new_context(service_workers="block")
    try:
        context.route("**/*", serve)
        page = context.new_page()
        page.goto(ORIGIN)
        replies = page.evaluate("""async () => {
          const worker = new Worker('/compute-worker.js')
          const tasks = [
            ['parse-json', {input:'{"id":'}],
            ['history-diff', {saved:[], current:{}}],
            ['parse-ddl', {sql:'CREATE TABLE sample (id INTEGER PRIMARY KEY);'}],
            ['er-schema', {model:{entities:[],relationships:[],isas:[]}}],
            ['parse-json', {input:'{"id":"still-running"}'}]
          ]
          try {
            const results=[]
            for(const [id,[op,payload]] of tasks.entries()){
              results.push(await new Promise((resolve,reject)=>{
                const timer=setTimeout(()=>reject(Error('worker timeout '+op)),5000)
                worker.onerror=()=>{clearTimeout(timer);reject(Error('worker error '+op))}
                worker.onmessage=({data})=>{clearTimeout(timer);resolve(data)}
                worker.postMessage({id,op,payload})
              }))
            }
            return results
          } finally {worker.terminate()}
        }""")
        assert not unexpected, unexpected
        assert [r["id"] for r in replies] == list(range(5))
        for r in replies[:2]:
            assert r["ok"] is False and r.get("error") and "value" not in r, r
        for r in replies[2:4]:
            if edition == "dist-exam":
                assert r["ok"] is False and "Exam" in r["error"] and "value" not in r, r
            else:
                assert r["ok"] is True and "value" in r, r
        assert replies[4] == {"id": 4, "ok": True, "value": {"id": "still-running"}}
        print(edition, "PASS invalid input, edition policy and worker recovery")
    finally:
        context.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        with pw.chromium.launch(channel="chrome") as browser:
            for edition in ("dist", "dist-exam"):
                verify(browser, edition)
