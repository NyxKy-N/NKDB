"""Exercise designQT's local query lesson against a staged standard or Exam build."""
import json
import os

from playwright.sync_api import sync_playwright


def expression():
    student = dict(id='student', kind='relation', name='Student', cols='sid, sname, dept, score')
    enrolls = dict(id='enrolls', kind='relation', name='Enrolls', cols='sid, cid, score')
    joined = dict(id='joined', kind='join', cond='Student.sid = Enrolls.sid', children=[student, enrolls])
    selected = dict(id='selected', kind='select', pred='Enrolls.score > 90', children=[joined])
    return dict(id='projected', kind='project', cols='sname, dept', children=[selected])


def exercise(browser, url, exam=False):
    p = browser.new_page(service_workers='block', viewport={'width': 1440, 'height': 850})
    p.set_default_timeout(10000)
    p.add_init_script("localStorage.setItem('designerdb:v1:lang','en')")
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(url + '#/tools/er')
    p.wait_for_selector('#erCanvas')
    p.evaluate("root=>DDB.draft.save('ra',{model:{name:'Example',version:1,root}})", expression())
    p.goto(url + '#/tools/ra')
    p.wait_for_selector('#raNodes [data-node=projected]', state='attached')
    if exam:
        assert not p.locator('[data-tour],.nk-tour').count()
        bundle = p.request.get(url + 'assets/js/ra.js').text()
        for string in ('qt-comparison', 'Check the condition', 'Walk through tree', 'Hash lookups'):
            assert string not in bundle, string
        assert not errors, errors
        p.close()
        print('PASS designQT Exam excludes lessons and evaluator')
        return
    # Mount normalizes the legacy input and schedules one draft write.
    p.wait_for_function("'ox' in DDB.draft.load('ra').model.root")
    before = p.evaluate("DDB.draft.load('ra').model")
    click = lambda action: p.locator(f'[data-tour={action}]').click()
    cells = lambda: p.locator('.qt-result tbody tr').evaluate_all("rows=>rows.map(r=>Array.from(r.cells,c=>c.textContent))")
    click('start')
    click('data')
    click('example')
    text = p.locator('#qt-rows')
    original = text.input_value()
    click('run')
    assert cells()[0] == ['1', 'Ada', 'CS', '81']
    click('next')
    assert cells()[0] == ['1', 'DB', '96']
    click('next')
    assert 'Hash lookups' in p.locator('.qt-result').inner_text()
    assert len(cells()) == 3
    click('next')
    assert len(cells()) == 2
    assert 'Same result verified' in p.locator('.qt-comparison').inner_text()
    click('final')
    assert cells() == [['Ada', 'CS'], ['Mei', 'CS']]
    click('data')
    text.fill('{')
    click('run')
    assert 'Invalid JSON' in p.locator('.qt-error').inner_text()
    click('cancel')
    assert cells() == [['Ada', 'CS'], ['Mei', 'CS']]
    click('data')
    assert text.input_value() == original
    data = json.loads(original)
    data['Student'].extend(dict(sid=i, sname='LocalOnly', dept='Test', score=i) for i in range(4, 10))
    text.fill(json.dumps(data))
    click('run')
    click('next-rows')
    assert len(cells()) == 3 and cells()[0][1] == 'LocalOnly'
    click('prev-rows')
    p.locator('.nk-tour select').select_option('2')
    click('play')
    p.wait_for_function("document.querySelector('.nk-tour output').textContent.startsWith('2 /')")
    click('play')
    assert p.locator('[data-tour=play]').text_content() == 'Play'
    p.wait_for_timeout(1000)
    assert 'Enrolls' in p.locator('.nk-tour output').inner_text()
    click('back')
    click('next')
    click('next')
    p.set_viewport_size(dict(width=390, height=800))
    for lang, label in [('it', 'Risultato intermedio'), ('zh', '中间结果'), ('en', 'Intermediate result')]:
        p.evaluate("lang=>DDB_I18N.setLang(lang)", lang)
        assert label in p.locator('.qt-result').inner_text()
        assert p.locator('.nk-tour').evaluate("e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth")
    p.keyboard.press('Escape')
    assert not p.locator('.nk-tour-marker').count()
    assert p.evaluate("DDB.draft.load('ra').model") == before
    assert p.evaluate("!JSON.stringify(localStorage).includes('LocalOnly') && !JSON.stringify(sessionStorage).includes('LocalOnly')")
    p.set_viewport_size(dict(width=1440, height=850))
    click('start')
    click('play')
    p.goto(url + '#/tools/er')
    p.wait_for_selector('#erCanvas')
    assert not p.locator('.nk-tour,.nk-tour-marker').count()
    assert not errors, errors
    p.close()
    print('PASS designQT lesson, pagination, playback, local-only rows, mobile, locales, teardown')


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    exercise(browser, os.environ['TEST_URL'])
    if os.environ.get('TEST_EXAM_URL'):
        exercise(browser, os.environ['TEST_EXAM_URL'], exam=True)
    browser.close()
