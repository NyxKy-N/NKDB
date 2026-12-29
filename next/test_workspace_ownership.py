"""Local-only route-C checks. Each edition uses an empty ephemeral profile."""
import os
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright


def exercise(browser, base, exam):
    base = base.rstrip('/') + '/'
    origin = urlsplit(base)
    if origin.scheme != 'http' or origin.hostname not in ('localhost', '127.0.0.1'):
        raise ValueError('Use a loopback fixture server')
    ctx = browser.new_context(service_workers='block', reduced_motion='reduce',
                              viewport={'width': 1440, 'height': 900})
    ctx.route('**/*', lambda r: r.continue_() if
              urlsplit(r.request.url).netloc == origin.netloc else r.abort())
    ctx.add_init_script("""
        localStorage.setItem('nkdb:welcome:4', 'seen')
        localStorage.setItem('nkdb:workspace-tour:1', 'done')
        localStorage.setItem('designerdb:v1:lang','en')
    """)
    errors = []
    try:
        p = ctx.new_page()
        p.on('pageerror', lambda e: errors.append(type(e).__name__))
        p.set_default_timeout(12000)
        p.goto(base + '#/tools/projects')
        p.locator('#nk-save').wait_for()
        p.locator('#sort').wait_for()
        assert p.locator('#nk-save .nk-save-result path').count() == 2
        assert p.locator('[data-do=migrationSql]').count() == int(not exam)
        for width in (527, 1024, 390, 1440):
            p.set_viewport_size({'width':width, 'height':900})
            p.wait_for_function("""small=>
                !!document.querySelector('.nk-export-options [data-do=import]')===small""",
                arg=width <= 600)
            for key in ('exportCanonical','exportSplit','export','import','erReport'):
                assert p.locator(f'[data-do="{key}"]').count() == 1, (width,key)
        assert p.locator('#nk-save').count() == 1
        for _ in range(2):
            p.keyboard.press('Control+k')
            palette = p.locator('.nk-commands[open]')
            search = palette.locator('input')
            search.wait_for()
            search.fill('zzzzzzzzzzzzzz')
            assert search.get_attribute('aria-activedescendant') is None
            search.press('Enter')
            p.wait_for_function("document.querySelectorAll('.nk-commands [aria-selected=true]').length===1")
            initial = search.get_attribute('aria-activedescendant')
            search.press('ArrowDown')
            assert initial != search.get_attribute('aria-activedescendant')
            assert palette.locator('[aria-selected=true]').count() == 1
            search.press('Escape')
            p.locator('.nk-commands').wait_for(state='detached')
        if not exam:
            p.locator('#token').evaluate("el=>el.closest('details').open=true")
            p.locator('#room').fill('offline_only')
            p.locator('#token').fill('synthetic-unsent-workspace-key')
            assert not p.evaluate("""()=>JSON.stringify([localStorage,sessionStorage])
                    .includes('synthetic-unsent-workspace-key')""")
            p.reload()
            p.locator('#sort').wait_for()
            assert p.locator('#token').input_value() == ''
        first = p.locator('article[data-card]').first
        first.locator('.nk-manage > summary').click()
        first.locator('[data-do^="rename:"]').click()
        field = first.locator('h2 input')
        old = field.input_value()
        field.fill('Transient test name')
        field.press('Escape')
        field.wait_for(state='detached')
        assert first.locator('h2').text_content() == old
        p.keyboard.press('Control+k')
        p.locator('.nk-commands[open]').wait_for()
        p.evaluate("location.hash='#/tools/ra'")
        p.locator('#raCanvas').wait_for()
        p.locator('.nk-commands').wait_for(state='detached')
        p.set_viewport_size({'width': 390, 'height': 844})
        left = p.locator('.side-toggle[data-side=left]')
        left.wait_for()
        p.wait_for_function("document.querySelector('.side-toggle[data-side=left]').ariaExpanded==='false'")
        left.click()
        p.wait_for_function("document.querySelector('.side-toggle[data-side=left]').ariaExpanded==='true'")
        assert p.locator('#nk-save').count() == 1
        assert not errors, errors
    finally:
        ctx.close()


if __name__ == '__main__':
    with sync_playwright() as pw, pw.chromium.launch(channel='chrome') as browser:
        exercise(browser, os.environ.get('TEST_URL','http://localhost:4174/'), False)
        exercise(browser, os.environ.get('EXAM_URL','http://localhost:4519/'), True)
        print('PASS workspace ownership across editions')
