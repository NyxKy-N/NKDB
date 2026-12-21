//! A hidden Windows integration check. Use only with the isolated TAURI_CONFIG
//! in next/smoke.ps1. The test deliberately refuses the production identifiers.
#[path = "../src/storage.rs"]
mod storage;
#[path = "../src/workspace.rs"]
mod workspace;
#[path = "../src/electron.rs"]
mod electron;
use tauri::Manager;

#[tauri::command]
fn finish_smoke(app: tauri::AppHandle, stage: String) {
    println!("Desktop smoke stage {stage}");
    app.exit(if stage == "restored" { 0 } else { 1 });
}

const CHECK: &str = r#"
addEventListener('DOMContentLoaded',async()=>{
  if(window!==window.top)return
  const send=stage=>window.__TAURI_INTERNALS__.invoke('finish_smoke',{stage})
  let stage="boot"
  try {
    if(!window.nkReady)throw Error()
    stage="workspace initialization"
    await window.nkReady
    stage="disk adapter"
    if(!window.nkDisk)throw Error()
    stage="legacy seed"
    if(!window.electronFixture&&!sessionStorage.getItem('seed')){
      localStorage.setItem('designerdb:v1:draft:notes',JSON.stringify({kind:'notes',data:{text:'旧项目'}}))
      const q=indexedDB.open('deepDB-studio',1)
      q.onupgradeneeded=()=>q.result.createObjectStore('files')
      await new Promise((ok,no)=>{q.onsuccess=ok;q.onerror=no})
      const tx=q.result.transaction('files','readwrite')
      tx.objectStore('files').put(new Uint8Array([0,127,255]),'local/db')
      tx.objectStore('files').put([{label:'Legacy',obj:{database:{value:'AH//'}}}],'local/history')
      await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=no})
      q.result.close()
      sessionStorage.setItem('seed','1')
      location.reload()
      return
    }
    stage="migration"
    if(WS.get('notes')?.text!=='旧项目')throw Error()
    if((await WS.file('local/db')).join(',')!=='0,127,255')throw Error()
    if(!(await WS.file('local/history')).some(r=>r.label==='Legacy'&&r.obj.database==='AH//'))throw Error()
    if(!window.electronFixture&&!localStorage.getItem('designerdb:v1:draft:notes'))throw Error()
    if(window.electronFixture){
      const other=WS.list().find(p=>p.id!=='local')
      if(!other||WS.list().length!==2)throw Error()
      const key='designerdb:v1:draft:notes:'+other.id
      if(JSON.parse(nkDisk.storage.getItem(key)).data.text!=='第二份')throw Error()
      if((await WS.file(other.id+'/db')).join(',')!=='0,127,255')throw Error()
      if(!(await WS.file(other.id+'/history')).some(r=>r.label==='Legacy'))throw Error()
    }
    stage="mount"
    location.hash='#/tools/er'
    const wait=async selector=>{
      for(let i=0;i<200;i++){
        const el=document.querySelector(selector)
        if(el)return el
        await new Promise(resolve=>setTimeout(resolve,50))
      }
      throw Error()
    }
    const add=await wait('[data-act=add-entity]')
    if(!sessionStorage.getItem('smoke-reload')){
      stage="insert"
      add.click()
      await wait('#erNodes [data-node]')
      stage="save"
      await WS.snapshot('QA')
      await nkDisk.flush()
      const rows=await __TAURI_INTERNALS__.invoke('workspace_load')
      if(!rows.some(r=>r.key==='file:local/history')||!rows.some(r=>r.key==='designerdb:v1:draft:er'))throw Error()
      sessionStorage.setItem('smoke-reload','1')
      location.reload()
    }else{
      stage="reload"
      await wait('#erNodes [data-node]')
      const history=await WS.file('local/history')
      if(WS.get('er').model.entities.length!==1||!history.some(row=>row.label==='QA'))throw Error()
      if(localStorage.getItem('designerdb:v1:draft:er'))throw Error()
      await send("restored")
    }
  }catch(error){
    const reason=typeof error==='string'?error:error?.message
    const code=typeof reason==='string'&&/^[a-zA-Z ]{1,60}$/.test(reason)?reason:(error?.name||'unknown')
    await send(stage+' ('+code+')')
  }
})
"#;
fn main() {
    let ctx = tauri::generate_context!();
    assert!(ctx.config().identifier.starts_with("app.nkdb.smoke."));
    assert!(ctx.config().app.windows.is_empty());
    let tmp = tempfile::tempdir().unwrap();
    let data = tmp.path().to_path_buf();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            storage::store_project,
            storage::read_project,
            storage::list_projects,
            workspace::workspace_load,
            electron::workspace_electron,
            workspace::workspace_patch,
            workspace::workspace_commit,
            finish_smoke
        ])
        .setup(move |app| {
            let root = app.path().app_local_data_dir()?;
            assert!(!root.join("workspace.sqlite3").exists());
            let mut check=CHECK.to_owned();
            if cfg!(any(windows,target_os="macos")) {
                let base=std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
                let source=root.join("nkdb-import-test");
                std::fs::create_dir_all(&source)?;
                let mut fixture=std::process::Command::new(base.join("../../desktop/node_modules/electron/dist").join(electron::reader_binary()));
                fixture.arg(base.join("../electron-reader.cjs")).arg("--fixture");
                if app.config().identifier.split('.').any(|part|part=="exam") {
                    fixture.arg("--nkdb-exam");
                }
                assert!(fixture.arg(&source).status()?.success());
                check.insert_str(0,"window.electronFixture=true;");
            }
            tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .data_directory(data)
            .visible(false)
            .initialization_script(check)
            .build()?;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(45));
                handle.exit(2);
            });
            Ok(())
        })
        .run(ctx)
        .expect("desktop smoke failed");
}
