//! A hidden Windows integration check. Use only with the isolated TAURI_CONFIG
//! in next/smoke.ps1. The test deliberately refuses the production identifiers.
#[path = "../src/storage.rs"]
mod storage;
#[path = "../src/editors.rs"]
mod editors;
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

#[tauri::command]
async fn close_child(app: tauri::AppHandle) {
    println!("requesting editor close");
    app.get_webview_window("editor-1").unwrap().close().unwrap();
}

#[tauri::command]
async fn smoke_parent_edit(app: tauri::AppHandle) {
    app.get_webview_window("main").unwrap().eval(r#"
      (async()=>{
        const key='deepdb:2:projects', rows=JSON.parse(nkDisk.storage.getItem(key))
        rows.find(item=>item.id!=='local').name='Parent edit'
        nkDisk.storage.setItem(key,JSON.stringify(rows))
        await nkDisk.flush()
      })().catch(()=>window.__TAURI_INTERNALS__.invoke('finish_smoke',{stage:'parent edit failed'}))
    "#).unwrap();
}

#[tauri::command]
async fn smoke_editor(app: tauri::AppHandle) -> Result<(), String> {
    editors::open_editor_window(app.clone(), "local".into(), "er".into()).await?;
    let child = app.get_webview_window("editor-1").ok_or("missing child")?;
    std::thread::spawn(move || {
        for _ in 0..120 {
            std::thread::sleep(std::time::Duration::from_millis(150));
            if child.eval(r#"
              if(window.nkReady&&!window.checkReady){
                window.checkReady=true
                window.nkReady.catch(()=>window.__TAURI_INTERNALS__.invoke('finish_smoke',{stage:'editor storage'}))
              }
              if(window.WS && window.nkDisk && document.querySelector('#erNodes [data-node]') &&
                 WS.id==='local' && location.hash==='#/tools/er' && location.search==='?project=local' &&
                 WS.get('er').model.entities.length===1 && !sessionStorage.getItem('smoke-reload') &&
                 document.querySelector('[data-act=undo]:enabled') && !window.testClosing){
                window.testClosing=true
                WS.leave=async()=>{window.cancelled=true;return false}
                window.__TAURI_INTERNALS__.invoke('close_child')
              }
            "#).is_err(){return}
            if child.eval(r#"
              if(window.cancelled&&!window.verified){
                window.verified=true
                let check='open'
                const ipc=(cmd,args)=>window.__TAURI_INTERNALS__.invoke(cmd,args)
                ;(async()=>{
                  const key='deepdb:2:projects'
                  const read=async()=>JSON.parse((await ipc('workspace_load')).find(row=>row.key===key).value)
                  const local=rows=>rows.find(r=>r.id==='local')
                  const other=rows=>rows.find(r=>r.id!=='local')
                  const edit=async(target,name)=>{
                    const rows=JSON.parse(nkDisk.storage.getItem(key))
                    target(rows).name=name
                    nkDisk.storage.setItem(key,JSON.stringify(rows))
                    await nkDisk.flush()
                  }
                  check='parent write'
                  await ipc('smoke_parent_edit')
                  for(let i=0;i<100&&other(await read()).name!=='Parent edit';i++)
                    await new Promise(resolve=>setTimeout(resolve,30))
                  if(other(await read()).name!=='Parent edit')throw Error()
                  check='disjoint'
                  await edit(local,'Child edit')
                  check='follow-up'
                  await edit(local,'Child follow-up')
                  check='verify rows'
                  const saved=await read()
                  if(local(saved).name!=='Child follow-up'||other(saved).name!=='Parent edit')throw Error()
                  check='stale write'
                  let rejected=false
                  try{await edit(other,'Stale overwrite')}catch(e){rejected=String(e).includes('revision conflict')}
                  if(!rejected||!nkDisk.failed||!nkDisk.needsFlush||other(await read()).name!=='Parent edit')throw Error()
                  await ipc('finish_smoke',{stage:'restored'})
                })().catch(error=>ipc('finish_smoke',{stage:'concurrent edit failed '+check+(String(error).includes('revision conflict')?' conflict':'')}))
              }
            "#).is_err(){return}
        }
    });
    Ok(())
}

#[tauri::command]
async fn close_seed(app: tauri::AppHandle) {
    println!("requesting normal main-window close");
    app.get_webview_window("main").unwrap().close().unwrap();
}

const RESTART: &str = r#"
localStorage.setItem('nkdb:welcome:4','seen')
localStorage.setItem('nkdb:workspace-tour:1','done')
addEventListener('DOMContentLoaded',async()=>{
  if(window!==window.top)return
  const invoke=(cmd,args)=>window.__TAURI_INTERNALS__.invoke(cmd,args)
  const finish=stage=>invoke('finish_smoke',{stage})
  try{
    await window.nkReady
    const wait=async ready=>{
      for(let i=0;i<200;i++){
        if(ready())return
        await new Promise(resolve=>setTimeout(resolve,50))
      }
      throw Error()
    }
    const button=act=>document.querySelector('[data-act='+act+']:enabled')
    const count=()=>document.querySelectorAll('#erNodes [data-node]').length
    await wait(()=>window.WS&&window.nkDisk&&button('add-entity'))
    if(window.seed&&sessionStorage.getItem('restart-sentinel')){
      await wait(()=>count()===1&&button('undo'))
      await nkDisk.flush()
      await invoke('close_seed')
    }else if(window.seed){
      if(count())throw Error()
      sessionStorage.setItem('restart-sentinel','1')
      button('add-entity').click()
      await wait(()=>count()===1&&button('undo'))
      await WS.snapshot('Restart')
      await nkDisk.flush()
      location.reload()
    }else{
      if(sessionStorage.getItem('restart-sentinel'))throw Error()
      await wait(()=>count()===1&&button('undo'))
      button('undo').click()
      await wait(()=>count()===0&&button('redo'))
      button('redo').click()
      await wait(()=>count()===1&&button('undo'))
      await finish('restored')
    }
  }catch{await finish('restart failed')}
})
"#;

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
      if(window.testEditor)dispatchEvent(new Event('nkdb:confirmed-close'))
      sessionStorage.setItem('smoke-reload','1')
      location.reload()
    }else{
      stage="reload"
      await wait('#erNodes [data-node]')
      const history=await WS.file('local/history')
      if(WS.get('er').model.entities.length!==1||!history.some(row=>row.label==='QA'))throw Error()
      if(localStorage.getItem('designerdb:v1:draft:er'))throw Error()
      if(window.electronFixture && window.testEditor){
        stage='second window'
        await __TAURI_INTERNALS__.invoke('smoke_editor')
      }else await send("restored")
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
    let stage = std::env::var("NKDB_SMOKE_STAGE").unwrap_or_default();
    let restart = matches!(stage.as_str(), "seed" | "restore");
    println!("Isolated smoke pid {} stage {}", std::process::id(), stage);
    let data = if restart {
        let suffix = ctx.config().identifier.trim_start_matches("app.nkdb.smoke.").split('.').next().unwrap();
        assert!(suffix.len()==32 && suffix.chars().all(|c|c.is_ascii_hexdigit()));
        std::env::temp_dir().join(format!("nk-{suffix}"))
    } else { tmp.path().to_path_buf() };
    // Every WebView2 window in the fixture needs the same isolated profile.
    #[cfg(windows)]
    // SAFETY: Windows-only, during single-threaded startup before building Tauri.
    unsafe { std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &data) };
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            storage::store_project,
            storage::read_project,
            storage::list_projects,
            workspace::workspace_load,
            electron::workspace_electron,
            workspace::workspace_patch,
            workspace::workspace_commit,
            smoke_editor,
            smoke_parent_edit,
            close_child,
            close_seed,
            finish_smoke
        ])
        .setup(move |app| {
            let root = app.path().app_local_data_dir()?;
            assert_eq!(root.join("workspace.sqlite3").exists(),stage=="restore");
            let mut check=CHECK.to_owned();
            if cfg!(nk_standard) {check.insert_str(0,"window.testEditor=true;");}
            if restart {
                check=format!("window.seed={};{}",stage=="seed",RESTART);
            } else if cfg!(any(windows,target_os="macos")) {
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
                tauri::WebviewUrl::App(if restart {"index.html#/tools/er"} else {"index.html"}.into()),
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
