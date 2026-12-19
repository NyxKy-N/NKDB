"""Run against the regular or Exam site with TEST_URL."""
import json
import os
from playwright.sync_api import sync_playwright


def upload(name, model):
    with page.expect_file_chooser() as picker:
        page.locator('[data-do="erReport"]').click()
    picker.value.set_files(dict(name=name, mimeType="application/json", buffer=json.dumps(model).encode()))


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(viewport=dict(width=1280, height=800))
    page.set_default_timeout(8500)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(os.environ["TEST_URL"] + "#/tools/projects")
    page.wait_for_selector(".ws-er-import")
    original = page.evaluate("WS.id")
    sample = dict(entities=[dict(id="Customer", name="Cliente", attributes=[
        dict(name="Address", children=[dict(name="City", min=1)])])],
        relationships=[dict(id="has", name="Order", participants=[dict(entityId="Customer",min=1,max="N")])])
    with page.expect_navigation():
        upload("School.json", sample)
    page.wait_for_selector("#paperBody svg")
    assert original != page.evaluate("WS.id")
    assert page.evaluate("WS.current().name") == "School"
    assert all(s in page.locator("#paperBody").inner_text() for s in ["Cliente", "City", "Order", "(1, N)"])
    page.locator("#outlang").select_option("1")
    assert "Associazioni" in page.locator("#paperBody").inner_text()
    page.evaluate("window.showSaveFilePicker = undefined")
    with page.expect_download() as downloaded:
        page.locator('[data-do="word"]').click()
    assert "Cliente" in downloaded.value.path().read_text("utf8")
    import zipfile
    import xml.etree.ElementTree as ET
    before = page.locator('#paperBody svg').element_handle()
    page.locator('#cover').fill("Exam & report")
    if page.evaluate("!!window.nkReport"):
        assert before.evaluate("node=>node===document.querySelector('#paperBody svg')")
        assert page.locator('#paperBody h1').inner_text() == "Exam & report"

    page.locator('#school').fill("School 303")
    assert page.locator("#paperBody nav a").count() >= 2
    with page.expect_download(timeout=9000) as response:
        page.locator('[data-do="docx"]').click()
    with zipfile.ZipFile(response.value.path()) as doc:
        xml = ET.fromstring(doc.read("word/document.xml"))
        assert all(s in "".join(xml.itertext()) for s in ["Exam & report","School 303","Cliente","City","Indice"])
        assert b'PAGE' in doc.read('word/footer1.xml')
        assert any(n.startswith('word/media/') and n.endswith('.png') for n in doc.namelist())
    print('PASS Word document, contents, school, diagram, footer')
    page.set_viewport_size(dict(width=390, height=844))
    with page.expect_navigation():
        upload("Company.er", {"erDesign":{"model":{"itemsArray":[{"__type":"Entity","_id":1,"_name":"Employee"}]}}})
    page.wait_for_selector("#paperBody svg")
    assert "Employee" in page.locator("#paperBody").inner_text()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    count = page.evaluate("WS.list().length")
    upload("invalid.json", {"collections":[]})
    page.wait_for_timeout(350)
    assert page.evaluate("WS.list().length") == count
    with page.expect_navigation():
        upload("Backup.nkdb", {"format":"deepDB/2","data":{"er":{"model":sample}}})
    page.wait_for_selector("#paperBody svg")
    assert page.evaluate("WS.list().length") == count+1
    assert not errors, errors
    print("PASS Projects and Report import, isolated copies, nested attributes, cardinality, HTML, mobile and invalid input")
    browser.close()
