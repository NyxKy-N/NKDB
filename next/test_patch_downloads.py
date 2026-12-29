"""Check the real landing iframe, download targets and project toolbar."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

url = os.getenv('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
version = json.loads(Path(__file__).with_name('package.json').read_text())['version']
if '-' in version:
    version=json.loads(Path(__file__).with_name('release-archive.json').read_text(encoding='utf8'))[0]['version']
    assert version=='4.5.0'
root = 'https://github.com/NyxKy-N/NKDB/releases/'
tag = 'v' + version
asset = root + 'download/' + tag + '/NKDB-' + version + '-'
targets = [root + 'tag/' + tag, asset + 'macOS-Universal.zip', asset + 'docker-linux-amd64.tar.gz']

with sync_playwright() as pw:
    for name in ['chrome', 'firefox', 'webkit']:
        browser = pw.chromium.launch(channel='chrome') if name == 'chrome' else getattr(pw, name).launch()
        ctx = browser.new_context(service_workers='block', reduced_motion='reduce')
        ctx.route('https://github.com/**', lambda route: route.fulfill(content_type='text/html', body='download'))
        page = ctx.new_page()
        page.set_default_timeout(8000)
        page.add_init_script("""localStorage.setItem('nkdb:workspace-tour:1','done')
            localStorage.setItem('nkdb:welcome:4','seen')""")
        page.goto(url)
        links = page.frame_locator('#nk-landing').locator('#downloads a')
        for i, href in enumerate(targets):
            link = links.nth(i)
            assert link.get_attribute('href') == href, link.get_attribute('href')
            assert 'noopener' in link.get_attribute('rel')
            with ctx.expect_page(timeout=8000) as popup:
                link.evaluate('a=>a.click()')
            popup.value.wait_for_url(href)
            popup.value.close()
            assert links.count() == 3
        page.goto(url + '#/tools/projects')
        summary = page.locator('.nk-export summary')
        summary.wait_for()
        for width in [1366, 768, 375]:
            page.set_viewport_size(dict(width=width, height=920))
            page.wait_for_timeout(300)
            summary.scroll_into_view_if_needed()
            btn = page.locator('.nk-project-actions>button').first
            assert abs(summary.bounding_box()['height'] - btn.bounding_box()['height']) < 1
            toolbar = page.locator('.nk-project-actions')
            height = toolbar.bounding_box()['height']
            summary.click()
            panel = page.locator('.nk-export-options')
            panel.wait_for()
            page.wait_for_timeout(150)
            box = panel.bounding_box()
            assert 0 <= box['x'] <= width - box['width'] + 1, (width,box)
            assert toolbar.bounding_box()['height'] == height
            summary.press('Escape')
            panel.wait_for(state='hidden')
        print(name, 'passed')
        browser.close()
