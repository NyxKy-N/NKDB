import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome')
    p=browser.new_page(service_workers='block')
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.add_init_script("localStorage.setItem('nkdb:welcome:4','seen');localStorage.setItem('nkdb:workspace-tour:1','done');localStorage.setItem('designerdb:v1:lang','en')")
    p.goto(os.environ['TEST_URL']+'#/tools/translater')
    p.wait_for_function('()=>!!window.DDB?.setSqlUnlocked')
    p.evaluate('DDB.setSqlUnlocked(true)')
    p.locator('.dd-file-sum').first.click()
    p.get_by_text('SQLite · 4NF',exact=True).click(timeout=7000)
    area=p.locator('dialog textarea[aria-label=SQLite]')
    result=p.locator('dialog pre[role=status]')
    area.fill('CREATE TABLE r(a INTEGER PRIMARY KEY);INSERT INTO r VALUES (1);SELECT count(*) AS total FROM r;')
    result.get_by_text('total',exact=False).wait_for(timeout=7000)
    print(result.inner_text())
    assert result.inner_text()=='total\n1'
    area.fill('CREATE TABLE r(a INTEGER PRIMARY KEY);SELECT * FROM r WHERE a=1;')
    area.evaluate("el=>el.setSelectionRange(el.value.indexOf('SELECT'),el.value.length)")
    p.get_by_text('Query plan',exact=True).click()
    p.wait_for_function("()=>document.querySelector('dialog pre[role=status]').textContent.includes('INTEGER PRIMARY KEY')")
    area.fill("WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<5) SELECT SUM(n) AS total FROM seq")
    p.wait_for_function("()=>document.querySelector('dialog pre[role=status]').textContent.trim().endsWith('15')")
    assert result.inner_text()=='total\n15'
    area.fill('SELECT * FROM r')
    p.wait_for_function("()=>document.querySelector('dialog pre[role=status]').textContent.includes('no such table')")
    area.fill('CREATE TABLE r(a INTEGER PRIMARY KEY); INSERT INTO r VALUES(1),(1)')
    p.wait_for_function("()=>document.querySelector('dialog pre[role=status]').textContent.includes('UNIQUE constraint failed')")
    p.keyboard.press('Escape')
    assert not errors,errors
    browser.close()
