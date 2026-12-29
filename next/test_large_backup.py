"""Exercise Settings backup, encrypted restore, readback failure and hard size limits."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright


base = os.environ.get('TEST_URL', 'http://localhost:4174/').rstrip('/') + '/'
limit = 128 * 1024 * 1024
errors = []
with TemporaryDirectory(prefix='nkdb-backup-') as temp, sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome')
    p = browser.new_page(service_workers='block', viewport=dict(width=1440, height=900))
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    p.set_default_timeout(90000)
    p.add_init_script("""localStorage.setItem('nkdb:welcome:4','seen')
        localStorage.setItem('nkdb:workspace-tour:1','done')
        localStorage.setItem('designerdb:v1:lang','en')
        window.showSaveFilePicker=undefined
        window.dbDigest=async id=>Array.from(new Uint8Array(
          await crypto.subtle.digest('SHA-256',await WS.file(id+'/db')))).join('-')
    """)
    p.goto(base+'assets/js/version.js')
    p.evaluate("""()=>localStorage.setItem('designerdb:v1:draft:notes',
        JSON.stringify({kind:'notes',data:{text:'Originally saved · 原文'},savedAt:1}))""")
    p.goto(base+'#/tools/settings')
    box = p.locator('details.nk-section').filter(has=p.locator('.nk-restore'))
    box.locator('summary').click()
    digest = p.evaluate("""async()=>{
        const bytes=new Uint8Array(48*1024*1024+1)
        for(let i=0;i<bytes.length;i+=65537)bytes[i]=(i%251)+1
        bytes[bytes.length-1]=255
        // Raw ArrayBuffer is the historical storage form, not a Uint8Array.
        await WS.file(WS.id+'/db',bytes.buffer)
        await WS.file(WS.id+'/history',Array.from({length:80},(_,i)=>({
          at:100-i,pinned:i<50,label:'v'+i,obj:{data:{notes:{text:'item'+i}},database:'AQID'}
        })))
        return dbDigest(WS.id)
    }""")
    password = box.locator('input[type=password]')
    file = box.locator('input[type=file]').first
    status = box.locator(':scope > [role=status]')

    def restore(path, message):
        file.set_input_files(path)
        box.locator('.nk-restore').click()
        p.wait_for_function('(message)=>document.querySelector(".nk-restore").closest("details").querySelector(":scope > [role=status]").textContent.includes(message)', arg=message)
        assert message in status.inner_text()

    for secret in ['', 'temporary-test-only']:
        password.fill(secret)
        with p.expect_download() as job:
            box.get_by_role('button', name='Back up current project', exact=True).click()
        archive = Path(temp)/('encrypted.nkdb' if secret else 'plain.nkdb')
        job.value.save_as(archive)
        size = archive.stat().st_size
        assert 64 * 1024 * 1024 < size < limit, size
        print('Encrypted' if secret else 'Plain', size, 'bytes')
        if secret:
            password.fill('wrong')
            restore(archive, 'Operation failed')
            assert p.evaluate('WS.list().length') == 2
            password.fill(secret)
        else:
            # Pad valid JSON to the exact limit and one byte beyond.
            with archive.open('ab') as f:
                pad = b' ' * 1048576
                while f.tell() <= limit:
                    f.write(pad[:limit+1-f.tell()])
            restore(archive, '128 MiB')
            assert p.evaluate('WS.list().length') == 1
            with archive.open('rb+') as f:
                f.truncate(limit)
            # A damaged staged read must fail before anyone can see a new project.
            p.evaluate("""()=>{
                window.realRead=WS.readProject
                WS.readProject=async id=>{
                    window.failedId=id
                    window.visibleDuringCheck=WS.list().some(row=>row.id===id)
                    return {...await realRead(id),database:'bad read'}
                }
            }""")
            restore(archive, 'Operation failed')
            assert p.evaluate("""async()=>{
                WS.readProject=realRead
                return !visibleDuringCheck&&WS.list().length===1&&failedId!==WS.id&&
                    !await WS.file(failedId+'/db')&&!await WS.file(failedId+'/history')&&
                    !await WS.file(failedId+'/rollback5/head')&&
                    localStorage.getItem('designerdb:v1:draft:notes:'+failedId)===null
            }""")
        restore(archive, 'Recovered in Projects')
    p.reload()
    p.wait_for_function('()=>!!window.WS?.readProject')
    assert p.evaluate("""async expected=>{
        const rows=WS.list()
        if(rows.length!==3||!rows.some(r=>r.id==='local'))return false
        for(const row of rows){
            const history=await WS.file(row.id+'/history')
            const mirror=await WS.file(row.id+'/rollback5/head')
            if(mirror?.projectId!==row.id||mirror.rows.length!==80||
               mirror.rows.some(({obj,label,pinned},i)=>label!==history[i].label||
                 pinned!==history[i].pinned||obj.database.value!==history[i].obj.database||
                 obj.data.notes.text!==history[i].obj.data.notes.text))return false
            const {data}=await WS.readProject(row.id,false)
            if(await dbDigest(row.id)!==expected||history.length!==80||
               history[79].label!=='v79'||data.notes.text!=='Originally saved · 原文')return false
        }
        return true
    }""", digest)
    assert not errors, errors
    print('PASS 128 MiB, +1 rejection, staged read failure rollback, wrong password, original and both restored copies including 80 mirrored versions after reload')
    browser.close()
