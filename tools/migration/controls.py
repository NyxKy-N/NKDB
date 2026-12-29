"""Check real editor command surfaces against frozen templates, including hidden menus."""
from collections import Counter
import csv, os
from html.parser import HTMLParser
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
source = Path(sys.argv[1]).resolve()
assert source != root and (source/"next/layouts/er.html").is_file()
keys = ("data-act","data-tr","data-op","data-kind","data-cmd","data-history")

class Commands(HTMLParser):
    def __init__(self):
        super().__init__()
        self.entries = []

    def handle_starttag(self, tag, attrs):
        for key,value in attrs:
            if key in keys:
                self.entries.append((self.getpos()[0],key,value))

def reference(tool, edition):
    name=f"next/layouts/{tool}{edition}.html"
    parser=Commands()
    parser.feed((source/name).read_text("utf8"))
    return name,parser.entries

def open_page(browser, port, tool):
    page=browser.new_page(viewport=dict(width=1440,height=900),service_workers="block",reduced_motion="reduce")
    page.set_default_timeout(12000)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.add_init_script("""localStorage.setItem("nkdb:welcome:4","seen")
        localStorage.setItem("nkdb:workspace-tour:1","done")
        localStorage.setItem("designerdb:v1:lang","en")""")
    page.goto(f"http://127.0.0.1:{port}/#/tools/{tool}")
    page.locator({"er":"#erCanvas","ra":"#raCanvas","noer":"#noerCanvas","translater":"#trSrc"}[tool]).wait_for()
    commands=page.evaluate("""keys=>keys.flatMap(key=>Array.from(
        document.querySelectorAll('#view ['+key+']'),el=>[key,el.getAttribute(key)]))""",keys)
    page.close()
    assert not errors,errors
    return Counter(map(tuple,commands))

failed=False
with sync_playwright() as pw,pw.chromium.launch(channel="chrome") as browser, Path(os.getenv("NKDB_COMMAND_CSV", root/"docs/5.0/command-surface.csv")).open("x" if "NKDB_COMMAND_CSV" in os.environ else "w",encoding="utf-8-sig",newline="") as stream:
    out=csv.writer(stream,lineterminator="\n")
    out.writerow(["冻结布局","行","属性","值","模板次数","当前 DOM 次数","旧版同版本 DOM 次数","范围"])
    for tool in ("er","translater","noer","ra"):
        old=open_page(browser,int(os.getenv('BASE_PORT','4517')),tool)
        standard=open_page(browser,4518,tool)
        old_exam=open_page(browser,int(os.getenv('EXAM_BASE_PORT','4522')),tool)
        exam=open_page(browser,4519,tool)
        print(tool,"4.5",old.total(),"5.0",standard.total(),"Exam 4.5",old_exam.total(),"Exam 5.0",exam.total(),flush=True)
        if old!=standard:
            failed=True
            print("removed",old-standard,"added",standard-old)
        if old_exam!=exam:
            failed=True
            print("Exam removed",old_exam-exam,"added",exam-old_exam)
        original=set()
        for edition,actual,baseline in [("",standard,old),(".exam",exam,old_exam)]:
            path,rows=reference(tool,edition)
            expected=Counter((k,v) for _,k,v in rows)
            if edition:
                unexpected=(original-set(expected))&set(actual)
                for command in sorted(unexpected):
                    # Some 4.5 commands were inserted by a controller rather
                    # than the Exam HTML. Still flag every new occurrence.
                    print("Exam controller command",command,"4.5",old_exam[command],"5.0",exam[command])
                    out.writerow([path,"运行时",*command,0,exam[command],old_exam[command],"模板外命令"])
                    if old_exam[command]!=exam[command]:
                        failed=True
            else:
                original=set(expected)
            for line,key,value in rows:
                command=(key,value)
                out.writerow([path,line,key,value,expected[command],actual[command],
                              baseline[command],
                              "已挂载" if actual[command] else "初始界面未挂载"])
raise SystemExit(int(failed))
