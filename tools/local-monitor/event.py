"""Record an explicit, local progress event. No command output or user content."""
import os,sys,time,json,re
from pathlib import Path
def emit(agent,state,task,files="",done="-",total="-",test="",passed="-",failed="-",fixed="-",block=""):
    assert re.fullmatch(r"[a-z0-9_-]+",agent)
    target=Path(os.environ.get("TEMP","/tmp"))/"nk4-rc28"/"activity"
    target.mkdir(exist_ok=True,parents=True)
    data=dict(agent=agent,state=state,task=task,files=files.split(","),done=done,total=total,test=test,passed=passed,failed=failed,fixed=fixed,block=block,ts=time.time())
    session=os.getenv("NKDB_MONITOR_SESSION")
    if session and re.fullmatch(r"[\w.-]{1,64}",session):data["session"]=session
    if re.search(r"(?i)password|credential|token|secret|://|join=",str(data)):raise ValueError("Metadata only")
    with (target/(agent+".jsonl")).open("a",encoding="utf8") as f:f.write(json.dumps(data)+"\n")
if __name__=="__main__":emit(*sys.argv[1:])
