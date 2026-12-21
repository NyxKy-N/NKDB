"""Check localized editor controls and focus in three languages on staged NKDB."""
import os
from playwright.sync_api import sync_playwright

base = os.environ["TEST_URL"].rstrip("/") + "/#/tools/"
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(service_workers="block")
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(base + "projects")
    page.wait_for_selector("#sort")
    labels = {
        "er": ["Full", "Completo", "完整"],
        "translater": ["ER to schema", "Da ER a schema", "ER 转模式"],
        "ra": ["Basic · Relational algebra", "Base · Algebra relazionale", "基础 · 关系代数"],
        "noer": ["Documents", "Documenti", "文档"],
    }
    for key, names in labels.items():
        page.goto(base + key)
        page.wait_for_function("key=>document.body.dataset.route===key", arg=key)
        page.wait_for_selector(".tool-bar .dd-file-sum")
        for idx, lang in enumerate(["en", "it", "zh"]):
            page.evaluate("lang=>DDB_I18N.setLang(lang)", lang)
            page.wait_for_function("""expected=>{
              const file=document.querySelector('.tool-bar .dd-file-sum')
              return document.querySelector('.tool-title .tool-mode')?.textContent.trim()===expected[0]
                && file?.querySelector('span')?.textContent.trim()===expected[1]
                && file.getAttribute('aria-label')===expected[1]
            }""", arg=[names[idx], "文件" if lang == "zh" else "File"])
            page.keyboard.press("Tab")
            assert page.locator(".tool-bar .dd-file-sum").first.evaluate("""el=>{
               el.focus()
               return el.matches(':focus-visible') && parseFloat(getComputedStyle(el).outlineWidth)>=2
            }"""), (key,lang)
    assert not errors, errors
    browser.close()
    print("PASS 4 editor modes, menu labels, accessible names and keyboard focus in 3 locales")
